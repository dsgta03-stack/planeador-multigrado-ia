import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from '../artifacts/preflight-tools/deno-cache/npm/registry.npmjs.org/postgres/3.4.3/src/index.js';

const enabled=process.env.MULTIPLAN_STAGE7_R5_KEY_PROVISION_PG==='1';
const port=process.env.STAGE7_R5_PGPORT??'55449',host='127.0.0.1',dbName=process.env.STAGE7_R5_PGDATABASE??'stage7_r5_security_v2_final';
const url=`postgres://postgres@${host}:${port}/${dbName}`,rootUrl=`postgres://stage7_bootstrap@${host}:${port}/${dbName}`;
const loginUrl=`postgres://multiplan_stage7_isolated_login@${host}:${port}/${dbName}`;
const file=new URL('../artifacts/stage7-r5-key-provision-v1/provision-key-helper.sql',import.meta.url);

test('R5 key provisioning helper installs, stores once, and is inaccessible to restricted SQL login',{skip:!enabled,timeout:60000},async()=>{
 const admin=postgres(url,{max:1,prepare:false,ssl:false}),root=postgres(rootUrl,{max:1,prepare:false,ssl:false}),login=postgres(loginUrl,{max:1,prepare:false,ssl:false});
 const kid=`r5-provision-test-${randomUUID()}`,secret=randomBytes(32),activeBefore=[];let helperInstalled=false;
 try{
  const [{version}]=await admin`select current_setting('server_version') as version`;
  assert.equal(version,'17.12');
  activeBefore.push(...(await root`select key_id from multiplan_recovery_isolated.r5_identity_assertion_keys where active`).map(x=>x.key_id));
  await root`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=false where active`;
  await admin.unsafe(await readFile(file,'utf8'));helperInstalled=true;
  const [{result}]=await admin`select multiplan_recovery_isolated.provision_r5_identity_assertion_key(${kid},${secret}) as result`;
  assert.equal(result,'PROVISIONED');
  const [{again}]=await admin`select multiplan_recovery_isolated.provision_r5_identity_assertion_key(${kid},${secret}) as again`;
  assert.equal(again,'ALREADY_PROVISIONED');
  await assert.rejects(admin`select multiplan_recovery_isolated.provision_r5_identity_assertion_key(${kid},${randomBytes(32)})`,e=>e.code==='23505');
  await assert.rejects(admin`select multiplan_recovery_isolated.provision_r5_identity_assertion_key(${kid+'-other'},${randomBytes(32)})`,e=>e.code==='23505');
  const catalog=await root`select has_function_privilege('multiplan_stage7_isolated_login','multiplan_recovery_isolated.provision_r5_identity_assertion_key(text,bytea)','EXECUTE') as can_provision,
      has_table_privilege('multiplan_stage7_isolated_login','multiplan_recovery_isolated.r5_identity_assertion_keys','SELECT') as can_read`;
  assert.deepEqual({...catalog[0]},{can_provision:false,can_read:false});
  await assert.rejects(login`select hmac_secret from multiplan_recovery_isolated.r5_identity_assertion_keys`,e=>e.code==='42501');
  await assert.rejects(login`select multiplan_recovery_isolated.provision_r5_identity_assertion_key('x',decode(repeat('00',32),'hex'))`,e=>e.code==='42501');
  const [{stored_length}]=await root`select octet_length(hmac_secret) as stored_length from multiplan_recovery_isolated.r5_identity_assertion_keys where key_id=${kid}`;
  assert.equal(stored_length,32);
 } finally {
  try{await root`delete from multiplan_recovery_isolated.r5_identity_assertion_keys where key_id=${kid}`;}catch{}
  if(helperInstalled)try{await root.unsafe('drop function if exists multiplan_recovery_isolated.provision_r5_identity_assertion_key(text,bytea)');}catch{}
  if(activeBefore.length)try{await root`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=true where key_id=any(${activeBefore}::text[])`;}catch{}
  await login.end({timeout:3});await admin.end({timeout:3});await root.end({timeout:3});
 }
});
