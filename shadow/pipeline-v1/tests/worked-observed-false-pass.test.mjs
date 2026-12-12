import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate} from '../critical-audit.mjs';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {workedSemanticMissing} from '../../session-graph-v1/authoring.mjs';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8'));
const inputs=fixture.records.filter(x=>x.kind==='INPUT').map(x=>x.record);
const results=fixture.records.filter(x=>x.kind==='RESULT').map(x=>x.record);

// Isolated WORKED harness, not the original graph or an end-to-end approval.
// No actions/evidence are invented. Other critical families are not represented.
function replay(record,row,pdaObligations){
 const c=record.reviewer_claim;
 const input={
  blueprint:{final_outcome:{functional_requirements:[]}},
  ...(pdaObligations?{pdaObligations}:{}),
  curriculum:{pdas:[{pda_id:c.pda_id,grade:c.grade,pda_official:c.official_pda}]},
  graph:{sessions:[{session_number:c.session_number,stage_ids:[],activities:[{
   activity_id:c.activity_id,evidence:c.activity_evidence,assessment_criteria:c.assessment_criteria,
   grade_participation:[{grade:c.grade,student_action:c.student_action,evidence:c.evidence,
    pda_mobilization:[{pda_id:c.pda_id,status:'WORKED'}]}]
  }]}]}
 };
 const request=buildCriticalClaimsReviewRequest(input);
 return {claim:request.claims.worked[0],input_hash:request.input_hash,
  gate:criticalClaimsGate(input,{input_hash:request.input_hash,worked_audits:[row],methodology_link_audits:[],functional_link_audits:[]})};
}

test('fixture preserves the two exact claims and remote results from one request',()=>{
 assert.equal(inputs.length,2);assert.equal(results.length,2);
 for(const r of [...inputs,...results]){
  assert.equal(r.request_id,'sessiongraph-review-worked-8e170ffe-284c-4a0d-b422-f0b294e56bb5');
  assert.equal(r.input_hash,'d0970a7cc92cf277ec2a54f335c4911b7b26f350817ca7fc0a8e891dffcd06de');
 }
 for(const r of inputs){
  assert.equal(r.official_pda_text,r.reviewer_claim.official_pda);
  assert.equal(r.repaired_student_action,r.reviewer_claim.student_action);
  assert.equal(r.evidence_text,r.reviewer_claim.evidence);
 }
});

for(const r of inputs){
 const result=results.find(x=>x.pda_id===r.pda_id);
 const missing=r.grade===5?'en la salud':'en casa y escuela';

 test(r.pda_id+': new certified inventory rejects the original incomplete PASS witness',()=>{
  const text=r.official_pda_text,start=text.indexOf(missing),end=start+missing.length;
  assert.ok(start>0);
  const components=[[0,start],[start,end],[end,text.length]].filter(([a,b])=>a<b)
   .map(([a,b])=>({component_id:'c'+a+'-'+b,official_span:text.slice(a,b)}));
  const inventory={[r.pda_id]:{grade:r.grade,official_hash:hash(text),components}};
  assert.equal(replay(r,result,inventory).gate.status,'NOT_EVALUABLE');
 });

 test(`${r.pda_id}: legacy validator reproduces the observed semantic false PASS`,()=>{
  const {claim,input_hash,gate}=replay(r,result);
  assert.deepEqual(claim,r.reviewer_claim);
  assert.notEqual(input_hash,r.input_hash,'isolated harness must not impersonate original graph');
  assert.ok(claim.official_pda.includes(missing));
  const evidence=[claim.student_action,claim.evidence,claim.activity_evidence,...claim.assessment_criteria].join(' ');
  assert.doesNotMatch(evidence,r.grade===5?/salud/i:/\bcasa\b|\bescuela\b/i);
  assert.equal(result.status,'PASS');
  assert.equal(gate.status,'PASS','reproduces the gap; does NOT assert curricular sufficiency');
 });

 test(`${r.pda_id}: explicit semantic omission is rejected by unchanged gate`,()=>{
  // A deterministic injected FAIL judgment, not a claim about remote model behavior.
  const row={...result,status:'FAIL',reason:'Diagnostic fixture: official component lacks evidence',
   component_checks:[...result.component_checks,{component:missing,satisfied:false,exact_quote:''}]};
  assert.equal(replay(r,row).gate.status,'FAIL');
 });

 test(`${r.pda_id}: fabricated literal quotation remains NOT_EVALUABLE`,()=>{
  const row={...result,component_checks:[{component:missing,satisfied:true,exact_quote:r.official_pda_text}]};
  assert.equal(replay(r,row).gate.status,'NOT_EVALUABLE');
 });

 test(`${r.pda_id}: applicability preserves the omitted official conjunction`,()=>{
  assert.ok(replay(r,result).claim.applicability.official_components.join(' ').includes(missing));
  // Existing local guardrails do not independently evaluate these semantic relations.
  assert.deepEqual(workedSemanticMissing(r.official_pda_text,r.repaired_student_action),[]);
 });

 test(`${r.pda_id}: complete authentic positive control`,{skip:'No complete action/evidence witness exists in the available run; do not invent one.'},()=>{});
}

test('authentic sixth-grade action positively satisfies existing inquiry guardrails only',()=>{
 const r=inputs.find(x=>x.grade===6);
 assert.match(r.repaired_student_action,/fuentes documentales y recibos/);
 assert.match(r.repaired_student_action,/registrar y contrastar/);
 assert.match(r.evidence_text,/tablas de cálculo/);
 assert.deepEqual(workedSemanticMissing(r.official_pda_text,r.repaired_student_action),[]);
});
