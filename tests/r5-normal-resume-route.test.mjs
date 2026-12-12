import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {Script} from 'node:vm';
import {createUnifiedPreviewServerRoute} from '../lib/v0125/unified-preview-server-route.mjs';
import {HISTORY_UI} from '../lib/consolidation-r1/ui/history-ui.mjs';
import {canonicalPlanHash} from '../lib/v0125/blueprint-canonical-adapter.mjs';
import {teacherProjectionHash} from '../shadow/pipeline-v1/projection.mjs';
import {deriveR5AttemptId} from '../shadow/pipeline-v1/r5-attempt-initialization.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const KEY='sb_publishable_SYNTHETIC_LAB_KEY';
const ownerA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const runId='b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7';
const attemptId='3c1a19de-9285-4f0e-8aa8-df25109fa1fb';
const pipelineEndpoint=LAB+'/functions/v1/plan-project-blueprint-v1-shadow';
const sources={
 constraints:{grades:[5],original_context:'Fixture sintético',original_problem:'Problema sintético',selected_pda_ids:[],available_resources:[],supports:[],constraints_hash:'a'.repeat(64)},
 curriculum:{pdas:[],snapshot_hash:'b'.repeat(64)},
 methodology:{selected_id:'abp',required_operations:[],catalog_version:'synthetic-v1',selection_source:'synthetic',methodology_decision_id:'synthetic'}
};
const teacherPlan={projection_version:'TEACHER_PLAN_PROJECTION_V1',status:'READY_FOR_TEACHER',source:{approved_blueprint_hash:'c'.repeat(64),approved_graph_hash:'d'.repeat(64)},project:{final_outcome:{name:'Proyecto sintético aprobado',purpose:'Propósito sintético'},grade_contributions:[],methodology:{id:'abp'},ltg_strategy:{mode:'NONE',selections:[]}},sessions:[],traceability:{}};
teacherPlan.projection_hash=teacherProjectionHash(teacherPlan);
const finalResult={status:'READY_FOR_TEACHER',teacher_plan:teacherPlan};
const env={MULTIPLAN_AUTH_LAB_ENABLED:'1',MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'1',SUPABASE_URL:LAB,SUPABASE_PUBLISHABLE_KEY:KEY,MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:'A'.repeat(43),MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:pipelineEndpoint};

async function ownerFetch(input,init={}){
 const url=new URL(String(input));
 if(url.origin!==LAB)throw Error('TEST_NON_LAB_EGRESS');
 if(url.pathname==='/auth/v1/user')return Response.json({id:ownerA,aud:'authenticated'});
 if(url.pathname==='/rest/v1/plan_runs')return Response.json([{run_id:runId,user_id:ownerA}]);
 throw Error('TEST_UNEXPECTED_LAB_EGRESS');
}

function request(body,header=''){
 const req=Readable.from([JSON.stringify(body)]);req.method='POST';req.headers={authorization:'Bearer synthetic-teacher-jwt',...(header?{'x-multiplan-initialization-id':header}:{})};return req;
}
function response(){let status,body;return {res:{writeHead:value=>{status=value;},end:value=>{body=JSON.parse(String(value));}},read:()=>({status,body})};}
function helpers(){return {readBody:req=>new Promise((resolve,reject)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',()=>resolve(raw));req.on('error',reject);}),bearer:req=>req.headers.authorization,json:(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));}};}

test('history resume UI script parses with explicit teacher-triggered recovery control',()=>{
 const script=HISTORY_UI.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1];assert.ok(script);assert.doesNotThrow(()=>new Script(script));assert.match(script,/dataset\.resumeRun/);assert.match(script,/plan_run_mode:'RESUME'/);assert.match(script,/item\.recovery_available!==true/);assert.match(script,/avance guardado/);assert.match(script,/Último avance confirmado/);
});

test('normal LAB route initializes once, resumes through the durable coordinator, then persists the final snapshot',async()=>{
 const events=[],base=helpers();let initialized=0,resumed=0,snapshots=0;
 const handler=createUnifiedPreviewServerRoute({env,...base,fetchImpl:ownerFetch,planRunPreflight:async args=>{events.push('preflight');assert.equal(args.authorization,'Bearer synthetic-teacher-jwt');return {mode:'NEW',run_id:runId};},r5AttemptInitializer:async args=>{events.push('initialize');initialized++;assert.equal(args.run_id,runId);assert.equal(args.request_id,runId);return {status:'CREATED',run_id:runId,request_id:runId,attempt_id:attemptId};},r5Resumer:async args=>{events.push('resume');resumed++;assert.deepEqual(args,{authorization:'Bearer synthetic-teacher-jwt',run_id:runId,attempt_id:attemptId});return {status:'LOCAL_READY',result:finalResult,sources};},runtimeFactory:()=>assert.fail('resume must not construct normal providers'),curriculumLookupFactory:()=>assert.fail('resume uses immutable sources'),routeFactory:()=>assert.fail('resume uses experimental-private-resume'),snapshotPersister:async args=>{events.push('snapshot');snapshots++;assert.equal(args.supabaseUrl,LAB);assert.equal(args.authorization,'Bearer synthetic-teacher-jwt');return {status:'PERSISTED',hash:args.canonical_plan_hash};}});
 const out=response();await handler(request({plan_run_mode:'NEW'},runId),out.res);
 assert.equal(out.read().status,200);assert.equal(out.read().body.status,'READY_FOR_TEACHER');assert.equal(out.read().body.snapshot_persistence.status,'PERSISTED');
 assert.deepEqual(events,['preflight','initialize','resume','snapshot']);assert.equal(initialized,1);assert.equal(resumed,1);assert.equal(snapshots,1);
 assert.equal(out.read().body.canonical_plan_hash,canonicalPlanHash(out.read().body.plan));assert.equal(out.read().body.plan.run_id,runId);
});

test('explicit resume binds the original run/request/attempt and retries only lease contention',async()=>{
 const base=helpers(),events=[],waits=[];let calls=0;
 const handler=createUnifiedPreviewServerRoute({env,...base,fetchImpl:ownerFetch,planRunPreflight:async args=>{assert.equal(args.body.plan_run_mode,'RESUME');assert.equal(args.initializationId,runId);return {mode:'RESUME',owner:ownerA,run_id:runId};},r5AttemptInitializer:()=>assert.fail('resume must not initialize'),r5Resumer:async args=>{events.push(args.attempt_id);calls++;return calls===1?{status:'BLOCKED',reason:'RECOVERY_BUSY'}:{status:'LOCAL_READY',result:finalResult,sources};},sleep:async ms=>waits.push(ms),recoveryLeaseWaitMs:1000,snapshotPersister:async args=>({status:'PERSISTED',hash:args.canonical_plan_hash}),runtimeFactory:()=>assert.fail('resume must not start a second pipeline')});
 const out=response();await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);
 assert.equal(out.read().status,200);assert.deepEqual(events,[deriveR5AttemptId({owner:ownerA,run_id:runId,request_id:runId}),deriveR5AttemptId({owner:ownerA,run_id:runId,request_id:runId})]);assert.deepEqual(waits,[250]);
});

test('docente B cannot enter the resumer and R5 disabled cannot initialize plan_runs',async()=>{
 const base=helpers();let resumeCalls=0,preflightCalls=0;
 const blocked=createUnifiedPreviewServerRoute({env,...base,planRunPreflight:async()=>{preflightCalls++;throw Object.assign(Error('not owned'),{code:'RECOVERY_OWNED_RUN_NOT_FOUND'});},r5Resumer:async()=>{resumeCalls++;}});
 const out=response();await blocked(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);assert.equal(out.read().status,404);assert.equal(resumeCalls,0);
 const disabled=createUnifiedPreviewServerRoute({env:{...env,MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'0'},...base,planRunPreflight:async()=>{preflightCalls++;}});
 const off=response();await disabled(request({plan_run_mode:'NEW'},runId),off.res);assert.equal(off.read().status,503);assert.equal(off.read().body.code,'R5_LAB_PIPELINE_DISABLED');assert.equal(preflightCalls,1);
});

test('uncertain or semantically blocked recovery never persists or exposes a plan',async()=>{
 const base=helpers();let writes=0;
 const handler=createUnifiedPreviewServerRoute({env,...base,fetchImpl:ownerFetch,planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),r5Resumer:async()=>({status:'BLOCKED',reason:'LAB_EVIDENCE_BLOCKED',result:null}),snapshotPersister:async()=>{writes++;}});
 const out=response();await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);assert.equal(out.read().status,409);assert.equal(out.read().body.code,'LAB_EVIDENCE_BLOCKED');assert.equal(out.read().body.plan,null);assert.equal(writes,0);
});

test('an unresolved durable provider result is surfaced safely and never treated as permission to resend',async()=>{
 const base=helpers();let writes=0;
 const handler=createUnifiedPreviewServerRoute({env,...base,fetchImpl:ownerFetch,planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),r5Resumer:async()=>({status:'BLOCKED',reason:'DURABLE_RESULT_UNAVAILABLE'}),snapshotPersister:async()=>{writes++;}});
 const out=response();await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);
 assert.equal(out.read().status,409);assert.equal(out.read().body.code,'R5_RECOVERY_PENDING_EVIDENCE');assert.equal(out.read().body.plan,null);assert.equal(writes,0);
});

test('pedagogical rejection after recovery remains non-renderable and is not reported as lost checkpoints',async()=>{
 const base=helpers();let writes=0;
 const handler=createUnifiedPreviewServerRoute({env,...base,fetchImpl:ownerFetch,planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),r5Resumer:async()=>({status:'BLOCKED',reason:'PIPELINE_PEDAGOGICAL_REJECTED'}),snapshotPersister:async()=>{writes++;}});
 const out=response();await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);
 assert.equal(out.read().status,409);assert.equal(out.read().body.code,'R5_PIPELINE_PEDAGOGICAL_REJECTED');
 assert.equal(out.read().body.plan,null);assert.equal(writes,0);
});
