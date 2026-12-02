// Representative real PostgreSQL/TLS integration. Auth and all AI are simulated.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {scenario} from './stage7-process-recovery-postgres.test.mjs';
import {hash} from '../shadow/project-blueprint-v1/contracts.mjs';
const enabled=process.env.MULTIPLAN_STAGE7_LOCAL_E2E_TEST==='1';
test('Stage7 complete private transport E2E',{skip:!enabled,timeout:180000},async t=>{
 const tlsRoot=readFileSync('artifacts/stage7-e2e-tls-location.txt','utf8').trim(),evidence=[];
 const prepare=()=>{const s=scenario();s.cfg.privateTransport=true;s.cfg.tlsCertPath=join(tlsRoot,'cert.pem');writeFileSync(join(s.cfg.directory,'config.json'),JSON.stringify(s.cfg));return s;};
 await t.test('original process exits after durable COMMIT, independent TLS worker wins competing continuation',async()=>{
  const s=prepare(),original=await s.launch('initial-result-commit-crash').done;assert.equal(original.code,75);assert.equal(original.stderr,'');
  const initial=await s.head(),id=initial.review_state.data.families.METHODOLOGY.request_id,before=s.counts();assert.equal(initial.provider_operations[id].state,'COMPLETED');
  await new Promise(r=>setTimeout(r,6700));
  const winner=s.launch('resume-private-blocked');
  try{const until=Date.now()+45000;while(!s.events().some(e=>e.boundary==='FUNCTIONAL_BLOCKED')){if(Date.now()>until)throw Error('CONTINUATION_TIMEOUT');await new Promise(r=>setTimeout(r,100));}
   const snapshot=s.counts();await s.run('resume-private');assert.equal(s.events().at(-1).result,'BLOCKED');assert.deepEqual(s.counts(),snapshot);
  }finally{writeFileSync(join(s.cfg.directory,'unblock'),'release test worker');}
  const finished=await winner.done;assert.equal(finished.code,0);assert.equal(finished.stderr,'');
  const final=await s.head(),last=s.events().at(-1);assert.equal(last.result,'READY_FOR_TEACHER');assert.equal(last.gate,'PASS');assert.equal(last.critical,'PASS');
  for(const stage of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED','METHODOLOGY'])assert.equal(s.counts()[stage],before[stage]);assert.equal(s.counts().FUNCTIONAL,1);
  assert.equal(final.review_state.data.families.METHODOLOGY.request_id,id);assert.ok(s.events().some(e=>e.boundary==='REAL_POSTGRES_TLS_VERIFIED'));
  const corpus=JSON.parse(readFileSync('shadow/project-blueprint-v1/fixtures/official-corpus.json'));
  for(const pda of final.sources.curriculum.pdas){const official=corpus.pdas.find(p=>p.pda_id===pda.pda_id);assert.ok(official);assert.equal(pda.pda_official,official.pda_official);assert.equal(pda.content_official,official.content_official);assert.ok(final.sources.constraints.selected_pda_ids.includes(pda.pda_id));}
  const graph=final.review_state.data.snapshot.graph;assert.ok(graph.sessions.length>=3);assert.equal(graph.sessions.at(-1).terminal,true);for(const session of graph.sessions){assert.ok(session.activities.length>0);assert.ok(session.expected_output_artifact_ids.length>0);assert.ok(session.project_state_before);assert.ok(session.project_state_after);const available=new Set(session.input_artifact_ids);for(const activity of session.activities){assert.ok(activity.execution.student_steps.length>0);assert.ok(activity.execution.connection);assert.ok(activity.input_refs.every(ref=>available.has(ref)));available.add(activity.output_ref);for(const grade of activity.grade_participation)for(const mobilization of grade.pda_mobilization)assert.ok(final.sources.constraints.selected_pda_ids.includes(mobilization.pda_id));}}
  evidence.push({case:'COMMIT_EXIT_TLS_COMPETITION',attempt_id:s.cfg.attemptId,request_id:id,before,after:s.counts(),pids:[...new Set(s.events().map(e=>e.pid))],source_hash:hash(final.sources),graph_hash:hash(graph),result:last.result,gates:{session:last.gate,critical:last.critical},tls_verified:true,official_fixture_provenance:corpus.provenance,semantic_provider:'SIMULATED_NOT_AUTHENTIC_PEDAGOGICAL_APPROVAL'});
 });
 await t.test('semantic rejection survives the same real private TLS transport',async()=>{const s=prepare();await s.run('initial-fetch-loss');const before=s.counts(),id=(await s.head()).review_state.data.families.METHODOLOGY.request_id,path=join(s.cfg.directory,id+'.result.json');const r=JSON.parse(readFileSync(path));r.body.output.methodology_link_audits[0].status='FAIL';r.body.output.methodology_link_audits[0].reason='Synthetic negative semantic control';writeFileSync(path,JSON.stringify(r));await s.run('resume-private');assert.equal(s.events().at(-1).result,'BLOCKED');assert.equal(s.events().filter(e=>e.coordinator).at(-1).reason,'PIPELINE_NOT_READY');for(const stage of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED','METHODOLOGY'])assert.equal(s.counts()[stage],before[stage]);assert.equal(s.counts().FUNCTIONAL,1);assert.ok(s.events().some(e=>e.boundary==='REAL_POSTGRES_TLS_VERIFIED'));evidence.push({case:'SEMANTIC_REJECTION',before,after:s.counts(),result:'BLOCKED',tls_verified:true});});
 writeFileSync('artifacts/stage7-local-e2e-evidence.json',JSON.stringify(evidence,null,2));
});
