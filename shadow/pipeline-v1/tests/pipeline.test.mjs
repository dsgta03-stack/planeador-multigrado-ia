import {executableFixture} from '../../session-graph-v1/tests/executable-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {SGS} from '../../session-graph-v1/catalog.mjs';
import {runShadowPipeline} from '../pipeline.mjs';
import {projectTeacherPlan} from '../projection.mjs';
import {repairTargetsFromContext} from '../session-provider.mjs';

function fixture(){
 const constraints={constraints_hash:'a'.repeat(64),grades:[1,3],minutes_per_session:90,available_resources:['papel','lapiz'],supports:['modelado','pares']};
 const curriculum={snapshot_hash:'b'.repeat(64),pdas:[{pda_id:'p1',grade:1},{pda_id:'p3',grade:3}]};
 const methodology={methodology_decision_id:'m1',selected_id:'proyectos_comunitarios',catalog_version:'METHODOLOGY_CATALOG_V1',required_operations:['IDENTIFICACION','PLANIFICACION','INTEGRACION']};
 const blueprint={schema_version:'PROJECT_BLUEPRINT_V1',blueprint_id:'bp1',revision:2,status:'DRAFT',source:{constraints_hash:constraints.constraints_hash,curriculum_snapshot_hash:curriculum.snapshot_hash,methodology_decision_id:'m1'},problem_frame:{original_problem:'convivencia',pedagogical_focus:'acuerdos',context_relevance:'escuela',why_project_is_needed:'mejorar convivencia',scope:['aula'],out_of_scope:[]},methodology:{selected_id:methodology.selected_id,catalog_version:methodology.catalog_version,required_operations:[...methodology.required_operations]},guiding_question:{question:'¿Cómo mejoramos la convivencia?',problem_link:'convivencia',product_link:'muestra',grade_accessibility:'ALL_GRADES'},pda_analysis:[{pda_id:'p1',grade:1,official_text:'p1'},{pda_id:'p3',grade:3,official_text:'p3'}],grade_contributions:[{contribution_id:'grade_1',grade:1,pda_ids:['p1'],project_contribution:'dibujos'},{contribution_id:'grade_3',grade:3,pda_ids:['p3'],project_contribution:'textos'}],final_outcome:{outcome_id:'outcome',name:'Muestra',type:'MUSEUM',description:'muestra común',purpose:'explicar acuerdos',audience_or_beneficiary:'escuela',use_or_destination:'convivencia',functional_profiles:['MUSEUM'],functional_requirements:[{requirement_id:'pieces',stage_ids:['planning'],criterion:'piezas',evidence:'plan'},{requirement_id:'mounting',stage_ids:['intervention'],criterion:'montaje',evidence:'montaje'}],completion_evidence:['muestra'],authenticity_conditions:['común'],required_resources:[]},project_stages:[{stage_id:'planning',order:1,output_artifact_id:'artifact_1'},{stage_id:'intervention',order:2,output_artifact_id:'artifact_2'}],session_progression:[{session_number:1,project_state_before:'sin plan',session_project_goal:'planear',required_learning:['identificar'],pda_focus:['p1','p3'],methodology_operations:['IDENTIFICACION','PLANIFICACION'],input_artifact_ids:['input_context'],expected_output_artifact_ids:['artifact_1'],expected_partial_product:'plan',acceptance_criteria:['plan listo'],project_state_after:'plan listo',terminal:false,next_session_dependency:2},{session_number:2,project_state_before:'plan listo',session_project_goal:'montar',required_learning:['integrar'],pda_focus:['p1','p3'],methodology_operations:['INTEGRACION'],input_artifact_ids:['artifact_1'],expected_output_artifact_ids:['artifact_2'],expected_partial_product:'museo',acceptance_criteria:['montado'],project_state_after:'museo listo',terminal:true,next_session_dependency:null}],ltg_strategy:{mode:'NONE',selections:[]}};
 const h=hash(blueprint);const blueprintEnvelope={status:'APPROVED',blueprint,gate:{gate_version:'BLUEPRINT_GATE_V1',status:'PASS',evaluated_blueprint_hash:h},approved_blueprint_hash:h};
 const proposal={authoring_version:'SESSION_GRAPH_AUTHORING_V1',sessions:[{session_number:1,activities:[{activity_key:'a1',title:'Recuperamos',contribution_mode:'COMPLEMENTARY',contribution_rationale:'prepara el plan',common_student_action:'comparan situaciones',grade_participation:[{grade:1,student_action:'explica',differentiation:'dibuja',pda_mobilization:[{pda_id:'p1',status:'DEVELOPING'}],evidence:'dibujo'},{grade:3,student_action:'indaga',differentiation:'registra',pda_mobilization:[{pda_id:'p3',status:'DEVELOPING'}],evidence:'registro'}],teacher_role:'modela',resources:['papel'],supports:['modelado'],minutes:30,input_refs:['input_context'],output:'hallazgos',contributes_to_artifact_ids:[],methodology_operations:['IDENTIFICACION'],functional_requirement_ids:[],ltg_activity_ids:[],evidence:'registro',assessment_criteria:['distingue situaciones']},{activity_key:'a2',title:'Planificamos',contribution_mode:'DIRECT',contribution_rationale:'construye el artefacto',common_student_action:'deciden el plan',grade_participation:[{grade:1,student_action:'explica y propone',differentiation:'elige dibujo',pda_mobilization:[{pda_id:'p1',status:'WORKED'}],evidence:'propuesta'},{grade:3,student_action:'indaga registra y comparte',differentiation:'escribe',pda_mobilization:[{pda_id:'p3',status:'WORKED'}],evidence:'plan'}],teacher_role:'facilita',resources:['papel','lapiz'],supports:['pares'],minutes:45,input_refs:['a1'],output:'plan escrito',contributes_to_artifact_ids:['artifact_1'],methodology_operations:['PLANIFICACION'],functional_requirement_ids:['pieces'],ltg_activity_ids:[],evidence:'plan',assessment_criteria:['plan construido']}]},{session_number:2,activities:[{activity_key:'b1',title:'Montamos',contribution_mode:'DIRECT',contribution_rationale:'culmina el producto',common_student_action:'integran y montan',grade_participation:[{grade:1,student_action:'explica piezas',differentiation:'apoyo visual',pda_mobilization:[{pda_id:'p1',status:'DEVELOPING'}],evidence:'explicacion'},{grade:3,student_action:'organiza montaje',differentiation:'texto breve',pda_mobilization:[{pda_id:'p3',status:'DEVELOPING'}],evidence:'registro'}],teacher_role:'observa',resources:['papel'],supports:['pares'],minutes:60,input_refs:['artifact_1'],output:'museo montado',contributes_to_artifact_ids:['artifact_2'],methodology_operations:['INTEGRACION'],functional_requirement_ids:['mounting'],ltg_activity_ids:[],evidence:'montaje',assessment_criteria:['producto integrado']}]}]};
 executableFixture(proposal);
 return {sources:{constraints,curriculum,methodology},blueprintEnvelope,proposal};
}
const passReview=async ({request})=>({input_hash:request.input_hash,findings:Object.keys(SGS).map(rule_id=>({rule_id,status:'PASS',scope:'fixture',observed:'ok',expected:SGS[rule_id]}))});

function selectedPdaCoverageFixture(){
 const f=fixture();f.sources.constraints.selected_pda_ids=['p1','p3'];
 f.sources.curriculum.pdas.find(p=>p.pda_id==='p1').pda_official='Explica una situación de convivencia y propone un acuerdo concreto para mejorarla.';
 f.sources.curriculum.pdas.find(p=>p.pda_id==='p3').pda_official='Indaga sobre las formas de convivencia del grupo, explica su importancia y la comparte.';
 for(const session of f.proposal.sessions)for(const activity of session.activities)for(const grade of activity.grade_participation){
  for(const mobilization of grade.pda_mobilization)if(['p1','p3'].includes(mobilization.pda_id))mobilization.status='DEVELOPING';
  if(grade.grade===1)grade.student_action='Distingue situaciones observadas del aula.';
  if(grade.grade===3)grade.student_action='Observa las formas de convivencia del grupo.';
 }
 return f;
}
function completeSelectedPdaCoverage(proposal){
 const repaired=structuredClone(proposal),activity=repaired.sessions[0].activities.find(a=>a.activity_key==='a2');
 const grade1=activity.grade_participation.find(g=>g.grade===1),grade3=activity.grade_participation.find(g=>g.grade===3);
 grade1.student_action='Explica una situación de convivencia que observó en el aula y propone un acuerdo concreto para mejorar la escucha del grupo.';
 grade1.evidence='Explicación de la situación observada y acuerdo concreto anotado.';grade1.pda_mobilization.find(m=>m.pda_id==='p1').status='WORKED';
 grade3.student_action='Indaga consultando los recuerdos del grupo sobre formas de convivencia; compara las respuestas y registra los hallazgos en una tabla; explica su importancia y la comparte con otra pareja.';
 grade3.evidence='Tabla de respuestas comparadas y explicación compartida con otra pareja.';grade3.pda_mobilization.find(m=>m.pda_id==='p3').status='WORKED';
 return repaired;
}
function fourDirectUnlinkedFixture(){
 const f=selectedPdaCoverageFixture();f.sources.constraints.minutes_per_session=120;
 const first=f.proposal.sessions[0].activities[0],second=f.proposal.sessions[0].activities[1],later=f.proposal.sessions[1].activities[0];
 Object.assign(first,{contribution_mode:'DIRECT',contribution_rationale:'produce un componente del plan acordado',common_student_action:'registran las decisiones que integran el plan del grupo',output:'componente escrito del plan',evidence:'decisiones del plan registradas'});
 for(const activity of [first,second,later]){activity.contribution_mode='DIRECT';activity.contributes_to_artifact_ids=[];}
 const fourth=structuredClone(later);fourth.activity_key='b2';fourth.title='Integramos el plan';fourth.contribution_rationale='añade otro componente observable del plan final';fourth.output='segundo componente escrito del plan';fourth.input_refs=['artifact_1'];
 f.proposal.sessions[1].activities.push(fourth);
 return f;
}
test('four DIRECT activities bind to each session’s sole Blueprint artifact without spending the PDA repair',async()=>{
 const f=fourDirectUnlinkedFixture(),proposal=completeSelectedPdaCoverage(f.proposal);let repairs=0,criticalCalls=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>proposal,sessionRepair:async()=>{repairs++;return proposal;},sessionReview:passReview,sessionCriticalReview:async args=>{criticalCalls++;return passCriticalReview(args);}},options:{graphId:'four-direct-single-artifact'}});
 assert.equal(result.status,'READY_FOR_TEACHER');assert.equal(repairs,0);assert.equal(criticalCalls,1);
 const linked=result.session_graph.sessions.flatMap(s=>s.activities.map(a=>({session:s.session_number,mode:a.contribution_mode,ids:a.contributes_to_artifact_ids})));
 assert.equal(linked.length,4);assert.ok(linked.every(x=>x.mode==='DIRECT'));
 assert.deepEqual(linked.map(x=>x.ids),[['artifact_1'],['artifact_1'],['artifact_2'],['artifact_2']]);
 assert.deepEqual(result.session_critical_gate.findings.filter(x=>x.claim_type==='WORKED').map(x=>x.key.split('|').slice(1)),[['1','p1'],['3','p3']]);
});
test('an explicit foreign DIRECT artifact is not replaced by the unique-artifact fallback',async()=>{
 const f=fourDirectUnlinkedFixture(),proposal=completeSelectedPdaCoverage(f.proposal);proposal.sessions[0].activities[1].contributes_to_artifact_ids=['artifact_2'];let repairs=0,criticalCalls=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>proposal,sessionRepair:async()=>{repairs++;return proposal;},sessionReview:passReview,sessionCriticalReview:async args=>{criticalCalls++;return passCriticalReview(args);}},options:{graphId:'four-direct-foreign-artifact'}});
 assert.equal(result.status,'SESSION_REPAIR_FAILED');assert.equal(repairs,1);assert.equal(criticalCalls,0);
 assert.match(result.errors[0].message,/DIRECT requires artifact/);
 assert.equal(result.session_critical_gate,null);
});
test('a partial WORKED action cannot pass after DIRECT bindings are normalized',async()=>{
 const f=fourDirectUnlinkedFixture(),proposal=structuredClone(f.proposal);for(const activity of proposal.sessions[0].activities)for(const grade of activity.grade_participation)for(const mobilization of grade.pda_mobilization)if(['p1','p3'].includes(mobilization.pda_id))mobilization.status='DEVELOPING';
 const activity=proposal.sessions[0].activities[1];activity.grade_participation.find(g=>g.grade===1).pda_mobilization.find(m=>m.pda_id==='p1').status='WORKED';activity.grade_participation.find(g=>g.grade===3).pda_mobilization.find(m=>m.pda_id==='p3').status='WORKED';let repairs=0,criticalCalls=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>proposal,sessionRepair:async()=>{repairs++;return proposal;},sessionReview:passReview,sessionCriticalReview:async args=>{criticalCalls++;return passCriticalReview(args);}},options:{graphId:'four-direct-partial-worked'}});
 assert.equal(result.status,'SESSION_REPAIR_FAILED');assert.equal(repairs,1);assert.equal(criticalCalls,0);
 assert.match(result.errors[0].message,/WORKED p1 missing/);assert.match(result.errors[0].message,/WORKED p3 missing/);
});
test('selected PDA coverage is repaired with full owned actions before both reviews',async()=>{
 const f=selectedPdaCoverageFixture();let repairCalls=0,criticalCalls=0,reviewedClaims=[];
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionRepair:async ctx=>{
  repairCalls++;const targets=repairTargetsFromContext(ctx);
  assert.deepEqual(targets.map(t=>[t.rule_id,t.pda_id,t.grade]),[['PDA_WORKED_COVERAGE','p1',1],['PDA_WORKED_COVERAGE','p3',3]]);
  assert.ok(targets.every(t=>t.required.includes('PDA oficial completo')&&t.official_pda));
  return {proposal:completeSelectedPdaCoverage(ctx.previous_proposal)};
 },sessionReview:passReview,sessionCriticalReview:async args=>{criticalCalls++;reviewedClaims=args.request.claims.worked.map(x=>({pda_id:x.pda_id,grade:x.grade,student_action:x.student_action}));return passCriticalReview(args);}},options:{graphId:'selected-pda-full-coverage'}});
 assert.equal(result.status,'READY_FOR_TEACHER',JSON.stringify(result.errors));assert.equal(repairCalls,1);assert.equal(result.repair_count,1);assert.equal(criticalCalls,1);
 assert.deepEqual(reviewedClaims.map(x=>[x.pda_id,x.grade]),[['p1',1],['p3',3]]);assert.ok(reviewedClaims.every(x=>x.student_action.length>40));
 assert.equal(result.session_critical_gate.status,'PASS');
});
test('label-only repair cannot pass selected PDA coverage or reach an empty critical audit',async()=>{
 const f=selectedPdaCoverageFixture();let repairCalls=0,criticalCalls=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionRepair:async ctx=>{
  repairCalls++;const targets=repairTargetsFromContext(ctx);assert.equal(targets.length,2);const proposal=structuredClone(ctx.previous_proposal),activity=proposal.sessions[0].activities.find(a=>a.activity_key==='a2');
  for(const [gradeNumber,pdaId] of [[1,'p1'],[3,'p3']])activity.grade_participation.find(g=>g.grade===gradeNumber).pda_mobilization.find(m=>m.pda_id===pdaId).status='WORKED';
  return {proposal};
 },sessionReview:passReview,sessionCriticalReview:async args=>{criticalCalls++;return passCriticalReview(args);}},options:{graphId:'selected-pda-label-only'}});
 assert.equal(result.status,'SESSION_REPAIR_FAILED');assert.equal(repairCalls,1);assert.equal(criticalCalls,0);
 assert.match(result.errors.at(-1).message,/WORKED p1 missing/);assert.match(result.errors.at(-1).message,/WORKED p3 missing/);
 assert.equal(result.session_critical_gate,null);
});

// Synthetic transition checks; these do not assert remote pedagogical validity.
test('experimental V2 PASS cannot override V1 critical FAIL',async()=>{
 const f=fixture();
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,
  sessionAuthor:async()=>f.proposal,sessionReview:passReview,sessionCriticalReview:async args=>{
   const audit=await passCriticalReview(args);audit.worked_audits[0].status='FAIL';
   audit.worked_audits[0].component_checks=[{component:'synthetic failure',satisfied:false,exact_quote:''}];return audit;
  },workedV2Review:async()=>({status:'PASS'})},options:{graphId:'v2-no-bypass',maxSessionRepairs:0,workedV2Experimental:true}});
 assert.equal(result.status,'SESSION_GRAPH_REJECTED');assert.equal(result.session_critical_gate.status,'FAIL');
});
for(const mode of ['off','PASS','FAIL','NOT_EVALUABLE','throws'])test(`WORKED V2 experimental pipeline transition: ${mode}`,async()=>{
 const f=fixture();let calls=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,
  sessionAuthor:async()=>f.proposal,sessionReview:passReview,sessionCriticalReview:passCriticalReview,
  workedV2Review:async()=>{calls++;if(mode==='throws')throw Error('simulated unavailable');return {status:mode,diagnostics:[]};}},
  options:{graphId:'synthetic-v2',maxSessionRepairs:0,workedV2Experimental:mode!=='off'}});
 assert.equal(calls,mode==='off'?0:1);
 assert.equal(result.status,['off','PASS'].includes(mode)?'READY_FOR_TEACHER':mode==='FAIL'?'SESSION_GRAPH_REJECTED':'SESSION_REVIEW_UNAVAILABLE');
 if(mode==='off')assert.equal(Object.hasOwn(result,'worked_v2_comparison'),false);
 else assert.equal(result.worked_v2_comparison.graph_hash,hash(result.session_graph));
});
test('combined WORKED repair cannot bypass an independently failing SGS-002 after critical PASS',async()=>{
 const f=fixture();let repairs=0,criticalCalls=0;
 const review=async({input,request})=>{const out=await passReview({request}),s=input.graph.sessions[0],a=s.activities[1],g=a.grade_participation[0];Object.assign(out.findings.find(x=>x.rule_id==='SGS-002'),{status:'FAIL',scope:`session=${s.session_number} activity_id=${a.activity_id} grade=${g.grade} pda_id=${g.pda_mobilization[0].pda_id}`,observed:'An additional authentic local component is still absent.'});return out;};
 const critical=async({request})=>{criticalCalls++;const out=await passCriticalReview({request});if(criticalCalls===1){out.worked_audits[0].status='FAIL';out.worked_audits[0].component_checks.push({component:'synthetic_missing',satisfied:false,exact_quote:''});}return out;};
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:review,sessionCriticalReview:critical,sessionRepair:async ctx=>{
  repairs++;const targets=repairTargetsFromContext(ctx),t=targets.find(t=>t.rule_id==='WORKED');assert.equal(targets.length,1);assert.ok(t.related_findings.some(x=>x.rule_id==='SGS-002'));const repaired=structuredClone(f.proposal);repaired.sessions[0].activities[1].grade_participation[0].student_action+=' Explica a su pareja la decision del grupo.';return repaired;
 }},options:{graphId:'g-combined-independent'}});
 assert.equal(repairs,1);assert.equal(result.status,'SESSION_GRAPH_REJECTED');assert.equal(result.session_critical_gate.status,'PASS');assert.equal(result.session_gate.status,'FAIL');
});
test('WORKED critical repair receives exact audit and cannot retry a second critical failure',async()=>{
 const f=fixture();let repairs=0;
 const critical=async({request})=>{const out=await passCriticalReview({request});const row=out.worked_audits[0];row.status='FAIL';row.component_checks.push({component:'synthetic_missing_component',satisfied:false,exact_quote:''});return out;};
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:passReview,sessionCriticalReview:critical,sessionRepair:async ctx=>{
  repairs++;const targets=repairTargetsFromContext(ctx),t=targets.find(t=>t.source==='SESSION_CRITICAL_GATE');assert.equal(t.rule_id,'WORKED');assert.deepEqual(t.missing_components,['synthetic_missing_component']);assert.equal(t.session,1);assert.equal(t.activity_key,'a2');assert.ok(ctx.critical_audit.input_hash);
  return {proposal:structuredClone(f.proposal),worked_critical_repair_diagnostics:[{target_id:t.target_id,session:t.session,activity_key:t.activity_key,grade:t.grade,pda_id:t.pda_id,missing_components_count:1,missing_components:t.missing_components,repair_applied_to_expected_claim:true}]};
 }},options:{graphId:'g-worked-once'}});
 assert.equal(result.status,'SESSION_GRAPH_REJECTED');assert.equal(result.repair_count,1);assert.equal(repairs,1);assert.equal(result.session_critical_gate.status,'FAIL');assert.equal(result.stages.find(s=>s.stage==='SESSION_REPAIR').worked_critical_repair_diagnostics[0].missing_components_count,1);
});
test('pipeline retains compact post-provider repair diagnostics without changing ERROR status',async()=>{
 const f=fixture(),bad=structuredClone(f.proposal);bad.sessions[0].activities[0].contribution_mode='DIRECT';bad.sessions[0].activities[0].contributes_to_artifact_ids=['artifact_2'];
 const diagnostic={target_id:'RT-4',session:3,activity_key:'synthetic_action',grade:5,pda_id:'synthetic_pda',reason:'INDAGA_OFFICIAL_SCOPE'};
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>bad,sessionRepair:async()=>{
  const e=Error('SESSION_GRAPH_REPAIR_TARGET: RT-4: INDAGA_OFFICIAL_SCOPE');e.code='SESSION_GRAPH_AUTHORING_INVALID';
  e.repair_local_validation={provider_responded:true,proposal_normalized:true,rejected_at:'validateRepairTargets',candidate_text:'MUST_NOT_LEAK'};
  e.repair_field_diagnostics=[{...diagnostic,field:'execution.grouping',before:{present:true,reasons:['execution.grouping'],text:'MUST_NOT_LEAK'},provider_after:{present:true,reasons:['execution.grouping']},after:{present:true,reasons:['execution.grouping']},rejection_reason:'execution.grouping',student_action:'MUST_NOT_LEAK'}];
  e.repair_target_diagnostics=[{...diagnostic,student_action:'MUST_NOT_LEAK',official_text:'MUST_NOT_LEAK'}];throw e;
 }}});
 assert.equal(result.status,'SESSION_REPAIR_FAILED');assert.equal(result.stages.find(x=>x.stage==='SESSION_REPAIR').status,'ERROR');
 const error=result.errors.find(x=>x.stage==='SESSION_REPAIR');assert.deepEqual(error.repair_target_diagnostics,[diagnostic]);
 assert.deepEqual(error.repair_local_validation,{provider_responded:true,proposal_normalized:true,rejected_at:'validateRepairTargets'});
 assert.equal(error.repair_field_diagnostics[0].rejection_reason,'execution.grouping');assert.deepEqual(error.repair_field_diagnostics[0].before,{present:true,reasons:['execution.grouping']});
 assert.ok(!JSON.stringify(error).includes('MUST_NOT_LEAK'));
});
const passCriticalReview=async ({request})=>({input_hash:request.input_hash,worked_audits:request.claims.worked.map(x=>({activity_id:x.activity_id,grade:x.grade,pda_id:x.pda_id,status:'PASS',component_checks:[{component:'fixture',satisfied:true,exact_quote:x.student_action}],reason:'ok'})),methodology_link_audits:request.claims.methodology_links.map(x=>({operation:x.operation,activity_id:x.activity_id,status:'PASS',exact_quote:x.common_student_action,reason:'ok'})),functional_link_audits:request.claims.functional_links.map(x=>({requirement_id:x.requirement_id,activity_id:x.activity_id,status:'PASS',action_quote:x.common_student_action,evidence_quote:x.evidence,reason:'ok'}))});

test('approved Blueprint -> approved SessionGraph -> deterministic teacher projection',async()=>{const f=fixture();const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:passReview,sessionCriticalReview:passCriticalReview},options:{graphId:'g1'}});assert.equal(result.status,'READY_FOR_TEACHER');assert.equal(result.session_approval.status,'APPROVED');assert.equal(result.session_approval.approved_graph_hash,hash(result.session_graph));assert.equal(result.teacher_plan.source.approved_blueprint_hash,f.blueprintEnvelope.approved_blueprint_hash);assert.equal(result.teacher_plan.source.approved_graph_hash,result.session_approval.approved_graph_hash);assert.equal(result.teacher_plan.sessions[0].activities[1].title,'Planificamos');});
test('mechanical resource aliases preserve the semantic repair budget and an unapproved material fails',async()=>{
 const f=fixture(),proposal=structuredClone(f.proposal);
 const examples=[['PAPEL','papel',0,0],['Lápiz','lapiz',0,1],['PaPel','papel',1,0]];
 for(const [alias,_canonical,session,activity] of examples){
  const row=proposal.sessions[session].activities[activity];
  row.resources[0]=alias;
  row.execution.resource_use[0].resource=alias;
 }
 let repairs=0;
 const run=async()=>runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,
  sessionAuthor:async()=>proposal,sessionRepair:async({previous_proposal})=>{repairs++;return previous_proposal;},
  sessionReview:passReview,sessionCriticalReview:passCriticalReview},options:{graphId:'mechanical-resource-regression'}});
 const first=await run();
 assert.equal(first.status,'READY_FOR_TEACHER');
 assert.equal(first.repair_count,0);
 assert.equal(repairs,0);
 for(const [_alias,canonical,session,activity] of examples){
  const row=first.teacher_plan.sessions[session].activities[activity];
  assert.equal(row.resources[0],canonical);
  assert.equal(row.execution.resource_use[0].resource,canonical);
 }
 const changed=proposal.sessions[0].activities[0];
 changed.resources[0]='tabletas';
 changed.execution.resource_use[0].resource='tabletas';
 const rejected=await run();
 assert.equal(rejected.status,'SESSION_REPAIR_FAILED');
 assert.equal(repairs,1);
 assert.match(rejected.errors.at(-1).message,/resources\[0\]: enum/);
});

test('pipeline exposes an unknown resource to semantic repair without changing the catalogue',async()=>{
 const f=fixture(),bad=structuredClone(f.proposal);
 const invalidByLocation=[['PAPEL',0,0],['Lápiz',0,1],['tabletas',1,0]];
 for(const [invalid,sessionIndex,activityIndex] of invalidByLocation){const a=bad.sessions[sessionIndex].activities[activityIndex];a.resources[0]=invalid;a.execution.resource_use[0].resource=invalid;}
 let targetsSeen=[];
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>bad,sessionRepair:async ctx=>{
  targetsSeen=repairTargetsFromContext(ctx);
  assert.equal(targetsSeen.length,1);
  assert.ok(targetsSeen.every(t=>t.rule_id==='AUTHORIZED_RESOURCE_ENUM'));
  assert.deepEqual(targetsSeen[0].equivalent_resources,[]);
  return {proposal:ctx.previous_proposal};
 },sessionReview:passReview,sessionCriticalReview:passCriticalReview},options:{graphId:'unknown-resource-enum'}});
 assert.equal(targetsSeen.length,1);
 assert.equal(result.status,'SESSION_REPAIR_FAILED');
 assert.equal(result.errors.at(-1).stage,'SESSION_REPAIR');
 assert.match(result.errors.at(-1).message,/resources\[0\]: enum/);
});
test('downstream author cannot mutate approved Blueprint authority',async()=>{const f=fixture();const before=hash(f.blueprintEnvelope.blueprint);const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async ctx=>{try{ctx.blueprint.guiding_question.question='cambiada';}catch{}return f.proposal},sessionReview:passReview,sessionCriticalReview:passCriticalReview},options:{graphId:'g2'}});assert.equal(result.status,'READY_FOR_TEACHER');assert.equal(hash(result.blueprint),before);assert.equal(result.teacher_plan.project.guiding_question.question,'¿Cómo mejoramos la convivencia?');});
test('semantic failure allows at most one SessionGraph repair',async()=>{const f=fixture();let reviews=0,repairs=0;const review=async ({request})=>{reviews++;return {input_hash:request.input_hash,findings:Object.keys(SGS).map(rule_id=>({rule_id,status:reviews===1&&rule_id==='SGS-005'?'FAIL':'PASS',scope:'fixture',observed:reviews===1?'needs repair':'ok',expected:SGS[rule_id]}))}};const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:review,sessionCriticalReview:passCriticalReview,sessionRepair:async()=>{repairs++;return structuredClone(f.proposal)}},options:{graphId:'g3'}});assert.equal(result.status,'READY_FOR_TEACHER');assert.equal(result.repair_count,1);assert.equal(repairs,1);assert.equal(reviews,2);assert.equal(result.session_graph.revision,2);});
test('second semantic failure stops; no repair loop',async()=>{const f=fixture();let repairs=0;const failReview=async ({request})=>({input_hash:request.input_hash,findings:Object.keys(SGS).map(rule_id=>({rule_id,status:rule_id==='SGS-005'?'FAIL':'PASS',scope:'fixture',observed:'fail',expected:SGS[rule_id]}))});const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:failReview,sessionCriticalReview:passCriticalReview,sessionRepair:async()=>{repairs++;return structuredClone(f.proposal)}},options:{graphId:'g4'}});assert.equal(result.status,'SESSION_GRAPH_REJECTED');assert.equal(result.repair_count,1);assert.equal(repairs,1);});
test('SessionGraph may request Blueprint revision but cannot perform it',async()=>{const f=fixture();const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>({status:'BLUEPRINT_REVISION_REQUIRED',reason:'insufficient session budget'})}});assert.equal(result.status,'BLUEPRINT_REVISION_REQUIRED');assert.equal(result.reason,'insufficient session budget');assert.equal(result.session_graph,null);});
test('general semantic PASS cannot bypass a failing critical claims audit',async()=>{const f=fixture();let repairs=0,criticalCalls=0;const critical=async ({request})=>{criticalCalls++;const out=await passCriticalReview({request});if(criticalCalls===1&&out.methodology_link_audits.length)out.methodology_link_audits[0].status='FAIL';return out};const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:passReview,sessionCriticalReview:critical,sessionRepair:async()=>{repairs++;return structuredClone(f.proposal)}},options:{graphId:'g-critical'}});assert.equal(result.status,'READY_FOR_TEACHER');assert.equal(result.repair_count,1);assert.equal(repairs,1);assert.equal(criticalCalls,2);assert.equal(result.session_critical_gate.status,'PASS');});
test('missing critical reviewer fails closed',async()=>{const f=fixture();const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:passReview},options:{graphId:'g-missing-critical'}});assert.equal(result.status,'SESSION_REVIEW_UNAVAILABLE');assert.equal(result.session_approval,null);});
test('teacher projection rejects a graph approval bound to different bytes',async()=>{const f=fixture();const ready=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,sessionReview:passReview,sessionCriticalReview:passCriticalReview},options:{graphId:'g5'}});const bad={...ready.session_approval,approved_graph_hash:'0'.repeat(64),graph_hash:'0'.repeat(64)};assert.throws(()=>projectTeacherPlan({blueprint:ready.blueprint,blueprintApproval:ready.blueprint_approval,graph:ready.session_graph,graphApproval:bad}),/SESSION_GRAPH_NOT_APPROVED/);});

test('project composition runs before Blueprint and is preserved in pipeline result',async()=>{
 const f=fixture(),calls=[];
 const composition={
  schema_version:'PROJECT_COMPOSITION_V1',
  composition_id:'pc-pipeline-1',
  source:{},
  methodology:{},
  base:{origin:'AI_ORIGINAL',project_id:null},
  enrichments:[],
  references:[],
  grade_coverage:[],
  final_outcome:{},
  cohesion:{},
  rejected_options:[],
  ai_original_required:true
 };
 const providerMeta={provider_version:'test-composition-provider'};
 const result=await runShadowPipeline({
  sources:f.sources,
  drivers:{
   projectCompositionProvider:async(sources,pool)=>{
    calls.push('COMPOSITION');
    assert.deepEqual(sources,f.sources);
    assert.ok(pool);
    return {composition,provider:providerMeta};
   },
   blueprintRunner:async(sources,{blueprintOptions})=>{
    calls.push('BLUEPRINT');
    assert.deepEqual(blueprintOptions.projectComposition,composition);
    return f.blueprintEnvelope;
   },
   sessionAuthor:async()=>f.proposal,
   sessionReview:passReview,
   sessionCriticalReview:passCriticalReview
  },
  options:{graphId:'g-composition'}
 });
 assert.deepEqual(calls,['COMPOSITION','BLUEPRINT']);
 assert.equal(result.status,'READY_FOR_TEACHER');
 assert.deepEqual(result.project_composition,composition);
 assert.deepEqual(result.project_composition_provider,providerMeta);
 assert.equal(result.stages.some(x=>x.stage==='PROJECT_COMPOSITION'&&x.status==='COMPOSED'),true);
});

test('project composition failure stops before Blueprint',async()=>{
 const f=fixture();
 let blueprintCalled=false;
 const result=await runShadowPipeline({
  sources:f.sources,
  drivers:{
   projectCompositionProvider:async()=>{
    throw Error('composition failed');
   },
   blueprintRunner:async()=>{
    blueprintCalled=true;
    return f.blueprintEnvelope;
   }
  }
 });
 assert.equal(result.status,'PROJECT_COMPOSITION_STAGE_FAILED');
 assert.equal(blueprintCalled,false);
 assert.equal(result.blueprint,null);
 assert.equal(result.stages.at(-1).stage,'PROJECT_COMPOSITION');
 assert.equal(result.stages.at(-1).status,'ERROR');
});
test('blueprint failure preserves completed project composition trace',async()=>{
 const composition={
  schema_version:'PROJECT_COMPOSITION_V1',
  composition_id:'composition-fixture',
  base:{
   origin:'AI_ORIGINAL',
   project_id:null
  },
  enrichments:[]
 };

 const providerMeta={
  provider_version:'fixture-provider',
  prompt_version:'fixture-prompt',
  input_hash:'a'.repeat(64)
 };

 const result=await runShadowPipeline({
  sources:fixture().sources,
  drivers:{
   projectCompositionProvider:async()=>({
    composition,
    provider:providerMeta
   }),
   blueprintRunner:async()=>{
    throw Error('BLUEPRINT_PROVIDER_DOWN');
   }
  }
 });

 assert.equal(
  result.status,
  'BLUEPRINT_STAGE_FAILED'
 );

 assert.deepEqual(
  result.project_composition,
  composition
 );

 assert.deepEqual(
  result.project_composition_provider,
  providerMeta
 );

 assert.deepEqual(
  result.stages.map(x=>x.stage),
  [
   'PROJECT_COMPOSITION_CANDIDATES',
   'PROJECT_COMPOSITION',
   'PROJECT_BLUEPRINT'
  ]
 );

 assert.equal(
  result.stages.at(-1).status,
  'ERROR'
 );

 assert.equal(
  result.errors.at(-1).stage,
  'PROJECT_BLUEPRINT'
 );

 assert.match(
  result.errors.at(-1).message,
  /BLUEPRINT_PROVIDER_DOWN/
 );
});

for(const mode of ['empty','absent','filtered','valid-renamed','valid-moved','developing','worked','transversal'])test('global post-repair preflight '+mode,async()=>{
 const f=fixture(),bad=structuredClone(f.proposal);
 bad.sessions[0].activities[0].contribution_mode='DIRECT';bad.sessions[0].activities[0].contributes_to_artifact_ids=['artifact_2'];
 const repaired=structuredClone(f.proposal),session=repaired.sessions[0];
 for(const a of session.activities){
  a.activity_key='new_'+a.activity_key;
  a.input_refs=a.input_refs.map(r=>f.proposal.sessions[0].activities.some(x=>x.activity_key===r)?'new_'+r:r);
  if(['empty','filtered'].includes(mode))for(const g of a.grade_participation)if(g.grade===3)g.pda_mobilization=mode==='empty'?[]:[{pda_id:'foreign',status:'DEVELOPING'}];
  if(mode==='absent')a.grade_participation=a.grade_participation.filter(g=>g.grade!==3);
  if(mode==='developing')for(const g of a.grade_participation)for(const m of g.pda_mobilization)m.status='DEVELOPING';
 }
 if(mode==='valid-moved'){
  const rows=session.activities.map(a=>a.grade_participation.find(g=>g.grade===3));
  rows[1].pda_mobilization=[{pda_id:'p3',status:'DEVELOPING'}];rows[0].pda_mobilization=[];
 }
 if(mode==='transversal'){
  f.blueprintEnvelope.blueprint.session_progression[0].pda_focus=['p1'];
  const h=hash(f.blueprintEnvelope.blueprint);f.blueprintEnvelope.approved_blueprint_hash=h;f.blueprintEnvelope.gate.evaluated_blueprint_hash=h;
  for(const a of session.activities)for(const g of a.grade_participation)if(g.grade===3)g.pda_mobilization=[];
 }
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>bad,sessionRepair:async()=>repaired,sessionReview:passReview,sessionCriticalReview:passCriticalReview},options:{graphId:'post-repair-fixture'}});
 if(['empty','absent','filtered'].includes(mode)){
  assert.equal(result.status,'SESSION_REPAIR_FAILED');
  assert.equal(result.stages.find(s=>s.stage==='SESSION_REPAIR').status,'ERROR');
  assert.equal(result.stages.some(s=>s.stage==='SESSION_COMPILE'&&s.attempt===2),false);
  const e=result.errors.find(e=>e.stage==='SESSION_REPAIR');assert.equal(e.rule,'SGD-014');
  assert.deepEqual(e.global_post_repair_validation,{provider_responded:true,proposal_normalized:true,rejected_at:'GLOBAL_POST_REPAIR_VALIDATION',rule:'SGD-014',session:1,grade:3,attempt:2});
 }else {assert.equal(result.status,'READY_FOR_TEACHER');assert.equal(result.stages.find(s=>s.stage==='SESSION_REPAIR').status,'REPAIRED');}
});

test('offline acceptance: approved obligations, mechanical fix, targeted semantic repair, canonical hash and Word',async()=>{
 const {canonicalLifecycleFromPipeline,assertCanonicalLifecycle}=await import('../../../lib/v0125/canonical-lifecycle.mjs');
 const {exportCanonicalPlanDocx}=await import('../../../lib/v0125/canonical-plan-services.mjs');
 const {semanticInputHash}=await import('../../project-blueprint-v1/gate.mjs');
 const {canonicalPlanHash}=await import('../../../lib/v0125/blueprint-canonical-adapter.mjs');
 const f=selectedPdaCoverageFixture(),bp=f.blueprintEnvelope.blueprint;
 const p1=f.sources.curriculum.pdas[0],p3=f.sources.curriculum.pdas[1];
 p1.pda_official='Explica una situación de convivencia; propone un acuerdo concreto para mejorarla.';
 const spans=[['Explica una situación de convivencia; ','propone un acuerdo concreto para mejorarla.'],[p3.pda_official]];
 const operation=[p1.pda_official,p3.pda_official].join(' ');
 bp.project_stages[0].student_operation=operation;
 for(const [i,c] of bp.grade_contributions.entries()){
  c.project_contribution=spans[i].join('');
  c.expected_evidence=spans[i].join('');
 }
 const approvedHash=hash(bp),stage=bp.project_stages[0];
 const audit={pda_checks:f.sources.curriculum.pdas.map((p,i)=>{
  const c=bp.grade_contributions[i];
  return {pda_id:p.pda_id,grade:p.grade,contribution_ids:[c.contribution_id],stage_ids:[stage.stage_id],
   artifact_ids:[stage.output_artifact_id],component_checks:spans[i].map(span=>({
    official_span:span,anchor_quote:span.trim(),component_type:'ACTION',contribution_id:c.contribution_id,
    contribution_quote:c.project_contribution,stage_id:stage.stage_id,operation_quote:operation,evidence_quote:c.expected_evidence,
    bps004:'PASS',bps005:'PASS',
   }))};
 })};
 const semantic={input_hash:semanticInputHash({...f.sources,blueprint:bp}),audit};
 Object.assign(f.blueprintEnvelope,{approved_blueprint_hash:approvedHash,revisions:[{blueprint:bp,semantic}]});
 f.blueprintEnvelope.gate.evaluated_blueprint_hash=approvedHash;
 const before=structuredClone(f.proposal);
 const alias=before.sessions[0].activities[0];
 alias.resources[0]='PAPEL';
 alias.execution.resource_use[0].resource='PAPEL';
 let repairCalls=0,reviewCalls=0;
 const drivers={blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async ctx=>{
  assert.deepEqual(ctx.pdaObligations.p1.components.map(row=>row.official_span),spans[0]);
  return before;
 },
  sessionRepair:async ctx=>{
   repairCalls++;
   assert.deepEqual(ctx.pdaObligations.p1.components.map(row=>row.official_span),spans[0]);
   assert.match(ctx.compile_error.message,/PDA_WORKED_COVERAGE/);
   assert.doesNotMatch(ctx.compile_error.message,/resources\[0\]: enum/);
   assert.equal(ctx.previous_proposal.sessions[0].activities[0].resources[0],'papel');
   return completeSelectedPdaCoverage(ctx.previous_proposal);
  },
  sessionReview:passReview,
  sessionCriticalReview:async args=>{
   reviewCalls++;
   const result=await passCriticalReview(args);
   for(const row of result.worked_audits){
    const claim=args.request.claims.worked.find(c=>c.activity_id===row.activity_id&&c.grade===row.grade&&c.pda_id===row.pda_id);
    row.component_checks=claim.obligations.map(c=>({component:c.official_span,component_id:c.component_id,
     satisfied:true,exact_quote:claim.student_action,evidence_quote:claim.evidence}));
   }
   return result;
  }};
 const run=async ()=>runShadowPipeline({sources:f.sources,drivers,options:{graphId:'offline-reliability-cycle',requireWorkedInventory:true}});
 const result=await run();
 assert.equal(result.status,'READY_FOR_TEACHER',JSON.stringify(result.errors));
 assert.equal(repairCalls,1);
 assert.equal(reviewCalls,1);
 const lifecycle=canonicalLifecycleFromPipeline({sources:f.sources,pipelineResult:result,run_id:'17ed50bc-a978-439c-95e7-aa26279e9b02'});
 assert.equal(assertCanonicalLifecycle(lifecycle),true);
 assert.equal(canonicalPlanHash(lifecycle.snapshot.plan),lifecycle.canonical_plan_hash);
 const word=await exportCanonicalPlanDocx(lifecycle.export);
 assert.equal(word.http_status,200);
 assert.equal(word.buffer.subarray(0,4).toString('hex'),'504b0304');
 const {default:JSZip}=await import('jszip');
 const archive=await JSZip.loadAsync(word.buffer);
 const document=await archive.file('word/document.xml').async('string');
 assert.match(document,/<w:document[\s>]/);

 const good=drivers.sessionCriticalReview;
 for(const corrupt of [
  row=>{row.component_checks.pop();},
  row=>{row.component_checks[0].evidence_quote='prueba inventada';},
 ]){
  drivers.sessionCriticalReview=async args=>{
   const candidate=await good(args);
   corrupt(candidate.worked_audits.find(row=>row.pda_id==='p1'));
   return candidate;
  };
  const rejected=await run();
  assert.equal(rejected.status,'SESSION_REVIEW_UNAVAILABLE');
  assert.equal(rejected.teacher_plan,undefined);
  assert.equal(rejected.session_critical_gate.status,'NOT_EVALUABLE');
 }
});

test('one request repairs simultaneous curriculum findings, retains an unaffected session and exports Word',async()=>{
 const f=selectedPdaCoverageFixture(),good=completeSelectedPdaCoverage(f.proposal);
 const initial=structuredClone(good);
 const alias=initial.sessions[0].activities[0];alias.resources[0]='PAPEL';alias.execution.resource_use[0].resource='PAPEL';
 let reviews=0,critical=0,repairs=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{
  blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>initial,
  sessionReview:async({request})=>{
   const audit=await passReview({request});
   if(++reviews===1)audit.findings=audit.findings.filter(row=>row.rule_id!=='SGS-004');
   return audit;
  },
  sessionCriticalReview:async({request})=>{
   const audit=await passCriticalReview({request});
   if(++critical===1)for(const row of audit.worked_audits){
    row.status='FAIL';row.component_checks.push({component:row.grade===1?'Acuerdo revisado con evidencia':'Contraste registrado con las fuentes',satisfied:false,exact_quote:''});
   }
   return audit;
  },
  sessionRepair:async ctx=>{
   repairs++;assert.deepEqual(ctx.repair_session_numbers,[1]);
   assert.deepEqual(repairTargetsFromContext(ctx).map(row=>row.pda_id).sort(),['p1','p3']);
   assert.equal(ctx.previous_proposal.sessions[0].activities[0].resources[0],'papel');
   const updated=structuredClone(ctx.previous_proposal);
   const item=updated.sessions[0].activities[1];
   item.grade_participation[0].student_action+=' Revisa el acuerdo con su pareja y anota la razón del cambio.';
   item.grade_participation[1].student_action+=' Contrasta los hallazgos con el registro inicial y anota las coincidencias y diferencias.';
   updated.sessions[1].activities[0].title='Cambio fuera del alcance';
   return updated;
  },
 },options:{graphId:'single-request-with-repair',allowLocalPedagogicalRecovery:true}});
 assert.equal(result.status,'READY_FOR_TEACHER',JSON.stringify(result.errors));
 assert.equal(result.teacher_plan.sessions[1].activities[0].title,good.sessions[1].activities[0].title);
 assert.equal(repairs,1);assert.equal(reviews,3);assert.equal(critical,2);
 assert.match(result.teacher_plan.sessions[0].activities[1].grade_participation[0].student_action,/anota la razón/);
 const {canonicalLifecycleFromPipeline}=await import('../../../lib/v0125/canonical-lifecycle.mjs');
 const {exportCanonicalPlanDocx}=await import('../../../lib/v0125/canonical-plan-services.mjs');
 const lifecycle=canonicalLifecycleFromPipeline({sources:f.sources,pipelineResult:result,run_id:'17ed50bc-a978-439c-95e7-aa26279e9b02'});
 const word=await exportCanonicalPlanDocx(lifecycle.export);
 const {default:JSZip}=await import('jszip');
 const zip=await JSZip.loadAsync(word.buffer);
 const xml=await zip.file('word/document.xml').async('string');
 assert.match(xml,/anota la razón del cambio/);
});

test('review retry preserves a previously valid rejection and does not repair missing verdicts as pedagogy',async()=>{
 const f=fixture();let reviews=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{
  blueprintRunner:async()=>f.blueprintEnvelope,sessionAuthor:async()=>f.proposal,
  sessionReview:async({request})=>{
   const audit=await passReview({request});
   if(++reviews===1){
    audit.findings=audit.findings.filter(row=>row.rule_id!=='SGS-004');
    audit.findings.find(row=>row.rule_id==='SGS-005').status='FAIL';
   }
   return audit;
  },sessionCriticalReview:passCriticalReview,
 },options:{allowLocalPedagogicalRecovery:true,maxSessionRepairs:0}});
 assert.equal(result.status,'SESSION_GRAPH_REJECTED');
 assert.equal(result.session_gate.semantic_findings.find(row=>row.rule_id==='SGS-005').status,'FAIL');
 assert.equal(result.session_gate.semantic_findings.find(row=>row.rule_id==='SGS-004').status,'PASS');
 assert.equal(reviews,2);
});

test('bounded return to Blueprint uses existing sources and stops after the same decision repeats',async()=>{
 for(const resolves of [true,false]){
  const f=fixture();let blueprints=0,authors=0;
  const result=await runShadowPipeline({sources:f.sources,drivers:{
   blueprintRunner:async(sources,{blueprintOptions})=>{
    assert.deepEqual(sources,f.sources);
    blueprints++;
    if(blueprints===2){
     assert.equal(blueprintOptions.downstreamRepair.previous_blueprint.blueprint_id,'bp1');
     assert.equal(blueprintOptions.downstreamRepair.triggering_rules[0].observed,'El producto necesita revisarse en la segunda sesión.');
    }
    return f.blueprintEnvelope;
   },
   sessionAuthor:async()=>++authors===1||!resolves?{status:'BLUEPRINT_REVISION_REQUIRED',reason:'El producto necesita revisarse en la segunda sesión.'}:f.proposal,
   sessionReview:passReview,sessionCriticalReview:passCriticalReview,
  },options:{allowLocalPedagogicalRecovery:true}});
  assert.equal(result.blueprint_replans,1);
  assert.equal(result.status,resolves?'READY_FOR_TEACHER':'BLUEPRINT_REVISION_REQUIRED');
  assert.equal(blueprints,2);assert.equal(authors,2);
 }
});

test('a scoped semantic repair returning identical content cannot spend another review',async()=>{
 const f=fixture();let reviews=0,repairs=0,critical=0;
 const result=await runShadowPipeline({sources:f.sources,drivers:{blueprintRunner:async()=>f.blueprintEnvelope,
  sessionAuthor:async()=>f.proposal,sessionReview:async args=>{reviews++;return passReview(args);},
  sessionRepair:async ctx=>{repairs++;return {proposal:structuredClone(ctx.previous_proposal)};},
  sessionCriticalReview:async args=>{
   critical++;
   const audit=await passCriticalReview(args);audit.worked_audits[0].status='FAIL';
   audit.worked_audits[0].component_checks=[{component:'synthetic failure',satisfied:false,exact_quote:''}];return audit;
  }},options:{graphId:'no-duplicate-revision',maxSessionRepairs:1,surgicalSessionRepair:true}});
 assert.equal(result.status,'SESSION_GRAPH_REJECTED');
 assert.deepEqual([repairs,reviews,critical],[1,1,1]);
 assert.equal(result.stages.at(-1).status,'NO_CHANGE');
});
