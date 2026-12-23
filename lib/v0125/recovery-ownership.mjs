// Shared server-only ownership boundary; also used by read-only history metadata.
// Reuses Supabase Auth getUser's HTTP endpoint and the ownership predicate used
// by persist-final-plan-snapshot-v1. This does not verify JWTs itself.
import {terminalOutcomeFromValidator} from '../v0124/history-fidelity.mjs';
import {planRunRequestHash,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../../supabase/functions/initialize-plan-run-v1/contract.mjs';
const URL='https://dvcrwzxznuqongutnifn.supabase.co';
const R5_LAB_URL='https://uttzuegoegquowakyfoh.supabase.co';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const closed=(code,status)=>Object.assign(Error(code),{code,status});
export async function verifyExistingRecoveryOwner({authorization,run_id,publishableKey,fetchImpl=fetch,includeMetadata=false,checkTerminal=false,supabaseUrl=URL}={}){
 if(typeof authorization!=='string'||!/^Bearer \S+$/.test(authorization))throw closed('RECOVERY_AUTH_REQUIRED',401);
 if(!uuid(run_id))throw closed('RECOVERY_OWNED_RUN_REQUIRED',412);
 if(typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_'))throw closed('RECOVERY_AUTH_CONFIGURATION_REQUIRED',503);
 if(supabaseUrl!==URL&&supabaseUrl!==R5_LAB_URL)throw closed('RECOVERY_AUTH_CONFIGURATION_REQUIRED',503);
 const headers={apikey:publishableKey,authorization,accept:'application/json'};
 const read=async(path)=>{
  let response;
  try{response=await fetchImpl(supabaseUrl+path,{method:'GET',redirect:'error',headers,signal:AbortSignal.timeout(20000)});}
  catch{throw closed('RECOVERY_AUTH_LOOKUP_UNAVAILABLE',503);}
  if(!response.ok){
   if(response.status===401)throw closed('RECOVERY_AUTH_REQUIRED',401);
   if(response.status===403)throw closed('RECOVERY_ACCESS_DENIED',403);
   throw closed('RECOVERY_AUTH_LOOKUP_UNAVAILABLE',503);
  }
  try{return await response.json();}catch{throw closed('RECOVERY_AUTH_RESPONSE_INVALID',503);}
 };
 // Authoritative user from Supabase Auth, never decoded token/body metadata.
 const user=await read('/auth/v1/user');
 if(!uuid(user?.id))throw closed('RECOVERY_AUTH_REQUIRED',401);
 const params=new URLSearchParams({select:includeMetadata?'run_id,user_id,status,engine_version,retrieval_version,request_hash':checkTerminal?'run_id,user_id,status,terminal:validator_json->r5_terminal_outcome':'run_id,user_id',run_id:`eq.${run_id}`,user_id:`eq.${user.id}`,limit:'1'});
 const rows=await read('/rest/v1/plan_runs?'+params);
 if(!Array.isArray(rows))throw closed('RECOVERY_AUTH_RESPONSE_INVALID',503);
 // Explicit non-null ownership check supplements authenticated RLS.
 if(rows.length!==1||!uuid(rows[0]?.user_id)||rows[0].user_id.toLowerCase()!==user.id.toLowerCase()||typeof rows[0].run_id!=='string'||rows[0].run_id.toLowerCase()!==run_id.toLowerCase())throw closed('RECOVERY_OWNED_RUN_NOT_FOUND',404);
 const identity={owner:user.id.toLowerCase(),run_id:rows[0].run_id.toLowerCase()};
 if(checkTerminal&&['REVISAR','ERROR','FAILED','NEEDS_ADJUSTMENT'].includes(rows[0].status)){
  const terminal=terminalOutcomeFromValidator({r5_terminal_outcome:rows[0].terminal});
  if(terminal)return Object.freeze({...identity,terminalStatus:terminal.status});
 }
 if(!includeMetadata)return Object.freeze(identity);
 const row=rows[0],version=value=>value==null?null:typeof value==='string'&&/^[a-z0-9_.-]{1,120}$/i.test(value)?value:undefined;
 if(typeof row.status!=='string'||! /^[A-Z_]{1,50}$/.test(row.status)||version(row.engine_version)===undefined||version(row.retrieval_version)===undefined||row.request_hash!=null&&(typeof row.request_hash!=='string'||!/^[a-f0-9]{64}$/i.test(row.request_hash)))throw closed('RECOVERY_AUTH_RESPONSE_INVALID',503);
 return Object.freeze({...identity,status:row.status,engine_version:version(row.engine_version),retrieval_version:version(row.retrieval_version),request_hash:row.request_hash??null});
}
export function classifyPlanRunStatus(status){
 if(['GENERATING','PENDING','QUEUED'].includes(status))return 'PENDING';
 if(['COMPLETED','COMPLETE','APROBADO','READY_FOR_TEACHER','SUCCESS'].includes(status))return 'COMPLETED';
 if(['FAILED','ERROR','REJECTED','RECHAZADO','CANCELLED'].includes(status))return 'FAILED';
 return 'UNKNOWN';
}
export async function recoverOwnedPlanRun({authorization,run_id,publishableKey,input,fetchImpl=fetch,supabaseUrl=URL}={}){
 let run;
 try{run=await verifyExistingRecoveryOwner({authorization,run_id,publishableKey,fetchImpl,supabaseUrl,includeMetadata:true});}
 catch(error){if(error?.code==='RECOVERY_OWNED_RUN_NOT_FOUND')return Object.freeze({found:false,state:'NOT_FOUND'});throw error;}
 const expected=await planRunRequestHash(input);
 if(run.request_hash!==expected)throw closed('PLAN_RUN_INITIALIZATION_CONFLICT',409);
 if(run.engine_version!==PLAN_RUN_ENGINE||run.retrieval_version!==PLAN_RUN_PREFLIGHT_VERSION)throw closed('PLAN_RUN_VERSION_CONFLICT',409);
 const {owner,...metadata}=run;
 return Object.freeze({found:true,state:classifyPlanRunStatus(run.status),run:Object.freeze(metadata),hash_verified:true,pipeline_activity:'NOT_ESTABLISHED_BY_RECORD',continuation_enabled:false});
}
