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
 const script=HISTORY_UI.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1];assert.ok(script);assert.doesNotThrow(()=>new Script(script));assert.match(script,/dataset\.resumeRun/);assert.match(script,/plan_run_mode:'RESUME'/);assert.match(script,/item\.recovery_available!==true/);assert.match(script,/avance guardado/);assert.match(script,/Último avance confirmado/);assert.match(script,/R5_ACCEPTANCE_CHECKPOINT_PAUSED/);assert.match(script,/Pausa controlada confirmada/);assert.match(script,/R5_RECOVERY_LEASE_BUSY/);assert.match(script,/LAB_EVIDENCE_BLOCKED/);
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
 const handler=createUnifiedPreviewServerRoute({env,...base,fetchImpl:ownerFetch,planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),r5Resumer:async()=>({status:'BLOCKED',reason:'PIPELINE_PEDAGOGICAL_REJECTED'}),terminalOutcomeRecorder:async()=>({status:'RECORDED'}),snapshotPersister:async()=>{writes++;}});
 const out=response();await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);
 assert.equal(out.read().status,409);assert.equal(out.read().body.code,'R5_PIPELINE_PEDAGOGICAL_REJECTED');
 assert.equal(out.read().body.plan,null);assert.equal(writes,0);
});


test('full LAB HTTP lifecycle: NEW pause -> history incomplete -> RESUME -> snapshot persist -> history ready -> valid DOCX export',async()=>{
 const {createConsolidatedServer}=await import('../lib/consolidation-r1/server.mjs');
 const {RESULT_GUARD}=await import('../lib/consolidation-r1/ui/result-guard-ui.mjs');
 const {applyV084cUi}=await import('../lib/consolidation-r1/ui/v084c-ui.mjs');
 const guardScript=RESULT_GUARD.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(guardScript);assert.doesNotThrow(()=>new Script(guardScript));assert.match(guardScript,/R5_ACCEPTANCE_CHECKPOINT_PAUSED/);
 assert.match(applyV084cUi('<body></body>'),/Pausa controlada R5 confirmada/);

 const richTeacherPlan={
  projection_version:'TEACHER_PLAN_PROJECTION_V1',
  status:'READY_FOR_TEACHER',
  source:{approved_blueprint_hash:'c'.repeat(64),approved_graph_hash:'d'.repeat(64)},
  project:{
   final_outcome:{name:'Feria escolar del cuidado del agua',purpose:'Promover hábitos responsables de uso del agua en la comunidad escolar.'},
   grade_contributions:[{grade:5,contribution:'Investiga el consumo de agua y elabora carteles informativos.'}],
   methodology:{id:'abp',selected_id:'abp',required_operations:['PRESENTEMOS','RECOLECTEMOS']},
   ltg_strategy:{mode:'NONE',selections:[]}
  },
  sessions:[{
   session_number:1,total_minutes:60,
   session_project_goal:'Identificar el problema del desperdicio de agua en la escuela.',
   project_state_after:'Lista de causas y compromisos iniciales.',
   expected_partial_product:'Mapa de puntos de desperdicio de agua.',
   next_session_dependency:'Usar el mapa para diseñar propuestas.',
   pda_focus:[],methodology_operations:['PRESENTEMOS'],ltg_decisions:[],
   activities:[{
    title:'Recorrido escolar',minutes:60,common_student_action:'Recorren los lavabos y registran fugas.',
    teacher_role:'Acompaña el recorrido y modela el registro.',output:'Tabla de observaciones',evidence:'Tabla completada',
    assessment_criteria:['Registra al menos dos observaciones concretas.'],supports:[],ltg_use:[],
    grade_participation:[{grade:5,student_action:'Mide y anota el estado de los lavabos.',differentiation:'Guía con lista de cotejo.',evidence:'Hoja de registro.'}],
    execution:{preparation:'Preparar hojas de registro.',instruction:'Observar y anotar sin desperdiciar agua.',grouping:'Equipos de 4.',student_steps:['Observar lavabos','Registrar hallazgos'],guidance:['¿Dónde se pierde más agua?'],resource_use:[{resource:'Cuaderno',use:'Anotar observaciones.'}],contingency:'Usar casos ilustrados si no hay agua.',connection:'Compartir hallazgos para la sesión 2.'}
   }]
  }],
  traceability:{}
 };
 richTeacherPlan.projection_hash=teacherProjectionHash(richTeacherPlan);
 const richFinalResult={status:'READY_FOR_TEACHER',teacher_plan:richTeacherPlan};

 let savedRow={run_id:runId,user_id:ownerA,created_at:'2026-12-09T20:00:00Z',updated_at:'2026-12-09T20:00:00Z',status:'GENERATING',engine_version:'MULTIPLAN_SHADOW_PIPELINE_V1',retrieval_version:'PLAN_RUN_PREFLIGHT_V1',input_json:{grados:[5],situacion_problema:'Cuidado del agua'},validator_json:null};
 let resumeCalls=0;
 const labFetch=async(input,init={})=>{
  const u=new URL(String(input));
  if(u.origin!==LAB)throw Error('TEST_NON_LAB_EGRESS');
  if(u.pathname==='/auth/v1/user')return Response.json({id:ownerA,aud:'authenticated'});
  if(u.pathname==='/functions/v1/initialize-plan-run-v1')return Response.json({code:'PLAN_RUN_INITIALIZED',run_id:runId,initialization_status:'CREATED'},{status:201});
  if(u.pathname==='/functions/v1/persist-final-plan-snapshot-v1'){
   const body=JSON.parse(String(init.body||'{}'));
   const h=canonicalPlanHash(body.snapshot);
   savedRow={...savedRow,validator_json:{final_output_snapshot:body.snapshot,final_output_snapshot_meta:{schema_version:'FINAL-PLAN-SNAPSHOT-V1',hash_sha256:h,captured_at:'2026-12-09T20:05:00Z',source:'VISIBLE_HTTP_RESPONSE'}}};
   return Response.json({ok:true,code:'SNAPSHOT_CREATED',run_id:runId,snapshot_version:'FINAL-PLAN-SNAPSHOT-V1',hash_sha256:h},{status:201});
  }
  if(u.pathname==='/rest/v1/plan_runs')return Response.json([savedRow]);
  throw Error('UNEXPECTED_LAB_CALL:'+u.pathname);
 };
 const server=createConsolidatedServer({
  env:{...env,MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'1',MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:'B'.repeat(43),MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64:'C'.repeat(43)},
  fetchImpl:labFetch,
  r5AttemptInitializer:async({run_id,request_id})=>({status:'CREATED',run_id,request_id,attempt_id:attemptId}),
  r5Resumer:async()=>{
   resumeCalls++;
   if(resumeCalls===1)return {status:'BLOCKED',reason:'R5_ACCEPTANCE_CHECKPOINT_PAUSED'};
   return {status:'LOCAL_READY',result:richFinalResult,sources};
  },
 });
 assert.equal(server.requestTimeout,900_000);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {port}=server.address();
 const baseUrl=`http://127.0.0.1:${port}`;
 const authHeader={authorization:`Bearer ${'synthetic-teacher-jwt-'.repeat(3)}`,'content-type':'application/json'};
 try{
  const newRes=await fetch(`${baseUrl}/api/gemini-plan`,{method:'POST',headers:{...authHeader,'x-multiplan-initialization-id':runId},body:JSON.stringify({plan_run_mode:'NEW',grados:[5],situacion_problema:'Cuidado del agua'})});
  assert.equal(newRes.status,409);
  assert.equal((await newRes.json()).code,'R5_ACCEPTANCE_CHECKPOINT_PAUSED');

  const resumeRes=await fetch(`${baseUrl}/api/v0125/unified-plan`,{method:'POST',headers:{...authHeader,'x-multiplan-initialization-id':runId},body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId})});
  assert.equal(resumeRes.status,200);
  const resumeBody=await resumeRes.json();
  assert.equal(resumeBody.status,'READY_FOR_TEACHER');
  assert.equal(resumeBody.snapshot_persistence.status,'PERSISTED');

  const listRes=await fetch(`${baseUrl}/api/history`,{headers:{authorization:authHeader.authorization}});
  assert.equal(listRes.status,200);
  const listBody=await listRes.json();
  assert.equal(listBody.items[0].status,'READY_FOR_TEACHER');
  assert.equal(listBody.items[0].has_output,true);
  assert.equal(listBody.items[0].snapshot_source,'FINAL_OUTPUT_SNAPSHOT');

  const detailRes=await fetch(`${baseUrl}/api/history/${runId}`,{headers:{authorization:authHeader.authorization}});
  assert.equal(detailRes.status,200);
  const detail=await detailRes.json();
  assert.equal(detail.canonical_plan_hash,resumeBody.canonical_plan_hash);

  const docxRes=await fetch(`${baseUrl}/api/export/docx`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({plan:detail.model_output_json,canonical_plan_hash:detail.canonical_plan_hash})});
  assert.equal(docxRes.status,200);
  assert.match(docxRes.headers.get('content-type')||'',/wordprocessingml\.document/);
  const buf=Buffer.from(await docxRes.arrayBuffer());
  assert.ok(buf.length>4000,'DOCX buffer must be non-empty');
  assert.equal(buf.subarray(0,4).toString('hex'),'504b0304','DOCX must start with valid ZIP header PK\\x03\\x04');
 }finally{
  await new Promise(resolve=>server.close(resolve));
 }
});

test('terminal rejection records NEEDS_ADJUSTMENT while resumable pauses never mark the run terminal',async()=>{
 const base=helpers();
 const terminalCalls=[];
 const terminalRecorder=async(auth,payload)=>{terminalCalls.push({auth,payload});return {status:'RECORDED',terminal_status:payload.terminal_status};};
 const terminalHandler=createUnifiedPreviewServerRoute({
  env,...base,fetchImpl:ownerFetch,
  planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),
  r5Resumer:async()=>({status:'BLOCKED',reason:'PIPELINE_PEDAGOGICAL_REJECTED',terminal:true,stage:'PROJECT_BLUEPRINT'}),
  snapshotPersister:async()=>assert.fail('terminal rejection must never persist a final snapshot'),
  terminalOutcomeRecorder:terminalRecorder,
 });
 const outTerminal=response();
 await terminalHandler(request({plan_run_mode:'RESUME',run_id:runId},runId),outTerminal.res);
 assert.equal(outTerminal.read().status,409);
 assert.equal(outTerminal.read().body.code,'R5_PIPELINE_PEDAGOGICAL_REJECTED');
 assert.equal(terminalCalls.length,1);
 assert.equal(terminalCalls[0].payload.terminal_status,'NEEDS_ADJUSTMENT');
 assert.equal(terminalCalls[0].payload.stage,'PROJECT_BLUEPRINT');

 const resumableHandler=createUnifiedPreviewServerRoute({
  env,...base,fetchImpl:ownerFetch,
  planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),
  r5Resumer:async()=>({status:'BLOCKED',reason:'R5_ACCEPTANCE_CHECKPOINT_PAUSED'}),
  terminalOutcomeRecorder:terminalRecorder,
 });
 const outPaused=response();
 await resumableHandler(request({plan_run_mode:'RESUME',run_id:runId},runId),outPaused.res);
 assert.equal(outPaused.read().status,409);
 assert.equal(outPaused.read().body.code,'R5_ACCEPTANCE_CHECKPOINT_PAUSED');
 assert.equal(terminalCalls.length,1,'resumable pause must never record terminal status');
});

test('history API distinguishes NEEDS_ADJUSTMENT, R5_WINDOW_CLOSED, R5_VERSION_INCOMPATIBLE, and R5_RECOVERY_BLOCKED with honest UI labels',async()=>{
 const {createCanonicalHistoryHandlers}=await import('../lib/consolidation-r1/history-routes.mjs');
 assert.match(HISTORY_UI,/Requiere ajuste pedagógico/);
 assert.match(HISTORY_UI,/Ventana R5 cerrada · avance conservado/);
 assert.match(HISTORY_UI,/Versión anterior · solo consulta/);
 assert.match(HISTORY_UI,/Detenida por validación/);

 const r1='11111111-1111-4111-8111-111111111111';
 const r2='22222222-2222-4222-8222-222222222222';
 const r3='33333333-3333-4333-8333-333333333333';
 const r4='44444444-4444-4444-8444-444444444444';
 const rows=[
  {run_id:r1,user_id:ownerA,created_at:'2026-12-20T00:00:00Z',updated_at:'2026-12-20T00:05:00Z',status:'NEEDS_ADJUSTMENT',engine_version:'MULTIPLAN_SHADOW_PIPELINE_V1',retrieval_version:'PLAN_RUN_PREFLIGHT_V1',input_json:{grados:[1,2,3,4,5,6]},validator_json:{r5_terminal_outcome:{schema_version:'R5-TERMINAL-OUTCOME-V1',status:'NEEDS_ADJUSTMENT',reason:'R5_PIPELINE_PEDAGOGICAL_REJECTED',stage:'PROJECT_BLUEPRINT',revision:40}}},
  {run_id:r2,user_id:ownerA,created_at:'2026-12-20T00:00:00Z',updated_at:'2026-12-20T00:05:00Z',status:'GENERATING',engine_version:'MULTIPLAN_SHADOW_PIPELINE_V1',retrieval_version:'PLAN_RUN_PREFLIGHT_V1',input_json:{grados:[1,2,3,4,5,6]},validator_json:null},
  {run_id:r3,user_id:ownerA,created_at:'2026-12-20T00:00:00Z',updated_at:'2026-12-20T00:05:00Z',status:'GENERATING',engine_version:'MULTIPLAN_SHADOW_PIPELINE_V1',retrieval_version:'PLAN_RUN_PREFLIGHT_V1',input_json:{grados:[1,2,3,4,5,6]},validator_json:null},
  {run_id:r4,user_id:ownerA,created_at:'2026-12-20T00:00:00Z',updated_at:'2026-12-20T00:05:00Z',status:'GENERATING',engine_version:'MULTIPLAN_SHADOW_PIPELINE_V1',retrieval_version:'PLAN_RUN_PREFLIGHT_V1',input_json:{grados:[1,2,3,4,5,6]},validator_json:null},
 ];
 const summaries={
  [r2]:{available:false,state:'WINDOW_CLOSED',revision:40,last_confirmed_stage:'PROJECT_COMPOSITION',completed_stage_count:1},
  [r3]:{available:false,state:'VERSION_INCOMPATIBLE',revision:40,last_confirmed_stage:'PROJECT_COMPOSITION',completed_stage_count:1},
  [r4]:{available:false,state:'INTEGRITY_BLOCKED',revision:40,last_confirmed_stage:'PROJECT_COMPOSITION',failed_stage:'PROJECT_BLUEPRINT'},
 };
 const base=helpers();
 const handlers=createCanonicalHistoryHandlers({
  env,
  fetchImpl:async(url)=>{
   const u=new URL(String(url));
   if(u.pathname==='/auth/v1/user')return Response.json({id:ownerA,aud:'authenticated'});
   if(u.pathname==='/rest/v1/plan_runs')return Response.json(rows);
   throw Error('UNEXPECTED:'+u.pathname);
  },
  bearer:base.bearer,
  json:base.json,
  readRecoverySummary:async({run_id})=>{
   assert.notEqual(run_id,r1,'terminal runs must skip recovery summary probing');
   return summaries[run_id];
  },
 });
 const out=response();
 await handlers.list({headers:{authorization:'Bearer synthetic-teacher-jwt'}},out.res);
 assert.equal(out.read().status,200);
 const byId=new Map(out.read().body.items.map(it=>[it.run_id,it]));
 assert.equal(byId.get(r1).status,'NEEDS_ADJUSTMENT');
 assert.equal(byId.get(r1).terminal_stage,'PROJECT_BLUEPRINT');
 assert.equal(byId.get(r1).terminal_revision,40);
 assert.equal(byId.get(r2).status,'R5_WINDOW_CLOSED');
 assert.equal(byId.get(r2).recovery_available,false);
 assert.equal(byId.get(r2).recovery_revision,40);
 assert.equal(byId.get(r2).last_confirmed_stage,'PROJECT_COMPOSITION');
 assert.equal(byId.get(r3).status,'R5_VERSION_INCOMPATIBLE');
 assert.equal(byId.get(r3).recovery_revision,40);
 assert.equal(byId.get(r4).status,'R5_RECOVERY_BLOCKED');
 assert.equal(byId.get(r4).failed_stage,'PROJECT_BLUEPRINT');
});

test('lost terminal ACK is reconciled through owner-bound read; repeated RESUME never replays the rejection',async()=>{
 let terminal=null,calls=0,writes=0;
 const handler=createUnifiedPreviewServerRoute({
  env,...helpers(),planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),
  fetchImpl:async(url,opts)=>{
   const u=new URL(url);
   if(u.origin!==LAB)throw Error('NON_LAB_EGRESS');
   if(u.pathname==='/rest/v1/plan_runs'){
    assert.match(u.searchParams.get('select'),/terminal:validator_json->r5_terminal_outcome/);
    return Response.json([{run_id:runId,user_id:ownerA,status:terminal?'REVISAR':'GENERATING',terminal}]);
   }
   if(u.pathname==='/functions/v1/persist-final-plan-snapshot-v1'){
    const payload=JSON.parse(opts.body);
    assert.equal(payload.action,'record_terminal_outcome');
    assert.equal(payload.revision,38);
    writes++;
    terminal={schema_version:'R5-TERMINAL-OUTCOME-V1',status:payload.terminal_status,reason:payload.terminal_reason};
    throw Error('SYNTHETIC_ACK_LOSS');
   }
   return ownerFetch(url,opts);
  },
  r5Resumer:async()=>{calls++;return {status:'BLOCKED',reason:'PIPELINE_PEDAGOGICAL_REJECTED',terminal:true,stage:'SESSION_REPAIR',revision:38,diagnosticCode:'R5_SESSION_SGD_014_REJECTED'};},
  snapshotPersister:async()=>assert.fail('no snapshot on rejection')
 });
 for(const expected of ['R5_TERMINAL_WRITE_UNCONFIRMED','R5_PIPELINE_PEDAGOGICAL_REJECTED']){
  const out=response();
  await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);
  assert.equal(out.read().body.code,expected);
  assert.equal(out.read().body.plan,null);
 }
 assert.equal(calls,1);assert.equal(writes,1);
});

for(const terminal of [true,false])test('unverifiable session review persists FAILED only with complete receipts, terminal='+terminal,async()=>{
 const records=[];let snapshots=0;
 const handler=createUnifiedPreviewServerRoute({env,...helpers(),fetchImpl:ownerFetch,
  planRunPreflight:async()=>({mode:'RESUME',owner:ownerA,run_id:runId}),
  r5Resumer:async()=>terminal?{status:'BLOCKED',reason:'SESSION_REVIEW_UNVERIFIABLE',terminal:true,diagnosticCode:'R5_REVIEW_WORKED_UNVERIFIABLE',stage:'SESSION_REVIEW',revision:64}:{status:'BLOCKED',reason:'SESSION_REVIEW_INCOMPLETE'},
  terminalOutcomeRecorder:async(_auth,o)=>{records.push(o);return {status:'RECORDED'};},
  snapshotPersister:async()=>{snapshots++;}});
 const out=response();await handler(request({plan_run_mode:'RESUME',run_id:runId},runId),out.res);
 assert.equal(out.read().status,409);assert.equal(out.read().body.code,terminal?'R5_REVIEW_UNVERIFIABLE':'R5_RECOVERY_PENDING_EVIDENCE');
 assert.equal(out.read().body.plan,null);assert.equal(snapshots,0);
 assert.deepEqual(records,terminal?[{run_id:runId,terminal_status:'FAILED',terminal_reason:'R5_REVIEW_WORKED_UNVERIFIABLE',stage:'SESSION_REVIEW',revision:64}]:[]);
});
