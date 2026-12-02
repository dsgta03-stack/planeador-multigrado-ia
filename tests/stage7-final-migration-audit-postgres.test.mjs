import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './stage7-process-recovery-postgres.test.mjs';
import {fixture} from './fixtures/stage-recovery-synthetic.mjs';
import {openCanonicalRecoveryContext} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {createLabPostgresTransport} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle} from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {hash} from '../shadow/project-blueprint-v1/contracts.mjs';
const enabled=process.env.MULTIPLAN_STAGE7_TEST_DATABASE==='multiplan_recovery_test_lab_audit_20261124';
const json=x=>`convert_from(decode('${Buffer.from(JSON.stringify(x)).toString('hex')}','hex'),'UTF8')::jsonb`;
async function setup(){const s=scenario(),sources=fixture().src,transport=createLabPostgresTransport({...s.cfg,labOnly:true}),versions={driver_contract:'AUDIT_V1',canonical_store:'POSTGRES_CANONICAL_V1'},store=createLabPostgresCanonicalContext({...s.cfg,transport,labOnly:true});
 const c=await openCanonicalRecoveryContext({store,owner:s.cfg.actor,run_id:s.cfg.runId,versions,sources,initialize:true});
 const bindings={owner:s.cfg.actor,run_id:s.cfg.runId,attempt_id:s.cfg.attemptId,sources_hash:c.sources_hash,code_version:c.code_version,canonical_context_hash:hash(c),versions};
 const attemptVersions={checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:c.code_version,canonical_versions:versions};
 const create=(b=bindings,v=attemptVersions)=>transport(`SELECT json_build_object('lab_result',multiplan_recovery.create_stage_attempt('${s.cfg.attemptId}','${s.cfg.runId}',${json(sources)},${json(b)},${json(v)}));`);
 return {...s,transport,store,c,bindings,attemptVersions,create};}
test('Final migration audit on real PostgreSQL',{skip:!enabled,timeout:60000},async t=>{
 for(const change of ['missing','wrong_code','wrong_canonical','extra'])await t.test('reject attempts.versions '+change,async()=>{
  const s=await setup(),v=structuredClone(s.attemptVersions);
  if(change==='missing')delete v.canonical_versions;
  if(change==='wrong_code')v.code_version='0'.repeat(64);
  if(change==='wrong_canonical')v.canonical_versions.driver_contract='OTHER';
  if(change==='extra')v.unapproved=true;
  await assert.rejects(s.create(s.bindings,v),/CANONICAL_CONTEXT_BINDING_MISMATCH/);
 });
 await t.test('shared context rejects removal of marker from every attempt field',async()=>{
  const s=await setup(),b=structuredClone(s.bindings),v=structuredClone(s.attemptVersions);
  delete b.versions.canonical_store;delete v.canonical_versions.canonical_store;
  await assert.rejects(s.create(b,v),/CANONICAL_CONTEXT_BINDING_MISMATCH/);
 });
 await t.test('canonical registration cannot omit the shared marker',async()=>{
  const s=scenario(),transport=createLabPostgresTransport({...s.cfg,labOnly:true}),store=createLabPostgresCanonicalContext({...s.cfg,transport,labOnly:true});
  await assert.rejects(openCanonicalRecoveryContext({store,owner:s.cfg.actor,run_id:s.cfg.runId,versions:{driver_contract:'OMITTED'},sources:fixture().src,initialize:true}),/CANONICAL_CONTEXT_BINDING_MISMATCH/);
 });
 await t.test('revision zero is explicit non-resumable and creates no checkpoint',async()=>{
  const s=await setup();await s.create();
  await assert.rejects(readLabPostgresRecoveryBundle({...s.cfg,transport:s.transport,labOnly:true}),/RECOVERY_CHECKPOINT_NOT_PERSISTED/);
  const state=await s.transport(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${s.cfg.attemptId}'));`);
  assert.equal(state.revision,0);assert.equal(state.payload,null);assert.ok(Object.values(s.counts()).every(n=>n===0));
 });
 await t.test('legacy attempt without canonical enrollment retains its original version contract',async()=>{
  const s=scenario(),transport=createLabPostgresTransport({...s.cfg,labOnly:true}),sources=fixture().src;
  const bindings={owner:s.cfg.actor,run_id:s.cfg.runId,attempt_id:s.cfg.attemptId,sources_hash:hash(sources),code_version:'a'.repeat(64)};
  const versions={checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:bindings.code_version};
  await transport(`SELECT json_build_object('lab_result',multiplan_recovery.create_stage_attempt('${s.cfg.attemptId}','${s.cfg.runId}',${json(sources)},${json(bindings)},${json(versions)}));`);
  const state=await transport(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${s.cfg.attemptId}'));`);assert.deepEqual(state.versions,versions);assert.equal(state.revision,0);
 });
 await t.test('bundle client rejects adulterated attempts.versions, independently of bindings',async()=>{
  const s=scenario();await s.run('initial-fetch-unknown');const transport=createLabPostgresTransport({...s.cfg,labOnly:true});
  await assert.rejects(readLabPostgresRecoveryBundle({...s.cfg,labOnly:true,transport:async sql=>{const b=await transport(sql);b.checkpoint.versions.canonical_versions={driver_contract:'OTHER'};return b;}}),/RECOVERY_VERSION_OR_BINDING_MISMATCH/);
 });
});
