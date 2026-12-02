// LOCAL disposable SQL only. No remote Auth or provider is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {scenario} from './stage7-process-recovery-postgres.test.mjs';
import {readLabPostgresRecoveryBundle} from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {createLabPostgresTransport,createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
const enabled=/^multiplan_recovery_test_lab_(prep|audit)_20261124$/.test(process.env.MULTIPLAN_STAGE7_TEST_DATABASE??'');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const read=(s,transport=createLabPostgresTransport({...s.cfg,labOnly:true}))=>readLabPostgresRecoveryBundle({...s.cfg,transport,labOnly:true});
test('LAB preparation migration and atomic bundle',{skip:!enabled,timeout:240000},async t=>{
 await t.test('unauthorized installer and duplicate installation fail without DDL effects',()=>{
  const s=scenario(),args=['-X','-w','-qAt','-h','127.0.0.1','-p',String(s.cfg.port),'-d',s.cfg.database,'-v','ON_ERROR_STOP=1'];
  const count=()=>execFileSync(s.cfg.psql,[...args,'-U','postgres','-c',"SELECT count(*) FROM pg_proc WHERE pronamespace='multiplan_recovery'::regnamespace;"],{encoding:'utf8'}).trim();
  const before=count(),file='artifacts/recovery-stage7-lab-canonical-20261124/migration.sql';
  assert.throws(()=>execFileSync(s.cfg.psql,[...args,'-U','stage7_lab_context_worker','-f',file],{stdio:['ignore','pipe','pipe']}),e=>String(e.stderr).includes('AUTHORIZED_SCHEMA_OWNER_INSTALLER_REQUIRED'));
  assert.equal(count(),before);
  assert.throws(()=>execFileSync(s.cfg.psql,[...args,'-U','postgres','-f',file],{stdio:['ignore','pipe','pipe']}),e=>String(e.stderr).includes('ADDITIVE_OBJECTS_ALREADY_EXIST_REVIEW_REQUIRED'));
  assert.equal(count(),before);
 });
 await t.test('bundle restores complete sources, checkpoint and IDs without approving recovery itself',async()=>{
  const s=scenario();await s.run('initial-fetch-loss');const bundle=await read(s),d=bundle.checkpoint.data;
  assert.equal(d.review_state.data.families.WORKED.status,'COMPLETED');assert.ok(bundle.operations.length);
  assert.equal(bundle.context.data.sources_hash,d.bindings.sources_hash);const id=d.review_state.data.families.METHODOLOGY.request_id;
  const before=s.counts();await s.run('resume');assert.equal(s.events().filter(e=>e.result).at(-1).result,'READY_FOR_TEACHER');
  for(const k of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED','METHODOLOGY'])assert.equal(s.counts()[k],before[k]);
  assert.equal((await read(s)).checkpoint.data.review_state.data.families.METHODOLOGY.request_id,id);
 });
 await t.test('foreign owner, wrong run and absent claims are denied',async()=>{
  const s=scenario();await s.run('initial-fetch-unknown');
  const b=createLabPostgresTransport({...s.cfg,actor:'20000000-0000-4000-8000-000000000002',labOnly:true});
  await assert.rejects(read(s,b),/RECOVERY_FORBIDDEN/);
  const a=createLabPostgresTransport({...s.cfg,labOnly:true});
  await assert.rejects(read(s,(sql)=>a("SELECT set_config('request.jwt.claim.sub','',true);SELECT set_config('request.jwt.claims','{}',true);"+sql)),/RECOVERY_FORBIDDEN/);
  await assert.rejects(readLabPostgresRecoveryBundle({...s.cfg,runId:'00000000-0000-4000-8000-000000000001',transport:a,labOnly:true}),/RECOVERY_FORBIDDEN/);
 });
 await t.test('UNKNOWN and durable 503 remain non-ready with their original IDs',async()=>{
  for(const mode of ['initial-fetch-unknown','initial-503']){
   const s=scenario();await s.run(mode);const b=await read(s),id=b.checkpoint.data.review_state.data.families.METHODOLOGY.request_id,op=b.checkpoint.data.provider_operations[id];
   assert.equal(op.state,mode==='initial-503'?'FAILED':'UNKNOWN');const before=s.counts();
   await s.run('resume');assert.deepEqual(s.counts(),before);assert.notEqual(s.events().filter(e=>e.result).at(-1).result,'READY_FOR_TEACHER');
  }
 });
 await t.test('corrupt payload or missing reservations reject rather than trigger another read/send',async()=>{
  const s=scenario();await s.run('initial-fetch-unknown');const a=createLabPostgresTransport({...s.cfg,labOnly:true});let calls=0;
  await assert.rejects(read(s,async sql=>{calls++;const b=await a(sql);b.canonical.payload+=' ';return b;}),/CHECKPOINT_DIGEST_MISMATCH/);assert.equal(calls,1);
  await assert.rejects(read(s,async sql=>{const b=await a(sql);b.operations=[];return b;}),/PROVIDER_RESERVATION_CONFLICT/);
 });
 await t.test('repeatable snapshot excludes a checkpoint committed concurrently',async()=>{
  const s=scenario();await s.run('initial-fetch-unknown');const a=createLabPostgresTransport({...s.cfg,labOnly:true}),first=await read(s),key=170024;
  // Isolation must be set by BEGIN, before even the transaction-local claim
  // query. Use the SAME restricted login/role in an independent psql session.
  const sql=`BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE multiplan_recovery_executor; SELECT set_config('request.jwt.claim.sub','${s.cfg.actor}',true); DO $$ BEGIN PERFORM multiplan_recovery.read_bundle('${s.cfg.runId}','${s.cfg.attemptId}'); END $$; SELECT pg_advisory_xact_lock(${key}); SELECT pg_sleep(4); SELECT json_build_object('lab_result',multiplan_recovery.read_bundle('${s.cfg.runId}','${s.cfg.attemptId}')); COMMIT;`;
  const reader=promisify(execFile)(s.cfg.psql,['-X','-w','-qAt','-h','127.0.0.1','-p',String(s.cfg.port),'-U',s.cfg.loginRole,'-d',s.cfg.database,'-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8',windowsHide:true,maxBuffer:17000000}).then(({stdout})=>JSON.parse(stdout.trim().split(/\r?\n/).findLast(x=>x.startsWith('{"lab_result"'))).lab_result);
  let observed=false;for(let n=0;n<20;n++){if(await a(`SELECT json_build_object('lab_result',pg_try_advisory_xact_lock(${key}));`)===false){observed=true;break;}await pause(30);}assert.equal(observed,true);
  const store=createLabPostgresReviewCheckpoint({...s.cfg,transport:a,stageMode:true,resume:true,leaseSeconds:6,labOnly:true});
  await store.exclusive(async io=>{const saved=await io.read();await io.write(saved.data);});
  assert.equal((await reader).checkpoint.revision,first.revision);assert.equal((await read(s)).revision,first.revision+1);
 });
});
