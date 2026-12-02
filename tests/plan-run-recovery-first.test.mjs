import test from 'node:test';
import assert from 'node:assert/strict';
import {initializePlanRun,planRunRequestHash,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {recoverOwnedPlanRun,classifyPlanRunStatus} from '../lib/v0125/recovery-ownership.mjs';
import {authenticatedPlanRunPreflight} from '../lib/v0125/plan-run-preflight.mjs';
import {createUnifiedPreviewServerRoute} from '../lib/v0125/unified-preview-server-route.mjs';
import {createInitializationTestRoute,syntheticInitializationInput as input} from '../lib/consolidation-r1/initialization-test-route.mjs';
const id='b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7',owner='20000000-0000-4000-8000-000000000001',auth='Bearer synthetic',key='sb_publishable_synthetic';
function fixture(){
 const state={rows:new Map(),inserts:0,posts:0,gets:0,lose:false,failRead:false,user:owner};
 const db={auth:{getUser:async()=>({data:{user:{id:state.user}}})},from:()=>{let row;const filter={};const q={select:()=>q,eq:(k,v)=>{filter[k]=v;return q;},limit:()=>q,maybeSingle:async()=>{const saved=state.rows.get(filter.run_id);return {data:saved?.user_id===filter.user_id?saved:null};},insert:r=>{row=r;return q;},single:async()=>{state.inserts++;if(state.rows.has(row.run_id))return {error:{code:'23505'}};state.rows.set(row.run_id,structuredClone(row));return {data:row};}};return q;}};
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);assert.equal(init.headers.authorization,auth);assert.equal(init.headers.apikey,key);
  if(init.method==='POST'){
   state.posts++;assert.ok(u.pathname.endsWith('/initialize-plan-run-v1'));
   const result=await initializePlanRun({db,authorization:auth,body:JSON.parse(init.body)});
   if(state.lose){state.lose=false;throw Error('synthetic lost HTTP response after COMMIT');}
   return new Response(JSON.stringify(result.body),{status:result.http_status});
  }
  assert.equal(init.method,'GET');state.gets++;if(state.failRead)throw Error('synthetic network failure');
  if(u.pathname==='/auth/v1/user')return new Response(JSON.stringify({id:state.user}));
  assert.equal(u.pathname,'/rest/v1/plan_runs');assert.equal(u.searchParams.get('user_id'),'eq.'+state.user);
  const saved=state.rows.get(u.searchParams.get('run_id')?.slice(3));return new Response(JSON.stringify(saved?.user_id===state.user?[saved]:[]));
 };
 const route=createInitializationTestRoute({env:{MULTIPLAN_INITIALIZATION_TEST_ENABLED:'1',MULTIPLAN_PLAN_RUN_RECOVERY_FIRST:'1',SUPABASE_PUBLISHABLE_KEY:key},bearer:()=>auth,readBody:async req=>JSON.stringify(req.body),json:(_,status,body)=>({status,body}),fetchImpl,logger:()=>{}});
 const send=(uncertain=false,extra={})=>route({method:'POST',headers:uncertain?{'x-multiplan-initialization-uncertain':'1'}:{},body:{initialization_id:id,...extra}},{});
 return {state,send,fetchImpl,lookup:()=>recoverOwnedPlanRun({authorization:auth,run_id:id,publishableKey:key,input,fetchImpl})};
}
test('first lookup then201, response lost; retry recovers via GET with one row/INSERT/POST',async()=>{const f=fixture();f.state.lose=true;assert.equal((await f.send()).status,503);assert.equal(f.state.inserts,1);assert.equal(f.state.posts,1);const result=await f.send(true);assert.equal(result.status,200);assert.equal(result.body.hash_verified,true);assert.equal(result.body.processing_state,'PENDING');assert.equal(result.body.continuation_enabled,false);assert.equal(f.state.posts,1);assert.equal(f.state.inserts,1);assert.equal(f.state.rows.size,1);assert.equal(result.body.run_id,id);});
test('same UUID different content rejected by read/hash without another initialization',async()=>{const f=fixture();await f.send();const before=structuredClone(f.state.rows.get(id));assert.equal((await f.send(true,{conflict_probe:true})).status,409);assert.equal(f.state.posts,1);assert.deepEqual(f.state.rows.get(id),before);});
test('uncertain and absent never resends initialization',async()=>{const f=fixture();const result=await f.send(true);assert.equal(result.status,409);assert.equal(result.body.code,'PLAN_RUN_UNCERTAIN_NOT_FOUND');assert.equal(f.state.posts,0);assert.equal(f.state.inserts,0);});
test('read communication failure blocks initialization',async()=>{const f=fixture();f.state.failRead=true;assert.equal((await f.send()).status,503);assert.equal(f.state.posts,0);});
test('different authenticated owner cannot recover or reinitialize uncertain UUID',async()=>{const f=fixture();await f.send();f.state.user='20000000-0000-4000-8000-000000000002';assert.equal((await f.send(true)).status,409);assert.equal(f.state.posts,1);assert.equal(f.state.rows.get(id).user_id,owner);});
test('hash and version tampering fail closed',async()=>{const f=fixture();await f.send();const saved=f.state.rows.get(id),original=saved.request_hash;saved.request_hash='b'.repeat(64);await assert.rejects(f.lookup(),{code:'PLAN_RUN_INITIALIZATION_CONFLICT'});saved.request_hash=original;saved.engine_version='OTHER_ENGINE';await assert.rejects(f.lookup(),{code:'PLAN_RUN_VERSION_CONFLICT'});assert.equal(f.state.posts,1);});
test('canonical preflight cannot restart pipeline from recovered existing row',async()=>{const f=fixture();await f.send();await assert.rejects(authenticatedPlanRunPreflight({body:input,initializationId:id,authorization:auth,publishableKey:key,fetchImpl:f.fetchImpl,recoveryFirst:true,initializationUncertain:true}),{code:'PLAN_RUN_ALREADY_INITIALIZED'});assert.equal(f.state.posts,1);});
test('classification distinguishes pending/completed/failed/unknown, never active inference',async()=>{for(const [status,expected] of [['GENERATING','PENDING'],['APROBADO','COMPLETED'],['COMPLETED','COMPLETED'],['ERROR','FAILED'],['FAILED','FAILED'],['NEW_STATUS','UNKNOWN']]){assert.equal(classifyPlanRunStatus(status),expected);const f=fixture();await f.send();f.state.rows.get(id).status=status;const r=await f.lookup();assert.equal(r.state,expected);assert.equal(r.pipeline_activity,'NOT_ESTABLISHED_BY_RECORD');assert.equal(r.continuation_enabled,false);assert.equal(f.state.posts,1);}});
test('recovery hash exactly matches persisted versioned digest, not a client hash',async()=>{const f=fixture();await f.send();assert.equal(f.state.rows.get(id).request_hash,await planRunRequestHash(input));assert.equal(f.state.rows.get(id).engine_version,PLAN_RUN_ENGINE);assert.equal(f.state.rows.get(id).retrieval_version,PLAN_RUN_PREFLIGHT_VERSION);await assert.rejects(recoverOwnedPlanRun({authorization:auth,run_id:id,publishableKey:key,input:{...input,request_hash:f.state.rows.get(id).request_hash,purpose:'different'},fetchImpl:f.fetchImpl}),{code:'PLAN_RUN_INITIALIZATION_CONFLICT'});});
test('real canonical entrypoint recovery flag: existing/uncertain rows cause zero runtime/pipeline starts',async()=>{
 for(const exists of [true,false]){
  const f=fixture();if(exists)await f.send();let runtime=0;
  const handler=createUnifiedPreviewServerRoute({env:{MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',MULTIPLAN_PLAN_RUN_RECOVERY_FIRST:'1',SUPABASE_PUBLISHABLE_KEY:key},readBody:async()=>JSON.stringify(input),bearer:()=>auth,json:(res,status,body)=>Object.assign(res,{status,body}),fetchImpl:f.fetchImpl,runtimeFactory:()=>{runtime++;throw Error('must not start');},curriculumLookupFactory:()=>async()=>{},routeFactory:()=>async()=>{throw Error('must not enter pipeline');}});
  const res={};await handler({method:'POST',headers:{'x-multiplan-initialization-id':id,'x-multiplan-initialization-uncertain':'1'}},res);
  assert.equal(res.status,409);assert.equal(res.body.code,exists?'PLAN_RUN_ALREADY_INITIALIZED':'PLAN_RUN_UNCERTAIN_NOT_FOUND');assert.equal(runtime,0);assert.equal(f.state.posts,exists?1:0);assert.equal(f.state.rows.size,exists?1:0);
 }
});
