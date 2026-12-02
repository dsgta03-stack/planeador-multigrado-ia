// Isolated persistence test. No pipeline or model dependencies.
import {recoverOwnedPlanRun} from '../v0125/recovery-ownership.mjs';
export const INITIALIZATION_TEST_PATH='/api/initialization-persistence-test';
const endpoint='https://dvcrwzxznuqongutnifn.supabase.co/functions/v1/initialize-plan-run-v1';
export const syntheticInitializationInput=Object.freeze({test_marker:'MULTIPLAN_PREFLIGHT_PERSISTENCE_TEST_V1',purpose:'Synthetic persistence protocol only; no planning or curriculum'});
export function createInitializationTestRoute({env,readBody,bearer,json,fetchImpl,logger=console.error}){
 return async(req,res)=>{
  if(env.MULTIPLAN_INITIALIZATION_TEST_ENABLED!=='1')return json(res,404,{code:'NOT_FOUND'});
  if(req.method!=='POST')return json(res,405,{code:'METHOD_NOT_ALLOWED'});
  const authorization=bearer(req);
  if(!/^Bearer \S+$/.test(authorization))return json(res,401,{code:'AUTH_REQUIRED'});
  let body;try{body=JSON.parse(await readBody(req,2048));}catch{return json(res,400,{code:'TEST_INPUT_INVALID'});}
  if(!body||Object.keys(body).some(k=>!['initialization_id','discard_response','conflict_probe'].includes(k))||typeof body.initialization_id!=='string'||! /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(body.initialization_id)||body.discard_response!=null&&typeof body.discard_response!=='boolean'||body.conflict_probe!=null&&typeof body.conflict_probe!=='boolean'||body.conflict_probe&&body.discard_response)return json(res,400,{code:'TEST_INPUT_INVALID'});
  const key=env.SUPABASE_PUBLISHABLE_KEY;
  if(typeof key!=='string'||!key.startsWith('sb_publishable_'))return json(res,503,{code:'TEST_CONFIGURATION_REQUIRED'});
  const input=body.conflict_probe?{...syntheticInitializationInput,purpose:'Synthetic deliberate hash conflict; no planning or curriculum'}:syntheticInitializationInput;
  if(env.MULTIPLAN_PLAN_RUN_RECOVERY_FIRST==='1'){
   let recovered;
   try{recovered=await recoverOwnedPlanRun({authorization,run_id:body.initialization_id,publishableKey:key,input,fetchImpl});}
   catch(error){const status=error?.status===401?401:error?.status===403?403:error?.status===409?409:503;const code=status===409?error.code:status===401?'PLAN_RUN_AUTH_REQUIRED':status===403?'PLAN_RUN_TEST_ACCESS_DENIED':'PLAN_RUN_READ_UNAVAILABLE';return json(res,status,{code});}
   if(recovered.found){
    if(body.discard_response)return json(res,503,{code:'TEST_RESPONSE_DISCARDED',initialization_id:body.initialization_id});
    return json(res,200,{code:'PLAN_RUN_ALREADY_INITIALIZED',run_id:recovered.run.run_id,initialization_status:'EXISTING',processing_state:recovered.state,hash_verified:true,pipeline_activity:recovered.pipeline_activity,continuation_enabled:false});
   }
   // An absent read does not resolve an earlier ambiguous write. Never resend it.
   if(req.headers?.['x-multiplan-initialization-uncertain']==='1')return json(res,409,{code:'PLAN_RUN_UNCERTAIN_NOT_FOUND',initialization_id:body.initialization_id});
  }
  const started=Date.now();let phase='FETCH',httpStatus=null;
  const allowedNames=['Error','TypeError','SyntaxError','TimeoutError','AbortError','AggregateError','ConnectTimeoutError','HeadersTimeoutError','BodyTimeoutError'];
  const allowedCodes=['EACCES','EPERM','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CERT_HAS_EXPIRED','DEPTH_ZERO_SELF_SIGNED_CERT','ERR_TLS_CERT_ALTNAME_INVALID','ABORT_ERR'];
  const safe=(value,list)=>typeof value==='string'&&list.includes(value)?value:value==null?null:'REDACTED';
  try{
   const response=await fetchImpl(endpoint,{method:'POST',headers:{'content-type':'application/json',apikey:key,authorization},body:JSON.stringify({mode:'NEW',initialization_id:body.initialization_id,input_json:input}),signal:AbortSignal.timeout(20000)});
   phase='RESPONSE_JSON';httpStatus=Number.isInteger(response.status)?response.status:null;
   const result=await response.json();
   // Deliberately discard only a successful response, after the real operation returned.
   if(response.ok&&body.discard_response)return json(res,503,{code:'TEST_RESPONSE_DISCARDED',initialization_id:body.initialization_id});
   const codes=['PLAN_RUN_INITIALIZED','PLAN_RUN_ALREADY_INITIALIZED','PLAN_RUN_INITIALIZATION_CONFLICT','PLAN_RUN_PREFLIGHT_DISABLED','PLAN_RUN_TEST_ACCESS_DENIED','PLAN_RUN_AUTH_REQUIRED','PLAN_RUN_NOT_FOUND','PLAN_RUN_INITIALIZATION_UNCONFIRMED'];
   if(!codes.includes(result?.code))return json(res,502,{code:'TEST_UPSTREAM_UNCONFIRMED'});
   const success=response.status===201&&result.code==='PLAN_RUN_INITIALIZED'||response.status===200&&result.code==='PLAN_RUN_ALREADY_INITIALIZED';
   if(response.ok&&(!success||result.run_id!==body.initialization_id.toLowerCase()))return json(res,502,{code:'TEST_UPSTREAM_UNCONFIRMED'});
   return json(res,response.status,{code:result.code,...(success?{run_id:result.run_id,initialization_status:result.initialization_status}: {})});
  }catch(error){
   try{logger('[INITIALIZATION_TEST_TRANSPORT_ERROR]',{phase,timestamp:new Date().toISOString(),duration_ms:Date.now()-started,http_status:httpStatus,error_name:safe(error?.name,allowedNames),error_code:safe(error?.code,allowedCodes),cause_name:safe(error?.cause?.name,allowedNames),cause_code:safe(error?.cause?.code,allowedCodes)});}catch{}
   return json(res,503,{code:'TEST_UPSTREAM_UNCONFIRMED'});
  }
 };
}
