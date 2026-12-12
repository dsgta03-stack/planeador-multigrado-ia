import test from 'node:test';
import assert from 'node:assert/strict';
import { indexedText, literalEvidence, resolveTextReference, PDA_REFERENCE_FORMAT } from '../text-evidence.mjs';
import { applyEvidenceAudit, pdaReferenceSources, resolvePdaReviewReferences } from '../semantic-evidence.mjs';

function data() {
 const official='Investiga el trabajo; explica sus cambios.';
 const evidence='La investigación documenta el trabajo; la explicación describe sus cambios.';
 const c={contribution_id:'grade_5',grade:5,pda_ids:['pda'],project_contribution:evidence,expected_evidence:evidence};
 const stage={stage_id:'stage_1',output_artifact_id:'artifact_1',student_operation:evidence,acceptance_criteria:[],consumed_by:[]};
 return {constraints:{selected_pda_ids:['pda']},methodology:{required_operations:[]},
  curriculum:{pdas:[{pda_id:'pda',grade:5,pda_official:official}]},
  blueprint:{pda_analysis:[],grade_contributions:[c],project_stages:[stage],final_outcome:{functional_requirements:[]},
   session_progression:[{pda_focus:['pda'],expected_output_artifact_ids:['artifact_1']}]}};
}
function review(input) {
 const sources=pdaReferenceSources(input);
 const end=sources.official[0].tokens.length,last=sources.stages[0].operation.length;
 const row=(official_ref,range)=>({component_type:0,official_ref,anchor_ref:official_ref,
  contribution_id:'grade_5',stage_id:'stage_1',contribution_ref:range,operation_ref:range,evidence_ref:range,
  bps004:'PASS',bps005:'PASS',reason:'Acción y registro en la unidad correcta.'});
 return {audit_version:'LOCAL_EVIDENCE_V1',pda_reference_format:PDA_REFERENCE_FORMAT,pda_checks:[{
  pda_id:'pda',grade:5,contribution_ids:['grade_5'],stage_ids:['stage_1'],artifact_ids:['artifact_1'],evidence_reason:'Registros propios.',
  bps004:'PASS',bps005:'PASS',component_checks:[row([1,3],[1,5]),row([4,end],[6,last])],
 }]};
}
const pdaStatus=(input,audit)=>applyEvidenceAudit(input,resolvePdaReviewReferences(input,audit))
 .filter(f=>['BPS-004','BPS-005'].includes(f.rule_id)).map(f=>f.status);

test('175def5a: indexed spans preserve original punctuation and nominalization without copying either text',()=>{
 const input=data(),audit=review(input);
 assert.deepEqual(pdaStatus(input,audit),['PASS','PASS']);
 const fields=resolvePdaReviewReferences(input,audit).pda_checks[0].component_checks;
 assert.equal(fields.map(x=>x.official_span).join(''),input.curriculum.pdas[0].pda_official);
 assert.match(fields[0].operation_quote,/investigación.*trabajo;/);
});
test('f73a627d: missing or overlapping official components cannot pass',()=>{
 const input=data(),audit=review(input);
 audit.pda_checks[0].component_checks.pop();
 assert.deepEqual(pdaStatus(input,audit),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const merged=review(input),end=pdaReferenceSources(input).official[0].tokens.length;
 merged.pda_checks[0].component_checks=[{...merged.pda_checks[0].component_checks[0],official_ref:[1,end],anchor_ref:[1,end],contribution_ref:[1,10],operation_ref:[1,10],evidence_ref:[1,10]}];
 assert.deepEqual(pdaStatus(input,merged),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const overlapping=review(input);
 overlapping.pda_checks[0].component_checks[1].official_ref=[3,6];
 assert.deepEqual(pdaStatus(input,overlapping),['NOT_EVALUABLE','NOT_EVALUABLE']);
});
test('48283d81: a recut reference cannot expand into the rest of the activity automatically',()=>{
 const input=data(),audit=review(input);
 audit.pda_checks[0].component_checks[0].operation_ref=[1,2];
 assert.deepEqual(pdaStatus(input,audit),['NOT_EVALUABLE','NOT_EVALUABLE']);
 assert.equal(literalEvidence(input.blueprint.project_stages[0].student_operation,'La investigación ... el trabajo'),'');
});
test('1f00a08f: transcriptions are not evidence, whereas exact indices recover original source words',()=>{
 const source='Indaga en el trabajo de la comunidad.';
 assert.deepEqual(indexedText(source).slice(0,4),[[1,'Indaga'],[2,'en'],[3,'el'],[4,'trabajo']]);
 assert.equal(resolveTextReference(source,[1,4]).text,'Indaga en el trabajo ');
 assert.equal(literalEvidence(source,'Indaga in el trabalho'),'');
 assert.equal(literalEvidence(source,'Indaga en el trabajo;'),'Indaga en el trabajo');
 assert.equal(resolveTextReference(source,[4,3]),null);
});
test('references to a stage not authorized for the PDA fail closed',()=>{
 const input=data(),audit=review(input);
 input.blueprint.session_progression[0].pda_focus=[];
 assert.deepEqual(pdaStatus(input,audit),['NOT_EVALUABLE','NOT_EVALUABLE']);
});
