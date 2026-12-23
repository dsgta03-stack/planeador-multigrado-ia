// ============================================================================
// PRUEBA INTEGRAL AISLADA DE INFRAESTRUCTURA R5 CON PROVEEDOR SIMULADO /
// RESPUESTAS CERTIFICADAS OFFLINE (NO ES VALIDACIÓN REAL CON GEMINI).
//
// - Todos los módulos reales de R5 se ejecutan sin desactivar validadores ni
//   compuertas: createConsolidatedServer, createExperimentalPrivateResumer,
//   pauseR5AfterFirstStage, openCanonicalRecoveryContext, buildInitialStageCheckpoint,
//   withStageRecovery, runShadowPipeline, withProviderOperations, durableOperationFetch,
//   compiladores/gates reales (ProjectComposition, Blueprint, SessionGraph,
//   CriticalClaims), persistencia FINAL-PLAN-SNAPSHOT-V1, historial y exportador DOCX.
// - No toca producción, no abre ventanas remotas ni realiza llamadas a Gemini.
// ============================================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateRawSync} from 'node:zlib';

import {createConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
import {pauseR5AfterFirstStage} from '../lib/consolidation-r1/r5-initialization-runtime.mjs';
import {canonicalPlanHash} from '../lib/v0125/blueprint-canonical-adapter.mjs';
import {createExperimentalPrivateResumer} from '../shadow/pipeline-v1/experimental-private-resume.mjs';
import {createLocalReviewCheckpoint,localReviewCodeVersion,openCanonicalRecoveryContext} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {buildInitialStageCheckpoint,stageCheckpointState} from '../shadow/pipeline-v1/stage-recovery.mjs';
import {deriveR5AttemptId} from '../shadow/pipeline-v1/r5-attempt-initialization.mjs';
import {createSplitCriticalReview} from '../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {createSessionGraphDrivers} from '../shadow/pipeline-v1/session-provider.mjs';
import {generateShadow} from '../shadow/project-blueprint-v1/shadow.mjs';
import {buildProjectCandidatePool} from '../shadow/project-composition-v1/candidate-pool.mjs';
import {compileProjectCompositionProposal} from '../shadow/project-composition-v1/proposal.mjs';
import {canonical,hash} from '../shadow/project-blueprint-v1/contracts.mjs';
import {fixture,blueprintReview,criticalReview,sessionReview} from './fixtures/stage-recovery-synthetic.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const PUB_KEY='sb_publishable_SYNTHETIC_ISOLATED_R5_KEY';
const OWNER_A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const JWT_A=`Bearer ${'synthetic-teacher-a-jwt-'.repeat(3)}`;
const JWT_B=`Bearer ${'synthetic-teacher-b-jwt-'.repeat(3)}`;
const VERSIONS=Object.freeze({canonical_store:'POSTGRES_CANONICAL_V1',driver_contract:'R5_ISOLATED_SIMULATED_PROVIDER_V1'});

function extractZipEntryUtf8(zipBuffer,targetName){
 assert.equal(zipBuffer.subarray(0,4).toString('hex'),'504b0304','DOCX must start with ZIP local file header PK\\x03\\x04');
 let offset=0;
 while(offset+30<=zipBuffer.length){
  if(zipBuffer.readUInt32LE(offset)!==0x04034b50)break;
  const method=zipBuffer.readUInt16LE(offset+8);
  const compSize=zipBuffer.readUInt32LE(offset+18);
  const nameLen=zipBuffer.readUInt16LE(offset+26);
  const extraLen=zipBuffer.readUInt16LE(offset+28);
  const name=zipBuffer.subarray(offset+30,offset+30+nameLen).toString('utf8');
  const dataStart=offset+30+nameLen+extraLen;
  const data=zipBuffer.subarray(dataStart,dataStart+compSize);
  if(name===targetName){
   if(method===0)return data.toString('utf8');
   if(method===8)return inflateRawSync(data).toString('utf8');
   throw Error(`UNSUPPORTED_ZIP_METHOD_${method}`);
  }
  offset=dataStart+compSize;
 }
 return null;
}

function latestDiskCheckpoint(dir){
 const files=readdirSync(dir).filter(x=>/^state-\d{8}\.json$/.test(x)).sort();
 assert.ok(files.length>0,'At least one durable checkpoint must exist on disk');
 const name=files.at(-1);
 const stored=JSON.parse(readFileSync(join(dir,name),'utf8'));
 return {name,revision:files.length,stored};
}

import { realCase, controlledAudit, controlledReview } from './fixtures/r5-replay-six.mjs';

import {createPersistFinalSnapshotHandler} from '../supabase/functions/persist-final-plan-snapshot-v1/handler.mjs';

for(const [sample,reject] of [[null],['7727083c'],['5f134182'],['7727083c',true]])test(reject?'P05 persistent rejection of uncorrected row blocks repeat replay':(sample??'synthetic')+' SIMULATED_PROVIDER_R5_INFRASTRUCTURE_E2E: 11-point full R5 lifecycle (init -> durable checkpoint -> pause -> same-run resume -> reuse -> real gates -> snapshot -> history -> DOCX -> no duplicates -> user isolation)',async()=>{
 const workDir=mkdtempSync(join(tmpdir(),'multiplan-r5-isolated-e2e-'));
 const runId=randomUUID();
 const attemptId=deriveR5AttemptId({owner:OWNER_A,run_id:runId,request_id:runId});
 const replay=sample?realCase(sample,reject,()=>counts.SESSION_REPAIR++):null;
 let interruptRepair=sample==='5f134182';
 const graphId=replay?.graph_id??randomUUID();
 const f=replay?{src:replay.sources}:fixture();
 const maxSessionRepairs=replay?1:0;

 const counts={
  planRunCreates:0,
  canonicalWrites:0,
  snapshotPersists:0,
  PROJECT_COMPOSITION:0,
  PROJECT_BLUEPRINT_GENERATE:0,
  PROJECT_BLUEPRINT_REPAIR:0,
  SESSION_REPAIR:0,
  PROJECT_BLUEPRINT_REVIEW:0,
  SESSION_AUTHORING:0,
  SESSION_REVIEW:0,
  WORKED:0,
  METHODOLOGY:0,
  FUNCTIONAL:0,
 };

 // Durable in-process stores backing the isolated R5 scenario (disk checkpoints + canonical context + plan_runs table)
 const planRuns=new Map();
 let canonicalState=null;
 const diskStoreBase=createLocalReviewCheckpoint(workDir);
 const diskStore=Object.freeze({
  exclusive:fn=>diskStoreBase.exclusive(io=>fn({
   get revision(){return readdirSync(workDir).filter(x=>/^state-\d{8}\.json$/.test(x)).length;},
   read:()=>io.read(),
   guard:async()=>{},
   write:data=>io.write(data),
  }))
 });
 const canonicalStore=Object.freeze({
  exclusive:fn=>fn({
   read:async()=>canonicalState?structuredClone(canonicalState):null,
   write:async data=>{
    if(canonicalState)throw Error('CANONICAL_CONTEXT_IMMUTABLE');
    canonicalState={data:structuredClone(data),digest:hash(data)};
    counts.canonicalWrites++;
   }
  })
 });

 // Simulated durable Shadow remote store for split-critical + session review
 const remoteEvidence=new Map();
 const simulatedShadowFetch=async(_url,init)=>{
  const body=JSON.parse(String(init.body));
  if(body.task==='EVIDENCE_READ'){
   const saved=remoteEvidence.get(body.request_id);
   return Response.json(saved||{status:'PENDING'},{status:saved?200:202});
  }
  if(body.task==='REVIEW'&&['WORKED','METHODOLOGY','FUNCTIONAL'].includes(body.prompt?.review_focus)){
   const focus=body.prompt.review_focus;
   counts[focus]++;
   const request={input_hash:body.input_hash,claims:{worked:[],methodology_links:[],functional_links:[],...body.prompt.claims}};
   const audit=replay?controlledAudit(request,sample,focus):criticalReview({request});
   const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[focus];
   remoteEvidence.set(body.request_id,{http_status:200,body:{output:{input_hash:body.input_hash,[key]:audit[key]}}});
   return Response.json({status:'ACCEPTED',request_id:body.request_id},{status:202});
  }
  if(body.task==='REVIEW'){
   counts.SESSION_REVIEW++;
   remoteEvidence.set(body.request_id,{http_status:200,body:{output:replay?controlledReview(body,sample):sessionReview({input:body.input,request:{input_hash:body.input_hash}})}});
   return Response.json({status:'ACCEPTED',request_id:body.request_id},{status:202});
  }
  throw Error(`UNEXPECTED_SIMULATED_SHADOW_TASK:${body.task}`);
 };

 // Real production compilers + real gates; ONLY provider responses come from certified offline fixture.
 const buildDrivers=()=>{
  const splitCritical=createSplitCriticalReview({
   endpoint:'https://offline.invalid/plan-project-blueprint-v1-shadow',
   token:'synthetic-token-'.repeat(4),
   minIntervalMs:0,pollIntervalMs:0,maxPolls:2,sleep:async()=>{},
   fetchImpl:simulatedShadowFetch
  }).sessionCriticalReview;
  const sessionReviewDriver=createSessionGraphDrivers({
   endpoint:'https://offline.invalid/plan-project-blueprint-v1-shadow',
   token:'synthetic-token-'.repeat(4),
   sleep:async()=>{},
   fetchImpl:simulatedShadowFetch
  }).sessionReview;
  return {
   projectCompositionProvider:async()=>{
    counts.PROJECT_COMPOSITION++;
    if(replay)return {composition:replay.project_composition};
    return {composition:compileProjectCompositionProposal(f.composition,f.src,buildProjectCandidatePool(f.src))};
   },
   blueprintRunner:replay?async()=>structuredClone(replay.blueprint_envelope):async(sources,{blueprintOptions})=>generateShadow(
    sources,
    {...blueprintOptions,constructionPlan:f.plan,authoringCompact:true},
    async(task,input)=>{
     if(task==='REVIEW'){counts.PROJECT_BLUEPRINT_REVIEW++;return {output:blueprintReview(input),telemetry:{}};}
     if(task==='REPAIR')counts.PROJECT_BLUEPRINT_REPAIR++;
     else {assert.equal(task,'GENERATE');counts.PROJECT_BLUEPRINT_GENERATE++;}
     return {output:f.compact,telemetry:{}};
    }
   ),
   sessionAuthor:async()=>{
    counts.SESSION_AUTHORING++;
    return {proposal:replay?replay.session_repair_proposal:f.proposal};
   },
   ...(replay?{sessionRepair:async ctx=>{
    const repaired=await replay.repair(ctx);
    if(interruptRepair){
     interruptRepair=false;
     throw Error('SYNTHETIC_CRASH_BEFORE_REPAIR_SEAL');
    }
    return repaired;
   }}:{}),
   sessionReview:sessionReviewDriver,
   sessionCriticalReview:splitCritical,
  };
 };

 // Ownership boundary enforcing real JWT -> owner -> plan_runs RLS isolation (Teacher A vs Teacher B)
 const actorForAuth=auth=>auth===JWT_A?OWNER_A:auth===JWT_B?OWNER_B:null;
 const ownershipBoundary=Object.freeze({
  async verify({authorization,run_id}){
   const owner=actorForAuth(authorization);
   const row=planRuns.get(run_id);
   if(!owner||!row||row.user_id!==owner)throw Error('RECOVERY_OWNED_RUN_NOT_FOUND');
   return Object.freeze({owner,run_id});
  },
  async transaction(proof,fn){return fn(proof);}
 });

 // Simulated Supabase LAB HTTP boundary enforcing RLS per teacher JWT
 const labFetch=async(input,init={})=>{
  const u=new URL(String(input));
  if(u.origin!==LAB)throw Error(`NON_LAB_EGRESS:${u.origin}`);
  const headers=new Headers(init.headers||{});
  const actor=actorForAuth(headers.get('authorization'));
  if(u.pathname==='/auth/v1/user'){
   if(!actor)return Response.json({message:'invalid'},{status:401});
   return Response.json({id:actor,aud:'authenticated'});
  }
  if(u.pathname==='/functions/v1/initialize-plan-run-v1'){
   if(!actor)return Response.json({code:'AUTH_REQUIRED'},{status:401});
   const body=JSON.parse(String(init.body||'{}'));
   const existing=planRuns.get(runId);
   if(existing){
    if(existing.user_id!==actor)return Response.json({code:'FORBIDDEN'},{status:403});
    return Response.json({code:'PLAN_RUN_INITIALIZED',run_id:runId,initialization_status:'EXISTING'},{status:200});
   }
   counts.planRunCreates++;
   planRuns.set(runId,{
    run_id:runId,user_id:actor,
    created_at:'2026-12-12T21:00:00.000Z',updated_at:'2026-12-12T21:00:00.000Z',
    status:'GENERATING',
    engine_version:'MULTIPLAN_SHADOW_PIPELINE_V1',
    retrieval_version:'PLAN_RUN_PREFLIGHT_V1',
    input_json:body.input_json||{grados:[1,2,3,4,5,6],situacion_problema:f.src.constraints.original_problem},
    validator_json:null,
   });
   return Response.json({code:'PLAN_RUN_INITIALIZED',run_id:runId,initialization_status:'CREATED'},{status:201});
  }
  if(u.pathname==='/functions/v1/persist-final-plan-snapshot-v1'){
   if(!actor)return Response.json({code:'AUTH_REQUIRED'},{status:401});
   const body=JSON.parse(String(init.body||'{}'));
   const row=planRuns.get(body.run_id);
   if(!row||row.user_id!==actor)return Response.json({code:'PLAN_RUN_NOT_FOUND'},{status:404});
   if(body.action==='record_terminal_outcome'){
    const handler=createPersistFinalSnapshotHandler({createRuntime:async()=>({
     projectUrl:LAB,expectedProjectUrl:LAB,authClient:{auth:{getUser:async()=>({data:{user:{id:actor}}})}},
     store:{
      readOwned:async()=>row,
      compareAndSet:async({runId,userId,expectedRun,expectedValidator,nextStatus,nextValidator})=>{
       if(userId!==actor||runId!==row.run_id||expectedRun.status!==row.status||expectedValidator!==row.validator_json)return false;
       planRuns.set(runId,{...row,status:nextStatus,validator_json:nextValidator});
       return true;
      }
     }
    })});
    return handler(new Request(u,init));
   }
   const h=canonicalPlanHash(body.snapshot);
   if(row.validator_json?.final_output_snapshot_meta?.hash_sha256===h){
    return Response.json({ok:true,code:'SNAPSHOT_ALREADY_PERSISTED',run_id:row.run_id,snapshot_version:'FINAL-PLAN-SNAPSHOT-V1',hash_sha256:h},{status:200});
   }
   if(row.validator_json?.final_output_snapshot)return Response.json({code:'SNAPSHOT_IMMUTABLE_CONFLICT'},{status:409});
   counts.snapshotPersists++;
   planRuns.set(row.run_id,{
    ...row,
    updated_at:'2026-12-12T21:05:00.000Z',
    validator_json:{
     final_output_snapshot:body.snapshot,
     final_output_snapshot_meta:{schema_version:'FINAL-PLAN-SNAPSHOT-V1',hash_sha256:h,captured_at:'2026-12-12T21:05:00.000Z',source:'VISIBLE_HTTP_RESPONSE'}
    }
   });
   return Response.json({ok:true,code:'SNAPSHOT_CREATED',run_id:row.run_id,snapshot_version:'FINAL-PLAN-SNAPSHOT-V1',hash_sha256:h},{status:201});
  }
  if(u.pathname==='/rest/v1/plan_runs'){
   if(!actor)return Response.json({message:'unauthorized'},{status:401});
   const filterRun=u.searchParams.get('run_id')?.replace(/^eq\./,'')||null;
   const rows=[...planRuns.values()].filter(r=>r.user_id===actor&&(!filterRun||r.run_id===filterRun));
   return Response.json(u.searchParams.get('select')?.includes('terminal:validator_json')?
    rows.map(r=>({...r,terminal:r.validator_json?.r5_terminal_outcome??null})):rows);
  }
  throw Error(`UNEXPECTED_LAB_HTTP:${u.pathname}`);
 };

 // Real R5 initializer writing immutable canonical context + rev-1 initial stage checkpoint
 const r5AttemptInitializer=async({authorization,run_id,request_id})=>{
  const proof=await ownershipBoundary.verify({authorization,run_id});
  const derivedAttemptId=deriveR5AttemptId({owner:proof.owner,run_id,request_id});
  const context=await openCanonicalRecoveryContext({store:canonicalStore,owner:proof.owner,run_id,versions:VERSIONS,sources:f.src,initialize:true});
  const initialCheckpoint=buildInitialStageCheckpoint({
   sources:context.sources,
   options:{graphId,maxSessionRepairs},
   config:{owner:proof.owner,run_id,attempt_id:derivedAttemptId,versions:VERSIONS,providerOperations:true},
   canonicalContext:context,
   graphId,
  });
  await diskStore.exclusive(async io=>{
   const existing=await io.read();
   if(!existing)await io.write(initialCheckpoint);
  });
  return {status:'CREATED',run_id,request_id,attempt_id:derivedAttemptId};
 };

 // Real R5 resumer using createExperimentalPrivateResumer + pauseR5AfterFirstStage
 const nowMs=Date.now();
 const windowState=Object.freeze({
  pause_after_first_stage:true,
  owner_id:OWNER_A,
  initialization_id:runId,
  starts_at:new Date(nowMs-60_000).toISOString(),
  expires_at:new Date(nowMs+300_000).toISOString(),
 });
 const buildBundle=({owner,run_id,attempt_id})=>{
  assert.ok(canonicalState,'Canonical context must exist before resume');
  const {revision,stored}=latestDiskCheckpoint(workDir);
  const cpPayload=JSON.stringify(stored);
  const cpSha=createHash('sha256').update(cpPayload).digest('hex');
  const cPayload=canonical(canonicalState.data);
  const cSha=hash(canonicalState.data);
  const opsById=new Map();
  const addOp=(r,family)=>{
   if(!r?.request_id||opsById.has(r.request_id))return;
   const isCompleted=r.operation==='COMPLETED'||r.state==='COMPLETED'||r.status==='COMPLETED';
   opsById.set(r.request_id,{
    attempt_id,
    request_id:r.request_id,
    family,
    input_hash:r.input_hash,
    code_version:stored.data.bindings.code_version,
    registered_revision:revision,
    state:isCompleted?'COMPLETED':'PENDING',
    ...(isCompleted&&r.output_hash?{result_hash:r.output_hash}:{}),
   });
  };
  for(const s of Object.values(stored.data.stages||{}))addOp(s,s.stage);
  for(const [fam,rec] of Object.entries(stored.data.review_state?.data?.families||{}))addOp(rec,fam);
  for(const op of Object.values(stored.data.provider_operations||{}))addOp(op,op.family);
  return {
   bundle_version:'RECOVERY_BUNDLE_V1',
   owner_id:owner,run_id,attempt_id,
   canonical:{payload:cPayload,payload_sha256:cSha},
   checkpoint:{
    payload:cpPayload,payload_sha256:cpSha,revision,
    bindings:stored.data.bindings,
    versions:{checkpoint_version:stored.data.version,code_version:stored.data.bindings.code_version,canonical_versions:VERSIONS}
   },
   operations:[...opsById.values()],
  };
 };
 const createResumer=()=>{
  let paused=false;
  const resumer=createExperimentalPrivateResumer({
   enabled:true,
   ownershipBoundary,
   versions:VERSIONS,
   executionOptions:{providerOperations:true,maxSessionRepairs},
   diagnostic:info=>{if(info?.code!=='R5_ACCEPTANCE_CHECKPOINT_PAUSED')console.warn('R5_ISOLATED_DIAG',JSON.stringify(info));},
   openPrivateScope:async(identity)=>Object.freeze({
    transport:async()=>{throw Error('DIRECT_SQL_NOT_USED_WHEN_READ_BUNDLE_PRESENT');},
    store:pauseR5AfterFirstStage({store:diskStore,windowState,identity,onPause:()=>{paused=true;}}),
    readBundle:async scope=>buildBundle(scope),
    protocol:Object.freeze({
     prepare:async({invoke})=>({request_id:randomUUID(),invoke}),
     recover:async({request_id})=>({status:'PENDING',request_id}),
    }),
    createPipelineContext:async()=>({drivers:buildDrivers(),options:{maxSessionRepairs,surgicalSessionRepair:true,requireWorkedInventory:!!replay}}),
    close:async()=>{},
   }),
  });
  return async scope=>{
   paused=false;
   const result=await resumer(scope);
   return paused?{...result,reason:'R5_ACCEPTANCE_CHECKPOINT_PAUSED'}:result;
  };
 };

 const server=createConsolidatedServer({
  env:{
   MULTIPLAN_AUTH_LAB_ENABLED:'1',
   MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',
   MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',
   MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'1',
   MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'1',
   SUPABASE_URL:LAB,
   SUPABASE_PUBLISHABLE_KEY:PUB_KEY,
   MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:'B'.repeat(43),
   MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:'A'.repeat(43),
   MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64:'C'.repeat(43),
   MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:`${LAB}/functions/v1/plan-project-blueprint-v1-shadow`,
  },
  fetchImpl:labFetch,
  r5AttemptInitializer,
  r5Resumer:createResumer(),
  readRecoverySummary:async({authorization,run_id})=>{
   const actor=actorForAuth(authorization);
   const row=planRuns.get(run_id);
   if(!actor||!row||row.user_id!==actor||!canonicalState)return {available:false,state:'NO_CHECKPOINT'};
   const raw=await buildBundle({owner:actor,run_id,attempt_id:attemptId});
   const {revision,stored}=latestDiskCheckpoint(workDir);
   const records=Object.values(stored.data.stages||{}).sort((a,b)=>a.sequence-b.sequence);
   const completed=records.filter(r=>r.operation==='COMPLETED'&&stageCheckpointState(r)==='VALID');
   const finished=stored.data.final?.validation==='VALID'&&stored.data.final.output_hash===hash(stored.data.final.artifact);
   return {
    available:true,
    state:finished?'FINAL_CHECKPOINT_READY':completed.length?'INTERRUPTED':'INITIALIZED',
    revision,
    checkpoint_sha256:raw.checkpoint.payload_sha256,
    completed_stage_count:completed.length,
    last_confirmed_stage:completed.at(-1)?.stage??null,
    session_count:0,
    pending_operation_count:0,
   };
  },
 });

 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {port}=server.address();
 const baseUrl=`http://127.0.0.1:${port}`;
 const headersA={authorization:JWT_A,'content-type':'application/json','x-multiplan-initialization-id':runId};
 const headersB={authorization:JWT_B,'content-type':'application/json','x-multiplan-initialization-id':runId};

 try{
  // --- 1, 2, 3: INICIALIZACIÓN -> CHECKPOINT DURABLE -> INTERRUPCIÓN CONTROLADA ---
  const initRes=await fetch(`${baseUrl}/api/gemini-plan`,{
   method:'POST',headers:headersA,
   body:JSON.stringify({plan_run_mode:'NEW',grados:[1,2,3,4,5,6],situacion_problema:f.src.constraints.original_problem}),
  });
  assert.equal(initRes.status,409,'First execution must pause cleanly after Stage 1 commits');
  const initBody=await initRes.json();
  assert.equal(initBody.code,'R5_ACCEPTANCE_CHECKPOINT_PAUSED');
  assert.equal(counts.planRunCreates,1,'Exactly one plan_runs row created');
  assert.equal(counts.canonicalWrites,1,'Exactly one immutable canonical context persisted');
  assert.equal(counts.PROJECT_COMPOSITION,1,'Stage 1 executed exactly once');
  assert.equal(counts.PROJECT_BLUEPRINT_GENERATE,0,'Stage 2 must not start before pause');
  assert.equal(counts.snapshotPersists,0,'No final snapshot persisted while interrupted');

  const pausedDisk=latestDiskCheckpoint(workDir);
  assert.equal(pausedDisk.stored.data.bindings.run_id,runId);
  assert.equal(pausedDisk.stored.data.bindings.attempt_id,attemptId);
  assert.equal(pausedDisk.stored.data.bindings.code_version,localReviewCodeVersion());
  const stage1=Object.values(pausedDisk.stored.data.stages).find(s=>s.stage==='PROJECT_COMPOSITION');
  assert.equal(stageCheckpointState(stage1),'VALID','Stage 1 durable checkpoint must be VALID');

  // --- 11 (PART A): AISLAMIENTO POR USUARIO (DOCENTE B BLOQUEADO ANTES DE REANUDAR) ---
  const histBList=await fetch(`${baseUrl}/api/history`,{headers:{authorization:JWT_B}});
  assert.equal(histBList.status,200);
  assert.equal((await histBList.json()).items.length,0,'Teacher B must see zero runs belonging to Teacher A');

  const histBDetail=await fetch(`${baseUrl}/api/history/${runId}`,{headers:{authorization:JWT_B}});
  assert.equal(histBDetail.status,404,'Teacher B cannot inspect Teacher A run detail');

  const resumeB=await fetch(`${baseUrl}/api/v0125/unified-plan`,{
   method:'POST',headers:headersB,
   body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId}),
  });
  assert.equal(resumeB.status,404,'Teacher B cannot resume Teacher A run');
  assert.equal(counts.PROJECT_COMPOSITION,1,'Teacher B rejection must trigger zero provider work');

  // --- 8 (BEFORE RESUME): HISTORIAL MUESTRA RUN INCOMPLETO RECUPERABLE ---
  const histBeforeRes=await fetch(`${baseUrl}/api/history`,{headers:{authorization:JWT_A}});
  assert.equal(histBeforeRes.status,200);
  const histBefore=await histBeforeRes.json();
  assert.equal(histBefore.items.length,1);
  assert.equal(histBefore.items[0].run_id,runId);
  assert.equal(histBefore.items[0].status,'R5_INCOMPLETE');
  assert.equal(histBefore.items[0].has_output,false);
  assert.equal(histBefore.items[0].recovery_available,true);
  assert.equal(histBefore.items[0].recovery_state,'INTERRUPTED');
  assert.equal(histBefore.items[0].recovery_revision,pausedDisk.revision);
  assert.equal(histBefore.items[0].last_confirmed_stage,'PROJECT_COMPOSITION');
  assert.match(histBefore.items[0].checkpoint_sha256,/^[a-f0-9]{64}$/i);

  // --- 4, 5, 6, 7: RECUPERACIÓN MISMO run_id -> REUTILIZACIÓN -> PIPELINE REAL COMPLETO -> SNAPSHOT ---
  if(interruptRepair){
   const interrupted=await fetch(baseUrl+'/api/v0125/unified-plan',{method:'POST',headers:headersA,
    body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId})});
   assert.equal(interrupted.status,409);
   assert.equal((await interrupted.json()).plan,null);
   const cp=latestDiskCheckpoint(workDir).stored.data;
   assert.equal(planRuns.get(runId).status,'GENERATING');
   assert.equal(Object.values(cp.stages).find(x=>x.stage==='SESSION_REPAIR').operation,'PENDING');
   const op=Object.values(cp.provider_operations).find(x=>x.family==='SESSION_REPAIR');
   assert.equal(op.state,'COMPLETED');
   assert.equal(op.result_hash,hash(op.result));
   assert.equal(counts.SESSION_REPAIR,1);
   assert.equal(counts.SESSION_REVIEW,0);
   assert.equal(cp.final,null);
  }
  const resumeRes=await fetch(`${baseUrl}/api/v0125/unified-plan`,{
   method:'POST',headers:headersA,
   body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId}),
  });
  const resumeBody=await resumeRes.json();
  if(reject){
   assert.equal(resumeRes.status,409);
   assert.equal(resumeBody.code,'R5_PIPELINE_PEDAGOGICAL_REJECTED');
   const row=planRuns.get(runId);
   assert.equal(row.status,'REVISAR');
   assert.equal(row.validator_json.r5_terminal_outcome.stage,'SESSION_REPAIR');
   assert.equal(counts.snapshotPersists,0);
   assert.equal(counts.SESSION_REPAIR,1);
   const before=latestDiskCheckpoint(workDir);
   assert.equal(before.stored.data.final,null);
   assert.equal(row.validator_json.r5_terminal_outcome.revision,before.revision);
   const history=await (await fetch(baseUrl+'/api/history',{headers:headersA})).json();
   assert.equal(history.items[0].status,'NEEDS_ADJUSTMENT');
   assert.equal(history.items[0].has_output,false);
   const retry=await fetch(baseUrl+'/api/v0125/unified-plan',{method:'POST',headers:headersA,
    body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId})});
   assert.equal((await retry.json()).code,resumeBody.code);
   assert.equal(counts.SESSION_REPAIR,1);
   assert.equal(latestDiskCheckpoint(workDir).revision,before.revision);
   return;
  }
  assert.equal(resumeRes.status,200,`Resume must complete through all real gates (got ${resumeRes.status}: ${resumeBody.code})`);
  assert.equal(resumeBody.status,'READY_FOR_TEACHER');
  assert.equal(resumeBody.plan.run_id,runId,'Same run_id preserved end-to-end');
  assert.equal(resumeBody.snapshot_persistence.status,'PERSISTED');
  assert.equal(resumeBody.canonical_plan_hash,canonicalPlanHash(resumeBody.plan));

  // Verify Stage 1 was REUSED (not re-executed) and every remaining stage executed exactly once
  assert.equal(counts.PROJECT_COMPOSITION,1,'Confirmed Stage 1 operation must be reused without re-execution');
  assert.equal(counts.PROJECT_BLUEPRINT_GENERATE,replay?0:1,'Only generate when there is no approved Blueprint');
  assert.equal(counts.PROJECT_BLUEPRINT_REPAIR,replay?0:1,'Grounding repair is distinct from generation');
  assert.equal(counts.SESSION_REPAIR,replay?1:0);
  assert.equal(counts.PROJECT_BLUEPRINT_REVIEW,replay?0:1,'Stage 2 Blueprint review executed once');
  assert.equal(counts.SESSION_AUTHORING,1,'Stage 3 Session authoring executed once');
  assert.equal(counts.SESSION_REVIEW,1,'Stage 4 Session review executed once');
  assert.equal(counts.WORKED,1,'Stage 5 WORKED critical audit executed once');
  assert.equal(counts.METHODOLOGY,1,'Stage 5 METHODOLOGY critical audit executed once');
  assert.equal(counts.FUNCTIONAL,1,'Stage 5 FUNCTIONAL critical audit executed once');
  assert.equal(counts.snapshotPersists,1,'Snapshot persisted exactly once');

  const finalDisk=latestDiskCheckpoint(workDir);
  assert.ok(finalDisk.revision>pausedDisk.revision,'Durable revision advanced across resume');
  assert.ok(finalDisk.stored.data.final?.artifact?.status==='READY_FOR_TEACHER','Final durable artifact saved');
  const chain=Object.values(finalDisk.stored.data.stages).sort((a,b)=>a.sequence-b.sequence);
  assert.deepEqual(chain.map(s=>[s.stage,stageCheckpointState(s)]),[
   ['PROJECT_COMPOSITION','VALID'],['PROJECT_BLUEPRINT','VALID'],
   ['SESSION_AUTHORING',replay?'REJECTED':'VALID'],
   ...(replay?[['SESSION_REPAIR','VALID']]:[]),['SESSION_REVIEW','VALID']
  ]);
  const compiled=chain.at(-2);
  assert.equal(compiled.compiled_graph_hash,hash(finalDisk.stored.data.final.artifact.session_graph));

  // --- 10: AUSENCIA DE DUPLICACIONES (RE-RESUME IDEMPOTENTE = CERO PROVEEDORES, CERO DUPLICADOS) ---
  const countsAfterComplete={...counts};
  const idempotentResume=await fetch(`${baseUrl}/api/v0125/unified-plan`,{
   method:'POST',headers:headersA,
   body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId}),
  });
  assert.equal(idempotentResume.status,200);
  const idempotentBody=await idempotentResume.json();
  assert.equal(idempotentBody.canonical_plan_hash,resumeBody.canonical_plan_hash);
  assert.deepEqual(counts,countsAfterComplete,'Idempotent re-resume must execute ZERO provider calls and ZERO duplicate writes');
  assert.equal(planRuns.size,1,'Exactly one plan_runs row exists');

  // --- 8 (AFTER RESUME): HISTORIAL REFLEJA SNAPSHOT INMUTABLE ---
  const histAfterRes=await fetch(`${baseUrl}/api/history`,{headers:{authorization:JWT_A}});
  assert.equal(histAfterRes.status,200);
  const histAfter=await histAfterRes.json();
  assert.equal(histAfter.items.length,1);
  assert.equal(histAfter.items[0].status,'READY_FOR_TEACHER');
  assert.equal(histAfter.items[0].has_output,true);
  assert.equal(histAfter.items[0].snapshot_source,'FINAL_OUTPUT_SNAPSHOT');

  const detailRes=await fetch(`${baseUrl}/api/history/${runId}`,{headers:{authorization:JWT_A}});
  assert.equal(detailRes.status,200);
  const detail=await detailRes.json();
  assert.equal(detail.canonical_plan_hash,resumeBody.canonical_plan_hash);

  // --- 9: DESCARGA WORD (.DOCX) VÁLIDO CON CONTENIDO REAL DE LA PLANEACIÓN ---
  const docxRes=await fetch(`${baseUrl}/api/export/docx`,{
   method:'POST',
   headers:{'content-type':'application/json'},
   body:JSON.stringify({plan:detail.model_output_json,canonical_plan_hash:detail.canonical_plan_hash}),
  });
  assert.equal(docxRes.status,200);
  assert.match(docxRes.headers.get('content-type')||'',/wordprocessingml\.document/);
  const docxBuffer=Buffer.from(await docxRes.arrayBuffer());
  assert.ok(docxBuffer.length>5000,'DOCX output must be a non-empty OOXML package');
  const documentXml=extractZipEntryUtf8(docxBuffer,'word/document.xml');
  assert.ok(documentXml&&documentXml.length>1000,'DOCX must contain non-empty word/document.xml');
  if(replay){
   assert.ok(documentXml.includes(replay.blueprint_envelope.blueprint.final_outcome.name));
   assert.ok(documentXml.includes(replay.targetEvidence));
   assert.equal(resumeBody.plan.sessions.length,5);
  }else assert.match(documentXml,/Cuaderno común de biodiversidad y experiencias de formación/,'DOCX must contain generated project title');
  assert.match(documentXml,/Sesión 1|sesión 1|Formulamos preguntas de biodiversidad/i,'DOCX must contain generated session content');

  // --- 11 (PART B): AISLAMIENTO POST-FINALIZACIÓN (DOCENTE B SIGUE SIN ACCESO) ---
  const histBDetailAfter=await fetch(`${baseUrl}/api/history/${runId}`,{headers:{authorization:JWT_B}});
  assert.equal(histBDetailAfter.status,404,'Teacher B still cannot read Teacher A completed snapshot');

  console.log(JSON.stringify({
   mode:'SIMULATED_PROVIDER_R5_INFRASTRUCTURE_E2E',
   live_gemini_validation:false,
   run_id:runId,
   attempt_id:attemptId,
   revisions:{after_pause:pausedDisk.revision,final:finalDisk.revision},
   canonical_plan_hash:resumeBody.canonical_plan_hash,
   docx_bytes:docxBuffer.length,
   provider_and_write_counts:counts,
  }));
 }finally{
  await new Promise(resolve=>server.close(resolve));
  rmSync(workDir,{recursive:true,force:true});
 }
});
