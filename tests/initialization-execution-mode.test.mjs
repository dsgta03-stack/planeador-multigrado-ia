import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitializationExecutionServer,verifyInitializationHttps,AUTHORIZED_INITIALIZATION_ID as id} from '../scripts/initialization-test-execution.mjs';
import {syntheticInitializationInput} from '../lib/consolidation-r1/initialization-test-route.mjs';
async function run(fn,{enabled=true,statuses=[]}={}){
 const calls=[];
 const server=createInitializationExecutionServer({env:{MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED:enabled?'1':'0',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic'},fetchImpl:async(url,init)=>{
  assert.equal(url,'https://dvcrwzxznuqongutnifn.supabase.co/functions/v1/initialize-plan-run-v1');assert.equal(init.headers.authorization,'Bearer synthetic');calls.push(JSON.parse(init.body));
  const status=statuses.shift()??201;if(status==='lost')throw Error('synthetic lost response');
  const code={201:'PLAN_RUN_INITIALIZED',200:'PLAN_RUN_ALREADY_INITIALIZED',409:'PLAN_RUN_INITIALIZATION_CONFLICT',403:'PLAN_RUN_TEST_ACCESS_DENIED',404:'PLAN_RUN_PREFLIGHT_DISABLED'}[status];
  return new Response(JSON.stringify({code,run_id:id,initialization_status:status===201?'CREATED':'EXISTING'}),{status});
 }});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 const send=(body={initialization_id:id})=>fetch(base+'/api/initialization-persistence-test',{method:'POST',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify(body)});
 try{await fn({base,send,calls});}finally{await new Promise(r=>server.close(r));}
}
test('execution OFF: no forwarding, including authenticated direct request',()=>run(async({send,calls})=>{assert.equal((await send()).status,423);assert.equal(calls.length,0);},{enabled:false}));
test('optional same-process HTTPS check sends one GET without credentials or data',async()=>{let calls=0;assert.equal(await verifyInitializationHttps(async(url,init)=>{calls++;assert.ok(url.endsWith('/initialize-plan-run-v1'));assert.deepEqual(Object.keys(init).sort(),['method','signal']);assert.equal(init.method,'GET');return new Response('{}',{status:401});}),401);assert.equal(calls,1);await assert.rejects(verifyInitializationHttps(async()=>new Response('{}',{status:503})));});
test('opening page/health starts nothing; UUID is fixed; generation paths closed',()=>run(async({base,calls})=>{
 const page=await(await fetch(base)).text();assert.ok(page.includes(id));assert.ok(!page.includes('crypto.randomUUID()'));assert.equal((await fetch(base+'/health')).status,200);
 for(const path of ['/api/gemini-plan','/api/certified-plan','/api/v0125/unified-plan','/api/retrieve'])assert.equal((await fetch(base+path,{method:'POST'})).status,404);assert.equal(calls.length,0);
}));
test('foreign UUID and client owner rejected without forwarding',()=>run(async({send,calls})=>{assert.equal((await send({initialization_id:'30000000-0000-4000-8000-000000000001'})).status,403);assert.equal((await send({initialization_id:id,user_id:'untrusted'})).status,400);assert.equal(calls.length,0);}));
test('201 then 200 then409 use same UUID and fixed synthetic variants',()=>run(async({send,calls})=>{
 assert.equal((await send()).status,201);assert.equal((await send()).status,200);assert.equal((await send({initialization_id:id,conflict_probe:true})).status,409);assert.equal(calls.length,3);assert.ok(calls.every(c=>c.initialization_id===id));assert.deepEqual(calls[0].input_json,syntheticInitializationInput);assert.deepEqual(calls[1],calls[0]);assert.notDeepEqual(calls[2].input_json,calls[0].input_json);
},{statuses:[201,200,409]}));
for(const status of [403,404])test(`upstream${status} preserved, no automatic retry`,()=>run(async({send,calls})=>{assert.equal((await send()).status,status);assert.equal(calls.length,1);},{statuses:[status]}));
test('lost response503 is not retried automatically; explicit retry keeps UUID',()=>run(async({send,calls})=>{assert.equal((await send()).status,503);assert.equal(calls.length,1);assert.equal((await send()).status,200);assert.equal(calls[0].initialization_id,calls[1].initialization_id);},{statuses:['lost',200]}));
test('conflict cannot be first; discard success keeps same ID',()=>run(async({send,calls})=>{assert.equal((await send({initialization_id:id,conflict_probe:true})).status,409);assert.equal(calls.length,0);assert.equal((await send()).status,201);const r=await send({initialization_id:id,discard_response:true});assert.equal(r.status,503);assert.equal((await r.json()).code,'TEST_RESPONSE_DISCARDED');assert.equal((await send()).status,200);assert.ok(calls.every(c=>c.initialization_id===id));},{statuses:[201,200,200]}));
