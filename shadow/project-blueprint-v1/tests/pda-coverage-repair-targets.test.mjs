import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyEvidenceAudit,buildPdaCoverageRepairTargets} from '../semantic-evidence.mjs';
import {generateShadow} from '../shadow.mjs';
import {callProvider} from '../provider.mjs';

const fixture=()=>JSON.parse(readFileSync(new URL('../fixtures/PB-010.json',import.meta.url))).input;
const failingSimplifiedAudit=input=>({
 audit_version:'LOCAL_EVIDENCE_V1',
 pda_checks:input.curriculum.pdas.filter(p=>input.constraints.selected_pda_ids.includes(p.pda_id)).map(p=>{
  const contribution=input.blueprint.grade_contributions.find(row=>row.grade===p.grade&&row.pda_ids.includes(p.pda_id));
  const session=input.blueprint.session_progression.find(row=>row.pda_focus.includes(p.pda_id));
  const stage=input.blueprint.project_stages.find(row=>session.expected_output_artifact_ids.includes(row.output_artifact_id));
  const anchor=p.pda_official.split(/\s+/u).slice(0,2).join(' ');
  return {pda_id:p.pda_id,grade:p.grade,contribution_ids:[contribution.contribution_id],stage_ids:[stage.stage_id],operation_quote:stage.student_operation.slice(0,60),artifact_ids:[stage.output_artifact_id],evidence_reason:'Synthetic abbreviated reviewer rationale.',component_checks:[{official_span:p.pda_official,component_type:'ACTION',anchor_quote:anchor,contribution_id:contribution.contribution_id,contribution_quote:contribution.project_contribution,stage_id:stage.stage_id,operation_quote:stage.student_operation.slice(0,60),evidence_quote:contribution.expected_evidence,bps004:'NOT_EVALUABLE',bps005:'NOT_EVALUABLE',reason:'Synthetic incomplete single-component review'}],bps004:'NOT_EVALUABLE',bps005:'NOT_EVALUABLE'};
 }),stage_checks:[],methodology_checks:[],findings:[]
});

test('the existing one-revision repair request gets separate owner-bound omissions from two simplified PDA rows',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 const input=fixture(),{blueprint,...sources}=input,audit=failingSimplifiedAudit(input);
 let capturedRepair=null;
 try{
  const provider=async(task,_sources,options={})=>{
   if(task==='GENERATE')return {output:structuredClone(blueprint),telemetry:{task}};
   if(task==='REVIEW')return {output:structuredClone(audit),telemetry:{task}};
   assert.equal(task,'REPAIR');
   return callProvider(task,_sources,{
    ...options,endpoint:'https://example.test/plan-project-blueprint-v1-shadow',token:'synthetic-unit-test-token',
    fetchImpl:async(_url,init)=>{
     const body=JSON.parse(init.body);capturedRepair=body.prompt.repair;
     return new Response(JSON.stringify({output:capturedRepair.previous_blueprint}),{status:200,headers:{'content-type':'application/json'}});
    },
   });
  };
  const result=await generateShadow(sources,{},provider);
  assert.notEqual(result.status,'APPROVED','an unchanged failed proposal must remain rejected');
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }
 assert.ok(capturedRepair,'the existing repair operation must be reached exactly through its normal provider request');
 const targets=capturedRepair.pda_coverage_targets;
 assert.equal(targets.length,2);
 for(const pda of input.curriculum.pdas.filter(row=>input.constraints.selected_pda_ids.includes(row.pda_id))){
  const target=targets.find(row=>row.pda_id===pda.pda_id);
  assert.ok(target,`missing targeted work item for ${pda.pda_id}`);
  assert.equal(target.owner_grade,pda.grade);
  assert.equal(target.official_text,pda.pda_official);
  assert.ok(target.unanchored_official_terms.length>0,'the unanchored official content is named, not reduced to a generic BPS summary');
  assert.ok(target.owner_contributions.every(row=>input.blueprint.grade_contributions.some(current=>current.contribution_id===row.contribution_id&&current.grade===pda.grade&&current.pda_ids.includes(pda.pda_id))));
  assert.ok(target.eligible_stage_evidence.length>0);
  assert.ok(target.component_targets.some(row=>row.missing_requirements.includes('COMPONENT_OPERATION_QUOTE_NOT_LITERAL_OR_UNGROUNDED')));
 }
 assert.match(capturedRepair.instruction,/cada pda_coverage_target como una tarea separada/);
 assert.match(capturedRepair.instruction,/no basta copiar el término, citarlo, cambiar el estado/);
});

function minimalOwnerInput(officialText,operation,contributionText,evidenceText){
 const input=fixture(),pda=input.curriculum.pdas[0],grade=pda.grade,pdaId=pda.pda_id;
 pda.pda_official=officialText;
 input.constraints.selected_pda_ids=[pdaId];input.constraints.grades=[grade];
 input.curriculum.pdas=[pda];input.blueprint.pda_analysis=input.blueprint.pda_analysis.filter(row=>row.pda_id===pdaId);
 input.blueprint.grade_contributions=[{...input.blueprint.grade_contributions.find(row=>row.pda_ids.includes(pdaId)),contribution_id:`owner_${grade}`,grade,pda_ids:[pdaId],project_contribution:contributionText,expected_evidence:evidenceText}];
 input.blueprint.project_stages=[{stage_id:'owner_stage',student_operation:operation,output_artifact_id:'owner_artifact',expected_output:'Owner-specific trace',acceptance_criteria:['The trace reflects the operation.'],consumed_by:['outcome']}];
 input.blueprint.session_progression=[{session_number:1,pda_focus:[pdaId],expected_output_artifact_ids:['owner_artifact']}];
 return input;
}
function reviewerRow(input,{anchor,componentStatuses=['PASS','PASS']}={}){
 const pda=input.curriculum.pdas[0],owner=input.blueprint.grade_contributions[0],stage=input.blueprint.project_stages[0];
 return {pda_id:pda.pda_id,grade:pda.grade,contribution_ids:[owner.contribution_id],stage_ids:[stage.stage_id],operation_quote:stage.student_operation,artifact_ids:[stage.output_artifact_id],evidence_reason:'Synthetic reviewer explanation.',component_checks:[{official_span:pda.pda_official,component_type:'ACTION',anchor_quote:anchor,contribution_id:owner.contribution_id,contribution_quote:owner.project_contribution,stage_id:stage.stage_id,operation_quote:stage.student_operation,evidence_quote:owner.expected_evidence,bps004:componentStatuses[0],bps005:componentStatuses[1],reason:'Synthetic component review'}],bps004:componentStatuses[0],bps005:componentStatuses[1]};
}

test('complete owner action and evidence need no repair target',()=>{
 const text='Registra cantidades.';
 const input=minimalOwnerInput(text,'Registra cantidades en un registro observable.','Registra cantidades.','Registra cantidades.');
 const audit={pda_checks:[reviewerRow(input,{anchor:'Registra cantidades'})]};
 assert.deepEqual(applyEvidenceAudit(input,audit).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['PASS','PASS']);
 assert.deepEqual(buildPdaCoverageRepairTargets(input,audit),[]);
});

test('literal but partial quotes cannot pass; omitted official components become owner-bound repair work',()=>{
 const text='Registra cantidades y compara resultados.';
 const input=minimalOwnerInput(text,'Registra cantidades en una tabla.','Registra cantidades.','Registra cantidades.');
 const audit={pda_checks:[reviewerRow(input,{anchor:'Registra cantidades'})]};
 const findings=applyEvidenceAudit(input,audit).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id));
 assert.deepEqual(findings.map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const [target]=buildPdaCoverageRepairTargets(input,audit);
 assert.equal(target.owner_grade,input.curriculum.pdas[0].grade);
 assert.deepEqual(target.unanchored_official_terms.map(row=>row.term),['compara','resultados']);
 assert.equal(target.eligible_stage_evidence[0].student_operation,'Registra cantidades en una tabla.');
});
