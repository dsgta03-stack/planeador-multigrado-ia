/**
 * P0.2 — Deterministic Session Obligations Matrix & Joint Structural Defect Detector.
 * Derives every (session, grade, PDA, artifact, methodology, functional requirement)
 * obligation deterministically from the approved ProjectBlueprint + TeacherConstraints
 * + CurriculumSnapshot, and detects all independent structural defects together
 * without short-circuiting on the first failure.
 */

import {deepFreeze} from '../project-blueprint-v1/contracts.mjs';
import {
 complementaryConsumerMissing,
 directArtifactErrors,
 ltgExecutionErrors,
 resourceLiteralKey,
 teacherExecutabilityMissing,
 workedSemanticMissing
} from './authoring.mjs';
import {authoredDependency,sessionBudgetFits} from './session-dependencies.mjs';
import {normalizeSpanish} from './spanish-morphology.mjs';

const workedSignalNames=pda=>{
 const text=normalizeSpanish(pda?.pda_official);
 const req=[];
 if(/\bindag/.test(text))req.push('SOURCE_OR_OBSERVATION','PROCESS_OR_CONTRAST','TRACEABLE_RECORD','OFFICIAL_SCOPE');
 if(/\bexplic/.test(text))req.push('EXPLAIN_LOCAL_ACTION');
 if(/\bpropon/.test(text))req.push('PROPOSE_LOCAL_ACTION');
 if(/\b(compart|socializ|comunic)/.test(text))req.push('SHARE_OR_COMMUNICATE_PURPOSE');
 return req;
};

/**
 * Deterministically derives all session, grade, PDA, artifact, and functional
 * obligations from the approved ProjectBlueprint and curriculum sources.
 */
export function deriveSessionObligations({blueprint,constraints,curriculum}={}){
 const grades=[...(constraints?.grades||[])].sort((a,b)=>a-b);
 const pdas=Array.isArray(curriculum?.pdas)?curriculum.pdas:[];
 const pdaById=new Map(pdas.map(p=>[p.pda_id,p]));
 const progression=Array.isArray(blueprint?.session_progression)?blueprint.session_progression:[];
 const stageByArtifact=new Map((blueprint?.project_stages||[]).map(s=>[s.output_artifact_id,s.stage_id]));
 const functionalReqs=Array.isArray(blueprint?.final_outcome?.functional_requirements)
  ?blueprint.final_outcome.functional_requirements:[];

 const sessions=progression.map(session=>{
  const expectedArtifacts=[...(session.expected_output_artifact_ids||[])];
  const stageIds=[...new Set(expectedArtifacts.map(id=>stageByArtifact.get(id)).filter(Boolean))];
  const stageSet=new Set(stageIds);
  const focusPdas=[...(session.pda_focus||[])];
  const gradeObligations=grades.map(grade=>{
   const ownedFocusPdaIds=focusPdas.filter(id=>pdaById.get(id)?.grade===grade);
   const mobilizationRequired=ownedFocusPdaIds.length>0;
   const requiredSignalsByPda=Object.fromEntries(
    ownedFocusPdaIds.map(id=>[id,workedSignalNames(pdaById.get(id))])
   );
   return {
    grade,
    participation_required:true,
    owned_focus_pda_ids:ownedFocusPdaIds,
    mobilization_required:mobilizationRequired,
    must_be_empty:!mobilizationRequired,
    allowed_statuses:mobilizationRequired?['WORKED','DEVELOPING']:[],
    required_local_signals_by_pda:requiredSignalsByPda
   };
  });
  const authorizedFunctionalReqIds=functionalReqs
   .filter(r=>(r.stage_ids||[]).some(id=>stageSet.has(id)))
   .map(r=>r.requirement_id);
  return {
   session_number:session.session_number,
   stage_ids:stageIds,
   expected_output_artifact_ids:expectedArtifacts,
   methodology_operations:[...(session.methodology_operations||[])],
   pda_focus:focusPdas,
   active_grades:[...grades],
   grades:gradeObligations,
   authorized_functional_requirement_ids:authorizedFunctionalReqIds,
   terminal:session.terminal===true
  };
 });

 const selectedPdaIds=[...new Set(constraints?.selected_pda_ids||[])];
 const selected_pda_worked_matrix=selectedPdaIds.map(pdaId=>{
  const pda=pdaById.get(pdaId);
  const eligibleSessions=sessions
   .filter(s=>s.pda_focus.includes(pdaId))
   .map(s=>s.session_number);
  return {
   pda_id:pdaId,
   grade:pda?.grade??null,
   official_text:pda?.pda_official??null,
   eligible_sessions:eligibleSessions,
   must_have_at_least_one_worked:true,
   required_local_signals:workedSignalNames(pda)
  };
 });

 return deepFreeze({
  version:'SESSION_OBLIGATION_MATRIX_V1',
  grades,
  sessions,
  selected_pda_worked_matrix,
  functional_requirements:functionalReqs.map(r=>({
   requirement_id:r.requirement_id,
   stage_ids:[...(r.stage_ids||[])],
   authorized_sessions:sessions
    .filter(s=>s.authorized_functional_requirement_ids.includes(r.requirement_id))
    .map(s=>s.session_number)
  }))
 });
}

/**
 * Jointly collects ALL independent structural defects across a proposal in a
 * single non-short-circuiting pass. Never fabricates curriculum data or mutates
 * the proposal.
 */
export function collectStructuralSessionDefects(proposal,source){
 if(!proposal||!Array.isArray(proposal.sessions)||!source?.blueprint||!source?.constraints||!source?.curriculum)return [];
 const obligations=deriveSessionObligations(source);
 const pdaById=new Map((source.curriculum.pdas||[]).map(p=>[p.pda_id,p]));
 const allowedResources=[...new Set(source.constraints.available_resources||[])];
 const allowedResourceSet=new Set(allowedResources);
 const defects=[];

 // Build lookup of which PDAs already have a valid WORKED claim elsewhere.
 const workedSessionsByPda=new Map();
 for(const row of proposal.sessions){
  for(const act of row.activities||[]){
   for(const gp of act.grade_participation||[]){
    for(const m of gp.pda_mobilization||[]){
     if(m.status==='WORKED'){
      const pda=pdaById.get(m.pda_id);
      if(pda&&pda.grade===gp.grade&&workedSemanticMissing(pda.pda_official,gp.student_action).length===0){
       if(!workedSessionsByPda.has(m.pda_id))workedSessionsByPda.set(m.pda_id,new Set());
       workedSessionsByPda.get(m.pda_id).add(row.session_number);
      }
     }
    }
   }
  }
 }

 // 1. Session-level & activity-level obligations
 for(const obl of obligations.sessions){
  const row=proposal.sessions.find(s=>s.session_number===obl.session_number);
  if(!row){
   defects.push({
    rule_id:'SGD-002',
    repair_kind:'PEDAGOGICAL',
    defect_kind:'SESSION_MISSING',
    session:obl.session_number,
    scope:`$.sessions[${obl.session_number}]`,
    observed:`SGD-002: session ${obl.session_number} missing`
   });
   continue;
  }
  const activities=Array.isArray(row.activities)?row.activities:[];

  // SGD-005 budget
  if(!sessionBudgetFits(activities,source.constraints.minutes_per_session)){
   defects.push({
    rule_id:'SGD-005',
    repair_kind:'PEDAGOGICAL',
    defect_kind:'SESSION_BUDGET',
    session:obl.session_number,
    scope:`$.sessions[${obl.session_number}]`,
    observed:`SGD-005: session ${obl.session_number} budget exceeded or invalid minutes`
   });
  }

  // SGD-010 expected output artifacts covered by at least one DIRECT activity
  for(const artifactId of obl.expected_output_artifact_ids){
   const covered=activities.some(a=>a.contribution_mode==='DIRECT'&&(a.contributes_to_artifact_ids||[]).includes(artifactId));
   if(!covered){
    defects.push({
     rule_id:'SGD-010',
     repair_kind:'PEDAGOGICAL',
     defect_kind:'EXPECTED_ARTIFACT_UNCOVERED',
     session:obl.session_number,
     artifact_id:artifactId,
     scope:`$.sessions[${obl.session_number}]`,
     observed:`SGD-010: session ${obl.session_number} expected artifact ${artifactId} uncovered`
    });
   }
  }

  // Activity-level checks
  const methodSet=new Set(obl.methodology_operations);
  const artifactSet=new Set(obl.expected_output_artifact_ids);
  const pdaFocusSet=new Set(obl.pda_focus);
  const authFuncSet=new Set(obl.authorized_functional_requirement_ids);

  for(let actIdx=0;actIdx<activities.length;actIdx++){
   const act=activities[actIdx];
   // Authorized resource literal mismatch (mechanical if unambiguous equivalent exists)
   for(let rIdx=0;rIdx<(act.resources||[]).length;rIdx++){
    const res=act.resources[rIdx];
    if(!allowedResourceSet.has(res)){
     const equiv=allowedResources.filter(cand=>resourceLiteralKey(cand)===resourceLiteralKey(res));
     defects.push({
      rule_id:'AUTHORIZED_RESOURCE_ENUM',
      repair_kind:equiv.length===1?'MECHANICAL':'PEDAGOGICAL',
      defect_kind:'RESOURCE_LITERAL_MISMATCH',
      session:obl.session_number,
      activity_key:act.activity_key,
      activity_index:actIdx,
      resource_index:rIdx,
      invalid_resource:res,
      equivalent_resources:equiv,
      field:'resources',
      scope:`$.sessions[${obl.session_number}].${act.activity_key}.resources[${rIdx}]`,
      observed:`AUTHORIZED_RESOURCE_ENUM: ${res}`
     });
    }
   }

   // SGD-017 executability
   const execMissing=teacherExecutabilityMissing(act);
   if(execMissing.length){
    const hasMissingResUse=execMissing.includes('execution.missing_resource_use');
    const hasGrouping=execMissing.includes('execution.grouping');
    const declared=[...(act.resources||[])];
    const covered=(act.execution?.resource_use||[]).map(r=>r.resource);
    const missingResources=declared.filter(r=>!covered.includes(r));
    const purelyLiteralCaseOnly=hasMissingResUse&&execMissing.length===1&&missingResources.every(r=>
     (act.execution?.resource_use||[]).some(u=>resourceLiteralKey(u.resource)===resourceLiteralKey(r))
    );
    defects.push({
     rule_id:'SGD-017',
     repair_kind:purelyLiteralCaseOnly?'MECHANICAL':'PEDAGOGICAL',
     defect_kind:hasMissingResUse?'MISSING_RESOURCE_USE':hasGrouping?'GROUPING_MISSING':'TEACHER_EXECUTABILITY',
     session:obl.session_number,
     activity_key:act.activity_key,
     field:hasMissingResUse?'execution.resource_use':hasGrouping?'execution.grouping':'execution',
     missing_fields:execMissing,
     declared_resources:declared,
     covered_resources:covered,
     missing_resources:missingResources,
     scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
     observed:`SGD-017 teacher executability missing ${execMissing.join(',')}`
    });
   }

   // SGD-009 cross-session dependencies
   if(Array.isArray(act.input_refs)&&act.input_refs.some(ref=>typeof ref==='string'&&/^session_\d+:/.test(ref)&&
    !authoredDependency(proposal.sessions,source.blueprint.session_progression,obl.session_number,ref))){
    defects.push({
     rule_id:'SGD-009',
     repair_kind:'PEDAGOGICAL',
     defect_kind:'UNAUTHORIZED_DEPENDENCY',
     session:obl.session_number,
     activity_key:act.activity_key,
     scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
     observed:`SGD-009 unauthorized cross-session dependency`
    });
   }

   // SGD-010 orphan complementary / direct artifact
   if(complementaryConsumerMissing(activities,actIdx,{sessions:proposal.sessions,progression:source.blueprint.session_progression,sessionNumber:obl.session_number})){
    defects.push({
     rule_id:'SGD-010',
     repair_kind:'PEDAGOGICAL',
     defect_kind:'ORPHAN_COMPLEMENTARY',
     session:obl.session_number,
     activity_key:act.activity_key,
     scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
     observed:`SGD-010 orphan complementary; COMPLEMENTARY requires an authorized later consumer via input_refs`
    });
   }
   for(const reason of directArtifactErrors(act,[...artifactSet])){
    const unambiguousSingle=reason==='DIRECT requires artifact'&&obl.expected_output_artifact_ids.length===1&&!(act.contributes_to_artifact_ids||[]).length;
    defects.push({
     rule_id:'SGD-010',
     repair_kind:unambiguousSingle?'MECHANICAL':'PEDAGOGICAL',
     defect_kind:reason==='DIRECT requires artifact'?'DIRECT_REQUIRES_ARTIFACT':'ARTIFACT_OUTSIDE_SESSION',
     session:obl.session_number,
     activity_key:act.activity_key,
     field:'contributes_to_artifact_ids',
     authorized_artifact_ids:[...obl.expected_output_artifact_ids],
     scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
     observed:reason
    });
   }
   if(act.contribution_mode==='COMPLEMENTARY'&&(act.contributes_to_artifact_ids||[]).length){
    defects.push({
     rule_id:'SGD-010',
     repair_kind:'PEDAGOGICAL',
     defect_kind:'COMPLEMENTARY_CLAIMS_ARTIFACT',
     session:obl.session_number,
     activity_key:act.activity_key,
     field:'contributes_to_artifact_ids',
     scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
     observed:'COMPLEMENTARY cannot claim artifact'
    });
   }

   // Methodology operations outside session
   if((act.methodology_operations||[]).some(op=>!methodSet.has(op))){
    defects.push({
     rule_id:'SGD-011',
     repair_kind:'PEDAGOGICAL',
     defect_kind:'METHODOLOGY_OUTSIDE_SESSION',
     session:obl.session_number,
     activity_key:act.activity_key,
     scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
     observed:'methodology operation outside session'
    });
   }

   // Functional requirements outside authorized stage
   for(const reqId of act.functional_requirement_ids||[]){
    if(!authFuncSet.has(reqId)){
     defects.push({
      rule_id:'SGD-012',
      repair_kind:'PEDAGOGICAL',
      defect_kind:'FUNCTIONAL_REQUIREMENT_OUTSIDE_STAGE',
      session:obl.session_number,
      activity_key:act.activity_key,
      requirement_id:reqId,
      scope:`$.sessions[${obl.session_number}].${act.activity_key}`,
      observed:`functional requirement ${reqId} outside authorized stage`
     });
    }
   }

   // Grade participation: foreign PDA & WORKED cognitive signals
   for(const gp of act.grade_participation||[]){
    for(const m of gp.pda_mobilization||[]){
     const pda=pdaById.get(m.pda_id);
     if(!pdaFocusSet.has(m.pda_id)||!pda||pda.grade!==gp.grade){
      defects.push({
       rule_id:'PDA_OUTSIDE_SESSION_GRADE',
       repair_kind:'PEDAGOGICAL',
       defect_kind:'PDA_OUTSIDE_SESSION_GRADE',
       session:obl.session_number,
       activity_key:act.activity_key,
       grade:gp.grade,
       pda_id:m.pda_id,
       scope:`$.sessions[${obl.session_number}].${act.activity_key}.grade_${gp.grade}`,
       observed:`PDA ${m.pda_id} outside session/grade`
      });
     }else if(m.status==='WORKED'){
      const missing=workedSemanticMissing(pda.pda_official,gp.student_action);
      if(missing.length){
       defects.push({
        rule_id:'WORKED_COGNITIVE_REQUIREMENTS',
        repair_kind:'PEDAGOGICAL',
        defect_kind:'WORKED_SIGNALS_MISSING',
        session:obl.session_number,
        activity_key:act.activity_key,
        grade:gp.grade,
        pda_id:m.pda_id,
        missing_requirements:missing,
        official_text:pda.pda_official,
        scope:`$.sessions[${obl.session_number}].${act.activity_key}.grade_${gp.grade}`,
        observed:`WORKED ${m.pda_id} missing ${missing.join(',')}`
       });
      }
     }
    }
   }
  }

  // SGD-014: every active grade must participate; every grade with owned pda_focus must mobilize it!
  const participatingGrades=new Set(activities.flatMap(a=>(a.grade_participation||[]).map(g=>g.grade)));
  const mobilizingPdasByGrade=new Map();
  for(const act of activities){
   for(const gp of act.grade_participation||[]){
    if(!mobilizingPdasByGrade.has(gp.grade))mobilizingPdasByGrade.set(gp.grade,new Set());
    for(const m of gp.pda_mobilization||[])mobilizingPdasByGrade.get(gp.grade).add(m.pda_id);
   }
  }
  for(const gradeObl of obl.grades){
   const g=gradeObl.grade;
   if(!participatingGrades.has(g)){
    defects.push({
     rule_id:'SGD-014',
     repair_kind:'PEDAGOGICAL',
     defect_kind:'GRADE_NOT_PARTICIPATING',
     session:obl.session_number,
     grade:g,
     required_pda_ids:[...gradeObl.owned_focus_pda_ids],
     official_pdas:gradeObl.owned_focus_pda_ids.map(id=>({pda_id:id,pda_official:pdaById.get(id)?.pda_official??null})),
     candidate_activity_keys:activities.map(a=>a.activity_key),
     scope:`$.sessions[${obl.session_number}].grade_${g}`,
     observed:`SGD-014: session ${obl.session_number} grade ${g} not participating`
    });
    continue;
   }
   if(gradeObl.mobilization_required){
    const mobilized=mobilizingPdasByGrade.get(g)||new Set();
    const hasOwned=gradeObl.owned_focus_pda_ids.some(id=>mobilized.has(id));
    if(!hasOwned){
     const candidateActivities=activities
      .filter(a=>(a.grade_participation||[]).some(gp=>gp.grade===g))
      .map(a=>a.activity_key);
     const alreadyWorkedElsewhere=gradeObl.owned_focus_pda_ids.every(id=>{
      const set=workedSessionsByPda.get(id);
      return !!set&&[...set].some(sNum=>sNum!==obl.session_number);
     });
     defects.push({
      rule_id:'SGD-014',
      repair_kind:'PEDAGOGICAL',
      defect_kind:'PDA_NOT_MOBILIZED',
      session:obl.session_number,
      grade:g,
      required_pda_ids:[...gradeObl.owned_focus_pda_ids],
      official_pdas:gradeObl.owned_focus_pda_ids.map(id=>({pda_id:id,pda_official:pdaById.get(id)?.pda_official??null})),
      candidate_activity_keys:candidateActivities.length?candidateActivities:activities.map(a=>a.activity_key),
      already_worked_elsewhere:alreadyWorkedElsewhere,
      scope:`$.sessions[${obl.session_number}].grade_${g}`,
      observed:`SGD-014: session ${obl.session_number} grade ${g} PDA not mobilized`
     });
    }
   }
  }
 }

 // 2. Global SGD-012: every Blueprint functional requirement covered in an authorized session
 for(const req of obligations.functional_requirements){
  const authSet=new Set(req.authorized_sessions);
  const covered=proposal.sessions.some(s=>authSet.has(s.session_number)&&(s.activities||[]).some(a=>(a.functional_requirement_ids||[]).includes(req.requirement_id)));
  if(!covered){
   defects.push({
    rule_id:'SGD-012',
    repair_kind:'PEDAGOGICAL',
    defect_kind:'FUNCTIONAL_REQUIREMENT_UNCOVERED',
    requirement_id:req.requirement_id,
    authorized_sessions:[...req.authorized_sessions],
    scope:`$.functional_requirements.${req.requirement_id}`,
    observed:`SGD-012: functional requirement ${req.requirement_id} uncovered`
   });
  }
 }

 // 3. Global PDA_WORKED_COVERAGE
 for(const item of obligations.selected_pda_worked_matrix){
  const eligible=new Set(item.eligible_sessions);
  const covered=proposal.sessions.some(s=>eligible.has(s.session_number)&&(s.activities||[]).some(a=>(a.grade_participation||[]).some(gp=>gp.grade===item.grade&&(gp.pda_mobilization||[]).some(m=>m.pda_id===item.pda_id&&m.status==='WORKED'))));
  if(!covered){
   defects.push({
    rule_id:'PDA_WORKED_COVERAGE',
    repair_kind:'PEDAGOGICAL',
    defect_kind:'PDA_WORKED_UNCOVERED',
    grade:item.grade,
    pda_id:item.pda_id,
    allowed_sessions:[...item.eligible_sessions],
    official_pda:item.official_text,
    field:'pda_worked_coverage',
    scope:`$.pda_worked_coverage.${item.pda_id}`,
    observed:`PDA_WORKED_COVERAGE missing pda_id=${item.pda_id} grade=${item.grade}`
   });
  }
 }

 // 4. LTG structural errors (SGD-013)
 for(const ltgErr of ltgExecutionErrors(proposal.sessions,source)){
  defects.push({
   rule_id:'SGD-013',
   repair_kind:'PEDAGOGICAL',
   defect_kind:'LTG_EXECUTION_ERROR',
   scope:null,
   observed:ltgErr
  });
 }

 return defects;
}
