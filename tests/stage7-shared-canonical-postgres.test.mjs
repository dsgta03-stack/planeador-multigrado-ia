// Real LOCAL PostgreSQL; Auth responses are simulated, not real JWT verification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {scenario} from './stage7-process-recovery-postgres.test.mjs';
import {fixture} from './fixtures/stage-recovery-synthetic.mjs';
import {createLabPostgresTransport,createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createLabPostgresCanonicalContext} from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {openCanonicalRecoveryContext} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {canonical,hash,sourceBinding,snapshotHash} from '../shadow/project-blueprint-v1/contracts.mjs';
import {verifyExistingRecoveryOwner} from '../lib/v0125/recovery-ownership.mjs';
const enabled=process.env.MULTIPLAN_STAGE7_SHARED_CANONICAL==='1';
const text=x=>`convert_from(decode('${Buffer.from(x).toString('hex')}','hex'),'UTF8')`;
const versions={driver_contract:'STAGE7_PROCESS_PROOF_V1',canonical_store:'POSTGRES_CANONICAL_V1'};
const rpc=x=>`SELECT json_build_object('lab_result',${x});`;
const setup=()=>{
 const s=scenario(),transport=createLabPostgresTransport({...s.cfg,labOnly:true});
 const store=createLabPostgresCanonicalContext({...s.cfg,transport,labOnly:true});
 const open=(extra={})=>openCanonicalRecoveryContext({store,owner:s.cfg.actor,run_id:s.cfg.runId,versions,...extra});
 return {...s,transport,store,open};
};
const results=[];
test('Shared canonical PostgreSQL authorization and integrity',{skip:!enabled,timeout:240000},async t=>{
 await t.test('concurrent initial creates are idempotent and preserve exact certified hashes',async()=>{
  const s=setup(),src=fixture().src;
  const [a,b]=await Promise.all([s.open({initialize:true,sources:src}),s.open({initialize:true,sources:src})]);
  assert.deepEqual(a,b);assert.equal(a.sources_hash,hash(src));assert.deepEqual((await s.open()).sources,src);
  const count=await s.transport(rpc(`(SELECT count(*) FROM multiplan_recovery.read_canonical_context('${s.cfg.runId}','${s.cfg.attemptId}') WHERE true)`));assert.equal(count,1);
  await assert.rejects(s.store.exclusive(io=>io.write({...a,sources_hash:'0'.repeat(64)})),/CANONICAL_CONTEXT_BINDING_MISMATCH/);
  await assert.rejects(s.transport(rpc(`multiplan_recovery.put_canonical_context('${s.cfg.runId}','${s.cfg.attemptId}',${text(canonical(a))},'${'0'.repeat(64)}',${text(canonical(a.sources))})`)),/CANONICAL_CONTEXT_CORRUPT/);
  const changed=structuredClone(a);changed.sources.methodology.methodology_decision_id=randomUUID();changed.sources_hash=hash(changed.sources);changed.source_bindings=sourceBinding(changed.sources);
  await assert.rejects(s.store.exclusive(io=>io.write(changed)),/CANONICAL_CONTEXT_IMMUTABLE/);
  const altered=structuredClone(src);altered.curriculum.pdas[0].pda_official+=' Synthetic unauthorized alteration.';altered.curriculum.snapshot_hash=snapshotHash(altered.curriculum);
  await assert.rejects(s.open({initialize:true,sources:altered}),/CANONICAL_CONTEXT_IMMUTABLE/);
  await assert.rejects(s.open({versions:{...versions,driver_contract:'CHANGED'}}),/VERSION_MISMATCH/);
  results.push({scenario:'immutable-create',run_id:s.cfg.runId,attempt_id:s.cfg.attemptId,context_hash:hash(a),sources_hash:a.sources_hash});
 });
 await t.test('other owner, absent identity and browser role cannot read or write',async()=>{
  const s=setup();await s.open({initialize:true,sources:fixture().src});
  const b=createLabPostgresTransport({...s.cfg,actor:'20000000-0000-4000-8000-000000000002',labOnly:true});
  await assert.rejects(b(rpc(`multiplan_recovery.read_canonical_context('${s.cfg.runId}','${s.cfg.attemptId}')`)),/RECOVERY_FORBIDDEN/);
  const raw=(await s.open());
  await assert.rejects(b(rpc(`multiplan_recovery.put_canonical_context('${s.cfg.runId}','${s.cfg.attemptId}',${text(canonical(raw))},'${hash(raw)}',${text(canonical(raw.sources))})`)),/RECOVERY_FORBIDDEN/);
  await assert.rejects(s.transport("SELECT set_config('request.jwt.claim.sub','',true); SELECT set_config('request.jwt.claims','{}',true);"+rpc(`multiplan_recovery.read_canonical_context('${s.cfg.runId}','${s.cfg.attemptId}')`)),/RECOVERY_FORBIDDEN/);
  // Installer connection is used ONLY to enter the actual unprivileged browser
  // role; it is not the connection used for any worker or ownership assertion.
  assert.throws(()=>execFileSync(s.cfg.psql,['-X','-w','-qAt','-h','127.0.0.1','-p',String(s.cfg.port),'-U','postgres','-d',s.cfg.database,'-v','ON_ERROR_STOP=1','-c',`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${s.cfg.actor}',true); SELECT multiplan_recovery.read_canonical_context('${s.cfg.runId}','${s.cfg.attemptId}'); COMMIT;`],{windowsHide:true,stdio:['ignore','pipe','pipe']}),error=>/permission denied for schema multiplan_recovery/.test(String(error.stderr)));
  await assert.rejects(s.transport(`SELECT * FROM multiplan_recovery.canonical_contexts;`),/LAB_POSTGRES_TRANSACTION_FAILED/);
  await assert.rejects(s.transport(rpc(`multiplan_recovery.read_canonical_context('${s.cfg.runId}','${randomUUID()}')`)),/ATTEMPT_MISMATCH/);
  // Login itself has no administrative powers and cannot SET ROLE to the owner.
  await assert.rejects(s.transport('RESET ROLE; SET LOCAL ROLE multiplan_recovery_owner;'),/LAB_POSTGRES_TRANSACTION_FAILED/);
  const attrs=await s.transport(rpc("(SELECT jsonb_build_object('superuser',rolsuper,'bypassrls',rolbypassrls,'createrole',rolcreaterole,'createdb',rolcreatedb) FROM pg_roles WHERE rolname=session_user)"));
  assert.deepEqual(attrs,{superuser:false,bypassrls:false,createrole:false,createdb:false});
 });
 await t.test('missing canonical context remains missing despite checkpoint source copies',async()=>{
  const s=setup();await assert.rejects(s.open(),/CANONICAL_CONTEXT_NOT_PERSISTED/);assert.deepEqual(s.counts(),Object.fromEntries(Object.keys(s.counts()).map(k=>[k,0])));
 });
 await t.test('failed canonical COMMIT prevents every provider dispatch',async()=>{
  const s=setup();await s.run('initial-canonical-write-failure');assert.equal(s.events().at(-1).error,'LAB_POSTGRES_TRANSACTION_FAILED');assert.ok(Object.values(s.counts()).every(n=>n===0));assert.equal(await s.store.exclusive(io=>io.read()),null);
 });
 await t.test('rollback and lost acknowledgement preserve atomic immutable context',async()=>{
  const s=setup(),f=fixture();
  const broken=createLabPostgresCanonicalContext({...s.cfg,labOnly:true,transport:(sql)=>s.transport(sql,{beforeCommitSql:'SELECT 1/0;'})});
  await assert.rejects(openCanonicalRecoveryContext({store:broken,owner:s.cfg.actor,run_id:s.cfg.runId,versions,initialize:true,sources:f.src}),/LAB_POSTGRES_TRANSACTION_FAILED/);
  assert.equal(await s.store.exclusive(io=>io.read()),null);
  let lost=false;
  const uncertain=createLabPostgresCanonicalContext({...s.cfg,labOnly:true,transport:async sql=>{const r=await s.transport(sql);if(sql.includes('put_canonical_context')&&!lost){lost=true;throw Error('SYNTHETIC_RESPONSE_LOST_AFTER_COMMIT');}return r;}});
  await assert.rejects(openCanonicalRecoveryContext({store:uncertain,owner:s.cfg.actor,run_id:s.cfg.runId,versions,initialize:true,sources:f.src}),/SYNTHETIC_RESPONSE_LOST/);
  assert.equal((await s.open()).sources_hash,hash(f.src));assert.equal((await s.open({initialize:true,sources:f.src})).sources_hash,hash(f.src));
  assert.ok(Object.values(s.counts()).every(n=>n===0));
 });
 await t.test('checkpoint initiation requires original canonical record and matching bindings',async()=>{
  const s=setup(),f=fixture(),record=await s.open({initialize:true,sources:f.src});
  const bindings={owner:s.cfg.actor,run_id:s.cfg.runId,attempt_id:s.cfg.attemptId,sources_hash:record.sources_hash,code_version:record.code_version,canonical_context_hash:'0'.repeat(64),versions};
  const version={checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:record.code_version};
  await assert.rejects(s.transport(rpc(`multiplan_recovery.create_stage_attempt('${s.cfg.attemptId}','${s.cfg.runId}',${text(JSON.stringify(f.src))}::jsonb,${text(JSON.stringify(bindings))}::jsonb,${text(JSON.stringify(version))}::jsonb)`)),/CANONICAL_CONTEXT_BINDING_MISMATCH/);
 });
 await t.test('existing Auth boundary ignores client owner assertions and rejects unverified sessions',async()=>{
  const s=setup(),input={authorization:'Bearer synthetic-test-only',run_id:s.cfg.runId,publishableKey:'sb_publishable_synthetic-test-only',user_id:s.cfg.actor};
  let requests=0;
  await assert.rejects(verifyExistingRecoveryOwner({...input,fetchImpl:async()=>{requests++;return Response.json({},{status:401});}}),/RECOVERY_AUTH_REQUIRED/);assert.equal(requests,1);
  await assert.rejects(verifyExistingRecoveryOwner({...input,fetchImpl:async url=>url.includes('/auth/')?Response.json({id:'20000000-0000-4000-8000-000000000002'}):Response.json([{run_id:s.cfg.runId,user_id:s.cfg.actor}])}),/RECOVERY_OWNED_RUN_NOT_FOUND/);
  const identity=await verifyExistingRecoveryOwner({...input,user_id:'forged',fetchImpl:async url=>url.includes('/auth/')?Response.json({id:s.cfg.actor}):Response.json([{run_id:s.cfg.runId,user_id:s.cfg.actor}])});assert.equal(identity.owner,s.cfg.actor);
 });
 await t.test('pending request cannot be replaced with a new ID during recovery',async()=>{
  const s=setup();await s.run('initial-fetch-unknown');const before=s.counts(),state=await s.head();
  const store=createLabPostgresReviewCheckpoint({...s.cfg,transport:s.transport,labOnly:true,stageMode:true,resume:true,leaseSeconds:6});
  await store.exclusive(async io=>{const saved=await io.read(),d=saved.data,id=d.review_state.data.families.METHODOLOGY.request_id,newId='sessiongraph-review-methodology-'+randomUUID();d.review_state.data.families.METHODOLOGY.request_id=newId;d.provider_operations[newId]={...d.provider_operations[id],operation_id:newId,request_id:newId};delete d.provider_operations[id];await assert.rejects(io.write(d));});
  await s.run('resume');assert.deepEqual(s.counts(),before);assert.equal((await s.head()).review_state.data.families.METHODOLOGY.request_id,state.review_state.data.families.METHODOLOGY.request_id);
 });
 await t.test('second instance with empty local directory recovers committed result and real gates',async()=>{
  const s=setup(),remoteDirectory=join(s.cfg.directory,'simulated-provider-only');mkdirSync(remoteDirectory);
  s.cfg.remoteDirectory=remoteDirectory;writeFileSync(join(s.cfg.directory,'config.json'),JSON.stringify(s.cfg));
  const first=await s.run('initial-result-commit-crash');assert.equal(first.code,75);
  const before=await s.head(),id=before.review_state.data.families.METHODOLOGY.request_id;
  assert.equal(before.provider_operations[id].state,'COMPLETED');
  // PENDING was committed before dispatch (worker checks it). The 202 acceptance
  // is also committed before polling; the crash is after durable result COMMIT.
  assert.equal(before.review_state.data.families.METHODOLOGY.status,'ACCEPTED');
  assert.ok(s.events().some(e=>e.stage==='METHODOLOGY'&&e.commit_observed===true));
  const dirB=join(s.cfg.directory,'independent-instance-B');mkdirSync(dirB);const configB=join(dirB,'config.json');writeFileSync(configB,JSON.stringify({...s.cfg,directory:dirB}));
  await new Promise(r=>setTimeout(r,6700));
  const {stderr}=await promisify(execFile)(process.execPath,['tests/fixtures/stage7-process-worker.mjs',configB,'resume'],{windowsHide:true});assert.equal(stderr,'');
  const eventsB=readFileSync(join(dirB,'events.jsonl'),'utf8').trim().split('\n').map(JSON.parse),result=eventsB.findLast(e=>e.result),after=await s.head();
  assert.equal(result.result,'READY_FOR_TEACHER');assert.equal(result.gate,'PASS');assert.equal(result.critical,'PASS');
  assert.deepEqual(eventsB.filter(e=>e.kind==='send').map(e=>e.stage),['FUNCTIONAL']);
  assert.equal(eventsB.filter(e=>e.kind==='read').length,1); // FUNCTIONAL only; METHODOLOGY already committed.
  assert.equal(after.review_state.data.families.METHODOLOGY.request_id,id);assert.equal(hash(after.sources),hash(before.sources));
  assert.equal(after.review_state.data.snapshot.graph_hash,before.review_state.data.snapshot.graph_hash);
  assert.deepEqual(readdirSync(dirB).sort(),['config.json','events.jsonl']);assert.equal(readdirSync(s.cfg.directory).includes('canonical'),false);
  assert.ok(eventsB.some(e=>e.boundary==='SIMULATED_AUTH_OWNERSHIP_VERIFIED'));
  assert.notEqual(s.events()[0].pid,eventsB[0].pid);
  const canonicalRecord=await s.open();assert.equal(hash(canonicalRecord),after.bindings.canonical_context_hash);
  const providerCalls=e=>e.filter(x=>x.kind==='send'&&x.stage!=='PROJECT_BLUEPRINT'||x.inner_blueprint_task).length;
  results.push({scenario:'independent-empty-directory',run_id:s.cfg.runId,attempt_id:s.cfg.attemptId,request_id:id,pid_A:s.events()[0].pid,pid_B:eventsB[0].pid,context_hash:after.bindings.canonical_context_hash,graph_hash:result.graph_hash,before_provider_calls:providerCalls(s.events()),after_provider_calls:providerCalls(eventsB),result:result.result,gates:{session:result.gate,critical:result.critical}});
 });
 writeFileSync('artifacts/stage7-shared-canonical-proof/authorization-evidence.json',JSON.stringify(results,null,2));
});
