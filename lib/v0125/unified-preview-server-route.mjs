import { createCertifiedPipelineRunner } from '../v0124/certified-runtime.mjs';
import { createSupabaseCurriculumLookup } from '../../shadow/router-integration-v1/supabase-curriculum.mjs';
import { createUnifiedPreviewRoute } from './unified-preview-route.mjs';
import { persistCanonicalSnapshot } from './canonical-history.mjs';
import { recordTerminalRunOutcome } from '../v0124/history-fidelity.mjs';
import { tryAcquireGeneration, GENERATION_BUSY_CODE } from '../v0124/generation-exclusion.mjs';
import { authenticatedPlanRunPreflight, planRunPreflightFailure } from './plan-run-preflight.mjs';
import { resolveConsolidatedSupabaseTarget } from '../consolidation-r1/supabase-runtime-target.mjs';
import { resolveStage7LabShadowTarget } from './stage7-lab-supabase-target.mjs';
import {verifyExistingRecoveryOwner} from './recovery-ownership.mjs';
import {isR5CoordinatorKey,sameR5CoordinatorKey} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';
import { deriveR5AttemptId } from '../../shadow/pipeline-v1/r5-attempt-initialization.mjs';
import { adaptTeacherProjectionToCanonicalPlan, canonicalPlanHash } from './blueprint-canonical-adapter.mjs';

export const UNIFIED_PREVIEW_SERVER_ROUTE_VERSION = 'UNIFIED_PREVIEW_SERVER_ROUTE_V1';
const PROJECT_SUPABASE_URL = 'https://dvcrwzxznuqongutnifn.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const closed = (json, res, status, code) => json(res, status, {
  server_route_version: UNIFIED_PREVIEW_SERVER_ROUTE_VERSION,
  status: 'UNAVAILABLE',
  renderable: false,
  canonical_plan_hash: null,
  plan: null,
  code,
});

/**
 * Mountable v0.12.5 HTTP boundary.
 *
 * Construction is side-effect free: no provider, Supabase, child process or
 * network work occurs until an enabled, authenticated POST request arrives.
 *
 * Mainline compatibility note: current v0.12.4 certified-runtime accepts the
 * real Supabase Edge Function pathname directly. Do not rewrite the endpoint
 * here; pass the configured endpoint and fetch implementation unchanged.
 */
export function createUnifiedPreviewServerRoute({
  env = process.env,
  readBody,
  bearer,
  json,
  runtimeFactory = createCertifiedPipelineRunner,
  curriculumLookupFactory = createSupabaseCurriculumLookup,
  routeFactory = createUnifiedPreviewRoute,
  snapshotPersister = persistCanonicalSnapshot,
  fetchImpl = fetch,
  planRunPreflight = authenticatedPlanRunPreflight,
  r5AttemptInitializer,
  r5Resumer,
  terminalOutcomeRecorder = recordTerminalRunOutcome,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  recoveryLeaseWaitMs = 65_000,
} = {}) {
  if (typeof readBody !== 'function' || typeof bearer !== 'function' || typeof json !== 'function') {
    throw Error('UNIFIED_PREVIEW_HTTP_HELPERS_REQUIRED');
  }
  if (typeof snapshotPersister !== 'function') throw Error('UNIFIED_PREVIEW_SNAPSHOT_PERSISTER_REQUIRED');
  if (typeof sleep !== 'function' || !Number.isSafeInteger(recoveryLeaseWaitMs) || recoveryLeaseWaitMs < 0 || recoveryLeaseWaitMs > 90_000) throw Error('UNIFIED_PREVIEW_RECOVERY_WAIT_INVALID');
  const supabaseTarget = resolveConsolidatedSupabaseTarget({ env, fetchImpl });

  return async function handleUnifiedPreviewServerRoute(req, res) {
    if (env.MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED !== '1') {
      return closed(json, res, 404, 'UNIFIED_PREVIEW_ROUTE_DISABLED');
    }
    if (req.method !== 'POST') return closed(json, res, 405, 'METHOD_NOT_ALLOWED');

    const authorization = bearer(req);
    if (typeof authorization !== 'string' || !/^Bearer \S+$/.test(authorization)) {
      return closed(json, res, 401, 'USER_AUTHORIZATION_REQUIRED');
    }
    if (supabaseTarget.lab && env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL !== '1') {
      return closed(json, res, 503, 'R5_LAB_PLAN_RUN_PREFLIGHT_REQUIRED');
    }

    let body;
    try {
      body = JSON.parse((await readBody(req)) || '{}');
    } catch (error) {
      const tooLarge = String(error?.message || error).includes('PAYLOAD_TOO_LARGE');
      return closed(json, res, tooLarge ? 413 : 400, tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON');
    }

    const releaseGeneration = tryAcquireGeneration();
    if (!releaseGeneration) return closed(json, res, 409, GENERATION_BUSY_CODE);
    try {
      let verifiedRunId=body?.run_id??null, verifiedOwnerId=null, recoveryAttemptId=null, recoveryMode=false, result=null;
      // The LAB flag is checked before even the preflight call because NEW can
      // create a plan_runs row. A disabled R5 path must have zero side effects.
      if(supabaseTarget.lab&&env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1'&&env.MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED!=='1')return closed(json,res,503,'R5_LAB_PIPELINE_DISABLED');
      if(supabaseTarget.lab&&env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1'&&(!isR5CoordinatorKey(env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64)||sameR5CoordinatorKey(env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64,env.MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64)||sameR5CoordinatorKey(env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64,env.MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64)))return closed(json,res,503,'R5_SHADOW_AUTH_CONFIGURATION_REQUIRED');
      if(env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1'){
        try{
          const initialized=await planRunPreflight({body,authorization,initializationId:req.headers?.['x-multiplan-initialization-id'],publishableKey:supabaseTarget.publishableKey,fetchImpl:supabaseTarget.fetchImpl,...(supabaseTarget.lab?{supabaseUrl:supabaseTarget.url,labProjectRef:supabaseTarget.projectRef}:{}),recoveryFirst:env.MULTIPLAN_PLAN_RUN_RECOVERY_FIRST==='1',initializationUncertain:req.headers?.['x-multiplan-initialization-uncertain']==='1',allowExistingForR5Initialization:supabaseTarget.lab&&env.MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED==='1'&&env.MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED==='1'});
          verifiedRunId=initialized?.run_id;
          if(typeof verifiedRunId!=='string'||!verifiedRunId)throw Error('PREFLIGHT_RESPONSE_INVALID');
          if(supabaseTarget.lab){
            const ownership=await verifyExistingRecoveryOwner({authorization,checkTerminal:true,run_id:verifiedRunId,publishableKey:supabaseTarget.publishableKey,fetchImpl:supabaseTarget.fetchImpl,supabaseUrl:supabaseTarget.url});
            if(ownership.terminalStatus)return closed(json,res,409,ownership.terminalStatus==='NEEDS_ADJUSTMENT'?'R5_PIPELINE_PEDAGOGICAL_REJECTED':'R5_TERMINAL_FAILED');
            verifiedOwnerId=ownership.owner;
            const requestId=req.headers?.['x-multiplan-initialization-id'];
            if(env.MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED!=='1')return closed(json,res,503,'R5_LAB_PIPELINE_DISABLED');
            if(initialized?.mode==='RESUME'){
              if(typeof initialized.owner!=='string'||!UUID_V4.test(requestId??'')||requestId.toLowerCase()!==verifiedRunId.toLowerCase())return closed(json,res,409,'R5_RESUME_ID_BINDING_REQUIRED');
              recoveryAttemptId=deriveR5AttemptId({owner:initialized.owner,run_id:verifiedRunId,request_id:requestId});
              recoveryMode=true;
            }else{
              if(typeof r5AttemptInitializer!=='function')return closed(json,res,503,'R5_INITIALIZER_UNAVAILABLE');
              const receipt=await r5AttemptInitializer({authorization,run_id:verifiedRunId,request_id:requestId});
              if(!receipt||!['CREATED','EXISTING'].includes(receipt.status)||receipt.run_id!==verifiedRunId||receipt.request_id!==requestId)
                return closed(json,res,503,'R5_INITIALIZATION_UNCONFIRMED');
              // R5 attempt IDs are deterministic UUIDv5 values derived from
              // owner/run/request. Only the browser initialization ID is v4.
              if(!UUID.test(receipt.attempt_id??''))return closed(json,res,503,'R5_INITIALIZATION_BINDING_UNCONFIRMED');
              recoveryAttemptId=receipt.attempt_id;
              recoveryMode=true;
            }
          }else if(initialized?.mode==='RESUME')return closed(json,res,409,'PLAN_RUN_RESUME_NOT_CONNECTED');
          if(recoveryMode){
            if(typeof r5Resumer!=='function')return closed(json,res,503,'R5_RECOVERY_RUNTIME_UNAVAILABLE');
            const deadline=Date.now()+recoveryLeaseWaitMs;
            let recovered;
            do{
              recovered=await r5Resumer({authorization,run_id:verifiedRunId,attempt_id:recoveryAttemptId});
              if(recovered?.status!=='BLOCKED'||recovered.reason!=='RECOVERY_BUSY')break;
              if(Date.now()>=deadline)break;
              await sleep(Math.min(250,Math.max(1,deadline-Date.now())));
            }while(Date.now()<deadline);
            if(recovered?.status!=='LOCAL_READY'||recovered.result?.status!=='READY_FOR_TEACHER'||!recovered.sources||!recovered.result?.teacher_plan){
              const blockedCode=recovered?.reason==='LAB_EVIDENCE_BLOCKED'?'LAB_EVIDENCE_BLOCKED':
                recovered?.reason==='R5_ACCEPTANCE_CHECKPOINT_PAUSED'?'R5_ACCEPTANCE_CHECKPOINT_PAUSED':
                recovered?.reason==='VERSION_INCOMPATIBLE'?'R5_VERSION_INCOMPATIBLE':
                recovered?.reason==='INTEGRITY_BLOCKED'?'R5_RECOVERY_INTEGRITY_BLOCKED':
                recovered?.reason==='RECOVERY_BUSY'?'R5_RECOVERY_LEASE_BUSY':
                recovered?.reason==='SESSION_REVIEW_UNVERIFIABLE'?'R5_REVIEW_UNVERIFIABLE':
                recovered?.reason==='SESSION_REVIEW_INCOMPLETE'?'R5_RECOVERY_PENDING_EVIDENCE':
                recovered?.reason==='PIPELINE_PEDAGOGICAL_REJECTED'?'R5_PIPELINE_PEDAGOGICAL_REJECTED':
                ['DURABLE_RESULT_UNAVAILABLE','DURABLE_RESULT_NOT_SUCCESSFUL'].includes(recovered?.reason)?'R5_RECOVERY_PENDING_EVIDENCE':'R5_RECOVERY_BLOCKED';
              const isTerminalFailure=recovered?.terminal===true||blockedCode==='R5_PIPELINE_PEDAGOGICAL_REJECTED';
              if(isTerminalFailure&&typeof terminalOutcomeRecorder==='function'&&verifiedRunId){
                try{
                  const ack=await terminalOutcomeRecorder(authorization,{
                    run_id:verifiedRunId,
                    terminal_status:blockedCode==='R5_PIPELINE_PEDAGOGICAL_REJECTED'?'NEEDS_ADJUSTMENT':'FAILED',
                    terminal_reason:recovered?.diagnosticCode||blockedCode,
                    stage:recovered?.stage??null,
                    revision:Number.isSafeInteger(recovered?.revision)?recovered.revision:null,
                  },{supabaseUrl:supabaseTarget.url,publishableKey:supabaseTarget.publishableKey,fetchImpl:supabaseTarget.fetchImpl});
                  if(ack?.status!=='RECORDED')return closed(json,res,503,'R5_TERMINAL_WRITE_UNCONFIRMED');
                }catch{return closed(json,res,503,'R5_TERMINAL_WRITE_UNCONFIRMED');}
              }
              return closed(json,res,409,blockedCode);
            }
            const plan=adaptTeacherProjectionToCanonicalPlan({sources:recovered.sources,teacherPlan:recovered.result.teacher_plan,run_id:verifiedRunId,base_run_id:body?.base_run_id??null});
            const canonical_plan_hash=canonicalPlanHash(plan);
            result={http_status:200,body:{route_version:'UNIFIED_PREVIEW_R5_RECOVERY_V1',status:'READY_FOR_TEACHER',renderable:true,run_id:verifiedRunId,plan,canonical_plan_hash,approved_blueprint_hash:recovered.result.teacher_plan.source.approved_blueprint_hash,approved_graph_hash:recovered.result.teacher_plan.source.approved_graph_hash,teacher_projection_hash:recovered.result.teacher_plan.projection_hash}};
          }
        }catch(error){const failure=planRunPreflightFailure(error);return closed(json,res,failure.status,failure.code);}
      }
      if(!recoveryMode){
      const pipelineTarget = supabaseTarget.lab ? resolveStage7LabShadowTarget({
        endpoint: env.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT,
      }) : {
        endpoint: env.MULTIPLAN_CERTIFIED_R2_ENDPOINT,
        token: env.MULTIPLAN_CERTIFIED_R2_TOKEN,
        identity: env.MULTIPLAN_CERTIFIED_R2_IDENTITY,
      };
      const pipelineRunner = runtimeFactory({
        endpoint: pipelineTarget.endpoint,
        ...(supabaseTarget.lab?{shadowCoordinatorKey:env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64,publishableKey:supabaseTarget.publishableKey}:{token:pipelineTarget.token,identity:pipelineTarget.identity}),
        workedV2Experimental: env.MULTIPLAN_WORKED_V2_EXPERIMENTAL === '1',
        fetchImpl: supabaseTarget.fetchImpl,
      });
      const curriculumLookup = curriculumLookupFactory({
        url: supabaseTarget.url,
        publishableKey: supabaseTarget.publishableKey,
        authorization,
        fetchImpl: supabaseTarget.fetchImpl,
      });
      const scopedPipelineRunner=supabaseTarget.lab?((sources)=>pipelineRunner(sources,{authorization,run_id:verifiedRunId,owner_id:verifiedOwnerId})):pipelineRunner;
      const route = routeFactory({ curriculumLookup, pipelineRunner:scopedPipelineRunner });
      result = await route({
        body,
        authorization,
        run_id: verifiedRunId,
        base_run_id: body?.base_run_id ?? null,
      });
      }

      if (!Number.isInteger(result?.http_status) || result.http_status < 100 || result.http_status > 599 || !result?.body) {
        throw Error('UNIFIED_PREVIEW_ROUTE_RESPONSE_INVALID');
      }

      let snapshotPersistence = null;
      if (result.http_status === 200) {
        if (result.body.status !== 'READY_FOR_TEACHER' || result.body.renderable !== true || !result.body.plan || !result.body.canonical_plan_hash) {
          throw Error('UNIFIED_PREVIEW_ROUTE_SUCCESS_INVALID');
        }

        try {
          snapshotPersistence = await snapshotPersister({
            authorization,
            plan: result.body.plan,
            canonical_plan_hash: result.body.canonical_plan_hash,
            supabaseUrl: supabaseTarget.url,
            publishableKey: supabaseTarget.publishableKey,
            fetchImpl: supabaseTarget.fetchImpl,
          });
        } catch (error) {
          snapshotPersistence = {
            status: 'FAILED',
            reason: 'SNAPSHOT_PERSIST_EXCEPTION',
            message: String(error?.message || error).slice(0, 300),
            canonical_plan_hash: result.body.canonical_plan_hash,
          };
        }

        if (!snapshotPersistence || typeof snapshotPersistence !== 'object') {
          snapshotPersistence = {
            status: 'FAILED',
            reason: 'SNAPSHOT_PERSIST_INVALID_RESULT',
            canonical_plan_hash: result.body.canonical_plan_hash,
          };
        }
        if (snapshotPersistence.status === 'REJECTED') {
          return closed(json, res, 503, 'UNIFIED_PREVIEW_CANONICAL_SNAPSHOT_REJECTED');
        }
        if (snapshotPersistence.status !== 'PERSISTED' ||
          !/^[0-9a-f]{64}$/i.test(String(snapshotPersistence.hash || '')) ||
          String(snapshotPersistence.hash).toLowerCase() !== String(result.body.canonical_plan_hash).toLowerCase()) {
          return closed(json, res, 503, 'UNIFIED_PREVIEW_CANONICAL_SNAPSHOT_UNCONFIRMED');
        }
      } else if (result.body.plan !== null || result.body.canonical_plan_hash !== null) {
        throw Error('UNIFIED_PREVIEW_ROUTE_FAILURE_EXPOSED_PLAN');
      }

      return json(res, result.http_status, {
        server_route_version: UNIFIED_PREVIEW_SERVER_ROUTE_VERSION,
        ...result.body,
        ...(result.http_status === 200 ? { snapshot_persistence: snapshotPersistence } : {}),
      });
    } catch {
      return closed(json, res, 503, 'UNIFIED_PREVIEW_ROUTE_UNAVAILABLE');
    } finally {
      releaseGeneration();
    }
  };
}
