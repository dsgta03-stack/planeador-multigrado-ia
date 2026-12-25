import {withProviderExecutionBudget} from './provider-operations.mjs';
import {approvedEnvelopeObligations} from '../project-blueprint-v1/semantic-evidence.mjs';
import {compositionErrorMetadata} from '../project-composition-v1/provider-error.mjs';
import {randomUUID} from 'node:crypto';
import {openLocalReviewRecovery} from './local-review-checkpoint.mjs';
import {withStageRecovery} from './stage-recovery.mjs';
import {preserveUnaffectedSessions} from './session-contribution-repair.mjs';
import {emitRepairTrace} from './session-repair-trace.mjs';
import {deepFreeze,hash} from '../project-blueprint-v1/contracts.mjs';
import {compileSessionGraph} from '../session-graph-v1/session-graph.mjs';
import {normalizeSessionGraphAuthoring} from '../session-graph-v1/authoring.mjs';
import {collectStructuralSessionDefects} from '../session-graph-v1/session-obligations.mjs';
import {applyDeterministicMechanicalRepairs} from './mechanical-session-repair.mjs';
import {computeSurgicalRepairScope} from './surgical-session-repair.mjs';
import {sessionGraphGate,approveSessionGraph} from '../session-graph-v1/gate.mjs';
import {buildSessionGraphReviewRequest} from '../session-graph-v1/reviewer.mjs';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate,approvePipelineSessionGraph} from './critical-audit.mjs';
import {projectTeacherPlan} from './projection.mjs';
import {buildProjectCandidatePool} from '../project-composition-v1/candidate-pool.mjs';
import {createProjectCompositionProvider} from '../project-composition-v1/provider.mjs';

export const PIPELINE_VERSION='MULTIPLAN_SHADOW_PIPELINE_V1';
export const PIPELINE_STATUSES=Object.freeze(['PROJECT_COMPOSITION_STAGE_FAILED','BLUEPRINT_NOT_APPROVED','BLUEPRINT_STAGE_FAILED','BLUEPRINT_REVISION_REQUIRED','SESSION_AUTHOR_DRIVER_REQUIRED','SESSION_AUTHORING_FAILED','SESSION_GRAPH_CONTRACT_REJECTED','SESSION_REVIEW_UNAVAILABLE','SESSION_GRAPH_REJECTED','SESSION_REPAIR_FAILED','READY_FOR_TEACHER']);
const freezeClone=value=>deepFreeze(structuredClone(value));
function globalPostRepairPreflight(proposal,source,{graph_id,revision,attempt,ltg_repair_diagnostics,session_repair_trace}){
 const normalized=normalizeSessionGraphAuthoring(proposal,source);
 emitRepairTrace(session_repair_trace,'after_apply',{proposal:normalized,previous:proposal,source});
 try{const compiled=compileSessionGraph(freezeClone(normalized),source,{graph_id,revision}).graph;emitRepairTrace(session_repair_trace,'global_validation',{source,compiled});}
 catch(e){
  emitRepairTrace(session_repair_trace,'global_validation',{error:e});
  if(ltg_repair_diagnostics)e.ltg_repair_diagnostics=ltg_repair_diagnostics;
  const session=String(e.message).match(/session (\d+)/),grade=String(e.message).match(/grade (\d+)/);
  e.global_post_repair_validation={provider_responded:true,proposal_normalized:true,rejected_at:'GLOBAL_POST_REPAIR_VALIDATION',rule:e.rule||null,...(session?{session:Number(session[1])}:{}),...(grade?{grade:Number(grade[1])}:{}),attempt};
  throw e;
 }
 return normalized;
}
const repairFieldState=s=>s?{present:s.present===true,...(s.worked!==undefined?{worked:s.worked===true}:{}),...(s.value_hash?{value_hash:s.value_hash}:{}),...(s.action_hash?{action_hash:s.action_hash}:{}),reasons:s.reasons||[]}:null;
const compactRepairFields=rows=>rows.map(t=>({target_id:t.target_id,session:t.session,activity_key:t.activity_key,grade:t.grade,pda_id:t.pda_id,field:t.field,before:repairFieldState(t.before),provider_after:repairFieldState(t.provider_after),after:repairFieldState(t.after),rejection_reason:t.rejection_reason}));
const errorInfo=e=>({code:e?.code||'ERROR',rule:e?.rule||null,message:String(e?.message||e),...(e?.repair_field_diagnostics?{repair_field_diagnostics:compactRepairFields(e.repair_field_diagnostics)}:{}),...(e?.ltg_eligibility_diagnostics?{ltg_eligibility_diagnostics:e.ltg_eligibility_diagnostics}:{}),...(e?.worked_critical_repair_diagnostics?{worked_critical_repair_diagnostics:e.worked_critical_repair_diagnostics}:{}),...(e?.direct_repair_diagnostics?{direct_repair_diagnostics:e.direct_repair_diagnostics}:{}),...(e?.ltg_repair_diagnostics?{ltg_repair_diagnostics:e.ltg_repair_diagnostics}:{}),...(e?.global_post_repair_validation?{global_post_repair_validation:e.global_post_repair_validation}:{}),...(e?.repair_local_validation?{repair_local_validation:{provider_responded:e.repair_local_validation.provider_responded===true,proposal_normalized:e.repair_local_validation.proposal_normalized===true,rejected_at:e.repair_local_validation.rejected_at==='validateSessionGraphAuthoring'?'validateSessionGraphAuthoring':'validateRepairTargets'},repair_target_diagnostics:(e.repair_target_diagnostics||[]).map(t=>({target_id:t.target_id,session:t.session,activity_key:t.activity_key,grade:t.grade,pda_id:t.pda_id,reason:t.reason,...(t.lost_component!==undefined?{lost_component:t.lost_component}:{}),...(t.field==='execution.resource_use'?{field:t.field,missing_resources_count:t.missing_resources_count}:{})}))}:{})});
const exactSourceKeys=s=>Object.keys(s||{}).sort().join(',')==='constraints,curriculum,methodology';

export function assertApprovedBlueprintEnvelope(envelope){const h=envelope?.blueprint?hash(envelope.blueprint):null;if(!envelope||envelope.status!=='APPROVED'||envelope.gate?.gate_version!=='BLUEPRINT_GATE_V1'||envelope.gate?.status!=='PASS'||!h||envelope.approved_blueprint_hash!==h||envelope.gate.evaluated_blueprint_hash!==h)throw Error('APPROVED_BLUEPRINT_TAMPERED_OR_NOT_APPROVED');return h;}
export function blueprintApprovalFromEnvelope(envelope){const h=assertApprovedBlueprintEnvelope(envelope);return deepFreeze({approval_version:'PROJECT_BLUEPRINT_APPROVAL_V1',status:'APPROVED',gate_version:'BLUEPRINT_GATE_V1',blueprint_hash:h,evaluated_blueprint_hash:envelope.gate.evaluated_blueprint_hash,approved_blueprint_hash:envelope.approved_blueprint_hash});}
function normalizeProposal(result){if(result?.status==='BLUEPRINT_REVISION_REQUIRED')return {revision_required:true,reason:result.reason||'SessionGraph author reports approved Blueprint cannot be executed under current constraints'};const proposal=result?.proposal??result?.output??result;if(!proposal||typeof proposal!=='object')throw Error('SESSION_AUTHORING_PROPOSAL_REQUIRED');return {proposal,...(result?.session_repair_trace?{session_repair_trace:result.session_repair_trace}:{}),...(result?.ltg_eligibility_diagnostics?{ltg_eligibility_diagnostics:result.ltg_eligibility_diagnostics}:{}),...(result?.worked_critical_repair_diagnostics?{worked_critical_repair_diagnostics:result.worked_critical_repair_diagnostics}:{}),...(result?.direct_repair_diagnostics?{direct_repair_diagnostics:result.direct_repair_diagnostics}:{}),...(result?.ltg_repair_diagnostics?{ltg_repair_diagnostics:result.ltg_repair_diagnostics}:{}),...(result?.preservation_receipt?{preservation_receipt:result.preservation_receipt}:{})};}
function normalizeSemantic(result,code='SESSION_SEMANTIC_REVIEW_REQUIRED'){const value=result?.semantic??result?.audit??result?.output??result;if(!value||typeof value!=='object')throw Error(code);return value;}
async function defaultBlueprintRunner(sources,{blueprintOptions={},blueprintProvider}={}){const {generateShadow}=await import('../project-blueprint-v1/shadow.mjs');return generateShadow(sources,blueprintOptions,blueprintProvider);}
function resultBase({status,stages,projectComposition=null,projectCompositionProvider=null,blueprintEnvelope=null,blueprintApproval=null,graph=null,graphGate=null,criticalGate=null,baseGraphApproval=null,graphApproval=null,repairCount=0,errors=[]}){return {pipeline_version:PIPELINE_VERSION,status,stages,...(projectComposition?{project_composition:projectComposition}:{}),...(projectCompositionProvider?{project_composition_provider:projectCompositionProvider}:{}),blueprint:blueprintEnvelope?.blueprint||null,blueprint_gate:blueprintEnvelope?.gate||null,blueprint_approval:blueprintApproval,session_graph:graph,session_gate:graphGate,session_critical_gate:criticalGate,session_graph_approval:baseGraphApproval,session_approval:graphApproval,repair_count:repairCount,errors};}

function repairSessionScope(findings,graph){
 const sessions=new Set();
 for(const row of findings){
  const scope=typeof row.scope==='string'?/^session=(\d+) activity_id=(\S+)(?: grade=[1-6] pda_id=\S+)?$/.exec(row.scope):null;
  const activityId=typeof row.key==='string'?row.key.split('|',1)[0]:scope?.[2];
  const session=graph.sessions.find(item=>(!scope||item.session_number===Number(scope[1]))&&
   item.activities.some(activity=>activity.activity_id===activityId));
  if(!session)return null;
  sessions.add(session.session_number);
 }
 return [...sessions];
}

function compileErrorSessionScope(proposal,source){
 const defects=collectStructuralSessionDefects(proposal,source);
 if(!defects.length)return null;
 const scope=computeSurgicalRepairScope(proposal,defects,source);
 return scope.global_scope||!scope.affected_sessions.length?null:scope.affected_sessions;
}

function mergeCriticalReviewRetry(original,retry,gate){
 const unlabeled=gate.findings.some(row=>row.claim_type==='audit');
 if(unlabeled)return retry;
 const families={
  WORKED:{field:'worked_audits',key:row=>[row.activity_id,row.grade,row.pda_id].join('|')},
  METHODOLOGY_LINK:{field:'methodology_link_audits',key:row=>[row.activity_id,row.operation].join('|')},
  FUNCTIONAL_LINK:{field:'functional_link_audits',key:row=>[row.activity_id,row.requirement_id].join('|')},
 };
 const merged={...original};
 for(const [family,{field,key}] of Object.entries(families)){
  const missing=gate.findings.filter(row=>row.claim_type===family&&row.status==='NOT_EVALUABLE');
  if(!missing.length||!Array.isArray(retry[field]))continue;
  if(missing.some(row=>row.key==='coverage'))merged[field]=retry[field];
  else{
   const pending=new Set(missing.map(row=>row.key));
   merged[field]=[...original[field].filter(row=>!pending.has(key(row))),...retry[field].filter(row=>pending.has(key(row)))];
  }
 }
 return merged;
}

export async function runShadowPipeline({sources,drivers={},options={}}){
 if(options.providerBudget){
  return withProviderExecutionBudget(options.providerBudget,()=>runShadowPipeline({sources,drivers,options:{...options,providerBudget:undefined}}));
 }
 if(options.stageRecovery)return withStageRecovery({sources,drivers,options},runShadowPipeline);
 const recovery=options.localReviewRecovery;
 if(!recovery){
  const result=await runPipeline({sources,drivers,options});
  if(options.allowLocalPedagogicalRecovery!==true||result.status!=='BLUEPRINT_REVISION_REQUIRED'||!result.blueprint)return result;
  const downstreamRepair={previous_blueprint:result.blueprint,
   triggering_rules:[{rule_id:'SESSION_BLUEPRINT_FEASIBILITY',status:'FAIL',scope:'session_progression',observed:result.reason}],
   instruction:'Corrige la incompatibilidad concreta de ejecución. Conserva la composición y decisiones aprobadas, fuentes, PDA, método, duración y recursos. Revisa sólo el diseño que impide ejecutar las actividades. Describe acciones y evidencias auténticas.'};
  const next=await runPipeline({sources,drivers:{...drivers,projectCompositionProvider:undefined},options:{...options,
   projectCompositionInvoke:undefined,blueprintOptions:{...options.blueprintOptions,
    ...(result.project_composition?{projectComposition:result.project_composition}:{}),downstreamRepair}}});
  return deepFreeze({...next,blueprint_replans:1,stages:[...result.stages,{stage:'BLUEPRINT_REPLAN',status:next.status},...next.stages]});
 }
 if(!exactSourceKeys(sources))throw Error('PIPELINE_REQUIRES_EXACT_SOURCE_ARTIFACTS');
 if(options.workedV2Experimental===true)throw Error('LOCAL_RECOVERY_V2_UNSUPPORTED');
 if(!recovery.store?.exclusive)throw Error('LOCAL_RECOVERY_STORE_REQUIRED');
 if(drivers.sessionCriticalReview?.localRecoveryVersion!=='LOCAL_REVIEW_RECOVERY_V1')throw Error('LOCAL_RECOVERY_SPLIT_DRIVER_REQUIRED');
 return recovery.store.exclusive(async io=>{
  const context=await openLocalReviewRecovery(io,recovery,sources);
  if(context.restored&&options.graphId&&options.graphId!==context.restored.graph.graph_id)throw Error('LOCAL_RECOVERY_GRAPH_ID_MISMATCH');
  const result=await runPipeline({sources,drivers,options},context);
  await context.finish(result);return result;
 });
}
async function runPipeline({sources,drivers={},options={}},recovery=null){
 const restored=recovery?.restored;
 if(!exactSourceKeys(sources))throw Error('PIPELINE_REQUIRES_EXACT_SOURCE_ARTIFACTS');
 const frozenSources=freezeClone(sources),stages=restored?structuredClone(restored.stages):[],errors=[];const blueprintRunner=drivers.blueprintRunner||defaultBlueprintRunner;let blueprintEnvelope;

 let projectComposition=restored?freezeClone(restored.projectComposition):
  options.blueprintOptions?.projectComposition
   ? freezeClone(options.blueprintOptions.projectComposition)
   : null;

 let projectCompositionProviderMeta=restored?.projectCompositionProviderMeta||null,workedV2Comparison=null;
 let reviewRetryUsed=false;

 const pipelineResult=args=>({
  ...resultBase({
   ...args,
   projectComposition,
   projectCompositionProvider:
    projectCompositionProviderMeta
  }),
  ...(workedV2Comparison?{worked_v2_comparison:workedV2Comparison}:{})
 });

 const compositionRunner=restored?null:
  typeof drivers.projectCompositionProvider==='function'
   ? drivers.projectCompositionProvider
   : typeof options.projectCompositionInvoke==='function'
    ? createProjectCompositionProvider({
       invoke:options.projectCompositionInvoke
      })
    : null;

 if(compositionRunner){
  try{
   const candidatePool=
    buildProjectCandidatePool(
     freezeClone(frozenSources)
    );

   stages.push({
    stage:'PROJECT_COMPOSITION_CANDIDATES',
    status:'READY',
    candidate_count:
     Array.isArray(candidatePool?.candidates)
      ? candidatePool.candidates.length
      : null
   });

   const composed=
    await compositionRunner(
     freezeClone(frozenSources),
     freezeClone(candidatePool),
     options.projectCompositionOptions||{}
    );

   if(!composed?.composition){
    throw Error(
     'PROJECT_COMPOSITION_RESULT_REQUIRED'
    );
   }

   projectComposition=
    freezeClone(
     composed.composition
    );

   projectCompositionProviderMeta=
    composed.provider
     ? freezeClone(composed.provider)
     : null;

   stages.push({
    stage:'PROJECT_COMPOSITION',
    status:'COMPOSED',
    composition_id:
     projectComposition.composition_id,
    base_origin:
     projectComposition.base.origin,
    base_project_id:
     projectComposition.base.project_id,
    enrichment_count:
     projectComposition.enrichments.length
   });
  }catch(e){
   errors.push({
    stage:'PROJECT_COMPOSITION',
    ...errorInfo(e),
    ...compositionErrorMetadata(e)
   });

   return deepFreeze(
    pipelineResult({
     status:'PROJECT_COMPOSITION_STAGE_FAILED',
     stages:[
      ...stages,
      {
       stage:'PROJECT_COMPOSITION',
       status:'ERROR'
      }
     ],
     errors
    })
   );
  }
 }
 try{blueprintEnvelope=restored?freezeClone(restored.blueprintEnvelope):await blueprintRunner(freezeClone(frozenSources),{blueprintOptions:{...(options.blueprintOptions||{}),...(projectComposition?{projectComposition}:{})},blueprintProvider:options.blueprintProvider});}catch(e){errors.push({stage:'PROJECT_BLUEPRINT',...errorInfo(e)});return deepFreeze(pipelineResult({status:'BLUEPRINT_STAGE_FAILED',stages:[...stages,{stage:'PROJECT_BLUEPRINT',status:'ERROR'}],projectComposition,projectCompositionProvider:projectCompositionProviderMeta,errors}));}
 if(!restored)stages.push({stage:'PROJECT_BLUEPRINT',status:blueprintEnvelope?.status||'UNKNOWN'});if(blueprintEnvelope?.status!=='APPROVED'){for(const item of blueprintEnvelope?.errors||[])errors.push({stage:'PROJECT_BLUEPRINT_PROVIDER',revision:item?.revision??null,task:item?.task??null,code:item?.code||'PROVIDER_ERROR',message:String(item?.error||item?.message||'Blueprint provider failed').slice(0,1000)});return deepFreeze(pipelineResult({status:'BLUEPRINT_NOT_APPROVED',stages,blueprintEnvelope,errors}));}
 let blueprintApproval;try{blueprintApproval=blueprintApprovalFromEnvelope(blueprintEnvelope);}catch(e){errors.push({stage:'PROJECT_BLUEPRINT_APPROVAL',...errorInfo(e)});return deepFreeze(pipelineResult({status:'BLUEPRINT_STAGE_FAILED',stages:[...stages,{stage:'PROJECT_BLUEPRINT_APPROVAL',status:'ERROR'}],blueprintEnvelope,errors}));}
 if(!restored)stages.push({stage:'PROJECT_BLUEPRINT_APPROVAL',status:'APPROVED',hash:blueprintApproval.approved_blueprint_hash});const authoritativeBlueprint=freezeClone(blueprintEnvelope.blueprint),authoritativeBlueprintHash=hash(authoritativeBlueprint);if(authoritativeBlueprintHash!==blueprintApproval.approved_blueprint_hash)throw Error('PIPELINE_BLUEPRINT_HASH_BINDING_MISMATCH');
 if(!restored&&typeof drivers.sessionAuthor!=='function')return deepFreeze(pipelineResult({status:'SESSION_AUTHOR_DRIVER_REQUIRED',stages,blueprintEnvelope,blueprintApproval,errors}));
 const source={...frozenSources,blueprint:authoritativeBlueprint,approval:blueprintApproval};
 if(options.requireWorkedInventory===true){
  const obligations=approvedEnvelopeObligations(frozenSources,blueprintEnvelope);
  if(!obligations){
   errors.push({stage:'PROJECT_BLUEPRINT_APPROVAL',code:'PDA_OBLIGATION_INVENTORY_UNAVAILABLE'});
   return deepFreeze(pipelineResult({status:'BLUEPRINT_NOT_APPROVED',stages,blueprintEnvelope,errors}));
  }
  source.pdaObligations=obligations;
 }
 const maxRepairs=Number.isInteger(options.maxSessionRepairs)&&options.maxSessionRepairs>=0?Math.min(options.maxSessionRepairs,2):1,graphId=restored?.graph.graph_id||options.graphId||randomUUID();let proposal=restored?.proposal,repairCount=restored?.repairCount||0,graph=null,graphGate=null,criticalGate=null,baseGraphApproval=null,graphApproval=null;
 const authoringContext={sources:frozenSources,blueprint:authoritativeBlueprint,approval:blueprintApproval,
  ...(source.pdaObligations?{pdaObligations:source.pdaObligations}:{})};
 if(!restored)try{const authored=normalizeProposal(await drivers.sessionAuthor(freezeClone(authoringContext)));if(authored.revision_required)return deepFreeze({...pipelineResult({status:'BLUEPRINT_REVISION_REQUIRED',stages:[...stages,{stage:'SESSION_AUTHORING',status:'BLUEPRINT_REVISION_REQUIRED'}],blueprintEnvelope,blueprintApproval,errors}),reason:authored.reason});proposal=authored.proposal;stages.push({stage:'SESSION_AUTHORING',status:'PROPOSED',...(authored.ltg_eligibility_diagnostics?{ltg_eligibility_diagnostics:authored.ltg_eligibility_diagnostics}:{})});}catch(e){errors.push({stage:'SESSION_AUTHORING',...errorInfo(e)});return deepFreeze(pipelineResult({status:'SESSION_AUTHORING_FAILED',stages:[...stages,{stage:'SESSION_AUTHORING',status:'ERROR'}],blueprintEnvelope,blueprintApproval,errors}));}

 for(let attempt=restored?restored.attempt-1:0;attempt<=Math.max(maxRepairs,restored?restored.attempt-1:0);attempt++){
  if(restored)graph=freezeClone(restored.graph);
  else {proposal=normalizeSessionGraphAuthoring(applyDeterministicMechanicalRepairs(proposal,source).proposal,source);
  try{graph=compileSessionGraph(freezeClone(proposal),source,{graph_id:graphId,revision:attempt+1}).graph;stages.push({stage:'SESSION_COMPILE',attempt:attempt+1,status:'PASS',graph_hash:hash(graph)});}catch(e){errors.push({stage:'SESSION_COMPILE',attempt:attempt+1,...errorInfo(e)});stages.push({stage:'SESSION_COMPILE',attempt:attempt+1,status:'FAIL'});if(attempt<maxRepairs&&typeof drivers.sessionRepair==='function'){try{const repairSessionNumbers=options.surgicalSessionRepair===true?compileErrorSessionScope(proposal,source):null;const repaired=normalizeProposal(await drivers.sessionRepair(freezeClone({...authoringContext,previous_proposal:proposal,compile_error:errorInfo(e),...(repairSessionNumbers?{repair_session_numbers:repairSessionNumbers}:{}),...(options.surgicalSessionRepair===true?{surgical_repair:true,repair_attempt:attempt+1}:{}) })));if(repaired.revision_required)return deepFreeze({...pipelineResult({status:'BLUEPRINT_REVISION_REQUIRED',stages:[...stages,{stage:'SESSION_REPAIR',status:'BLUEPRINT_REVISION_REQUIRED'}],blueprintEnvelope,blueprintApproval,repairCount,errors}),reason:repaired.reason});proposal=globalPostRepairPreflight(repaired.proposal,source,{graph_id:graphId,revision:attempt+2,attempt:attempt+2,ltg_repair_diagnostics:repaired.ltg_repair_diagnostics,session_repair_trace:repaired.session_repair_trace});repairCount=attempt+1;stages.push({stage:'SESSION_REPAIR',status:'REPAIRED',...(repaired.ltg_eligibility_diagnostics?{ltg_eligibility_diagnostics:repaired.ltg_eligibility_diagnostics}:{}),...(repaired.direct_repair_diagnostics?{direct_repair_diagnostics:repaired.direct_repair_diagnostics}:{}),...(repaired.ltg_repair_diagnostics?{ltg_repair_diagnostics:repaired.ltg_repair_diagnostics}:{}),...(repaired.preservation_receipt?{preservation_receipt:repaired.preservation_receipt}:{}),reason:'DETERMINISTIC'});continue;}catch(re){errors.push({stage:'SESSION_REPAIR',...errorInfo(re)});return deepFreeze(pipelineResult({status:'SESSION_REPAIR_FAILED',stages:[...stages,{stage:'SESSION_REPAIR',status:'ERROR'}],blueprintEnvelope,blueprintApproval,repairCount,errors}));}}return deepFreeze(pipelineResult({status:'SESSION_GRAPH_CONTRACT_REJECTED',stages,blueprintEnvelope,blueprintApproval,repairCount,errors}));}
  }
  if(hash(authoritativeBlueprint)!==authoritativeBlueprintHash)throw Error('PIPELINE_BLUEPRINT_MUTATED_DURING_SESSION_STAGE');
  const input={...source,graph};let semantic=restored?.semantic,semanticProvider=restored?.semanticProvider||null,criticalAudit;
  if(!restored)try{if(typeof drivers.sessionReview!=='function')throw Error('SESSION_REVIEW_DRIVER_REQUIRED');const request=buildSessionGraphReviewRequest(input);const reviewed=await drivers.sessionReview(freezeClone({input,request}));semantic=normalizeSemantic(reviewed);semanticProvider=reviewed.provider||null;}catch(e){errors.push({stage:'SESSION_REVIEW',attempt:attempt+1,...errorInfo(e)});return deepFreeze(pipelineResult({status:'SESSION_REVIEW_UNAVAILABLE',stages:[...stages,{stage:'SESSION_REVIEW',attempt:attempt+1,status:'UNAVAILABLE'}],blueprintEnvelope,blueprintApproval,graph,repairCount,errors}));}
  if(recovery)await recovery.capture({projectComposition,projectCompositionProviderMeta,blueprintEnvelope,blueprintApproval,graph,proposal,semantic,semanticProvider,repairCount,attempt:attempt+1,stages});
  try{if(typeof drivers.sessionCriticalReview!=='function')throw Error('SESSION_CRITICAL_REVIEW_DRIVER_REQUIRED');const request=buildCriticalClaimsReviewRequest(input);criticalAudit=normalizeSemantic(await drivers.sessionCriticalReview({...freezeClone({input,request}),...(recovery?{recovery}:{})}),'SESSION_CRITICAL_REVIEW_REQUIRED');}catch(e){errors.push({stage:'SESSION_CRITICAL_REVIEW',attempt:attempt+1,...errorInfo(e)});return deepFreeze(pipelineResult({status:'SESSION_REVIEW_UNAVAILABLE',stages:[...stages,{stage:'SESSION_REVIEW',attempt:attempt+1,status:'PASS'},{stage:'SESSION_CRITICAL_REVIEW',attempt:attempt+1,status:'UNAVAILABLE'}],blueprintEnvelope,blueprintApproval,graph,repairCount,errors}));}
  graphGate=sessionGraphGate(input,semantic);criticalGate=criticalClaimsGate(input,criticalAudit);
  const missingGeneral=graphGate.semantic_findings.filter(row=>row.status==='NOT_EVALUABLE');
  const missingCritical=criticalGate.findings.filter(row=>row.status==='NOT_EVALUABLE');
  if(!recovery&&options.allowLocalPedagogicalRecovery===true&&!reviewRetryUsed&&(missingGeneral.length||missingCritical.length)){
   reviewRetryUsed=true;
   try{
    if(missingGeneral.length){
     const request=buildSessionGraphReviewRequest(input);
     const candidate=normalizeSemantic(await drivers.sessionReview(freezeClone({input,request})));
     if(candidate.input_hash===request.input_hash){
      const pending=new Set(missingGeneral.map(row=>row.rule_id));
      semantic={input_hash:request.input_hash,findings:[...graphGate.semantic_findings.filter(row=>!pending.has(row.rule_id)),
       ...(candidate.findings||[]).filter(row=>pending.has(row.rule_id))]};
      graphGate=sessionGraphGate(input,semantic);
     }
    }
    if(missingCritical.length){
     const request=buildCriticalClaimsReviewRequest(input);
     const candidate=normalizeSemantic(await drivers.sessionCriticalReview(freezeClone({input,request})));
     if(candidate.input_hash===request.input_hash){
      criticalAudit=mergeCriticalReviewRetry(criticalAudit,candidate,criticalGate);
      criticalGate=criticalClaimsGate(input,criticalAudit);
     }
    }
   }catch(e){errors.push({stage:'SESSION_REVIEW_RETRY',attempt:attempt+1,code:e.code||'SESSION_REVIEW_RETRY_FAILED'});}
   stages.push({stage:'SESSION_REVIEW_RETRY',attempt:attempt+1,status:graphGate.semantic_findings.some(row=>row.status==='NOT_EVALUABLE')||criticalGate.findings.some(row=>row.status==='NOT_EVALUABLE')?'INCOMPLETE':'COMPLETE'});
  }
  stages.push({stage:'SESSION_GATE',attempt:attempt+1,status:graphGate.status,graph_hash:graphGate.evaluated_graph_hash},{stage:'SESSION_CRITICAL_GATE',attempt:attempt+1,status:criticalGate.status,graph_hash:criticalGate.evaluated_graph_hash});
  if(options.workedV2Experimental===true){
   let v2;
   try{v2=typeof drivers.workedV2Review==='function'?await drivers.workedV2Review(freezeClone({input,request:buildCriticalClaimsReviewRequest(input)})):null;}
   catch{v2=null;}
   const v2Status=['PASS','FAIL','NOT_EVALUABLE'].includes(v2?.status)?v2.status:'NOT_EVALUABLE';
   workedV2Comparison={graph_hash:hash(graph),v1_worked:criticalGate.findings.filter(f=>f.claim_type==='WORKED'),v2:v2||{status:'NOT_EVALUABLE',reason:'WORKED_V2_DRIVER_UNAVAILABLE'}};
   stages.push({stage:'WORKED_V2_EXPERIMENTAL',attempt:attempt+1,status:v2Status,graph_hash:hash(graph)});
   if(v2Status!=='PASS'){
    errors.push({stage:'WORKED_V2_EXPERIMENTAL',attempt:attempt+1,code:v2Status==='FAIL'?'WORKED_V2_PLANNED_COMPONENT_INSUFFICIENT':'WORKED_V2_NOT_EVALUABLE',message:v2?.reason||'WORKED V2 assessment unavailable'});
    return deepFreeze(pipelineResult({status:v2Status==='FAIL'?'SESSION_GRAPH_REJECTED':'SESSION_REVIEW_UNAVAILABLE',stages,blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount,errors}));
   }
  }
  for(const finding of [...(graphGate.deterministic_findings||[]),...(graphGate.semantic_findings||[])].filter(x=>x.status!=='PASS')){
   errors.push({stage:'SESSION_GATE',attempt:attempt+1,rule:finding.rule_id||null,status:finding.status,scope:finding.scope||null,message:String(finding.observed||''),expected:String(finding.expected||'')});
  }
  for(const finding of (criticalGate.findings||[]).filter(x=>x.status!=='PASS')){
   errors.push({stage:'SESSION_CRITICAL_GATE',attempt:attempt+1,rule:finding.claim_type||null,status:finding.status,scope:finding.key||null,message:String(finding.observed||''),expected:String(finding.expected||'')});
  }
  if(graphGate.status==='PASS'&&criticalGate.status==='PASS'){baseGraphApproval=approveSessionGraph(input,graphGate);graphApproval=approvePipelineSessionGraph(input,baseGraphApproval,criticalGate);stages.push({stage:'SESSION_APPROVAL',status:'APPROVED',hash:graphApproval.approved_graph_hash,critical_audit_hash:graphApproval.critical_audit_hash});break;}
  if(graphGate.semantic_findings.some(row=>row.status==='NOT_EVALUABLE')||criticalGate.findings.some(row=>row.status==='NOT_EVALUABLE'))return deepFreeze(pipelineResult({status:'SESSION_REVIEW_UNAVAILABLE',stages,blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount,errors}));
  if(!restored&&attempt===0&&maxRepairs&&typeof drivers.sessionRepair==='function'){
   try{const triggering_rules=[...graphGate.deterministic_findings,...graphGate.semantic_findings,...criticalGate.findings].filter(x=>x.status!=='PASS');const scoped=options.allowLocalPedagogicalRecovery===true&&!recovery?repairSessionScope(triggering_rules,graph):null;const repaired=normalizeProposal(await drivers.sessionRepair(freezeClone({...authoringContext,previous_proposal:proposal,graph,gate:graphGate,critical_gate:criticalGate,critical_audit:criticalAudit,triggering_rules,...(options.surgicalSessionRepair===true?{surgical_repair:true,repair_attempt:attempt+1}:{}),...(scoped?{repair_session_numbers:scoped}:{})})));if(repaired.revision_required)return deepFreeze({...pipelineResult({status:'BLUEPRINT_REVISION_REQUIRED',stages:[...stages,{stage:'SESSION_REPAIR',status:'BLUEPRINT_REVISION_REQUIRED'}],blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount,errors}),reason:repaired.reason});const merged=preserveUnaffectedSessions(proposal,repaired.proposal,scoped);
   // A different revision number alone cannot supply new evidence for a failed gate.
   if(options.surgicalSessionRepair===true&&hash(merged)===hash(proposal)){
    stages.push({stage:'SESSION_REPAIR',status:'NO_CHANGE'});
    return deepFreeze(pipelineResult({status:'SESSION_GRAPH_REJECTED',stages,blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount:attempt+1,errors}));
   }
   proposal=globalPostRepairPreflight(merged,source,{graph_id:graphId,revision:attempt+2,attempt:attempt+2,ltg_repair_diagnostics:repaired.ltg_repair_diagnostics,session_repair_trace:repaired.session_repair_trace});repairCount=1;stages.push({stage:'SESSION_REPAIR',status:'REPAIRED',...(repaired.worked_critical_repair_diagnostics?{worked_critical_repair_diagnostics:repaired.worked_critical_repair_diagnostics}:{}),reason:criticalGate.status==='FAIL'?'CRITICAL_SEMANTIC':'SEMANTIC'});continue;}catch(e){errors.push({stage:'SESSION_REPAIR',...errorInfo(e)});return deepFreeze(pipelineResult({status:'SESSION_REPAIR_FAILED',stages:[...stages,{stage:'SESSION_REPAIR',status:'ERROR'}],blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount,errors}));}
  }
  return deepFreeze(pipelineResult({status:'SESSION_GRAPH_REJECTED',stages,blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount,errors}));
 }
 if(!graphApproval)return deepFreeze(pipelineResult({status:'SESSION_GRAPH_REJECTED',stages,blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,repairCount,errors}));
 const teacherPlan=projectTeacherPlan({blueprint:authoritativeBlueprint,blueprintApproval,graph,graphApproval});stages.push({stage:'TEACHER_PROJECTION',status:'READY'});return deepFreeze({...pipelineResult({status:'READY_FOR_TEACHER',stages,blueprintEnvelope,blueprintApproval,graph,graphGate,criticalGate,baseGraphApproval,graphApproval,repairCount,errors}),teacher_plan:teacherPlan});
}
