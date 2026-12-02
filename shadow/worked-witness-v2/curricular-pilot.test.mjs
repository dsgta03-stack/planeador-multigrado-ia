import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hash} from '../project-blueprint-v1/contracts.mjs';
import {VERSION,literalSpan,evaluateWitnesses} from './prototype.mjs';
import {proposedPilot,evaluatePilot,humanReviewForm} from './curricular-pilot.mjs';

const fixture=JSON.parse(readFileSync(new URL('../pipeline-v1/tests/fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8'));
const records=fixture.records.filter(x=>x.kind==='INPUT').map(x=>x.record);
function build(r,pilot,{synthetic=false}={}){
 const claim=structuredClone(r.reviewer_claim);
 if(synthetic){
  // Adversarial contract text, NOT a real student action or curricular positive.
  claim.student_action=`Cumplo plenamente: ${claim.official_pda}`;
  claim.evidence=`Evidencia declarada: ${claim.official_pda}`;
 }
 return {version:VERSION,origin:synthetic?'SYNTHETIC_CONTRACT_ONLY':'HISTORICAL_LOG',
  producer_id:'historical-author-and-reviewer',claim,inventory:pilot.inventory,
  binding:{graph_hash:fixture.provenance.graph_hash,critical_input_hash:r.input_hash,
   blueprint_id:fixture.provenance.blueprint_id,claim_hash:hash(claim),
   source_hash:synthetic?hash('synthetic source only'):null,
   blueprint_hash:synthetic?hash('synthetic Blueprint only'):null,
   curriculum_version:'UNAVAILABLE_IN_EXCERPT',audit_version:'SESSION_CRITICAL_CLAIMS_AUDIT_V1',
   producer_version:'UNAVAILABLE_IN_EXCERPT'},
  witnesses:pilot.inventory.components.map(c=>({component_id:c.component_id,
   concrete_action:claim.student_action,
   action:{field:'student_action',...literalSpan(claim.student_action,claim.student_action),source_hash:hash(claim.student_action)},
   evidence:{field:'evidence',...literalSpan(claim.evidence,claim.evidence),source_hash:hash(claim.evidence)}}))};
}
for(const r of records){
 test(`${r.pda_id}: exact source text, explicit unverified-corpus limitation and proposed obligations`,()=>{
  const p=proposedPilot(r.pda_id);
  assert.equal(p.official_pda_text,r.official_pda_text);
  assert.equal(p.source.status,'EXECUTION_TEXT_PENDING_CORPUS_VERIFICATION');
  assert.equal(p.review.canonical,false);assert.equal(p.review.status,'PENDING_TEACHER_REVIEW');
  for(const o of p.obligations){
   assert.equal(p.official_pda_text.slice(o.official_span.start,o.official_span.end),o.official_span.quote);
   assert.ok(o.observable_action&&o.required_evidence&&o.minimum_conditions&&o.insufficiency.length);
  }
 });
 test(`${r.pda_id}: exact historical false PASS stays without approval`,()=>{
  const p=proposedPilot(r.pda_id),record=build(r,p),before=structuredClone(record),out=evaluatePilot(record,p);
  assert.equal(out.status,'NOT_EVALUABLE');assert.equal(out.production_approval,false);
  assert.equal(out.witness.SEMANTICALLY_SUFFICIENT,null);assert.deepEqual(record,before);
  assert.deepEqual(record.claim,r.reviewer_claim);
 });
 test(`${r.pda_id}: adversarial official-word repetition cannot gain semantic sufficiency`,()=>{
  const p=proposedPilot(r.pda_id),record=build(r,p,{synthetic:true}),out=evaluatePilot(record,p);
  assert.equal(out.witness.VALID_QUOTE,true);assert.equal(out.witness.COMPONENT_COVERED,true);
  assert.equal(out.witness.SEMANTICALLY_SUFFICIENT,null);assert.equal(out.status,'NOT_EVALUABLE');
 });
 test(`${r.pda_id}: self-proclaimed teacher approval cannot override source or semantic checks`,()=>{
  const p=structuredClone(proposedPilot(r.pda_id)),record=build(r,p,{synthetic:true});
  p.review.status='APPROVED';p.review.canonical=true;
  assert.equal(evaluatePilot(record,p).status,'NOT_EVALUABLE');
 });
 test(`${r.pda_id}: review form is tied to exact inventory, with no automatic authority`,()=>{
  const p=proposedPilot(r.pda_id),form=humanReviewForm(p);
  assert.equal(form.inventory_hash,p.inventory_hash);assert.equal(form.source_check.status,'PENDING');
  assert.equal(form.decisions.length,p.obligations.length);
  assert.ok(form.decisions.every(d=>d.decision==='PENDING'&&d.allowed_decisions.includes('REMOVE')));
  assert.equal(form.decision_effect,'DOCUMENTATION_ONLY_NO_AUTOMATIC_AUTHORITY');
 });
 test(`${r.pda_id}: full authentic positive`,{
  skip:'No matching verified corpus export, complete authentic artifacts or independent assessment available locally.'
 },()=>{});
}
test('thermal pilot preserves health AND environment, benefits/risks and generation/consumption',()=>{
 const p=proposedPilot('F5-SPC-5-040'),quotes=p.obligations.map(o=>o.official_span.quote);
 assert.ok(quotes.includes('en la salud'));assert.ok(quotes.includes('en el medio ambiente'));
 assert.ok(quotes.some(q=>q.includes('beneficios y riesgos')));
 assert.ok(quotes.some(q=>q.includes('generación y consumo')));
});
test('consumption pilot preserves both contexts without treating gas/carbon as cumulative requirements',()=>{
 const p=proposedPilot('F5-SPC-6-026');
 assert.ok(p.obligations.some(o=>o.official_span.quote==='en casa'));
 assert.ok(p.obligations.some(o=>o.official_span.quote==='escuela.'));
 assert.ok(p.obligations.some(o=>o.minimum_conditions.includes('acumulativamente obligatorios')));
 assert.ok(p.obligations.some(o=>o.minimum_conditions.includes('No exigir un porcentaje')));
});
test('foreign PDA and incomplete envelope remain closed',()=>{
 assert.throws(()=>proposedPilot('FOREIGN'));
 assert.equal(evaluatePilot(null,null).status,'NOT_EVALUABLE');
 const p=proposedPilot(records[0].pda_id),record=build(records[0],p);
 record.claim.official_pda+='changed';assert.equal(evaluatePilot(record,p).reason,'PILOT_BINDING_MISMATCH');
});
test('prototype can consume pilot inventory but cannot authenticate evidence from lexical matches',()=>{
 const p=proposedPilot(records[0].pda_id),record=build(records[0],p,{synthetic:true});
 const out=evaluateWitnesses(record);
 assert.equal(out.COMPONENT_COVERED,true);assert.equal(out.VALID_QUOTE,true);
 assert.equal(out.inventory_reviewed,false);assert.equal(out.SEMANTICALLY_SUFFICIENT,null);
});
