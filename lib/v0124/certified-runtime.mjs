import {createDurableReadRecovery,isTransientDurableReadError} from '../../shadow/project-blueprint-v1/durable-read-recovery.mjs';
import {compositionErrorMetadata,safeCompositionProviderCode} from '../../shadow/project-composition-v1/provider-error.mjs';
import {deepFreeze,hash} from '../../shadow/project-blueprint-v1/contracts.mjs';
import {callProvider as callBlueprintProvider} from '../../shadow/project-blueprint-v1/provider.mjs';
import {semanticInputHash} from '../../shadow/project-blueprint-v1/gate.mjs';
import {stageReviewTelemetry} from '../../shadow/project-blueprint-v1/semantic-evidence.mjs';
import {createBlueprintEvidenceTransport} from '../../shadow/project-blueprint-v1/evidence-trace.mjs';
import {constructionPlan} from '../../shadow/project-blueprint-v1/construction.mjs';
import {runShadowPipeline} from '../../shadow/pipeline-v1/pipeline.mjs';
import {SESSION_PROVIDER_MODEL} from '../../shadow/pipeline-v1/session-provider.mjs';
import {reserveProviderOperation,durableOperationFetch} from '../../shadow/pipeline-v1/provider-operations.mjs';
import {createSessionGraphDriversSplitCritical} from '../../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {createProjectCompositionProvider,PROJECT_COMPOSITION_PROMPT_VERSION} from '../../shadow/project-composition-v1/provider.mjs';
import {createR5ShadowAuthenticatedFetch} from '../../shadow/pipeline-v1/r5-shadow-authenticated-fetch.mjs';
import {isR5CoordinatorKey} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';

export const CERTIFIED_RUNTIME_VERSION='V0124_CERTIFIED_PIPELINE_RUNTIME_V1';
const ENDPOINT_PATH='/functions/v1/plan-project-blueprint-v1-shadow';

const RUN_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function assertConfig({endpoint,token,identity,shadowCoordinatorKey,publishableKey,model,maxSessionRepairs,fetchImpl,sleep,factories}){
 let parsed;
 try{parsed=new URL(endpoint);}catch{throw Error('CERTIFIED_SHADOW_ENDPOINT_REQUIRED');}
 if(parsed.protocol!=='https:'||parsed.pathname!==ENDPOINT_PATH||parsed.search||parsed.hash||parsed.username||parsed.password)
  throw Error('CERTIFIED_SHADOW_ENDPOINT_REQUIRED');
 if(shadowCoordinatorKey!=null){
  if(!isR5CoordinatorKey(shadowCoordinatorKey)||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey??''))throw Error('R5_SHADOW_AUTH_CONFIGURATION_REQUIRED');
  if(parsed.origin!=='https://uttzuegoegquowakyfoh.supabase.co')throw Error('R5_SHADOW_TARGET_INVALID');
 }else{
  if(typeof token!=='string'||token.length<40)throw Error('CERTIFIED_PROVIDER_TOKEN_REQUIRED');
  if(typeof identity!=='string'||!identity.trim())throw Error('CERTIFIED_PROVIDER_IDENTITY_REQUIRED');
 }
 if(model!==SESSION_PROVIDER_MODEL)throw Error('CERTIFIED_MODEL_LOCKED');
 if(maxSessionRepairs!==1)throw Error('CERTIFIED_MAX_SESSION_REPAIRS_LOCKED');
 if(typeof fetchImpl!=='function'||(sleep!==undefined&&typeof sleep!=='function'))throw Error('CERTIFIED_TRANSPORT_INVALID');
 for(const key of ['constructionPlan','createSessionGraphDriversSplitCritical','createProjectCompositionProvider','runShadowPipeline'])
  if(typeof factories[key]!=='function')throw Error('CERTIFIED_FACTORY_INVALID');
}

// Keep provider errors useful, but never expose the provider credential or a
// caller's Authorization header in a pipeline result or its diagnostics.
function redact(value,secrets){
 if(typeof value==='string'){
  let clean=value;
  for(const secret of secrets)if(secret)clean=clean.split(secret).join('[REDACTED]');
  return clean.replace(/\b(Bearer\s+)[^\s,;"']+/gi,'$1[REDACTED]');
 }
 if(Array.isArray(value))return value.map(item=>redact(item,secrets));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value)
  .filter(([key])=>!/(?:^|_)(?:authorization|token|credential|secret)(?:$|_)/i.test(key))
  .map(([key,item])=>[key,redact(item,secrets)]));
 return value;
}

/** Constructing the runner validates configuration but does not create drivers or call a provider. */
export function createCertifiedPipelineRunner({
 endpoint,token,identity,model=SESSION_PROVIDER_MODEL,maxSessionRepairs=1,
 shadowCoordinatorKey=null,publishableKey=null,
 evidenceDirectory=null,graphId=null,fetchImpl=fetch,sleep,workedV2Experimental=false,
 // Technical injection for deterministic local tests; defaults are the certified modules.
 factories={constructionPlan,createSessionGraphDriversSplitCritical,createProjectCompositionProvider,runShadowPipeline}
}={}){
 const secureR5=shadowCoordinatorKey!==null&&shadowCoordinatorKey!==undefined;
 assertConfig({endpoint,token,identity,shadowCoordinatorKey:secureR5?shadowCoordinatorKey:null,publishableKey,model,maxSessionRepairs,fetchImpl,sleep,factories});
 return async function certifiedPipelineRunner(sources,{authorization,owner_id,run_id}={}){
  if(secureR5&&(!/^Bearer [A-Za-z0-9._~-]{40,8192}$/.test(authorization??'')||!RUN_UUID.test(owner_id??'')||!RUN_UUID.test(run_id??'')))throw Error('R5_SHADOW_SCOPE_REQUIRED');
  const scopedFetch=secureR5?createR5ShadowAuthenticatedFetch({endpoint,authorization,owner_id,run_id,publishableKey,shadowCoordinatorKey,fetchImpl}):fetchImpl;
  const operationFetch=durableOperationFetch(scopedFetch);
  const bearerToken=secureR5?authorization.slice(7):token;
  const resolvedIdentity=secureR5?owner_id:identity;
  const transport={endpoint,token:bearerToken,identity:resolvedIdentity,model,durableEvidence:true,fetchImpl:scopedFetch,...(secureR5?{shadowCoordinatorKey,publishableKey,owner_id,run_id,authorization,authenticatedTransport:true}:{}),...(sleep?{sleep}:{})};
  const secrets=[token,bearerToken,authorization,secureR5?shadowCoordinatorKey:null,secureR5?publishableKey:null].filter(value=>typeof value==='string'&&value);
  try{
  if(!sources||Object.keys(sources).sort().join(',')!=='constraints,curriculum,methodology')
   throw Error('PIPELINE_REQUIRES_EXACT_SOURCE_ARTIFACTS');
  const plan=factories.constructionPlan(sources,{flexible:true});
  const sessionDrivers=factories.createSessionGraphDriversSplitCritical(transport);
   const projectCompositionProvider=
    factories.createProjectCompositionProvider({
     invoke:async request=>{
      const wait=sleep||((ms)=>new Promise(resolve=>setTimeout(resolve,ms)));
      for(let logicalAttempt=1;logicalAttempt<=3;logicalAttempt++){
      const requestId=await reserveProviderOperation(globalThis.crypto.randomUUID(),{...request,task:'PROJECT_COMPOSITION',prompt_version:PROJECT_COMPOSITION_PROMPT_VERSION,model},'PROJECT_COMPOSITION',PROJECT_COMPOSITION_PROMPT_VERSION,{definitiveRetry:logicalAttempt>1});
      let phase='INITIAL_REQUEST',http_status=null,durable_http_status=null,retryTransient=false;
      try{
      const headers={
       'content-type':'application/json',
       ...(secureR5?{authorization}: {authorization:`Bearer ${token}`,'x-shadow-identity':identity}),
      };

      const parseResponse=async response=>{
       try{
        return await response.json();
       }catch(cause){
        if(phase==='EVIDENCE_READ'&&isTransientDurableReadError(cause))throw cause;
        const error=Error('PROJECT_COMPOSITION_PROVIDER_INVALID_RESPONSE');error.error_kind='PARSING';throw error;
       }
      };

      const fail=(payload,status,durable=false)=>{
       const code=safeCompositionProviderCode(payload?.code);
       const error=Error(code);error.code=code;
       Object.assign(error,compositionErrorMetadata({provider_status:payload?.provider_status,original_code:payload?.code}));
       error.error_kind=durable?'DURABLE_PROVIDER':phase==='EVIDENCE_READ'?'POLLING':'HTTP_UPSTREAM';
       throw error;
      };

      const response=await operationFetch(
       endpoint,
       {
        method:'POST',
        headers,
        body:JSON.stringify({
         ...request,
         task:'PROJECT_COMPOSITION',
         prompt_version:PROJECT_COMPOSITION_PROMPT_VERSION,
         model,
         request_id:requestId
        }),
        signal:AbortSignal.timeout(210000)
       }
      );

      http_status=response.status;
      const accepted=await parseResponse(response);

      if(!response.ok){
       fail(accepted,response.status);
      }

      if(
       response.status!==202||
       accepted?.status!=='ACCEPTED'||
       accepted?.request_id!==requestId
      ){
       throw Error('PROJECT_COMPOSITION_DURABLE_ACCEPTANCE_REQUIRED');
      }

      const recoverRead=createDurableReadRecovery({maxPolls:210,intervalMs:1000,timeoutMs:30000});
      for(let attempt=0;attempt<210;attempt++){
       if(attempt>0)await wait(1000);

       phase='EVIDENCE_READ';http_status=null;
       try{
       const poll=await operationFetch(
        endpoint,
        {
         method:'POST',
         headers,
         body:JSON.stringify({
          task:'EVIDENCE_READ',
          request_id:requestId,
          part:'result'
         }),
         signal:AbortSignal.timeout(30000)
        }
       );

       http_status=poll.status;
       const saved=await parseResponse(poll);

       if(poll.status===202){
        continue;
       }

       if(!poll.ok){
        fail(saved,poll.status);
       }

       if(
        !saved||
        typeof saved!=='object'||
        !Number.isInteger(saved.http_status)||
        !saved.body||
        typeof saved.body!=='object'
       ){
        throw Error('PROJECT_COMPOSITION_DURABLE_RESULT_INVALID');
       }

       if(
        saved.http_status<200||
        saved.http_status>=300
       ){
        durable_http_status=saved.http_status;
        if(logicalAttempt<3&&[429,500,502,503,504].includes(saved.body?.provider_status)){
         retryTransient=true;
         break;
        }
        fail(saved.body,saved.http_status,true);
       }

       const cleanBody=saved.body.output&&typeof saved.body.output==='object'&&!Array.isArray(saved.body.output)&&Object.hasOwn(saved.body.output,'input_hash')
        ?{...saved.body,output:Object.fromEntries(Object.entries(saved.body.output).filter(([key])=>key!=='input_hash'))}
        :saved.body;
       return {
        ...cleanBody,
        request_id:requestId
       };
       }catch(error){if((http_status===null||(http_status>=200&&http_status<300))&&recoverRead(error,attempt))continue;throw error;}
      }

      if(retryTransient){
       await wait(logicalAttempt*4000);
       continue;
      }
      throw Error('PROJECT_COMPOSITION_DURABLE_TIMEOUT');
      }catch(error){
       const protocolCodes=new Set(['PROJECT_COMPOSITION_PROVIDER_INVALID_RESPONSE','PROJECT_COMPOSITION_DURABLE_ACCEPTANCE_REQUIRED','PROJECT_COMPOSITION_DURABLE_RESULT_INVALID','PROJECT_COMPOSITION_DURABLE_TIMEOUT']);
       const code=protocolCodes.has(error?.message)?error.message:error?.error_kind?safeCompositionProviderCode(error.code):'PROJECT_COMPOSITION_TRANSPORT_ERROR';
       const safe=Error(code);safe.code=code;
       Object.assign(safe,compositionErrorMetadata({...error,error_name:error?.name,request_id:requestId,phase,http_status,durable_http_status,error_kind:error?.error_kind||(code==='PROJECT_COMPOSITION_TRANSPORT_ERROR'?'TRANSPORT':code==='PROJECT_COMPOSITION_DURABLE_TIMEOUT'?'POLLING':'PROTOCOL')}));
       throw safe;
      }
      }
     }
    });
  const result=await factories.runShadowPipeline({
   sources,
   drivers:{
     projectCompositionProvider,
    sessionAuthor:sessionDrivers.sessionAuthor,
    sessionRepair:sessionDrivers.sessionRepair,
    sessionReview:sessionDrivers.sessionReview,
    sessionCriticalReview:sessionDrivers.sessionCriticalReview,
    ...(workedV2Experimental===true?{workedV2Review:sessionDrivers.workedV2Review}:{})
   },
   options:{
    graphId:graphId||undefined,maxSessionRepairs:1,surgicalSessionRepair:true,requireWorkedInventory:true,allowLocalPedagogicalRecovery:true,
    providerBudget:{maxCalls:36,maxElapsedMs:1_200_000,maxReservedTokens:12_000_000},
    blueprintOptions:{...transport,...(run_id?{runId:run_id}:{}),constructionPlan:plan,authoringCompact:true,evidenceDirectory,executionMode:'CERTIFIED_R2'},
    ...(workedV2Experimental===true?{workedV2Experimental:true}:{})
   }
  });
  const diagnostics=sessionDrivers.diagnostics();
  return deepFreeze(redact({...result,runtime:{runner_version:CERTIFIED_RUNTIME_VERSION,session_provider:diagnostics}},secrets));
  }catch(error){
   const safe=Error(redact(String(error?.message||error),secrets));
   if(error?.code)safe.code=redact(String(error.code),secrets);
   throw safe;
  }
 }
}

/**
 * Build the same certified provider drivers for the existing Stage 7 recovery
 * coordinator without starting the normal pipeline or making a provider call.
 * The shadow resume coordinator owns lease/checkpoint execution; this helper
 * only reuses the exact production-certified driver configuration.
 */
export async function createCertifiedRecoveryExecutionContext({
 endpoint,token,identity,sources,authorization,model=SESSION_PROVIDER_MODEL,
 shadowCoordinatorKey=null,publishableKey=null,owner_id=null,run_id=null,
 maxSessionRepairs=1,fetchImpl=fetch,sleep,workedV2Experimental=false,
 factories={constructionPlan,createSessionGraphDriversSplitCritical,createProjectCompositionProvider,runShadowPipeline}
}={}){
 let captured=null;
 const captureFactories={...factories,runShadowPipeline:async context=>{captured=context;return {status:'R5_RECOVERY_CONTEXT_CAPTURED'};}};
 const runner=createCertifiedPipelineRunner({endpoint,token,identity,shadowCoordinatorKey,publishableKey,model,maxSessionRepairs,fetchImpl,sleep,workedV2Experimental,factories:captureFactories});
 await runner(sources,{authorization,owner_id,run_id});
 if(!captured?.drivers||!captured?.options)throw Error('CERTIFIED_RECOVERY_CONTEXT_UNAVAILABLE');
 const {blueprintOptions:boundBlueprintOptions,...serializableOptions}=captured.options;
 const stripReconciledInputHash=output=>output&&typeof output==='object'&&!Array.isArray(output)&&Object.hasOwn(output,'input_hash')
  ?Object.fromEntries(Object.entries(output).filter(([key])=>key!=='input_hash'))
  :output;
 const recoveryBlueprintProvider=async(task,input,options={})=>{
  if(task==='REVIEW'){
   if(options.reviewFocus==='PDA'||options.reviewFocus==='STAGES'){
    const r=await callBlueprintProvider('REVIEW',input,{...options,reviewFocus:options.reviewFocus});
    const cleanOutput=stripReconciledInputHash(r.output);
    return {output:cleanOutput,telemetry:{...r.telemetry,output_hash:hash(cleanOutput)}};
   }
   const audit={audit_version:'LOCAL_EVIDENCE_V1'},calls=[];
   for(const reviewFocus of ['GLOBAL','PDA','STAGES','METHOD']){
    try{
     const r=await callBlueprintProvider('REVIEW',input,{...options,reviewFocus});
     const cleanOutput=stripReconciledInputHash(r.output);
     Object.assign(audit,cleanOutput);
     calls.push({...r.telemetry,...(reviewFocus==='STAGES'?{stages_review:stageReviewTelemetry(cleanOutput,r.telemetry)}:{})});
    }catch(e){e.telemetry={...e.telemetry,completed_review_calls:calls};throw e;}
   }
   return {output:audit,telemetry:{task:'REVIEW',provider:'google',model:calls[0].model,prompt_version:calls[0].prompt_version,input_hash:semanticInputHash(input),output_hash:hash(audit),latency_ms:calls.reduce((n,c)=>n+c.latency_ms,0),calls}};
  }
  const r=await callBlueprintProvider(task,input,options);
  const cleanOutput=stripReconciledInputHash(r.output);
  return cleanOutput===r.output?r:{...r,output:cleanOutput,telemetry:{...r.telemetry,output_hash:hash(cleanOutput)}};
 };
 const blueprintRunner=captured.drivers.blueprintRunner??(async(blueprintSources,{blueprintOptions:callOptions={},blueprintProvider}={})=>{
  const {generateShadow}=await import('../../shadow/project-blueprint-v1/shadow.mjs');
  const mergedOptions={...(boundBlueprintOptions||{}),...(callOptions||{})};
  if(mergedOptions.durableEvidence&&!mergedOptions.blueprintEvidenceStore){
   mergedOptions.blueprintEvidenceStore=createBlueprintEvidenceTransport(mergedOptions);
  }
  const envelope=await generateShadow(blueprintSources,mergedOptions,blueprintProvider??recoveryBlueprintProvider);
  if(envelope?.status==='PROVIDER_UNAVAILABLE'){
   throw Object.assign(Error('BLUEPRINT_PROVIDER_UNAVAILABLE'),{code:'PROVIDER_UNAVAILABLE'});
  }
  return envelope;
 });
 return Object.freeze({drivers:Object.freeze({...captured.drivers,blueprintRunner}),options:Object.freeze(serializableOptions)});
}
