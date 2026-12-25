import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {workedSemanticMissing,normalizeSessionGraphAuthoring,validateSessionGraphAuthoring} from '../../session-graph-v1/authoring.mjs';
import {deriveSessionObligations,collectStructuralSessionDefects} from '../../session-graph-v1/session-obligations.mjs';
import {compileSessionGraph,validateCompiledSessionGraph} from '../../session-graph-v1/session-graph.mjs';
import {classifyRepairKind,applyDeterministicMechanicalRepairs} from '../mechanical-session-repair.mjs';
import {computeSurgicalRepairScope,mergeSurgicalRepairProposal,assertApprovedContentPreserved} from '../surgical-session-repair.mjs';
import {repairTargetsFromContext,mergeEnrichedRepairTargets,validateRepairTargets,createSessionGraphDrivers} from '../session-provider.mjs';
import {blueprintApprovalFromEnvelope,runShadowPipeline} from '../pipeline.mjs';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const FIXTURES=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','real-six-grade-7727083c-5f134182.json'),'utf8'));

function gradeChanges(body,proposal){
 assert.equal(body.prompt.protocol,'SESSION_SCOPED_PATCH_V1');
 assert.equal(Object.hasOwn(body.prompt,'previous_proposal'),false);
 assert.equal(body.prompt.slots.length,1);
 assert.ok(body.input.constraints&&body.input.methodology&&body.input.curriculum);
 const slot=body.prompt.slots[0];
 const activity=proposal.sessions.find(s=>s.session_number===slot.session_number).activities.find(a=>a.activity_key===slot.activity_key);
 const {grade,...patch}=activity.grade_participation.find(g=>g.grade===slot.grade);
 return {[slot.id]:patch};
}

function loadRealCase(id){
 const fx=FIXTURES[id];
 const approval=blueprintApprovalFromEnvelope(fx.blueprint_envelope);
 const source={
  blueprint:fx.blueprint_envelope.blueprint,
  approval,
  constraints:fx.sources.constraints,
  curriculum:fx.sources.curriculum,
  methodology:fx.sources.methodology
 };
 return {fx,source,approval};
}

test('P0.2: deriveSessionObligations deterministically derives all 5x6 session/grade/PDA obligations from real 7727083c and 5f134182 Blueprints',()=>{
 for(const [id,expectedSession,expectedGrade,expectedPda] of [
  ['7727083c',4,5,'F5-SPC-5-023'],
  ['5f134182',5,6,'F5-SPC-6-023']
 ]){
  const {source}=loadRealCase(id);
  const matrix=deriveSessionObligations(source);
  assert.equal(matrix.version,'SESSION_OBLIGATION_MATRIX_V1');
  assert.deepEqual(matrix.grades,[1,2,3,4,5,6]);
  assert.equal(matrix.sessions.length,5);
  assert.equal(matrix.selected_pda_worked_matrix.length,6);
  const sess=matrix.sessions.find(s=>s.session_number===expectedSession);
  const gObl=sess.grades.find(g=>g.grade===expectedGrade);
  assert.equal(gObl.participation_required,true);
  assert.equal(gObl.mobilization_required,true);
  assert.deepEqual(gObl.owned_focus_pda_ids,[expectedPda]);
  // Grades without owned focus PDA in this session must have must_be_empty=true
  for(const g of sess.grades){
   if(g.owned_focus_pda_ids.length===0){
    assert.equal(g.mobilization_required,false);
    assert.equal(g.must_be_empty,true);
    assert.deepEqual(g.allowed_statuses,[]);
   }
  }
 }
});

test('P0.2: collectStructuralSessionDefects jointly detects SGD-014 alongside SGD-017 and WORKED on real 7727083c and 5f134182 SA proposals',()=>{
 {
  const {fx,source}=loadRealCase('7727083c');
  const defects=collectStructuralSessionDefects(fx.session_authoring_proposal,source);
  assert.equal(defects.filter(d=>d.rule_id==='SGD-017').length,3);
  assert.equal(defects.filter(d=>d.rule_id==='WORKED_COGNITIVE_REQUIREMENTS').length,3);
  const sgd014=defects.filter(d=>d.rule_id==='SGD-014');
  assert.equal(sgd014.length,1);
  assert.equal(sgd014[0].session,4);
  assert.equal(sgd014[0].grade,5);
  assert.deepEqual(sgd014[0].required_pda_ids,['F5-SPC-5-023']);
  assert.equal(sgd014[0].repair_kind,'PEDAGOGICAL');
 }
 {
  const {fx,source}=loadRealCase('5f134182');
  const defects=collectStructuralSessionDefects(fx.session_authoring_proposal,source);
  assert.equal(defects.filter(d=>d.rule_id==='SGD-017').length,1);
  assert.equal(defects.filter(d=>d.rule_id==='WORKED_COGNITIVE_REQUIREMENTS').length,1);
  const sgd014=defects.filter(d=>d.rule_id==='SGD-014');
  assert.equal(sgd014.length,1);
  assert.equal(sgd014[0].session,5);
  assert.equal(sgd014[0].grade,6);
  assert.deepEqual(sgd014[0].required_pda_ids,['F5-SPC-6-023']);
  assert.equal(sgd014[0].repair_kind,'PEDAGOGICAL');
 }
});

test('P0.3: enrichment-preserving deduplication never drops enriched SGD-014 metadata when raw defect precedes enriched target',()=>{
 const {fx,source}=loadRealCase('5f134182');
 const rawTarget={
  target_id:'RT-1',
  source:'SESSION_COMPILE',
  scope:null,
  rule_id:'SGD-014',
  session:5,
  grade:6,
  observed:'SGD-014: session 5 grade 6 PDA not mobilized',
  required:'Generic SGD-014 text'
 };
 const enrichedTarget={
  target_id:'RT-2',
  source:'SESSION_COMPILE',
  scope:'$.sessions[5].grade_6',
  rule_id:'SGD-014',
  defect_kind:'PDA_NOT_MOBILIZED',
  session:5,
  grade:6,
  required_pda_ids:['F5-SPC-6-023'],
  official_pdas:[{pda_id:'F5-SPC-6-023',pda_official:source.curriculum.pdas.find(p=>p.pda_id==='F5-SPC-6-023').pda_official}],
  candidate_activity_keys:['act_5_1'],
  already_worked_elsewhere:true,
  observed:'SGD-014: session 5 grade 6 PDA not mobilized',
  required:'Enriched specific instruction naming F5-SPC-6-023 in session 5 grade 6 with concrete student_action and evidence without inventing WORKED.'
 };
 const merged=mergeEnrichedRepairTargets([rawTarget,enrichedTarget]);
 assert.equal(merged.length,1);
 assert.equal(merged[0].target_id,'RT-1');
 assert.deepEqual(merged[0].required_pda_ids,['F5-SPC-6-023']);
 assert.deepEqual(merged[0].candidate_activity_keys,['act_5_1']);
 assert.equal(merged[0].already_worked_elsewhere,true);
 assert.equal(merged[0].repair_kind,'PEDAGOGICAL');
 assert.match(merged[0].required,/F5-SPC-6-023/);

 // Also test repairTargetsFromContext end-to-end on real 5f134182 compile_error
 const targets=repairTargetsFromContext({
  sources:fx.sources,
  blueprint:source.blueprint,
  previous_proposal:fx.session_repair_proposal,
  compile_error:{code:'SESSION_GRAPH_REJECTED',rule:'SGD-014',message:'SGD-014: session 5 grade 6 PDA not mobilized'}
 });
 const sgd014=targets.filter(t=>t.rule_id==='SGD-014');
 assert.equal(sgd014.length,1);
 assert.equal(sgd014[0].session,5);
 assert.equal(sgd014[0].grade,6);
 assert.deepEqual(sgd014[0].required_pda_ids,['F5-SPC-6-023']);
 assert.equal(sgd014[0].already_worked_elsewhere,true);
});

test('P0.3: validateRepairTargets strictly rejects unrepaired SGD-014 and fake WORKED claims on real 7727083c and 5f134182 proposals',()=>{
 for(const [id,sessNum,gradeNum,pdaId] of [
  ['7727083c',4,5,'F5-SPC-5-023'],
  ['5f134182',5,6,'F5-SPC-6-023']
 ]){
  const {fx,source}=loadRealCase(id);
  const targets=repairTargetsFromContext({
   sources:fx.sources,
   blueprint:source.blueprint,
   previous_proposal:fx.session_repair_proposal,
   compile_error:{code:'SESSION_GRAPH_REJECTED',rule:'SGD-014',message:`SGD-014: session ${sessNum} grade ${gradeNum} PDA not mobilized`}
  });
  // Unrepaired real SR proposal MUST be rejected by validateRepairTargets!
  assert.throws(
   ()=>validateRepairTargets(fx.session_repair_proposal,source,targets),
   /SGD-014_PDA_NOT_MOBILIZED/
  );

  // Slapping WORKED onto a partial action without required signals MUST also be rejected!
  const fakeWorked=structuredClone(fx.session_repair_proposal);
  const sRow=fakeWorked.sessions.find(s=>s.session_number===sessNum);
  const gp=sRow.activities[0].grade_participation.find(g=>g.grade===gradeNum);
  gp.pda_mobilization=[{pda_id:pdaId,status:'WORKED'}];
  assert.throws(
   ()=>validateRepairTargets(fakeWorked,source,targets),
   /SGD-014_WORKED_SIGNALS_MISSING/
  );

  // Honest DEVELOPING mobilization aligned to official PDA (already WORKED in Session 3) PASSES!
  const honestRepair=structuredClone(fx.session_repair_proposal);
  const hRow=honestRepair.sessions.find(s=>s.session_number===sessNum);
  const hGp=hRow.activities[0].grade_participation.find(g=>g.grade===gradeNum);
  hGp.pda_mobilization=[{pda_id:pdaId,status:'DEVELOPING'}];
  assert.equal(validateRepairTargets(honestRepair,source,targets),true);
 }
});

test('P0.4: mechanical vs pedagogical separation never invents curricular mobilizations and safely canonicalizes exact literals',()=>{
 const {fx,source}=loadRealCase('7727083c');
 // Classification checks
 assert.equal(classifyRepairKind({rule_id:'SGD-014'}),'PEDAGOGICAL');
 assert.equal(classifyRepairKind({rule_id:'WORKED_COGNITIVE_REQUIREMENTS'}),'PEDAGOGICAL');
 assert.equal(classifyRepairKind({rule_id:'SGD-017',field:'execution.resource_use',repair_kind:'PEDAGOGICAL'}),'PEDAGOGICAL');
 assert.equal(classifyRepairKind({rule_id:'AUTHORIZED_RESOURCE_ENUM',equivalent_resources:['Pizarrón']}),'MECHANICAL');
 assert.equal(classifyRepairKind({rule_id:'FUNCTIONAL_REQUIREMENT_IDS_MAX_ITEMS'}),'MECHANICAL');

 // Deterministic mechanical repair fixes casing/duplicate IDs without altering grade_participation!
 const mutated=structuredClone(fx.session_repair_proposal);
 mutated.sessions[0].activities[0].resources[0]='pizarron';
 mutated.sessions[0].activities[0].execution.resource_use.find(u=>u.resource==='Pizarrón').resource='pizarron';
 const gpBefore=hash(mutated.sessions[0].activities[0].grade_participation);
 const {proposal:cleaned,applied_repairs}=applyDeterministicMechanicalRepairs(mutated,source);
 assert.equal(cleaned.sessions[0].activities[0].resources[0],'Pizarrón');
 assert.ok(cleaned.sessions[0].activities[0].execution.resource_use.some(u=>u.resource==='Pizarrón'));
 assert.ok(applied_repairs.some(r=>r.kind==='RESOURCE_LITERAL_CANONICALIZED'));
 // Grade participation (and SGD-014 empty mobilization on Session 4 Grade 5) MUST remain untouched mechanically!
 assert.equal(hash(cleaned.sessions[0].activities[0].grade_participation),gpBefore);
 assert.deepEqual(cleaned.sessions[3].activities[0].grade_participation.find(g=>g.grade===5).pda_mobilization,[]);
});

test('P0.4: surgical repair preserves approved sessions, activities, and unaffected grades with cryptographic SHA-256 verification and compiles real 7727083c and 5f134182 to valid 6-grade SessionGraphs',async()=>{
 for(const [id,sessNum,gradeNum,pdaId,honestAction,honestEvidence] of [
  [
   '7727083c',4,5,'F5-SPC-5-023',
   'Explica a la comunidad escolar cómo las acciones de consumo responsable y separación de residuos protegen la biodiversidad local y registra las observaciones del recorrido de aplicación en el cuaderno.',
   'Registro de observaciones sobre cuidado de la biodiversidad y consumo responsable en la jornada de aplicación.'
  ],
  [
   '5f134182',5,6,'F5-SPC-6-023',
   'Presenta las fichas descriptivas de los prototipos de bioconstrucción y promueve acciones de consumo responsable en la escuela, familia y comunidad para fortalecer estilos de vida sustentables en los acuerdos finales.',
   'Fichas descriptivas y registro de compromisos comunitarios de consumo responsable y estilos de vida sustentables.'
  ]
 ]){
  const {fx,source}=loadRealCase(id);
  const prev=fx.session_repair_proposal;
  const targets=repairTargetsFromContext({
   sources:fx.sources,
   blueprint:source.blueprint,
   previous_proposal:prev,
   compile_error:{code:'SESSION_GRAPH_REJECTED',rule:'SGD-014',message:`SGD-014: session ${sessNum} grade ${gradeNum} PDA not mobilized`}
  });
  const scope=computeSurgicalRepairScope(prev,targets,source);
  assert.deepEqual(scope.affected_sessions,[sessNum]);
  assert.equal(scope.locked_sessions.length,4);
  assert.equal(scope.locked_grade_rows.length,5);

  // Simulate an LLM response that fixes the target cell BUT erroneously corrupts Session 1 and an unaffected grade!
  const noisyLlmProposal=structuredClone(prev);
  noisyLlmProposal.sessions[0].activities[0].title='CORRUPTED_SESSION_1_TITLE';
  const sTarget=noisyLlmProposal.sessions.find(s=>s.session_number===sessNum);
  const unaffectedGrade=gradeNum===5?4:1;
  sTarget.activities[0].grade_participation.find(g=>g.grade===unaffectedGrade).student_action='CORRUPTED_UNAFFECTED_GRADE';
  sTarget.activities[0].grade_participation.find(g=>g.grade===unaffectedGrade).pda_mobilization=[];
  const targetGp=sTarget.activities[0].grade_participation.find(g=>g.grade===gradeNum);
  targetGp.student_action=honestAction;
  targetGp.evidence=honestEvidence;
  targetGp.pda_mobilization=[{pda_id:pdaId,status:'DEVELOPING'}];

  // Unmerged noisy proposal MUST fail cryptographic preservation!
  assert.throws(
   ()=>assertApprovedContentPreserved(prev,noisyLlmProposal,scope,source),
   /APPROVED_CONTENT_MUTATED/
  );

  // Surgical merge restores all 4 unaffected sessions + 5 unaffected grade rows + all activity fields byte-for-byte!
  const merged=mergeSurgicalRepairProposal(prev,noisyLlmProposal,scope);
  const receipt=assertApprovedContentPreserved(prev,merged,scope,source);
  assert.equal(receipt.verified,true);
  assert.equal(receipt.preserved_sessions_count,4);
  assert.equal(receipt.preserved_grade_rows_count,5);
  assert.match(receipt.preservation_digest,/^[0-9a-f]{64}$/);
  assert.equal(merged.sessions[0].activities[0].title,prev.sessions[0].activities[0].title);

  // Now run the FULL real sessionRepair adapter + compileSessionGraph + validateCompiledSessionGraph!
  const driver=createSessionGraphDrivers({
   endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',
   token:'x'.repeat(64),
   durableEvidence:false,
   fetchImpl:async(_,opts)=>new Response(JSON.stringify({output:{status:'PROPOSAL',reason:'Surgical SGD-014 fix',changes:gradeChanges(JSON.parse(opts.body),noisyLlmProposal)}}))
  });
  const repaired=await driver.sessionRepair({
   sources:fx.sources,
   blueprint:source.blueprint,
   approval:source.approval,
   previous_proposal:prev,
   compile_error:{code:'SESSION_GRAPH_REJECTED',rule:'SGD-014',message:`SGD-014: session ${sessNum} grade ${gradeNum} PDA not mobilized`},
   repair_session_numbers:[sessNum],
   surgical_repair:true
  });
  assert.equal(repaired.preservation_receipt.verified,true);
  assert.equal(repaired.preservation_receipt.preserved_sessions_count,4);

  // Compile and validate the REAL 6-grade SessionGraph!
  const compiled=compileSessionGraph(normalizeSessionGraphAuthoring(repaired.proposal,source),source,{graph_id:fx.graph_id,revision:2});
  validateCompiledSessionGraph(compiled.graph,source);
  assert.equal(compiled.graph.sessions.length,5);
  assert.match(hash(compiled.graph),/^[0-9a-f]{64}$/);

  // Verify every single one of the 6 official PDAs is authentically WORKED (none invented in the repaired cell!)
  for(const pda of source.curriculum.pdas){
   const workedCount=compiled.graph.sessions.flatMap(s=>s.activities).flatMap(a=>a.grade_participation)
    .filter(g=>g.grade===pda.grade&&g.pda_mobilization.some(m=>m.pda_id===pda.pda_id&&m.status==='WORKED')).length;
   assert.ok(workedCount>=1,`Expected WORKED coverage for ${pda.pda_id}`);
  }
  const repairedCell=compiled.graph.sessions.find(s=>s.session_number===sessNum).activities[0].grade_participation.find(g=>g.grade===gradeNum);
  assert.deepEqual(repairedCell.pda_mobilization,[{pda_id:pdaId,status:'DEVELOPING'}]);
 }
});

test('P0.4 + Pipeline: runShadowPipeline with surgicalSessionRepair=true compiles real 7727083c from SESSION_REPAIR failure to SESSION_COMPILE PASS',async()=>{
 const {fx,source}=loadRealCase('7727083c');
 const prev=fx.session_repair_proposal;
 const fixed=structuredClone(prev);
 const gp=fixed.sessions.find(s=>s.session_number===4).activities[0].grade_participation.find(g=>g.grade===5);
 gp.student_action='Explica a la comunidad escolar cómo las acciones de consumo responsable y separación de residuos protegen la biodiversidad local y registra las observaciones del recorrido de aplicación en el cuaderno.';
 gp.evidence='Registro de observaciones sobre cuidado de la biodiversidad y consumo responsable en la jornada de aplicación.';
 gp.pda_mobilization=[{pda_id:'F5-SPC-5-023',status:'DEVELOPING'}];

 let observedRepairSessionNumbers=null;
 const driver=createSessionGraphDrivers({
  endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',
  token:'x'.repeat(64),
  durableEvidence:false,
  fetchImpl:async(_url,opts)=>{
   const body=JSON.parse(opts.body);
   observedRepairSessionNumbers=body.prompt?.repair_session_numbers??null;
   return new Response(JSON.stringify({output:{status:'PROPOSAL',reason:'Surgical SGD-014 fix',changes:gradeChanges(body,fixed)}}));
  }
 });

 const result=await runShadowPipeline({
  sources:fx.sources,
  drivers:{
   blueprintRunner:async()=>fx.blueprint_envelope,
   sessionAuthor:async()=>({proposal:prev}),
   sessionRepair:driver.sessionRepair,
   sessionReview:async()=>{throw Error('STOP_AFTER_COMPILE_FOR_OFFLINE_REGRESSION');}
  },
  options:{graphId:fx.graph_id,surgicalSessionRepair:true,maxSessionRepairs:1}
 });

 assert.deepEqual(observedRepairSessionNumbers,[4]);
 const compilePass=result.stages.find(s=>s.stage==='SESSION_COMPILE'&&s.status==='PASS');
 assert.ok(compilePass,'Expected real 6-grade 7727083c to reach SESSION_COMPILE PASS');
 assert.match(compilePass.graph_hash,/^[0-9a-f]{64}$/);
 const repairStage=result.stages.find(s=>s.stage==='SESSION_REPAIR'&&s.status==='REPAIRED');
 assert.ok(repairStage?.preservation_receipt?.verified);
 assert.equal(repairStage.preservation_receipt.preserved_sessions_count,4);
});

test('Spanish morphology: handles active conjugations/gerunds/pre-gerund scope while strictly rejecting intention infinitives, passive participles, and off-topic inquiries',()=>{
 const pdaPropose='Propone acciones orientadas a promover el consumo responsable en la escuela.';
 const pdaIndaga='Indaga y describe los problemas de contaminación de agua, aire y suelo, y generación de residuos sólidos en su comunidad.';
 const pdaAcuerdos='Indaga acerca de los acuerdos escolares y comparte su importancia.';

 // Valid Spanish active conjugations & gerunds -> PASS
 assert.deepEqual(workedSemanticMissing(pdaPropose,'El grupo analiza el problema proponiendo acciones concretas de consumo responsable.'),[]);
 assert.deepEqual(workedSemanticMissing(pdaPropose,'Sugiriendo alternativas viables y formulando propuestas de consumo responsable en equipos.'),[]);
 assert.deepEqual(workedSemanticMissing(pdaPropose,'Plantea medidas concretas de consumo responsable y acuerda compromisos escolares.'),[]);
 assert.deepEqual(workedSemanticMissing(pdaIndaga,'Indaga y describe los problemas de contaminación de agua, aire y suelo, y generación de residuos sólidos en su comunidad consultando registros accesibles, procesando y contrastando causas y anotando evidencias en fichas.'),[]);

 // Anti-gaming exclusions -> MUST STILL FAIL
 assert.ok(workedSemanticMissing(pdaPropose,'Identifica residuos para proponer acciones en otra clase.').includes('PROPONE_LOCAL_ACTION'));
 assert.ok(workedSemanticMissing(pdaPropose,'Dialoga con la intención de proponer alternativas después.').includes('PROPONE_LOCAL_ACTION'));
 assert.ok(workedSemanticMissing(pdaPropose,'Lee los acuerdos propuestos en el pizarrón.').includes('PROPONE_LOCAL_ACTION'));
 assert.ok(workedSemanticMissing(pdaAcuerdos,'Consulta fuentes sobre la recepción de los visitantes, compara datos, registra notas y comparte la importancia de los acuerdos escolares.').includes('INDAGA_OFFICIAL_SCOPE'));
});
