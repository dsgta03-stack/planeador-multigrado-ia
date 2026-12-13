import {laterSessionConsumers,SESSION_DEPENDENCY_POLICY} from '../session-graph-v1/session-dependencies.mjs';
import {deepFreeze} from '../project-blueprint-v1/contracts.mjs';
import {complementaryConsumerMissing,validateSessionGraphAuthoring,directArtifactErrors} from '../session-graph-v1/authoring.mjs';

export const DIRECT_REPAIR_INSTRUCTION='DIRECT significa que el output constituye una contribucion observable a un artefacto esperado de ESA MISMA sesion. Si permanece DIRECT, contributes_to_artifact_ids debe contener al menos un authorized_artifact_id de esa sesion ya existente. No inventes artifacts ni IDs, no uses IDs de otras sesiones, no elimines vinculos validos existentes ni actividades. No cambies contribution_mode solo para pasar. Conserva las otras actividades DIRECT validas. Audita TODAS las actividades DIRECT finales despues de normalizacion: todas deben conservar al menos una referencia autorizada. El normalizador sólo completa un vínculo inicialmente vacío cuando el Blueprint autoriza exactamente un output artifact para esa sesión; si hay varios, la reparación debe escoger el ID exacto que corresponda al output real. Un ID no autorizado explícito nunca recibe ese fallback y la validación debe rechazarlo.';

export function directRepairDiagnostics(raw,normalized,blueprint){
 const known=new Set((blueprint.project_stages||[]).map(s=>s.output_artifact_id));
 return (normalized.sessions||[]).flatMap(s=>(s.activities||[]).filter(a=>a.contribution_mode==='DIRECT').map(a=>{
  const before=raw.sessions?.find(row=>row.session_number===s.session_number)?.activities?.find(row=>row.activity_key===a.activity_key)?.contributes_to_artifact_ids||[];
  const after=a.contributes_to_artifact_ids||[];
  const authorized=blueprint.session_progression.find(row=>row.session_number===s.session_number)?.expected_output_artifact_ids||[];
  const singleAuthorizedImplicitLink=!before.length&&authorized.length===1&&after.length===1&&after[0]===authorized[0];
  return {session:s.session_number,activity_key:a.activity_key,mode:a.contribution_mode,artifact_ids_before_normalization:[...before],artifact_ids_after_normalization:[...after],authorized_artifact_ids:[...authorized],status:!before.length?(singleAuthorizedImplicitLink?'LINKED_UNAMBIGUOUS':'NOT_PROVIDED'):!after.length?'ALL_FILTERED':'RETAINED',...(singleAuthorizedImplicitLink?{link_basis:'SINGLE_SESSION_AUTHORIZED_OUTPUT'}:{}),filtered_reasons:[...new Set(before.filter(id=>!authorized.includes(id)).map(id=>known.has(id)?'ARTIFACT_NOT_AUTHORIZED_FOR_SESSION':'ARTIFACT_NOT_FOUND'))]};
 }));
}

export function validateDirectRepair(proposal,source){
 const errors=(proposal.sessions||[]).flatMap(s=>{
  const authorized=source.blueprint.session_progression.find(row=>row.session_number===s.session_number)?.expected_output_artifact_ids||[];
  return (s.activities||[]).filter(a=>a.contribution_mode==='DIRECT').flatMap(a=>directArtifactErrors(a,authorized).map(reason=>`$.sessions[${s.session_number}].${a.activity_key}: ${reason}`));
 });
 if(errors.length){const e=Error(`SESSION_GRAPH_REPAIR_TARGET: ${errors.join('; ')}`);e.code='SESSION_GRAPH_AUTHORING_INVALID';throw e;}
 return true;
}

// This is a structural witness, never a pedagogical transformation. In
// particular, a permitted artifact ID is not proof of an authentic DIRECT.
export function contributionRepairPreflight({previous_proposal,blueprint}){
 const progression=blueprint.session_progression||[];
 const sessions=(previous_proposal?.sessions||[]).map(session=>{
  const approved=progression.find(row=>row.session_number===session.session_number);
  const activities=Array.isArray(session.activities)?session.activities:[];
  return {
   session_number:session.session_number,
   allowed_input_artifact_ids:[...(approved?.input_artifact_ids||[])],
   allowed_output_artifact_ids:[...(approved?.expected_output_artifact_ids||[])],
   expected_partial_product:approved?.expected_partial_product??null,
   authorized_artifacts:(blueprint.project_stages||[]).filter(stage=>approved?.expected_output_artifact_ids?.includes(stage.output_artifact_id)),
   activities:activities.map((activity,index)=>({
    activity_key:activity.activity_key,
    position:index+1,
    last_in_session:index===activities.length-1,
    contribution_mode:activity.contribution_mode,
    output:activity.output,
    evidence:activity.evidence,
    contributes_to_artifact_ids:[...(activity.contributes_to_artifact_ids||[])],
    later_same_session_consumers:activities.slice(index+1)
     .filter(next=>next.input_refs?.includes(activity.activity_key))
     .map(next=>next.activity_key),
    later_linked_session_consumers:laterSessionConsumers(previous_proposal.sessions,progression,session.session_number,activity.activity_key),
    orphan_complementary:complementaryConsumerMissing(activities,index,{sessions:previous_proposal.sessions,progression,sessionNumber:session.session_number})
   }))
  };
 });
 return deepFreeze(structuredClone({
  version:'SESSION_CONTRIBUTION_REPAIR_PREFLIGHT_V1',
  rule:'Esta tabla describe previous_proposal. Resuelve cada orphan_complementary y vuelve a comprobar la propuesta final. No conviertas automáticamente a DIRECT. El consumidor debe usar el resultado. Conserva decisiones aprobadas, PDA, artefactos y presupuestos. Los Gates y SGS-005 siguen siendo obligatorios. '+SESSION_DEPENDENCY_POLICY,
  sessions
 }));
}

export function preserveUnaffectedSessions(previous,repaired,sessionNumbers){
 if(!sessionNumbers?.length)return repaired;
 if(!Array.isArray(repaired?.sessions))throw Error('SESSION_REPAIR_SCOPED_PROPOSAL_REQUIRED');
 const changed=new Map();
 for(const row of repaired.sessions){
  if(changed.has(row.session_number))throw Error('SESSION_REPAIR_DUPLICATE_SESSION');
  changed.set(row.session_number,row);
 }
 if(sessionNumbers.some(number=>!changed.has(number)))throw Error('SESSION_REPAIR_TARGET_SESSION_MISSING');
 const targets=new Set(sessionNumbers);
 return {...previous,sessions:previous.sessions.map(row=>targets.has(row.session_number)?changed.get(row.session_number):row)};
}

export function validateContributionRepair(proposal,source){
 // Authoritative certified preflight, including SGD-010. Do not normalize,
 // relabel DIRECT, reorder, invent edges, or infer artifact links here.
 validateSessionGraphAuthoring(proposal,source);
 return proposal;
}
