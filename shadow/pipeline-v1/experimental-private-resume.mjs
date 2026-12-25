// Server-only LAB coordination. Not mounted in HTTP; disabled by default.
import {hash} from '../project-blueprint-v1/contracts.mjs';
import {verifyStageChain} from './stage-recovery.mjs';
import {runShadowPipeline} from './pipeline.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle,validateLabPostgresRecoveryBundle} from './lab-postgres-canonical-context.mjs';
import {openCanonicalRecoveryContext,localReviewCodeVersion} from './local-review-checkpoint.mjs';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const runUuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const blocked=reason=>({status:'BLOCKED',reason,recovery_authorized:false,generation_authorized:false});
// A completed, rejected repair is not a transient provider failure. Never
// confuse a pending receipt, an exhausted lease or a crashed worker with it.
export function sessionRejection(result,checkpoint,revision){
 if(result?.status==='SESSION_REVIEW_UNAVAILABLE'&&checkpoint&&!checkpoint.final){
  const review=checkpoint.review_state?.data;
  const missing=[...(result.session_gate?.semantic_findings??[]),...(result.session_critical_gate?.findings??[])].filter(row=>row.status==='NOT_EVALUABLE');
  // Only a sealed, evaluated graph can be terminal. A timeout, a lost ACK
  // or an unresolved family must remain resumable using its original request.
  if(!missing.length||review?.final_status!==result.status||!result.session_graph||
     checkpoint.review_state.digest!==hash(review)||review.snapshot?.graph_hash!==hash(result.session_graph)||
     !review.snapshot.graph||hash(review.snapshot.graph)!==review.snapshot.graph_hash||
     Object.values(checkpoint.provider_operations??{}).some(op=>!['COMPLETED','FAILED'].includes(op.state))||
     !['WORKED','FUNCTIONAL','METHODOLOGY'].every(name=>{
      const f=review.families?.[name];
      return f?.status==='COMPLETED'&&f.focus===name&&f.request_id&&f.request_id===f.result?.provider?.request_id&&
       f.result.provider.focus===name&&review.code_version&&f.code_version===review.code_version&&
       f.input_hash&&f.input_hash===result.session_critical_gate?.input_hash&&f.result_hash===hash(f.result);
     }))return null;
  const kinds=['WORKED','FUNCTIONAL_LINK','METHODOLOGY_LINK'].filter(type=>missing.some(m=>m.claim_type===type));
  return {...blocked('SESSION_REVIEW_UNVERIFIABLE'),terminal:true,
   diagnosticCode:kinds.length===1?'R5_REVIEW_'+kinds[0]+'_UNVERIFIABLE':'R5_REVIEW_UNVERIFIABLE',stage:'SESSION_REVIEW',revision};
 }
 if(!checkpoint||checkpoint.final||!['SESSION_GRAPH_CONTRACT_REJECTED','SESSION_REPAIR_FAILED','SESSION_AUTHORING_FAILED'].includes(result?.status))return null;
 const ops=Object.values(checkpoint.provider_operations??{});
 if(ops.some(op=>!['COMPLETED','FAILED'].includes(op.state)))return null;
 const last=Object.values(checkpoint.stages).sort((a,b)=>a.sequence-b.sequence).at(-1);
 if(!['SESSION_AUTHORING','SESSION_REPAIR'].includes(last?.stage))return null;
 const error=result.errors?.at(-1);
 const sealed=last.operation==='COMPLETED'&&last.validation==='REJECTED'&&last.output_hash===hash(last.artifact);
 const invalidResponse=last.operation==='PENDING'&&ops.some(op=>op.family===last.stage&&op.state==='COMPLETED')&&
  (error?.repair_local_validation?.provider_responded===true||error?.code==='SESSION_GRAPH_AUTHORING_INVALID');
 if(!sealed&&!invalidResponse)return null;
 const rule=/^SGD-\d{3}$/.test(error?.rule??'')?error.rule.replace('-','_'):'CONTRACT';
 return {...blocked('PIPELINE_PEDAGOGICAL_REJECTED'),terminal:true,diagnosticCode:'R5_SESSION_'+rule+'_REJECTED',stage:last.stage,revision};
}
export function createExperimentalPrivateResumer({enabled=false,ownershipBoundary,openPrivateScope,versions,executionOptions={},diagnostic=()=>{}}={}){
 return async({authorization,run_id,attempt_id,publicResult}={})=>{
  if(enabled!==true)return blocked('EXPERIMENT_DISABLED');
  if(publicResult?.code==='LAB_EVIDENCE_BLOCKED')return blocked('LAB_EVIDENCE_BLOCKED');
  if(!runUuid(run_id)||!uuid(attempt_id))return blocked('IDENTITY_REQUIRED');
  // No owner, sources, artifacts, store or driver is accepted from request data.
  let proof;
  try{proof=await ownershipBoundary.verify({authorization,run_id});}catch{return blocked('AUTHORIZATION_FAILED');}
  try{return await ownershipBoundary.transaction(proof,async identity=>{
   const scope=await openPrivateScope(Object.freeze({...identity,attempt_id,authorization}),identity);
   if(!scope?.transport||!scope.store?.exclusive)throw Error('PRIVATE_SCOPE_REQUIRED');
   try{
   const spec={transport:scope.transport,runId:run_id,attemptId:attempt_id,labOnly:true};
   const deliveredBundle=typeof scope.readBundle==='function'
    ? await scope.readBundle(Object.freeze({run_id,attempt_id,owner:identity.owner,authorization}))
    : (await readLabPostgresRecoveryBundle(spec)).source_bundle;
   const bundle=validateLabPostgresRecoveryBundle(deliveredBundle,run_id,attempt_id);
   const canonicalStore=typeof scope.readBundle==='function'
    ? Object.freeze({exclusive:fn=>fn({read:async()=>structuredClone(bundle.context),write:async()=>{throw Error('CANONICAL_CONTEXT_IMMUTABLE');}})})
    : createLabPostgresCanonicalContext(spec);
   const context=await openCanonicalRecoveryContext({store:canonicalStore,owner:identity.owner,run_id,versions});
   if(bundle.context.digest!==hash(context))throw Error('CHECKPOINT_DIGEST_MISMATCH');
   if(bundle.checkpoint.data.bindings.code_version!==localReviewCodeVersion())throw Error('RECOVERY_VERSION_OR_BINDING_MISMATCH');
   verifyStageChain(bundle.checkpoint.data);
   let durable=bundle.checkpoint.data,revision=bundle.revision;
   const receipts=new Map();
   for(const op of Object.values(bundle.checkpoint.data.provider_operations??{})){
    if(['COMPLETED','FAILED','RESERVED'].includes(op.state))continue;
    if(op.result&&op.result_hash!==hash(op.result))throw Error('RECEIPT_DIGEST_MISMATCH');
    const receipt=op.result?{request_id:op.request_id,family:op.family,input_hash:op.input_hash,version:op.version,committed:true,result:op.result}:await scope.readDurableResult?.(Object.freeze({request_id:op.request_id,family:op.family,input_hash:op.input_hash,version:op.version}));
    if(!receipt)return blocked('DURABLE_RESULT_UNAVAILABLE');
    if(receipt.request_id!==op.request_id||receipt.family!==op.family||receipt.input_hash!==op.input_hash||receipt.version!==op.version||receipt.committed!==true)throw Error('RECEIPT_BINDING_MISMATCH');
    const r=receipt.result;
    if(r?.http_status!==200||!r.body||r.body.code==='SHADOW_EXECUTION_FAILED'||r.body.output?.input_hash!==op.input_hash)return blocked('DURABLE_RESULT_NOT_SUCCESSFUL');
    // This confirms transport evidence, never semantic sufficiency. Existing
    // drivers parse the original result and all existing gates run afterwards.
    receipts.set(op.request_id,structuredClone(r));
   }
   let first=true;
   const store={exclusive:fn=>scope.store.exclusive(async io=>{
    if(typeof io.guard!=='function')throw Error('LEASE_GUARD_REQUIRED');
    const current=await io.read();
    if(!current||current.digest!==bundle.checkpoint.digest||hash(current.data)!==current.digest||io.revision!==bundle.revision)throw Error('CHECKPOINT_CHANGED');
    if(!current.data.final||receipts.size)await io.guard(); // Active lease, fencing and expected revision from SQL store.
    if(receipts.size){
     const updated=structuredClone(current.data);
     for(const [id,result]of receipts){const op=updated.provider_operations[id];op.result=result;op.result_hash=hash(result);op.state='COMPLETED';}
     await io.write(updated); // COMMIT before pipeline consumes reconciled response.
     current.data=updated;current.digest=hash(updated);
    }
    durable=current.data;revision=io.revision;
    return fn({...io,read:async()=>{if(first){first=false;return current;}return io.read();},
     write:async data=>{
      const committed=await io.write(data);
      durable=structuredClone(data);revision=io.revision;
      return committed;
     }});
   })};
   const graphId=bundle.checkpoint.data.graph_id;
   if(typeof graphId!=='string'||!graphId)throw Error('RECOVERY_GRAPH_ID_REQUIRED');
   // The graph ID is restored only from the integrity-checked durable bundle;
   // it is part of the original execution-options binding and cannot come
   // from the caller during resume.
   const pipelineContext=typeof scope.createPipelineContext==='function'?await scope.createPipelineContext(context.sources):null;
   const drivers=pipelineContext?.drivers??scope.drivers;
   const runOptions={...executionOptions,...pipelineContext?.options,graphId,...(pipelineContext?.options?.blueprintOptions?{blueprintOptions:pipelineContext.options.blueprintOptions}:{})};
   if(!drivers)throw Error('RECOVERY_DRIVERS_UNAVAILABLE');
   const result=await runShadowPipeline({drivers,options:{...runOptions,stageRecovery:{labOnly:true,owner:identity.owner,run_id,attempt_id,versions,store,protocol:scope.protocol,providerOperations:true,canonicalContext:{store:canonicalStore}}}});
   if(result.status==='READY_FOR_TEACHER')return {status:'LOCAL_READY',result,sources:context.sources};
   const rejection=sessionRejection(result,durable,revision);
   if(rejection)return rejection;
   if(result.status==='SESSION_REVIEW_UNAVAILABLE')return blocked('SESSION_REVIEW_INCOMPLETE');
   const pedagogicalRejection=result.status==='BLUEPRINT_REVISION_REQUIRED'||
    (result.status==='BLUEPRINT_NOT_APPROVED'&&result.blueprint_gate?.status==='FAIL')||
    (result.status==='SESSION_GRAPH_REJECTED'&&[result.session_gate?.status,result.session_critical_gate?.status].includes('FAIL'));
   const blueprintNotApproved=result.status==='BLUEPRINT_NOT_APPROVED';
   const sealedBlueprintStageFailure=result.status==='BLUEPRINT_STAGE_FAILED'&&Array.isArray(result.errors)&&result.errors.some(e=>['STAGE_BLUEPRINT_FULL_APPROVAL_REQUIRED','STAGE_CHECKPOINT_INCOMPLETE','STAGE_BLUEPRINT_GATE_REJECTED'].includes(e?.message||e?.code));
   return {...blocked(pedagogicalRejection?'PIPELINE_PEDAGOGICAL_REJECTED':'PIPELINE_NOT_READY'),...(pedagogicalRejection||blueprintNotApproved||sealedBlueprintStageFailure?{terminal:true,diagnosticCode:sealedBlueprintStageFailure?(result.errors.find(e=>['STAGE_BLUEPRINT_FULL_APPROVAL_REQUIRED','STAGE_CHECKPOINT_INCOMPLETE','STAGE_BLUEPRINT_GATE_REJECTED'].includes(e?.message||e?.code))?.message||'STAGE_BLUEPRINT_FULL_APPROVAL_REQUIRED'):undefined,stage:result.status?.startsWith('SESSION')?'SESSION_REVIEW':'PROJECT_BLUEPRINT'}:{})};
   }finally{try{await scope.close?.();}catch{}}
  });}catch(error){
   // Optional server-side diagnostics contain a code only; never forward
   // exception messages, payloads, SQL or credentials to a caller/log.
   const raw=error?.code??error?.message,code=typeof raw==='string'&&/^[0-9A-Z]{5}$/.test(raw)?`SQLSTATE_${raw}`:typeof raw==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(raw)?raw:'UNCLASSIFIED';
   const detail=typeof error?.message==='string'&&/^(?:RECOVERY_[A-Z0-9_]+|R5_[A-Z0-9_]+|CANONICAL_CONTEXT_[A-Z0-9_]+|CHECKPOINT_[A-Z0-9_]+|PROVIDER_[A-Z0-9_]+|INVALID_[A-Z0-9_]+|STALE_[A-Z0-9_]+|IMMUTABLE_[A-Z0-9_]+|UNCERTAIN_[A-Z0-9_]+|STAGE_[A-Z0-9_]+|FINAL_GATES_REQUIRED)$/.test(error.message)?error.message:undefined;
   try{diagnostic(Object.freeze({code,...(detail?{detail}:{})}));}catch{}
   if(error?.code==='RECOVERY_BUSY'||error?.message==='RECOVERY_BUSY')return blocked('RECOVERY_BUSY');
   if(['CANONICAL_CONTEXT_VERSION_MISMATCH','STAGE_CHECKPOINT_INCOMPATIBLE_DESCENDANTS','RECOVERY_VERSION_OR_BINDING_MISMATCH'].includes(code))return blocked('VERSION_INCOMPATIBLE');
   if(['STAGE_CHECKPOINT_CORRUPT','PROVIDER_RESERVATION_CONFLICT','PROVIDER_DURABLE_RESULT_INVALID','RECEIPT_BINDING_MISMATCH','STAGE_DEPENDENCY_INCOMPATIBLE','CHECKPOINT_DIGEST_MISMATCH','RECEIPT_DIGEST_MISMATCH','PROVIDER_RESULT_DIGEST_MISMATCH','STAGE_CHECKPOINT_INCOMPLETE'].includes(code))return blocked('INTEGRITY_BLOCKED');
   const sealedIncomplete=['STAGE_BLUEPRINT_FULL_APPROVAL_REQUIRED','STAGE_BLUEPRINT_GATE_REJECTED'].includes(code);
   return {...blocked('PRIVATE_EVIDENCE_OR_EXECUTION_REJECTED'),...(sealedIncomplete?{terminal:true,diagnosticCode:code,stage:'PROJECT_BLUEPRINT'}:{})};
  }
 };
}
