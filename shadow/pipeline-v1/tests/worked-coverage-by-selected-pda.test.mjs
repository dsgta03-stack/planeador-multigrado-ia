import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionFixture } from '../../session-graph-v1/tests/session-fixture.mjs';
import { validateSessionGraphAuthoring } from '../../session-graph-v1/authoring.mjs';
import { repairTargetsFromContext, validateRepairTargets } from '../session-provider.mjs';

const COMPLETE_GRADE_1='Explica una situación de convivencia que observó en el aula y propone un acuerdo concreto para mejorar la escucha del grupo.';
const COMPLETE_GRADE_3='Indaga consultando los recuerdos del grupo sobre formas de convivencia; compara las respuestas y registra los hallazgos en una tabla; explica su importancia y la comparte con otra pareja.';

function fixture(){
 const f=sessionFixture();
 f.constraints.selected_pda_ids=['p1','p3'];
 f.curriculum.pdas.find(p=>p.pda_id==='p1').pda_official='Explica una situación de convivencia y propone un acuerdo concreto para mejorarla.';
 f.curriculum.pdas.find(p=>p.pda_id==='p3').pda_official='Indaga sobre las formas de convivencia del grupo, explica su importancia y la comparte.';
 for(const session of f.proposal.sessions)for(const activity of session.activities)for(const grade of activity.grade_participation){
  for(const mobilization of grade.pda_mobilization)if(['p1','p3'].includes(mobilization.pda_id))mobilization.status='DEVELOPING';
  if(grade.grade===1)grade.student_action='Distingue situaciones observadas del aula.';
  if(grade.grade===3)grade.student_action='Observa las formas de convivencia del grupo.';
 }
 return f;
}
function sourceOf(f){return {constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology,blueprint:f.blueprint};}
function missingCoverageContext(f){
 const source=sourceOf(f);let error;
 try{validateSessionGraphAuthoring(f.proposal,source)}catch(e){error=e;}
 assert.equal(error?.code,'SESSION_GRAPH_AUTHORING_INVALID');
 assert.match(error.message,/PDA_WORKED_COVERAGE missing pda_id=p1 grade=1/);
 assert.match(error.message,/PDA_WORKED_COVERAGE missing pda_id=p3 grade=3/);
 return {source,error,ctx:{sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},blueprint:f.blueprint,approval:f.approval,previous_proposal:f.proposal,compile_error:{code:error.code,message:error.message}}};
}
function repairBoth(f){
 const repaired=structuredClone(f.proposal),activity=repaired.sessions[0].activities.find(a=>a.activity_key==='a2');
 const grade1=activity.grade_participation.find(g=>g.grade===1),grade3=activity.grade_participation.find(g=>g.grade===3);
 grade1.student_action=COMPLETE_GRADE_1;grade1.evidence='Explicación de la situación observada y acuerdo concreto anotado.';
 grade3.student_action=COMPLETE_GRADE_3;grade3.evidence='Tabla de respuestas comparadas y explicación compartida con otra pareja.';
 grade1.pda_mobilization.find(m=>m.pda_id==='p1').status='WORKED';
 grade3.pda_mobilization.find(m=>m.pda_id==='p3').status='WORKED';
 return repaired;
}

test('all-DEVELOPING is an authoring contract failure and yields one actionable target per selected PDA/grade',()=>{
 const f=fixture(),{ctx,error}=missingCoverageContext(f),targets=repairTargetsFromContext(ctx);
 assert.equal((error.message.match(/PDA_WORKED_COVERAGE missing/g)||[]).length,2);
 assert.deepEqual(targets.map(t=>[t.rule_id,t.pda_id,t.grade]),[['PDA_WORKED_COVERAGE','p1',1],['PDA_WORKED_COVERAGE','p3',3]]);
 assert.deepEqual(targets.map(t=>t.allowed_sessions),[[1,2],[1,2]]);
 assert.ok(targets.every(t=>t.eligible_activity_refs.some(row=>row.pda_status==='DEVELOPING')));
});

test('changing only both DEVELOPING labels to WORKED is rejected; complete literal actions and owned evidence pass',()=>{
 const f=fixture(),{source,ctx}=missingCoverageContext(f),targets=repairTargetsFromContext(ctx);
 const labelOnly=structuredClone(f.proposal),activity=labelOnly.sessions[0].activities.find(a=>a.activity_key==='a2');
 activity.grade_participation.find(g=>g.grade===1).pda_mobilization.find(m=>m.pda_id==='p1').status='WORKED';
 activity.grade_participation.find(g=>g.grade===3).pda_mobilization.find(m=>m.pda_id==='p3').status='WORKED';
 assert.throws(()=>validateRepairTargets(labelOnly,source,targets),/PDA_WORKED_COVERAGE_INCOMPLETE/);
 const repaired=repairBoth(f);
 assert.equal(validateRepairTargets(repaired,source,targets),true);
 assert.equal(validateSessionGraphAuthoring(repaired,source),true);
 assert.equal(activity.grade_participation.find(g=>g.grade===1).student_action,'Distingue situaciones observadas del aula.');
 assert.equal(repaired.sessions[0].activities.find(a=>a.activity_key==='a2').grade_participation.find(g=>g.grade===1).student_action,COMPLETE_GRADE_1);
 assert.equal(repaired.sessions[0].activities.find(a=>a.activity_key==='a2').grade_participation.find(g=>g.grade===3).student_action,COMPLETE_GRADE_3);
});
