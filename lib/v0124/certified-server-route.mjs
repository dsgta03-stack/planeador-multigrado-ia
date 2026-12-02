import {createCertifiedPipelineRunner} from './certified-runtime.mjs';
import {createCertifiedPlanRoute} from './certified-plan-route.mjs';
import {createSupabaseCurriculumLookup} from '../../shadow/router-integration-v1/supabase-curriculum.mjs';
import {tryAcquireGeneration,GENERATION_BUSY_CODE} from './generation-exclusion.mjs';
import {authenticatedPlanRunPreflight,planRunPreflightFailure} from '../v0125/plan-run-preflight.mjs';
import {resolveStage7LabTarget,resolveStage7LabShadowTarget,createStage7LabFetch} from '../v0125/stage7-lab-supabase-target.mjs';

// The public project URL is the one already used by v0.12.4 history and review.
// The publishable key and provider credentials are supplied by the environment.
const PROJECT_SUPABASE_URL='https://dvcrwzxznuqongutnifn.supabase.co';
const closed=(json,res,status,code)=>json(res,status,{code});

/** Mountable HTTP boundary. Constructing this handler has no network or provider effects. */
export function createCertifiedServerRoute({
 env=process.env,readBody,bearer,json,
 runtimeFactory=createCertifiedPipelineRunner,
 planRouteFactory=createCertifiedPlanRoute,
 curriculumLookupFactory=createSupabaseCurriculumLookup,
 fetchImpl=fetch,planRunPreflight=authenticatedPlanRunPreflight
}={}){
 if(typeof readBody!=='function'||typeof bearer!=='function'||typeof json!=='function')
  throw Error('CERTIFIED_HTTP_HELPERS_REQUIRED');
 return async function handleCertifiedServerRoute(req,res){
  // This branch must precede all request parsing and dependency construction.
  if(env.MULTIPLAN_CERTIFIED_R2_ENABLED!=='1')return closed(json,res,404,'CERTIFIED_ROUTE_DISABLED');
  if(req.method!=='POST')return closed(json,res,405,'METHOD_NOT_ALLOWED');
  const authorization=bearer(req);
  if(typeof authorization!=='string'||!/^Bearer \S+$/.test(authorization))
   return closed(json,res,401,'USER_AUTHORIZATION_REQUIRED');
  let body;
  try{body=JSON.parse((await readBody(req))||'{}');}
  catch(error){return closed(json,res,String(error?.message).includes('PAYLOAD_TOO_LARGE')?413:400,
   String(error?.message).includes('PAYLOAD_TOO_LARGE')?'PAYLOAD_TOO_LARGE':'INVALID_JSON');}
  const releaseGeneration=tryAcquireGeneration();
  if(!releaseGeneration)return closed(json,res,409,GENERATION_BUSY_CODE);
  try{
   const labProducer=env.MULTIPLAN_STAGE7_R5_LAB_PRODUCER_ENABLED==='1';
   const supabaseTarget=labProducer?resolveStage7LabTarget({
    projectRef:env.MULTIPLAN_STAGE7_R5_LAB_PROJECT_REF,
    url:env.MULTIPLAN_STAGE7_R5_LAB_SUPABASE_URL,
    publishableKey:env.MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY
   }):{url:PROJECT_SUPABASE_URL,publishableKey:env.SUPABASE_PUBLISHABLE_KEY};
   const supabaseFetch=labProducer?createStage7LabFetch({fetchImpl,url:supabaseTarget.url}):fetchImpl;
   const pipelineTarget=labProducer?resolveStage7LabShadowTarget({
    endpoint:env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT,
    token:env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_TOKEN,
    identity:env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_IDENTITY
   }):{endpoint:env.MULTIPLAN_CERTIFIED_R2_ENDPOINT,token:env.MULTIPLAN_CERTIFIED_R2_TOKEN,identity:env.MULTIPLAN_CERTIFIED_R2_IDENTITY};
   let verifiedRunId=null;
   if(env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1'){
    try{
     const initialized=await planRunPreflight({body,authorization,initializationId:req.headers?.['x-multiplan-initialization-id'],publishableKey:supabaseTarget.publishableKey,fetchImpl:supabaseFetch,supabaseUrl:supabaseTarget.url,...(labProducer?{labProjectRef:supabaseTarget.projectRef}:{}),recoveryFirst:env.MULTIPLAN_PLAN_RUN_RECOVERY_FIRST==='1',initializationUncertain:req.headers?.['x-multiplan-initialization-uncertain']==='1'});
     if(initialized?.mode==='RESUME')return closed(json,res,409,'PLAN_RUN_RESUME_NOT_CONNECTED');
     verifiedRunId=initialized?.run_id;
     if(typeof verifiedRunId!=='string'||!verifiedRunId)throw Error('PREFLIGHT_RESPONSE_INVALID');
    }catch(error){const failure=planRunPreflightFailure(error);return closed(json,res,failure.status,failure.code);}
   }
   const pipelineRunner=runtimeFactory({
    endpoint:pipelineTarget.endpoint,
    token:pipelineTarget.token,
    identity:pipelineTarget.identity,
    workedV2Experimental:env.MULTIPLAN_WORKED_V2_EXPERIMENTAL==='1',
    fetchImpl:supabaseFetch
   });
   const curriculumLookup=curriculumLookupFactory({
    url:supabaseTarget.url,
    publishableKey:supabaseTarget.publishableKey,
    authorization,
    fetchImpl:supabaseFetch
   });
   const route=planRouteFactory({curriculumLookup,pipelineRunner});
   const result=await route({body:verifiedRunId?{...body,run_id:verifiedRunId}:body,authorization});
   if(!Number.isInteger(result?.http_status)||result.http_status<100||result.http_status>599||!result.body)
    throw Error('CERTIFIED_ROUTE_RESPONSE_INVALID');
   if(result.http_status===200&&(result.body.status!=='READY_FOR_TEACHER'||result.body.renderable!==true||!result.body.view_model))
    throw Error('CERTIFIED_ROUTE_SUCCESS_INVALID');
   return json(res,result.http_status,verifiedRunId?{...result.body,run_id:verifiedRunId}:result.body);
  }catch{
   // Neither configuration errors nor provider exceptions may expose secrets.
   return closed(json,res,503,'CERTIFIED_ROUTE_UNAVAILABLE');
  }finally{
   releaseGeneration();
  }
 };
}
