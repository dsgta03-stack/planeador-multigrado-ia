import {createV6PdaLookup,directV6Context,directCatalogVersion} from './direct-catalog-v6.mjs';
import {signDirectSnapshot} from '../../supabase/functions/_shared/direct-snapshot-proof.mjs';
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

const contract = 'DIRECT_SCHEMA_V3_2';
const staleMs = 5 * 60 * 1000;

function freezeContext(context) {
 return {...context,refs:[...context.refs].map(([id,value])=>[id,{...value,keys:[...value.keys]}]),
  links:[...context.links].map(([id,value])=>[id,{...value,keys:[...value.keys]}])};
}

function restoreContext(context) {
 const restore=entries=>new Map(entries.map(([id,value])=>[id,{...value,keys:new Set(value.keys)}]));
 return {...context,refs:restore(context.refs),links:restore(context.links)};
}

// The receipt is scoped by Auth, ownership and the signed Shadow request.
async function requestPlan({buildContext,endpoint,authorization,owner_id,run_id,target,key,sleep,evidenceOnly=false}){
 const transport=createR5ShadowAuthenticatedFetch({endpoint,authorization,owner_id,run_id,
  publishableKey:target.publishableKey,shadowCoordinatorKey:key,fetchImpl:target.fetchImpl});
 const post=async body=>{
  const r=await transport(endpoint,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  const value=await r.json().catch(()=>null);
  if(!r.ok){
   const permitted=['DIRECT_LIMIT_REACHED','DIRECT_EQUIVALENT_PENDING','DIRECT_BUDGET_UNAVAILABLE'];
   fail(permitted.includes(value?.code)?value.code:r.status===409?'DIRECT_RECEIPT_CONFLICT':
    r.status===401||r.status===403?'DIRECT_AUTH_REQUIRED':'DIRECT_TRANSPORT_UNCERTAIN',r.status);
  }
  return {status:r.status,value};
 };
 const read=async part=>{
  const {status,value}=await post({task:'EVIDENCE_READ',part,request_id:run_id});
  if(status===202&&value?.status==='PENDING')return null;
  if(status!==200||!value||typeof value!=='object')fail('DIRECT_RECEIPT_INVALID');
  return value;
 };
 const request=await read('request');
 if(evidenceOnly&&!request)fail('DIRECT_TERMINAL',409);
 if(request&&(request.task!=='GENERATE'||request.model!==model))fail('DIRECT_SOURCE_CHANGED',409);
 const archived=request?.direct_contract;
 if(archived&&archived!==contract)fail('DIRECT_RUNTIME_INCOMPATIBLE',409);
 const context=archived?restoreContext(request.direct_context):await buildContext();
 const frozen=JSON.parse(JSON.stringify(freezeContext(context)));
 const submission=archived?request.direct_submission:{prompt_version:BLUEPRINT_PROMPT_VERSION,system:directSystem,response_schema:directSchema,
  input:{constraints:{grades:context.c.grades},curriculum:{selected_pda_ids:context.c.selected_pda_ids},methodology:{selected_id:context.methodology.selected_id}}};
 const legacyHash=()=>hash({version:DIRECT_VERSION,model,prompt:context.prompt,pdas:context.pdas,
  refs:[...context.refs].map(([id,r])=>[id,r.project.project_id,r.project.pages,r.project.book,r.activity]),system:directSystem,schema:directSchema});
 const input_hash=request&&!archived?legacyHash():hash({contract,model,frozen,submission});
 if(request&&request.input_hash!==input_hash)fail('DIRECT_SOURCE_CHANGED',409);
 const completed=async(forceReceived=false)=>{
  const saved=await read('result');
  if(saved?.body&&saved.body.code!=='SHADOW_EXECUTION_FAILED'&&[200,502].includes(saved.http_status))return {saved,context,input_hash};
  if(saved||forceReceived){
   const received=await read('received');
   if(received?.http_status===200&&received.model===model&&received.task==='GENERATE'&&received.raw_provider_output){
    if(received.raw_length!==received.raw_provider_output.length)fail('DIRECT_RECEIPT_INVALID');
    const saved=parseCandidate(JSON.parse(received.raw_provider_output),{model,latency_ms:received.latency_ms});
    return {saved,context,input_hash};
   }
  }
  return null;
 };
 if(request){
  const ready=await completed(true);
  if(ready)return ready;
 }
 const progress=(!request||archived)?await read('progress'):null;
 if(!evidenceOnly&&progress?.state==='NOT_DISPATCHED'){
  const body={task:'GENERATE',request_id:run_id,model,prompt:context.prompt,input_hash,
   ...submission,direct_contract:contract,direct_context:frozen};
  const ack=await post(JSON.parse(canonical(body)));
  if(ack.status!==202||ack.value?.request_id!==run_id||ack.value.status!=='ACCEPTED')fail('DIRECT_TRANSPORT_UNCERTAIN');
 }
 if(request&&evidenceOnly)fail('DIRECT_RESULT_UNCERTAIN',409);
 const started=Date.parse(progress?.state==='NOT_DISPATCHED'?'':progress?.started_at??request?.timestamp??'');
 if(Number.isFinite(started)&&Date.now()-started>staleMs)fail('DIRECT_RESULT_UNCERTAIN',422);
 for(let i=0;i<18;i++){
  await sleep(Math.min(6000,1500+i*750));
  const ready=await completed();
  if(ready)return ready;
 }
 const final=await completed(true);
 if(final)return final;
 const current=await read('progress');
 if(current?.state==='NOT_DISPATCHED')fail('DIRECT_NOT_DISPATCHED',503);
 if(current?.state==='DISPATCH_RECORDED')fail('DIRECT_RESULT_UNCONFIRMED',503);
 fail('DIRECT_PENDING');
}

export function createDirectDocxResolver({target,bearer}){
 return async(req,payload)=>{
  const authorization=bearer(req);
  if(!authorization)fail('PLAN_RUN_AUTH_REQUIRED',401);
  const headers={authorization,apikey:target.publishableKey};
  const read=path=>target.fetchImpl(target.url+path,{headers,redirect:'error',signal:AbortSignal.timeout(12000)});
  const auth=await read('/auth/v1/user');
  if(!auth.ok)fail('PLAN_RUN_AUTH_REQUIRED',auth.status===401||auth.status===403?401:503);
  const user=await auth.json();
  if(!user.id||user.aud!=='authenticated')fail('PLAN_RUN_AUTH_REQUIRED',401);
  const run=payload?.plan?.run_id;
  if(!run)return payload; // Authenticated editable draft without a stored run.
  if(!/^[a-f0-9-]{36}$/i.test(run))fail('DIRECT_RUN_MISMATCH',400);
  const q=new URLSearchParams({select:'run_id,user_id,validator_json',run_id:'eq.'+run,user_id:'eq.'+user.id,limit:'1'});
  const response=await read('/rest/v1/plan_runs?'+q);
  if(!response.ok)fail('DIRECT_READ_UNCONFIRMED');
  const [row]=await response.json();
  if(row?.run_id!==run||row?.user_id!==user.id)fail('DIRECT_NOT_FOUND',404);
  const snapshot=row.validator_json?.final_output_snapshot;
  const expected=row.validator_json?.final_output_snapshot_meta?.hash_sha256;
  if(!snapshot||!expected||hash(snapshot)!==expected||payload.canonical_plan_hash!==expected||hash(payload.plan)!==expected)
   fail('DIRECT_SNAPSHOT_CONFLICT',409);
  return {plan:snapshot,canonical_plan_hash:expected};
 };
}

export function createDirectRoute({env,target,bearer,readBody,sleep=delay}){
 if(!target.lab||target.url!==STAGE7_LAB_SUPABASE_URL||env.MULTIPLAN_R5_PERSISTENT_LAB_MODE!=='1'||env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE==='1')throw Error('DIRECT_LAB_ONLY');
 const {endpoint}=resolveStage7LabShadowTarget({endpoint:env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT});
 const key=env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64;
 if(!key)throw Error('DIRECT_COORDINATOR_REQUIRED');
 const catalogVersion=directCatalogVersion(env);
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
   const {direct_catalog_version:_ignored,...teacherInput}=body;
   const newInput={...teacherInput,direct_version:DIRECT_VERSION,...(catalogVersion==='v6'?{direct_catalog_version:'v6'}:{})};
   if(!resume){
    const fingerprint=await planRunRequestHash(planRunInput(newInput));
    const q=new URLSearchParams({select:'run_id',request_hash:'eq.'+fingerprint,status:'eq.GENERATING',order:'created_at.asc',limit:'1'});
    const existing=await target.fetchImpl(target.url+'/rest/v1/plan_runs?'+q,{headers:{authorization,apikey:target.publishableKey},redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!existing.ok)fail('DIRECT_READ_UNCONFIRMED',existing.status===401||existing.status===403?existing.status:503);
    const [pending]=await existing.json();
    if(pending?.run_id&&pending.run_id!==initializationId){
     return json(res,409,{code:'DIRECT_EQUIVALENT_PENDING',run_id:pending.run_id,message:'Ya existe un intento pendiente. Reanúdalo desde Mis planeaciones.'});
    }
   }
   const init=await authenticatedPlanRunPreflight({...params,body:resume?body:newInput});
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
   const buildContext=async()=>{
    const v6=row.input_json.direct_catalog_version==='v6';
    const curriculumLookup=v6?createV6PdaLookup(target,authorization):
     createSupabaseCurriculumLookup({url:target.url,authorization,publishableKey:target.publishableKey,fetchImpl:target.fetchImpl});
    const prepared=await buildPipelineSourcesFromProductionRequest(row.input_json,{curriculumLookup});
    if(prepared.status!=='READY_FOR_PIPELINE')fail('DIRECT_INPUT_INVALID',422);
    const selected=row.input_json.ltg??[];
    if(!Array.isArray(selected)||selected.some(p=>!p?.project_id||!p?.pda_id))fail('DIRECT_LTG_SELECTION',422);
    if(v6)return directV6Context(prepared.sources,selected.map(p=>({pda_id:p.pda_id,id:p.project_id})),target,authorization);
    const choices=[...selected.map(p=>({project_id:p.project_id,pda_id:p.pda_id,required:p.required===true})),...prepared.sources.constraints.explicit_ltg_selections.flatMap(p=>p.pda_ids.map(pda_id=>({pda_id,project_id:p.project_id,required:true})))];
    const context=directContext(prepared.sources,choices);
    context.catalog={version:'v5'};
    return context;
   };
   let outcome;
   try {
    outcome=await requestPlan({buildContext,endpoint,authorization,owner_id:identity.owner,run_id,target,key,sleep,evidenceOnly:recoverableRevisar});
   } catch (error) {
    if (error?.code==='DIRECT_EQUIVALENT_PENDING')return await terminal(error.code,409);
    if (error?.status===422||/^LEGACY_REQUEST_/.test(error?.message||''))return await terminal(error.code??'DIRECT_INPUT_INVALID');
    throw error;
   }
   const {context,saved,input_hash}=outcome;
   const reply=saved?.body;
   if(reply?.code==='PROVIDER_ERROR'){
    const quota=reply.provider_error_status==='RESOURCE_EXHAUSTED'&&/quota|limit exceeded/i.test(reply.provider_message??'');
    return await terminal(quota?'DIRECT_PROVIDER_QUOTA':'DIRECT_PROVIDER_FAILED',502);
   }
   if(saved?.http_status!==200||reply?.finish_reason!=='STOP'||!reply.output)return await terminal('DIRECT_INCOMPLETE');
   let plan;
   try{
    const counts=reply.usageMetadata??reply.usage??{};
    const metric=k=>Number.isSafeInteger(counts[k])?counts[k]:null;
    plan=assembleDirect(context,run_id,reply.output,{model,prompt_tokens:metric('promptTokenCount'),output_tokens:metric('candidatesTokenCount'),
     total_tokens:metric('totalTokenCount'),latency_ms:Number.isFinite(reply.latency_ms)?reply.latency_ms:null});
   }catch(e){return await terminal(e.status===422?e.code:'DIRECT_INCOMPLETE');}
   const expected=hash(plan);
   const directProof=await signDirectSnapshot(key,{owner:identity.owner,run:run_id,input:identity.request_hash,
    context:input_hash,contract,receipt:hash(saved),snapshot:expected});
   await persistCanonicalSnapshot({...config,authorization,plan,canonical_plan_hash:expected,directProof});
   // Resolve a lost ACK by reading the owner's actual snapshot before showing success.
   if(!send(await lookup(),expected))fail('DIRECT_PERSISTENCE_UNCONFIRMED');
  }catch(e){
   const safe=/^(DIRECT|PLAN_RUN|RECOVERY)_[A-Z_]{1,65}$/.test(e?.code??'');
   const code=safe?e.code:'DIRECT_TRANSPORT_UNCERTAIN';
   const status=safe&&Number.isInteger(e.status)?e.status:503;
   const message=code==='DIRECT_LIMIT_REACHED'?'Se alcanzó el límite de solicitudes. Espera y reanuda desde Mis planeaciones.':
    code==='DIRECT_EQUIVALENT_PENDING'?'Ya existe una solicitud equivalente. Reanuda la planeación anterior desde Mis planeaciones.':
    code==='DIRECT_RESULT_UNCERTAIN'?'Gemini pudo haber recibido la solicitud. Se conserva el intento para comprobar si aparece una respuesta.':
    code==='DIRECT_PROVIDER_QUOTA'?'El proveedor informó que agotó la cuota. Se conserva el intento.':
    status===422?'La solicitud o la respuesta está incompleta. Revisa los datos, grados y libros.':
    code==='DIRECT_PROVIDER_FAILED'?'El proveedor rechazó la solicitud. No se hizo otra generación.':
    status===409?'La ejecución está cerrada o sus referencias han cambiado. Se conserva el original.':
    status===401||status===403?'Vuelve a iniciar sesión con tu cuenta de LAB.':
    'No se pudo confirmar la planeación. Consulta Mis planeaciones y reanuda el mismo intento.';
   return json(res,status,{code,message,...(run_id?{run_id}:{})});
  }
 };
}
