import {approvedEnvelopeObligations} from '../project-blueprint-v1/semantic-evidence.mjs';
// Opt-in laboratory extension of the existing pipeline/store, never HTTP mounted.
import {randomUUID} from 'node:crypto';
import {hash,deepFreeze} from '../project-blueprint-v1/contracts.mjs';
import {validateProjectComposition} from '../project-composition-v1/composition.mjs';
import {blueprintGate} from '../project-blueprint-v1/gate.mjs';
import {normalizeSessionGraphAuthoring} from '../session-graph-v1/authoring.mjs';
import {compileSessionGraph} from '../session-graph-v1/session-graph.mjs';
import {validateCompiledSessionGraph} from '../session-graph-v1/session-graph.mjs';
import {sessionGraphGate} from '../session-graph-v1/gate.mjs';
import {criticalClaimsGate,buildCriticalClaimsReviewRequest} from './critical-audit.mjs';
import {localReviewCodeVersion,openCanonicalRecoveryContext} from './local-review-checkpoint.mjs';
import {withProviderOperations} from './provider-operations.mjs';
// Shared by the read-only pre-lease inspection and the fenced replay.
// A provider receipt proves delivery only. It cannot promote a rejected stage.
export function verifyStageChain(state){
   if(state?.version!==STAGE_CHECKPOINT_VERSION||!state.stages||Array.isArray(state.stages))throw Error('STAGE_CHECKPOINT_INCOMPATIBLE_DESCENDANTS');
   if(state.review_state&&(state.review_state.data==null||state.review_state.digest!==hash(state.review_state.data)))throw Error('STAGE_CHECKPOINT_CORRUPT');
   if(state.final&&(state.final.validation!=='VALID'||!state.final.artifact||state.final.output_hash!==hash(state.final.artifact)))throw Error('STAGE_CHECKPOINT_CORRUPT');
   const entries=Object.entries(state.stages||{}),sequences=entries.map(([,r])=>r.sequence).sort((a,b)=>a-b);
   if(sequences.some((value,i)=>value!==i+1))throw Error('STAGE_DEPENDENCY_INCOMPATIBLE');
   for(const [key,record] of entries){
    if(!Object.values(names).includes(record.stage)||!['PENDING','ACCEPTED','COMPLETED','FAILED'].includes(record.operation))throw Error('STAGE_CHECKPOINT_CORRUPT');
    if(record.operation!=='COMPLETED'&&(record.artifact!=null||record.output_hash!=null||record.validation==='VALID'))throw Error('STAGE_CHECKPOINT_CORRUPT');
    const dependencies=Object.fromEntries(entries.filter(([k,r])=>k!==key&&r.sequence<record.sequence).map(([k,r])=>[k,r.output_hash??null]));
    if(hash(record.dependencies)!==hash(dependencies))throw Error('STAGE_DEPENDENCY_INCOMPATIBLE');
   }
   for(const record of Object.values(state.stages||{}))if(record.operation==='COMPLETED'&&(stageCheckpointState(record)==='INCOMPLETE'||record.compiled_graph&&record.compiled_graph_hash!==hash(record.compiled_graph)))throw Error('STAGE_CHECKPOINT_INCOMPLETE');
   for(const [id,op] of Object.entries(state.provider_operations??{})){
    if(id!==op.request_id||!['PENDING','SENT','UNKNOWN','ACCEPTED','RESERVED','FAILED','COMPLETED'].includes(op.state))throw Error('PROVIDER_RESERVATION_CONFLICT');
    if(op.result!=null&&op.result_hash!==hash(op.result))throw Error('PROVIDER_RESULT_DIGEST_MISMATCH');
    if(op.state==='COMPLETED'&&(!op.result||op.result.http_status!==200||!op.result.body?.output||op.result.body.code==='SHADOW_EXECUTION_FAILED'))throw Error('PROVIDER_DURABLE_RESULT_INVALID');
    if(op.result?.body?.output?.input_hash!=null&&op.result.body.output.input_hash!==op.input_hash)throw Error('PROVIDER_RESULT_DIGEST_MISMATCH');
    if(op.state==='RESERVED'&&op.result!=null)throw Error('PROVIDER_RESERVATION_CONFLICT');
   }
}

export const STAGE_CHECKPOINT_VERSION='PIPELINE_STAGE_CHECKPOINT_V1';
const clone=x=>structuredClone(x);
// Construct the same empty, valid first checkpoint for an initial attempt and
// for runShadowPipeline. Keeping this in the existing stage-recovery module
// prevents a separate initializer from inventing a parallel checkpoint shape.
export function buildInitialStageCheckpoint({sources,options={},config,canonicalContext=null,graphId,initialization=null}={}){
 if(!sources||!config?.owner||!config?.run_id||!config?.attempt_id||!config?.versions||!graphId)throw Error('STAGE_INITIAL_CHECKPOINT_BINDING_REQUIRED');
 const bindings={owner:config.owner,run_id:config.run_id,attempt_id:config.attempt_id,sources_hash:hash(sources),versions:config.versions,code_version:localReviewCodeVersion(),...(canonicalContext?{canonical_context_hash:hash(canonicalContext)}:{}),execution_options_hash:hash({providerOperations:config.providerOperations===true,graphId:options.graphId??null,maxSessionRepairs:options.maxSessionRepairs??1,blueprintOptions:options.blueprintOptions??null,projectCompositionOptions:options.projectCompositionOptions??null})};
 return {version:STAGE_CHECKPOINT_VERSION,bindings,sources:clone(sources),graph_id:graphId,stages:{},review_state:null,final:null,...(initialization?{initialization:clone(initialization)}:{})};
}
const names={projectCompositionProvider:'PROJECT_COMPOSITION',blueprintRunner:'PROJECT_BLUEPRINT',sessionAuthor:'SESSION_AUTHORING',sessionRepair:'SESSION_REPAIR',sessionReview:'SESSION_REVIEW'};
const authorGraph=(name,result,args,graphId)=>{
 const ctx=args[0],source={...ctx.sources,blueprint:ctx.blueprint,approval:ctx.approval};
 const rev=name==='sessionRepair'?(Number.isInteger(ctx.repair_attempt)&&ctx.repair_attempt>=1?ctx.repair_attempt+1:2):1;
 return compileSessionGraph(normalizeSessionGraphAuthoring(result.proposal??result.output??result,source),source,{graph_id:graphId,revision:rev}).graph;
};
export function stageCheckpointState(record,expectedInputHash=null){
 if(!record)return 'ABSENT';
 if(expectedInputHash&&record.input_hash!==expectedInputHash)return 'INCOMPATIBLE';
 if(record.operation==='PENDING'||record.operation==='ACCEPTED')return 'IN_PROGRESS';
 if(record.operation==='FAILED')return record.recoverable===true?'FAILED_RECOVERABLE':'FAILED';
 if(!record.artifact||record.output_hash!==hash(record.artifact))return 'INCOMPLETE';
 return record.validation==='VALID'?'VALID':record.validation==='REJECTED'?'REJECTED':'INCOMPLETE';
}
function checkArtifact(name,artifact,args,graphId){
 if(name==='projectCompositionProvider'){validateProjectComposition(artifact.composition,args[0]);return 'VALID';}
 if(name==='blueprintRunner'){
  const bp=artifact.blueprint,semantic=artifact.revisions?.findLast(r=>r.blueprint&&hash(r.blueprint)===hash(bp))?.semantic;
  if(artifact.status!=='APPROVED'||!bp||artifact.approved_blueprint_hash!==hash(bp)||!semantic)throw Error('STAGE_BLUEPRINT_FULL_APPROVAL_REQUIRED');
  const gate=blueprintGate({...args[0],blueprint:bp},semantic);
  if(gate.status!=='PASS'||artifact.gate?.status!=='PASS'||artifact.gate.evaluated_blueprint_hash!==hash(bp))throw Error('STAGE_BLUEPRINT_GATE_REJECTED');
  return 'VALID';
 }
 if(name==='sessionReview')return sessionGraphGate(args[0].input,artifact.semantic??artifact.audit??artifact.output??artifact).status==='PASS'?'VALID':'REJECTED';
 const ctx=args[0],source={...ctx.sources,blueprint:ctx.blueprint,approval:ctx.approval};
 const proposal=artifact.proposal??artifact.output??artifact;
 if(artifact.status==='BLUEPRINT_REVISION_REQUIRED')return 'REJECTED';
 const rev=name==='sessionRepair'?(Number.isInteger(ctx.repair_attempt)&&ctx.repair_attempt>=1?ctx.repair_attempt+1:2):1;
 try{compileSessionGraph(normalizeSessionGraphAuthoring(proposal,source),source,{graph_id:graphId,revision:rev});}catch{return 'REJECTED';}
 return 'VALID'; // Authoring/compile contract only; not pedagogical approval.
}
export async function withStageRecovery({sources,drivers,options},continuePipeline){
 const config=options.stageRecovery;
 if(!config?.labOnly||!config.store?.exclusive||!config.owner||!config.run_id||!config.attempt_id||!config.versions||!config.protocol?.prepare||!config.protocol?.recover)throw Error('STAGE_RECOVERY_LAB_CONTRACT_REQUIRED');
 if(options.localReviewRecovery||options.workedV2Experimental)throw Error('STAGE_RECOVERY_OPTIONS_INCOMPATIBLE');
 if(drivers.sessionCriticalReview?.localRecoveryVersion!=='LOCAL_REVIEW_RECOVERY_V1')throw Error('STAGE_RECOVERY_EXISTING_SPLIT_DRIVER_REQUIRED');
 let canonicalContext=null;
 if(config.canonicalContext){
  const contextStore=config.canonicalContext.store;
  if(contextStore===config.store||contextStore?.path&&config.store.path&&contextStore.path.toLowerCase()===config.store.path.toLowerCase())throw Error('CANONICAL_CONTEXT_INDEPENDENT_STORE_REQUIRED');
  canonicalContext=await openCanonicalRecoveryContext({...config.canonicalContext,owner:config.owner,run_id:config.run_id,versions:config.versions,sources});
  sources=canonicalContext.sources;
 }
 return config.store.exclusive(async io=>{
  const graphId=options.graphId||randomUUID();
  const initialState=()=>buildInitialStageCheckpoint({sources,options,config,canonicalContext,graphId});
  const bindings=initialState().bindings;
  const stored=await io.read();let state;
  if(stored){
   if(stored.digest!==hash(stored.data))throw Error('STAGE_CHECKPOINT_CORRUPT');
   state=clone(stored.data);
   if(state.version!==STAGE_CHECKPOINT_VERSION||hash(state.bindings)!==hash(bindings)||hash(state.sources)!==bindings.sources_hash)throw Error('STAGE_CHECKPOINT_INCOMPATIBLE_DESCENDANTS');
   if(options.graphId&&options.graphId!==state.graph_id)throw Error('STAGE_GRAPH_ID_MISMATCH');
   verifyStageChain(state);
  }else{
   state=initialState();
   await io.guard?.();await io.write(state);
  }
  const save=async()=>{await io.guard?.();await io.write(clone(state));};
  const providerContext={state,save,guard:()=>io.guard?.(),manualRetryOf:config.manualRetryOf};
  const assertStageOperations=stage=>{if(Object.values(state.provider_operations??{}).some(r=>r.family===stage&&!['COMPLETED','FAILED'].includes(r.state)))throw Error('STAGE_PROVIDER_OPERATION_UNCONFIRMED');};
  const wrapped={...drivers};
  for(const [name,stage] of Object.entries(names))if(typeof drivers[name]==='function')wrapped[name]=async(...args)=>{
   const input_hash=hash({sources_hash:bindings.sources_hash,stage,input:args[0],...(name==='blueprintRunner'?{projectComposition:args[1]?.blueprintOptions?.projectComposition??null}:{})});
   const key=stage+':'+input_hash;
   let record=state.stages[key],result;
   if(record){
    if(record.stage!==stage||record.input_hash!==input_hash||hash(record.dependencies)!==hash(Object.fromEntries(Object.entries(state.stages).filter(([k])=>k!==key&&state.stages[k].sequence<record.sequence).map(([k,v])=>[k,v.output_hash??null]))))throw Error('STAGE_DEPENDENCY_INCOMPATIBLE');
    if(record.operation==='COMPLETED'){
     assertStageOperations(stage);
     if(stageCheckpointState(record)==='INCOMPLETE')throw Error('STAGE_CHECKPOINT_INCOMPLETE');
     checkArtifact(name,record.artifact,args,state.graph_id);
     if(record.compiled_graph_hash&&record.compiled_graph_hash!==hash(authorGraph(name,record.artifact,args,state.graph_id)))throw Error('STAGE_COMPILED_GRAPH_MISMATCH');
     return deepFreeze(clone(record.artifact));
    }
    if(record.operation==='FAILED')throw Error(record.recoverable?'STAGE_OPERATION_RETRY_REQUIRES_AUTHORIZATION':'STAGE_OPERATION_DEFINITIVE_FAILURE');
    await io.guard?.();
    // Real adapters resolve stable wire IDs and read existing results; missing
    // operations cannot be sent while recovering an ambiguous stage.
    const recovered=config.providerOperations===true
     ?{status:'COMPLETED',request_id:record.request_id,input_hash,stage,versions_hash:hash(config.versions),artifact:await withProviderOperations({...providerContext,recoverOnly:true,allowNewReservationDuringRecovery:true},()=>drivers[name](...args))}
     :await config.protocol.recover({stage,request_id:record.request_id,input_hash});
    if(recovered?.status==='FAILED'){record.operation='FAILED';record.recoverable=recovered.recoverable===true;await save();throw Error('STAGE_OPERATION_FAILED_NO_RESEND');}
    if(recovered?.status==='ACCEPTED'&&record.operation!=='ACCEPTED'){record.operation='ACCEPTED';await save();}
    if(recovered?.status!=='COMPLETED')throw Error('STAGE_OPERATION_PENDING_NO_RESEND');
    if(recovered.request_id!==record.request_id||recovered.input_hash!==input_hash||recovered.stage!==stage||recovered.versions_hash!==hash(config.versions))throw Error('STAGE_DURABLE_RESULT_BINDING');
    result=recovered.artifact;
   }else{
    const prepared=await config.protocol.prepare({stage,input_hash,args,invoke:()=>drivers[name](...args)});
    if(typeof prepared?.request_id!=='string'||!prepared.request_id||typeof prepared.invoke!=='function'||Object.values(state.stages).some(r=>r.request_id===prepared.request_id))throw Error('STAGE_OPERATION_ID_REQUIRED');
    record={stage,input_hash,request_id:prepared.request_id,operation:'PENDING',sequence:Object.keys(state.stages).length+1,dependencies:Object.fromEntries(Object.entries(state.stages).map(([k,v])=>[k,v.output_hash??null])),artifact:null,output_hash:null};
    state.stages[key]=record;
    await save(); // Durable publication MUST complete before invoke; never resend PENDING.
    await config.testHooks?.afterReservation?.(clone(record));
    await io.guard?.();
    result=await prepared.invoke();
    await config.testHooks?.afterResponse?.(clone(record));
   }
   let validation;
   assertStageOperations(stage);
   try{validation=checkArtifact(name,result,args,state.graph_id);}catch(error){
    // Preserve the response for diagnosis, but it is never reusable as VALID.
    record.operation='COMPLETED';record.artifact=clone(result);record.output_hash=hash(result);record.validation='INCOMPLETE';await save();throw error;
   }
   record.operation='COMPLETED';record.artifact=clone(result);record.output_hash=hash(result);record.validation=validation;
   if(validation==='VALID'&&['sessionAuthor','sessionRepair'].includes(name)){record.compiled_graph=authorGraph(name,result,args,state.graph_id);record.compiled_graph_hash=hash(record.compiled_graph);}
   await save();await config.testHooks?.afterCheckpoint?.(clone(record));
   return result;
  };
  const reviewStore={exclusive:async fn=>fn({read:async()=>{
   if(!state.review_state?.data?.snapshot)return null;
   if(state.review_state.data.finished&&!state.final){const view=clone(state.review_state);view.data.finished=false;view.digest=hash(view.data);return view;}
   return state.review_state;
  },write:async data=>{for(const r of Object.values(data.families??{})){const op=state.provider_operations?.[r.request_id];if(r.status==='COMPLETED'&&op&&op.state!=='COMPLETED')throw Error('STAGE_PROVIDER_OPERATION_UNCONFIRMED');}state.review_state={data:clone(data),digest:hash(data)};await save();},guard:()=>io.guard?.()})};
  const snapshot=state.review_state?.data?.snapshot;
  if(state.final||state.review_state?.data?.finished){
   if(Object.values(state.provider_operations??{}).some(r=>!['COMPLETED','FAILED'].includes(r.state)))throw Error('STAGE_PROVIDER_OPERATIONS_UNRESOLVED');
   if(!snapshot||state.final&&state.final.output_hash!==hash(state.final.artifact))throw Error('STAGE_FINAL_INCOMPLETE');
   const input={...state.sources,blueprint:snapshot.blueprintEnvelope.blueprint,approval:snapshot.blueprintApproval,graph:snapshot.graph};
   validateProjectComposition(snapshot.projectComposition,state.sources);
   checkArtifact('blueprintRunner',snapshot.blueprintEnvelope,[state.sources],state.graph_id);
   if(options.requireWorkedInventory===true){
    const obligations=approvedEnvelopeObligations(state.sources,snapshot.blueprintEnvelope);
    if(!obligations)throw Error('STAGE_FINAL_PDA_OBLIGATION_INVENTORY_UNAVAILABLE');
    input.pdaObligations=obligations;
   }
   validateCompiledSessionGraph(snapshot.graph,input);
   const families=state.review_state.data.families,request=buildCriticalClaimsReviewRequest(input);
   for(const focus of ['WORKED','METHODOLOGY','FUNCTIONAL']){const f=families[focus];if(f?.status!=='COMPLETED'||f.input_hash!==request.input_hash||f.code_version!==bindings.code_version||f.result_hash!==hash(f.result)||f.result?.provider?.request_id!==f.request_id||f.result?.provider?.focus!==focus)throw Error('STAGE_FINAL_REVIEW_INCOMPLETE');}
   const audit={input_hash:request.input_hash,worked_audits:families.WORKED?.result?.rows,methodology_link_audits:families.METHODOLOGY?.result?.rows,functional_link_audits:families.FUNCTIONAL?.result?.rows};
   if(sessionGraphGate(input,snapshot.semantic).status!=='PASS'||criticalClaimsGate(input,audit).status!=='PASS'||state.final&&hash(state.final.artifact.session_graph)!==hash(snapshot.graph))throw Error('STAGE_FINAL_GATE_REJECTED');
   if(state.final)return deepFreeze(clone(state.final.artifact));
  }
  // Never fall through to the default network provider outside the reservation protocol.
  if(['projectCompositionProvider','blueprintRunner','sessionAuthor','sessionReview'].some(name=>typeof drivers[name]!=='function'))throw Error('STAGE_EXPLICIT_DRIVERS_REQUIRED');
  const proceed=()=>continuePipeline({sources,drivers:wrapped,options:{...options,stageRecovery:undefined,graphId:state.graph_id,localReviewRecovery:{owner:config.owner,project_id:config.run_id,store:reviewStore,...(snapshot?{resume:true,expected:{graph_hash:snapshot.graph_hash,blueprint_hash:snapshot.blueprint_hash,composition_id:snapshot.projectComposition.composition_id}}:{})}}});
  const result=await (config.providerOperations===true?withProviderOperations(providerContext,proceed):proceed());
  if(result.status==='READY_FOR_TEACHER'){if(Object.values(state.provider_operations??{}).some(r=>!['COMPLETED','FAILED'].includes(r.state)))throw Error('STAGE_PROVIDER_OPERATIONS_UNRESOLVED');await config.testHooks?.beforeFinalCheckpoint?.();state.final={artifact:clone(result),output_hash:hash(result),validation:'VALID'};await save();}
  return result;
 });
}
