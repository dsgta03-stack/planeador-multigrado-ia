// Narrow server-to-server initialization handoff to the separate LAB
// checkpoint worker. The browser never receives the canonical context or the
// checkpoint body. SQL calls remain fixed to the worker's existing RPC list.
import {createR5CoordinatorHeaders,R5_COORDINATOR_CHECKPOINT_PATH} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';

const LAB='uttzuegoegquowakyfoh';
const ENDPOINT=`https://${LAB}.supabase.co/functions/v1/multiplan-stage7-checkpoint-harness-r5-lab`;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const UUID_V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function createR5PrivateCheckpointTransport({coordinatorKey,fetchImpl=fetch,cryptoImpl=globalThis.crypto,timeoutMs=20000}={}){
 if(!/^[-A-Za-z0-9_]{43}$/.test(coordinatorKey??'')||typeof fetchImpl!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000)throw Error('R5_PRIVATE_CHECKPOINT_CONFIGURATION_INVALID');
 return Object.freeze({async initialize({authorization,owner,run_id,attempt_id,request_id,canonical_context,checkpoint}={}){
  if(!/^Bearer [A-Za-z0-9_.-]{40,4096}$/.test(authorization??'')||!UUID.test(owner??'')||!UUID.test(run_id??'')||!UUID.test(attempt_id??'')||!UUID_V4.test(request_id??'')||canonical_context?.owner!==owner||canonical_context?.run_id!==run_id||checkpoint?.bindings?.attempt_id!==attempt_id||checkpoint?.initialization?.request_id!==request_id)throw Error('R5_PRIVATE_CHECKPOINT_SCOPE_REQUIRED');
  const rawBody=JSON.stringify({operation:'initialize_stage_attempt',delivery:'coordinator',run_id,attempt_id,request_id,canonical_context,checkpoint});
  const authHeaders=await createR5CoordinatorHeaders({key:coordinatorKey,method:'POST',pathname:R5_COORDINATOR_CHECKPOINT_PATH,nonce:cryptoImpl.randomUUID(),rawBody,cryptoImpl});
  let response;
  try{response=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{'content-type':'application/json','cache-control':'no-store',authorization,...authHeaders},body:rawBody});}
  catch{throw Error('R5_PRIVATE_CHECKPOINT_TRANSPORT_FAILED');}
  let body;try{body=await response.json();}catch{throw Error('R5_PRIVATE_CHECKPOINT_RESPONSE_INVALID');}
  if(!response.ok){const allowed=['LAB_COORDINATOR_AUTH_REQUIRED','LAB_ATTEMPT_BINDING_CONFLICT','LAB_DYNAMIC_BINDING_INVALID','LAB_DYNAMIC_CHECKPOINT_INVALID','LAB_ATTEMPT_CREATE_UNCONFIRMED','LAB_CHECKPOINT_WRITE_UNCONFIRMED','LAB_LEASE_UNCONFIRMED'];throw Object.assign(Error(allowed.includes(body?.code)?body.code:'R5_PRIVATE_CHECKPOINT_REJECTED'),{code:allowed.includes(body?.code)?body.code:'R5_PRIVATE_CHECKPOINT_REJECTED',status:response.status});}
  if(response.headers.get('cache-control')?.toLowerCase().includes('no-store')!==true||!['LAB_CHECKPOINT_INITIALIZED','LAB_CHECKPOINT_STATE'].includes(body?.code)||body.run_id!==run_id||body.attempt_id!==attempt_id||body.request_id!==request_id||!Number.isSafeInteger(body.revision)||!/^([a-f0-9]{64})$/.test(body.checkpoint_sha256??''))throw Error('R5_PRIVATE_CHECKPOINT_BINDING_INVALID');
  return Object.freeze({status:body.status,run_id,attempt_id,request_id,revision:body.revision,checkpoint_sha256:body.checkpoint_sha256});
 }});
}

export const R5_PRIVATE_CHECKPOINT_ENDPOINT=ENDPOINT;
