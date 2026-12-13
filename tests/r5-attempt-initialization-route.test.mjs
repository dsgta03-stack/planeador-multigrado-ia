import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
import {R5_ATTEMPT_INITIALIZATION_FLAG,R5_ATTEMPT_INITIALIZATION_PATH} from '../lib/consolidation-r1/r5-attempt-initialization-route.mjs';

const run='11111111-1111-4111-8111-111111111111';
const requestId='22222222-2222-4222-8222-222222222222';
const tokenA='Bearer synthetic-auth-token-A';

async function serve(options={}){
  const server=createConsolidatedServer(options);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  return {server,url:`http://127.0.0.1:${address.port}${R5_ATTEMPT_INITIALIZATION_PATH}`,close:()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}

async function post(url,{authorization=tokenA,body={run_id:run,request_id:requestId}}={}){
  return fetch(url,{method:'POST',headers:{'content-type':'application/json',...(authorization?{authorization}:{})},body:JSON.stringify(body)});
}

test('R5 HTTP route is disabled by default before parsing, auth, or initializer invocation',async t=>{
  let calls=0;
  const app=await serve({r5AttemptInitializer:async()=>{calls++;throw Error('must not run');}});t.after(app.close);
  const response=await post(app.url,{authorization:null,body:{malformed:'ignored while disabled'}});
  assert.equal(response.status,404);assert.deepEqual(await response.json(),{code:'R5_INITIALIZATION_DISABLED'});assert.equal(calls,0);
});

test('R5 HTTP route allows only run_id/request_id and returns a receipt, never private bundle data',async t=>{
  const calls=[];let first=true;
  const initializer=async input=>{
    calls.push(input);
    if(input.authorization!=='Bearer synthetic-auth-token-A')throw Object.assign(Error('R5_LOCAL_RLS_OWNERSHIP_DENIED'),{code:'R5_LOCAL_RLS_OWNERSHIP_DENIED'});
    return {status:first?(first=false,'CREATED'):'EXISTING',run_id:run,attempt_id:'33333333-3333-5333-8333-333333333333',request_id:requestId,graph_id:'44444444-4444-5444-8444-444444444444',revision:1,provider_operation_count:0,sources_hash:'a'.repeat(64),private_bundle:{payload:'secret'},sources:{curriculum:'private'}};
  };
  const app=await serve({env:{[R5_ATTEMPT_INITIALIZATION_FLAG]:'1'},r5AttemptInitializer:initializer});t.after(app.close);
  for(const [name,value] of Object.entries({sources:{},owner:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',input_json:{},attempt_id:run,hashes:{},versions:{}})){
    const extra=await post(app.url,{body:{run_id:run,request_id:requestId,[name]:value}});
    assert.equal(extra.status,400,name);assert.deepEqual(await extra.json(),{code:'R5_INITIALIZATION_REQUEST_INVALID'});assert.equal(calls.length,0,name);
  }
  const noJwt=await post(app.url,{authorization:null});assert.equal(noJwt.status,401);assert.equal(calls.length,0);
  const created=await post(app.url);assert.equal(created.status,201);const receipt=await created.json();
  assert.equal(receipt.status,'CREATED');assert.equal(receipt.run_id,run);assert.equal(receipt.request_id,requestId);
  assert.equal('private_bundle' in receipt,false);assert.equal('sources' in receipt,false);
  const repeated=await post(app.url);assert.equal(repeated.status,200);assert.equal((await repeated.json()).status,'EXISTING');
  assert.deepEqual(calls.map(x=>Object.keys(x).sort()),[['authorization','request_id','run_id'],['authorization','request_id','run_id']]);
});

test('R5 HTTP route hides cross-owner denial details and never echoes error text',async t=>{
  const app=await serve({env:{[R5_ATTEMPT_INITIALIZATION_FLAG]:'1'},r5AttemptInitializer:async()=>{throw Object.assign(Error('private SQL text, bearer token, and row details'),{code:'R5_LOCAL_RLS_OWNERSHIP_DENIED'});}});t.after(app.close);
  const response=await post(app.url);assert.equal(response.status,404);assert.deepEqual(await response.json(),{code:'R5_LOCAL_RLS_OWNERSHIP_DENIED'});
});

test('R5 HTTP route rejects unsupported methods and fails closed when runtime initializer is absent',async t=>{
  const app=await serve({env:{[R5_ATTEMPT_INITIALIZATION_FLAG]:'1'}});t.after(app.close);
  const get=await fetch(app.url,{method:'GET'});assert.equal(get.status,405);assert.equal(get.headers.get('allow'),'POST');assert.deepEqual(await get.json(),{code:'METHOD_NOT_ALLOWED'});
  const postResponse=await post(app.url);assert.equal(postResponse.status,503);assert.deepEqual(await postResponse.json(),{code:'R5_INITIALIZER_UNAVAILABLE'});
});
