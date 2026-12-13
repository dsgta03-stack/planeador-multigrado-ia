import {verifyExistingRecoveryOwner,recoverOwnedPlanRun} from './recovery-ownership.mjs';
import {planRunInput} from '../../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {resolveStage7LabTarget,createStage7LabFetch} from './stage7-lab-supabase-target.mjs';
const PRODUCTION_URL='https://dvcrwzxznuqongutnifn.supabase.co';
const fail=(code,status)=>Object.assign(Error(code),{code,status});
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const statuses={PLAN_RUN_AUTH_REQUIRED:401,PLAN_RUN_AUTH_UNAVAILABLE:503,PLAN_RUN_LOOKUP_UNAVAILABLE:503,PLAN_RUN_INITIALIZATION_UNCONFIRMED:503,R5_PRIVATE_BUNDLE_CONTRACT_REJECTED:502,PLAN_RUN_NOT_FOUND:404,PLAN_RUN_INITIALIZATION_CONFLICT:409,PLAN_RUN_INITIALIZATION_INVALID:400,PLAN_RUN_INPUT_TOO_LARGE:413,PLAN_RUN_CONFIGURATION_REQUIRED:503,PLAN_RUN_PREFLIGHT_DISABLED:503};
const failures={...statuses,PLAN_RUN_VERSION_CONFLICT:409,PLAN_RUN_UNCERTAIN_NOT_FOUND:409,PLAN_RUN_ALREADY_INITIALIZED:409,PLAN_RUN_RESUME_NOT_CONNECTED:409,RECOVERY_AUTH_REQUIRED:401,RECOVERY_OWNED_RUN_REQUIRED:412,RECOVERY_AUTH_CONFIGURATION_REQUIRED:503,RECOVERY_AUTH_LOOKUP_UNAVAILABLE:503,RECOVERY_ACCESS_DENIED:403,RECOVERY_AUTH_RESPONSE_INVALID:503,RECOVERY_OWNED_RUN_NOT_FOUND:404};
Object.assign(failures,{LAB_COORDINATOR_AUTH_REQUIRED:403,RECOVERY_FORBIDDEN:403});
export const planRunPreflightFailure=error=>Object.hasOwn(failures,error?.code)?{code:error.code,status:failures[error.code]}:{code:'PLAN_RUN_INITIALIZATION_UNCONFIRMED',status:503};
export async function authenticatedPlanRunPreflight({body,initializationId,authorization,publishableKey,fetchImpl=fetch,recoveryFirst=false,initializationUncertain=false,allowExistingForR5Initialization=false,supabaseUrl=PRODUCTION_URL,labProjectRef}={}){
 if(typeof authorization!=='string'||!/^Bearer \S+$/.test(authorization))throw fail('PLAN_RUN_AUTH_REQUIRED',401);
 let targetUrl=supabaseUrl,transport=fetchImpl;
 if(labProjectRef!==undefined){
  try{const target=resolveStage7LabTarget({projectRef:labProjectRef,url:supabaseUrl,publishableKey});targetUrl=target.url;transport=createStage7LabFetch({fetchImpl,url:target.url});}
  catch{throw fail('PLAN_RUN_CONFIGURATION_REQUIRED',503);}
 }else if(supabaseUrl!==PRODUCTION_URL){throw fail('PLAN_RUN_CONFIGURATION_REQUIRED',503);}
 const mode=body?.plan_run_mode??'NEW';
 if(mode==='RESUME'){
  const context=await verifyExistingRecoveryOwner({authorization,run_id:body?.run_id,publishableKey,fetchImpl:transport,supabaseUrl:targetUrl});
  // Ownership only. Do not accidentally restart the full pipeline as a resume.
  return {...context,mode:'RESUME'};
 }
 if(mode!=='NEW'||!body||typeof body!=='object'||Array.isArray(body)||body.run_id!=null||!uuid(initializationId))throw fail('PLAN_RUN_INITIALIZATION_INVALID',400);
 if(typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_'))throw fail('PLAN_RUN_CONFIGURATION_REQUIRED',503);
 if(recoveryFirst&&!allowExistingForR5Initialization){
  const saved=await recoverOwnedPlanRun({authorization,run_id:initializationId,publishableKey,input:body,fetchImpl:transport,supabaseUrl:targetUrl});
  // Reusing a row never implies permission to rerun the full pipeline.
  if(saved.found)throw fail('PLAN_RUN_ALREADY_INITIALIZED',409);
  if(initializationUncertain)throw fail('PLAN_RUN_UNCERTAIN_NOT_FOUND',409);
 }
 let response,payload;
 try{
  response=await transport(targetUrl+'/functions/v1/initialize-plan-run-v1',{method:'POST',headers:{'content-type':'application/json',apikey:publishableKey,authorization},body:JSON.stringify({mode:'NEW',initialization_id:initializationId,input_json:planRunInput(body)}),signal:AbortSignal.timeout(20000)});
  payload=await response.json();
 }catch{throw fail('PLAN_RUN_INITIALIZATION_UNCONFIRMED',503);}
 if(!response.ok)throw fail(Object.hasOwn(statuses,payload?.code)?payload.code:'PLAN_RUN_INITIALIZATION_UNCONFIRMED',Object.hasOwn(statuses,payload?.code)?statuses[payload.code]:503);
 if(response.status===200&&payload?.code==='PLAN_RUN_ALREADY_INITIALIZED'&&payload.run_id===initializationId.toLowerCase()){
  // R5's admitted, same-UUID retry must be able to finish its separate
  // canonical-context/checkpoint initialization after plan_runs committed but
  // the worker transport rejected the first request. The Edge initializer
  // already re-verified JWT, owner under RLS, request hash and versions. This
  // opt-in only returns the verified run to the R5 initializer; it does not
  // start the provider pipeline or permit a new run_id.
  if(allowExistingForR5Initialization)return Object.freeze({run_id:initializationId.toLowerCase(),mode:'NEW',initialization_status:'EXISTING'});
  throw fail('PLAN_RUN_ALREADY_INITIALIZED',409);
 }
 if(response.status!==201||payload?.code!=='PLAN_RUN_INITIALIZED'||payload.initialization_status!=='CREATED'||payload.run_id!==initializationId.toLowerCase())throw fail('PLAN_RUN_INITIALIZATION_UNCONFIRMED',503);
 return Object.freeze({run_id:payload.run_id,mode:'NEW'});
}
