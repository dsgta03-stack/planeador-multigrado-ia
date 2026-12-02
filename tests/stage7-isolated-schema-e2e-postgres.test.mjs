// Local disposable PostgreSQL + independent Node workers + simulated providers.
// Curriculum validators/gates are the real existing implementations; synthetic
// evidence proves integration only, not authentic pedagogical sufficiency.
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {scenario} from './stage7-process-recovery-postgres.test.mjs';
import {createLabPostgresTransport,createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';

const enabled=process.env.MULTIPLAN_STAGE7_ISOLATED_E2E==='1';
const db='multiplan_stage7_isolated_candidate_r4_20261124';
const schema='multiplan_recovery_isolated_r4_local';
const psql='artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(fn,ms=30000)=>{const until=Date.now()+ms;while(Date.now()<until){if(fn())return;await sleep(50);}throw Error('E2E_EVENT_TIMEOUT');};

test('Stage7 isolated two-teacher process recovery reaches real local gates',{skip:!enabled,timeout:180000},async t=>{
 const outcomes=[];
 for(const actor of [A,B])await t.test(`teacher ${actor===A?'A':'B'} recovers without duplicate stages`,async()=>{
  const s=scenario({schema,database:db,actor,loginRole:'stage7_installer'});
  await s.run('initial-fetch-loss');assert.equal(s.events().filter(e=>e.result).at(-1)?.result,'SESSION_REVIEW_UNAVAILABLE');
  const before=s.counts(),initial=await s.head(),id=initial.review_state.data.families.METHODOLOGY.request_id;
  assert.equal(initial.provider_operations[id].state,'UNKNOWN');
  const other=createLabPostgresTransport({psql,database:db,port:55443,actor:actor===A?B:A,loginRole:'stage7_installer',schema,labOnly:true});
  await assert.rejects(other(`SELECT json_build_object('lab_result',${schema}.read_bundle('${s.cfg.runId}','${s.cfg.attemptId}'));`),/RECOVERY_FORBIDDEN/);
  const resumed=await s.run('resume-private');assert.equal(resumed.code,0,resumed.stderr);
  const final=await s.head(),last=s.events().filter(e=>e.result).at(-1);
  assert.equal(last.result,'READY_FOR_TEACHER');assert.equal(last.gate,'PASS');assert.equal(last.critical,'PASS');
  assert.equal(final.review_state.data.families.METHODOLOGY.request_id,id);
  for(const k of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED','METHODOLOGY'])assert.equal(s.counts()[k],before[k],k);
  assert.equal(s.counts().FUNCTIONAL,1);
  assert.equal(new Set(s.events().map(e=>e.pid)).size>=2,true);
  outcomes.push({teacher:actor===A?'A':'B',attempt_id:s.cfg.attemptId,run_id:s.cfg.runId,methodology_request_id:id,operations_before:before,operations_after:s.counts(),gate:last.gate,critical:last.critical,result:last.result,pids:[...new Set(s.events().map(e=>e.pid))]});
 });

 await t.test('two independent workers cannot hold the same run lease',async()=>{
  const s=scenario({schema,database:db,actor:A,loginRole:'stage7_installer'});await s.run('initial-fetch-loss');
  const active=s.launch('resume-private-blocked');await waitFor(()=>s.events().some(e=>e.boundary==='FUNCTIONAL_BLOCKED'));
  const transport=createLabPostgresTransport({psql,database:db,port:55443,actor:A,loginRole:'stage7_installer',schema,labOnly:true});
  const store=createLabPostgresReviewCheckpoint({transport,attemptId:s.cfg.attemptId,runId:s.cfg.runId,resume:true,stageMode:true,leaseSeconds:6,labOnly:true});
  await assert.rejects(store.exclusive(io=>io.read()),/RECOVERY_BUSY/);
  writeFileSync(join(s.cfg.directory,'unblock'),'release');const result=await active.done;assert.equal(result.code,0,result.stderr);
  const final=s.events().filter(e=>e.result).at(-1);assert.equal(final.result,'READY_FOR_TEACHER');assert.equal(s.counts().FUNCTIONAL,1);
  outcomes.push({case:'concurrent_lease',attempt_id:s.cfg.attemptId,operations_after:s.counts(),result:final.result,stale_claim_rejected:true});
 });
 writeFileSync('artifacts/stage7-isolated-schema-candidate-20261124-r4/e2e-evidence.json',JSON.stringify(outcomes,null,2)+'\n');
});
