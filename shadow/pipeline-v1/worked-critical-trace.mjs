// Temporary diagnostics. Whitelist claim fields; never serialize transport/input objects.
const list=value=>Array.isArray(value)?value:[];
const applicability=value=>({
 official_components:list(value?.official_components),
 engine_requirements:list(value?.engine_requirements)
});
function emit(marker,row,token){
 try{
  const text=JSON.stringify(row,(_key,value)=>{
   if(typeof value!=='string')return value;
   let safe=token?value.split(token).join('[REDACTED]'):value;
   return safe.replace(/\bBearer\s+[^\s"']+/gi,'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[REDACTED_JWT]')
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+\b/g,'[REDACTED_KEY]');
  });
  console.error(marker,text);
 }catch{/* Diagnostics cannot change the review or gate result. */}
}
export function traceWorkedInputs({claims,input,request_id,input_hash,token}){
 try{
  for(const c of claims){
   const session=list(input?.graph?.sessions).find(s=>s.session_number===c.session_number);
   const activity=list(session?.activities).find(a=>a.activity_id===c.activity_id);
   const reviewer_claim={
    pda_id:c.pda_id,session_number:c.session_number,activity_id:c.activity_id,grade:c.grade,
    official_pda:c.official_pda,student_action:c.student_action,evidence:c.evidence,
    activity_evidence:c.activity_evidence,assessment_criteria:c.assessment_criteria,
    applicability:applicability(c.applicability)
   };
   emit('[WORKED_CRITICAL_CLAIM_INPUT]',{
    request_id,input_hash,pda_id:c.pda_id,session_number:c.session_number,
    activity_id:c.activity_id,grade:c.grade,official_pda_text:c.official_pda,
    repaired_student_action:c.student_action,evidence_text:c.evidence,
    artifact_ids:list(activity?.contributes_to_artifact_ids),
    deterministic_required_fragments:list(c.applicability?.official_components),
    worked_applicability:applicability(c.applicability),reviewer_claim
   },token);
  }
 }catch{/* Diagnostics cannot change the review or gate result. */}
}
export function traceWorkedResults({claims,rows,request_id,input_hash,token}){
 try{
  for(const row of rows){
   const c=claims.find(c=>c.pda_id===row.pda_id&&c.activity_id===row.activity_id&&c.grade===row.grade);
   if(!c)continue;
   const checks=list(row.component_checks).map(v=>({component:v.component,satisfied:v.satisfied,exact_quote:v.exact_quote}));
   emit('[WORKED_CRITICAL_CLAIM_RESULT]',{
    request_id,input_hash,pda_id:row.pda_id,session_number:c.session_number,
    activity_id:row.activity_id,grade:row.grade,status:row.status,reason:row.reason,
    component_checks:checks,
    missing_components:checks.filter(v=>v.satisfied===false).map(v=>v.component),
    // Free-form semantic labels cannot be classified as extra requirements mechanically.
    extra_requirements_if_detectable:null
   },token);
  }
 }catch{/* Diagnostics cannot change the review or gate result. */}
}
