import {executableFixture} from '../../session-graph-v1/tests/executable-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionGraphDrivers,repairTargetsFromContext} from '../session-provider.mjs';

const endpoint='https://example.supabase.co/functions/v1/plan-project-blueprint-v1-shadow';
const token='x'.repeat(64);

function fixture(){
 const constraints={constraints_hash:'a'.repeat(64),grades:[1],selected_pda_ids:['p1'],minutes_per_session:60,available_resources:['papel'],supports:['modelado']};
 const curriculum={snapshot_hash:'b'.repeat(64),pdas:[{pda_id:'p1',grade:1,pda_official:'Explica una situación y propone un acuerdo para mejorar la convivencia.'}]};
 const methodology={methodology_decision_id:'m1',selected_id:'proyectos_comunitarios',catalog_version:'METHODOLOGY_CATALOG_V1',required_operations:['IDENTIFICACION']};
 const blueprint={blueprint_id:'bp1',revision:1,methodology:{required_operations:['IDENTIFICACION']},project_stages:[{stage_id:'s1',output_artifact_id:'artifact_1'}],session_progression:[{session_number:1,pda_focus:['p1'],methodology_operations:['IDENTIFICACION'],input_artifact_ids:['source_1'],expected_output_artifact_ids:['artifact_1']}],final_outcome:{functional_requirements:[{requirement_id:'r1',criterion:'produce un registro',stage_ids:['s1'],evidence:'registro observable'}]},ltg_strategy:{mode:'NONE',selections:[]}};
 const approval={approved_blueprint_hash:'c'.repeat(64)};
 const proposal={authoring_version:'SESSION_GRAPH_AUTHORING_V1',sessions:[{session_number:1,activities:[{activity_key:'a1',title:'Identificamos',contribution_mode:'DIRECT',contribution_rationale:'construye el registro',common_student_action:'identifican situaciones',grade_participation:[{grade:1,student_action:'identifica una situación',differentiation:'apoyo oral',pda_mobilization:[{pda_id:'p1',status:'DEVELOPING'}],evidence:'registro'}],teacher_role:'modela',resources:['papel'],supports:['modelado'],minutes:30,input_refs:['source_1'],output:'registro',contributes_to_artifact_ids:['artifact_1'],methodology_operations:['IDENTIFICACION'],functional_requirement_ids:['r1'],ltg_activity_ids:[],evidence:'registro escrito',assessment_criteria:['registra una situación observable']}]}]};
 executableFixture(proposal);
 return {ctx:{sources:{constraints,curriculum,methodology},blueprint,approval},proposal};
}

const jsonResponse=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

test('GENERATE keeps approved Blueprint out of protected endpoint input and sends explicit authoring guardrails',async()=>{
 const f=fixture();let sent;
 const fetchImpl=async (_url,init)=>{sent=JSON.parse(init.body);return jsonResponse({provider:'google',finish_reason:'STOP',output:f.proposal})};
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:false,fetchImpl});
 const result=await drivers.sessionAuthor(f.ctx);
 assert.equal(result.proposal.authoring_version,'SESSION_GRAPH_AUTHORING_V1');
 assert.equal(sent.task,'GENERATE');
 assert.match(sent.prompt.planned_worked_evidence_instruction,/PLANEACIÓN/);
 assert.match(sent.prompt.planned_worked_evidence_instruction,/No exijas fotografías, recibos privados/);
 assert.match(sent.prompt.planned_sequence_instruction,/No impongas un número fijo/);
 assert.equal('blueprint' in sent.input,false);
 assert.equal(sent.prompt.blueprint.blueprint_id,'bp1');
 assert.equal(sent.prompt.provider_version,'SESSION_GRAPH_PROVIDER_V1_R2');
 assert.match(sent.prompt.preflight_checklist.worked_policy,/WORKED/i);
 assert.match(sent.prompt.preflight_checklist.selected_pda_coverage,/al menos una movilización WORKED auténtica/);
 assert.match(sent.prompt.worked_coverage_policy.rule,/sin cobertura integral de algún PDA es incompleta/i);
 assert.deepEqual(sent.prompt.session_artifact_policy,[{session_number:1,expected_output_artifact_ids:['artifact_1'],authorized_artifacts:[{artifact_id:'artifact_1',stage_id:'s1'}],rule:'DIRECT sólo cuando la acción y output sean un componente observable del artefacto autorizado. Si lo son, usa exactamente el único ID listado; el normalizador liga ese único ID autorizado si contributes_to_artifact_ids llega vacío.'}]);
 assert.match(sent.prompt.dependency_policy.rule,/misma sesión/i);
 assert.deepEqual(sent.prompt.dependency_policy.sessions,[{session_number:1,allowed_session_input_refs:['source_1'],allowed_preparation_sessions:[]}]);
 assert.deepEqual(sent.prompt.pda_status_policy.allowed_statuses,['WORKED','DEVELOPING']);
 assert.deepEqual(sent.prompt.pda_grade_policy,[{grade:1,allowed_pda_ids:['p1'],rule:'En grade_participation de este grado sólo puedes incluir estos PDA. Nunca copies todos los PDA en todos los grados.'}]);
 assert.equal(sent.prompt.worked_pda_policy[0].official_text,curriculumText(f));
 assert.match(sent.prompt.worked_pda_policy[0].rule,/descompón el texto oficial completo/i);
 assert.match(sent.prompt.worked_pda_policy[0].rule,/evidencia prevista, propia de esa misma fila y actividad/i);
 assert.equal(sent.prompt.functional_requirement_policy[0].requirement_id,'r1');
 assert.equal(sent.prompt.methodology_operation_policy[0].operation,'IDENTIFICACION');
 assert.match(sent.prompt.methodology_operation_policy[0].required,/identifica/i);
 assert.match(sent.prompt.methodology_operation_policy[0].not_enough,/tema|explicación docente/i);
 assert.equal(JSON.stringify(sent.response_schema).includes('"enum"'),false);
 assert.equal(drivers.diagnostics().logical_calls,1);
});

function curriculumText(f){return f.ctx.sources.curriculum.pdas[0].pda_official}

test('REPAIR preserves Blueprint as immutable context, runs full preflight, and validates repaired proposal',async()=>{
 const f=fixture();let sent;const repaired=structuredClone(f.proposal),grade=repaired.sessions[0].activities[0].grade_participation[0];
 grade.student_action='Explica una situación de convivencia observada y propone un acuerdo concreto para mejorarla.';grade.evidence='Explicación y acuerdo concreto registrados por el grupo.';grade.pda_mobilization[0].status='WORKED';
 const fetchImpl=async (_url,init)=>{sent=JSON.parse(init.body);return jsonResponse({provider:'google',finish_reason:'STOP',output:{status:'PROPOSAL',reason:'microarquitectura corregida',proposal:repaired}})};
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:false,fetchImpl});
 const result=await drivers.sessionRepair({...f.ctx,previous_proposal:f.proposal,compile_error:{rule:'SGD-010',message:'bad contribution'}});
 assert.equal(result.proposal.sessions.length,1);
 assert.equal(sent.task,'REPAIR');
 assert.match(sent.prompt.planned_worked_evidence_instruction,/cada componente sustantivo/);
 assert.match(sent.prompt.planned_sequence_instruction,/transforma cada insumo autorizado/);
 assert.match(sent.prompt.worked_coverage_policy.rule,/sin cobertura integral de algún PDA es incompleta/i);
 assert.equal(sent.input.blueprint.blueprint_id,'bp1');
 assert.equal(sent.prompt.previous_proposal.authoring_version,'SESSION_GRAPH_AUTHORING_V1');
 assert.equal(sent.prompt.triggering_rules[0].rule,'SGD-010');
 assert.equal(sent.prompt.repair_targets[0].rule_id,'SGD-010');
 assert.equal(sent.prompt.repair_targets[0].target_id,'RT-1');
 assert.match(sent.prompt.repair_completion_contract.rule,/bloqueante/i);
 assert.match(sent.prompt.repair_completion_contract.rule,/SGD-009/);
 assert.match(sent.prompt.repair_completion_contract.rule,/dependency_policy/);
 assert.match(sent.prompt.repair_instruction,/TODOS los repair_targets/i);
 assert.match(sent.prompt.repair_instruction,/dependencias de las actividades modificadas/i);
 assert.doesNotMatch(sent.prompt.repair_instruction,/revisa TODAS las actividades/i);
 assert.match(sent.prompt.repair_instruction,/dependency_policy/i);
 assert.match(sent.prompt.dependency_policy.rule,/session_N:activity_key/);
 assert.match(sent.prompt.repair_instruction,/pda_grade_policy/i);
 assert.match(sent.prompt.repair_instruction,/WORKED y DEVELOPING/i);
 assert.match(sent.prompt.repair_instruction,/methodology_operation_policy/i);
 assert.match(sent.prompt.repair_instruction,/functional_requirement_id/i);
 assert.match(sent.prompt.preflight_checklist.deterministic_contract,/minutos/i);
 assert.deepEqual(sent.response_schema.required,['status','reason','proposal']);
});

test('REPAIR rejects a partial proposal that still fails teacher executability',async()=>{
 const f=fixture();
 const partial=structuredClone(f.proposal);
 partial.sessions[0].activities[0].execution.grouping='Juntos';
 const grade=partial.sessions[0].activities[0].grade_participation[0];
 grade.student_action='Explica una situación de convivencia observada y propone un acuerdo concreto para mejorarla.';
 grade.pda_mobilization[0].status='WORKED';
 const fetchImpl=async()=>jsonResponse({provider:'google',finish_reason:'STOP',output:{status:'PROPOSAL',reason:'reparación parcial',proposal:partial}});
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:false,fetchImpl});
 await assert.rejects(
  ()=>drivers.sessionRepair({...f.ctx,previous_proposal:f.proposal,compile_error:{code:'SESSION_GRAPH_AUTHORING_INVALID',message:'SESSION_GRAPH_AUTHORING_CONTRACT: $.sessions[0].a1: SGD-017 teacher executability missing execution.grouping'}}),
  error=>{
   assert.equal(error.code,'SESSION_GRAPH_AUTHORING_INVALID');
   assert.match(error.message,/SGD-017/);
   assert.match(error.message,/execution\.grouping/);
   return true;
  }
 );
});
test('compound authoring contract is expanded into independent blocking repair targets',()=>{
 const compile_error={
  code:'SESSION_GRAPH_AUTHORING_INVALID',
  message:'SESSION_GRAPH_AUTHORING_CONTRACT: $.sessions[2].s3_act2: SGD-010 orphan complementary; COMPLEMENTARY requires later same-session consumer via input_refs; $.sessions[2].s2_act1: methodology RECONOCIMIENTO missing RECONOCIMIENTO_LOCAL_ACTION; $.sessions[2].s2_act2.grade_1: WORKED F3-DHC-1-010 missing EXPLICA_LOCAL_ACTION; $.sessions[2].s2_act2.grade_3: WORKED F4-DHC-3-001 missing INDAGA_SOURCE_OR_OBSERVATION'
 };
 const targets=repairTargetsFromContext({compile_error});
 assert.equal(targets.length,4);
 assert.deepEqual(targets.map(x=>x.target_id),['RT-1','RT-2','RT-3','RT-4']);
 assert.deepEqual(targets.map(x=>x.rule_id),['SGD-010','RECONOCIMIENTO_LOCAL_ACTION','WORKED_COGNITIVE_REQUIREMENTS','WORKED_COGNITIVE_REQUIREMENTS']);
 assert.deepEqual(targets[2].missing_requirements,['EXPLICA_LOCAL_ACTION']);
 assert.deepEqual(targets[3].missing_requirements,['INDAGA_SOURCE_OR_OBSERVATION']);
 assert.equal(targets[2].status_required,'WORKED');
 assert.equal(targets[3].status_required,'WORKED');
 assert.equal(targets[0].scope,'$.sessions[2].s3_act2');
 assert.equal(targets[1].scope,'$.sessions[2].s2_act1');
 assert.match(targets[0].required,/input_refs/);
 assert.match(targets[1].required,/RECONOCIMIENTO/);
 assert.match(targets[2].required,/prohibido degradar/);
 assert.match(targets[3].required,/prohibido degradar/);
});

test('SGD-009 repair target explains qualified cross-session references and rejects future refs',()=>{
 const compile_error={
  code:'SESSION_GRAPH_REJECTED',
  rule:'SGD-009',
  message:'SGD-009: activity act_s3_01 input act_s2_03 is not prior/session input'
 };
 const targets=repairTargetsFromContext({compile_error});
 assert.equal(targets.length,1);
 assert.equal(targets[0].rule_id,'SGD-009');
 assert.match(targets[0].required,/insumo del Blueprint/);
 assert.match(targets[0].required,/actividad anterior/);
 assert.match(targets[0].required,/misma sesión/i);
 assert.match(targets[0].required,/sesión anterior vinculada/);
});
test('REPAIR can request Blueprint revision without rewriting it',async()=>{
 const f=fixture();
 const fetchImpl=async()=>jsonResponse({provider:'google',finish_reason:'STOP',output:{status:'BLUEPRINT_REVISION_REQUIRED',reason:'el presupuesto aprobado no permite ejecutar la etapa',proposal:f.proposal}});
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:false,fetchImpl});
 const result=await drivers.sessionRepair({...f.ctx,previous_proposal:f.proposal,compile_error:{rule:'SGD-005',message:'time'}});
 assert.equal(result.status,'BLUEPRINT_REVISION_REQUIRED');
 assert.match(result.reason,/presupuesto/);
 assert.equal('proposal' in result,false);
});

test('REVIEW sends exact semantic input hash and returns semantic envelope',async()=>{
 const f=fixture();let sent;
 const findings=[{rule_id:'SGS-001',status:'PASS',scope:'x',observed:'ok',expected:'ok'}];
 const fetchImpl=async (_url,init)=>{sent=JSON.parse(init.body);return jsonResponse({provider:'google',finish_reason:'STOP',output:{input_hash:'h1',findings}})};
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:false,fetchImpl});
 const input={...f.ctx.sources,blueprint:f.ctx.blueprint,graph:{schema_version:'SESSION_GRAPH_V1'}};
 const result=await drivers.sessionReview({input,request:{review_version:'SESSION_GRAPH_SEMANTIC_REVIEW_V1',gate_version:'SESSION_GRAPH_GATE_V1',input_hash:'h1',rules:{},methodology_operation_policy:{IDENTIFICACION:{required:'identifica',not_enough:'tema'}},context:{},output_contract:{}}});
 assert.equal(result.semantic.input_hash,'h1');
 assert.equal(sent.task,'REVIEW');
 assert.equal(sent.input_hash,'h1');
 assert.equal(sent.input.graph.schema_version,'SESSION_GRAPH_V1');
 assert.equal(sent.prompt.methodology_operation_policy.IDENTIFICACION.required,'identifica');
});

test('durable call polls the same request instead of replaying GENERATE',async()=>{
 const f=fixture();let calls=0,rid=null;
 const fetchImpl=async (_url,init)=>{
  calls++;const body=JSON.parse(init.body);
  if(calls===1){rid=body.request_id;return jsonResponse({status:'ACCEPTED',request_id:rid},202)}
  assert.equal(body.task,'EVIDENCE_READ');assert.equal(body.request_id,rid);
  if(calls===2)return jsonResponse({status:'PENDING'},202);
  return jsonResponse({http_status:200,body:{provider:'google',finish_reason:'STOP',output:f.proposal}});
 };
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:true,pollIntervalMs:0,maxPolls:3,fetchImpl,sleep:async()=>{}});
 const result=await drivers.sessionAuthor(f.ctx);
 assert.equal(result.proposal.sessions.length,1);
 assert.equal(calls,3);
 assert.equal(drivers.diagnostics().logical_calls,1);
});

test('provider 503 is surfaced and is not replayed by adapter',async()=>{
 const f=fixture();let calls=0;
 const fetchImpl=async()=>{calls++;return jsonResponse({code:'PROVIDER_ERROR',provider_status:503,provider_error_status:'UNAVAILABLE',provider_message:'high demand'},502)};
 const drivers=createSessionGraphDrivers({endpoint,token,durableEvidence:false,fetchImpl});
 await assert.rejects(()=>drivers.sessionAuthor(f.ctx),e=>e.code==='PROVIDER_ERROR'&&e.provider_status===503);
 assert.equal(calls,1);
 assert.equal(drivers.diagnostics().logical_calls,1);
});

test('adapter is locked to Gemini 3.5 Flash-Lite',()=>{
 assert.throws(()=>createSessionGraphDrivers({endpoint,token,model:'gemini-3.1-pro-preview'}),/SESSION_PROVIDER_MODEL_LOCKED/);
});

test('SGD-013 and PDA outside session grade become explicit independent repair targets',()=>{
 const compile_error={
  code:'SESSION_GRAPH_AUTHORING_INVALID',
  message:'SESSION_GRAPH_AUTHORING_CONTRACT: SGD-013 LTG use without verified grade/PDA link; $.sessions[3].act_s3_01: PDA F4-ENS-3-023 outside session/grade'
 };
 const targets=repairTargetsFromContext({compile_error});
 assert.equal(targets.length,2);
 assert.deepEqual(targets.map(x=>x.rule_id),['SGD-013','PDA_OUTSIDE_SESSION_GRADE']);
 assert.equal(targets[0].scope,null);
 assert.equal(targets[1].scope,'$.sessions[3].act_s3_01');
 assert.match(targets[0].required,/LTG use/i);
 assert.match(targets[0].required,/verified/i);
 assert.match(targets[1].required,/pda_mobilization/i);
 assert.match(targets[1].required,/do not move/i);
});
