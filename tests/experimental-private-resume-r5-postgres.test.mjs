// Real local PostgreSQL 17.12 integration. Synthetic Auth/provider only; never remote.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import postgres from '../artifacts/preflight-tools/deno-cache/npm/registry.npmjs.org/postgres/3.4.3/src/index.js';
import {hash} from '../shadow/project-blueprint-v1/contracts.mjs';
import {generateShadow} from '../shadow/project-blueprint-v1/shadow.mjs';
import {buildProjectCandidatePool} from '../shadow/project-composition-v1/candidate-pool.mjs';
import {compileProjectCompositionProposal} from '../shadow/project-composition-v1/proposal.mjs';
import {createSplitCriticalReview} from '../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {criticalClaimsGate,buildCriticalClaimsReviewRequest} from '../shadow/pipeline-v1/critical-audit.mjs';
import {runShadowPipeline} from '../shadow/pipeline-v1/pipeline.mjs';
import {createExperimentalPrivateResumer} from '../shadow/pipeline-v1/experimental-private-resume.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle} from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createSyntheticR5LocalOwnershipBoundary,createR5PrivateLocalTransport} from '../shadow/pipeline-v1/r5-private-local-transport.mjs';
import {createR5PrivateBundleTransport} from '../shadow/pipeline-v1/r5-private-bundle-transport.mjs';
import {R5_LAB_SUPABASE_URL} from '../shadow/pipeline-v1/r5-attempt-initialization.mjs';
import {planRunRequestHash,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {verifyR5CoordinatorRequest} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {fixture,blueprintReview,criticalReview,sessionReview} from './fixtures/stage-recovery-synthetic.mjs';
import {listenConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
import {R5_ATTEMPT_INITIALIZATION_FLAG,R5_ATTEMPT_INITIALIZATION_PATH} from '../lib/consolidation-r1/r5-attempt-initialization-route.mjs';

const enabled=process.env.MULTIPLAN_STAGE7_R5_INTEGRATION_PG==='1';
const PORT=55449,DB='stage7_r5_security_v2_final',HOST='127.0.0.1',
 A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 SQL='postgres://postgres@127.0.0.1:55449/stage7_r5_security_v2_final',
 BOOT='postgres://stage7_bootstrap@127.0.0.1:55449/stage7_r5_security_v2_final';
const pgReady=()=>postgres(SQL,{max:1,prepare:false,idle_timeout:2});
const localUrl=login=>`postgres://${login}@${HOST}:${PORT}/${DB}`;
async function quiet(fn){const old=console.error;console.error=()=>{};try{return await fn();}finally{console.error=old;}}

async function setup(planInput=null){
 const admin=postgres(BOOT,{max:1,prepare:false,idle_timeout:2}),loginA=`s7_auth_a_${randomUUID().replaceAll('-','')}`,loginB=`s7_auth_b_${randomUUID().replaceAll('-','')}`;
 const runA=randomUUID(),runB=randomUUID(),attempt=randomUUID(),kid=`r5-local-${randomUUID()}`;
 const key=randomBytes(32),sha=x=>createHash('sha256').update(x).digest('hex');let assertionKey,priorActiveKids=[];
 const authUsers=await admin`select id::text from auth.users where id in (${A}::uuid,${B}::uuid)`;
 assert.equal(authUsers.length,2,'synthetic Auth fixture users must already exist');
 try{
  await admin.unsafe(`CREATE ROLE ${loginA} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT NOBYPASSRLS`);
  await admin.unsafe(`CREATE ROLE ${loginB} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT NOBYPASSRLS`);
  await admin.unsafe(`GRANT authenticated TO ${loginA} WITH ADMIN FALSE, INHERIT FALSE, SET TRUE`);
  await admin.unsafe(`GRANT authenticated TO ${loginB} WITH ADMIN FALSE, INHERIT FALSE, SET TRUE`);
  for(const [id,owner,input] of [[runA,A,planInput??{synthetic_stage7:true}],[runB,B,{synthetic_stage7:true}]])await admin`insert into public.plan_runs(run_id,user_id,input_json,request_hash,engine_version,retrieval_version) values(${id}::uuid,${owner}::uuid,${JSON.stringify(input)}::jsonb,${id===runA&&planInput?await planRunRequestHash(input):sha(id)},${PLAN_RUN_ENGINE},${PLAN_RUN_PREFLIGHT_VERSION})`;
  const bootstrap=postgres(BOOT,{max:1,prepare:false,idle_timeout:2});
  try{
  // Clean up only synthetic assertion keys from interrupted prior executions;
  // the immutable pipeline artifacts themselves are deliberately retained.
  await bootstrap`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=false where key_id like 'r5-local-%'`;
  await bootstrap`delete from multiplan_recovery_isolated.r5_identity_assertion_keys where key_id like 'r5-local-%'`;
  await bootstrap`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=true where key_id='local-ephemeral-r5-v1'`;
  priorActiveKids=(await bootstrap`select key_id from multiplan_recovery_isolated.r5_identity_assertion_keys where active`).map(x=>x.key_id);
   await bootstrap`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=false where active`;
   await bootstrap`insert into multiplan_recovery_isolated.r5_identity_assertion_keys(key_id,hmac_secret,active) values(${kid},${key},true)`;
   assertionKey=key.toString('base64url');
  }finally{await bootstrap.end({timeout:2});}
 }finally{await admin.end({timeout:2});}
 // JWT-shaped opaque fixtures satisfy the private HTTP boundary. The local
 // Auth fixture alone maps them to synthetic actors; they are not valid JWTs.
 const tokenA='Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhLXRlc3QiLCJhdWQiOiJhdXRoZW50aWNhdGVkIn0.synthetic-signature-not-valid-outside-test';
 const tokenB='Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJiLXRlc3QiLCJhdWQiOiJhdXRoZW50aWNhdGVkIn0.synthetic-signature-not-valid-outside-test';
 const tokens=new Map([[tokenA,A],[tokenB,B]]);
 const logins=new Map([[A,localUrl(loginA)],[B,localUrl(loginB)]]);
 const boundary=createSyntheticR5LocalOwnershipBoundary({postgres,loginUrls:logins,tokenActors:tokens});
 const env={get:name=>name==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?kid:name==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?assertionKey:undefined};
 const clients=[];
 const makeTransport=(profile,identity,attempt_id,assertionNonce)=>{
  const t=createR5PrivateLocalTransport({postgres,url:localUrl(profile==='canonical'?'multiplan_stage7_isolated_login':'multiplan_stage7_checkpoint_login'),profile,identity,attempt_id,env,labOnly:true,assertionNonce});clients.push(t);return t;
 };
 async function cleanup(){
  for(const c of clients.splice(0))try{await c.close();}catch{}
  const db=postgres(BOOT,{max:1,prepare:false,idle_timeout:2});try{
   // R5 canonical contexts and checkpoints are immutable by design. Keep
   // synthetic evidence in the disposable database rather than bypassing its
   // immutability triggers during cleanup.
   await db`delete from multiplan_recovery_isolated.r5_identity_assertion_keys where key_id=${kid}`;
   if(priorActiveKids.length)await db`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=true where key_id=any(${priorActiveKids}::text[])`;
   await db.unsafe(`REVOKE authenticated FROM ${loginA},${loginB}`);
   await db.unsafe(`DROP ROLE ${loginA}`);await db.unsafe(`DROP ROLE ${loginB}`);
  }finally{await db.end({timeout:3});}
 }
 return {runA,runB,attempt,boundary,env,makeTransport,cleanup,tokens,tokenA,tokenB,loginA:localUrl(loginA),loginB:localUrl(loginB),assertionKey,kid};
}

function productionRequestFromSources(src){
 const c=src.constraints;
 return {grados:[...c.grades],pdas:src.curriculum.pdas.map(p=>({pda_id:p.pda_id,grade:p.grade,field:'request hint only'})),contexto:c.original_context,situacion_problema:c.original_problem,sesiones:c.requested_sessions,minutos:c.minutes_per_session,methodology_selection:src.methodology.selected_id,explicit_ltg_selections:structuredClone(c.explicit_ltg_selections),teacher_constraints:{students_by_grade:structuredClone(c.students_by_grade),reading_profile:c.reading_profile,writing_profile:c.writing_profile,autonomy_profile:c.autonomy_profile,connectivity:c.connectivity,available_resources:[...c.available_resources],supports:[...c.supports],teacher_explicit_constraints:[...c.teacher_explicit_constraints]}};
}

function runDenoPostgresHttp({s,versions,codeVersion}){
 const deno=process.env.MULTIPLAN_DENO_EXE??'C:\\Users\\Sanchez O\\AppData\\Local\\Microsoft\\WinGet\\Packages\\DenoLand.Deno_Microsoft.Winget.Source_8wekyb3d8bbwe\\deno.exe';
 const workerDir=resolve('supabase/functions/multiplan-stage7-worker-canonical-r5-lab');
 const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:process.env.USERPROFILE,LOCALAPPDATA:process.env.LOCALAPPDATA,APPDATA:process.env.APPDATA,DENO_DIR:process.env.DENO_DIR,DENO_TLS_CA_STORE:'system,mozilla',R5_DENO_CANONICAL_DB_URL:localUrl('multiplan_stage7_isolated_login'),R5_DENO_RLS_A_URL:s.loginA,R5_DENO_RLS_B_URL:s.loginB,
  R5_DENO_OWNER_A:A,R5_DENO_OWNER_B:B,R5_DENO_RUN_ID:s.runA,R5_DENO_RUN_B:s.runB,R5_DENO_ATTEMPT_ID:s.attempt,
  R5_DENO_TOKEN_A:s.tokenA,R5_DENO_TOKEN_B:s.tokenB,R5_DENO_ASSERTION_KID:s.kid,R5_DENO_ASSERTION_KEY_B64:s.assertionKey,
  R5_DENO_COORDINATOR_KEY_B64:randomBytes(32).toString('base64url'),R5_DENO_VERSIONS_JSON:JSON.stringify(versions),R5_DENO_CODE_VERSION:codeVersion};
 const args=['test','--no-prompt','--config',`${workerDir}/deno.json`,'--node-modules-dir=auto','--frozen','--lock',`${workerDir}/deno.lock`,'--allow-env','--allow-net=127.0.0.1','tests/stage7-r5-private-bundle-postgres-deno.test.ts'];
 const result=spawnSync(deno,args,{cwd:process.cwd(),env,encoding:'utf8',windowsHide:true,maxBuffer:2_000_000});
 assert.equal(result.error,undefined,`Deno HTTP/PostgreSQL subprocess could not start: ${result.error?.code??'UNKNOWN'}`);
 assert.equal(result.status,0,`Deno HTTP/PostgreSQL test failed (${result.status}):\n${result.stdout}\n${result.stderr}`);
 return (result.stdout??'').trim();
}

function makeDrivers(f,counts,{criticalFail=false,unknownWorked=false,lostAckHook}={}){
 const resultJournal=new Map();
 const critical=createSplitCriticalReview({endpoint:'https://offline.invalid/r5-local',token:'synthetic-provider-token-only-'.repeat(2),identity:'r5-local-synthetic',minIntervalMs:0,pollIntervalMs:0,maxPolls:1,sleep:async()=>{},fetchImpl:async(_url,options)=>{
  const body=JSON.parse(options.body);
  if(body.task==='EVIDENCE_READ'){
   counts.polls++;
   if(unknownWorked&&body.request_id.startsWith('sessiongraph-review-worked-'))throw TypeError('synthetic network loss');
   return resultJournal.has(body.request_id)?Response.json(resultJournal.get(body.request_id)):Response.json({status:'PENDING'},{status:202});
  }
  counts.critical[body.prompt.review_focus]++;
  const focus=body.prompt.review_focus;
  const request={input_hash:body.input_hash,claims:{worked:[],methodology_links:[],functional_links:[],...body.prompt.claims}};
  const audit=criticalReview({request}),key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[focus];
  if(criticalFail&&focus==='WORKED')audit.worked_audits=audit.worked_audits.map(row=>({...row,status:'FAIL',reason:'Synthetic negative gate fixture'}));
  if(unknownWorked&&focus==='WORKED')return Response.json({request_id:body.request_id},{status:202});
  resultJournal.set(body.request_id,{http_status:200,body:{output:{input_hash:body.input_hash,[key]:audit[key]}}});
  return Response.json({request_id:body.request_id},{status:202});
 }}).sessionCriticalReview;
 const drivers={
  projectCompositionProvider:async()=>{counts.stages.PROJECT_COMPOSITION++;return {composition:compileProjectCompositionProposal(f.composition,f.src,buildProjectCandidatePool(f.src))};},
  blueprintRunner:async(sources,{blueprintOptions})=>{counts.stages.PROJECT_BLUEPRINT++;return generateShadow(sources,{...blueprintOptions,constructionPlan:f.plan,authoringCompact:true},async(task,input)=>{counts.blueprintTasks++;return {output:task==='REVIEW'?blueprintReview(input):f.compact,telemetry:{}};});},
  sessionAuthor:async()=>{counts.stages.SESSION_AUTHORING++;return {proposal:f.proposal};},
  sessionReview:async ctx=>{counts.stages.SESSION_REVIEW++;return {semantic:sessionReview(ctx),provider:{request_id:'r5-synthetic-sgs'}};},
  sessionCriticalReview:critical
 };
 const protocol={prepare:async({stage,invoke})=>({request_id:`r5-stage-${randomUUID()}`,invoke:async()=>{counts.mockStagesSent++;return invoke();}}),recover:async()=>{throw Error('UNEXPECTED_STAGE_REDISPATCH');}};
 return {drivers,protocol,resultJournal};
}

test('R5 signed private transport + existing experimental-private-resume recover an integral pipeline on PostgreSQL 17.12',{skip:!enabled,timeout:300000},async t=>{
 const sourceSeed=fixture(),teacherRequest=productionRequestFromSources(sourceSeed.src),s=await setup(teacherRequest);t.after(async()=>s.cleanup());
 assert.equal(await (async()=>{const db=pgReady();try{return (await db`select current_setting('server_version') as v`)[0].v;}finally{await db.end({timeout:2});}})(),'17.12');
 const identity=await s.boundary.verify({authorization:s.tokenA,run_id:s.runA});
 await assert.rejects(s.boundary.verify({authorization:s.tokenB,run_id:s.runA}),/R5_LOCAL_RLS_OWNERSHIP_DENIED/);
 const identityB=await s.boundary.verify({authorization:s.tokenB,run_id:s.runB});
 const crossTenantTransport=s.makeTransport('canonical',identityB,s.attempt);
 await assert.rejects(crossTenantTransport(`SELECT json_build_object('lab_result',multiplan_recovery.read_bundle('${s.runA}','${s.attempt}'));`),e=>['42501','P0001'].includes(e.code));
 await crossTenantTransport.close();
 // GUC claims are caller-settable and therefore insufficient without the
 // transaction-bound HMAC assertion verified by PostgreSQL.
 const rawSqlLogin=postgres(localUrl('multiplan_stage7_isolated_login'),{max:1,prepare:false,ssl:false});
 try{await assert.rejects(rawSqlLogin.begin(async tx=>{
  await tx.unsafe('SET LOCAL ROLE multiplan_recovery_canonical_executor');
  await tx`select set_config('request.jwt.claim.sub',${A},true),set_config('request.jwt.claims',${JSON.stringify({sub:A,role:'authenticated'})},true)`;
  return tx`select multiplan_recovery_isolated.read_bundle(${s.runA}::uuid,${s.attempt}::uuid)`;
 }),e=>['42501','P0001'].includes(e.code));}finally{await rawSqlLogin.end({timeout:2});}
 const counts={stages:{PROJECT_COMPOSITION:0,PROJECT_BLUEPRINT:0,SESSION_AUTHORING:0,SESSION_REVIEW:0},blueprintTasks:0,mockStagesSent:0,critical:{WORKED:0,METHODOLOGY:0,FUNCTIONAL:0},polls:0};
 const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture_version:'R5_SYNTHETIC_PIPELINE_V1'},initializationRequestId=randomUUID(),initTransports=[];
 let syntheticFetchError=null;const sourceFetch=async(url,init)=>{
  syntheticFetchError='SOURCE_FETCH_ENTERED';
  const u=new URL(String(url));syntheticFetchError='SOURCE_FETCH_URL_PARSED';
  const authorization=init?.headers?.authorization;syntheticFetchError='SOURCE_FETCH_AUTH_PARSED';
  if(!authorization){syntheticFetchError='SYNTHETIC_AUTH_REQUIRED';throw Error('SYNTHETIC_AUTH_REQUIRED');}
  if(u.pathname.endsWith('/rest/v1/plan_runs')){
   syntheticFetchError='PLAN_RUN_ROUTE';
   const actor=authorization===s.tokenA?A:authorization===s.tokenB?B:null,login=actor===A?s.loginA:actor===B?s.loginB:null;if(!actor||!login){syntheticFetchError='SYNTHETIC_AUTH_INVALID';throw Error('SYNTHETIC_AUTH_INVALID');}
   const db=postgres(login,{max:1,prepare:false,idle_timeout:2});let rows;
   try{rows=await db.begin(async tx=>{await tx.unsafe('SET LOCAL ROLE authenticated');await tx`select set_config('request.jwt.claim.sub',${actor},true),set_config('request.jwt.claims',${JSON.stringify({sub:actor,role:'authenticated'})},true)`;return tx`select run_id::text,user_id::text,input_json,request_hash,engine_version,retrieval_version from public.plan_runs where run_id=${u.searchParams.get('run_id')?.replace(/^eq\./,'')}::uuid and user_id=${u.searchParams.get('user_id')?.replace(/^eq\./,'')}::uuid`;});}
   catch(error){syntheticFetchError=error?.code??error?.name??'LOCAL_SQL_ERROR';throw error;}
   finally{await db.end({timeout:2});}
   syntheticFetchError=`PLAN_RUN_QUERY_ROWS_${rows.length}`;
   assert.equal(rows.length,1,'authenticated RLS query must read the owned plan_run');
   // The PostgreSQL driver returns JSONB as text; PostgREST serializes that
   // same column as a JSON value. Match the Data API contract in this mock.
   const restRows=rows.map(row=>({...row,input_json:typeof row.input_json==='string'?JSON.parse(row.input_json):row.input_json}));
   assert.equal(typeof restRows[0].input_json,'object','local test fixture must emulate PostgREST JSONB decoding');
   return Response.json(restRows);
  }
  if(u.pathname.endsWith('/rest/v1/pda'))return Response.json(sourceSeed.src.curriculum.pdas.map(p=>({...p,active:true})));
  if(u.pathname.endsWith('/rest/v1/project_pda'))return Response.json([]);
  syntheticFetchError='UNEXPECTED_SYNTHETIC_CURRICULUM_URL';throw Error('UNEXPECTED_SYNTHETIC_CURRICULUM_URL');
 };
 const r5InitializationDependencies={ownershipBoundary:s.boundary,publishableKey:'sb_publishable_stage7_local_fixture',supabaseUrl:R5_LAB_SUPABASE_URL,fetchImpl:sourceFetch,versions,pipelineOptions:{providerOperations:true,maxSessionRepairs:0},
  canonicalStoreFactory:async({authorization,run_id,attempt_id})=>{const verified=await s.boundary.verify({authorization,run_id}),transport=s.makeTransport('canonical',verified,attempt_id);initTransports.push(transport);return createLabPostgresCanonicalContext({transport,runId:run_id,attemptId:attempt_id,labOnly:true,initialize:true});},
  // The provisioned checkpoint executor intentionally has no release RPC.
  // Let this one-shot initialization lease expire before a distinct coordinator
  // acquires a fresh fencing token; do not widen its SQL allowlist.
  checkpointStoreFactory:async({authorization,run_id,attempt_id,resume})=>{const verified=await s.boundary.verify({authorization,run_id}),transport=s.makeTransport('checkpoint',verified,attempt_id);initTransports.push(transport);return createLabPostgresReviewCheckpoint({transport,runId:run_id,attemptId:attempt_id,resume,leaseSeconds:1,labOnly:true,stageMode:true,leaseMode:'bounded'});},
  readExistingBundle:async({authorization,run_id,attempt_id})=>{const verified=await s.boundary.verify({authorization,run_id}),check=s.makeTransport('checkpoint',verified,attempt_id);let meta;try{meta=await check(`SELECT json_build_object('lab_result',multiplan_recovery_isolated.read_stage_attempt('${run_id}'::uuid,'${attempt_id}'::uuid));`);}finally{await check.close();}if(!meta)return null;const transport=s.makeTransport('canonical',verified,attempt_id);try{return (await readLabPostgresRecoveryBundle({transport,runId:run_id,attemptId:attempt_id,labOnly:true})).source_bundle;}finally{await transport.close();}}
 };
 // Exercise the same listener/startup composition used by server-consolidation-r1.mjs;
 // server.mjs constructs the initializer from server-owned dependencies.
 const initializationServer=listenConsolidatedServer({env:{PORT:'0',[R5_ATTEMPT_INITIALIZATION_FLAG]:'1'},fetchImpl:sourceFetch,r5InitializationDependencies});
 await new Promise(resolve=>initializationServer.once('listening',resolve));
 t.after(()=>new Promise((resolve,reject)=>initializationServer.close(error=>error?reject(error):resolve())));
 const initializationUrl=`http://127.0.0.1:${initializationServer.address().port}${R5_ATTEMPT_INITIALIZATION_PATH}`;
 const initHttp=async(authorization,extra={})=>fetch(initializationUrl,{method:'POST',headers:{'content-type':'application/json',authorization},body:JSON.stringify({run_id:s.runA,request_id:initializationRequestId,...extra})});
 let createdResponse,createdReceipt;try{createdResponse=await initHttp(s.tokenA);createdReceipt=await createdResponse.json();}catch(error){const code=error?.code??(/^[A-Z][A-Z0-9_]{1,95}$/.test(error?.message??'')?error.message:error?.name??'UNCLASSIFIED');throw Error(`${code}; local_fetch=${syntheticFetchError??'none'}`);}
 assert.equal(createdResponse.status,201);assert.equal(createdReceipt.status,'CREATED');assert.equal(createdReceipt.provider_operation_count,0);assert.equal(createdReceipt.revision,1);
 assert.equal('private_bundle' in createdReceipt,false);assert.equal('sources' in createdReceipt,false);
 const duplicateResponse=await initHttp(s.tokenA),duplicateInitialization=await duplicateResponse.json();
 assert.equal(duplicateResponse.status,200);assert.equal(duplicateInitialization.status,'EXISTING');assert.equal(duplicateInitialization.attempt_id,createdReceipt.attempt_id);assert.equal(duplicateInitialization.revision,createdReceipt.revision);
 const crossOwnerResponse=await initHttp(s.tokenB),crossOwnerBody=await crossOwnerResponse.json();
 assert.equal(crossOwnerResponse.status,404);assert.equal(crossOwnerBody.code,'R5_LOCAL_RLS_OWNERSHIP_DENIED');
 const initialized=createdReceipt;
 s.attempt=initialized.attempt_id;for(const transport of initTransports)await transport.close();
 const initialReadIdentity=await s.boundary.verify({authorization:s.tokenA,run_id:s.runA}),initialReadTransport=s.makeTransport('canonical',initialReadIdentity,s.attempt);
 const initialBundle=await readLabPostgresRecoveryBundle({transport:initialReadTransport,runId:s.runA,attemptId:s.attempt,labOnly:true});await initialReadTransport.close();
 assert.equal(initialBundle.revision,1);assert.equal(initialBundle.operations.length,0);assert.equal(initialBundle.checkpoint.data.initialization.request_id,initializationRequestId);
 const recoveredSources=JSON.parse(initialBundle.source_bundle.canonical.payload).sources;assert.equal(hash(recoveredSources),initialized.sources_hash);
 const f=fixture(recoveredSources);
 await new Promise(resolve=>setTimeout(resolve,1200)); // Initializer lease expires; the next process gets a new fence.
 let dropAck=true;
 const firstCheckpointTransport=s.makeTransport('checkpoint',identity,s.attempt);
 const firstCanonicalTransport=s.makeTransport('canonical',identity,s.attempt);
 // Give the local HTTP/auth fixture work enough headroom before asserting a
 // concurrent worker is blocked. The lease behavior itself remains exercised
 // by acquire/fencing and is intentionally allowed to expire below.
 const leaseSeconds=15;
 const store=createLabPostgresReviewCheckpoint({transport:firstCheckpointTransport,runId:s.runA,attemptId:s.attempt,resume:true,leaseSeconds,labOnly:true,stageMode:true,leaseMode:'bounded',testHooks:{afterCommit(data){if(dropAck&&data.review_state?.data?.families?.WORKED?.status==='COMPLETED'){dropAck=false;throw Error('SYNTHETIC_ACK_LOST_AFTER_COMMIT');}}}});
 const canonicalStore=createLabPostgresCanonicalContext({transport:firstCanonicalTransport,runId:s.runA,attemptId:s.attempt,labOnly:true,initialize:false});
 const {drivers,protocol}=makeDrivers(f,counts);
 let initial,interruption;
 try{initial=await quiet(()=>runShadowPipeline({sources:f.src,drivers,options:{graphId:initialized.graph_id,maxSessionRepairs:0,stageRecovery:{labOnly:true,owner:A,run_id:s.runA,attempt_id:s.attempt,versions,store,protocol,providerOperations:true,canonicalContext:{store:canonicalStore,initialize:false}}}}));}
 catch(e){interruption=e;}
 assert.equal(interruption?.message,'SYNTHETIC_ACK_LOST_AFTER_COMMIT','the deliberately lost database ACK must interrupt after commit');
 await firstCheckpointTransport.close();
 await firstCanonicalTransport.close();
 const readIdentity=await s.boundary.verify({authorization:s.tokenA,run_id:s.runA});
 const readTransport=s.makeTransport('canonical',readIdentity,s.attempt);
 const bundle=await readLabPostgresRecoveryBundle({transport:readTransport,runId:s.runA,attemptId:s.attempt,labOnly:true});
 await readTransport.close();
 assert.equal(bundle.checkpoint.data.review_state.data.families.WORKED.status,'COMPLETED');
 assert.ok(bundle.checkpoint.data.review_state.data.families.WORKED.result_hash);
 assert.ok(bundle.revision>=1);assert.ok(bundle.operations.some(o=>o.request_id===bundle.checkpoint.data.review_state.data.families.WORKED.request_id));
 const denoHttpEvidence=runDenoPostgresHttp({s,versions,codeVersion:bundle.context.data.code_version});
 const countsAtInterrupt=structuredClone(counts);
 assert.deepEqual(countsAtInterrupt.stages,{PROJECT_COMPOSITION:1,PROJECT_BLUEPRINT:1,SESSION_AUTHORING:1,SESSION_REVIEW:1});
 assert.equal(countsAtInterrupt.critical.WORKED,1);assert.equal(countsAtInterrupt.critical.METHODOLOGY,0);assert.equal(countsAtInterrupt.critical.FUNCTIONAL,0);
 // New clients/store emulate a new process. The opaque auth fixture and local
 // RLS check mint the identity; neither run owner nor payload comes from HTTP.
 const resumeTransports=[];let privateBundleCalls=0,privateFetchError;
 const coordinatorKey=randomBytes(32).toString('base64url');
 const privateBundleTransport=createR5PrivateBundleTransport({coordinatorKey,fetchImpl:async(url,init)=>{try{
  assert.equal(url,'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/multiplan-stage7-worker-canonical-r5-lab');
  const request=new Request(url,init),raw=await request.clone().text(),auth=request.headers.get('authorization');
  const coordinatorProof=await verifyR5CoordinatorRequest({request,rawBody:raw,key:coordinatorKey});assert.ok(coordinatorProof?.nonce);
  const input=JSON.parse(raw);assert.equal(input.operation,'read_bundle');assert.equal(input.delivery,'coordinator');assert.equal(input.run_id,s.runA);assert.equal(input.attempt_id,s.attempt);
  const verifiedIdentity=await s.boundary.verify({authorization:auth,run_id:input.run_id});
  const canonicalRpc=s.makeTransport('canonical',verifiedIdentity,input.attempt_id,coordinatorProof.nonce);
  try{
   const full=await canonicalRpc(`SELECT json_build_object('lab_result',multiplan_recovery_isolated.read_bundle('${input.run_id}','${input.attempt_id}'));`);
   assert.equal(full.bundle_version,'RECOVERY_BUNDLE_V1');assert.equal(full.run_id,input.run_id);assert.equal(full.attempt_id,input.attempt_id);assert.ok(Array.isArray(full.operations));
   privateBundleCalls++;
   return Response.json({code:'LAB_PRIVATE_BUNDLE',private_bundle:full},{headers:{'cache-control':'no-store'}});
  }finally{await canonicalRpc.close();}
 }catch(error){privateFetchError=String(error?.message??'unknown');throw error;}}});
 const openPrivateScope=async identityScope=>{
  const checkpointTransport=s.makeTransport('checkpoint',identityScope,s.attempt);
  resumeTransports.push(checkpointTransport);
  const resumeStore=createLabPostgresReviewCheckpoint({transport:checkpointTransport,runId:s.runA,attemptId:s.attempt,resume:true,leaseSeconds,labOnly:true,stageMode:true,leaseMode:'bounded'});
  const mock=makeDrivers(f,counts);
  return {transport:checkpointTransport,store:resumeStore,drivers:mock.drivers,protocol:mock.protocol,readDurableResult:async()=>null,readBundle:scope=>privateBundleTransport.readBundle(scope)};
 };
 const diagnostics=[];
 const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary:s.boundary,openPrivateScope,versions,executionOptions:{maxSessionRepairs:0},diagnostic:x=>diagnostics.push(x.detail??x.code)});
 const recoveryRequest={authorization:s.tokenA,run_id:s.runA,attempt_id:s.attempt};
 const beforeCrossTenant=structuredClone(counts);
 const crossTenant=await quiet(()=>resume({...recoveryRequest,authorization:s.tokenB}));
 assert.equal(crossTenant.status,'BLOCKED');assert.equal(crossTenant.reason,'AUTHORIZATION_FAILED');
 assert.deepEqual(counts,beforeCrossTenant,'cross-tenant rejection must not open transports or call providers');
 const busy=await quiet(()=>resume(recoveryRequest));
 assert.equal(busy.status,'BLOCKED');assert.equal(diagnostics.at(-1),'RECOVERY_BUSY',`an unexpired lease must block a competing worker; diagnostic=${diagnostics.at(-1)} transport=${privateFetchError}`);
 assert.equal(privateBundleCalls,1,'the authenticated busy attempt may read one immutable bundle before the lease check');
 assert.equal(counts.mockStagesSent,countsAtInterrupt.mockStagesSent,'busy recovery must not dispatch providers');
 await new Promise(resolve=>setTimeout(resolve,(leaseSeconds+0.5)*1000));
 const resumed=await quiet(()=>resume(recoveryRequest));
 for(const transport of resumeTransports)await transport.close();
 assert.equal(resumed.status,'LOCAL_READY',`${JSON.stringify(resumed)} diagnostic=${diagnostics.join(',')}`);
 assert.equal(resumed.result.status,'READY_FOR_TEACHER');
 assert.equal(privateBundleCalls,2,'one private bundle read for the blocked competitor and one for the successful resume');
 assert.equal(resumed.result.session_gate.status,'PASS');assert.equal(resumed.result.session_critical_gate.status,'PASS');
 assert.ok(resumed.result.session_graph?.sessions?.length);
 assert.deepEqual(counts.stages,countsAtInterrupt.stages,'completed upstream stage providers must not repeat');
 assert.equal(counts.blueprintTasks,countsAtInterrupt.blueprintTasks);
 assert.equal(counts.critical.WORKED,1,'completed WORKED review must reuse the exact request/result');
 assert.equal(counts.critical.METHODOLOGY,1);assert.equal(counts.critical.FUNCTIONAL,1);
 assert.equal(counts.mockStagesSent,countsAtInterrupt.mockStagesSent,'completed stage calls must not repeat');
 const finalIdentity=await s.boundary.verify({authorization:s.tokenA,run_id:s.runA});
 const finalTransport=s.makeTransport('canonical',finalIdentity,s.attempt);
 const finalBundle=await readLabPostgresRecoveryBundle({transport:finalTransport,runId:s.runA,attemptId:s.attempt,labOnly:true});
 await finalTransport.close();
 assert.ok(finalBundle.checkpoint.data.final?.artifact);
 assert.equal(finalBundle.checkpoint.data.final.validation,'VALID');
 assert.equal(hash(finalBundle.checkpoint.data.final.artifact),finalBundle.checkpoint.data.final.output_hash);
 assert.equal(finalBundle.checkpoint.data.graph_id,bundle.checkpoint.data.graph_id);
 assert.equal(finalBundle.checkpoint.data.review_state.data.families.WORKED.request_id,bundle.checkpoint.data.review_state.data.families.WORKED.request_id);
 assert.equal(finalBundle.checkpoint.data.review_state.data.families.WORKED.status,'COMPLETED');
 assert.equal(new Set(finalBundle.operations.map(o=>o.request_id)).size,finalBundle.operations.length,'durable request_id reservations are unique');
 assert.ok(finalBundle.operations.every(o=>o.attempt_id===s.attempt&&o.code_version===finalBundle.context.data.code_version));
 // Two independent pooler-style clients race the same signed assertion nonce.
 // The V2 SQL unique JTI ledger must let one transaction commit and reject the
 // competing replay; this is a real PostgreSQL concurrency check, not a mock.
 const sharedNonce=randomUUID(),nonceTransportA=s.makeTransport('canonical',finalIdentity,s.attempt,sharedNonce),nonceTransportB=s.makeTransport('canonical',finalIdentity,s.attempt,sharedNonce),nonceSql=`SELECT json_build_object('lab_result',multiplan_recovery_isolated.read_bundle('${s.runA}','${s.attempt}'));`;
 const nonceRace=await Promise.allSettled([nonceTransportA(nonceSql),nonceTransportB(nonceSql)]);
 await Promise.all([nonceTransportA.close(),nonceTransportB.close()]);
 assert.equal(nonceRace.filter(x=>x.status==='fulfilled').length,1,'one concurrent transaction may consume the nonce');
 assert.equal(nonceRace.filter(x=>x.status==='rejected').length,1,'the concurrent replay must be rejected by PostgreSQL');
 const gateInput={...f.src,blueprint:resumed.result.blueprint,approval:resumed.result.blueprint_approval,graph:resumed.result.session_graph};
 const negativeRequest=buildCriticalClaimsReviewRequest(gateInput),negativeAudit=criticalReview({request:negativeRequest});
 negativeAudit.worked_audits=negativeAudit.worked_audits.map((row,index)=>({...row,status:'FAIL',reason:'Synthetic negative gate fixture',component_checks:row.component_checks.map((check,checkIndex)=>index===0&&checkIndex===0?{...check,satisfied:false,exact_quote:''}:check)}));
 const negativeGate=criticalClaimsGate(gateInput,negativeAudit);
 assert.equal(negativeGate.status,'FAIL','the real critical gate must reject a failing reviewer result');
 t.diagnostic(`pg=17.12 revision=${bundle.revision}->${finalBundle.revision} context_sha=${bundle.context.digest} checkpoint_sha=${bundle.checkpoint.digest}->${finalBundle.checkpoint.digest} graph_sha=${hash(resumed.result.session_graph)} worked_request=${bundle.checkpoint.data.review_state.data.families.WORKED.request_id} completed_stage_calls=${JSON.stringify(counts.stages)} lease_competitor=BLOCKED/expired_reacquire=PASS worked_request_reused=true upstream_replays=0 unique_request_ids=${finalBundle.operations.length} mock_critical_calls=${JSON.stringify(counts.critical)} gates=${resumed.result.session_gate.status}/${resumed.result.session_critical_gate.status} negative_gate=${negativeGate.status} cross_tenant=DENIED unsigned_guc=DENIED nonce_concurrency=ONE_COMMIT_ONE_REPLAY_REJECTED deno_http_pg=PASS graph_id_preserved=true ${denoHttpEvidence.replaceAll(/[\r\n]+/g,' ')}`);
});
