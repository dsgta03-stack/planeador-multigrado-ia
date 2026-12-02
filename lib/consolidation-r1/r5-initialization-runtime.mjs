// Server-owned dependency factory for the opt-in R5 initializer. It uses only
// the teacher JWT for Auth/RLS reads and the two restricted LAB Edge workers
// for writes. The coordinator HMAC key never leaves this Node process.
import {verifyExistingRecoveryOwner} from '../v0125/recovery-ownership.mjs';
import {createR5PrivateBundleTransport} from '../../shadow/pipeline-v1/r5-private-bundle-transport.mjs';
import {createR5PrivateCheckpointTransport} from '../../shadow/pipeline-v1/r5-private-checkpoint-transport.mjs';
import {hash} from '../../shadow/project-blueprint-v1/contracts.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function publishableKey(env){
 const explicit=env.MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY;
 if(typeof explicit==='string'&&explicit.startsWith('sb_publishable_'))return explicit;
 try{const keys=JSON.parse(env.SUPABASE_PUBLISHABLE_KEYS??'{}');return typeof keys.default==='string'&&keys.default.startsWith('sb_publishable_')?keys.default:null;}catch{return null;}
}
function parseVersions(value){
 try{const parsed=JSON.parse(value??'');if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.canonical_store!=='POSTGRES_CANONICAL_V1'||Object.keys(parsed).some(k=>!/^[a-z][a-z0-9_]{0,50}$/.test(k)))return null;return Object.freeze(parsed);}catch{return null;}
}
const scopeKey=({owner,run_id,attempt_id})=>`${owner}:${run_id}:${attempt_id}`;

export function createR5InitializationRuntimeDependencies({env=process.env,fetchImpl=fetch,cryptoImpl=globalThis.crypto}={}){
 const key=env.MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64,pub=publishableKey(env),versions=parseVersions(env.MULTIPLAN_STAGE7_R5_VERSIONS_JSON);
 if(env.MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED!=='1'||env.SUPABASE_URL!==LAB||!pub||!/^[-A-Za-z0-9_]{43}$/.test(key??'')||!versions)return null;
 const bundleTransport=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl,cryptoImpl});
 const checkpointTransport=createR5PrivateCheckpointTransport({coordinatorKey:key,fetchImpl,cryptoImpl});
 const verified=new WeakMap(),contexts=new Map();
 const ownershipBoundary=Object.freeze({
  async verify({authorization,run_id}={}){
   const proof=await verifyExistingRecoveryOwner({authorization,run_id,publishableKey:pub,fetchImpl,supabaseUrl:LAB});
   const branded=Object.freeze({...proof});verified.set(branded,Date.now());return branded;
  },
  async transaction(proof,fn){
   if(!verified.has(proof)||Date.now()-verified.get(proof)>5000)throw Error('R5_INITIALIZATION_OWNER_PROOF_INVALID');
   verified.delete(proof);
   return fn(Object.freeze({owner:proof.owner,run_id:proof.run_id}));
  }
 });
 const canonicalStoreFactory=async({authorization,owner,run_id,attempt_id}={})=>{
  if(!UUID.test(owner??'')||!UUID.test(run_id??'')||!UUID.test(attempt_id??''))throw Error('R5_INITIALIZATION_OWNER_PROOF_INVALID');
  const scope={authorization,owner,run_id,attempt_id},key=scopeKey(scope);
  return Object.freeze({async exclusive(fn){return fn({
   async read(){
    let data;try{data=await bundleTransport.readCanonicalContext(scope);}catch(error){if(error?.code==='CANONICAL_CONTEXT_NOT_PERSISTED')return null;throw error;}
    if(data.owner!==owner||data.run_id!==run_id||data.versions?.canonical_store!=='POSTGRES_CANONICAL_V1')throw Error('R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT');
    const digest=hash(data);contexts.set(key,structuredClone(data));return {data,digest};
   },
   async write(data){
    if(data?.owner!==owner||data?.run_id!==run_id)throw Error('R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT');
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
    const receipt=await checkpointTransport.initialize({...scope,request_id,canonical_context,checkpoint});
    if(receipt.run_id!==run_id||receipt.attempt_id!==attempt_id||receipt.request_id!==request_id||!Number.isSafeInteger(receipt.revision))throw Error('R5_INITIALIZATION_WRITE_UNCONFIRMED');
   }
  });}});
 };
 const readExistingBundle=async({authorization,owner,run_id,attempt_id}={})=>bundleTransport.readBundle({authorization,owner,run_id,attempt_id});
 return Object.freeze({ownershipBoundary,publishableKey:pub,supabaseUrl:LAB,fetchImpl,versions,pipelineOptions:{providerOperations:true},canonicalStoreFactory,checkpointStoreFactory,readExistingBundle});
}

export const R5_INITIALIZATION_RUNTIME_PROJECT='uttzuegoegquowakyfoh';
