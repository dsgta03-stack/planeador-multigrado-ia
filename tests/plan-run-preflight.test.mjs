import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {initializePlanRun,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {authenticatedPlanRunPreflight,planRunPreflightFailure} from '../lib/v0125/plan-run-preflight.mjs';
import {createUnifiedPreviewServerRoute} from '../lib/v0125/unified-preview-server-route.mjs';
import {createCertifiedServerRoute} from '../lib/v0124/certified-server-route.mjs';
import {deriveR5AttemptId} from '../shadow/pipeline-v1/r5-attempt-initialization.mjs';
const owner='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',id='30000000-0000-4000-8000-000000000001';
const authorization='Bearer synthetic-not-a-JWT',key='sb_publishable_synthetic_fixture';
const input={grados:[1,2,3,4,5,6],pda_ids:['p5','p6'],contexto:'Synthetic protocol, no curricular sufficiency claim'};
const body=()=>({mode:'NEW',initialization_id:id,input_json:structuredClone(input),user_id:other,owner:other});
test('function deployment configuration explicitly retains gateway JWT validation',()=>{
 const config=readFileSync(new URL('../supabase/config.toml',import.meta.url),'utf8');
 assert.match(config,/\[functions\.initialize-plan-run-v1\]\s*verify_jwt\s*=\s*true/);
});
function fixture(){
 const s={rows:new Map(),auth:0,reads:0,inserts:0,loseResponse:false,writeError:null,readError:false,invalidJWT:false};
 const db={auth:{getUser:async token=>{s.auth++;assert.equal(token,authorization.slice(7));return s.invalidJWT?{error:{status:401,message:'private-sentinel'}}:{data:{user:{id:owner,user_metadata:{id:other}}}};}},from:table=>{
  assert.equal(table,'plan_runs');let insertion=null;const filters={};
  const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q;},limit:()=>q,
   maybeSingle:async()=>{s.reads++;if(s.readError)throw Error('private-sentinel');const r=s.rows.get(filters.run_id);return {data:r&&r.user_id===filters.user_id?structuredClone(r):null};},
   insert:row=>{insertion=structuredClone(row);return q;},
   single:async()=>{
    s.inserts++;if(s.writeError)return {error:{code:s.writeError,message:'private-sentinel'}};
    if(s.rows.has(insertion.run_id))return {error:{code:'23505'}};
    for(const k of ['run_id','user_id','input_json','request_hash','engine_version','retrieval_version','retrieval_json','model_provider','model_name','status'])assert.ok(Object.hasOwn(insertion,k),k);
    assert.equal(insertion.user_id,owner);assert.equal(insertion.status,'GENERATING');assert.match(insertion.request_hash,/^[a-f0-9]{64}$/);
    s.rows.set(insertion.run_id,insertion);
    if(s.loseResponse){s.loseResponse=false;throw Error('fetch failed private-sentinel');}
    return {data:structuredClone(insertion)};
   }};return q;
 }};
 return {s,db,call:b=>initializePlanRun({db,authorization,body:b??body()})};
}
test('new creation uses verified Auth owner, valid legacy fields, fixed UUID and no secrets',async()=>{
 const f=fixture();const b=body();b.input_json.owner=other;b.input_json.access_token='private-sentinel';
 const r=await f.call(b);assert.equal(r.http_status,201);assert.equal(r.body.run_id,id);
 const row=f.s.rows.get(id);assert.equal(row.user_id,owner);assert.equal(row.engine_version,PLAN_RUN_ENGINE);assert.equal(row.retrieval_version,PLAN_RUN_PREFLIGHT_VERSION);assert.equal(JSON.stringify(row).includes('private-sentinel'),false);assert.equal(Object.hasOwn(row.input_json,'owner'),false);
 assert.equal(Object.hasOwn(r.body,'user_id'),false);assert.equal(f.s.auth,1);
});
test('invalid JWT never reaches plan_runs',async()=>{
 const f=fixture();f.s.invalidJWT=true;assert.equal((await f.call()).http_status,401);assert.equal(f.s.reads,0);assert.equal(f.s.inserts,0);
});
test('lookup error prevents INSERT and does not leak message',async()=>{
 const f=fixture();f.s.readError=true;const r=await f.call();assert.equal(r.body.code,'PLAN_RUN_LOOKUP_UNAVAILABLE');assert.equal(f.s.inserts,0);assert.equal(JSON.stringify(r).includes('private-sentinel'),false);
});
test('write failure closes without retry',async()=>{
 const f=fixture();f.s.writeError='23502';const r=await f.call();assert.equal(r.http_status,503);assert.equal(r.body.code,'PLAN_RUN_INITIALIZATION_UNCONFIRMED');assert.equal(f.s.inserts,1);assert.equal(f.s.rows.size,0);
});
test('ambiguous INSERT response: explicit retry reads same committed UUID, no second INSERT',async()=>{
 const f=fixture();f.s.loseResponse=true;assert.equal((await f.call()).http_status,503);assert.equal(f.s.rows.size,1);
 const retry=await f.call();assert.equal(retry.body.code,'PLAN_RUN_ALREADY_INITIALIZED');assert.equal(retry.body.run_id,id);assert.equal(f.s.inserts,1);
});
test('simultaneous initialization of the same UUID has one row and one CREATED result',async()=>{
 const f=fixture();const r=await Promise.all([f.call(),f.call()]);assert.deepEqual(r.map(x=>x.http_status).sort(),[200,201]);assert.equal(f.s.rows.size,1);
});
test('same UUID with changed input fails rather than reassigning or overwriting',async()=>{
 const f=fixture();await f.call();const b=body();b.input_json.contexto+=' changed';assert.equal((await f.call(b)).body.code,'PLAN_RUN_INITIALIZATION_CONFLICT');assert.equal(f.s.inserts,1);
});
test('base_run_id is bound to initialization hash, never an ownership credential',async()=>{
 const f=fixture();const b=body();b.input_json.base_run_id=id;await f.call(b);b.input_json.base_run_id=other;assert.equal((await f.call(b)).body.code,'PLAN_RUN_INITIALIZATION_CONFLICT');assert.equal(f.s.rows.get(id).user_id,owner);
});
for(const user_id of [other,null])test(`existing UUID cannot be claimed when owner ${user_id===null?'null':'different'}`,async()=>{
 const f=fixture();f.s.rows.set(id,{run_id:id,user_id,request_hash:'original'});const r=await f.call();assert.equal(r.http_status,404);assert.equal(f.s.rows.get(id).user_id,user_id);
});

function routeHarness({enabled=true,dbFixture=fixture(),fetchImpl,preflight}={}){
 const calls={runtime:0,route:0,snapshot:0,fetch:0};let requestSeen;
 const stop={http_status:503,body:{status:'UNAVAILABLE',renderable:false,plan:null,canonical_plan_hash:null,code:'SYNTHETIC_PIPELINE_STOP'}};
 const transport=fetchImpl??(async(url,init)=>{calls.fetch++;assert.match(String(url),/initialize-plan-run-v1$/);assert.equal(init.headers.authorization,authorization);assert.equal(init.headers.apikey,key);const r=await initializePlanRun({db:dbFixture.db,authorization:init.headers.authorization,body:JSON.parse(init.body)});return new Response(JSON.stringify(r.body),{status:r.http_status});});
 const handler=createUnifiedPreviewServerRoute({env:{MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',SUPABASE_PUBLISHABLE_KEY:key,...(enabled?{MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1'}:{})},readBody:async req=>JSON.stringify(req.body),bearer:()=>authorization,json:(res,status,body)=>Object.assign(res,{status,body}),fetchImpl:transport,
  runtimeFactory:()=>{calls.runtime++;return async()=>{};},curriculumLookupFactory:()=>async()=>{},routeFactory:()=>async request=>{calls.route++;requestSeen=request;return structuredClone(stop);},snapshotPersister:async()=>{calls.snapshot++;return {};},...(preflight?{planRunPreflight:preflight}:{})});
 return {calls,dbFixture,get seen(){return requestSeen;},async send(body={...input},header=id){const res={};await handler({method:'POST',body,headers:{'x-multiplan-initialization-id':header}},res);return res;}};
}
test('flag OFF: no preflight calls, unchanged route body and optional run_id',async()=>{
 const h=routeHarness({enabled:false,preflight:async()=>{assert.fail('must not run');}});const r=await h.send({...input,run_id:'legacy-run'});assert.equal(r.status,503);assert.equal(r.body.code,'SYNTHETIC_PIPELINE_STOP');assert.equal(h.calls.fetch,0);assert.equal(h.seen.run_id,'legacy-run');
});
test('flag ON: creation completes before runtime, canonical route receives verified run_id',async()=>{
 const h=routeHarness();await h.send();assert.equal(h.seen.run_id,id);assert.equal(h.calls.runtime,1);assert.equal(h.dbFixture.s.rows.get(id).user_id,owner);
});
test('initialization retry never automatically reruns pipeline after existing result',async()=>{
 const h=routeHarness();await h.send();const retry=await h.send();assert.equal(retry.status,409);assert.equal(retry.body.code,'PLAN_RUN_ALREADY_INITIALIZED');assert.equal(h.calls.runtime,1);assert.equal(h.dbFixture.s.rows.size,1);
});
test('admitted LAB R5 retry reuses the same owned plan_run only to finish R5 initialization',async()=>{
 const f=fixture(),calls=[];
 const invoke=async(requestBody=input)=>authenticatedPlanRunPreflight({body:requestBody,initializationId:id,authorization,publishableKey:key,fetchImpl:async(url,init)=>{
  calls.push({url,method:init.method});
  assert.match(String(url),/uttzuegoegquowakyfoh\.supabase\.co\/functions\/v1\/initialize-plan-run-v1$/);
  const result=await initializePlanRun({db:f.db,authorization,body:JSON.parse(init.body)});
  return new Response(JSON.stringify(result.body),{status:result.http_status});
 },recoveryFirst:true,initializationUncertain:true,allowExistingForR5Initialization:true,supabaseUrl:'https://uttzuegoegquowakyfoh.supabase.co',labProjectRef:'uttzuegoegquowakyfoh'});
 const first=await invoke();
 assert.deepEqual(first,{run_id:id,mode:'NEW'});
 const retry=await invoke();
 assert.deepEqual(retry,{run_id:id,mode:'NEW',initialization_status:'EXISTING'});
 await assert.rejects(invoke({...input,contexto:'changed request must conflict'}),{code:'PLAN_RUN_INITIALIZATION_CONFLICT'});
 assert.equal(f.s.inserts,1);assert.equal(f.s.rows.size,1);assert.equal(calls.length,3);
});
test('LAB route sends an already-owned plan_run through the same R5 attempt initializer after idempotent retry',async()=>{
 const shadowKey=randomBytes(32).toString('base64url'),attemptId=deriveR5AttemptId({owner,run_id:id,request_id:id}),seen={preflight:null,initializer:null,resumer:null};
 const env={MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',MULTIPLAN_PLAN_RUN_RECOVERY_FIRST:'1',MULTIPLAN_AUTH_LAB_ENABLED:'1',SUPABASE_URL:'https://uttzuegoegquowakyfoh.supabase.co',SUPABASE_PUBLISHABLE_KEY:key,MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'1',MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'1',MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:shadowKey,MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:randomBytes(32).toString('base64url'),MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64:randomBytes(32).toString('base64url'),MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow'};
 const handler=createUnifiedPreviewServerRoute({env,readBody:async req=>JSON.stringify(req.body),bearer:()=>authorization,json:(res,status,body)=>Object.assign(res,{status,body}),fetchImpl:async url=>{
  const path=new URL(url).pathname;
  if(path==='/auth/v1/user')return Response.json({id:owner});
  if(path==='/rest/v1/plan_runs')return Response.json([{run_id:id,user_id:owner}]);
  assert.fail('unexpected LAB request '+path);
 },planRunPreflight:async options=>{seen.preflight=options;return {run_id:id,mode:'NEW',initialization_status:'EXISTING'};},
  r5AttemptInitializer:async options=>{seen.initializer=options;return {status:'EXISTING',run_id:id,request_id:id,attempt_id:attemptId};},
  r5Resumer:async options=>{seen.resumer=options;return {status:'BLOCKED',reason:'RECOVERY_BUSY'};},
  runtimeFactory:()=>{assert.fail('ordinary generation pipeline must not start on R5 retry');},recoveryLeaseWaitMs:0});
 const res={};await handler({method:'POST',body:JSON.stringify(input),headers:{authorization,'x-multiplan-initialization-id':id}},res);
 assert.equal(seen.preflight.allowExistingForR5Initialization,true);
 assert.equal(seen.preflight.recoveryFirst,true);
 assert.deepEqual(seen.initializer,{authorization,run_id:id,request_id:id});
 assert.deepEqual(seen.resumer,{authorization,run_id:id,attempt_id:attemptId});
 assert.equal(res.status,409);assert.equal(res.body.code,'R5_RECOVERY_LEASE_BUSY');
});
test('invalid JWT at Edge preflight: no pipeline and lock released',async()=>{
 const h=routeHarness();h.dbFixture.s.invalidJWT=true;const r=await h.send();assert.equal(r.status,401);assert.equal(h.calls.runtime,0);h.dbFixture.s.invalidJWT=false;await h.send();assert.equal(h.calls.runtime,1);
});
test('persistence failure prevents providers and preserves closed response',async()=>{
 const h=routeHarness();h.dbFixture.s.writeError='23514';const r=await h.send();assert.equal(r.status,503);assert.equal(r.body.code,'PLAN_RUN_INITIALIZATION_UNCONFIRMED');assert.equal(h.calls.runtime,0);assert.equal(r.body.plan,null);
});
test('missing initialization UUID prevents calls; no replacement UUID invented',async()=>{
 const h=routeHarness();assert.equal((await h.send({...input},null)).status,400);assert.equal(h.calls.fetch,0);assert.equal(h.calls.runtime,0);
});
for(const [label,row] of [['own',{run_id:id,user_id:owner}],['foreign',{run_id:id,user_id:other}],['orphan',{run_id:id,user_id:null}],['absent',null]])test(`RESUME ${label}: verify with user JWT; never enter full generation`,async()=>{
 let n=0;const h=routeHarness({fetchImpl:async(url,init)=>{n++;assert.equal(init.method,'GET');assert.equal(init.headers.authorization,authorization);return new Response(JSON.stringify(n===1?{id:owner}:(row?[row]:[])),{status:200});}});
 const r=await h.send({plan_run_mode:'RESUME',run_id:id});assert.equal(r.status,label==='own'?409:404);assert.equal(r.body.code,label==='own'?'PLAN_RUN_RESUME_NOT_CONNECTED':'RECOVERY_OWNED_RUN_NOT_FOUND');assert.equal(h.calls.runtime,0);assert.equal(n,2);
});
test('unavailable Edge reply is not retried and arbitrary error text is not reflected',async()=>{
 let n=0;await assert.rejects(authenticatedPlanRunPreflight({body:input,initializationId:id,authorization,publishableKey:key,fetchImpl:async()=>{n++;throw Error('secret-sentinel');}}),{message:'PLAN_RUN_INITIALIZATION_UNCONFIRMED'});assert.equal(n,1);
});
test('canonical worker request contract rejection has a safe 502 diagnostic',()=>{
 assert.deepEqual(planRunPreflightFailure(Object.assign(Error('private details'),{code:'R5_PRIVATE_BUNDLE_CONTRACT_REJECTED'})),{code:'R5_PRIVATE_BUNDLE_CONTRACT_REJECTED',status:502});
});
test('direct certified alias uses same experimental preflight before providers',async()=>{
 let runtime=0;const handler=createCertifiedServerRoute({env:{MULTIPLAN_CERTIFIED_R2_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1'},readBody:async()=>'{}',bearer:()=>authorization,json:(res,status,body)=>Object.assign(res,{status,body}),planRunPreflight:async()=>{throw Object.assign(Error('private-sentinel'),{code:'PLAN_RUN_INITIALIZATION_UNCONFIRMED'});},runtimeFactory:()=>{runtime++;}});
 const res={};await handler({method:'POST',headers:{}},res);assert.equal(res.status,503);assert.equal(res.body.code,'PLAN_RUN_INITIALIZATION_UNCONFIRMED');assert.equal(runtime,0);
});
