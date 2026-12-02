import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLabPostgresTransport,createLabPostgresReviewCheckpoint} from '../lab-postgres-review-checkpoint.mjs';
const enabled=process.env.MULTIPLAN_POSTGRES_LAB_TEST==='1';
const base={psql:process.env.MULTIPLAN_LAB_PSQL,database:'multiplan_recovery_test_20261118',port:55439,actor:'20000000-0000-4000-8000-000000000001',runId:'10000000-0000-4000-8000-000000000001',labOnly:true};
const root=process.env.MULTIPLAN_LAB_RESULTS;
const worker=fileURLToPath(new URL('./fixtures/postgres-recovery-worker.mjs',import.meta.url));
const events=cfg=>existsSync(join(cfg.directory,'events.jsonl'))?readFileSync(join(cfg.directory,'events.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const lastResult=cfg=>events(cfg).filter(x=>x.result).at(-1)?.result;
function scenario(){const attemptId=randomUUID(),directory=resolve(root,attemptId);mkdirSync(directory,{recursive:true});const cfg={...base,attemptId,directory,leaseSeconds:2};writeFileSync(join(directory,'config.json'),JSON.stringify(cfg));return cfg;}
function launch(cfg,mode){const p=spawn(process.execPath,[worker,join(cfg.directory,'config.json'),mode],{windowsHide:true,stdio:['ignore','pipe','pipe']});let stderr='';p.stderr.on('data',b=>{stderr+=b;});p.stdout.resume();const done=new Promise((r,j)=>{p.on('error',j);p.on('close',code=>r({code,stderr,pid:p.pid}));});return {p,done};}
const run=async(cfg,mode)=>{const r=await launch(cfg,mode).done;assert.equal(r.stderr,'');return r;};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function boundary(cfg,name){for(let i=0;i<200;i++){if(events(cfg).some(e=>e.boundary===name))return;await wait(50);}assert.fail('boundary timeout '+name);}
const head=async cfg=>createLabPostgresTransport(cfg)(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${cfg.attemptId}'::uuid));`);
function counts(cfg){const c={};for(const e of events(cfg))if(e.operation)c[e.operation]=(c[e.operation]||0)+1;return c;}
function noRegeneration(cfg){for(const k of ['composition','blueprint','author','sgs','WORKED'])assert.equal(counts(cfg)[k],1,k);assert.ok(events(cfg).filter(e=>['WORKED','METHODOLOGY','FUNCTIONAL'].includes(e.operation)).every(e=>e.commit_observed));}

test('lab adapter refuses implicit enablement or remote DB naming',()=>{
 assert.throws(()=>createLabPostgresTransport({...base,labOnly:false}),/LAB_REQUIRED/);
 assert.throws(()=>createLabPostgresTransport({...base,database:'production'}),/LAB_REQUIRED/);
 assert.throws(()=>createLabPostgresReviewCheckpoint({...base,labOnly:false,attemptId:randomUUID(),transport:()=>{}}),/LAB_REQUIRED/);
});

test('PostgreSQL lab integration: independent processes, real commit/lease/fencing', {skip:!enabled,timeout:180000},async t=>{
 await t.test('WORKED completed, definitive methodology 503: second process only retries failed family',async()=>{
  const c=scenario();const a=await run(c,'initial-failed');assert.equal(a.code,0);assert.equal(lastResult(c),'SESSION_REVIEW_UNAVAILABLE');
  const state=JSON.parse((await head(c)).payload).data;assert.equal(state.families.WORKED.status,'COMPLETED');assert.equal(state.families.METHODOLOGY.status,'FAILED');
  const b=await run(c,'resume');assert.equal(b.code,0);assert.notEqual(a.pid,b.pid);assert.equal(lastResult(c),'READY_FOR_TEACHER');
  noRegeneration(c);assert.equal(counts(c).METHODOLOGY,2);assert.equal(counts(c).FUNCTIONAL,1);assert.equal((await head(c)).finished,true);
 });
 await t.test('write failure BEFORE COMMIT rolls back ID and prevents dispatch',async()=>{
  const c=scenario();assert.equal((await run(c,'initial-write-failure')).code,2);
  assert.equal(counts(c).METHODOLOGY,undefined);assert.equal(JSON.parse((await head(c)).payload).data.families.METHODOLOGY,undefined);
  assert.equal((await run(c,'resume')).code,0);assert.equal(lastResult(c),'READY_FOR_TEACHER');noRegeneration(c);assert.equal(counts(c).METHODOLOGY,1);
 });
 await t.test('process crash AFTER COMMIT before send leaves ambiguous ID, never resends REVIEW',async()=>{
  const c=scenario();assert.equal((await run(c,'initial-crash-after-commit')).code,73);const id=JSON.parse((await head(c)).payload).data.families.METHODOLOGY.request_id;
  await wait(2200);assert.equal((await run(c,'resume')).code,0);assert.equal(lastResult(c),'SESSION_REVIEW_UNAVAILABLE');assert.equal(counts(c).METHODOLOGY,undefined);
  assert.ok(events(c).some(e=>e.operation==='EVIDENCE_READ'&&e.request_id===id));noRegeneration(c);
 });
 await t.test('crash after durable response: second process reads SAME ID and completes real gates',async()=>{
  const c=scenario();assert.equal((await run(c,'initial-crash-after-response')).code,74);const id=JSON.parse((await head(c)).payload).data.families.METHODOLOGY.request_id;
  await wait(2200);assert.equal((await run(c,'resume')).code,0);assert.equal(lastResult(c),'READY_FOR_TEACHER');noRegeneration(c);assert.equal(counts(c).METHODOLOGY,1);
  assert.equal(JSON.parse((await head(c)).payload).data.families.METHODOLOGY.request_id,id);
 });
 await t.test('two independent resume processes: SQL lease plus heartbeat excludes second',async()=>{
  const c=scenario();await run(c,'initial-failed');const active=launch(c,'resume-blocked');await boundary(c,'BLOCKED_PROVIDER');
  try{await wait(2400);const b=await run(c,'resume');assert.equal(b.code,2);assert.ok(events(c).some(e=>e.error==='RECOVERY_BUSY'));}
  finally{writeFileSync(join(c.directory,'unblock'),'');}
  assert.equal((await active.done).code,0);assert.equal(lastResult(c),'READY_FOR_TEACHER');noRegeneration(c);assert.equal(counts(c).METHODOLOGY,2);
 });
 await t.test('expired fence cannot guard, publish, or send; second holder recovers',async()=>{
  const c=scenario();await run(c,'initial-pending');
  const tr=createLabPostgresTransport(c);const stale=createLabPostgresReviewCheckpoint({transport:tr,attemptId:c.attemptId,runId:c.runId,resume:true,leaseSeconds:1,labOnly:true,testHooks:{disableHeartbeat:true}});
  await stale.exclusive(async io=>{
   const saved=await io.read();await wait(1200);
   const other=createLabPostgresReviewCheckpoint({transport:tr,attemptId:c.attemptId,runId:c.runId,resume:true,leaseSeconds:2,labOnly:true});
   await other.exclusive(async next=>{await next.read();await assert.rejects(io.write(saved.data),/STALE_RECOVERY_LEASE/);await assert.rejects(io.guard(),/STALE_RECOVERY_LEASE/);});
  });
  assert.equal(counts(c).METHODOLOGY,1);noRegeneration(c);
 });
 await t.test('wrong fixture owner cannot read/acquire checkpoint',async()=>{
  const c=scenario();await run(c,'initial-pending');await assert.rejects(head({...c,actor:'20000000-0000-4000-8000-000000000002'}),/RECOVERY_FORBIDDEN/);
 });
});
