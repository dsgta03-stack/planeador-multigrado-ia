/**
 * P0.4 — Strict Separation of Mechanical vs Pedagogical Session Repairs.
 *
 * Mechanical repairs are ONLY deterministic, zero-invention canonicalizations
 * (case/accent/whitespace alignment of authorized resource literals, deduplication
 * of already-authorized functional requirement IDs, unambiguous single-artifact
 * DIRECT binding).
 *
 * Pedagogical repairs (SGD-014 PDA mobilization/participation, WORKED claims,
 * missing unauthored resource_use prose, COMPLEMENTARY consumers, semantic gates)
 * are NEVER invented mechanically.
 */

import {resourceLiteralKey} from '../session-graph-v1/authoring.mjs';

const STRICTLY_PEDAGOGICAL_RULES=new Set([
 'SGD-014',
 'WORKED_COGNITIVE_REQUIREMENTS',
 'WORKED',
 'PDA_WORKED_COVERAGE',
 'PDA_OUTSIDE_SESSION_GRADE',
 'RECONOCIMIENTO_LOCAL_ACTION',
 'PROPONE_LOCAL_ACTION',
 'EXPLICA_LOCAL_ACTION',
 'INDAGA_SOURCE_OR_OBSERVATION',
 'INDAGA_PROCESS_OR_CONTRAST',
 'INDAGA_TRACEABLE_RECORD',
 'INDAGA_OFFICIAL_SCOPE',
 'SHARE_OR_COMMUNICATE_PURPOSE',
 'SGD-009',
 'SGD-011',
 'SGD-012',
 'SGD-013'
]);

/**
 * Classifies a repair target as MECHANICAL vs PEDAGOGICAL.
 * Only targets that are purely literal/formatting/unambiguous-binding defects
 * qualify as MECHANICAL; all curricular/didactic targets are PEDAGOGICAL.
 */
export function classifyRepairKind(target){
 if(!target||typeof target!=='object')return 'PEDAGOGICAL';
 if(STRICTLY_PEDAGOGICAL_RULES.has(target.rule_id))return 'PEDAGOGICAL';
 if(target.source==='SESSION_CRITICAL_GATE'||target.source==='SESSION_GATE')return 'PEDAGOGICAL';
 if(target.repair_kind==='MECHANICAL')return 'MECHANICAL';
 if(target.rule_id==='AUTHORIZED_RESOURCE_ENUM'&&Array.isArray(target.equivalent_resources)&&target.equivalent_resources.length===1)return 'MECHANICAL';
 if(target.rule_id==='FUNCTIONAL_REQUIREMENT_IDS_MAX_ITEMS')return 'MECHANICAL';
 if(target.field==='contributes_to_artifact_ids'&&target.observed==='DIRECT requires artifact'&&Array.isArray(target.authorized_artifact_ids)&&target.authorized_artifact_ids.length===1)return 'MECHANICAL';
 return 'PEDAGOGICAL';
}

/**
 * Applies strictly bounded, zero-invention deterministic mechanical canonicalizations
 * to a cloned proposal. Never creates or alters student_action, pda_mobilization,
 * differentiation, evidence, or resource_use explanations.
 */
export function applyDeterministicMechanicalRepairs(proposal,source){
 const copy=structuredClone(proposal);
 const applied=[];
 if(!copy||!Array.isArray(copy.sessions)||!source?.blueprint||!source?.constraints)return {proposal:copy,applied_repairs:applied};

 const allowedResources=[...new Set(source.constraints.available_resources||[])];
 const allowedSet=new Set(allowedResources);
 const stageByArtifact=new Map((source.blueprint.project_stages||[]).map(s=>[s.output_artifact_id,s.stage_id]));
 const reqById=new Map((source.blueprint.final_outcome?.functional_requirements||[]).map(r=>[r.requirement_id,r]));

 for(const session of copy.sessions){
  const prog=source.blueprint.session_progression.find(s=>s.session_number===session.session_number);
  const authorizedArtifacts=prog?.expected_output_artifact_ids||[];
  const stageIds=new Set(authorizedArtifacts.map(id=>stageByArtifact.get(id)).filter(Boolean));

  for(const activity of session.activities||[]){
   // 1. Canonicalize resource literals when an unambiguous case/accent/whitespace match exists.
   if(Array.isArray(activity.resources)){
    for(let i=0;i<activity.resources.length;i++){
     const raw=activity.resources[i];
     if(allowedSet.has(raw))continue;
     const matches=allowedResources.filter(cand=>resourceLiteralKey(cand)===resourceLiteralKey(raw));
     if(matches.length===1){
      const canonical=matches[0];
      activity.resources[i]=canonical;
      for(const row of activity.execution?.resource_use||[]){
       if(row&&resourceLiteralKey(row.resource)===resourceLiteralKey(raw)){
        row.resource=canonical;
       }
      }
      applied.push({kind:'RESOURCE_LITERAL_CANONICALIZED',session:session.session_number,activity_key:activity.activity_key,from:raw,to:canonical});
     }
    }
    // 2. Align execution.resource_use[].resource casing/accents to already-declared activity.resources[].
    const declaredByKey=new Map(activity.resources.map(r=>[resourceLiteralKey(r),r]));
    for(const row of activity.execution?.resource_use||[]){
     if(!row||typeof row.resource!=='string')continue;
     const exact=activity.resources.includes(row.resource);
     if(!exact){
      const canonical=declaredByKey.get(resourceLiteralKey(row.resource));
      if(canonical){
       const prev=row.resource;
       row.resource=canonical;
       applied.push({kind:'RESOURCE_USE_LITERAL_ALIGNED',session:session.session_number,activity_key:activity.activity_key,from:prev,to:canonical});
      }
     }
    }
   }

   // 3. Deduplicate already-authorized functional_requirement_ids (preserve order, never invent).
   if(Array.isArray(activity.functional_requirement_ids)){
    const before=activity.functional_requirement_ids.length;
    const deduped=[];
    const seen=new Set();
    for(const id of activity.functional_requirement_ids){
     if(seen.has(id))continue;
     const req=reqById.get(id);
     if(!req||!(req.stage_ids||[]).some(st=>stageIds.has(st)))continue;
     seen.add(id);
     deduped.push(id);
    }
    if(deduped.length!==before){
     activity.functional_requirement_ids=deduped;
     applied.push({kind:'FUNCTIONAL_REQUIREMENT_IDS_DEDUPED',session:session.session_number,activity_key:activity.activity_key,before,after:deduped.length});
    }
   }

   // 4. Unambiguous single-output DIRECT artifact link (only when empty and Blueprint authorizes exactly 1 artifact).
   if(activity.contribution_mode==='DIRECT'&&(!Array.isArray(activity.contributes_to_artifact_ids)||activity.contributes_to_artifact_ids.length===0)&&authorizedArtifacts.length===1){
    activity.contributes_to_artifact_ids=[authorizedArtifacts[0]];
    applied.push({kind:'UNAMBIGUOUS_DIRECT_ARTIFACT_LINKED',session:session.session_number,activity_key:activity.activity_key,artifact_id:authorizedArtifacts[0]});
   }
  }
 }

 return {proposal:copy,applied_repairs:applied};
}
