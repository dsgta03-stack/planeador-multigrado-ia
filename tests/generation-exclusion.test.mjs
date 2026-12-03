import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createUnifiedPreviewServerRoute,UNIFIED_PREVIEW_SERVER_ROUTE_VERSION} from '../lib/v0125/unified-preview-server-route.mjs';
import {createCertifiedServerRoute} from '../lib/v0124/certified-server-route.mjs';
import {createCertifiedPipelineRunner} from '../lib/v0124/certified-runtime.mjs';
import {tryAcquireGeneration} from '../lib/v0124/generation-exclusion.mjs';
import {createConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const env={MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',MULTIPLAN_CERTIFIED_R2_ENABLED:'1',
 MULTIPLAN_CERTIFIED_R2_ENDPOINT:'https://example.invalid/functions/v1/plan-project-blueprint-v1-shadow',
 MULTIPLAN_CERTIFIED_R2_TOKEN:'SYNTHETIC_SECRET_'.repeat(4),MULTIPLAN_CERTIFIED_R2_IDENTITY:'offline'};
const helpers={readBody:async()=>'{"run_id":"private-run"}',bearer:req=>req.authorization??'Bearer PRIVATE_USER',
 json:(res,status,body)=>{res.status=status;res.body=body;}};
const success={http_status:200,body:{status:'READY_FOR_TEACHER',renderable:true,canonical_plan_hash:'a'.repeat(64),plan:{title:'fixture'},view_model:{title:'fixture'}}};
const failure={http_status:500,body:{code:'PIPELINE_NOT_READY',renderable:false,plan:null,canonical_plan_hash:null}};
const persistedSnapshot={status:'PERSISTED',hash:'a'.repeat(64)};
function make(kind,{operation=async()=>success,snapshot=async()=>persistedSnapshot,runtimeFactory}={}){
 const counts={runtime:0,lookup:0,operation:0,snapshot:0};
 const options={env,...helpers,runtimeFactory:args=>{counts.runtime++;return runtimeFactory?runtimeFactory(args):async()=>({});},
  curriculumLookupFactory:()=>{counts.lookup++;return async()=>({});},
  snapshotPersister:async args=>{counts.snapshot++;return snapshot(args);},
  routeFactory:({pipelineRunner})=>async args=>{counts.operation++;return operation(args,pipelineRunner);},
  planRouteFactory:({pipelineRunner})=>async args=>{counts.operation++;return operation(args,pipelineRunner);}};
 return {handler:kind==='certified'?createCertifiedServerRoute(options):createUnifiedPreviewServerRoute(options),counts};
}
async function invoke(handler,req=new EventEmitter()){
 const res={};await handler(req,res);return res;
}
const request=()=>Object.assign(new EventEmitter(),{method:'POST'});
for(const firstKind of ['legacy','canonical','certified'])test(`${firstKind} excludes all separately constructed generation aliases`,async()=>{
 const entered=deferred(),finish=deferred();
 const first=make(firstKind,{operation:async()=>{entered.resolve();await finish.promise;return success;}});
 const pending=invoke(first.handler,request());await entered.promise;
 try{
  for(const kind of ['legacy','canonical','certified']){
   const second=make(kind);const r=await invoke(second.handler,request());
   assert.equal(r.status,409);assert.equal(r.body.code,'GENERATION_IN_PROGRESS');
   assert.deepEqual(second.counts,{runtime:0,lookup:0,operation:0,snapshot:0});
   const text=JSON.stringify(r.body);for(const secret of ['PRIVATE_USER','SYNTHETIC_SECRET','private-run'])assert.ok(!text.includes(secret));
   if(kind!=='certified')assert.deepEqual(r.body,{server_route_version:UNIFIED_PREVIEW_SERVER_ROUTE_VERSION,status:'UNAVAILABLE',renderable:false,canonical_plan_hash:null,plan:null,code:'GENERATION_IN_PROGRESS'});
  }
 }finally{finish.resolve();await pending;}
 assert.equal((await invoke(make('canonical').handler,request())).status,200);
});
for(const kind of ['canonical','certified'])for(const ending of ['success','failure','exception','configuration_exception','response_exception'])test(`${kind}: ${ending} releases ownership`,async()=>{
 const base=make(kind,{operation:async()=>{
  if(ending==='exception')throw Error('PRIVATE_PROVIDER_ERROR');
  return ending==='failure'?failure:success;
 },runtimeFactory:ending==='configuration_exception'?()=>{throw Error('PRIVATE_CONFIG');}:undefined});
 if(ending==='response_exception'){
  // A failed response writer must also release ownership; no provider is replayed.
  const bad=kind==='certified'?createCertifiedServerRoute:createUnifiedPreviewServerRoute;
  const handler=bad({env,...helpers,json:()=>{throw Error('WRITE_FAILED');},runtimeFactory:()=>async()=>({}),curriculumLookupFactory:()=>async()=>({}),routeFactory:()=>async()=>failure,planRouteFactory:()=>async()=>failure});
  await assert.rejects(()=>invoke(handler,request()),/WRITE_FAILED/);
 }else{
  const r=await invoke(base.handler,request());assert.equal(r.status,ending==='success'?200:ending==='failure'?500:503);
  if(ending==='failure')assert.deepEqual(r.body,kind==='certified'?failure.body:{server_route_version:UNIFIED_PREVIEW_SERVER_ROUTE_VERSION,...failure.body});
  if(ending==='success')assert.deepEqual(r.body,kind==='certified'?success.body:{server_route_version:UNIFIED_PREVIEW_SERVER_ROUTE_VERSION,...success.body,snapshot_persistence:persistedSnapshot});
 }
 assert.equal((await invoke(make(kind).handler,request())).status,200);
});
test('snapshot persistence retains exclusion until completion',async()=>{
 const entered=deferred(),finish=deferred();
 const first=make('canonical',{snapshot:async()=>{entered.resolve();await finish.promise;return persistedSnapshot;}});
 const pending=invoke(first.handler,request());await entered.promise;
 try{assert.equal((await invoke(make('legacy').handler,request())).status,409);}
 finally{finish.resolve();await pending;}
 assert.equal((await invoke(make('legacy').handler,request())).status,200);
});
test('client disconnect does not release work still executing remotely',async()=>{
 const entered=deferred(),finish=deferred(),req=request();
 const first=make('legacy',{operation:async()=>{entered.resolve();await finish.promise;return failure;}});
 const pending=invoke(first.handler,req);await entered.promise;
 try{
  req.aborted=true;req.emit('aborted');req.emit('close');
  assert.equal((await invoke(make('canonical').handler,request())).status,409);
 }finally{finish.resolve();await pending;}
 assert.equal((await invoke(make('canonical').handler,request())).status,200);
});
test('authentication and malformed input responses remain unchanged while busy',async()=>{
 const release=tryAcquireGeneration();assert.ok(release);
 try{
  const req=request();req.authorization='';assert.equal((await invoke(make('canonical').handler,req)).status,401);
  const handler=createUnifiedPreviewServerRoute({env,...helpers,readBody:async()=>'{bad'});
  const r=await invoke(handler,request());assert.equal(r.status,400);assert.equal(r.body.code,'INVALID_JSON');
 }finally{release();}
});
test('release is idempotent and cannot unlock a later owner',()=>{
 const first=tryAcquireGeneration();assert.ok(first);assert.equal(tryAcquireGeneration(),null);
 first();const second=tryAcquireGeneration();assert.ok(second);
 try{first();assert.equal(tryAcquireGeneration(),null);}finally{second();}
});
test('real certified composition transport with mocked provider submits only one job under overlap',async()=>{
 const entered=deferred(),finish=deferred(),jobs=[],reads=[];
 const runtimeFactory=options=>createCertifiedPipelineRunner({...options,sleep:async()=>{},fetchImpl:async(_url,init)=>{
  const body=JSON.parse(init.body);
  if(body.task!=='EVIDENCE_READ'){jobs.push(body);return Response.json({status:'ACCEPTED',request_id:body.request_id},{status:202});}
  reads.push(body);entered.resolve();await finish.promise;
  return Response.json({http_status:200,body:{output:{fixture:true}}});
 },factories:{constructionPlan:()=>({}),createSessionGraphDriversSplitCritical:()=>({diagnostics:()=>({})}),
  createProjectCompositionProvider:({invoke})=>()=>invoke({}),runShadowPipeline:async({drivers})=>drivers.projectCompositionProvider()}});
 const first=make('legacy',{runtimeFactory,operation:async(_args,runner)=>{await runner({constraints:{},curriculum:{},methodology:{}});return failure;}});
 const pending=invoke(first.handler,request());await entered.promise;
 try{
  const second=make('canonical',{runtimeFactory});assert.equal((await invoke(second.handler,request())).status,409);
  assert.equal(jobs.length,1);assert.equal(reads.length,1);assert.equal(reads[0].request_id,jobs[0].request_id);
  assert.equal(second.counts.runtime,0);
 }finally{finish.resolve();await pending;}
});
test('actual local HTTP mounts return stable busy JSON without upstream work',async()=>{
 let calls=0;
 const server=createConsolidatedServer({env,fetchImpl:async()=>{calls++;throw Error('NO_REMOTE_CALL_ALLOWED');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const release=tryAcquireGeneration();assert.ok(release);
 try{
  const origin=`http://127.0.0.1:${server.address().port}`;
  for(const path of ['/api/gemini-plan','/api/v0125/unified-plan','/api/certified-plan']){
   const response=await fetch(origin+path,{method:'POST',headers:{authorization:'Bearer OFFLINE_TEST','content-type':'application/json'},body:'{}'});
   assert.equal(response.status,409);assert.equal((await response.json()).code,'GENERATION_IN_PROGRESS');
   assert.match(response.headers.get('content-type'),/application\/json/);
  }
  assert.equal(calls,0);
 }finally{release();await new Promise(resolve=>server.close(resolve));}
});
