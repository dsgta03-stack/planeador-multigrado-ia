import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createR5CoordinatorHeaders,verifyR5CoordinatorRequest,createR5ShadowCoordinatorHeaders,verifyR5ShadowCoordinatorRequest,R5_COORDINATOR_FUNCTION_PATH,R5_COORDINATOR_CHECKPOINT_PATH,R5_COORDINATOR_SHADOW_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';

test('hosted Edge short paths preserve the signed wire path and exact worker scope',async()=>{
 const key=Buffer.alloc(32,17).toString('base64url');
 const body=JSON.stringify({operation:'read_canonical_context',delivery:'coordinator'});
 const expectedPath=R5_COORDINATOR_FUNCTION_PATH;
 const edgePath=expectedPath.slice('/functions/v1'.length);
 const headers=await createR5CoordinatorHeaders({key,pathname:expectedPath,nonce:randomUUID(),rawBody:body});
 const verify=(path,options={})=>verifyR5CoordinatorRequest({request:req(path,body,headers),rawBody:body,key,expectedPath,...options});
 assert.ok(await verify(edgePath));
 assert.ok(await verify(expectedPath));
 assert.equal(await verify(edgePath+'/different'),null);
 assert.equal(await verify(edgePath+'?x=y'),null);
 assert.equal(await verify(edgePath,{expectedPath:R5_COORDINATOR_CHECKPOINT_PATH}),null);
 let diagnostic;
 assert.equal(await verify(edgePath,{rawBody:body+' ',onSafeFailure:code=>{diagnostic=code;}}),null);
 assert.equal(diagnostic,'R5_COORDINATOR_SIGNATURE_REJECTED');
 const cpBody=JSON.stringify({operation:'initialize_stage_attempt',delivery:'coordinator'});
 const cpPath=R5_COORDINATOR_CHECKPOINT_PATH;
 const cpHeaders=await createR5CoordinatorHeaders({key,pathname:cpPath,nonce:randomUUID(),rawBody:cpBody});
 assert.ok(await verifyR5CoordinatorRequest({request:req(cpPath.slice('/functions/v1'.length),cpBody,cpHeaders),rawBody:cpBody,key,expectedPath:cpPath}));
});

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

test('Shadow coordinator verifier accepts hosted Edge short path and internal http scheme while keeping host and wire audience pinned',async()=>{
 const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const body=JSON.stringify({delivery:'coordinator',task:'EVIDENCE_READ',owner_id:owner,run_id:run,request_id:randomUUID(),part:'result'});
 const headers=await createR5ShadowCoordinatorHeaders({key,pathname:R5_COORDINATOR_SHADOW_PATH,nonce:randomUUID(),rawBody:body});
 const shortPath=R5_COORDINATOR_SHADOW_PATH.slice('/functions/v1'.length);
 assert.ok(await verifyR5ShadowCoordinatorRequest({request:new Request(`https://uttzuegoegquowakyfoh.supabase.co${R5_COORDINATOR_SHADOW_PATH}`,{method:'POST',headers,body}),rawBody:body,key}));
 assert.ok(await verifyR5ShadowCoordinatorRequest({request:new Request(`https://uttzuegoegquowakyfoh.supabase.co${shortPath}`,{method:'POST',headers,body}),rawBody:body,key}));
 assert.ok(await verifyR5ShadowCoordinatorRequest({request:new Request(`http://uttzuegoegquowakyfoh.supabase.co${shortPath}`,{method:'POST',headers,body}),rawBody:body,key}));
 assert.equal(await verifyR5ShadowCoordinatorRequest({request:new Request(`https://dvcrwzxznuqongutnifn.supabase.co${shortPath}`,{method:'POST',headers,body}),rawBody:body,key}),null);
 assert.equal(await verifyR5ShadowCoordinatorRequest({request:new Request(`https://uttzuegoegquowakyfoh.supabase.co:8443${shortPath}`,{method:'POST',headers,body}),rawBody:body,key}),null);
 assert.equal(await verifyR5ShadowCoordinatorRequest({request:new Request(`https://uttzuegoegquowakyfoh.supabase.co${shortPath}/extra`,{method:'POST',headers,body}),rawBody:body,key}),null);
 assert.equal(await verifyR5ShadowCoordinatorRequest({request:new Request(`https://uttzuegoegquowakyfoh.supabase.co${shortPath}`,{method:'POST',headers,body:body+' '}),rawBody:body+' ',key}),null);
});
