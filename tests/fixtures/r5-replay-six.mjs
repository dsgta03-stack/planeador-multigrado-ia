// Only the saved upstream artifacts are real. The missing repair and semantic
// replies are controlled fixtures, never evidence of live pedagogical approval.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createSessionGraphDrivers} from '../../shadow/pipeline-v1/session-provider.mjs';
import {workedSemanticMissing} from '../../shadow/session-graph-v1/authoring.mjs';
import {SGS} from '../../shadow/session-graph-v1/catalog.mjs';
import {hash} from '../../shadow/project-blueprint-v1/contracts.mjs';

const cases=JSON.parse(readFileSync(new URL('../../shadow/pipeline-v1/tests/fixtures/real-six-grade-7727083c-5f134182.json',import.meta.url)));
const responses={
 '7727083c':[4,5,'F5-SPC-5-023',
 'Explica a la comunidad escolar cómo las acciones de consumo responsable y separación de residuos protegen la biodiversidad local y registra las observaciones del recorrido de aplicación en el cuaderno.',
 'Registro de observaciones sobre cuidado de la biodiversidad y consumo responsable en la jornada de aplicación.'],
 '5f134182':[5,6,'F5-SPC-6-023',
 'Presenta las fichas descriptivas de los prototipos de bioconstrucción y promueve acciones de consumo responsable en la escuela, familia y comunidad para fortalecer estilos de vida sustentables en los acuerdos finales.',
 'Fichas descriptivas y registro de compromisos comunitarios de consumo responsable y estilos de vida sustentables.']
};

export function realCase(id,reject=false,onRepairSend=()=>{}){
 const fx=structuredClone(cases[id]);
 const [session,grade,pda_id,student_action,evidence]=responses[id];
 const proposal=structuredClone(fx.session_repair_proposal);
 const target=proposal.sessions[session-1].activities[0].grade_participation.find(g=>g.grade===grade);
 assert.deepEqual(target.pda_mobilization,[]);
 if(!reject)Object.assign(target,{student_action,evidence,pda_mobilization:[{pda_id,status:'DEVELOPING'}]});
 const {grade:ownerGrade,...change}=target;
 const receipts=new Map();
 const driver=createSessionGraphDrivers({
  endpoint:'https://offline.invalid/plan-project-blueprint-v1-shadow',token:'x'.repeat(64),durableEvidence:true,minIntervalMs:0,pollIntervalMs:0,maxPolls:2,sleep:async()=>{},
  fetchImpl:async(_url,opts)=>{
   const body=JSON.parse(opts.body);
   if(body.task==='EVIDENCE_READ')return Response.json(receipts.get(body.request_id));
   onRepairSend();
   assert.deepEqual(body.prompt.repair_session_numbers,[session]);
   assert.equal(body.prompt.slots.length,1);
   assert.equal(body.prompt.slots[0].grade,ownerGrade);
   assert.equal(body.prompt.previous_proposal,undefined);
   receipts.set(body.request_id,{http_status:200,body:{output:{status:'PROPOSAL',reason:'SGD-014 controlled offline reply',changes:{[body.prompt.slots[0].id]:change}}}});
   return Response.json({status:'ACCEPTED',request_id:body.request_id},{status:202});
  }
 });
 return {...fx,targetEvidence:evidence,async repair(ctx){
  const fixed=await driver.sessionRepair(ctx);
  if(reject)return fixed;
  assert.equal(fixed.preservation_receipt.verified,true);
  assert.equal(fixed.preservation_receipt.preserved_sessions_count,4);
  assert.equal(fixed.preservation_receipt.preserved_grade_rows_count,5);
  return fixed;
 }};
}

const pinned={
 '7727083c':{
  graph:'6d1a8a637ba9e5f1b2a5576c74c42e5010352b76e960238ac05daa5e7a6e8a08',
  WORKED:'52063d916664a44bd6d618e82be1f04e4c04bab5539f0c8784088fd8ade7850e',
  METHODOLOGY:'bf5f8c4101649a686a2f7329e93851bc07fe986c8c03b63df7a5988f6481099b',
  FUNCTIONAL:'b7adbe52a55e63b6e7f0c847696a0a4673204f5fa20eecabe32998f725190168'
 },
 '5f134182':{
  graph:'3e5df9f664bcb2cc9e2b1573a30c49909e16082e143efa24d82d1926b4240e8d',
  WORKED:'72bdf93ba004c59d84561f728281a4befc0c94f3477207dbbed1b01c7badc838',
  METHODOLOGY:'b6d2a908a6f434f06d651813a8ff25d70e5b53e7100918bfef7d8c1e0343e9b8',
  FUNCTIONAL:'fa5c078a347db9b3eb71e8d1c2574ae8c35693ebd915527ba48b8007f09eb990'
 }
};
export function controlledReview(body,sample){
 const {graph,constraints,curriculum}=body.input;
 const sessions=graph.sessions;
 assert.equal(hash(sessions),pinned[sample].graph);
 const acts=sessions.flatMap(s=>s.activities);
 const rows=acts.flatMap(a=>a.grade_participation);
 const covered=new Set(rows.flatMap(g=>g.pda_mobilization.filter(m=>m.status==='WORKED'&&
  curriculum.pdas.some(p=>p.pda_id===m.pda_id&&p.grade===g.grade&&!workedSemanticMissing(p.pda_official,g.student_action).length)).map(m=>m.pda_id)));
 const checks=[
  sessions.length===5&&sessions.every(s=>s.project_state_before&&s.project_state_after),
  covered.size===6&&constraints.selected_pda_ids.every(id=>covered.has(id)),
  acts.every(a=>a.evidence&&a.assessment_criteria.length),
  sessions.every(s=>s.methodology_operations.every(op=>s.activities.some(a=>a.methodology_operations.includes(op)))),
  acts.every(a=>a.output&&a.contribution_mode==='DIRECT'&&a.contributes_to_artifact_ids.length),
  acts.every(a=>a.common_student_action&&a.execution.connection),
  sessions.every(s=>constraints.grades.every(g=>s.activities.some(a=>a.grade_participation.some(p=>p.grade===g)))),
  acts.some(a=>a.functional_requirement_ids.length),
  rows.every(g=>g.student_action&&g.evidence&&g.differentiation),
  sessions.every(s=>s.activities.reduce((sum,a)=>sum+a.minutes,0)<=constraints.minutes_per_session),
  acts.every(a=>a.execution.student_steps.length&&a.execution.grouping),
  sessions.at(-1).terminal&&sessions.at(-1).next_session_dependency===null
 ];
 const findings=Object.entries(SGS).map(([rule_id,expected])=>({
  rule_id,expected,severity:'CRITICAL',scope:'OFFLINE_REPLAY',observed:'Controlled structural evidence for '+rule_id,
  status:checks[Number(rule_id.slice(4))-1]?'PASS':'FAIL'
 }));
 assert.deepEqual(findings.filter(x=>x.status==='FAIL').map(x=>x.rule_id),[]);
 return {input_hash:body.input_hash,findings};
}

export function controlledAudit({claims,input_hash},sample,focus){
 // Reconstitute the exact input to the independent fixture oracle. No pinned digest changes.
 if(focus==='WORKED')claims={...claims,worked:claims.worked.map(({literal_sources,...row})=>{
  const join=prefix=>Object.entries(literal_sources).filter(([k])=>k.startsWith(prefix)).map(([,s])=>s).join('');
  return {...row,student_action:join('A'),evidence:join('E')};
 })};
 assert.equal(hash(claims),pinned[sample][focus]);
 const reason='Controlled reviewer fixture limited to the repaired six-grade examples';
 return {input_hash,worked_audits:claims.worked.map(c=>{
  assert.ok(c.obligations?.length&&c.evidence&&c.student_action);
  assert.deepEqual(workedSemanticMissing(c.official_pda,c.student_action),[]);
  return {activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:'PASS',reason,
   component_checks:c.obligations.map(x=>({component:x.component_id,component_id:x.component_id,satisfied:true,exact_quote:c.student_action,evidence_quote:c.evidence}))};
 }),methodology_link_audits:claims.methodology_links.map(c=>({operation:c.operation,activity_id:c.activity_id,status:c.common_student_action?'PASS':'FAIL',exact_quote:c.common_student_action,reason})),
 functional_link_audits:claims.functional_links.map(c=>({requirement_id:c.requirement_id,activity_id:c.activity_id,status:c.common_student_action&&c.evidence?'PASS':'FAIL',action_quote:c.common_student_action,evidence_quote:c.evidence,reason}))};
}
