// Server-only handoff from the isolated LAB Edge worker into the already
// authorized recovery coordinator. Never mount this adapter as a browser route.
import {createR5CoordinatorHeaders,R5_COORDINATOR_FUNCTION_PATH} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {validateLabPostgresRecoveryBundle} from './lab-postgres-canonical-context.mjs';

const LAB='uttzuegoegquowakyfoh';
const ENDPOINT=`https://${LAB}.supabase.co/functions/v1/multiplan-stage7-worker-canonical-r5-lab`;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const RUN_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function createR5PrivateBundleTransport({endpoint=ENDPOINT,coordinatorKey,fetchImpl=fetch,cryptoImpl=globalThis.crypto,timeoutMs=15000}={}){
 let target;
 try{target=new URL(endpoint);}catch{throw Error('R5_PRIVATE_TRANSPORT_TARGET_INVALID');}
 if(target.href!==ENDPOINT||!/^[-A-Za-z0-9_]{43}$/.test(coordinatorKey??'')||typeof fetchImpl!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000)throw Error('R5_PRIVATE_TRANSPORT_CONFIGURATION_INVALID');
 async function call({authorization,run_id,attempt_id,owner,operation,context}={}){
  if(!/^Bearer [A-Za-z0-9_.-]{40,4096}$/.test(authorization??'')||!RUN_UUID.test(run_id??'')||!UUID.test(attempt_id??'')||!UUID.test(owner??''))throw Error('R5_PRIVATE_TRANSPORT_SCOPE_REQUIRED');
  if(!['put_canonical_context','read_canonical_context','read_bundle'].includes(operation)||operation==='put_canonical_context'&&(!context||context.owner!==owner||context.run_id!==run_id||context.context_version!=='CANONICAL_RECOVERY_CONTEXT_V1'))throw Error('R5_PRIVATE_TRANSPORT_SCOPE_REQUIRED');
  // This is a private coordinator-to-worker delivery. The context is sent only
  // for its initial durable write, inside the HMAC-signed raw body. The worker
  // verifies the teacher JWT/owned run and then validates owner, run, versions,
  // code version, source contracts, and hashes before using it. The legacy
  // ORIGINAL_CONTEXT_JSON env fallback is not per-run and is not used here.
  const rawBody=JSON.stringify({operation,run_id,attempt_id,delivery:'coordinator',...(operation==='put_canonical_context'?{context}:{})});
  const headers=await createR5CoordinatorHeaders({key:coordinatorKey,method:'POST',pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:cryptoImpl.randomUUID(),rawBody,cryptoImpl});
  let response;
  try{
   response=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{'content-type':'application/json','cache-control':'no-store',authorization,...headers},body:rawBody});
  }catch{throw Error('R5_PRIVATE_BUNDLE_TRANSPORT_FAILED');}
  if(!response.ok){let code='R5_PRIVATE_BUNDLE_HTTP_REJECTED';try{const body=await response.clone().json();if(['CANONICAL_CONTEXT_NOT_PERSISTED','RECOVERY_ATTEMPT_NOT_FOUND','RECOVERY_CHECKPOINT_NOT_PERSISTED','LAB_COORDINATOR_AUTH_REQUIRED'].includes(body?.code))code=body.code;else if(response.status===400&&body?.code==='LAB_REQUEST_INVALID')code='R5_PRIVATE_BUNDLE_CONTRACT_REJECTED';}catch{}throw Object.assign(Error(code),{code,status:response.status});}
  if(response.headers.get('cache-control')?.toLowerCase().includes('no-store')!==true)throw Error('R5_PRIVATE_BUNDLE_CACHE_POLICY_INVALID');
  let envelope;try{envelope=await response.json();}catch{throw Error('R5_PRIVATE_BUNDLE_RESPONSE_INVALID');}
  if(operation==='put_canonical_context'||operation==='read_canonical_context'){
   if(envelope?.run_id!==run_id||envelope?.attempt_id!==attempt_id||envelope?.owner_id!==owner||!/^([a-f0-9]{64})$/.test(envelope?.context_hash??''))throw Error('R5_PRIVATE_CONTEXT_BINDING_INVALID');
   if(operation==='read_canonical_context'){
    const context=envelope.private_context;
    if(envelope.code!=='LAB_PRIVATE_BUNDLE'||!context||context.owner!==owner||context.run_id!==run_id||context.context_version!=='CANONICAL_RECOVERY_CONTEXT_V1')throw Error('R5_PRIVATE_CONTEXT_BINDING_INVALID');
    return context;
   }
   return envelope;
  }
  if(envelope?.code!=='LAB_PRIVATE_BUNDLE'||envelope?.private_bundle?.run_id!==run_id||envelope.private_bundle.owner_id!==owner)throw Error('R5_PRIVATE_BUNDLE_BINDING_INVALID');
  // Validate at the transport boundary, but deliver the complete immutable
  // RECOVERY_BUNDLE_V1 object. The existing coordinator performs its own
  // binding validation before using it; returning the normalized view here
  // would make that second validation lossy and reject a valid recovery.
  validateLabPostgresRecoveryBundle(envelope.private_bundle,run_id,attempt_id);
  return envelope.private_bundle;
 }
 return Object.freeze({
  readBundle:scope=>call({...scope,operation:'read_bundle'}),
  putCanonicalContext:scope=>call({...scope,operation:'put_canonical_context'}),
  readCanonicalContext:scope=>call({...scope,operation:'read_canonical_context'}),
 });
}

// Composition helper for the existing experimental-private-resume injection
// point. The checkpoint scope continues to use the already restricted R5
// checkpoint executor; only the complete bundle crosses this private channel.
export function createR5PrivateResumeScopeFactory({bundleTransport,openCheckpointScope}={}){
 if(typeof bundleTransport?.readBundle!=='function'||typeof openCheckpointScope!=='function')throw Error('R5_PRIVATE_SCOPE_CONFIGURATION_INVALID');
 return async identity=>{
  const base=await openCheckpointScope(identity);
  if(!base?.transport||!base?.store?.exclusive)throw Error('R5_CHECKPOINT_SCOPE_REQUIRED');
  return Object.freeze({...base,readBundle:({run_id,attempt_id,owner,authorization})=>bundleTransport.readBundle({run_id,attempt_id,owner,authorization})});
 };
}

export const R5_PRIVATE_BUNDLE_ENDPOINT=ENDPOINT;
