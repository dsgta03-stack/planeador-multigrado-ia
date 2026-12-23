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
   const isGradeOnly=GRADE_ONLY_RULES.has(t.rule_id)&&!t.field?.startsWith('execution')&&t.field!=='resources'&&t.field!=='contributes_to_artifact_ids';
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
    if(!activityFieldsTargeted.has(actId)&&affectedGradesByActivity.has(actId)){
     const targetGrades=affectedGradesByActivity.get(actId);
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
