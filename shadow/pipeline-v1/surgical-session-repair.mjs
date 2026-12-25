/**
 * P0.4 — Surgical Session Repair & Verifiable Approved-Content Preservation.
 *
 * Restricts repairs strictly to the deficient sessions, activities, and grade
 * participations identified in `repair_targets`, preserves all unaffected
 * sessions, activities, grade rows, and activity-level fields byte-for-byte,
 * and proves preservation via SHA-256 digest verification (fail-closed).
 */

import {hash} from '../project-blueprint-v1/contracts.mjs';
import {workedSemanticMissing} from '../session-graph-v1/authoring.mjs';

const ACTIVITY_LEVEL_FIELDS=Object.freeze([
 'title',
 'minutes',
 'contribution_mode',
 'contribution_rationale',
 'common_student_action',
 'teacher_role',
 'resources',
 'supports',
 'input_refs',
 'output',
 'contributes_to_artifact_ids',
 'methodology_operations',
 'functional_requirement_ids',
 'ltg_use',
 'ltg_activity_ids',
 'evidence',
 'assessment_criteria',
 'execution'
]);

const GRADE_ONLY_RULES=new Set([
 'WORKED_COGNITIVE_REQUIREMENTS',
 'WORKED',
 'SGD-014',
 'PDA_OUTSIDE_SESSION_GRADE',
 'PDA_WORKED_COVERAGE'
]);

const gradeTarget=t=>GRADE_ONLY_RULES.has(t.rule_id)&&!t.field?.startsWith('execution')&&t.field!=='resources'&&t.field!=='contributes_to_artifact_ids';
function targetSessions(target,source){
 const out=new Set();
 if(Number.isInteger(target?.session))out.add(target.session);
 if(Array.isArray(target?.allowed_sessions))for(const s of target.allowed_sessions)if(Number.isInteger(s))out.add(s);
 if(Array.isArray(target?.authorized_sessions))for(const s of target.authorized_sessions)if(Number.isInteger(s))out.add(s);
 if(!out.size&&typeof target?.scope==='string'){
  const m=target.scope.match(/sessions\[(\d+)\]/);
  if(m){
   const n=Number(m[1]);
   const hasExact=source?.blueprint?.session_progression?.some(s=>s.session_number===n);
   if(hasExact)out.add(n);
   else if(n===0&&source?.blueprint?.session_progression?.some(s=>s.session_number===1))out.add(1);
  }
 }
 if(!out.size&&typeof target?.observed==='string'){
  const m=target.observed.match(/\bsession\s+(\d+)\b/i);
  if(m)out.add(Number(m[1]));
 }
 return [...out];
}

/**
 * Computes the minimal surgical scope of a repair pass from `repair_targets`.
 */
export function computeSurgicalRepairScope(previousProposal,targets=[],source={}){
 const allSessions=(previousProposal?.sessions||[]).map(s=>s.session_number);
 const affectedSessions=new Set();
 const affectedActivitiesBySession=new Map();
 const affectedGradesByActivity=new Map();
 const activityFieldsTargeted=new Set();
 let globalScope=false;

 const markSession=s=>{if(Number.isInteger(s))affectedSessions.add(s);};
 const markActivity=(s,key)=>{
  markSession(s);
  if(!affectedActivitiesBySession.has(s))affectedActivitiesBySession.set(s,new Set());
  if(key)affectedActivitiesBySession.get(s).add(key);
 };
 const markGrade=(s,key,grade)=>{
  markActivity(s,key);
  if(!Number.isInteger(grade))return;
  const id=`${s}|${key}`;
  if(!affectedGradesByActivity.has(id))affectedGradesByActivity.set(id,new Set());
  affectedGradesByActivity.get(id).add(grade);
 };

 for(const t of targets||[]){
  const sessions=targetSessions(t,source);
  if(!sessions.length){globalScope=true;continue;}
  for(const s of sessions){
   markSession(s);
   const prevSession=previousProposal?.sessions?.find(row=>row.session_number===s);
   const isGradeOnly=gradeTarget(t);
   if(t.activity_key){
    markActivity(s,t.activity_key);
    if(isGradeOnly&&Number.isInteger(t.grade)){
     markGrade(s,t.activity_key,t.grade);
    }else{
     activityFieldsTargeted.add(`${s}|${t.activity_key}`);
    }
   }else if(isGradeOnly&&Number.isInteger(t.grade)){
    const candidates=Array.isArray(t.candidate_activity_keys)&&t.candidate_activity_keys.length
     ?t.candidate_activity_keys
     :(prevSession?.activities||[]).map(a=>a.activity_key);
    for(const key of candidates)markGrade(s,key,t.grade);
   }else{
    for(const act of prevSession?.activities||[]){
     markActivity(s,act.activity_key);
     activityFieldsTargeted.add(`${s}|${act.activity_key}`);
    }
   }
  }
 }

 if(globalScope||affectedSessions.size===0){
  for(const s of allSessions)affectedSessions.add(s);
 }

 const lockedSessions=allSessions.filter(s=>!affectedSessions.has(s));
 const lockedActivities=[];
 const lockedGradeRows=[];
 if(!globalScope){
  for(const sRow of previousProposal?.sessions||[]){
   if(!affectedSessions.has(sRow.session_number))continue;
   const targetActs=affectedActivitiesBySession.get(sRow.session_number);
   for(const act of sRow.activities||[]){
    const actId=`${sRow.session_number}|${act.activity_key}`;
    if(targetActs&&targetActs.size>0&&!targetActs.has(act.activity_key)){
     lockedActivities.push({session:sRow.session_number,activity_key:act.activity_key});
     continue;
    }
    if(affectedGradesByActivity.has(actId)||activityFieldsTargeted.has(actId)){
     const targetGrades=affectedGradesByActivity.get(actId)??new Set();
     for(const gp of act.grade_participation||[]){
      if(!targetGrades.has(gp.grade)){
       lockedGradeRows.push({session:sRow.session_number,activity_key:act.activity_key,grade:gp.grade});
      }
     }
    }
   }
  }
 }

 return {
  global_scope:globalScope,
  affected_sessions:[...affectedSessions].sort((a,b)=>a-b),
  locked_sessions:lockedSessions.sort((a,b)=>a-b),
  affected_activities_by_session:affectedActivitiesBySession,
  affected_grades_by_activity:affectedGradesByActivity,
  activity_fields_targeted:activityFieldsTargeted,
  locked_activities:lockedActivities,
  locked_grade_rows:lockedGradeRows
 };
}

/**
 * Deterministically merges the model's repaired proposal onto `previousProposal`,
 * restoring every unaffected session, unaffected activity, unaffected grade row,
 * and unaffected activity-level field byte-for-byte.
 */
export function mergeSurgicalRepairProposal(previousProposal,repairedProposal,scope){
 if(!previousProposal||!repairedProposal||scope?.global_scope)return repairedProposal;
 const affectedSessionSet=new Set(scope.affected_sessions||[]);
 const repairedBySession=new Map((repairedProposal.sessions||[]).map(s=>[s.session_number,s]));

 const sessions=(previousProposal.sessions||[]).map(prevSession=>{
  const sNum=prevSession.session_number;
  if(!affectedSessionSet.has(sNum))return structuredClone(prevSession);
  const repSession=repairedBySession.get(sNum);
  if(!repSession)return structuredClone(prevSession);

  const targetActs=scope.affected_activities_by_session?.get(sNum);
  const repActsByKey=new Map((repSession.activities||[]).map(a=>[a.activity_key,a]));
  const prevActKeys=new Set((prevSession.activities||[]).map(a=>a.activity_key));

  // If the repair kept the same activity_keys (typical surgical edit), preserve locked activities & grade rows.
  const canMergeByKey=(prevSession.activities||[]).every(a=>repActsByKey.has(a.activity_key))&&
   (repSession.activities||[]).every(a=>prevActKeys.has(a.activity_key));

  if(!canMergeByKey){
   // Reorganized activities inside an affected session: preserve only if activity-level restructuring was authorized.
   const hasAnyActivityLevelTarget=(prevSession.activities||[]).some(a=>scope.activity_fields_targeted?.has(`${sNum}|${a.activity_key}`));
   if(hasAnyActivityLevelTarget)return structuredClone(repSession);
  }

  const mergedActivities=(prevSession.activities||[]).map(prevAct=>{
   const actId=`${sNum}|${prevAct.activity_key}`;
   const repAct=repActsByKey.get(prevAct.activity_key);
   if(!repAct)return structuredClone(prevAct);
   if(targetActs&&targetActs.size>0&&!targetActs.has(prevAct.activity_key)){
    return structuredClone(prevAct);
   }

   const isActivityFieldTargeted=scope.activity_fields_targeted?.has(actId);
   const targetGrades=scope.affected_grades_by_activity?.get(actId);

   // If ONLY specific grades in this activity were targeted, preserve all activity-level fields
   // and all unaffected grade_participation rows byte-for-byte!
   if(!isActivityFieldTargeted&&targetGrades&&targetGrades.size>0){
    const mergedAct=structuredClone(prevAct);
    const repByGrade=new Map((repAct.grade_participation||[]).map(g=>[g.grade,g]));
    const prevGradesPresent=new Set((prevAct.grade_participation||[]).map(g=>g.grade));
    const mergedGrades=(prevAct.grade_participation||[]).map(prevGp=>
     targetGrades.has(prevGp.grade)&&repByGrade.has(prevGp.grade)
      ?structuredClone(repByGrade.get(prevGp.grade))
      :structuredClone(prevGp)
    );
    // Add newly inserted targeted grade (e.g. SGD-014 GRADE_NOT_PARTICIPATING)
    for(const g of [...targetGrades].sort((a,b)=>a-b)){
     if(!prevGradesPresent.has(g)&&repByGrade.has(g)){
      mergedGrades.push(structuredClone(repByGrade.get(g)));
     }
    }
    mergedGrades.sort((a,b)=>a.grade-b.grade);
    mergedAct.grade_participation=mergedGrades;
    return mergedAct;
   }

   // Activity-level fields were targeted (e.g. SGD-017 resource_use) AND possibly some grades:
   // still protect unaffected grades that had no defect if the model accidentally dropped a grade or its WORKED PDA!
   const mergedAct=structuredClone(repAct);
   if(targetGrades&&targetGrades.size>0){
    const repByGrade=new Map((mergedAct.grade_participation||[]).map(g=>[g.grade,g]));
    const nextGrades=(prevAct.grade_participation||[]).map(prevGp=>
     targetGrades.has(prevGp.grade)&&repByGrade.has(prevGp.grade)
      ?repByGrade.get(prevGp.grade)
      :structuredClone(prevGp)
    );
    for(const g of [...targetGrades].sort((a,b)=>a-b)){
     if(!(prevAct.grade_participation||[]).some(p=>p.grade===g)&&repByGrade.has(g)){
      nextGrades.push(repByGrade.get(g));
     }
    }
    nextGrades.sort((a,b)=>a.grade-b.grade);
    mergedAct.grade_participation=nextGrades;
   }else if(isActivityFieldTargeted&&!targetGrades){
    // Purely activity-level defect (e.g. SGD-017 missing_resource_use): preserve grade_participation intact!
    mergedAct.grade_participation=structuredClone(prevAct.grade_participation);
   }
   return mergedAct;
  });

  return {...structuredClone(repSession),activities:mergedActivities};
 });

 return {...structuredClone(previousProposal),sessions};
}

/**
 * Verifies with cryptographic SHA-256 digests that all locked/unaffected sessions,
 * activities, grade rows, and previously valid WORKED mobilizations were preserved.
 * Throws fail-closed `APPROVED_CONTENT_MUTATED` on any unauthorized mutation.
 */
export function assertApprovedContentPreserved(previousProposal,mergedProposal,scope,source={}){
 const violations=[];
 const preservedSessions=[];
 const preservedActivities=[];
 const preservedGradeRows=[];

 for(const sNum of scope?.locked_sessions||[]){
  const prev=previousProposal?.sessions?.find(s=>s.session_number===sNum);
  const next=mergedProposal?.sessions?.find(s=>s.session_number===sNum);
  const beforeHash=hash(prev??null),afterHash=hash(next??null);
  if(beforeHash!==afterHash)violations.push(`LOCKED_SESSION_MUTATED:session=${sNum}`);
  else preservedSessions.push({session:sNum,sha256:afterHash});
 }

 for(const {session:sNum,activity_key} of scope?.locked_activities||[]){
  const prev=previousProposal?.sessions?.find(s=>s.session_number===sNum)?.activities?.find(a=>a.activity_key===activity_key);
  const next=mergedProposal?.sessions?.find(s=>s.session_number===sNum)?.activities?.find(a=>a.activity_key===activity_key);
  const beforeHash=hash(prev??null),afterHash=hash(next??null);
  if(beforeHash!==afterHash)violations.push(`LOCKED_ACTIVITY_MUTATED:session=${sNum}:activity=${activity_key}`);
  else preservedActivities.push({session:sNum,activity_key,sha256:afterHash});
 }

 for(const {session:sNum,activity_key,grade} of scope?.locked_grade_rows||[]){
  const prev=previousProposal?.sessions?.find(s=>s.session_number===sNum)?.activities?.find(a=>a.activity_key===activity_key)?.grade_participation?.find(g=>g.grade===grade);
  const next=mergedProposal?.sessions?.find(s=>s.session_number===sNum)?.activities?.find(a=>a.activity_key===activity_key)?.grade_participation?.find(g=>g.grade===grade);
  const beforeHash=hash(prev??null),afterHash=hash(next??null);
  if(beforeHash!==afterHash)violations.push(`LOCKED_GRADE_ROW_MUTATED:session=${sNum}:activity=${activity_key}:grade=${grade}`);
  else preservedGradeRows.push({session:sNum,activity_key,grade,sha256:afterHash});
 }

 // Also check activity-level fields when an activity ONLY had grade-level targets.
 if(!scope?.global_scope){
  for(const [actId,targetGrades] of scope?.affected_grades_by_activity?.entries()||[]){
   if(scope.activity_fields_targeted?.has(actId)||!targetGrades?.size)continue;
   const [sStr,activity_key]=actId.split('|');
   const sNum=Number(sStr);
   const prev=previousProposal?.sessions?.find(s=>s.session_number===sNum)?.activities?.find(a=>a.activity_key===activity_key);
   const next=mergedProposal?.sessions?.find(s=>s.session_number===sNum)?.activities?.find(a=>a.activity_key===activity_key);
   if(!prev||!next)continue;
   for(const field of ACTIVITY_LEVEL_FIELDS){
    if(hash(prev[field]??null)!==hash(next[field]??null)){
     violations.push(`LOCKED_ACTIVITY_FIELD_MUTATED:session=${sNum}:activity=${activity_key}:field=${field}`);
    }
   }
  }
 }

 // Verify no previously valid WORKED mobilization on an unaffected grade disappeared.
 const pdaById=new Map((source?.curriculum?.pdas||[]).map(p=>[p.pda_id,p]));
 if(pdaById.size>0&&!scope?.global_scope){
  for(const prevS of previousProposal?.sessions||[]){
   for(const prevAct of prevS.activities||[]){
    const actId=`${prevS.session_number}|${prevAct.activity_key}`;
    const targetGrades=scope?.affected_grades_by_activity?.get(actId);
    for(const prevGp of prevAct.grade_participation||[]){
     if(targetGrades?.has(prevGp.grade))continue;
     for(const m of prevGp.pda_mobilization||[]){
      if(m.status!=='WORKED')continue;
      const pda=pdaById.get(m.pda_id);
      if(!pda||pda.grade!==prevGp.grade||workedSemanticMissing(pda.pda_official,prevGp.student_action).length>0)continue;
      const nextGp=mergedProposal?.sessions?.find(s=>s.session_number===prevS.session_number)
       ?.activities?.find(a=>a.activity_key===prevAct.activity_key)
       ?.grade_participation?.find(g=>g.grade===prevGp.grade);
      const stillValid=nextGp?.pda_mobilization?.some(nm=>nm.pda_id===m.pda_id&&nm.status==='WORKED')&&
       workedSemanticMissing(pda.pda_official,nextGp.student_action).length===0;
      if(!stillValid){
       violations.push(`APPROVED_WORKED_LOST:session=${prevS.session_number}:activity=${prevAct.activity_key}:grade=${prevGp.grade}:pda=${m.pda_id}`);
      }
     }
    }
   }
  }
 }

 if(violations.length){
  const err=Error(`APPROVED_CONTENT_MUTATED: ${violations.join('; ')}`);
  err.code='APPROVED_CONTENT_MUTATED';
  err.preservation_violations=violations;
  throw err;
 }

 const receipt={
  verified:true,
  affected_sessions:scope?.affected_sessions||[],
  preserved_sessions_count:preservedSessions.length,
  preserved_activities_count:preservedActivities.length,
  preserved_grade_rows_count:preservedGradeRows.length,
  preserved_sessions:preservedSessions,
  preserved_activities:preservedActivities,
  preserved_grade_rows:preservedGradeRows
 };
 return {...receipt,preservation_digest:hash(receipt)};
}

// A provider may suggest replacements only for fields in this local slot table.
// Slot ownership, IDs, protected LTG links and untouched grades never round-trip.
export function surgicalWire(ctx,source,targets,scope,guardrails,shape){
 if(!scope||scope.global_scope||!targets.length||targets.some(t=>t.rule_id==='SGD-013'))return null;
 const slots=[],properties={},destinations=new Map();
 const activity=shape.properties.proposal.properties.sessions.items.properties.activities.items;
 const gradeShape=activity.properties.grade_participation.items;
 const add=(destination,schema,fields,context,executionFields=null)=>{
  const id='edit_'+(slots.length+1);
  const allowed=fields.filter(k=>Object.hasOwn(schema.properties,k));
  if(!allowed.length)throw Error('SESSION_PATCH_SCOPE_INVALID');
  slots.push({id,...context,editable:allowed});
  properties[id]={type:'object',properties:Object.fromEntries(allowed.map(k=>[k,schema.properties[k]]))};
  if(executionFields){
   const execution=schema.properties.execution;
   if(!executionFields.length||executionFields.some(k=>!Object.hasOwn(execution.properties,k)))throw Error('SESSION_PATCH_EXECUTION_SCOPE_INVALID');
   properties[id].properties.execution={type:'object',properties:Object.fromEntries(executionFields.map(k=>[k,execution.properties[k]]))};
   slots.at(-1).editable_execution_fields=executionFields;
  }
  destinations.set(id,{...destination,allowed,executionFields});
 };
 for(const s of ctx.previous_proposal.sessions){
  const keys=scope.affected_activities_by_session.get(s.session_number);
  if(!keys)continue;
  for(const a of s.activities){
   if(!keys.has(a.activity_key))continue;
   const key=s.session_number+'|'+a.activity_key;
   const address={session_number:s.session_number,activity_key:a.activity_key};
   const {grade_participation,...common}=a;
   const grades=scope.affected_grades_by_activity.get(key);
   if(scope.activity_fields_targeted.has(key)){
    const affected=targets.filter(t=>!(gradeTarget(t)&&Number.isInteger(t.grade))&&(!t.activity_key||t.activity_key===a.activity_key)&&targetSessions(t,source).includes(s.session_number));
    const fields=affected.flatMap(t=>{
     if(t.field==='resources')return ['resources','execution'];
     if(t.field?.startsWith('execution'))return ['execution'];
     if(t.field==='contributes_to_artifact_ids')return ['contributes_to_artifact_ids'];
     if(t.rule_id==='FUNCTIONAL_LINK')return ['common_student_action','output','evidence','functional_requirement_ids'];
     if(t.rule_id==='METHODOLOGY_LINK')return ['common_student_action','output','evidence','methodology_operations'];
     return ACTIVITY_LEVEL_FIELDS.filter(k=>!k.startsWith('ltg_'));
    });
    const executionFields=affected.every(t=>['resources','execution.resource_use','execution.grouping'].includes(t.field))
     ?[...new Set(affected.map(t=>t.field==='execution.grouping'?'grouping':'resource_use'))]:null;
    add(address,activity,[...new Set(fields)],{...address,current:common},executionFields);
   }
   for(const grade of grades||[]){
    const row=grade_participation.find(g=>g.grade===grade);
    add({...address,grade},gradeShape,['student_action','differentiation','evidence','pda_mobilization'],{
     ...address,grade,current:row??null,common:{title:a.title,action:a.common_student_action,output:a.output,evidence:a.evidence,criteria:a.assessment_criteria,minutes:a.minutes}
    });
   }
  }
 }
 if(!slots.length)throw Error('SESSION_PATCH_EMPTY_SCOPE');
 const numbers=new Set(scope.affected_sessions);
 const allGrades=slots.some(s=>!s.grade);
 const grades=new Set(slots.map(s=>s.grade));
 const sessions=source.blueprint.session_progression.filter(s=>numbers.has(s.session_number));
 const stages=new Set(guardrails.session_obligation_matrix.sessions.filter(s=>numbers.has(s.session_number)).flatMap(s=>s.stage_ids));
 const requirements=source.blueprint.final_outcome?.functional_requirements||[];
 const dependencies=[];
 for(const s of ctx.previous_proposal.sessions)for(const a of s.activities){
  const ref='session_'+s.session_number+':'+a.activity_key;
  if(slots.some(slot=>{
   const owner=ctx.previous_proposal.sessions.find(row=>row.session_number===slot.session_number);
   const inputs=owner.activities.find(row=>row.activity_key===slot.activity_key)?.input_refs||[];
   return inputs.includes(ref)||(a.input_refs||[]).includes('session_'+slot.session_number+':'+slot.activity_key)||
    (s===owner&&(inputs.includes(a.activity_key)||(a.input_refs||[]).includes(slot.activity_key)));
  })){
   dependencies.push({ref,output:a.output,inputs:a.input_refs});
  }
 }
 const prompt={
  protocol:'SESSION_SCOPED_PATCH_V1',repair_session_numbers:[...numbers],repair_targets:targets,slots,
  instruction:'Devuelve solo cambios por id edit_N. Cada cambio reemplaza solo sus campos indicados, no la sesión. Conserva lo válido. Resuelve todos los targets con acciones ejecutables y evidencias del mismo grado. WORKED requiere todos los componentes en la misma acción. No inventes evidencias ni cambies IDs. Si es incompatible con el Blueprint explica la contradicción en reason y devuelve BLUEPRINT_REVISION_REQUIRED con changes vacío.',
  constraints:source.constraints,sessions,dependencies,
  stages:source.blueprint.project_stages.filter(s=>stages.has(s.stage_id)),
  requirements:requirements.filter(r=>r.stage_ids?.some(id=>stages.has(id))||targets.some(t=>t.requirement_id===r.requirement_id)),
  pdas:guardrails.worked_coverage_policy.selected_pdas.filter(p=>allGrades||grades.has(p.grade)),
  signals:guardrails.worked_pda_policy.filter(p=>allGrades||grades.has(p.grade)).map(({pda_id,required_local_signals})=>({pda_id,required_local_signals})),
  ...(allGrades?{methodology:guardrails.methodology_operation_policy,dependency_policy:guardrails.dependency_policy.sessions.filter(s=>numbers.has(s.session_number))}:{})
 };
 const response_schema={type:'object',properties:{status:shape.properties.status,reason:{type:'string'},changes:{type:'object',properties}},required:['status','reason','changes']};
 return {prompt,response_schema,apply(output){
  const changes=output?.changes;
  if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length||
     Object.keys(output).some(k=>!['status','reason','changes'].includes(k)))throw Error('SESSION_PATCH_INVALID');
  const next=structuredClone(ctx.previous_proposal);
  for(const [id,patch] of Object.entries(changes)){
   const dest=destinations.get(id);
   if(!dest||!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length||
      Object.keys(patch).some(k=>!dest.allowed.includes(k)))throw Error('SESSION_PATCH_OUT_OF_SCOPE');
   const rows=next.sessions.filter(s=>s.session_number===dest.session_number);
   const acts=rows[0]?.activities.filter(a=>a.activity_key===dest.activity_key);
   if(rows.length!==1||acts?.length!==1)throw Error('SESSION_PATCH_AMBIGUOUS');
   let row=acts[0];
   if(dest.grade!==undefined){
    const candidates=row.grade_participation.filter(g=>g.grade===dest.grade);
    if(candidates.length>1)throw Error('SESSION_PATCH_AMBIGUOUS');
    if(!candidates.length)row.grade_participation.push({grade:dest.grade});
    row=candidates[0]??row.grade_participation.at(-1);
   }
   const change=structuredClone(patch);
   if(dest.executionFields&&Object.hasOwn(change,'execution')){
    const sub=change.execution;
    if(!sub||typeof sub!=='object'||Array.isArray(sub)||!Object.keys(sub).length||
       Object.keys(sub).some(k=>!dest.executionFields.includes(k)))throw Error('SESSION_PATCH_EXECUTION_OUT_OF_SCOPE');
    change.execution={...row.execution,...sub};
   }
   Object.assign(row,change);
  }
  return next;
 }};
}
