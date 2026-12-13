import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate,criticalAuditResponseShape} from '../critical-audit.mjs';

// Synthetic adversarial contract fixtures ONLY. None is a pedagogical positive
// control, a historical artifact, or a proposed classroom action.
const historical=JSON.parse(readFileSync(new URL('./fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8'));
const official=historical.records.find(r=>r.kind==='INPUT'&&r.record.grade===5).record.official_pda_text;
const syntheticAction='Afirmación genérica: cumplimos todos los componentes sobre medio ambiente y salud, en casa y escuela.';
function harness(action=syntheticAction,evidence='Afirmación genérica de cumplimiento.'){
 const input={blueprint:{final_outcome:{functional_requirements:[]}},
  curriculum:{pdas:[{pda_id:'F5-SPC-5-040',grade:5,pda_official:official}]},
  graph:{sessions:[{session_number:5,stage_ids:[],activities:[{
   activity_id:'synthetic-contract-only',evidence,assessment_criteria:[],
   grade_participation:[{grade:5,student_action:action,evidence,
    pda_mobilization:[{pda_id:'F5-SPC-5-040',status:'WORKED'}]}]
  }]}]}};
 const request=buildCriticalClaimsReviewRequest(input),claim=request.claims.worked[0];
 const row={activity_id:claim.activity_id,grade:claim.grade,pda_id:claim.pda_id,
  status:'PASS',reason:'Synthetic untrusted assertion',
  component_checks:[{component:official,satisfied:true,exact_quote:action}]};
 const audit={input_hash:request.input_hash,worked_audits:[row],methodology_link_audits:[],functional_link_audits:[]};
 return {row,audit,input,request,gate:()=>criticalClaimsGate(input,audit)};
}

test('boundary: generic fulfillment plus domain keywords currently passes literal-only validation (defect, not sufficiency)',()=>{
 assert.equal(harness().gate().status,'PASS');
});
test('boundary: empty evidence currently does not invalidate a literal WORKED PASS (defect)',()=>{
 assert.equal(harness(syntheticAction,'').gate().status,'PASS');
});
test('boundary: reviewer can omit a mandatory subcomponent without a canonical coverage check (defect)',()=>{
 const h=harness();h.row.component_checks[0].component='medio ambiente';
 assert.equal(h.gate().status,'PASS');
});
test('boundary: self-reported justification fields do not constitute independent verification',()=>{
 const h=harness();Object.assign(h.row.component_checks[0],{
  coverage_complete:true,semantically_verified:true,evidence_quote:'Afirmación genérica de cumplimiento.'});
 assert.equal(h.gate().status,'PASS');
 const properties=criticalAuditResponseShape.properties.worked_audits.items.properties.component_checks.items.properties;
 assert.equal(properties.coverage_complete,undefined);
 assert.equal(properties.semantically_verified,undefined);
 assert.equal(properties.evidence_quote.type,'string');
 assert.equal(properties.component_id.type,'string');
});
test('unchanged negative: nonliteral witness is NOT_EVALUABLE',()=>{
 const h=harness();h.row.component_checks[0].exact_quote=official;
 assert.equal(h.gate().status,'NOT_EVALUABLE');
});
test('unchanged negative: explicit missing component stays FAIL',()=>{
 const h=harness();h.row.status='FAIL';h.row.component_checks.push({component:'en la salud',satisfied:false,exact_quote:''});
 assert.equal(h.gate().status,'FAIL');
});
test('unchanged negative: unavailable reviewer, missing rows and foreign hashes fail closed',()=>{
 const h=harness();assert.equal(criticalClaimsGate(h.input).status,'NOT_EVALUABLE');
 h.audit.worked_audits=[];assert.equal(h.gate().status,'NOT_EVALUABLE');
 h.audit.input_hash='foreign';assert.equal(h.gate().status,'NOT_EVALUABLE');
});
