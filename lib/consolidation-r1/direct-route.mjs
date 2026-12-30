import {setTimeout as delay} from 'node:timers/promises';
import {DIRECT_VERSION,DIRECT_RECOVERABLE_REASONS,directContext,directSystem,directSchema,assembleDirect} from './direct-plan.mjs';
import {canonical,hash} from '../../shadow/project-blueprint-v1/contracts.mjs';
import {createSupabaseCurriculumLookup} from '../../shadow/router-integration-v1/supabase-curriculum.mjs';
import {buildPipelineSourcesFromProductionRequest} from '../../shadow/router-integration-v1/source-adapter.mjs';
import {createR5ShadowAuthenticatedFetch} from '../../shadow/pipeline-v1/r5-shadow-authenticated-fetch.mjs';
import {BLUEPRINT_PROMPT_VERSION} from '../../supabase/functions/plan-project-blueprint-v1-shadow/operation-contract.mjs';
import {parseCandidate} from '../../supabase/functions/plan-project-blueprint-v1-shadow/provider-output.mjs';
import {authenticatedPlanRunPreflight} from '../v0125/plan-run-preflight.mjs';
import {verifyExistingRecoveryOwner} from '../v0125/recovery-ownership.mjs';
import {resolveStage7LabShadowTarget,STAGE7_LAB_SUPABASE_URL} from '../v0125/stage7-lab-supabase-target.mjs';
import {planRunRequestHash,planRunInput,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../../supabase/functions/_shared/plan-run-binding.mjs';
import {persistCanonicalSnapshot,canonicalizeHistoryDetail} from '../v0125/canonical-history.mjs';
import {recordTerminalRunOutcome,terminalOutcomeFromValidator,SNAPSHOT_VERSION} from '../v0124/history-fidelity.mjs';

const fail=(code,status=503)=>{throw Object.assign(Error(code),{code,status});};
const model='gemini-3.5-flash-lite';

// Only the signed transport and its immutable Storage receipts are shared.
// No Blueprint, stage approval or R5 worker is invoked.
async function requestPlan({context,endpoint,authorization,owner_id,run_id,target,key,sleep,evidenceOnly=false}){
 const transport=createR5ShadowAuthenticatedFetch({endpoint,authorization,owner_id,run_id,
  publishableKey:target.publishableKey,shadowCoordinatorKey:key,fetchImpl:target.fetchImpl});
 const post=async body=>{
  const r=await transport(endpoint,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  if(!r.ok)fail(r.status===409?'DIRECT_RECEIPT_CONFLICT':r.status===401||r.status===403?'DIRECT_AUTH_REQUIRED':'DIRECT_TRANSPORT_UNCERTAIN',r.status);
  return {status:r.status,value:await r.json()};
 };
 const read=async part=>{
  const {status,value}=await post({task:'EVIDENCE_READ',part,request_id:run_id});
  if(status===202&&value?.status==='PENDING')return null;
  if(status!==200||!value||typeof value!=='object')fail('DIRECT_RECEIPT_INVALID');
  return value;
 };
 const {prompt,pdas,refs}=context;
 const input_hash=hash({version:DIRECT_VERSION,model,prompt,pdas,refs:[...refs].map(([id,r])=>[id,r.project.project_id,r.project.pages,r.project.book,r.activity]),system:directSystem,schema:directSchema});
 const request=await read('request');
 if(evidenceOnly){
  if(!request)fail('DIRECT_TERMINAL',409);
  if(request.task!=='GENERATE'||request.model!==model||request.input_hash!==input_hash)fail('DIRECT_SOURCE_CHANGED',409);
  const saved=await read('result');
  if(saved?.body&&saved.body.code!=='SHADOW_EXECUTION_FAILED'&&[200,502].includes(saved.http_status))return saved;
  const received=await read('received');
  if(received?.http_status===200&&received.model===model&&received.task==='GENERATE'&&received.raw_provider_output){
   if(received.raw_length!==received.raw_provider_output.length)fail('DIRECT_RECEIPT_INVALID');
   return parseCandidate(JSON.parse(received.raw_provider_output),{model,latency_ms:received.latency_ms});
  }
  fail('DIRECT_TERMINAL',409);
 }
 if(request){
  if(request.task!=='GENERATE'||request.model!==model||request.input_hash!==input_hash)fail('DIRECT_SOURCE_CHANGED',409);
 }else{
  const body={task:'GENERATE',request_id:run_id,prompt_version:BLUEPRINT_PROMPT_VERSION,model,
   system:directSystem,prompt,response_schema:directSchema,input_hash,
   input:{constraints:{grades:context.c.grades},curriculum:{selected_pda_ids:context.c.selected_pda_ids},methodology:{selected_id:context.methodology.selected_id}}};
  // Replaying identical bytes under this UUID is ACK-only at the Edge, even
  // across two server processes. Never mint a second provider request ID.
  const ack=await post(JSON.parse(canonical(body)));
  if(ack.status!==202||ack.value?.request_id!==run_id||ack.value.status!=='ACCEPTED')fail('DIRECT_TRANSPORT_UNCERTAIN');
 }
 for(let i=0;i<34;i++){
  if(i||!request)await sleep(Math.min(5000,1200+i*600));
  const saved=await read('result');
  if(saved?.body&&saved.body.code!=='SHADOW_EXECUTION_FAILED'&&[200,502].includes(saved.http_status))return saved;
  // A completed raw receipt can survive a crash before Edge writes its result.
  if(saved||(request&&i===0)||i===33){
   const received=await read('received');
   if(received?.http_status===200&&received.model===model&&received.task==='GENERATE'&&received.raw_provider_output){
    if(received.raw_length!==received.raw_provider_output.length)fail('DIRECT_RECEIPT_INVALID');
    return parseCandidate(JSON.parse(received.raw_provider_output),{model,latency_ms:received.latency_ms});
   }
   if(saved)fail('DIRECT_TRANSPORT_UNCERTAIN');
  }
 }
 fail('DIRECT_PENDING');
}

export function createDirectRoute({env,target,bearer,readBody,sleep=delay}){
 if(!target.lab||target.url!==STAGE7_LAB_SUPABASE_URL||env.MULTIPLAN_R5_PERSISTENT_LAB_MODE!=='1'||env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE==='1')throw Error('DIRECT_LAB_ONLY');
 const {endpoint}=resolveStage7LabShadowTarget({endpoint:env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT});
 const key=env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64;
 if(!key)throw Error('DIRECT_COORDINATOR_REQUIRED');
 const config={supabaseUrl:target.url,publishableKey:target.publishableKey,fetchImpl:target.fetchImpl};
 return async function direct(req,res,json){
  if(req.method!=='POST')return json(res,405,{code:'METHOD_NOT_ALLOWED'});
  const authorization=bearer(req);
  if(!authorization)return json(res,401,{code:'PLAN_RUN_AUTH_REQUIRED'});
  const initializationId=req.headers['x-multiplan-initialization-id']?.toLowerCase();
  let run_id;
  try{
   let body;
   try{body=JSON.parse(await readBody(req));}catch{fail('DIRECT_INPUT_INVALID',400);}
   if(!body||typeof body!=='object'||Array.isArray(body))fail('DIRECT_INPUT_INVALID',400);
   const resume=body.plan_run_mode==='RESUME';
   if(resume&&body.run_id!==initializationId)fail('DIRECT_RUN_MISMATCH',409);
   const params={...config,authorization,labProjectRef:target.projectRef,initializationId,allowExistingForR5Initialization:true};
   // On RESUME never create a missing row or trust a new browser payload.
   const init=await authenticatedPlanRunPreflight({...params,body:resume?body:{...body,direct_version:DIRECT_VERSION}});
   run_id=init.run_id;
   const identity=await verifyExistingRecoveryOwner({...config,authorization,run_id,includeMetadata:true});
   const lookup=async()=>{
    const q=new URLSearchParams({select:'run_id,user_id,input_json,status,validator_json',run_id:'eq.'+run_id,user_id:'eq.'+identity.owner,limit:'1'});
    const response=await target.fetchImpl(target.url+'/rest/v1/plan_runs?'+q,{headers:{authorization,apikey:target.publishableKey},redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!response.ok)fail('DIRECT_READ_UNCONFIRMED');
    const rows=await response.json(),row=rows?.[0];
    if(rows?.length!==1||row?.run_id!==run_id||row.user_id!==identity.owner)fail('DIRECT_NOT_FOUND',404);
    if(identity.engine_version!==PLAN_RUN_ENGINE||identity.retrieval_version!==PLAN_RUN_PREFLIGHT_VERSION||
       row.input_json?.direct_version!==DIRECT_VERSION||identity.request_hash!==await planRunRequestHash(planRunInput(row.input_json)))fail('DIRECT_RUN_MISMATCH',409);
    return row;
   };
   const send=(row,expected)=>{
    const v=row.validator_json;
    if(!v?.final_output_snapshot&&!v?.final_output_snapshot_meta)return false;
    const plan=v.final_output_snapshot,meta=v.final_output_snapshot_meta;
    if(plan?.run_id!==run_id||plan.engine_version!==DIRECT_VERSION||meta?.schema_version!==SNAPSHOT_VERSION||
       hash(plan)!==meta.hash_sha256||(expected&&expected!==meta.hash_sha256))fail('DIRECT_SNAPSHOT_CONFLICT',409);
    const detail=canonicalizeHistoryDetail(row);
    const u=detail.model_output_json?.usage;
    const usageHeaders={};
    if(u&&typeof u==='object'){
     for(const [field,hdr] of [
      ['prompt_tokens','x-multiplan-usage-prompt-tokens'],
      ['output_tokens','x-multiplan-usage-output-tokens'],
      ['total_tokens','x-multiplan-usage-total-tokens'],
      ['latency_ms','x-multiplan-usage-latency-ms'],
     ])if(Number.isFinite(u[field]))usageHeaders[hdr]=String(Math.round(u[field]));
     console.info(JSON.stringify({event:'gemini_usage_telemetry',route:'direct_authoring',run_id,model:typeof u.model==='string'?u.model:null,usage:{prompt_tokens:Number.isFinite(u.prompt_tokens)?Math.round(u.prompt_tokens):null,output_tokens:Number.isFinite(u.output_tokens)?Math.round(u.output_tokens):null,total_tokens:Number.isFinite(u.total_tokens)?Math.round(u.total_tokens):null,latency_ms:Number.isFinite(u.latency_ms)?Math.round(u.latency_ms):null}}));
    }
    json(res,200,{status:'READY_FOR_TEACHER',renderable:true,run_id,plan:detail.model_output_json,
     route_version:DIRECT_VERSION,canonical_plan_hash:detail.canonical_plan_hash,snapshot_persistence:{status:'PERSISTED',hash:detail.canonical_plan_hash}},usageHeaders);
    return true;
   };
   const row=await lookup();
   if(send(row))return;
   const terminalOutcome=terminalOutcomeFromValidator(row.validator_json);
   const recoverableRevisar=Boolean(
    resume&&row.status==='REVISAR'&&
    terminalOutcome?.stage==='DIRECT_AUTHORING'&&
    terminalOutcome?.status==='NEEDS_ADJUSTMENT'&&
    DIRECT_RECOVERABLE_REASONS.includes(terminalOutcome?.reason)
   );
   if((terminalOutcome||row.status!=='GENERATING')&&!recoverableRevisar)fail('DIRECT_TERMINAL',409);
   // Reconfirm the current LAB allowlist and input binding on resume.
   if(resume)await authenticatedPlanRunPreflight({...params,body:row.input_json});
   const terminal=async(code,status=422)=>{
    const ack=await recordTerminalRunOutcome(authorization,{run_id,terminal_status:status===422?'NEEDS_ADJUSTMENT':'FAILED',terminal_reason:code,stage:'DIRECT_AUTHORING'},config);
    if(ack.status!=='RECORDED')fail('DIRECT_TERMINAL_UNCONFIRMED');
    fail(code,status);
   };
   let context;
   try{
    const curriculumLookup=createSupabaseCurriculumLookup({url:target.url,authorization,publishableKey:target.publishableKey,fetchImpl:target.fetchImpl});
    const prepared=await buildPipelineSourcesFromProductionRequest(row.input_json,{curriculumLookup});
    if(prepared.status!=='READY_FOR_PIPELINE')fail('DIRECT_INPUT_INVALID',422);
    const selected=row.input_json.ltg??[];
    if(!Array.isArray(selected)||selected.some(p=>!p?.project_id||!p?.pda_id))fail('DIRECT_LTG_SELECTION',422);
    const choices=[...selected.map(p=>({project_id:p.project_id,pda_id:p.pda_id,required:p.required===true})),...prepared.sources.constraints.explicit_ltg_selections.flatMap(p=>p.pda_ids.map(pda_id=>({pda_id,project_id:p.project_id,required:true})))];
    context=directContext(prepared.sources,choices);
   }catch(e){
    if(e?.status===422||/^LEGACY_REQUEST_/.test(e?.message||''))return await terminal(e.code??'DIRECT_INPUT_INVALID');
    fail('DIRECT_CURRICULUM_UNAVAILABLE');
   }
   const saved=await requestPlan({context,endpoint,authorization,owner_id:identity.owner,run_id,target,key,sleep,evidenceOnly:recoverableRevisar});
   const reply=saved?.body;
   if(reply?.code==='PROVIDER_ERROR')return await terminal('DIRECT_PROVIDER_FAILED',502);
   if(saved?.http_status!==200||reply?.finish_reason!=='STOP'||!reply.output)return await terminal('DIRECT_INCOMPLETE');
   let plan;
   try{
    const counts=reply.usageMetadata??reply.usage??{};
    const metric=k=>Number.isSafeInteger(counts[k])?counts[k]:null;
    plan=assembleDirect(context,run_id,reply.output,{model,prompt_tokens:metric('promptTokenCount'),output_tokens:metric('candidatesTokenCount'),
     total_tokens:metric('totalTokenCount'),latency_ms:Number.isFinite(reply.latency_ms)?reply.latency_ms:null});
   }catch(e){return await terminal(e.status===422?e.code:'DIRECT_INCOMPLETE');}
   const expected=hash(plan);
   await persistCanonicalSnapshot({...config,authorization,plan,canonical_plan_hash:expected});
   // Resolve a lost ACK by reading the owner's actual snapshot before showing success.
   if(!send(await lookup(),expected))fail('DIRECT_PERSISTENCE_UNCONFIRMED');
  }catch(e){
   const safe=/^(DIRECT|PLAN_RUN|RECOVERY)_[A-Z_]{1,65}$/.test(e?.code??'');
   const code=safe?e.code:'DIRECT_TRANSPORT_UNCERTAIN';
   const status=safe&&Number.isInteger(e.status)?e.status:503;
   const message=status===422?'La solicitud o la respuesta está incompleta. Revisa los datos, grados y libros.':
    code==='DIRECT_PROVIDER_FAILED'?'El proveedor rechazó la solicitud. No se hizo otra generación.':
    status===409?'La ejecución está cerrada o sus referencias han cambiado. Se conserva el original.':
    status===401||status===403?'Vuelve a iniciar sesión con tu cuenta de LAB.':
    'No se pudo confirmar la planeación. Consulta Mis planeaciones y reanuda el mismo intento.';
   return json(res,status,{code,message,...(run_id?{run_id}:{})});
  }
 };
}
