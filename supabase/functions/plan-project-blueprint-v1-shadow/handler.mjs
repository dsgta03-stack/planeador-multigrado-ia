import {directPilotBudget} from '../_shared/direct-pilot-budget.mjs';
import {blueprintTraceStore} from './blueprint-trace-store.mjs';
import {persistProviderResponse} from './durable-response.mjs';
import {evidenceStore} from './evidence-store.mjs';
import {outputBudget} from './output-budget.mjs';
import {parseCandidate,redactSecrets} from './provider-output.mjs';
import {classifyShadowOperation} from './operation-contract.mjs';
import {isR5CoordinatorKey,sameR5CoordinatorKey,verifyR5ShadowCoordinatorRequest} from '../_shared/r5-coordinator-auth.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RETRYABLE_OVERLOAD_STATUSES=new Set([429,503]);
const RETRYABLE_OVERLOAD_ERROR_STATUSES=new Set(['UNAVAILABLE','RESOURCE_EXHAUSTED']);
const OVERLOAD_BACKOFF_MS=Object.freeze([2000,5000,10000,15000]);
const MAX_PROVIDER_WALL_MS=175000;
const defaultSleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function isRetryablePreInferenceOverload(status,raw){
 if(!RETRYABLE_OVERLOAD_STATUSES.has(status))return false;
 try{
  const parsed=JSON.parse(raw);
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return false;
  if(Array.isArray(parsed.candidates)&&parsed.candidates.length>0)return false;
  const errStatus=typeof parsed.error?.status==='string'?parsed.error.status.toUpperCase():'';
  if(errStatus)return RETRYABLE_OVERLOAD_ERROR_STATUSES.has(errStatus);
  return typeof parsed.error?.code==='number'&&RETRYABLE_OVERLOAD_STATUSES.has(parsed.error.code);
 }catch{
  return false;
 }
}
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const closed=(code,status=403)=>json({code},status);
const keyMap=text=>{try{const x=JSON.parse(text??'{}');return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch{return {};}};
async function sha256(text,cryptoImpl){const bytes=new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(text)));return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}

async function verifyTeacherScope({req,proof,publishableKey,fetchImpl}){
 const authorization=req.headers.get('authorization')??'';
 const headers={apikey:publishableKey,authorization,accept:'application/json'};
 let userResponse;
 try{userResponse=await fetchImpl(`${LAB}/auth/v1/user`,{method:'GET',redirect:'error',headers,signal:AbortSignal.timeout(12000)});}catch{return null;}
 if(!userResponse.ok)return null;
 let user;try{user=await userResponse.json();}catch{return null;}
 if(!UUID.test(user?.id??'')||user.aud!=='authenticated'||user.id.toLowerCase()!==proof.owner_id)return null;
 const params=new URLSearchParams({select:'run_id,user_id',run_id:`eq.${proof.run_id}`,limit:'1'});
 let runResponse;
 try{runResponse=await fetchImpl(`${LAB}/rest/v1/plan_runs?${params}`,{method:'GET',redirect:'error',headers,signal:AbortSignal.timeout(12000)});}catch{return null;}
 if(!runResponse.ok)return null;
 let rows;try{rows=await runResponse.json();}catch{return null;}
 if(!Array.isArray(rows)||rows.length!==1||rows[0]?.run_id?.toLowerCase()!==proof.run_id||rows[0]?.user_id?.toLowerCase()!==user.id.toLowerCase())return null;
 return user.id.toLowerCase();
}

/**
 * Edge request handler exported separately so security behavior can be tested in Node.
 * @param {{env?: {get: (name: string) => string | undefined}, fetchImpl?: typeof fetch, providerFetch?: typeof fetch, cryptoImpl?: Crypto, waitUntil?: (promise: Promise<unknown>) => unknown}} [options]
 */
export function createShadowHandler({env={get:()=>undefined},fetchImpl=fetch,providerFetch=fetch,cryptoImpl=globalThis.crypto,waitUntil=(p)=>p.catch(()=>{}),sleep=defaultSleep}={}){
 return async function handleShadow(req){
  if(req.method!=='POST')return json({code:'METHOD_NOT_ALLOWED'},405);
  let raw='';try{raw=await req.text();}catch{return json({code:'INVALID_REQUEST'},400);}
  if(raw.length>500000)return json({code:'PAYLOAD_TOO_LARGE'},413);
  let body;try{body=JSON.parse(raw);}catch{return json({code:'INVALID_REQUEST'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return json({code:'INVALID_REQUEST'},400);
  const url=env.get('SUPABASE_URL')??'';
  if(url!==LAB)return json({code:'SHADOW_CONFIGURATION_REQUIRED'},503);
  const publicKeys=keyMap(env.get('SUPABASE_PUBLISHABLE_KEYS'));
  const secretKeys=keyMap(env.get('SUPABASE_SECRET_KEYS'));
  const publishableKey=publicKeys.default;
  const storageKey=secretKeys.default;
  const shadowCoordinatorKey=env.get('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64')??'';
  const sharedCoordinatorKey=env.get('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64');
  const assertionKey=env.get('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64');
  const providerKey=env.get('Multiplan')??'';
  if(typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||
     typeof storageKey!=='string'||!storageKey.startsWith('sb_secret_')||
     !isR5CoordinatorKey(shadowCoordinatorKey)||!isR5CoordinatorKey(sharedCoordinatorKey)||!isR5CoordinatorKey(assertionKey)||
     sameR5CoordinatorKey(shadowCoordinatorKey,sharedCoordinatorKey)||sameR5CoordinatorKey(shadowCoordinatorKey,assertionKey)||!providerKey)
    return json({code:'SHADOW_CONFIGURATION_REQUIRED'},503);
  const authorization=req.headers.get('authorization')??'';
  if(!/^Bearer [A-Za-z0-9._~-]{40,8192}$/.test(authorization)||req.headers.get('apikey')!==publishableKey)return closed('SHADOW_AUTH_REQUIRED',401);
  let proof;
  try{proof=await verifyR5ShadowCoordinatorRequest({request:req,rawBody:raw,key:shadowCoordinatorKey,cryptoImpl,onSafeFailure:code=>console.warn(code)});}catch{return closed('SHADOW_COORDINATOR_AUTH_REQUIRED');}
  if(!proof)return closed('SHADOW_COORDINATOR_AUTH_REQUIRED');
  const actor=await verifyTeacherScope({req,proof,publishableKey,fetchImpl});
  if(!actor)return closed('SHADOW_RUN_NOT_FOUND',404);
  let store;
  try{
   store=evidenceStore({url,serviceKey:storageKey,secrets:[shadowCoordinatorKey,publishableKey,authorization,providerKey],fetchImpl});
   await store.assertPrivateBucket();
  }catch{return json({code:'SHADOW_EVIDENCE_STORAGE_UNAVAILABLE'},503);}
  try{
   const nonceReceipt=await store.createNonce(proof.nonce);
   if(!nonceReceipt.created)return closed('SHADOW_ASSERTION_REPLAYED',409);
  }catch{return json({code:'SHADOW_REPLAY_GUARD_UNAVAILABLE'},503);}
  const scope={owner_id:actor,run_id:proof.run_id};
  try{
   if(body.task==='EVIDENCE_READ'){
    if(body.part==='progress' && body.request_id===scope.run_id){
     const budget=directPilotBudget({env,fetchImpl});
     return json(await budget.progress(actor,scope.run_id));
    }
    const saved=await store.get({...scope,id:body.request_id,part:body.part||'result'});
    return saved?json(saved):json({status:'PENDING'},202);
   }
   if(body.task==='BLUEPRINT_TRACE_WRITE'){
    if(body.trace?.run_id!==scope.run_id)return closed('SHADOW_RUN_NOT_FOUND',404);
    await blueprintTraceStore(store).write({...scope,trace:body.trace});
    return json({status:'PERSISTED'});
   }
   if(body.task==='BLUEPRINT_TRACE_READ'){
    return json({traces:await blueprintTraceStore(store).recover({...scope,composition_id:body.composition_id,blueprint_id:body.blueprint_id})});
   }
   const operation=classifyShadowOperation(body);
   if(!operation.valid)return json({code:'INVALID_SHADOW_OPERATION'},400);
   if(operation.blueprintTask&&(!body.input?.constraints||!body.input?.curriculum||!body.input?.methodology||(body.task==='GENERATE'&&body.input.blueprint)))return json({code:'INVALID_INPUT'},400);
   if(typeof body.system!=='string'||!body.prompt||typeof body.prompt!=='object')return json({code:'INVALID_PROMPT'},400);
   const maxOutputTokens=outputBudget(body.task,body.model,body.output_diagnostic===true);
   const bodyHash=await sha256(raw,cryptoImpl);
   const direct=body.direct_contract==='DIRECT_SCHEMA_V3_2' && body.task==='GENERATE' && body.request_id===scope.run_id;
   if(body.direct_contract && (!direct || !body.direct_context))return json({code:'DIRECT_CONTRACT_INVALID'},400);
   const requestRecord={...(direct?{direct_contract:body.direct_contract,direct_context:body.direct_context,direct_submission:{system:body.system,response_schema:body.response_schema,input:body.input,prompt_version:body.prompt_version}}:{}),timestamp:new Date().toISOString(),task:body.task,model:body.model,max_output_tokens:maxOutputTokens,input_hash:body.input_hash||null,signed_request_sha256:bodyHash,status:'STARTED'};
   const previous=await store.get({...scope,id:body.request_id,part:'request'});
   if(previous){
    if(previous.signed_request_sha256!==bodyHash)return json({code:'SHADOW_REQUEST_ID_CONFLICT'},409);
    // A retry with the same durable request is acknowledgement recovery only.
    if(!direct)return json({status:'ACCEPTED',request_id:body.request_id},202);
   }
   const receipt=previous?{created:true}:await store.put({...scope,id:body.request_id,part:'request',data:requestRecord});
   if(!receipt.created){
    const previous=await store.get({...scope,id:body.request_id,part:'request'});
    if(previous?.signed_request_sha256!==bodyHash)return json({code:'SHADOW_REQUEST_ID_CONFLICT'},409);
    // An earlier request may have reached the provider before its ACK was lost.
    // Return the same durable request id; never invoke the provider a second time.
    if(!direct)return json({status:'ACCEPTED',request_id:body.request_id},202);
   }
   const budget=direct?directPilotBudget({env,fetchImpl}):null;
   const providerScope={owner:actor,stage:'authoring',run:scope.run_id};
   let dispatch;
   if(budget){
    try{dispatch=await budget.reserve(providerScope);}
    catch(error){
     if(error.code==='DIRECT_DISPATCH_EXISTS')return json({status:'ACCEPTED',request_id:body.request_id},202);
     return json({code:error.code||'DIRECT_BUDGET_UNAVAILABLE'},error.status||503);
    }
   }
   const execute=async()=>{
    const start=Date.now();
    const deadline=start+MAX_PROVIDER_WALL_MS;
    const providerEndpoint=`https://generativelanguage.googleapis.com/v1beta/models/${body.model}:generateContent`;
    const providerBody=JSON.stringify({systemInstruction:{parts:[{text:body.system}]},contents:[{role:'user',parts:[{text:JSON.stringify(body.prompt)}]}],generationConfig:{maxOutputTokens,responseFormat:{text:{mimeType:'APPLICATION_JSON',schema:body.response_schema}}}});
    let response,providerRaw='';
    for(let attempt=0;attempt<=OVERLOAD_BACKOFF_MS.length;attempt++){
     const remainingMs=Math.max(10000,Math.min(170000,deadline-Date.now()));
     const init={method:'POST',headers:{'content-type':'application/json','x-goog-api-key':providerKey},body:providerBody,signal:AbortSignal.timeout(remainingMs)};
     if(!budget)response=await providerFetch(providerEndpoint,init);
     else if(attempt===0)response=await budget.send(dispatch,providerFetch,providerEndpoint,init,true);
     else{
      try{response=await budget.fetch({...providerScope,sequence:attempt},providerFetch,providerEndpoint,init);}
      catch(error){if(error.code==='DIRECT_LIMIT_REACHED')break;throw error;}
     }
     providerRaw=await response.text();
     if(!isRetryablePreInferenceOverload(response.status,providerRaw))break;
     if(attempt>=OVERLOAD_BACKOFF_MS.length)break;
     const waitMs=OVERLOAD_BACKOFF_MS[attempt];
     if(deadline-Date.now()<=waitMs+15000)break;
     await sleep(waitMs);
    }
    return persistProviderResponse(providerRaw,{task:body.task,model:body.model,http_status:response.status,latency_ms:Date.now()-start,max_output_tokens:maxOutputTokens,diagnostic:body.output_diagnostic===true,secrets:[providerKey,storageKey,shadowCoordinatorKey,publishableKey,authorization],persist:(part,data)=>store.put({...scope,id:body.request_id,part,data})});
   };
   const job=(async()=>{
    try{const result=await execute();await store.put({...scope,id:body.request_id,part:'result',data:result});}
    catch{try{await store.put({...scope,id:body.request_id,part:'result',data:{http_status:502,body:{code:'SHADOW_EXECUTION_FAILED'}}});}catch{/* Persist failure remains pending; no sensitive error logging. */}}
    finally{if(dispatch)await budget.close(dispatch);}
   })();
   waitUntil(job);
   return json({status:'ACCEPTED',request_id:body.request_id},202);
  }catch{
   return json({code:'SHADOW_OPERATION_FAILED'},502);
  }
 };
}
