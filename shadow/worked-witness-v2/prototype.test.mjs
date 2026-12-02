import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hash} from '../project-blueprint-v1/contracts.mjs';
import {VERSION,literalSpan,proposeComponents,evaluateWitnesses,witnessPayloadHash,inventoryPayloadHash} from './prototype.mjs';

const fixture=JSON.parse(readFileSync(new URL('../pipeline-v1/tests/fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8'));
const inputs=fixture.records.filter(x=>x.kind==='INPUT').map(x=>x.record);
function recordFor(r){
 const claim=structuredClone(r.reviewer_claim);
 // Manually proposed literal annotations, NOT authoritative decomposition.
 const fragments=r.grade===5?[
  'Analiza los beneficios y riesgos generados en el medio ambiente','en la salud',
  'por la generación y consumo de energía térmica.'
 ]:[
  'Indaga y calcula el consumo de energía eléctrica, de gas o carbón que se utiliza en cada actividad;',
  'reconoce y practica acciones concretas para disminuir su consumo en casa','escuela.'
 ];
 const inventory=proposeComponents(claim.official_pda,fragments);
 return {version:VERSION,origin:'HISTORICAL_LOG',producer_id:'historical-author-and-reviewer',claim,inventory,
  provenance:{...fixture.provenance,request_id:r.request_id},
  binding:{blueprint_id:fixture.provenance.blueprint_id,graph_hash:fixture.provenance.graph_hash,
   critical_input_hash:r.input_hash,claim_hash:hash(claim),
   // Available log excerpt only: not invented snapshot/Blueprint content hashes.
   source_hash:null,blueprint_hash:null,curriculum_version:'NOT_AVAILABLE_IN_EXCERPT',
   audit_version:'SESSION_CRITICAL_CLAIMS_AUDIT_V1',producer_version:'NOT_AVAILABLE_IN_EXCERPT'},
  witnesses:inventory.components.map(c=>({component_id:c.component_id,
   concrete_action:claim.student_action,
   action:{field:'student_action',...literalSpan(claim.student_action,claim.student_action),source_hash:hash(claim.student_action)},
   evidence:{field:'evidence',...literalSpan(claim.evidence,claim.evidence),source_hash:hash(claim.evidence)}}))};
}
function syntheticRecord(){
 const r=recordFor(inputs[0]);r.origin='SYNTHETIC_CONTRACT_ONLY';
 r.binding.source_hash=hash({fixture:'synthetic-source-binding'});
 r.binding.blueprint_hash=hash({fixture:'synthetic-blueprint-binding'});
 return r;
}
// Test adapter only. This is NOT authentication, deployed authority or real
// independent pedagogy. Synthetic records can never gain semantic sufficiency.
function syntheticAssessments(record,verdict='SUFFICIENT'){
 const metadata={version:VERSION,evaluator_id:'synthetic-independent-adapter',evaluator_version:'synthetic-v1',policy_version:'synthetic-v1'};
 return {inventoryAssessment:{...metadata,kind:'INVENTORY',payload_hash:inventoryPayloadHash(record),complete:true,relationships_reviewed:true},
  semanticAssessment:{...metadata,kind:'SEMANTIC',payload_hash:witnessPayloadHash(record),
   component_checks:record.inventory.components.map(c=>({component_id:c.component_id,verdict}))},
  verifyReceipt:()=>true};
}

for(const input of inputs){
 test(`${input.pda_id}: actual false PASS has no approval and incomplete real source binding`,()=>{
  const r=recordFor(input),before=structuredClone(r),out=evaluateWitnesses(r);
  assert.equal(r.inventory.official_pda_text,input.official_pda_text);
  assert.equal(r.inventory.authority,'PROPOSED_NOT_CANONICAL');
  assert.equal(out.status,'NOT_EVALUABLE');assert.equal(out.production_approval,false);
  assert.equal(out.SEMANTICALLY_SUFFICIENT,null);assert.deepEqual(r,before);
 });
 test(`${input.pda_id}: even synthetically complete bindings and all literal witnesses do not prove semantics`,()=>{
  const r=recordFor(input);r.origin='SYNTHETIC_CONTRACT_ONLY';
  r.binding.source_hash=hash('synthetic binding only');r.binding.blueprint_hash=hash('synthetic binding only');
  const out=evaluateWitnesses(r);
  assert.equal(out.VALID_QUOTE,true);assert.equal(out.COMPONENT_COVERED,true);
  assert.equal(out.SEMANTICALLY_SUFFICIENT,null);assert.equal(out.status,'NOT_EVALUABLE');
 });
 test(`${input.pda_id}: authentic complete curricular positive remains unavailable`,{
  skip:'No complete authentic witnesses or independent assessment; synthetic fixtures cannot fill this gap.'
 },()=>{});
}
test('synthetic-only complete contract remains NOT_EVALUABLE, never pedagogical approval',()=>{
 const r=syntheticRecord(),out=evaluateWitnesses(r,syntheticAssessments(r));
 assert.equal(out.VALID_QUOTE,true);assert.equal(out.COMPONENT_COVERED,true);
 assert.equal(out.inventory_reviewed,true);assert.equal(out.SEMANTICALLY_SUFFICIENT,null);
 assert.equal(out.production_approval,false);assert.ok(out.reasons.includes('SYNTHETIC_CONTRACT_CHECK_ONLY'));
});
test('no automatic splitting of alternatives, conditions or official conjunctions',()=>{
 const official='Si es el caso, observa gas o carbón y explica.';
 const i=proposeComponents(official,[official]);
 assert.equal(i.components.length,1);assert.equal(i.components[0].span.quote,official);
 assert.throws(()=>literalSpan('x x','x'),/AMBIGUOUS/);
 assert.throws(()=>proposeComponents(official,['texto ajeno']),/MISSING/);
});
for(const defect of ['missing','duplicate','foreign'])test(`component coverage rejects ${defect} witnesses`,()=>{
 const r=syntheticRecord();
 if(defect==='missing')r.witnesses.pop();
 if(defect==='duplicate')r.witnesses.push(structuredClone(r.witnesses[0]));
 if(defect==='foreign')r.witnesses[0].component_id='foreign';
 assert.equal(evaluateWitnesses(r).status,'NOT_EVALUABLE');assert.equal(evaluateWitnesses(r).COMPONENT_COVERED,false);
});
for(const defect of ['offset','quote','hash','field','description','evidence'])test(`literal provenance rejects invalid ${defect}`,()=>{
 const r=syntheticRecord(),w=r.witnesses[0];
 if(defect==='offset')w.action.start++;
 if(defect==='quote')w.action.quote='Invented quote';
 if(defect==='hash')w.action.source_hash=hash('foreign');
 if(defect==='field')w.action.field='official_pda';
 if(defect==='description')w.concrete_action='Generic fulfillment';
 if(defect==='evidence')w.evidence.quote='';
 const out=evaluateWitnesses(r);assert.equal(out.VALID_QUOTE,false);assert.equal(out.SEMANTICALLY_SUFFICIENT,null);
});
test('whole-PDA quotation and reviewer PASS fields have no semantic authority',()=>{
 const r=syntheticRecord();r.reviewer_status='PASS';r.semantically_verified=true;
 assert.equal(evaluateWitnesses(r).SEMANTICALLY_SUFFICIENT,null);
});
for(const defect of ['unavailable','self','unverified','throws','wronghash','wrongversion','incomplete','contradiction','unknown'])test(`independent assessment ${defect} fails closed`,()=>{
 const r=syntheticRecord(),options=syntheticAssessments(r);
 if(defect==='unavailable')options.semanticAssessment=null;
 if(defect==='self')options.semanticAssessment.evaluator_id=r.producer_id;
 if(defect==='unverified')delete options.verifyReceipt;
 if(defect==='throws')options.verifyReceipt=()=>{throw Error('unavailable');};
 if(defect==='wronghash')options.semanticAssessment.payload_hash=hash('another graph');
 if(defect==='wrongversion')options.semanticAssessment.version='V1';
 if(defect==='incomplete')options.semanticAssessment.component_checks.pop();
 if(defect==='contradiction')options.semanticAssessment.component_checks[0].verdict='CONTRADICTORY';
 if(defect==='unknown')options.semanticAssessment.component_checks[0].verdict='UNKNOWN';
 const out=evaluateWitnesses(r,options);
 assert.equal(out.status,'NOT_EVALUABLE');assert.equal(out.production_approval,false);assert.equal(out.SEMANTICALLY_SUFFICIENT,null);
});
test('inventory completeness and relationship adjudication cannot be skipped',()=>{
 const r=syntheticRecord(),options=syntheticAssessments(r);
 options.inventoryAssessment.relationships_reviewed=false;
 assert.equal(evaluateWitnesses(r,options).inventory_reviewed,false);
});
test('changed graph, source or witness invalidates an existing receipt',()=>{
 for(const field of ['graph_hash','source_hash','critical_input_hash']){
  const r=syntheticRecord(),options=syntheticAssessments(r);r.binding[field]=hash('changed');
  assert.equal(evaluateWitnesses(r,options).inventory_reviewed,false);
 }
});
test('malformed records fail closed instead of throwing',()=>{
 for(const r of [null,{},[],{version:VERSION}])assert.equal(evaluateWitnesses(r).status,'NOT_EVALUABLE');
});

// Compatibility branch probes ONLY: fabricated binding hashes and test verifier.
// HISTORICAL_LOG here exercises the envelope branch, not a genuine historical
// semantic adjudication. Results must never be described as curricular positives.
for(const [verdict,expected] of [['INSUFFICIENT','FAIL'],['UNKNOWN','NOT_EVALUABLE'],
 ['CONTRADICTORY','NOT_EVALUABLE'],['SUFFICIENT','SUFFICIENT_BY_EXTERNAL_ASSESSMENT']]){
 test(`SYNTHETIC envelope compatibility: external ${verdict} maps to ${expected}, with no production approval`,()=>{
  const r=syntheticRecord();r.origin='HISTORICAL_LOG';
  const out=evaluateWitnesses(r,syntheticAssessments(r,verdict));
  assert.equal(out.status,expected);assert.equal(out.production_approval,false);
 });
}
