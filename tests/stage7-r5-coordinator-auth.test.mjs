import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createR5CoordinatorHeaders,verifyR5CoordinatorRequest,R5_COORDINATOR_FUNCTION_PATH,R5_COORDINATOR_CHECKPOINT_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';

const key=randomBytes(32).toString('base64url');
const run='11111111-1111-4111-8111-111111111111',attempt='22222222-2222-4222-8222-222222222222';
function req(path,body,headers){return new Request(`https://uttzuegoegquowakyfoh.supabase.co${path}`,{method:'POST',headers,body});}

test('coordinator HMAC is limited to exact LAB paths and operations',async()=>{
 const body=JSON.stringify({operation:'read_bundle',run_id:run,attempt_id:attempt,delivery:'coordinator'});
 const headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:randomUUID(),rawBody:body});
 assert.ok(await verifyR5CoordinatorRequest({request:req(R5_COORDINATOR_FUNCTION_PATH,body,headers),rawBody:body,key}));
 const initBody=JSON.stringify({operation:'initialize_stage_attempt',run_id:run,attempt_id:attempt,request_id:randomUUID(),delivery:'coordinator'});
 const cpHeaders=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_CHECKPOINT_PATH,nonce:randomUUID(),rawBody:initBody});
 assert.ok(await verifyR5CoordinatorRequest({request:req(R5_COORDINATOR_CHECKPOINT_PATH,initBody,cpHeaders),rawBody:initBody,key}));
 const continueBody=JSON.stringify({operation:'continue_dynamic_attempt',run_id:run,attempt_id:attempt,delivery:'coordinator'});
 const continueHeaders=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_CHECKPOINT_PATH,nonce:randomUUID(),rawBody:continueBody});
 assert.ok(await verifyR5CoordinatorRequest({request:req(R5_COORDINATOR_CHECKPOINT_PATH,continueBody,continueHeaders),rawBody:continueBody,key}));
 for(const [path,payload] of [[R5_COORDINATOR_FUNCTION_PATH,JSON.stringify({operation:'arbitrary_sql',delivery:'coordinator'})],[R5_COORDINATOR_CHECKPOINT_PATH,JSON.stringify({operation:'append_stage_state',delivery:'coordinator'})],[R5_COORDINATOR_CHECKPOINT_PATH,JSON.stringify({operation:'read_state',delivery:'coordinator'})],[R5_COORDINATOR_FUNCTION_PATH,initBody]]){
  await assert.rejects(createR5CoordinatorHeaders({key,pathname:path,nonce:randomUUID(),rawBody:payload}),/R5_COORDINATOR_BINDING_INVALID/);
 }
});

test('coordinator proof rejects body alteration, absent signature, expiry and replay is passed to durable SQL nonce',async()=>{
 const body=JSON.stringify({operation:'read_bundle',run_id:run,attempt_id:attempt,delivery:'coordinator'}),nonce=randomUUID();
 const headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce,rawBody:body,timestamp:Math.floor(Date.now()/1000)});
 const signed=req(R5_COORDINATOR_FUNCTION_PATH,body,headers);
 assert.ok(await verifyR5CoordinatorRequest({request:signed,rawBody:body,key}));
 assert.equal(await verifyR5CoordinatorRequest({request:req(R5_COORDINATOR_FUNCTION_PATH,body,{}),rawBody:body,key}),null);
 assert.equal(await verifyR5CoordinatorRequest({request:signed,rawBody:body+' ',key}),null);
 assert.equal(await verifyR5CoordinatorRequest({request:signed,rawBody:body,key,nowSeconds:Math.floor(Date.now()/1000)+31}),null);
 // The verifier is stateless by design; SQL consumes this jti atomically in
 // the same transaction as the RPC. It must not pretend HMAC verification
 // alone provides replay protection.
 assert.equal(headers['x-multiplan-r5-nonce'],nonce);
});
