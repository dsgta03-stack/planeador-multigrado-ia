// Server-only bridge from an owned plan_run to the existing Stage 7 stores.
// It does not expose this function as an HTTP endpoint and never accepts
// curricular sources, owner IDs, or a teacher request from the browser.
import {createHash} from 'node:crypto';
import {buildPipelineSourcesFromProductionRequest} from '../router-integration-v1/source-adapter.mjs';
import {createSupabaseCurriculumLookup} from '../router-integration-v1/supabase-curriculum.mjs';
import {planRunRequestHash,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {hash} from '../project-blueprint-v1/contracts.mjs';
import {openCanonicalRecoveryContext,localReviewCodeVersion} from './local-review-checkpoint.mjs';
import {buildInitialStageCheckpoint,STAGE_CHECKPOINT_VERSION} from './stage-recovery.mjs';
import {validateLabPostgresRecoveryBundle} from './lab-postgres-canonical-context.mjs';

export const R5_INITIAL_ATTEMPT_VERSION='R5_INITIAL_ATTEMPT_V1';
export const R5_LAB_SUPABASE_URL='https://uttzuegoegquowakyfoh.supabase.co';
export const R5_LAB_PROVISIONAL_CURRICULUM_PROVENANCE='SUPABASE-LAB uttzuegoegquowakyfoh; R5 provisional sample only, not editorially certified; active source-status rows';
const UUID_V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const closed=code=>Object.assign(Error(code),{code});

function deterministicUuid(name){
 // RFC-4122 name-derived UUIDv5 using a fixed, code-owned namespace. This
 // makes retries with one idempotency request_id resolve to one attempt ID.
 const ns=Buffer.from('5b2aa7621e5f5bb1a53744c67eecbe72','hex');
 const raw=createHash('sha1').update(Buffer.concat([ns,Buffer.from(name,'utf8')])).digest().subarray(0,16);
 raw[6]=(raw[6]&0x0f)|0x50;raw[8]=(raw[8]&0x3f)|0x80;
 const h=raw.toString('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
export function deriveR5AttemptId({owner,run_id,request_id}={}){
 if(!UUID.test(owner??'')||!UUID.test(run_id??'')||!UUID_V4.test(request_id??''))throw Error('R5_INITIALIZATION_ID_REQUIRED');
 return deterministicUuid(`${owner.toLowerCase()}\n${run_id.toLowerCase()}\n${request_id.toLowerCase()}`);
}

/** Read the exact persisted teacher request under its own JWT and RLS. */
export async function loadOwnedPlanRunInput({authorization,publishableKey,identity,supabaseUrl=R5_LAB_SUPABASE_URL,fetchImpl=fetch}={}){
 if(supabaseUrl!==R5_LAB_SUPABASE_URL)throw Error('R5_INITIALIZATION_LAB_TARGET_REQUIRED');
 if(typeof authorization!=='string'||!/^Bearer \S+$/.test(authorization)||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||!UUID.test(identity?.owner??'')||!UUID.test(identity?.run_id??''))throw Error('R5_INITIALIZATION_AUTH_SCOPE_REQUIRED');
 const params=new URLSearchParams({select:'run_id,user_id,input_json,request_hash,engine_version,retrieval_version',run_id:`eq.${identity.run_id}`,user_id:`eq.${identity.owner}`,limit:'1'});
 let response;
 try{response=await fetchImpl(`${R5_LAB_SUPABASE_URL}/rest/v1/plan_runs?${params}`,{method:'GET',redirect:'error',headers:{apikey:publishableKey,authorization,accept:'application/json'},signal:AbortSignal.timeout(20000)});}catch{throw closed('R5_INITIALIZATION_RUN_LOOKUP_UNAVAILABLE');}
 if(!response.ok)throw closed(response.status===401?'R5_INITIALIZATION_AUTH_REQUIRED':response.status===403?'R5_INITIALIZATION_ACCESS_DENIED':'R5_INITIALIZATION_RUN_LOOKUP_UNAVAILABLE');
 let rows;try{rows=await response.json();}catch{throw closed('R5_INITIALIZATION_RUN_RESPONSE_INVALID');}
 if(!Array.isArray(rows)||rows.length!==1)throw closed('R5_INITIALIZATION_RUN_NOT_FOUND');
 const row=rows[0];
 if(row?.run_id?.toLowerCase()!==identity.run_id.toLowerCase()||row?.user_id?.toLowerCase()!==identity.owner.toLowerCase())throw closed('R5_INITIALIZATION_RUN_NOT_FOUND');
 if(!row.input_json||typeof row.input_json!=='object'||Array.isArray(row.input_json))throw closed('R5_INITIALIZATION_INPUT_UNAVAILABLE');
 if(!/^[a-f0-9]{64}$/i.test(row.request_hash??''))throw closed('R5_INITIALIZATION_REQUEST_HASH_INVALID');
 if(row.engine_version!==PLAN_RUN_ENGINE||row.retrieval_version!==PLAN_RUN_PREFLIGHT_VERSION)throw closed('R5_INITIALIZATION_RUN_VERSION_CONFLICT');
 if(await planRunRequestHash(row.input_json)!==row.request_hash.toLowerCase())throw closed('R5_INITIALIZATION_INPUT_HASH_MISMATCH');
 return Object.freeze({input_json:structuredClone(row.input_json),request_hash:row.request_hash.toLowerCase()});
}

function sourceContentHash(sources){
 if(!sources||Object.keys(sources).sort().join(',')!=='constraints,curriculum,methodology')throw Error('R5_INITIALIZATION_SOURCE_CONTRACT');
 const normalized=structuredClone(sources);
 for(const key of ['constraints','curriculum']){delete normalized[key][key==='constraints'?'constraints_id':'snapshot_id'];delete normalized[key].created_at;delete normalized[key][key==='constraints'?'constraints_hash':'snapshot_hash'];}
 delete normalized.methodology.methodology_decision_id;
 return hash(normalized);
}
function publicReceipt(bundle,requestId,requestHash,attemptId,graphId,versions,pipelineOptions,freshSources){
 const verified=validateLabPostgresRecoveryBundle(bundle,bundle?.run_id,attemptId),context=verified.context.data,checkpoint=verified.checkpoint.data,init=checkpoint.initialization;
 if(sourceContentHash(freshSources)!==sourceContentHash(context.sources))throw Error('R5_INITIALIZATION_SOURCE_CONTENT_CHANGED');
 const inputHash=hash({run_id:bundle.run_id,request_hash:requestHash,sources_hash:hash(context.sources),versions});
 const expected=buildInitialStageCheckpoint({sources:context.sources,options:{...pipelineOptions,graphId},config:{owner:context.owner,run_id:context.run_id,attempt_id:attemptId,versions,providerOperations:pipelineOptions.providerOperations===true},canonicalContext:context,graphId,initialization:{version:R5_INITIAL_ATTEMPT_VERSION,request_id:requestId,request_hash:requestHash,input_hash:inputHash,sources_hash:hash(context.sources),attempt_id:attemptId}});
 if(context.owner!==bundle.owner_id||context.run_id!==bundle.run_id||context.sources_hash!==hash(context.sources)||checkpoint.sources_hash!==undefined&&checkpoint.sources_hash!==hash(context.sources)||hash(checkpoint.sources)!==hash(context.sources)||hash(context.versions)!==hash(versions))throw Error('R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT');
 if(hash(checkpoint.bindings)!==hash(expected.bindings)||checkpoint.graph_id!==graphId||checkpoint.bindings.canonical_context_hash!==hash(context)||checkpoint.bindings.code_version!==localReviewCodeVersion())throw Error('R5_INITIALIZATION_CHECKPOINT_BINDING_CONFLICT');
 if(init?.version!==R5_INITIAL_ATTEMPT_VERSION)throw Error('R5_INITIALIZATION_VERSION_CONFLICT');
 if(init.request_id!==requestId||init.request_hash!==requestHash)throw Error('R5_INITIALIZATION_REQUEST_CONFLICT');
 if(init.input_hash!==inputHash)throw Error('R5_INITIALIZATION_INPUT_HASH_CONFLICT');
 if(init.sources_hash!==hash(context.sources))throw Error('R5_INITIALIZATION_SOURCE_HASH_CONFLICT');
 if(init.attempt_id!==attemptId)throw Error('R5_INITIALIZATION_ATTEMPT_ID_CONFLICT');
 return Object.freeze({status:'EXISTING',run_id:bundle.run_id,attempt_id:attemptId,request_id:requestId,graph_id:checkpoint.graph_id,request_hash:requestHash,sources_hash:hash(context.sources),context_sha256:verified.context.digest,checkpoint_sha256:verified.checkpoint.digest,revision:verified.revision,provider_operation_count:bundle.operations.length});
}

/**
 * Create only the canonical source context and the authentic empty first stage
 * checkpoint. A separate call to runShadowPipeline consumes that checkpoint.
 * All persistence callbacks are server-owned R5 store adapters (canonical and
 * checkpoint executors); this helper does not issue SQL or provider requests.
 */
export function createR5InitialAttemptInitializer({enabled=false,ownershipBoundary,publishableKey,supabaseUrl=R5_LAB_SUPABASE_URL,fetchImpl=fetch,loadOwnedRun=loadOwnedPlanRunInput,curriculumLookupFactory,canonicalStoreFactory,checkpointStoreFactory,readExistingBundle,versions,pipelineOptions={}}={}){
 if(supabaseUrl!==R5_LAB_SUPABASE_URL)throw Error('R5_INITIALIZATION_LAB_TARGET_REQUIRED');
 if(!ownershipBoundary?.verify||!ownershipBoundary?.transaction||typeof canonicalStoreFactory!=='function'||typeof checkpointStoreFactory!=='function'||typeof readExistingBundle!=='function'||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||typeof versions!=='object'||!versions||Array.isArray(versions)||versions.canonical_store!=='POSTGRES_CANONICAL_V1')throw Error('R5_INITIALIZATION_CONFIGURATION_REQUIRED');
 const lookupFactory=curriculumLookupFactory??(({authorization})=>createSupabaseCurriculumLookup({url:R5_LAB_SUPABASE_URL,publishableKey,authorization,fetchImpl,corpusProvenance:R5_LAB_PROVISIONAL_CURRICULUM_PROVENANCE}));
 return async function initialize({authorization,run_id,request_id,...extra}={}){
  if(enabled!==true)throw closed('R5_INITIALIZATION_DISABLED');
  if(Object.keys(extra).length||!UUID.test(run_id??'')||!UUID_V4.test(request_id??'')||typeof authorization!=='string'||!/^Bearer \S+$/.test(authorization))throw closed('R5_INITIALIZATION_REQUEST_INVALID');
  const runId=run_id.toLowerCase(),requestId=request_id.toLowerCase();
  const proof=await ownershipBoundary.verify({authorization,run_id:runId});
  if(proof?.run_id?.toLowerCase()!==runId||!UUID.test(proof?.owner??''))throw closed('R5_INITIALIZATION_OWNER_PROOF_INVALID');
  return ownershipBoundary.transaction(proof,async identity=>{
   if(identity?.owner?.toLowerCase()!==proof.owner.toLowerCase()||identity?.run_id?.toLowerCase()!==runId)throw closed('R5_INITIALIZATION_OWNER_PROOF_INVALID');
   const {input_json,request_hash}=await loadOwnedRun({authorization,publishableKey,identity,supabaseUrl,fetchImpl});
   if(!input_json||typeof input_json!=='object'||Array.isArray(input_json)||!/^[a-f0-9]{64}$/i.test(request_hash??''))throw closed('R5_INITIALIZATION_INPUT_UNAVAILABLE');
   const requestHash=request_hash.toLowerCase(),owner=identity.owner.toLowerCase(),attemptId=deriveR5AttemptId({owner,run_id:runId,request_id:requestId});
   const prepared=await buildPipelineSourcesFromProductionRequest(input_json,{curriculumLookup:lookupFactory({authorization,identity})});
   if(prepared.status==='NEEDS_TEACHER_INPUT')return Object.freeze({status:'NEEDS_TEACHER_INPUT',run_id,request_id:requestId,missing_teacher_fields:[...prepared.missing_teacher_fields]});
   if(prepared.status!=='READY_FOR_PIPELINE'||!prepared.sources)throw closed('R5_INITIALIZATION_SOURCE_BUILD_FAILED');
   const freshSources=prepared.sources;
   const graphId=deterministicUuid(`graph\n${owner}\n${runId}\n${attemptId}`);
   const matchExisting=bundle=>publicReceipt(bundle,requestId,requestHash,attemptId,graphId,versions,pipelineOptions,freshSources);
   let existing;
   try{existing=await readExistingBundle({authorization,owner,run_id:runId,attempt_id:attemptId});}
   catch(error){if(!['R5_ATTEMPT_NOT_FOUND','RECOVERY_ATTEMPT_NOT_FOUND','LAB_ATTEMPT_NOT_FOUND'].includes(error?.code))throw error;}
   if(existing)return matchExisting(existing);
   let context,canonicalStore=await canonicalStoreFactory({authorization,owner,run_id:runId,attempt_id:attemptId});
   try{context=await openCanonicalRecoveryContext({store:canonicalStore,owner,run_id:runId,versions,sources:freshSources,initialize:true});}
   catch(writeError){
    // Concurrent same-request initializers may race while make* creates fresh
    // metadata UUIDs. Re-read the immutable winner and reuse it only when the
    // substantive teacher/curriculum/methodology content is identical.
    try{
     canonicalStore=await canonicalStoreFactory({authorization,owner,run_id:runId,attempt_id:attemptId});
     const saved=await openCanonicalRecoveryContext({store:canonicalStore,owner,run_id:runId,versions});
     if(sourceContentHash(saved.sources)!==sourceContentHash(freshSources))throw closed('CANONICAL_CONTEXT_IMMUTABLE');
     context=saved;
    }catch{throw writeError;}
   }
   const sources=context.sources,sourcesHash=hash(sources),inputHash=hash({run_id:runId,request_hash:requestHash,sources_hash:sourcesHash,versions});
   const init={version:R5_INITIAL_ATTEMPT_VERSION,request_id:requestId,request_hash:requestHash,input_hash:inputHash,sources_hash:sourcesHash,attempt_id:attemptId};
   const config={owner,run_id:runId,attempt_id:attemptId,versions,providerOperations:pipelineOptions.providerOperations===true};
   const checkpoint=buildInitialStageCheckpoint({sources,options:{...pipelineOptions,graphId},config,canonicalContext:context,graphId,initialization:init});
   const store=await checkpointStoreFactory({authorization,owner,run_id:runId,attempt_id:attemptId,resume:false});
   try{
    await store.exclusive(async io=>{const prior=await io.read();if(prior)throw closed('R5_INITIALIZATION_ATTEMPT_ALREADY_EXISTS');await io.guard?.();await io.write(checkpoint);});
   }catch(error){
    // A lost acknowledgement is resolved by reading the same immutable bundle;
    // no second create or provider operation is sent.
    let recovered;try{recovered=await readExistingBundle({authorization,owner,run_id:runId,attempt_id:attemptId});}catch{}
    if(recovered)return matchExisting(recovered);
    throw error;
   }
   const saved=await readExistingBundle({authorization,owner,run_id:runId,attempt_id:attemptId});
   const receipt=matchExisting(saved);
   if(receipt.request_hash!==request_hash||receipt.sources_hash!==sourcesHash||receipt.provider_operation_count!==0)throw closed('R5_INITIALIZATION_WRITE_UNCONFIRMED');
   return Object.freeze({...receipt,status:'CREATED'});
  });
 };
}

export const R5_STAGE_CHECKPOINT_VERSION=STAGE_CHECKPOINT_VERSION;
