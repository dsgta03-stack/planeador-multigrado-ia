// Explicit opt-in; real disposable PostgreSQL, independent Node workers, no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {StringDecoder} from 'node:string_decoder';
import {createLabPostgresTransport} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {hash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';
const enabled=process.env.MULTIPLAN_STAGE7_PROCESS_PROOF==='1';
const shared=process.env.MULTIPLAN_STAGE7_SHARED_CANONICAL==='1';
const root=resolve(shared?'artifacts/stage7-shared-canonical-proof':'artifacts/stage7-process-proof');
const psql=resolve('artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe');
const database=process.env.MULTIPLAN_STAGE7_TEST_DATABASE??'multiplan_recovery_test_managed_grants',port=55443,actor='20000000-0000-4000-8000-000000000001';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export function scenario(overrides={}){
 const runId=overrides.runId??randomUUID(),attemptId=randomUUID(),directory=join(root,attemptId);mkdirSync(directory,{recursive:true});
 const selectedSchema=overrides.schema??process.env.MULTIPLAN_STAGE7_SCHEMA??'multiplan_recovery';
 const selectedDatabase=overrides.database??process.env.MULTIPLAN_STAGE7_TEST_DATABASE??database;
 const isolated=selectedSchema.startsWith('multiplan_recovery_isolated');
 const cfg={psql,database:selectedDatabase,port,actor:overrides.actor??(isolated?'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa':actor),runId,attemptId,graphId:randomUUID(),directory,schema:selectedSchema,...(isolated||shared?{sharedCanonical:true,loginRole:overrides.loginRole??(isolated?'stage7_installer':'stage7_lab_context_worker')}:{})};
 execFileSync(psql,['-X','-w','-qAt','-h','127.0.0.1','-p',String(port),'-U',cfg.loginRole??'postgres','-d',selectedDatabase,'-v','ON_ERROR_STOP=1','-c',`INSERT INTO public.plan_runs(run_id,user_id,input_json,request_hash) VALUES('${runId}','${cfg.actor}','{"lab_fixture":true}','synthetic-stage7');`],{windowsHide:true});
 const config=join(directory,'config.json');writeFileSync(config,JSON.stringify(cfg));
 const events=()=>{try{return readFileSync(join(directory,'events.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);}catch{return [];}};
 const counts=()=>Object.fromEntries(['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED','METHODOLOGY','FUNCTIONAL'].map(k=>[k,events().filter(e=>e.kind==='send'&&e.stage===k).length]));
 const launch=mode=>{const child=spawn(process.execPath,['tests/fixtures/stage7-process-worker.mjs',config,mode],{windowsHide:true});let stderr='';child.stderr.on('data',b=>stderr+=b);return {child,done:new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>resolve({code,stderr}));})};};
 const run=async mode=>{const r=await launch(mode).done;assert.equal(r.stderr,'',r.stderr);return r;};
 const transport=createLabPostgresTransport({...cfg,labOnly:true});
 const head=async()=>{const row=await transport(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${attemptId}'));`);return JSON.parse(row.payload).data;};
 return {cfg,events,counts,run,launch,head};
}
const report=[];
test('Stage 7 real PostgreSQL independent-process recovery',{skip:!enabled,timeout:600000},async t=>{
 for(const mode of ['initial-fetch-loss','initial-response-crash','initial-result-commit-loss',...(shared?['initial-result-commit-crash']:[]),'initial-pending-crash','initial-fetch-unknown','initial-503','initial-write-failure']){
  await t.test(mode,async()=>{
   const s=scenario();await s.run(mode);const before=s.counts(),first=await s.head();
   const id=first.review_state?.data?.families.METHODOLOGY?.request_id??Object.values(first.provider_operations??{}).find(x=>x.state==='RESERVED')?.request_id;
   if(mode.endsWith('crash'))await pause(6700);
   await s.run('resume');const after=s.counts(),final=await s.head(),result=s.events().filter(e=>e.result).at(-1);
   assert.equal(final.review_state?.data?.families.METHODOLOGY?.request_id,id);
   for(const k of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED',...(mode==='initial-write-failure'?[]:['METHODOLOGY'])])assert.equal(after[k],before[k],k);
   assert.equal(after.WORKED,1);assert.ok(s.events().filter(e=>e.kind==='send').every(e=>e.commit_observed));
   const recovered=['initial-fetch-loss','initial-response-crash','initial-result-commit-loss','initial-result-commit-crash','initial-write-failure'].includes(mode);
   if(recovered){assert.equal(result?.result,'READY_FOR_TEACHER',JSON.stringify(s.events().slice(-3)));assert.equal(after.FUNCTIONAL,1);}
   else {assert.notEqual(result?.result,'READY_FOR_TEACHER');assert.equal(after.FUNCTIONAL,0);}
   if(mode==='initial-pending-crash')assert.equal(after.METHODOLOGY,0);
   if(mode==='initial-write-failure'){assert.equal(before.METHODOLOGY,0);assert.equal(after.METHODOLOGY,1);}
   report.push({mode,attempt_id:s.cfg.attemptId,request_id:id,before,after,result:result??s.events().at(-1),pids:[...new Set(s.events().map(e=>e.pid))]});
  });
 }
 await t.test('concurrent workers, owner, hash and version rejection',async()=>{
  const s=scenario();await s.run('initial-fetch-loss');const before=s.counts();
  await s.run('resume-corrupt');assert.match(s.events().at(-1).error,/INCOMPLETE/);
  await s.run('resume-version');assert.ok(s.events().at(-1).error);assert.deepEqual(s.counts(),before);
  const other=createLabPostgresTransport({...s.cfg,actor:'20000000-0000-4000-8000-000000000002',labOnly:true});
  await assert.rejects(other(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${s.cfg.attemptId}'));`),/RECOVERY_FORBIDDEN/);
  const active=s.launch('resume-blocked');
  for(let i=0;i<200&&!s.events().some(e=>e.boundary==='FUNCTIONAL_BLOCKED');i++)await pause(100);
  assert.ok(s.events().some(e=>e.boundary==='FUNCTIONAL_BLOCKED'));
  await s.run('resume');assert.equal(s.events().at(-1).error,'RECOVERY_BUSY');
  writeFileSync(join(s.cfg.directory,'unblock'),'test');await active.done;
  assert.equal(s.events().filter(e=>e.result).at(-1).result,'READY_FOR_TEACHER');
  assert.equal(s.counts().FUNCTIONAL,1);assert.equal(s.counts().METHODOLOGY,1);
  report.push({mode:'concurrency-and-integrity',before,after:s.counts(),pids:[...new Set(s.events().map(e=>e.pid))]});
 });
 writeFileSync(join(root,'report.json'),JSON.stringify(report,null,2));
});

test('Stage 7 UTF-8 split-buffer regression and large PostgreSQL payload',{skip:!enabled},async()=>{
  const bytes=Buffer.from('acción'),cut=5,parts=[bytes.subarray(0,cut),bytes.subarray(cut)];
  assert.notEqual(parts.map(x=>x.toString()).join(''),'acción');
  const decoder=new StringDecoder('utf8');assert.equal(parts.map(x=>decoder.write(x)).join('')+decoder.end(),'acción');
  const transport=createLabPostgresTransport({psql,database,port,actor,labOnly:true}),expected='acción energía niño '.repeat(10000);
  for(let n=0;n<8;n++)assert.equal(await transport("SELECT json_build_object('lab_result',repeat('acción energía niño ',10000));"),expected);
});
test('Stage 7 stale fencing, canonical context and recovered gate rejection',{skip:!enabled,timeout:240000},async t=>{
 await t.test('expired lease grants new fence and rejects old worker',async()=>{
  const s=scenario();await s.run('initial-fetch-loss');
  const transport=createLabPostgresTransport({...s.cfg,labOnly:true});
  const store=()=>createLabPostgresReviewCheckpoint({transport,attemptId:s.cfg.attemptId,runId:s.cfg.runId,resume:true,stageMode:true,leaseSeconds:3,labOnly:true,testHooks:{disableHeartbeat:true}});
  await store().exclusive(async old=>{const state=await old.read();await pause(3300);
   await store().exclusive(async current=>{await current.read();await current.guard();await assert.rejects(old.guard(),/STALE_RECOVERY_LEASE/);await assert.rejects(old.write(state.data),/STALE_RECOVERY_LEASE/);});
  });
  await s.run('resume');assert.equal(s.events().filter(e=>e.result).at(-1).result,'READY_FOR_TEACHER');assert.equal(s.counts().WORKED,1);
 });
 await t.test('missing and legitimately rehashed modified context cannot resume',async()=>{
  const s=scenario();await s.run('initial-fetch-loss');const before=s.counts();
  if(shared){
   const {createLabPostgresCanonicalContext}=await import('../shadow/pipeline-v1/lab-postgres-canonical-context.mjs');
   const transport=createLabPostgresTransport({...s.cfg,labOnly:true}),store=createLabPostgresCanonicalContext({...s.cfg,transport,labOnly:true});
   await store.exclusive(async io=>{const record=(await io.read()).data;record.sources.methodology.methodology_decision_id=randomUUID();record.sources_hash=hash(record.sources);record.source_bindings=sourceBinding(record.sources);await assert.rejects(io.write(record),/CANONICAL_CONTEXT_IMMUTABLE/);});
   await s.run('resume-canonical-absent');assert.equal(s.events().at(-1).error,'CANONICAL_CONTEXT_NOT_PERSISTED');
   await s.run('resume-canonical-corrupt');assert.equal(s.events().at(-1).error,'CANONICAL_CONTEXT_CORRUPT');
   assert.equal(readdirSync(s.cfg.directory).includes('canonical'),false);assert.deepEqual(s.counts(),before);return;
  }
  const dir=join(s.cfg.directory,'canonical'),name=readdirSync(dir).find(x=>/^state-/.test(x)),path=join(dir,name),original=readFileSync(path);
  // Only disposable fixture data is altered. Preserve and restore its exact bytes.
  const stored=JSON.parse(original);stored.data.sources.methodology.methodology_decision_id=randomUUID();stored.data.sources_hash=hash(stored.data.sources);stored.data.source_bindings=sourceBinding(stored.data.sources);stored.digest=hash(stored.data);
  try{writeFileSync(path,JSON.stringify(stored));await s.run('resume');assert.ok(s.events().at(-1).error);assert.deepEqual(s.counts(),before);}finally{writeFileSync(path,original);}
  // A missing independent context is not reconstructed from attempts.sources.
  const {renameSync}=await import('node:fs');renameSync(path,path+'.held');
  try{await s.run('resume');assert.equal(s.events().at(-1).error,'CANONICAL_CONTEXT_NOT_PERSISTED');assert.deepEqual(s.counts(),before);}finally{renameSync(path+'.held',path);}
 });
 await t.test('recovered response is subjected to existing critical gate',async()=>{
  const s=scenario();await s.run('initial-fetch-loss');const state=await s.head(),id=state.review_state.data.families.METHODOLOGY.request_id;
  const path=join(s.cfg.directory,id+'.result.json'),response=JSON.parse(readFileSync(path,'utf8'));
  const rows=response.body.output.methodology_link_audits;assert.ok(rows.length);rows[0].status='FAIL';rows[0].reason='Synthetic negative gate regression';writeFileSync(path,JSON.stringify(response));
  await s.run('resume');const result=s.events().filter(e=>e.result).at(-1);assert.notEqual(result?.result,'READY_FOR_TEACHER');assert.equal(s.counts().METHODOLOGY,1);assert.equal(s.counts().WORKED,1);
 });
});
