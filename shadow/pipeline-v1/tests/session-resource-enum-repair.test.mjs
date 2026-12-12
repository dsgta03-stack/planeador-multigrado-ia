import test from 'node:test';
import assert from 'node:assert/strict';
import { executableFixture } from '../../session-graph-v1/tests/executable-fixture.mjs';
import { createSessionGraphDrivers, repairTargetsFromContext, validateRepairTargets } from '../session-provider.mjs';
import { validateSessionGraphAuthoring } from '../../session-graph-v1/authoring.mjs';

const endpoint='https://example.supabase.co/functions/v1/plan-project-blueprint-v1-shadow';
const jsonResponse=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

function fixture(){
 const constraints={constraints_hash:'a'.repeat(64),grades:[1],selected_pda_ids:['p1'],minutes_per_session:60,available_resources:['pizarrón','lápices'],supports:['modelado']};
 const curriculum={snapshot_hash:'b'.repeat(64),pdas:[{pda_id:'p1',grade:1,pda_official:'Explica una situación y propone un acuerdo para mejorar la convivencia.'}]};
 const methodology={methodology_decision_id:'m1',selected_id:'proyectos_comunitarios',catalog_version:'METHODOLOGY_CATALOG_V1',required_operations:['IDENTIFICACION']};
 const blueprint={blueprint_id:'bp1',revision:1,methodology:{required_operations:['IDENTIFICACION']},project_stages:[{stage_id:'s1',output_artifact_id:'artifact_1'}],session_progression:[{session_number:1,pda_focus:['p1'],methodology_operations:['IDENTIFICACION'],input_artifact_ids:['source_1'],expected_output_artifact_ids:['artifact_1']}],final_outcome:{functional_requirements:[{requirement_id:'r1',criterion:'produce un registro',stage_ids:['s1'],evidence:'registro observable'}]},ltg_strategy:{mode:'NONE',selections:[]}};
 const proposal={authoring_version:'SESSION_GRAPH_AUTHORING_V1',sessions:[{session_number:1,activities:[{activity_key:'a1',title:'Identificamos',contribution_mode:'DIRECT',contribution_rationale:'construye el registro',common_student_action:'identifican situaciones',grade_participation:[{grade:1,student_action:'Explica la situación de un desacuerdo en el aula y propone un turno de escucha.',differentiation:'apoyo oral',pda_mobilization:[{pda_id:'p1',status:'WORKED'}],evidence:'Explicación del desacuerdo y propuesta de turno registradas.'}],teacher_role:'modela',resources:['Pizarron','Lapices'],supports:['modelado'],minutes:30,input_refs:['source_1'],output:'registro',contributes_to_artifact_ids:['artifact_1'],methodology_operations:['IDENTIFICACION'],functional_requirement_ids:['r1'],ltg_activity_ids:[],evidence:'registro escrito',assessment_criteria:['registra una situación observable']}]}]};
 executableFixture(proposal);
 const source={constraints,curriculum,methodology,blueprint};
 let validationError;
 try{validateSessionGraphAuthoring(proposal,source)}catch(error){validationError=error;}
 assert.equal(validationError?.code,'SESSION_GRAPH_AUTHORING_INVALID');
 assert.deepEqual(validationError.message.replace('SESSION_GRAPH_AUTHORING_CONTRACT: ','').split('; ').filter(error=>error.endsWith(': enum')),[
  '$.sessions[0].activities[0].resources[0]: enum',
  '$.sessions[0].activities[0].resources[1]: enum'
 ]);
 return {source,proposal,ctx:{sources:{constraints,curriculum,methodology},blueprint,approval:{approved_blueprint_hash:'c'.repeat(64)}}};
}

test('resource enum targets carry exact allowlist and repair mirrors authorized literals into resource_use',async()=>{
 const f=fixture();let sent;
 const fetchImpl=async(_url,init)=>{
  sent=JSON.parse(init.body);
  const proposal=structuredClone(f.proposal),activity=proposal.sessions[0].activities[0];
  activity.resources=['pizarrón','lápices'];
  activity.execution.resource_use.forEach((row,index)=>{row.resource=activity.resources[index]});
  return jsonResponse({provider:'google',finish_reason:'STOP',output:{status:'PROPOSAL',reason:'Recursos cotejados con el catálogo docente.',proposal}});
 };
 const error={code:'SESSION_GRAPH_AUTHORING_INVALID',message:'SESSION_GRAPH_AUTHORING_CONTRACT: $.sessions[0].activities[0].resources[0]: enum; $.sessions[0].activities[0].resources[1]: enum'};
 const targets=repairTargetsFromContext({...f.ctx,previous_proposal:f.proposal,compile_error:error});
 assert.equal(targets.length,2);
 assert.deepEqual(targets.map(t=>t.rule_id),['AUTHORIZED_RESOURCE_ENUM','AUTHORIZED_RESOURCE_ENUM']);
 assert.deepEqual(targets[0].allowed_resources,['pizarrón','lápices']);
 assert.deepEqual(targets[0].equivalent_resources,['pizarrón']);
 assert.equal(targets[0].resource_use_rows[0].use,'Usan este recurso para registrar las situaciones y explicar el acuerdo seleccionado.');
 const driver=createSessionGraphDrivers({endpoint,token:'x'.repeat(64),durableEvidence:false,fetchImpl});
 const result=await driver.sessionRepair({...f.ctx,previous_proposal:f.proposal,compile_error:error});
 const repaired=result.proposal.sessions[0].activities[0];
 assert.deepEqual(repaired.resources,['pizarrón','lápices']);
 assert.deepEqual(repaired.execution.resource_use.map(row=>row.resource),['pizarrón','lápices']);
 assert.deepEqual(repaired.execution.resource_use.map(row=>row.use),f.proposal.sessions[0].activities[0].execution.resource_use.map(row=>row.use));
 assert.match(sent.prompt.repair_targets[0].required,/equivalent_resources/);
 assert.match(sent.prompt.repair_targets[0].required,/No inventes/);
});

test('resource repair rejects an authorized but non-equivalent substitution and preserves SGD-017',()=>{
 const f=fixture(),error={code:'SESSION_GRAPH_AUTHORING_INVALID',message:'SESSION_GRAPH_AUTHORING_CONTRACT: $.sessions[0].activities[0].resources[0]: enum'};
 const [target]=repairTargetsFromContext({...f.ctx,previous_proposal:f.proposal,compile_error:error});
 const substituted=structuredClone(f.proposal),activity=substituted.sessions[0].activities[0];
 activity.resources[0]='lápices';
 activity.execution.resource_use[0].resource='lápices';
 assert.throws(()=>validateRepairTargets(substituted,f.source,[target]),/RESOURCE_NOT_AUTHORIZED_OR_NOT_EQUIVALENT/);
 const omitted=structuredClone(f.proposal),omittedActivity=omitted.sessions[0].activities[0];
 omittedActivity.resources[0]='pizarrón';
 assert.throws(()=>validateRepairTargets(omitted,f.source,[target]),/RESOURCE_USE_NOT_PRESERVED/);
});
