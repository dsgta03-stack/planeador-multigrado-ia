import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {signR5IdentityAssertion} from '../supabase/functions/_shared/r5-identity-assertion.mjs';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const run='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const attempt='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const txid='99112233';
const scopes=['read_bundle'];
const b64u=x=>Buffer.from(x).toString('base64url');

test('R5 signer binds verified actor, run, attempt, fixed audience, expiry and one-use jti',async()=>{
 const key=randomBytes(32),env={get:n=>n==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?'local-test-key-v1':n==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?b64u(key):undefined};
 const token=await signR5IdentityAssertion({env,subject:A,runId:run,attemptId:attempt,transactionId:txid,scopes,nowSeconds:1_800_000_000});
 const [payload,signature]=token.split('.');
 assert.ok(payload&&signature);const raw=Buffer.from(payload,'base64url');
 const expected=createHmac('sha256',key).update(raw).digest('base64url');assert.equal(signature,expected);
 const claims=JSON.parse(raw.toString('utf8'));
 assert.deepEqual(claims,{v:'R5_IDENTITY_ASSERTION_V2',iss:'multiplan-stage7-r5-backend',aud:'multiplan-stage7-r5-postgres',scope:scopes,sub:A,run_id:run,attempt_id:attempt,txid,iat:1_800_000_000,exp:1_800_000_045,jti:claims.jti,kid:'local-test-key-v1'});
 assert.match(claims.jti,/^[0-9a-f-]{36}$/i);
});

test('signer refuses absent or short server-only key and invalid bindings',async()=>{
 const missing={get:()=>undefined};
 await assert.rejects(signR5IdentityAssertion({env:missing,subject:A,runId:run,attemptId:attempt,transactionId:txid,scopes}),/R5_ASSERTION_KEY_ID_REQUIRED/);
 const short={get:n=>n==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?'kid':'AQ'};
 await assert.rejects(signR5IdentityAssertion({env:short,subject:A,runId:run,attemptId:attempt,transactionId:txid,scopes}),/R5_ASSERTION_KEY_REQUIRED/);
 const key=b64u(randomBytes(32)),env={get:n=>n.endsWith('_KID')?'kid':key};
 await assert.rejects(signR5IdentityAssertion({env,subject:'not-a-uuid',runId:run,attemptId:attempt,transactionId:txid,scopes}),/R5_ASSERTION_BINDING_INVALID/);
 await assert.rejects(signR5IdentityAssertion({env,subject:A,runId:run,attemptId:attempt,transactionId:txid,scopes:['sql_arbitrary']}),/R5_ASSERTION_SCOPE_INVALID/);
 await assert.rejects(signR5IdentityAssertion({env,subject:A,runId:run,attemptId:attempt,transactionId:'0',scopes}),/R5_ASSERTION_BINDING_INVALID/);
});

test('signer generates a fresh jti for each backend transaction and never logs token material',async t=>{
 const key=b64u(randomBytes(32)),env={get:n=>n.endsWith('_KID')?'kid':key};
 const logs=[];const old=console.log;console.log=(...x)=>logs.push(x.join(' '));
 try{
  const first=await signR5IdentityAssertion({env,subject:A,runId:run,attemptId:attempt,transactionId:txid,scopes});
  const second=await signR5IdentityAssertion({env,subject:A,runId:run,attemptId:attempt,transactionId:txid,scopes});
  assert.notEqual(JSON.parse(Buffer.from(first.split('.')[0],'base64url')).jti,JSON.parse(Buffer.from(second.split('.')[0],'base64url')).jti);
  assert.deepEqual(logs,[]);
 }finally{console.log=old;}
});
