import {providerContext} from '../project-blueprint-v1/provider-context.mjs';
import {hasSessionArtifactLink,SESSION_DEPENDENCY_POLICY} from '../session-graph-v1/session-dependencies.mjs';
import {createDurableReadRecovery} from '../project-blueprint-v1/durable-read-recovery.mjs';
import {ltgSessionEligibility,assertCoreLtgEligibility,ltgEligibilityDiagnostics,LTG_SESSION_ELIGIBILITY_INSTRUCTION,ltgRepairAuthority,assembleLtgDecisions,providerLtgRowSchema,ltgAuthoringWire,assembleAuthoredLtg} from './ltg-session-eligibility.mjs';
import {structuredLtgTarget,ltgRepairDiagnostics} from './ltg-repair-diagnostics.mjs';
import {workedCriticalTarget,validateWorkedCriticalTarget,WORKED_COMPLETE_ACTION_POLICY,groupWorkedRepairTargets} from './worked-critical-repair.mjs';
import {randomUUID} from 'node:crypto';
import {reserveProviderOperation,durableOperationFetch} from './provider-operations.mjs';
import {startRepairTrace,emitRepairTrace} from './session-repair-trace.mjs';
import {createSessionTransportTrace} from './session-transport-trace.mjs';
import {lockedLtgRepair,lockedLtgRepairSchema,preserveLockedLtgRepair,assertLockedLtgPreserved,LOCKED_LTG_REPAIR_INSTRUCTION} from './ltg-repair-authority.mjs';
import {contributionRepairPreflight,preserveUnaffectedSessions,DIRECT_REPAIR_INSTRUCTION,directRepairDiagnostics,validateDirectRepair} from './session-contribution-repair.mjs';
import {hash} from '../project-blueprint-v1/contracts.mjs';
import {SESSION_GRAPH_AUTHORING_INSTRUCTION,SESSION_GRAPH_AUTHORING_PREFLIGHT,methodologyOperationPolicy,providerAuthoringShapeSchema,validateSessionGraphAuthoring,normalizeSessionGraphAuthoring,resourceLiteralKey,PLANNED_WORKED_EVIDENCE_INSTRUCTION,PLANNED_SEQUENCE_INSTRUCTION} from '../session-graph-v1/authoring.mjs';
import {SESSION_GRAPH_REVIEW_INSTRUCTION} from '../session-graph-v1/reviewer.mjs';
import {criticalAuditResponseShape} from './critical-audit.mjs';
import {workedSemanticMissing,teacherExecutabilityMissing,directArtifactErrors} from '../session-graph-v1/authoring.mjs';
import {deriveSessionObligations,collectStructuralSessionDefects} from '../session-graph-v1/session-obligations.mjs';
import {classifyRepairKind,applyDeterministicMechanicalRepairs} from './mechanical-session-repair.mjs';
import {surgicalWire,computeSurgicalRepairScope,mergeSurgicalRepairProposal,assertApprovedContentPreserved} from './surgical-session-repair.mjs';
import {isR5ShadowAuthenticatedFetch,R5_SHADOW_LAB_ENDPOINT} from './r5-shadow-authenticated-fetch.mjs';

export const INDAGA_REPAIR_SCOPE_INSTRUCTION='Si pda_official activa INDAGA, la accion debe consultar u observar directamente el objeto expresado en pda_official; no uses como fuente un aspecto periferico del proyecto ni un tema secundario ni un sinonimo generico (por ejemplo "alternativas ecologicas" en lugar de "consumo responsable en la escuela, familia y comunidad") para satisfacer la regex. No basta escribir consulta, observa, compara o registra. En la MISMA clausula donde aparece el verbo de consulta u observacion (antes de la primera coma o punto) deben nombrarse explicitamente los terminos literales del objeto oficial de pda_official; despues compara, contrasta o analiza ESA informacion y registra evidencia trazable. Resuelve tambien los otros requisitos, como PROPONE_LOCAL_ACTION, en la misma accion o secuencia autentica del grado propietario. Conserva WORKED y todos los missing_requirements; no inventes evidencia.';
export const WORKED_REPAIR_AUDIT='Todos los targets WORKED_COGNITIVE_REQUIREMENTS son bloqueantes: conserva status WORKED y resuelve simultáneamente TODOS sus missing_requirements en student_action de ESA actividad y del grado propietario, conforme al pda_official completo y a recursos autorizados. No heredes acciones de otros grados, actividades ni narrativa global. No cambies PDA ni marques TRANSVERSAL. Para estos targets está prohibido degradar a DEVELOPING, incluso si otra instrucción general lo sugiere. No inventes evidencia ni añadas palabras sólo para aparentar cumplimiento: si no es posible desarrollar acciones auténticas, la propuesta sigue rechazada. Revalida TODOS los targets y TODAS las actividades finales: ltg_decisions/ltg_use, execution.grouping con organización concreta operable y reconocible, contribution_mode/input_refs y functional_requirement_ids. Corregir s3 o s4 no permite omitir s5.';

export const PROPONE_REPAIR_INSTRUCTION='Para este target conserva WORKED. Usa pda_official y original_student_action de la fila propietaria como contexto directo. La student_action reparada debe describir una accion observable del alumno que reflexione o use el analisis previo y proponga o formule alternativas de solucion viables vinculadas al problema o conflicto trabajado, conforme al PDA oficial suministrado. Presenta, comparte, participa, analiza o expone NO sustituyen proponer alternativas de solucion. Conserva los requisitos ya satisfechos y cualquier witness literal autorizado cuando exista; incorpora la propuesta de forma natural y ejecutable, sin copiar mecanicamente el PDA ni insertar verbos sin una alternativa concreta. No uses evidence, teacher_role, common_student_action, otro grado u otra actividad para completar WORKED. Si no puede resolverse autenticamente, el target sigue rechazado; no degradar a DEVELOPING.';

// The provider only sees the fields it owns. Canonical inputs and input_hash
// remain complete, including the catalog used by the deterministic gates.
function projectSessionPrompt(prompt,task){
 if(prompt.context?.curriculum){
  const context=providerContext(prompt.context);
  const sessions=context.session_graph?.sessions;
  if(!Array.isArray(sessions)||!Array.isArray(context.curriculum.ltg))return {...prompt,context};
  const uses=sessions.flatMap(s=>s.activities.flatMap(a=>a.ltg_use||[]));
  const ltg=context.curriculum.ltg.map(project=>{
   if(!Array.isArray(project.verified_activities))return project;
   const selected=uses.filter(u=>u.project_id===project.project_id);
   if(selected.some(u=>!u.activity_id))return project;
   return {...project,verified_activities:project.verified_activities.map(a=>
    selected.some(u=>u.activity_id===a.activity_id)?a:{activity_id:a.activity_id,verification_status:a.verification_status})};
  });
  return {...prompt,context:{...context,curriculum:{...context.curriculum,ltg}}};
 }
 if(!prompt.curriculum)return prompt;
 const projected=providerContext(prompt);
 const checklist=projected.preflight_checklist;
 if(!checklist?.teacher_executability||!projected.instruction?.startsWith(checklist.teacher_executability))return projected;
 // The full teacher instruction was duplicated in the checklist, including a
 // canonical project_id directive incompatible with the wire schema.
 const split=task==='GENERATE'&&!!projected.ltg_decision_authority?.forbidden_sessions;
 const instruction=projected.instruction.replace('registra ltg_decisions USE',split?'registra en ltg_rows USE':'registra ltg_decisions USE').replace('Cada ltg_use indica project_id,',split?'Cada uso de ltg_rows indica activity_key,':'Cada ltg_use indica row_id,')
  .replace('ltg_activity_ids debe coincidir con las actividades verificadas usadas.',split?'El motor deriva ltg_decisions, ltg_use y ltg_activity_ids de ltg_rows; no escribas esos campos.':'ltg_activity_ids debe coincidir con las actividades verificadas usadas.');
 const {teacher_executability,...rest}=checklist;
 return {...projected,instruction,preflight_checklist:rest};
}
export const SESSION_PROVIDER_VERSION='SESSION_GRAPH_PROVIDER_V1_R2';
export const SESSION_PROVIDER_MODEL='gemini-3.5-flash-lite';
export const SHADOW_PROMPT_VERSION='PROJECT_BLUEPRINT_SHADOW_V1_R2';
export const ALLOWED_SHADOW_ENDPOINT_SUFFIXES=Object.freeze(['/plan-project-blueprint-v1-shadow','/plan-multiplan-pipeline-v1-shadow']);
const REVIEW_SHAPE={type:'object',properties:{input_hash:{type:'string'},findings:{type:'array',items:{type:'object',properties:{rule_id:{type:'string'},status:{type:'string'},scope:{type:'string'},observed:{type:'string'},expected:{type:'string'}},required:['rule_id','status','scope','observed','expected']}}},required:['input_hash','findings']};
const sleepDefault=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sourcesOnly=ctx=>({constraints:ctx.sources.constraints,curriculum:ctx.sources.curriculum,methodology:ctx.sources.methodology});
const sessionSource=ctx=>({...sourcesOnly(ctx),blueprint:ctx.blueprint,approval:ctx.approval});
const repairShape=(source,refs)=>({type:'object',properties:{proposal:providerLtgRowSchema(providerAuthoringShapeSchema(source),refs),status:{type:'string',enum:['PROPOSAL','BLUEPRINT_REVISION_REQUIRED']},reason:{type:'string'}},required:['status','reason','proposal']});
const selectedPdaPolicy=ctx=>new Set(ctx.sources.constraints.selected_pda_ids||[]);
const SCALAR_TEXT_FIELDS=Object.freeze([
 'activity.contribution_rationale',
 'activity.common_student_action',
 'activity.grade_participation[].student_action',
 'activity.grade_participation[].differentiation',
 'activity.grade_participation[].evidence',
 'activity.teacher_role',
 'activity.output',
 'activity.evidence',
 'activity.assessment_criteria[]'
]);
const normalize=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const workedRequirements=p=>{
 const text=normalize(p?.pda_official),required=[];
 if(/\bindag/.test(text))required.push('SOURCE_OR_OBSERVATION','PROCESS_OR_CONTRAST','TRACEABLE_RECORD');
 if(/\bexplic/.test(text))required.push('EXPLAIN_LOCAL_ACTION');
 if(/\bpropon/.test(text))required.push('PROPOSE_LOCAL_ACTION');
 if(/\b(compart|socializ|comunic)/.test(text))required.push('SHARE_OR_COMMUNICATE_PURPOSE');
 return required;
};
const authoringGuardrails=ctx=>{
 const source=sessionSource(ctx);
 const ltg_session_eligibility=ltgSessionEligibility(source);assertCoreLtgEligibility(source,ltg_session_eligibility);
 const session_obligation_matrix=deriveSessionObligations(source);
 const selected=selectedPdaPolicy(ctx),pdas=(ctx.sources.curriculum.pdas||[]).filter(p=>selected.has(p.pda_id));
 return {
  session_obligation_matrix,
  worked_coverage_policy:{
   selected_pdas:pdas.map(pda=>{
    const inventory=ctx.pdaObligations?.[pda.pda_id];
    const eligible_sessions=(ctx.blueprint.session_progression||[])
     .filter(session=>(session.pda_focus||[]).includes(pda.pda_id)).map(session=>session.session_number);
    return {pda_id:pda.pda_id,grade:pda.grade,official_text:pda.pda_official,eligible_sessions,
     ...(inventory?{approved_obligations:inventory.components}:{})};
   }),
   rule:'Cada PDA seleccionado debe tener al menos una movilización WORKED auténtica en una actividad de sesión autorizada y de su grado. Antes de redactar, asigna las approved_obligations de cada PDA a acciones y registros que puedan ejecutarse en una actividad del grado y sesión autorizados. Conserva el alcance del texto oficial. Una propuesta sin cobertura integral de algún PDA es incompleta. Las filas parciales permanecen DEVELOPING; no cambies etiquetas sin completar acción/evidencia auténticas. No agregues sesiones, tiempo o recursos ni cambies el Blueprint. Si no cabe una acción completa y auténtica en la sesión autorizada, devuelve BLUEPRINT_REVISION_REQUIRED con la limitación concreta; nunca afirmes cobertura ni rebajes gates.',
  },
  session_artifact_policy:(ctx.blueprint.session_progression||[]).map(s=>({session_number:s.session_number,expected_output_artifact_ids:[...(s.expected_output_artifact_ids||[])],authorized_artifacts:(ctx.blueprint.project_stages||[]).filter(stage=>(s.expected_output_artifact_ids||[]).includes(stage.output_artifact_id)).map(stage=>({artifact_id:stage.output_artifact_id,stage_id:stage.stage_id})),rule:(s.expected_output_artifact_ids||[]).length===1?'DIRECT sólo cuando la acción y output sean un componente observable del artefacto autorizado. Si lo son, usa exactamente el único ID listado; el normalizador liga ese único ID autorizado si contributes_to_artifact_ids llega vacío.':'DIRECT sólo cuando la acción y output sean un componente observable de un artifact_id exacto listado. Elige únicamente el ID que corresponda al resultado; si la relación no es inequívoca, no inventes ni selecciones uno por conveniencia y deja el defecto bloqueante para revisión.'})),
  planned_worked_evidence_instruction:PLANNED_WORKED_EVIDENCE_INSTRUCTION,
  planned_sequence_instruction:PLANNED_SEQUENCE_INSTRUCTION,
  ltg_session_eligibility,ltg_decision_authority:ltgRepairAuthority(ltg_session_eligibility),ltg_session_eligibility_instruction:LTG_SESSION_ELIGIBILITY_INSTRUCTION,worked_complete_action_policy:WORKED_COMPLETE_ACTION_POLICY,
  preflight_checklist:SESSION_GRAPH_AUTHORING_PREFLIGHT,
  scalar_text_policy:{fields:[...SCALAR_TEXT_FIELDS],rule:'Cada campo indicado es una cadena JSON escalar. Nunca devuelvas un objeto ni un arreglo en esos campos. Si necesitas expresar varios componentes, intégralos dentro de una sola cadena usando oraciones o punto y coma. assessment_criteria es un arreglo, pero CADA elemento individual debe ser una cadena.'},
  dependency_policy:{rule:SESSION_DEPENDENCY_POLICY,sessions:(ctx.blueprint.session_progression||[]).map(session=>({
   session_number:session.session_number,allowed_session_input_refs:[...(session.input_artifact_ids||[])],
   allowed_preparation_sessions:ctx.blueprint.session_progression.filter(producer=>
    hasSessionArtifactLink(ctx.blueprint.session_progression,producer.session_number,session.session_number)).map(row=>row.session_number),
  }))},
  pda_status_policy:{allowed_statuses:['WORKED','DEVELOPING'],default_status:'DEVELOPING',rule:'Inicializa TODA movilización como DEVELOPING. Sólo cambia una fila a WORKED después de comprobar que student_action de ESA MISMA actividad satisface localmente todos los componentes y la finalidad del PDA. Si una parte ocurrió en una actividad anterior o posterior, esta fila sigue siendo DEVELOPING. Presentar o explicar en una sesión posterior no hereda la fuente, el contraste ni el registro de una indagación previa; del mismo modo, identificar una situación sin proponer explícitamente un acuerdo no puede ser WORKED.'},
  pda_grade_policy:(ctx.sources.constraints.grades||[]).map(grade=>({grade,allowed_pda_ids:pdas.filter(p=>p.grade===grade).map(p=>p.pda_id),rule:'En grade_participation de este grado sólo puedes incluir estos PDA. Nunca copies todos los PDA en todos los grados.'})),
  methodology_operation_policy:methodologyOperationPolicy(ctx.blueprint),
  worked_pda_policy:pdas.map(p=>({pda_id:p.pda_id,grade:p.grade,official_text:p.pda_official,required_local_signals:workedRequirements(p),default_status:'DEVELOPING',rule:'Antes de redactar, descompón el texto oficial completo de este PDA en sus acciones, objetos, condiciones y finalidad; conviértelos en una secuencia didáctica observable y ejecutable en student_action del grado propietario. Vincula cada componente sustantivo con el paso que lo ejecuta y con evidencia prevista, propia de esa misma fila y actividad; no uses una lista de verbos, una cita del PDA o una etiqueta WORKED como prueba. WORKED sólo si student_action de esa misma actividad ejecuta el PDA oficial completo y TODOS los required_local_signals están presentes localmente. Las filas parciales se quedan DEVELOPING, pero no devuelvas la propuesta si un PDA seleccionado queda DEVELOPING en todas sus actividades: crea cobertura auténtica dentro del Blueprint o devuelve BLUEPRINT_REVISION_REQUIRED. No inventes acciones para fabricar un WORKED.'})),
  functional_requirement_policy:(ctx.blueprint.final_outcome?.functional_requirements||[]).map(r=>({requirement_id:r.requirement_id,criterion:r.criterion,stage_ids:r.stage_ids,evidence:r.evidence,rule:'Enlaza este ID sólo a una actividad que ejecute localmente el criterio y produzca o registre evidencia pertinente; no lo asignes por cobertura nominal ni a una preparación previa.'}))
 };
};
function assertConfig({endpoint,token,identity,model,authenticatedTransport=false,fetchImpl}){if(typeof endpoint!=='string'||!endpoint.startsWith('https://')||!ALLOWED_SHADOW_ENDPOINT_SUFFIXES.some(suffix=>endpoint.endsWith(suffix)))throw Error('SESSION_PROVIDER_SHADOW_ENDPOINT_REQUIRED');if(authenticatedTransport!==true&&(typeof token!=='string'||token.length<40))throw Error('SESSION_PROVIDER_SHADOW_TOKEN_REQUIRED');if(authenticatedTransport!==true&&(typeof identity!=='string'||!identity))throw Error('SESSION_PROVIDER_SHADOW_IDENTITY_REQUIRED');if(authenticatedTransport!==true&&authenticatedTransport!==false)throw Error('SESSION_PROVIDER_AUTH_MODE_INVALID');if(authenticatedTransport===true&&(!isR5ShadowAuthenticatedFetch(fetchImpl)||endpoint!==R5_SHADOW_LAB_ENDPOINT))throw Error('SESSION_PROVIDER_AUTH_TRANSPORT_REQUIRED');if(model!==SESSION_PROVIDER_MODEL)throw Error('SESSION_PROVIDER_MODEL_LOCKED');}
function providerError(payload,status){const e=Error(payload?.provider_message||payload?.message||payload?.code||`SESSION_PROVIDER_HTTP_${status}`);e.code=payload?.code||'SESSION_PROVIDER_ERROR';e.provider_status=payload?.provider_status||status;e.provider_error_status=payload?.provider_error_status||null;return e;}
function temporaryProviderReason(payload,status){
 if(payload?.code!=='PROVIDER_ERROR')return null;
 if((status>=400&&status<500)||(payload.provider_status>=400&&payload.provider_status<500))return null;
 if(payload.provider_status===503)return 'PROVIDER_503';
 if(payload.provider_error_status==='UNAVAILABLE')return 'PROVIDER_UNAVAILABLE';
 if(/high demand/i.test(String(payload.provider_message||payload.message||'')))return 'PROVIDER_HIGH_DEMAND';
 return null;
}
function outputFromPayload(payload){if(!payload||typeof payload!=='object'||!payload.output||typeof payload.output!=='object')throw providerError(payload,200);return payload.output;}

const AUTHORING_CONTRACT_PREFIX='SESSION_GRAPH_AUTHORING_CONTRACT: ';
const LOCAL_SIGNAL_IDS=Object.freeze([
 'RECONOCIMIENTO_LOCAL_ACTION',
 'PROPONE_LOCAL_ACTION',
 'EXPLICA_LOCAL_ACTION',
 'INDAGA_SOURCE_OR_OBSERVATION',
 'INDAGA_PROCESS_OR_CONTRAST',
 'INDAGA_TRACEABLE_RECORD',
 'INDAGA_OFFICIAL_SCOPE',
 'SHARE_OR_COMMUNICATE_PURPOSE'
]);
const WORKED_COVERAGE_REPAIR_INSTRUCTION='Para este target, selecciona una actividad existente, autorizada por el pda_focus del Blueprint y coherente con su etapa, para que la acción del grado propietario planifique de forma auténtica el PDA oficial completo y su finalidad. Modifica la operación, student_action, differentiation y evidence sólo lo necesario para describir esa actividad real; marca WORKED únicamente después de completar la acción en esa misma actividad. No resuelvas el target cambiando etiquetas, agregando verbos de relleno, tomando acciones/evidencia de otra actividad, cambiando el PDA/Blueprint, agregando minutos, sesiones o recursos. Si no existe una continuación auténtica dentro del plan aprobado, devuelve BLUEPRINT_REVISION_REQUIRED con el conflicto concreto y proposal sin cambios; el pipeline no aprobará un grafo con la cobertura pendiente.';
function repairRuleId(text=''){
 if(text.includes('PDA_WORKED_COVERAGE missing'))return 'PDA_WORKED_COVERAGE';
 if(/\bSGD-009\b/.test(text))return 'SGD-009';
 if(/\bSGD-010\b/.test(text)||/\bDIRECT requires artifact\b/.test(text)||/\bCOMPLEMENTARY cannot claim artifact\b/.test(text))return 'SGD-010';
 if(/\bSGD-013\b/.test(text))return 'SGD-013';
 if(/\bSGD-014\b/.test(text))return 'SGD-014';
 if(/\bSGD-017\b/.test(text))return 'SGD-017';
 if(/\bPDA .+ outside session\/grade\b/.test(text))return 'PDA_OUTSIDE_SESSION_GRADE';
 return LOCAL_SIGNAL_IDS.find(id=>text.includes(id))||'SESSION_REPAIR_TRIGGER';
}
function repairRequirement(ruleId){
 if(ruleId==='SGD-009')return SESSION_DEPENDENCY_POLICY;
 if(ruleId==='SGD-010')return 'Una actividad COMPLEMENTARY necesita un consumidor posterior que use realmente su resultado mediante input_refs según dependency_policy. DIRECT exige un componente observable de un artefacto autorizado.';
 if(ruleId==='SGD-013')return 'Fix only the indicated LTG use. Keep only ltg_use entries whose project is selected, whose participating grade is compatible, and whose PDA link is verified inside the pda_focus of that same session. Remove unverified LTG uses and also remove their activity_id from ltg_activity_ids. Align ltg_decisions with the concrete uses that remain. Do not invent project_id, activity_id, PDA links, or modify the ProjectBlueprint.';
 if(ruleId==='SGD-014')return 'Corrige únicamente la cobertura del grado indicada en la sesión. Todos los grados activos de constraints.grades deben participar de manera real en al menos una actividad de esa sesión. Incorpora el grado faltante en una actividad existente que sea pedagógicamente coherente con el propósito, la etapa y el producto aprobados, redactando student_action, differentiation y evidence concretos. Si ese grado NO tiene un PDA propio dentro del pda_focus de la sesión, usa pda_mobilization=[]: no tomes prestado, copies ni inventes el PDA de otro grado. Si sí tiene un PDA propio en pda_focus, sólo moviliza ese PDA conforme a su grado y semántica. Conserva ProjectBlueprint, metodología, artefactos, LTG y decisiones aprobadas; no agregues una fila vacía ni una acción de relleno sólo para satisfacer la cobertura.';
 if(ruleId==='SGD-017')return 'Repair only the execution fields reported as missing for the indicated activity. Preserve the activity identity, title, minutes, grade participation, PDA mobilization, methodology operations, artifacts, LTG decisions and all Blueprint-derived structure. If missing_resource_use is reported, compare activity.resources literally against execution.resource_use. For every resource already present in activity.resources that has no matching resource_use row, add exactly one row with that SAME authorized resource string and a concrete teacher-executable explanation of how it is used in this activity. Do not remove the resource merely to silence the error, do not invent another resource, and do not alter unrelated resource_use rows. If grouping is reported, add a concrete grouping arrangement using the existing participating grades/students; do not alter grade participation. Do not rewrite unrelated activity content.';
 if(ruleId==='PDA_OUTSIDE_SESSION_GRADE')return 'In the indicated scope, remove from pda_mobilization only the observed PDA when it is not in the pda_focus of that session or when its official grade does not match grade_participation.grade. Do not move the PDA to another grade, do not invent another PDA, and do not modify the ProjectBlueprint.';
 if(ruleId==='RECONOCIMIENTO_LOCAL_ACTION')return 'La actividad que porta RECONOCIMIENTO debe ejecutar una acción observable de reconocer, identificar, comparar, revisar o detectar y nombrar un objeto válido como hallazgo, relación, dificultad, criterio, diferencia, avance, ajuste, necesidad, resultado, cambio, pendiente, falta, mejora o calidad. Si no ocurre ahí, mueve la operación a otra actividad auténtica de la misma sesión.';
 if(LOCAL_SIGNAL_IDS.includes(ruleId))return 'No fabriques la señal local faltante. Si la acción auténtica de esa misma actividad no satisface el componente, cambia la movilización a DEVELOPING; sólo conserva WORKED cuando el componente ya se ejecuta localmente.';
 return 'Corrige literalmente este defecto sin modificar decisiones aprobadas del ProjectBlueprint y vuelve a comprobar la misma regla antes de responder.';
}
function defectTarget(text,index,source='SESSION_COMPILE'){
 const raw=String(text||'').trim();
 const marker=raw.startsWith('$.')?raw.indexOf(': '):-1;
 const scope=marker>0?raw.slice(0,marker):null;
 const observed=marker>0?raw.slice(marker+2):raw;
 const rule_id=repairRuleId(observed);
 return {target_id:`RT-${index+1}`,source,scope,rule_id,observed,required:repairRequirement(rule_id)};
}
function enrichSgd014Target(target,ctx){
 if(target.rule_id!=='SGD-014')return target;
 const m=String(target.observed||'').match(/session\s+(\d+)\s+grade\s+(\d+)\s+(not participating|PDA not mobilized)/i);
 const session=Number.isInteger(target.session)?target.session:(m?Number(m[1]):null);
 const grade=Number.isInteger(target.grade)?target.grade:(m?Number(m[2]):null);
 if(!Number.isInteger(session)||!Number.isInteger(grade))return target;
 const defect_kind=target.defect_kind||(m&&/not participating/i.test(m[3])?'GRADE_NOT_PARTICIPATING':'PDA_NOT_MOBILIZED');
 const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
 const bSession=ctx.blueprint?.session_progression?.find(s=>s.session_number===session);
 const pdaById=new Map((ctx.sources?.curriculum?.pdas||[]).map(p=>[p.pda_id,p]));
 const required_pda_ids=Array.isArray(target.required_pda_ids)&&target.required_pda_ids.length
  ?[...target.required_pda_ids]
  :(bSession?.pda_focus||[]).filter(id=>pdaById.get(id)?.grade===grade);
 const official_pdas=required_pda_ids.map(id=>({pda_id:id,pda_official:pdaById.get(id)?.pda_official??null}));
 const priorSession=prior?.sessions?.find(s=>s.session_number===session);
 const allActKeys=(priorSession?.activities||[]).map(a=>a.activity_key);
 const participatingActKeys=(priorSession?.activities||[]).filter(a=>(a.grade_participation||[]).some(gp=>gp.grade===grade)).map(a=>a.activity_key);
 const candidate_activity_keys=Array.isArray(target.candidate_activity_keys)&&target.candidate_activity_keys.length
  ?[...target.candidate_activity_keys]
  :(participatingActKeys.length?participatingActKeys:allActKeys);
 const already_worked_elsewhere=target.already_worked_elsewhere!==undefined
  ?target.already_worked_elsewhere
  :required_pda_ids.length>0&&required_pda_ids.every(id=>(prior?.sessions||[]).some(s=>s.session_number!==session&&(s.activities||[]).some(a=>(a.grade_participation||[]).some(gp=>gp.grade===grade&&(gp.pda_mobilization||[]).some(pm=>pm.pda_id===id&&pm.status==='WORKED')&&workedSemanticMissing(pdaById.get(id)?.pda_official,gp.student_action).length===0))));
 const specificRequired=defect_kind==='GRADE_NOT_PARTICIPATING'
  ?`En sesión ${session}, el grado ${grade} debe participar realmente en al menos una actividad (${candidate_activity_keys.join(', ')||'actividad existente'}), con student_action, differentiation y evidence concretos.${required_pda_ids.length?` Además moviliza su PDA propio autorizado (${required_pda_ids.join(', ')}) con estado DEVELOPING o WORKED (WORKED sólo si la misma student_action satisface localmente todos los required_local_signals).`:' Usa pda_mobilization=[] (este grado no tiene PDA en el pda_focus de esta sesión).'} No alteres sesiones ni grados ya aprobados.`
  :`En sesión ${session}, el grado ${grade} tiene PDA propio obligatorio en pda_focus (${required_pda_ids.join(', ')}) pero quedó sin movilizar (pda_mobilization=[]). En la actividad existente (${candidate_activity_keys.join(', ')}) de la sesión ${session}, actualiza únicamente la fila de grade_participation del grado ${grade} para movilizar ${required_pda_ids.join(', ')} con una student_action, differentiation y evidence auténticas alineadas al PDA oficial.${already_worked_elsewhere?' Como este PDA ya cuenta con cobertura WORKED válida en otra sesión, puedes usar status DEVELOPING si esta actividad aborda el PDA de manera parcial, o WORKED sólo si cumple localmente todos los required_local_signals.':' Usa WORKED sólo si esta misma actividad cumple todos los required_local_signals; nunca inventes evidencia ni alteres otros grados o sesiones.'}`;
 return {
  ...target,
  scope:target.scope||`$.sessions[${session}].grade_${grade}`,
  session,
  grade,
  defect_kind,
  repair_kind:'PEDAGOGICAL',
  required_pda_ids,
  official_pdas,
  candidate_activity_keys,
  already_worked_elsewhere,
  required:specificRequired
 };
}

function targetSemanticKey(t){
 if(t.rule_id==='SGD-014'&&Number.isInteger(t.session)&&Number.isInteger(t.grade)){
  return `SGD-014|${t.session}|${t.grade}|${t.defect_kind||'PDA_NOT_MOBILIZED'}`;
 }
 if(t.rule_id==='WORKED_COGNITIVE_REQUIREMENTS'&&Number.isInteger(t.session)&&t.activity_key&&Number.isInteger(t.grade)&&t.pda_id){
  return `WORKED_COG|${t.session}|${t.activity_key}|${t.grade}|${t.pda_id}`;
 }
 if(t.rule_id==='PDA_WORKED_COVERAGE'&&t.pda_id&&Number.isInteger(t.grade)){
  return `PDA_WORKED_COV|${t.grade}|${t.pda_id}`;
 }
 if(t.rule_id==='SGD-017'&&Number.isInteger(t.session)&&t.activity_key&&t.field){
  return `SGD-017|${t.session}|${t.activity_key}|${t.field}`;
 }
 if(t.rule_id==='AUTHORIZED_RESOURCE_ENUM'&&Number.isInteger(t.session)&&t.activity_key&&Number.isInteger(t.resource_index)){
  return `RES_ENUM|${t.session}|${t.activity_key}|${t.resource_index}`;
 }
 if(t.field==='contributes_to_artifact_ids'&&Number.isInteger(t.session)&&t.activity_key){
  return `DIRECT_ART|${t.session}|${t.activity_key}|${t.observed||''}`;
 }
 if(t.rule_id==='SGD-012'&&t.requirement_id){
  return `SGD-012|${t.requirement_id}|${t.session??'global'}|${t.activity_key??''}`;
 }
 return null;
}

const richnessScore=t=>Object.entries(t||{}).reduce((sum,[k,v])=>{
 if(v===undefined||v===null)return sum;
 if(Array.isArray(v))return sum+(v.length?2:0);
 if(typeof v==='object')return sum+2;
 if(k==='required'&&typeof v==='string')return sum+(v.length>120?2:1);
 return sum+1;
},0);

/**
 * Enrichment-preserving deduplication: when two targets refer to the same
 * semantic defect, merge them keeping the richer/more specific fields so a
 * raw defectTarget never drops an enriched target's metadata.
 */
export function mergeEnrichedRepairTargets(targets){
 const out=[];
 const byKey=new Map();
 for(const raw of targets){
  const t={...raw,repair_kind:classifyRepairKind(raw)};
  const key=targetSemanticKey(t);
  if(!key){out.push(t);continue;}
  if(!byKey.has(key)){
   byKey.set(key,out.length);
   out.push(t);
   continue;
  }
  const idx=byKey.get(key);
  const prev=out[idx];
  const richerFirst=richnessScore(t)>richnessScore(prev);
  const base=richerFirst?prev:t;
  const top=richerFirst?t:prev;
  const merged={...base,...top,target_id:prev.target_id};
  for(const arrField of ['missing_requirements','required_pda_ids','official_pdas','candidate_activity_keys','missing_resources','related_findings','authorized_sessions','allowed_sessions']){
   const a=Array.isArray(prev[arrField])?prev[arrField]:[];
   const b=Array.isArray(t[arrField])?t[arrField]:[];
   if(a.length||b.length){
    if(typeof (a[0]??b[0])==='object')merged[arrField]=a.length>=b.length?a:b;
    else merged[arrField]=[...new Set([...a,...b])];
   }
  }
  merged.repair_kind=classifyRepairKind(merged);
  out[idx]=merged;
 }
 return out;
}

export function repairTargetsFromContext(ctx={}){
 const triggering=Array.isArray(ctx.triggering_rules)&&ctx.triggering_rules.length?ctx.triggering_rules:null;
 const raw=triggering||[ctx.compile_error].filter(Boolean);
 const expanded=[];
 for(const item of raw){
  if(!triggering&&item?.code==='SESSION_GRAPH_AUTHORING_INVALID'&&typeof item.message==='string'&&item.message.startsWith(AUTHORING_CONTRACT_PREFIX)){
   const defects=item.message.slice(AUTHORING_CONTRACT_PREFIX.length).split(/;\s+(?=(?:\$\.sessions\[|SGD-\d{3}\b|PDA_WORKED_COVERAGE\b))/).map(x=>x.trim()).filter(Boolean);
   expanded.push(...defects.map(text=>({kind:'defect',text,source:'SESSION_COMPILE'})));
   continue;
  }
  if(item&&typeof item==='object'){
   const text=item.observed||item.message||JSON.stringify(item);
   expanded.push({kind:'finding',item,text,source:'SESSION_GATE'});
  }else expanded.push({kind:'defect',text:String(item||''),source:'SESSION_REPAIR'});
 }
 const targets=expanded.map((entry,index)=>{
  if(entry.kind==='finding'){
   const item=entry.item;
    const critical=workedCriticalTarget(item,ctx,`RT-${index+1}`);if(critical)return critical;
   if(['FUNCTIONAL_LINK','METHODOLOGY_LINK'].includes(item.claim_type)&&item.status==='FAIL'){
    const [id,link]=String(item.key).split('|');
    const session=ctx.graph?.sessions?.find(s=>s.activities.some(a=>a.activity_id===id));
    const position=session?.activities.findIndex(a=>a.activity_id===id);
    const row=ctx.previous_proposal?.sessions?.find(s=>s.session_number===session?.session_number)?.activities?.[position];
    const functional=item.claim_type==='FUNCTIONAL_LINK';
    if(row?.[functional?'functional_requirement_ids':'methodology_operations']?.includes(link)){
     return {target_id:'RT-'+(index+1)+'-'+link,source:'SESSION_CRITICAL_GATE',rule_id:item.claim_type,
      session:session.session_number,activity_key:row.activity_key,observed:entry.text,required:item.expected,
      ...(functional?{requirement_id:link}:{operation:link})};
    }
   }
   const rule_id=item.rule_id||item.rule||item.code||repairRuleId(entry.text);
   const built={target_id:`RT-${index+1}`,source:entry.source,scope:item.scope||null,rule_id,observed:entry.text,required:item.expected||repairRequirement(rule_id)};
   return rule_id==='SGD-014'?enrichSgd014Target(built,ctx):built;
  }
  const target=defectTarget(entry.text,index,entry.source);
  if(target.rule_id==='SGD-014')return enrichSgd014Target(target,ctx);
  const coverage=target.observed.match(/^PDA_WORKED_COVERAGE missing pda_id=(\S+) grade=(\d+)$/);
  if(coverage){
   const pda_id=coverage[1],grade=Number(coverage[2]),pda=ctx.sources?.curriculum?.pdas?.find(p=>p.pda_id===pda_id&&p.grade===grade);
   const allowed_sessions=(ctx.blueprint?.session_progression||[]).filter(s=>(s.pda_focus||[]).includes(pda_id)).map(s=>s.session_number);
   const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
   const eligible_activity_refs=(prior?.sessions||[]).filter(s=>allowed_sessions.includes(s.session_number)).flatMap(s=>(s.activities||[]).filter(a=>(a.grade_participation||[]).some(g=>g.grade===grade)).map(a=>({session:s.session_number,activity_key:a.activity_key,pda_status:(a.grade_participation.find(g=>g.grade===grade)?.pda_mobilization||[]).find(m=>m.pda_id===pda_id)?.status??null})));
   return {...target,rule_id:'PDA_WORKED_COVERAGE',field:'pda_worked_coverage',pda_id,grade,official_pda:pda?.pda_official??null,allowed_sessions,eligible_activity_refs,requirement:'one_authentic_full_pda_action_per_selected_pda',required:WORKED_COVERAGE_REPAIR_INSTRUCTION};
  }
  const resourceEnum=target.scope?.match(/^\$\.sessions\[(\d+)\]\.activities\[(\d+)\]\.resources\[(\d+)\]$/);
  if(resourceEnum&&target.observed==='enum'){
   const sessionIndex=Number(resourceEnum[1]),activityIndex=Number(resourceEnum[2]),resourceIndex=Number(resourceEnum[3]);
   const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
   const activity=prior?.sessions?.[sessionIndex]?.activities?.[activityIndex];
   const invalid_resource=activity?.resources?.[resourceIndex]??null;
   const allowed_resources=[...new Set(ctx.sources?.constraints?.available_resources||[])];
   const equivalent_resources=allowed_resources.filter(resource=>resourceLiteralKey(resource)===resourceLiteralKey(invalid_resource));
   const resource_use_rows=(activity?.execution?.resource_use||[]).flatMap((row,i)=>row?.resource===invalid_resource?[{index:i,use:row.use}]:[]);
   return {...target,rule_id:'AUTHORIZED_RESOURCE_ENUM',session:activity?.session_number??sessionIndex+1,activity_key:activity?.activity_key??null,activity_index:activityIndex,resource_index:resourceIndex,invalid_resource,original_resources:[...(activity?.resources||[])],allowed_resources,equivalent_resources,resource_use_rows,field:'resources',requirement:'exact_authorized_resource_literal',required:`En activity.resources[${resourceIndex}] usa una cadena EXACTA de equivalent_resources, el subconjunto de allowed_resources que sólo difiere del valor rechazado por mayúsculas/minúsculas, acentos o espacios. Los valores son etiquetas autorizadas, no IDs ni texto libre. Corrige únicamente este elemento. Actualiza en la misma actividad execution.resource_use[].resource de cada fila que refería al valor rechazado para que coincida, carácter por carácter, con la opción autorizada elegida; conserva su explicación de uso sin cambios. No inventes, traduzcas, normalices ni sustituyas por un material diferente. Si equivalent_resources está vacío, no hay equivalencia verificable: no simules una equivalencia ni elimines evidencia y deja que la validación rechace la reparación.`};
  }
   const direct=target.scope?.match(/^\$\.sessions\[(\d+)\]\.([^.[\]]+)$/);
   if(direct&&target.observed==='DIRECT requires artifact'){
    const session=Number(direct[1]),activity_key=direct[2];
    const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
    const activity=prior?.sessions?.find(s=>s.session_number===session)?.activities?.find(a=>a.activity_key===activity_key);
    const authorized=ctx.blueprint?.session_progression?.find(s=>s.session_number===session)?.expected_output_artifact_ids||[];
    return {...target,session,activity_key,contribution_mode:'DIRECT',field:'contributes_to_artifact_ids',current_artifact_ids:[...(activity?.contributes_to_artifact_ids||[])],authorized_artifact_ids:[...authorized],requirement:'direct_contribution_to_authorized_session_artifact',required:DIRECT_REPAIR_INSTRUCTION};
   }
  const worked=target.scope?.match(/^\$\.sessions\[(\d+)\]\.([^.[\]]+)\.grade_(\d+)$/);
  const cognitive=target.observed.match(/^WORKED (\S+) missing (.+)$/);
  if(worked&&cognitive){
   const missing_requirements=[...new Set(cognitive[2].split(',').map(x=>x.trim()).filter(Boolean))];
   const p=ctx.sources?.curriculum?.pdas?.find(p=>p.pda_id===cognitive[1]&&p.grade===Number(worked[3]));
   const scope=missing_requirements.some(id=>id.startsWith('INDAGA_'))?{requirement:'indaga_source_must_address_official_pda_scope',...(typeof p?.pda_official==='string'?{official_text:p.pda_official}:{official_text_reference:{collection:'curriculum.pdas',pda_id:cognitive[1],grade:Number(worked[3]),field:'pda_official'}}),indaga_scope_instruction:INDAGA_REPAIR_SCOPE_INSTRUCTION}:{};
   const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
   const owner=prior?.sessions?.find(s=>s.session_number===Number(worked[1]))?.activities?.find(a=>a.activity_key===worked[2])?.grade_participation?.find(g=>g.grade===Number(worked[3]));
   const propone=missing_requirements.includes('PROPONE_LOCAL_ACTION')?{
    ...(typeof p?.pda_official==='string'?{pda_official:p.pda_official}:{pda_official_reference:{collection:'curriculum.pdas',pda_id:cognitive[1],grade:Number(worked[3]),field:'pda_official'}}),
    ...(typeof owner?.student_action==='string'?{original_student_action:owner.student_action}:{}),
    satisfied_requirements:p&&owner?workedSemanticMissing(p.pda_official,'').filter(id=>!workedSemanticMissing(p.pda_official,owner.student_action).includes(id)):[],
    propone_instruction:PROPONE_REPAIR_INSTRUCTION
   }:{};
   return {...target,rule_id:'WORKED_COGNITIVE_REQUIREMENTS',session:Number(worked[1]),activity_key:worked[2],grade:Number(worked[3]),pda_id:cognitive[1],status_required:'WORKED',missing_requirements,...scope,...propone,required:WORKED_REPAIR_AUDIT};
  }
  const grouping=target.scope?.match(/^\$\.sessions\[(\d+)\]\.([^.[\]]+)$/);
  if(grouping&&target.observed.startsWith('SGD-017 teacher executability missing ')&&target.observed.includes('execution.missing_resource_use')){
   const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
   const row=prior?.sessions?.[Number(grouping[1])],activity=row?.activities?.find(a=>a.activity_key===grouping[2]);
   const declared_resources=[...(activity?.resources||[])],covered_resources=(activity?.execution?.resource_use||[]).map(r=>r.resource);
   return {...target,session:row?.session_number??Number(grouping[1])+1,activity_key:grouping[2],field:'execution.resource_use',declared_resources,covered_resources,missing_resources:declared_resources.filter(r=>!covered_resources.includes(r)),requirement:'exact_declared_resource_usage',required:'execution.missing_resource_use es un diagnostico, NO un campo. Por cada missing_resources agrega una fila a execution.resource_use con resource EXACTAMENTE igual a activity.resources y use concreto, no generico, de su uso en ESTA actividad. Conserva todas las filas validas existentes. No renombres ni resumas recursos, no cambies mayusculas o espacios, no elimines recursos declarados, no crees recursos ni el campo missing_resource_use. Conserva grados, PDA, LTG, artefactos y grouping. Revalida toda la propuesta final.'};
  }
  if(grouping&&target.observed.startsWith('SGD-017 teacher executability missing ')&&target.observed.includes('execution.grouping')){
   const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
   return {...target,session:prior?.sessions?.[Number(grouping[1])]?.session_number??Number(grouping[1])+1,activity_key:grouping[2],field:'execution.grouping',requirement:'concrete_student_organization',required:'Describe una organización docente operable y reconocible para ESTA actividad final: individual, parejas, equipos, plenaria, círculo, por grado o turnos según corresponda, sin usar etiquetas vagas. Revisa TODAS las actividades finales después de modificar una; no rellenes mecánicamente.'};
  }
  const match=target.scope?.match(/^\$\.sessions\[(\d+)\]\.activities\[(\d+)\]\.functional_requirement_ids$/);
  if(match&&target.observed==='maxItems'){
   const proposal=ctx.previous_proposal??ctx.previous_authoring_proposal;
   const ids=proposal?.sessions?.[Number(match[1])]?.activities?.[Number(match[2])]?.functional_requirement_ids;
   return {...target,rule_id:'FUNCTIONAL_REQUIREMENT_IDS_MAX_ITEMS',field:'functional_requirement_ids',maximum:20,
    ...(Array.isArray(ids)?{observed_count:ids.length}:{}),
    required:'Máximo 20 elementos por actividad. Elimina duplicados y selecciona por pertinencia semántica únicamente requisitos realmente ejecutados o evidenciados por esta actividad. No copies todos los requisitos del producto final, no trunques mecánicamente y no elimines actividades ni reduzcas narrativa docente.'};
  }
  return target;
 }).map(target=>structuredLtgTarget(target,ctx));

 // P0.2: Jointly surface all independent structural defects (SGD-014, SGD-010, SGD-012, etc.)
 // alongside compile_error defects so SESSION_REPAIR never fixes one while blind to another.
 const prior=ctx.previous_proposal??ctx.previous_authoring_proposal;
 if(!triggering&&prior&&Array.isArray(prior.sessions)&&ctx.blueprint&&ctx.sources?.constraints&&ctx.sources?.curriculum){
  const jointDefects=collectStructuralSessionDefects(prior,{blueprint:ctx.blueprint,constraints:ctx.sources.constraints,curriculum:ctx.sources.curriculum,methodology:ctx.sources.methodology});
  for(const d of jointDefects){
   if(d.rule_id==='SGD-014'){
    targets.push(enrichSgd014Target({target_id:`RT-${targets.length+1}`,source:'SESSION_COMPILE',...d,required:repairRequirement('SGD-014')},ctx));
   }else if(d.rule_id==='SGD-012'&&d.defect_kind==='FUNCTIONAL_REQUIREMENT_UNCOVERED'){
    targets.push({target_id:`RT-${targets.length+1}`,source:'SESSION_COMPILE',scope:d.scope,rule_id:'SGD-012',requirement_id:d.requirement_id,authorized_sessions:d.authorized_sessions,repair_kind:'PEDAGOGICAL',observed:d.observed,required:`Vincula el requisito funcional ${d.requirement_id} en functional_requirement_ids de una actividad de las sesiones autorizadas (${d.authorized_sessions.join(', ')}) que ejecute localmente el criterio y produzca evidencia pertinente.`});
   }else if(d.rule_id==='SGD-010'&&d.defect_kind==='EXPECTED_ARTIFACT_UNCOVERED'){
    targets.push({target_id:`RT-${targets.length+1}`,source:'SESSION_COMPILE',scope:d.scope,rule_id:'SGD-010',session:d.session,artifact_id:d.artifact_id,repair_kind:'PEDAGOGICAL',observed:d.observed,required:`En sesión ${d.session}, asegura que al menos una actividad DIRECT contribuya de forma observable al artefacto esperado ${d.artifact_id}.`});
   }
  }
 }

 const deduped=mergeEnrichedRepairTargets(targets);
 return groupWorkedRepairTargets(deduped,expanded,ctx);
}

// Metadata only: reuse the validators without publishing student actions or grouping text.
export function repairFieldDiagnostics(previous,raw,normalized,source,targets){
 const activity=(proposal,t)=>proposal?.sessions?.find(s=>s.session_number===t.session)?.activities?.find(a=>a.activity_key===t.activity_key);
 return targets.filter(t=>t.field==='execution.grouping'||t.rule_id==='WORKED_COGNITIVE_REQUIREMENTS').map(t=>{
  const state=proposal=>{
   const a=activity(proposal,t);
   if(!a)return {present:false,reasons:['ACTIVITY_MISSING']};
   if(t.field==='execution.grouping'){
    const value=a.execution?.grouping;
    return {present:typeof value==='string'&&value.length>0,value_hash:hash(value??null),reasons:teacherExecutabilityMissing(a).filter(r=>r==='execution.grouping')};
   }
   const g=a.grade_participation?.find(g=>g.grade===t.grade),p=source.curriculum.pdas.find(p=>p.pda_id===t.pda_id&&p.grade===t.grade);
   const worked=g?.pda_mobilization?.some(m=>m.pda_id===t.pda_id&&m.status==='WORKED')===true;
   return {present:!!g,worked,action_hash:hash(g?.student_action??null),reasons:!p||!worked?['WORKED_REQUIRED']:workedSemanticMissing(p.pda_official,g.student_action)};
  };
  const before=state(previous),provider_after=state(raw),after=state(normalized);
  return {target_id:t.target_id,session:t.session,activity_key:t.activity_key,...(t.grade!==undefined?{grade:t.grade,pda_id:t.pda_id}:{}),field:t.field||'grade_participation.student_action',before,provider_after,after,rejection_reason:after.reasons[0]||null};
 });
}

export function validateRepairTargets(proposal,source,targets){
 const failures=[],target_diagnostics=[],targetedResourceIndexes=new Set(targets.filter(t=>t.field==='resources').map(t=>`${t.session}|${t.activity_key}|${t.resource_index}`));
 for(const t of targets){
  if(t.field==='pda_worked_coverage'){
   const p=source.curriculum?.pdas?.find(row=>row.pda_id===t.pda_id&&row.grade===t.grade&&row.pda_official===t.official_pda);
   const claims=(proposal.sessions||[]).filter(s=>t.allowed_sessions?.includes(s.session_number)).flatMap(s=>(s.activities||[]).flatMap(a=>(a.grade_participation||[]).filter(g=>g.grade===t.grade&&(g.pda_mobilization||[]).some(m=>m.pda_id===t.pda_id&&m.status==='WORKED')).map(g=>({activity:a,grade:g}))));
   const validClaims=p?claims.filter(({activity,grade})=>workedSemanticMissing(p.pda_official,grade.student_action).length===0&&typeof grade.evidence==='string'&&grade.evidence.trim()&&typeof activity.evidence==='string'&&activity.evidence.trim()):[];
   if(validClaims.length===0)failures.push(`${t.target_id}: PDA_WORKED_COVERAGE_INCOMPLETE`);
   continue;
  }
  if(t.source==='SESSION_CRITICAL_GATE'&&t.rule_id==='WORKED'){
   const diagnostic=validateWorkedCriticalTarget(proposal,source,t);target_diagnostics.push(diagnostic);
   if(!diagnostic.repair_applied_to_expected_claim)failures.push(`${t.target_id}: ${diagnostic.reason}`);
   continue;
  }
  if(t.rule_id==='SGD-014'&&Number.isInteger(t.session)&&Number.isInteger(t.grade)){
   const sRow=proposal.sessions?.find(s=>s.session_number===t.session);
   const acts=Array.isArray(sRow?.activities)?sRow.activities:[];
   const gradeRows=acts.flatMap(a=>(a.grade_participation||[]).filter(g=>g.grade===t.grade));
   const pdaById=new Map((source.curriculum?.pdas||[]).map(p=>[p.pda_id,p]));
   const bSession=source.blueprint?.session_progression?.find(s=>s.session_number===t.session);
   const expectedPdas=Array.isArray(t.required_pda_ids)&&t.required_pda_ids.length
    ?t.required_pda_ids
    :(bSession?.pda_focus||[]).filter(id=>pdaById.get(id)?.grade===t.grade);
   if(gradeRows.length===0){
    failures.push(`${t.target_id}: SGD-014_GRADE_NOT_PARTICIPATING`);
    target_diagnostics.push({target_id:t.target_id,session:t.session,grade:t.grade,reason:'SGD-014_GRADE_NOT_PARTICIPATING'});
    continue;
   }
   const concreteRow=gradeRows.some(g=>typeof g.student_action==='string'&&g.student_action.trim()&&typeof g.differentiation==='string'&&g.differentiation.trim()&&typeof g.evidence==='string'&&g.evidence.trim());
   if(!concreteRow){
    failures.push(`${t.target_id}: SGD-014_GRADE_PARTICIPATION_INCOMPLETE`);
    target_diagnostics.push({target_id:t.target_id,session:t.session,grade:t.grade,reason:'SGD-014_GRADE_PARTICIPATION_INCOMPLETE'});
    continue;
   }
   if(expectedPdas.length>0){
    const mobilized=gradeRows.filter(g=>(g.pda_mobilization||[]).some(m=>expectedPdas.includes(m.pda_id)&&['WORKED','DEVELOPING'].includes(m.status)));
    if(mobilized.length===0){
     failures.push(`${t.target_id}: SGD-014_PDA_NOT_MOBILIZED`);
     target_diagnostics.push({target_id:t.target_id,session:t.session,grade:t.grade,pda_id:expectedPdas[0],reason:'SGD-014_PDA_NOT_MOBILIZED'});
     continue;
    }
    for(const g of mobilized){
     for(const m of g.pda_mobilization||[]){
      if(m.status==='WORKED'&&expectedPdas.includes(m.pda_id)){
       const p=pdaById.get(m.pda_id);
       const missing=p?workedSemanticMissing(p.pda_official,g.student_action):['OFFICIAL_PDA_MISSING'];
       if(missing.length){
        failures.push(`${t.target_id}: SGD-014_WORKED_SIGNALS_MISSING:${missing.join(',')}`);
        target_diagnostics.push({target_id:t.target_id,session:t.session,grade:t.grade,pda_id:m.pda_id,reason:missing[0]});
       }
      }
     }
    }
   }
   continue;
  }
  if(t.rule_id!=='WORKED_COGNITIVE_REQUIREMENTS'&&t.field!=='execution.grouping'&&t.field!=='execution.resource_use'&&t.field!=='resources'&&t.field!=='contributes_to_artifact_ids')continue;
  const a=proposal.sessions?.find(s=>s.session_number===t.session)?.activities?.find(a=>a.activity_key===t.activity_key);
  if(!a){failures.push(`${t.target_id}: activity missing`);continue;}
  if(t.field==='contributes_to_artifact_ids'){
   const authorized=source.blueprint.session_progression.find(s=>s.session_number===t.session)?.expected_output_artifact_ids||[];
   for(const reason of directArtifactErrors(a,authorized))failures.push(`${t.target_id}: ${reason}`);
   // A pedagogically valid authored reclassification remains subject to the full authority.
   if(a.contribution_mode!=='DIRECT')validateSessionGraphAuthoring(proposal,source);
  }else if(t.field==='resources'){
   const chosen=a.resources?.[t.resource_index];
   if(!t.allowed_resources?.includes(chosen)||!t.equivalent_resources?.includes(chosen))failures.push(`${t.target_id}: RESOURCE_NOT_AUTHORIZED_OR_NOT_EQUIVALENT`);
   if(chosen===t.invalid_resource||a.resources?.length!==t.original_resources?.length||t.original_resources.some((resource,i)=>i!==t.resource_index&&a.resources?.[i]!==resource&&!targetedResourceIndexes.has(`${t.session}|${t.activity_key}|${i}`)))failures.push(`${t.target_id}: UNRELATED_RESOURCE_CHANGED`);
   for(const row of t.resource_use_rows||[]){const current=a.execution?.resource_use?.[row.index];if(!current||current.resource!==chosen||current.use!==row.use)failures.push(`${t.target_id}: RESOURCE_USE_NOT_PRESERVED`);}
   const reasons=teacherExecutabilityMissing(a).filter(reason=>reason.includes('resource_use'));
   if(reasons.length)failures.push(`${t.target_id}: SGD-017 ${reasons.join(',')}`);
  }else if(t.field==='execution.resource_use'){
   const reasons=teacherExecutabilityMissing(a).filter(reason=>reason.includes('resource_use'));
   // Resource deletion is not a repair of the reported correspondence defect.
   if(t.declared_resources.some(r=>!a.resources.includes(r)))reasons.push('DECLARED_RESOURCE_REMOVED');
   if(reasons.length){
    failures.push(`${t.target_id}: SGD-017 ${reasons.join(',')}`);
    const missing_resources_count=a.resources.filter(r=>!a.execution?.resource_use?.some(row=>row.resource===r)).length;
    for(const reason of reasons)target_diagnostics.push({target_id:t.target_id,session:t.session,activity_key:t.activity_key,field:t.field,missing_resources_count,reason});
   }
  }else if(t.field==='execution.grouping'){
   if(teacherExecutabilityMissing(a).some(x=>x.includes('grouping')))failures.push(`${t.target_id}: SGD-017 execution.grouping`);
  }else{
   const g=a.grade_participation?.find(g=>g.grade===t.grade);
   const p=source.curriculum.pdas.find(p=>p.pda_id===t.pda_id&&p.grade===t.grade);
   if(!p||!g?.pda_mobilization?.some(m=>m.pda_id===t.pda_id&&m.status==='WORKED'))failures.push(`${t.target_id}: WORKED required`);
   else {const missing=workedSemanticMissing(p.pda_official,g.student_action);if(missing.length){failures.push(`${t.target_id}: ${missing.join(',')}`);for(const reason of missing)target_diagnostics.push({target_id:t.target_id,session:t.session,activity_key:t.activity_key,grade:t.grade,pda_id:t.pda_id,reason});}}
  }
 }
 if(failures.length){const e=Error(`SESSION_GRAPH_REPAIR_TARGET: ${failures.join('; ')}`);e.code='SESSION_GRAPH_AUTHORING_INVALID';e.repair_target_diagnostics=target_diagnostics;throw e;}
 return true;
}

export function createSessionGraphDrivers({endpoint,token,identity='multiplan-blueprint-shadow-test-v1',model=SESSION_PROVIDER_MODEL,durableEvidence=true,pollIntervalMs=3000,maxPolls=90,fetchImpl=fetch,sleep=sleepDefault,authenticatedTransport=false}={}){
 assertConfig({endpoint,token,identity,model,authenticatedTransport,fetchImpl});let logicalCalls=0;
 fetchImpl=durableOperationFetch(fetchImpl);
 async function call(task,{system,prompt,input,response_schema,input_hash=null}){
  prompt=projectSessionPrompt(prompt,task);
  const logical_call=++logicalCalls;
  for(let attempt=1;attempt<=2;attempt++){
   const request_id=await reserveProviderOperation(durableEvidence?`sessiongraph-${task.toLowerCase()}-${randomUUID()}`:null,{task,prompt_version:SHADOW_PROMPT_VERSION,model,system,prompt,input,response_schema,input_hash},{GENERATE:'SESSION_AUTHORING',REPAIR:'SESSION_REPAIR',REVIEW:'SESSION_REVIEW'}[task],SESSION_PROVIDER_VERSION,{definitiveRetry:attempt>1});
   const body={task,prompt_version:SHADOW_PROMPT_VERSION,model,system,prompt,input,response_schema,input_hash,...(request_id?{request_id}:{})};
   const trace=createSessionTransportTrace({task,request_id,attempt,logical_call,blueprint_id:prompt?.blueprint?.blueprint_id??input?.blueprint?.blueprint_id});
   try{
   trace.start();
   const response=await fetchImpl(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,'x-shadow-identity':identity},body:JSON.stringify(body),signal:AbortSignal.timeout(210000)});
   trace.response(response);trace.step('RESPONSE_JSON');
   let payload=await response.json();
   trace.step('POSTPROCESS');
   if(response.status!==202||!request_id)trace.final(payload);
   if(response.status===202&&request_id){
    if(payload?.request_id!==request_id)throw Error('SESSION_PROVIDER_DURABLE_REQUEST_ID_MISMATCH');
    let saved=null;
    const recoverRead=createDurableReadRecovery({maxPolls,intervalMs:pollIntervalMs,timeoutMs:20000});
    for(let i=0;i<maxPolls;i++){
     trace.step('WAIT');
     await sleep(pollIntervalMs);
     trace.start(i);
     let pollHttpStatus=null;
     try{
     const poll=await fetchImpl(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,'x-shadow-identity':identity},body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'}),signal:AbortSignal.timeout(20000)});
     pollHttpStatus=poll.status;
     trace.response(poll);trace.step('POSTPROCESS');
     if(poll.status===202)continue;
     if(!poll.ok){trace.step('RESPONSE_JSON');const failure=await poll.json().catch(()=>({code:'SESSION_PROVIDER_POLL_FAILED'}));trace.step('POSTPROCESS');throw providerError(failure,poll.status);}
     trace.step('RESPONSE_JSON');saved=await poll.json();trace.step('POSTPROCESS');break;
     }catch(error){if((pollHttpStatus===null||(pollHttpStatus>=200&&pollHttpStatus<300))&&recoverRead(error,i)){trace.error(error);continue;}throw error;}
    }
    if(!saved)throw Error('SESSION_PROVIDER_DURABLE_RESULT_PENDING');
    trace.final(saved,true);
    if(!(saved.http_status>=200&&saved.http_status<300)){
     const reason=temporaryProviderReason(saved.body,saved.http_status);
     if(attempt===1&&reason){
      try{console.error('[SESSION_PROVIDER_RETRY]',{task,attempt:2,reason,provider_status:Number.isInteger(saved.body?.provider_status)?saved.body.provider_status:null});}catch{} // Diagnostics must not cancel the authorized retry.
      await sleep(8200);
      continue;
     }
     throw providerError(saved.body,saved.http_status);
    }
    payload=saved.body;
   }else if(!response.ok)throw providerError(payload,response.status);
   return {payload,request_id,logical_call};
   }catch(error){trace.error(error);throw error;}
  }
 }
 const sessionAuthor=async ctx=>{const source=sessionSource(ctx),guardrails=authoringGuardrails(ctx);
 const matrix=guardrails.ltg_session_eligibility,wire=ltgAuthoringWire(providerAuthoringShapeSchema(source),matrix);
 if(wire.authority){
  guardrails.ltg_decision_authority=wire.authority;
  delete guardrails.ltg_session_eligibility;
  delete guardrails.ltg_session_eligibility_instruction;
 }
 const {payload,request_id}=await call('GENERATE',{system:'Eres un diseñador experto de secuencias didácticas multigrado de la Nueva Escuela Mexicana. El ProjectBlueprint aprobado es inmutable. Tu autoridad termina en la microarquitectura de actividades. Respeta estrictamente scalar_text_policy: los campos de texto escalares nunca se convierten en objetos ni arreglos. Aplica dependency_policy de forma mecánica: conserva sólo dependencias verificables del Blueprint. Para LTG sigue exclusivamente ltg_decision_authority. Aplica pda_status_policy de forma mecánica: TODA movilización empieza como DEVELOPING y sólo puede ascender a WORKED si la misma student_action satisface todos los required_local_signals del PDA (para INDAGA: en la misma cláusula de consulta/observación antes de la primera coma o punto nombra explícitamente los términos literales del objeto oficial del PDA —nunca un sinónimo genérico— + comparación/contraste explícito + registro trazable en cuaderno/ficha; para PROPONE: formulación concreta de propuestas o alternativas de solución; para EXPLICA: explicación explícita); nunca heredes componentes desde otra actividad, y asegúrate de que CADA UNO de los grados y PDA de worked_coverage_policy.selected_pdas tenga al menos una fila WORKED completa en su grado y sesión autorizada (no dejes ningún grado sólo con DEVELOPING). Aplica SGD-014 en CADA sesión: todos los grados activos deben participar y todo grado que tenga un PDA propio dentro del pda_focus de esa sesión DEBE movilizarlo en al menos una actividad de esa sesión (nunca pda_mobilization: []). Antes de devolver el JSON realiza una verificación completa de grado→PDA, estados WORKED/DEVELOPING, requisitos funcionales, DIRECT/COMPLEMENTARY, operaciones metodológicas, dependencias, row_id LTG por sesión y presupuesto; no cambies el Blueprint para hacer que la propuesta pase.',prompt:{provider_version:SESSION_PROVIDER_VERSION,authoring_version:'SESSION_GRAPH_AUTHORING_V1',instruction:SESSION_GRAPH_AUTHORING_INSTRUCTION,...guardrails,approved_blueprint_hash:ctx.approval.approved_blueprint_hash,blueprint:ctx.blueprint,constraints:ctx.sources.constraints,curriculum:ctx.sources.curriculum,methodology:ctx.sources.methodology},input:sourcesOnly(ctx),response_schema:wire.schema,input_hash:hash({blueprint:ctx.blueprint,approval:ctx.approval,sources:ctx.sources})});const proposal=assembleAuthoredLtg(outputFromPayload(payload),matrix);return {proposal,ltg_eligibility_diagnostics:ltgEligibilityDiagnostics(proposal,source,matrix),provider:{request_id,model,finish_reason:payload.finish_reason||null,usage:payload.usage||payload.usageMetadata||null}};};
 const sessionRepair=async ctx=>{const source=sessionSource(ctx),reasons=ctx.triggering_rules||[ctx.compile_error].filter(Boolean),guardrails=authoringGuardrails(ctx),mechanical=applyDeterministicMechanicalRepairs(ctx.previous_proposal,source),repair_targets=repairTargetsFromContext({...ctx,previous_proposal:mechanical.proposal,ltg_session_eligibility:guardrails.ltg_session_eligibility}),mechanical_repair_targets=repair_targets.filter(t=>t.repair_kind==='MECHANICAL'),pedagogical_repair_targets=repair_targets.filter(t=>t.repair_kind!=='MECHANICAL'),surgical_scope=ctx.surgical_repair===true||Array.isArray(ctx.repair_session_numbers)?computeSurgicalRepairScope(ctx.previous_proposal,repair_targets,source):null,contribution_preflight=contributionRepairPreflight(ctx);const ltgLocked=lockedLtgRepair(repair_targets,guardrails.ltg_session_eligibility);if(ltgLocked)guardrails.ltg_decision_authority={...guardrails.ltg_decision_authority,provider_rows:[],instruction:LOCKED_LTG_REPAIR_INSTRUCTION};const session_repair_trace=startRepairTrace();emitRepairTrace(session_repair_trace,'before',{proposal:ctx.previous_proposal,source,targets:repair_targets});
 // Structural inventory must reflect the repaired draft, including any newly covered artifact.
 if(mechanical.applied_repairs.length&&repair_targets.length&&repair_targets.every(t=>classifyRepairKind(t)==='MECHANICAL')){
  const proposal=normalizeSessionGraphAuthoring(mechanical.proposal,source,ctx.previous_proposal);
  validateRepairTargets(proposal,source,repair_targets);
  validateDirectRepair(proposal,source);
  validateSessionGraphAuthoring(proposal,source);
  return {proposal,mechanical_repairs_applied:mechanical.applied_repairs,provider:null};
 }
 const patch=surgicalWire({...ctx,previous_proposal:mechanical.proposal},source,repair_targets,surgical_scope,guardrails,repairShape(source));
 const {payload,request_id}=await call('REPAIR',patch?{
  system:'Repara solo los campos autorizados del SessionGraph. El Blueprint y las demás decisiones son inmutables. Devuelve cambios locales, nunca la propuesta completa.',
  prompt:patch.prompt,response_schema:patch.response_schema,
  input:{constraints:source.constraints,curriculum:{pdas:patch.prompt.pdas,snapshot_hash:source.curriculum.snapshot_hash},methodology:source.methodology,approved_blueprint_hash:ctx.approval.approved_blueprint_hash},
  input_hash:hash({previous:ctx.previous_proposal,source,patch:JSON.parse(JSON.stringify(patch.prompt))})
 }:{system:'Eres un arquitecto pedagógico de SessionGraph. Repara sólo la microarquitectura de actividades. No cambies ni reinterpretes el ProjectBlueprint aprobado. La reparación es quirúrgica: corrige exclusivamente las sesiones, actividades y participaciones de grado señaladas en repair_targets y conserva intacto todo el contenido previamente aprobado. Cada elemento de pedagogical_repair_targets y mechanical_repair_targets es bloqueante: no devuelvas PROPOSAL mientras alguno siga sin resolver. Respeta estrictamente scalar_text_policy: los campos de texto escalares nunca se convierten en objetos ni arreglos. Aplica dependency_policy después de cualquier cambio: conserva sólo dependencias verificables del Blueprint. Reaplica pda_status_policy desde cero: DEVELOPING es el estado predeterminado y WORKED sólo puede conservarse cuando la misma student_action satisface todos los required_local_signals sin heredar componentes (para INDAGA, en la misma cláusula de consulta/observación antes de la primera coma o punto nombra los términos literales del objeto oficial del PDA, nunca un sinónimo genérico).',prompt:{provider_version:SESSION_PROVIDER_VERSION,authoring_version:'SESSION_GRAPH_AUTHORING_V1',instruction:SESSION_GRAPH_AUTHORING_INSTRUCTION,...guardrails,contribution_preflight,ltg_repair_authority:{mode:ltgLocked?'LOCKED':'SESSION_ROWS',instruction:ltgLocked?LOCKED_LTG_REPAIR_INSTRUCTION:guardrails.ltg_decision_authority.instruction},repair_protocol:{status_values:['PROPOSAL','BLUEPRINT_REVISION_REQUIRED'],rule:'Usa PROPOSAL si puedes corregir la microarquitectura sin cambiar el Blueprint. Usa BLUEPRINT_REVISION_REQUIRED únicamente si existe una contradicción concreta entre el Blueprint aprobado y las restricciones autorizadas que impide construir un SessionGraph válido. En ese caso explica la contradicción en reason y devuelve previous_proposal sin cambios en proposal; no revises el Blueprint.'},repair_completion_contract:{rule:'Cada repair_target es un criterio bloqueante independiente. Antes de devolver PROPOSAL recorre repair_targets en orden y comprueba contra el JSON final que cada observed ya cumple required. No omitas un target por haber corregido otro. Después verifica SGD-009 en todas las sesiones según dependency_policy. Respeta worked_coverage_policy. Sólo una movilización parcial que no sea un target que deba conservarse puede pasar a DEVELOPING si otra actividad válida conserva la cobertura integral del mismo PDA y grado. Si SGD-010 exige consumidor, conserva COMPLEMENTARY sólo cuando exista después un consumidor real por input_refs.'},repair_instruction:'Corrige TODOS los repair_targets reportados sin cambiar decisiones aprobadas. No trates un error compuesto como una sola observación: cada RT-* debe quedar resuelto de forma independiente antes de devolver PROPOSAL. Comprueba solo las dependencias de las actividades modificadas. Atiende por separado mechanical_repair_targets y pedagogical_repair_targets sin mezclar cambios mecánicos con reescrituras pedagógicas innecesarias. Conserva sin cambios las sesiones, actividades y grados no listados en surgical_repair_scope. Aplica primero scalar_text_policy: student_action, differentiation, evidence, common_student_action, teacher_role, output, contribution_rationale y cada assessment_criteria individual deben permanecer como cadenas JSON escalares; nunca los conviertas en objetos ni arreglos, aunque necesites expresar varios pasos. Si cambias una actividad por SGD-010, verifica sus productores y consumidores con dependency_policy. Luego aplica pda_grade_policy: cada grado sólo puede movilizar sus allowed_pda_ids; elimina cualquier PDA de otro grado. Para cada SGD-014 reportado, moviliza el PDA propio indicado en required_pda_ids en la sesión y grado exactos con student_action, differentiation y evidence auténticos (sin inventar WORKED ni copiar otros grados). Usa exclusivamente los estados WORKED y DEVELOPING. REINICIA el juicio de cada movilización desde DEVELOPING; sólo conserva o asigna WORKED si la student_action de ESA MISMA actividad contiene TODOS los required_local_signals del worked_pda_policy. Si fuente/consulta, procesamiento/contraste o registro ocurrieron antes y ahora sólo se presenta o explica, esa fila es DEVELOPING. Si explicar y proponer están repartidos entre actividades, ambas filas son DEVELOPING. Nunca inventes pasos artificiales sólo para obtener WORKED. Durante REPAIR, resuelve primero los targets del PDA y grado afectados. Conserva las acciones válidas. Completa el trabajo íntegro del PDA con acciones y evidencias ejecutables donde el Blueprint lo permite, o usa BLUEPRINT_REVISION_REQUIRED si es incompatible. Audita las filas WORKED afectadas contra el PDA oficial completo y worked_pda_policy. Si falta PROPONE_LOCAL_ACTION, EXPLICA_LOCAL_ACTION, INDAGA_SOURCE_OR_OBSERVATION, INDAGA_PROCESS_OR_CONTRAST, INDAGA_TRACEABLE_RECORD, INDAGA_OFFICIAL_SCOPE o SHARE_OR_COMMUNICATE_PURPOSE, aclara o completa la acción y evidencia real en el alcance permitido. Sólo cambia una fila parcial a DEVELOPING bajo repair_completion_contract y worked_coverage_policy. No fabriques una propuesta, explicación, fuente, contraste, registro o socialización únicamente para mantener WORKED. Una propuesta válida debe ser una acción ejecutada de proponer, sugerir, formular, plantear o acordar un acuerdo concreto; expresiones de intención o finalidad no cuentan. Una indagación WORKED debe conservar localmente fuente u observación dirigida al objeto oficial del PDA, procesamiento o contraste, registro trazable y la comunicación exigida. Después de corregir el disparador, vuelve a revisar cada WORKED de todos los grados; verifica las obligaciones aprobadas, los targets que requieren conservar WORKED y la cobertura integral restante por PDA y grado. Revisa cada methodology_operation contra methodology_operation_policy: required debe ejecutarse y not_enough no basta. Para RECONOCIMIENTO no basta escribir que el alumnado revisa o reconoce dibujos, textos, piezas o materiales: la acción debe identificar de forma observable qué hallazgo, relación, dificultad, criterio, diferencia, avance, ajuste, necesidad, resultado, cambio, pendiente, falta, mejora o aspecto de calidad está reconociendo, revisando, comparando o detectando. Si la actividad no contiene auténticamente ese objeto de revisión, mueve RECONOCIMIENTO a otra actividad de la misma sesión que sí lo ejecute; no inventes una frase artificial sólo para satisfacer la etiqueta. Revisa uno por uno todos los functional_requirement_ids y elimina o mueve cualquier vínculo cuya misma actividad no ejecute el criterio y produzca evidencia; selection_criteria no se asigna a mera identificación, pieces no se asigna a consulta previa, at_least_two_viable_spaces_or_audiences exige uso real de dos espacios, circulation_evidence exige circulación ya registrada, mediation exige interacción explicativa real y relocation_or_reinstallation exige reinstalación real. Aplica DIRECT sólo a producto observable y COMPLEMENTARY sin artefacto con consumidor posterior. Una actividad COMPLEMENTARY puede cerrar una sesión cuando su resultado es usado por una sesión posterior autorizada. Si una actividad terminal quedó COMPLEMENTARY, vincúlala al consumidor posterior autorizado, reordénala antes de un consumidor real o usa DIRECT únicamente cuando su output sea realmente parte de un artefacto esperado ya autorizado por el Blueprint; nunca inventes un artifact_id para hacerla pasar. Verifica presupuesto, recursos, apoyos, operaciones y dependencias. Conserva problema, pregunta guía, metodología, PDA, producto, etapas, artefactos, progresión, LTG y presupuesto del ProjectBlueprint. No añadas frases para aparentar PASS ni modifiques decisiones que ya cumplen.',curricular_preservation:'Al corregir targets locales preserva todos los grados activos ya presentes y la cobertura curricular valida no relacionada con el target. No vacies pda_mobilization de otros grados, no sustituyas un PDA propio por uno ajeno ni elimines movilizaciones validas al reorganizar. Puedes mover una movilizacion entre actividades de la MISMA sesion si sigue siendo pedagogicamente valida, renombrar y reorganizar actividades manteniendo cobertura global. Un grado sin PDA focalizado puede participar transversalmente sin movilizacion; un grado con PDA focalizado debe conservar al menos una movilizacion valida en la sesion. La propuesta final normalizada se comprobara con el compilador global antes de aceptar REPAIRED.',direct_repair_audit:DIRECT_REPAIR_INSTRUCTION,worked_repair_audit:WORKED_REPAIR_AUDIT,indaga_repair_scope:INDAGA_REPAIR_SCOPE_INSTRUCTION,repair_targets,mechanical_repair_targets,pedagogical_repair_targets,...(surgical_scope?{surgical_repair_scope:{affected_sessions:surgical_scope.affected_sessions,locked_sessions:surgical_scope.locked_sessions,locked_activities:surgical_scope.locked_activities,locked_grade_rows:surgical_scope.locked_grade_rows}}:{}),repair_session_numbers:ctx.repair_session_numbers,triggering_rules:reasons,previous_proposal:ctx.previous_proposal,approved_blueprint_hash:ctx.approval.approved_blueprint_hash,blueprint:ctx.blueprint,constraints:ctx.sources.constraints,curriculum:ctx.sources.curriculum,methodology:ctx.sources.methodology},input:{...sourcesOnly(ctx),blueprint:ctx.blueprint},response_schema:ltgLocked?lockedLtgRepairSchema(repairShape(source)):repairShape(source,guardrails.ltg_decision_authority.provider_rows.map(r=>r.row_id)),input_hash:hash({blueprint:ctx.blueprint,previous_proposal:ctx.previous_proposal,reasons,repair_targets,contribution_preflight})});const repaired={...outputFromPayload(payload)};if(repaired.status==='BLUEPRINT_REVISION_REQUIRED'){if(typeof repaired.reason!=='string'||!repaired.reason.trim())throw Error('SESSION_PROVIDER_REVISION_REASON_REQUIRED');return {status:'BLUEPRINT_REVISION_REQUIRED',reason:repaired.reason,provider:{request_id,model,finish_reason:payload.finish_reason||null,usage:payload.usage||payload.usageMetadata||null}};}if(repaired.status!=='PROPOSAL')throw Error('SESSION_PROVIDER_REPAIR_STATUS_INVALID');
 if(patch)repaired.proposal=patch.apply(repaired);
 emitRepairTrace(session_repair_trace,'provider_proposal',{proposal:repaired.proposal,previous:ctx.previous_proposal,source});if(!patch)repaired.proposal=ltgLocked?preserveLockedLtgRepair(repaired.proposal,ctx.previous_proposal):assembleLtgDecisions(repaired.proposal,guardrails.ltg_session_eligibility,{repair:true});repaired.proposal=preserveUnaffectedSessions(ctx.previous_proposal,repaired.proposal,ctx.repair_session_numbers);if(surgical_scope&&!surgical_scope.global_scope){repaired.proposal=mergeSurgicalRepairProposal(ctx.previous_proposal,repaired.proposal,surgical_scope);}const mechanicalResult=applyDeterministicMechanicalRepairs(repaired.proposal,source);repaired.proposal=mechanicalResult.proposal;const ltg_eligibility_diagnostics=ltgEligibilityDiagnostics(repaired.proposal,source,guardrails.ltg_session_eligibility);const normalizedProposal=normalizeSessionGraphAuthoring(repaired.proposal,source,ctx.previous_proposal);emitRepairTrace(session_repair_trace,'normalized_proposal',{proposal:normalizedProposal,previous:repaired.proposal,source});const ltg_repair_diagnostics=ltgRepairDiagnostics(repaired.proposal,normalizedProposal,source,repair_targets);const worked_critical_repair_diagnostics=repair_targets.filter(t=>t.source==='SESSION_CRITICAL_GATE'&&t.rule_id==='WORKED').map(t=>validateWorkedCriticalTarget(normalizedProposal,source,t));const direct_repair_diagnostics=directRepairDiagnostics(repaired.proposal,normalizedProposal,source.blueprint);let preservation_receipt=null;try{if(ltgLocked)assertLockedLtgPreserved(normalizedProposal,ctx.previous_proposal);if(surgical_scope&&!surgical_scope.global_scope){preservation_receipt=assertApprovedContentPreserved(ctx.previous_proposal,normalizedProposal,surgical_scope,source);}validateRepairTargets(normalizedProposal,source,repair_targets);validateDirectRepair(normalizedProposal,source);validateSessionGraphAuthoring(normalizedProposal,source);}catch(e){emitRepairTrace(session_repair_trace,'global_validation',{notReached:true});e.repair_field_diagnostics=repairFieldDiagnostics(ctx.previous_proposal,repaired.proposal,normalizedProposal,source,repair_targets);e.ltg_eligibility_diagnostics=ltg_eligibility_diagnostics;e.worked_critical_repair_diagnostics=worked_critical_repair_diagnostics;e.direct_repair_diagnostics=direct_repair_diagnostics;e.ltg_repair_diagnostics=ltg_repair_diagnostics;e.repair_local_validation={provider_responded:true,proposal_normalized:true,rejected_at:String(e.message).startsWith('SESSION_GRAPH_REPAIR_TARGET:')?'validateRepairTargets':String(e.message).startsWith('APPROVED_CONTENT_MUTATED:')?'assertApprovedContentPreserved':'validateSessionGraphAuthoring'};throw e;}return {proposal:normalizedProposal,session_repair_trace,ltg_eligibility_diagnostics,worked_critical_repair_diagnostics,direct_repair_diagnostics,ltg_repair_diagnostics,preservation_receipt,mechanical_repairs_applied:mechanicalResult.applied_repairs,provider:{request_id,model,finish_reason:payload.finish_reason||null,usage:payload.usage||payload.usageMetadata||null}};};
 const sessionReview=async({input,request})=>{const {payload,request_id}=await call('REVIEW',{system:'Eres un revisor pedagógico independiente, literal y estricto. Evalúa el SessionGraph contra el ProjectBlueprint aprobado. No repares ni reescribas.',prompt:{provider_version:SESSION_PROVIDER_VERSION,instruction:SESSION_GRAPH_REVIEW_INSTRUCTION,...request},input:{constraints:input.constraints,curriculum:input.curriculum,methodology:input.methodology,blueprint:input.blueprint,graph:input.graph},response_schema:REVIEW_SHAPE,input_hash:request.input_hash});return {semantic:outputFromPayload(payload),provider:{request_id,model,finish_reason:payload.finish_reason||null,usage:payload.usage||payload.usageMetadata||null}};};
 const sessionCriticalReview=async({input,request})=>{const {payload,request_id}=await call('REVIEW',{system:'Eres un auditor semántico literal y adversarial. Evalúa cada claim localmente. No repares, no infieras acciones ausentes y no compenses un vínculo falso con otra actividad.',prompt:{provider_version:SESSION_PROVIDER_VERSION,...request},input:{constraints:input.constraints,curriculum:input.curriculum,methodology:input.methodology,blueprint:input.blueprint,graph:input.graph},response_schema:criticalAuditResponseShape,input_hash:request.input_hash});return {audit:outputFromPayload(payload),provider:{request_id,model,finish_reason:payload.finish_reason||null,usage:payload.usage||payload.usageMetadata||null}};};
 return Object.freeze({sessionAuthor,sessionRepair,sessionReview,sessionCriticalReview,diagnostics:()=>({provider_version:SESSION_PROVIDER_VERSION,model,logical_calls:logicalCalls,durable_evidence:durableEvidence})});
}
