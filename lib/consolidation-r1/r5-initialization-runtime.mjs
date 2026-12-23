// Server-owned dependency factory for the opt-in R5 initializer. It uses only
// the teacher JWT for Auth/RLS reads and the two restricted LAB Edge workers
// for writes. The coordinator HMAC key never leaves this Node process.
import {verifyExistingRecoveryOwner} from '../v0125/recovery-ownership.mjs';
import {createR5PrivateBundleTransport} from '../../shadow/pipeline-v1/r5-private-bundle-transport.mjs';
import {createR5PrivateCheckpointTransport} from '../../shadow/pipeline-v1/r5-private-checkpoint-transport.mjs';
import {createR5CheckpointPostgresTransport,validateR5CheckpointPostgresTarget} from './r5-checkpoint-postgres-transport.mjs';
import {createLabPostgresReviewCheckpoint} from '../../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createExperimentalPrivateResumer} from '../../shadow/pipeline-v1/experimental-private-resume.mjs';
import {createCertifiedRecoveryExecutionContext} from '../v0124/certified-runtime.mjs';
import {resolveStage7LabShadowTarget} from '../v0125/stage7-lab-supabase-target.mjs';
import {createR5ShadowAuthenticatedFetch} from '../../shadow/pipeline-v1/r5-shadow-authenticated-fetch.mjs';
import {isR5CoordinatorKey,sameR5CoordinatorKey} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';
import postgres from 'postgres';
import {readFileSync} from 'node:fs';
import {hash} from '../../shadow/project-blueprint-v1/contracts.mjs';
import {deriveR5AttemptId} from '../../shadow/pipeline-v1/r5-attempt-initialization.mjs';
import {validateLabPostgresRecoveryBundle} from '../../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {localReviewCodeVersion} from '../../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {stageCheckpointState,verifyStageChain} from '../../shadow/pipeline-v1/stage-recovery.mjs';
import {readR5WindowState,r5WindowStatePaths} from './r5-window-authorization-probe.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const DURABLE_REQUEST_ID=/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|sessiongraph-(?:generate|repair|review|review-(?:worked|methodology|functional))-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;
const REQUEST_BOUND_FAMILIES=Object.freeze({
 PROJECT_COMPOSITION:Object.freeze({tasks:['PROJECT_COMPOSITION'],requireExactRequestInputHash:false,requireRequestInputHashHex:false}),
 PROJECT_BLUEPRINT:Object.freeze({tasks:['GENERATE','REPAIR','REVIEW'],requireExactRequestInputHash:false,requireRequestInputHashHex:true}),
 SESSION_AUTHORING:Object.freeze({tasks:['GENERATE'],requireExactRequestInputHash:true,requireRequestInputHashHex:true}),
 SESSION_REPAIR:Object.freeze({tasks:['REPAIR'],requireExactRequestInputHash:true,requireRequestInputHashHex:true}),
});
function publishableKey(env){
 const values=[env.MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY,env.SUPABASE_PUBLISHABLE_KEY];
 try{values.push(JSON.parse(env.SUPABASE_PUBLISHABLE_KEYS??'{}').default);}catch{return null;}
 const configured=values.filter(value=>typeof value==='string'&&value.startsWith('sb_publishable_'));
 if(new Set(configured).size>1)return null;
 return configured[0]??null;
}
function parseVersions(value){
 try{const parsed=JSON.parse(value??'');if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.canonical_store!=='POSTGRES_CANONICAL_V1'||Object.keys(parsed).some(k=>!/^[a-z][a-z0-9_]{0,50}$/.test(k)))return null;return Object.freeze(parsed);}catch{return null;}
}
const scopeKey=({owner,run_id,attempt_id})=>`${owner}:${run_id}:${attempt_id}`;

export function pauseR5AfterFirstStage({store,windowState,identity,onPause,now=()=>Date.now()}){
 const start=Date.parse(windowState?.starts_at),end=Date.parse(windowState?.expires_at),currentTime=now();
 if(windowState?.pause_after_first_stage!==true||windowState.owner_id!==identity.owner||windowState.initialization_id!==identity.run_id||
    !(currentTime>=start&&currentTime<end&&end-start<=600000))return store;
 const hasValidStage=data=>Object.values(data?.stages??{}).some(record=>record.operation==='COMPLETED'&&stageCheckpointState(record)==='VALID');
 return Object.freeze({exclusive:fn=>store.exclusive(io=>{
  let firstRead=true,armed=false;
  return fn({
   get revision(){return io.revision;},
   async read(){
    const current=await io.read();
    if(firstRead){firstRead=false;armed=!!current&&!hasValidStage(current.data);}
    return current;
   },
   guard:()=>io.guard(),
   async write(data){
    await io.write(data);
    if(armed&&hasValidStage(data)){
     armed=false;
     onPause();
     throw Error('R5_ACCEPTANCE_CHECKPOINT_PAUSED');
    }
   },
  });
 })});
}

export function createR5InitializationRuntimeDependencies({env=process.env,fetchImpl=fetch,cryptoImpl=globalThis.crypto,postgresFactory=postgres,readCaFile=readFileSync,readWindow=()=>readR5WindowState(r5WindowStatePaths({env}))}={}){
 const key=env.MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64,pub=publishableKey(env),versions=parseVersions(env.MULTIPLAN_STAGE7_R5_VERSIONS_JSON);
 const shadowKey=env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64;
 const initializationEnabled=env.MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED==='1';
 const recoveryEnabled=env.MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED==='1';
 if((!initializationEnabled&&!recoveryEnabled)||env.MULTIPLAN_AUTH_LAB_ENABLED!=='1'||env.SUPABASE_URL!==LAB||!pub||!/^[-A-Za-z0-9_]{43}$/.test(key??'')||!versions)return null;
 if(recoveryEnabled&&(!isR5CoordinatorKey(shadowKey)||sameR5CoordinatorKey(shadowKey,key)||sameR5CoordinatorKey(shadowKey,env.MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64)))return null;
 const requireWindowScope=env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE==='1';
 const decoupledHistoryRead=env.MULTIPLAN_STAGE7_R5_HISTORY_DECOUPLED_READ==='1';
 const isWindowActiveForScope=async({owner,run_id})=>{
  if(!requireWindowScope)return true;
  let window;
  try{window=await readWindow();}catch{return false;}
  const now=Date.now(),start=Date.parse(window?.starts_at),end=Date.parse(window?.expires_at);
  return window?.owner_id===owner&&window?.initialization_id===run_id&&now>=start&&now<end&&end-start<=600000;
 };
 const assertWindowScope=async({owner,run_id})=>{
  if(!requireWindowScope)return;
  if(!(await isWindowActiveForScope({owner,run_id})))throw Error('R5_VERSION_ADMISSION_SCOPE_REQUIRED');
 };
 const bundleTransport=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl,cryptoImpl});
 const checkpointTransport=createR5PrivateCheckpointTransport({coordinatorKey:key,fetchImpl,cryptoImpl});
 const verified=new WeakMap(),trustedIdentities=new WeakSet(),contexts=new Map();
 const ownershipBoundary=Object.freeze({
  async verify({authorization,run_id}={}){
   const proof=await verifyExistingRecoveryOwner({authorization,run_id,publishableKey:pub,fetchImpl,supabaseUrl:LAB});
   const branded=Object.freeze({...proof});verified.set(branded,Date.now());return branded;
  },
  async transaction(proof,fn){
   if(!verified.has(proof)||Date.now()-verified.get(proof)>5000)throw Error('R5_INITIALIZATION_OWNER_PROOF_INVALID');
   verified.delete(proof);
   const identity=Object.freeze({owner:proof.owner,run_id:proof.run_id});
   trustedIdentities.add(identity);
   return fn(identity);
  }
 });
 const canonicalStoreFactory=async({authorization,owner,run_id,attempt_id}={})=>{
  if(!UUID.test(owner??'')||!UUID.test(run_id??'')||!UUID.test(attempt_id??''))throw Error('R5_INITIALIZATION_OWNER_PROOF_INVALID');
  const scope={authorization,owner,run_id,attempt_id},key=scopeKey(scope);
  return Object.freeze({async exclusive(fn){return fn({
   async read(){
    let data;try{await assertWindowScope(scope);data=await bundleTransport.readCanonicalContext(scope);}catch(error){if(error?.code==='CANONICAL_CONTEXT_NOT_PERSISTED')return null;throw error;}
    if(data.owner!==owner||data.run_id!==run_id||data.versions?.canonical_store!=='POSTGRES_CANONICAL_V1')throw Error('R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT');
    const digest=hash(data);contexts.set(key,structuredClone(data));return {data,digest};
   },
   async write(data){
    if(data?.owner!==owner||data?.run_id!==run_id)throw Error('R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT');
    await assertWindowScope(scope);
    const receipt=await bundleTransport.putCanonicalContext({...scope,context:data});
    if(receipt.context_hash!==hash(data)||receipt.sources_hash!==data.sources_hash)throw Error('R5_INITIALIZATION_WRITE_UNCONFIRMED');
    contexts.set(key,structuredClone(data));
   },
   async guard(){return true;}
  });}});
 };
 const checkpointStoreFactory=async({authorization,owner,run_id,attempt_id}={})=>{
  if(!UUID.test(owner??'')||!UUID.test(run_id??'')||!UUID.test(attempt_id??''))throw Error('R5_INITIALIZATION_OWNER_PROOF_INVALID');
  const scope={authorization,owner,run_id,attempt_id},key=scopeKey(scope);let used=false;
  return Object.freeze({async exclusive(fn){if(used)throw Error('R5_INITIALIZATION_CHECKPOINT_SCOPE_USED');used=true;return fn({
   async read(){return null;},
   async guard(){return true;},
   async write(checkpoint){
    const canonical_context=contexts.get(key);
    if(!canonical_context||checkpoint?.bindings?.canonical_context_hash!==hash(canonical_context)||checkpoint?.bindings?.sources_hash!==hash(canonical_context.sources)||checkpoint?.bindings?.owner!==owner||checkpoint?.bindings?.run_id!==run_id||checkpoint?.bindings?.attempt_id!==attempt_id)throw Error('R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT');
    const request_id=checkpoint?.initialization?.request_id;
    await assertWindowScope(scope);
    const receipt=await checkpointTransport.initialize({...scope,request_id,canonical_context,checkpoint});
    if(receipt.run_id!==run_id||receipt.attempt_id!==attempt_id||receipt.request_id!==request_id||!Number.isSafeInteger(receipt.revision))throw Error('R5_INITIALIZATION_WRITE_UNCONFIRMED');
   }
  });}});
 };
 const readExistingBundle=async({authorization,owner,run_id,attempt_id}={})=>{
  const scope={authorization,owner,run_id,attempt_id};
  await assertWindowScope(scope);
  return bundleTransport.readBundle(scope);
 };
 // History receives only this sanitized projection. The private recovery
 // bundle stays inside the server process and is never returned to a browser.
 // Read-only diagnostics are decoupled from the ephemeral write window so
 // teachers and operators see accurate state instead of generic UNAVAILABLE,
 // while write/resume authorization still enforces assertWindowScope strictly.
 const readRecoverySummary=async({authorization,run_id}={})=>{
  let proof;
  try{proof=await ownershipBoundary.verify({authorization,run_id});}
  catch{return Object.freeze({available:false,state:'UNAVAILABLE'});}
  return ownershipBoundary.transaction(proof,async identity=>{
   const attempt_id=deriveR5AttemptId({owner:identity.owner,run_id:identity.run_id,request_id:identity.run_id});
   const windowActive=await isWindowActiveForScope(identity);
   if(requireWindowScope&&!windowActive&&!decoupledHistoryRead){
    return Object.freeze({available:false,state:'WINDOW_CLOSED'});
   }
   let raw;
   try{
    raw=decoupledHistoryRead
     ?await bundleTransport.readBundle({authorization,owner:identity.owner,run_id:identity.run_id,attempt_id})
     :await readExistingBundle({authorization,owner:identity.owner,run_id:identity.run_id,attempt_id});
   }catch(error){
    const code=error?.code??error?.message;
    if(['R5_ATTEMPT_NOT_FOUND','RECOVERY_ATTEMPT_NOT_FOUND','RECOVERY_CHECKPOINT_NOT_PERSISTED','CANONICAL_CONTEXT_NOT_PERSISTED'].includes(code))return Object.freeze({available:false,state:'NO_CHECKPOINT'});
    if(['R5_VERSION_ADMISSION_SCOPE_REQUIRED','LAB_CANONICAL_WORKER_DISABLED','RECOVERY_FORBIDDEN'].includes(code))return Object.freeze({available:false,state:'WINDOW_CLOSED'});
    if(['CANONICAL_CONTEXT_BINDING_MISMATCH','RECOVERY_VERSION_OR_BINDING_MISMATCH'].includes(code))return Object.freeze({available:false,state:'VERSION_INCOMPATIBLE'});
    return Object.freeze({available:false,state:'UNAVAILABLE'});
   }
   let bundle;
   try{bundle=validateLabPostgresRecoveryBundle(raw,identity.run_id,attempt_id);}
   catch(error){
    const code=error?.code??error?.message;
    if(code==='RECOVERY_VERSION_OR_BINDING_MISMATCH')return Object.freeze({available:false,state:'VERSION_INCOMPATIBLE'});
    return Object.freeze({available:false,state:'INTEGRITY_BLOCKED'});
   }
   const checkpoint=bundle.checkpoint.data;
   if(bundle.context.data.owner!==identity.owner)return Object.freeze({available:false,state:'INTEGRITY_BLOCKED'});
   if(checkpoint.bindings.code_version!==localReviewCodeVersion()||hash(checkpoint.bindings.versions)!==hash(versions))return Object.freeze({available:false,state:'VERSION_INCOMPATIBLE'});
   const records=Object.values(checkpoint.stages||{}).sort((a,b)=>a.sequence-b.sequence);
   const completed=records.filter(record=>record.operation==='COMPLETED'&&stageCheckpointState(record)==='VALID');
   const last=completed.at(-1)?.stage??null;
   const incompleteRecord=records.find(record=>record.operation==='COMPLETED'&&stageCheckpointState(record)==='INCOMPLETE');
   if(incompleteRecord){
    return Object.freeze({
     available:false,
     state:'INTEGRITY_BLOCKED',
     revision:bundle.revision,
     checkpoint_sha256:bundle.checkpoint.digest,
     completed_stage_count:completed.length,
     last_confirmed_stage:last,
     failed_stage:incompleteRecord.stage??null,
    });
   }
   try{verifyStageChain(checkpoint);}catch{return Object.freeze({available:false,state:'INTEGRITY_BLOCKED',revision:bundle.revision});}
   const operations=Object.values(checkpoint.provider_operations??{});
   const pending=operations.filter(operation=>['RESERVED','SENT','UNKNOWN','PENDING','ACCEPTED'].includes(String(operation.state||'').toUpperCase())).length;
   const sessionReview=records.find(record=>record.stage==='SESSION_REVIEW'&&record.operation==='COMPLETED'&&stageCheckpointState(record)==='VALID');
   const graph=checkpoint.review_state?.data?.snapshot?.graph;
   const session_count=sessionReview&&Array.isArray(graph?.sessions)?graph.sessions.length:0;
   const finished=checkpoint.final?.validation==='VALID'&&checkpoint.final.output_hash===hash(checkpoint.final.artifact);
   if(requireWindowScope&&!windowActive){
    return Object.freeze({
     available:false,
     state:'WINDOW_CLOSED',
     revision:bundle.revision,
     checkpoint_sha256:bundle.checkpoint.digest,
     completed_stage_count:completed.length,
     last_confirmed_stage:last,
     session_count,
     pending_operation_count:pending,
    });
   }
   return Object.freeze({
    available:true,
    state:finished?'FINAL_CHECKPOINT_READY':pending?'INTERRUPTED':completed.length?'INTERRUPTED':'INITIALIZED',
    revision:bundle.revision,
    checkpoint_sha256:bundle.checkpoint.digest,
    completed_stage_count:completed.length,
    last_confirmed_stage:last,
    session_count,
    pending_operation_count:pending,
   });
  });
 };
 let r5Resumer=null;
 if(recoveryEnabled){
  const checkpointUrl=env.MULTIPLAN_STAGE7_CHECKPOINT_DB_URL;
  const caPath=env.MULTIPLAN_STAGE7_R5_CA_FILE;
  const assertionKid=env.MULTIPLAN_STAGE7_R5_ASSERTION_KID;
  const assertionKey=env.MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64;
  let target;
  try{target=resolveStage7LabShadowTarget({endpoint:env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT});}catch{return null;}
  if(typeof checkpointUrl!=='string'||!checkpointUrl||typeof caPath!=='string'||!caPath||!/^[-A-Za-z0-9_.]{1,64}$/.test(assertionKid??'')||!/^[-A-Za-z0-9_-]{43,}$/.test(assertionKey??'')||typeof postgresFactory!=='function'||typeof readCaFile!=='function')return null;
  let caPem;try{caPem=readCaFile(caPath,'utf8');}catch{return null;}
  try{validateR5CheckpointPostgresTarget({connectionUrl:checkpointUrl,caPem});}catch{return null;}
  const assertionEnv=Object.freeze({get(name){if(name==='MULTIPLAN_STAGE7_R5_ASSERTION_KID')return assertionKid;if(name==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64')return assertionKey;return undefined;}});
  const openPrivateScope=async(identity,verifiedIdentity,onPause)=>{
   if(!trustedIdentities.has(verifiedIdentity)||verifiedIdentity.owner!==identity.owner||verifiedIdentity.run_id!==identity.run_id||identity.authorization==null||identity.run_id==null||identity.attempt_id==null)throw Error('R5_RECOVERY_IDENTITY_PROOF_REQUIRED');
   await assertWindowScope(identity);
   const windowState=await readWindow();
   const actorScope=Object.freeze({owner:identity.owner,run_id:identity.run_id});
   const transport=createR5CheckpointPostgresTransport({postgresFactory,connectionUrl:checkpointUrl,caPem,identity:actorScope,attemptId:identity.attempt_id,env:assertionEnv,cryptoImpl});
   const store=createLabPostgresReviewCheckpoint({transport,attemptId:identity.attempt_id,runId:identity.run_id,resume:true,leaseSeconds:120,labOnly:true,stageMode:true,leaseMode:'reacquire',acquireWaitMs:10000});
   const shadowFetch=createR5ShadowAuthenticatedFetch({endpoint:target.endpoint,authorization:identity.authorization,owner_id:identity.owner,run_id:identity.run_id,publishableKey:pub,shadowCoordinatorKey:shadowKey,fetchImpl,cryptoImpl});
   return Object.freeze({
    transport,store:pauseR5AfterFirstStage({store,windowState,identity,onPause}),
    readBundle:readExistingBundle,
    async readDurableResult({request_id,family,input_hash,version}={}){
     if(!DURABLE_REQUEST_ID.test(request_id??'')||!['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REPAIR','SESSION_REVIEW','WORKED','METHODOLOGY','FUNCTIONAL'].includes(family)||!/^[0-9a-f]{64}$/i.test(input_hash??'')||typeof version!=='string'||version.length>120)return null;
     let response;try{response=await shadowFetch(target.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'})});}catch{return null;}
     if(response.status===202||!response.ok)return null;
     let envelope;try{envelope=await response.json();}catch{return null;}
     if(!Number.isInteger(envelope?.http_status)||!envelope?.body||typeof envelope.body!=='object')return null;
     if(typeof envelope.body.output?.input_hash==='string'){
      if(envelope.body.output.input_hash!==input_hash)return null;
      return Object.freeze({request_id,family,input_hash,version,committed:true,result:envelope});
     }
     const policy=REQUEST_BOUND_FAMILIES[family];
     if(!policy||envelope.http_status!==200||envelope.body.code==='SHADOW_EXECUTION_FAILED'||!envelope.body.output||typeof envelope.body.output!=='object'||Array.isArray(envelope.body.output))return null;
     let requestResponse;try{requestResponse=await shadowFetch(target.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'request'})});}catch{return null;}
     if(requestResponse.status===202||!requestResponse.ok)return null;
     let requestRecord;try{requestRecord=await requestResponse.json();}catch{return null;}
     if(requestRecord?.status!=='STARTED'||!/^[0-9a-f]{64}$/i.test(requestRecord?.signed_request_sha256??'')||!policy.tasks.includes(requestRecord?.task))return null;
     if(policy.requireRequestInputHashHex&&!/^[0-9a-f]{64}$/i.test(requestRecord?.input_hash??''))return null;
     if(policy.requireExactRequestInputHash&&requestRecord.input_hash!==input_hash)return null;
     const reconciled={...envelope,body:{...envelope.body,output:{...envelope.body.output,input_hash}}};
     return Object.freeze({request_id,family,input_hash,version,committed:true,result:reconciled});
    },
    protocol:Object.freeze({
     async prepare({invoke}={}){if(typeof invoke!=='function')throw Error('R5_RECOVERY_OPERATION_INVALID');return Object.freeze({request_id:cryptoImpl.randomUUID(),invoke});},
     async recover({request_id}={}){return Object.freeze({status:'PENDING',request_id});},
    }),
    async createPipelineContext(sources){return createCertifiedRecoveryExecutionContext({endpoint:target.endpoint,shadowCoordinatorKey:shadowKey,publishableKey:pub,owner_id:identity.owner,run_id:identity.run_id,sources,authorization:identity.authorization,fetchImpl,workedV2Experimental:false});},
    async close(){await transport.close();},
   });
  };
  r5Resumer=async scope=>{
   let paused=false;
   const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary,openPrivateScope:(identity,proof)=>openPrivateScope(identity,proof,()=>{paused=true;}),versions,executionOptions:{providerOperations:true},diagnostic:info=>console.warn('R5_RESUME_DIAGNOSTIC',JSON.stringify(info))});
   const result=await resume(scope);
   return paused?{...result,reason:'R5_ACCEPTANCE_CHECKPOINT_PAUSED'}:result;
  };
 }
 return Object.freeze({ownershipBoundary,publishableKey:pub,supabaseUrl:LAB,fetchImpl,versions,pipelineOptions:{providerOperations:true},canonicalStoreFactory,checkpointStoreFactory,readExistingBundle,...(recoveryEnabled?{readRecoverySummary}:{}),...(r5Resumer?{r5Resumer}:{})});
}

export const R5_INITIALIZATION_RUNTIME_PROJECT='uttzuegoegquowakyfoh';
