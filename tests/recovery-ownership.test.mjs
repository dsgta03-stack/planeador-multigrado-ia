import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyExistingRecoveryOwner} from '../lib/v0125/recovery-ownership.mjs';
// Synthetic protocol tests, not proof of real JWT verification or deployed RLS.
const user='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',run='10000000-0000-4000-8000-000000000001';
const base={authorization:'Bearer synthetic-token-not-a-real-JWT',run_id:run,publishableKey:'sb_publishable_synthetic_fixture'};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
function api(auth={id:user},rows=[{run_id:run,user_id:user}]){const calls=[];return {calls,fetchImpl:async(url,init)=>{calls.push({url,init});return calls.length===1?response(auth):response(rows);}};}
test('verified Auth identity plus matching non-null owned row; GET only, no credentials returned',async()=>{
 const a=api();const result=await verifyExistingRecoveryOwner({...base,...a,owner:other,user_id:other});
 assert.deepEqual(result,{owner:user,run_id:run});assert.ok(Object.isFrozen(result));assert.equal(a.calls.length,2);
 const query=new URL(a.calls[1].url).searchParams;assert.equal(query.get('user_id'),'eq.'+user);assert.equal(query.get('run_id'),'eq.'+run);
 assert.ok(a.calls.every(c=>c.init.method==='GET'&&!c.init.body&&c.init.signal));
 assert.equal(JSON.stringify(result).includes('synthetic'),false);
});
for(const [name,rows] of [['null owner',[{run_id:run,user_id:null}]],['different owner',[{run_id:run,user_id:other}]],['missing or RLS-hidden',[]],['different run',[{run_id:other,user_id:user}]]])test(`reject ${name}`,async()=>{
 await assert.rejects(verifyExistingRecoveryOwner({...base,...api({id:user},rows)}),{code:'RECOVERY_OWNED_RUN_NOT_FOUND'});
});
test('Auth refusal prevents property query, ignores arbitrary provider message',async()=>{
 let calls=0;await assert.rejects(verifyExistingRecoveryOwner({...base,fetchImpl:async()=>{calls++;return response({message:'secret-sentinel'},401);}}),{message:'RECOVERY_AUTH_REQUIRED',status:401});assert.equal(calls,1);
});
test('user metadata cannot replace verified user id',async()=>{
 const a=api({user_metadata:{id:user},id:null});await assert.rejects(verifyExistingRecoveryOwner({...base,...a}),{status:401});assert.equal(a.calls.length,1);
});
test('no run id fails before any Auth or provider send; no row creation',async()=>{
 let calls=0;await assert.rejects(verifyExistingRecoveryOwner({...base,run_id:null,fetchImpl:async()=>{calls++;}}),{code:'RECOVERY_OWNED_RUN_REQUIRED'});assert.equal(calls,0);
});
test('network failure is closed and does not expose exception text',async()=>{
 await assert.rejects(verifyExistingRecoveryOwner({...base,fetchImpl:async()=>{throw Error('private-token-sentinel');}}),{message:'RECOVERY_AUTH_LOOKUP_UNAVAILABLE',status:503});
});
test('malformed Auth response does not reach plan_runs',async()=>{
 let calls=0;await assert.rejects(verifyExistingRecoveryOwner({...base,fetchImpl:async()=>{calls++;return new Response('{broken');}}),{code:'RECOVERY_AUTH_RESPONSE_INVALID'});assert.equal(calls,1);
});
test('privileged key cannot be substituted for publishable key in this boundary',async()=>{
 await assert.rejects(verifyExistingRecoveryOwner({...base,publishableKey:'sb_secret_synthetic_fixture'}),{code:'RECOVERY_AUTH_CONFIGURATION_REQUIRED'});
});
test('Supabase SQL draft preserves tested transaction contract and remains unconnected',()=>{
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const original=read('docs/sql/recovery-checkpoints-v1.proposed.sql'),draft=read('docs/sql/recovery-checkpoints-v1.supabase.proposed.sql');
 const marker='-- Fresh roles only.';
 assert.equal(draft.slice(draft.indexOf(marker)),original.slice(original.indexOf(marker)));
 assert.ok(!draft.includes('ISOLATED_DATABASE_REQUIRED'));assert.match(draft,/PLAN_RUNS_PRIMARY_KEY_REQUIRED/);assert.match(draft,/PLAN_RUNS_AUTH_OWNER_FK_REQUIRED/);
 assert.match(draft,/NOT APPLIED/);
 assert.ok(!read('lib/v0125/unified-preview-server-route.mjs').includes('recovery-ownership'));
});
