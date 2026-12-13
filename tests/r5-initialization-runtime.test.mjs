import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {createR5InitializationRuntimeDependencies,pauseR5AfterFirstStage} from '../lib/consolidation-r1/r5-initialization-runtime.mjs';
import {createR5CheckpointPostgresTransport} from '../lib/consolidation-r1/r5-checkpoint-postgres-transport.mjs';
import {hash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';
import {sources} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {verifyR5CoordinatorRequest,R5_COORDINATOR_FUNCTION_PATH,R5_COORDINATOR_CHECKPOINT_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',run='11111111-1111-4111-8111-111111111111',attempt='22222222-2222-4222-8222-222222222222',request_id='33333333-3333-4333-8333-333333333333';
const pub='sb_publishable_local_only',coordKey=randomBytes(32).toString('base64url');
const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture_version:'R5_RUNTIME_FACTORY_TEST_V1'},code='a'.repeat(64);
const source=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:run}),owner,run_id:run,versions,code_version:code,sources:source,sources_hash:hash(source),source_bindings:sourceBinding(source)};
const env={MULTIPLAN_AUTH_LAB_ENABLED:'1',MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'1',SUPABASE_URL:'https://uttzuegoegquowakyfoh.supabase.co',SUPABASE_PUBLISHABLE_KEY:pub,SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:pub}),MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:coordKey,MULTIPLAN_STAGE7_R5_VERSIONS_JSON:JSON.stringify(versions)};

test('LAB interruption occurs only after the first valid stage commits and cannot pause its resume again',async()=>{
 const identity={owner,run_id:run}, windowState={owner_id:owner,initialization_id:run,starts_at:'2026-12-08T12:00:00Z',expires_at:'2026-12-08T12:08:00Z',pause_after_first_stage:true};
 const now=()=>Date.parse('2026-12-08T12:01:00Z');
 let saved={stages:{}},paused=0,revision=0;
 const store={exclusive:fn=>fn({get revision(){return revision;},read:async()=>({data:saved}),guard:async()=>{},write:async data=>{saved=structuredClone(data);revision++;}})};
 const wrap=(options={})=>pauseR5AfterFirstStage({store,windowState,identity,now,onPause(){paused++;},...options});
 const artifact={validated:true},stage={operation:'COMPLETED',validation:'VALID',artifact,output_hash:hash(artifact)};
 assert.equal(wrap({identity:{...identity,owner:'someone-else'}}),store);
 assert.equal(wrap({now:()=>Date.parse(windowState.expires_at)}),store);
 await assert.rejects(wrap().exclusive(async io=>{
  await io.read();
  await io.write({stages:{COMPOSITION:{...stage,output_hash:'corrupt'}}});
  assert.equal(paused,0);
  await io.write({stages:{COMPOSITION:stage}});
 }),/R5_ACCEPTANCE_CHECKPOINT_PAUSED/);
 assert.equal(revision,2);assert.deepEqual(saved.stages.COMPOSITION,stage);assert.equal(paused,1);
 await wrap().exclusive(async io=>{
  assert.equal(io.revision,2);
  assert.deepEqual((await io.read()).data.stages.COMPOSITION,stage);
  await io.write({stages:{...saved.stages,BLUEPRINT:stage}});
 });
 assert.equal(revision,3);assert.equal(paused,1);
});

test('R5 runtime factory remains absent while disabled or missing server configuration',()=>{
 assert.equal(createR5InitializationRuntimeDependencies({env:{...env,MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'0'}}),null);
 assert.equal(createR5InitializationRuntimeDependencies({env:{...env,MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:''}}),null);
 assert.equal(createR5InitializationRuntimeDependencies({env:{...env,MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY:'sb_publishable_DIFFERENT_LAB_KEY'}}),null);
 assert.equal(createR5InitializationRuntimeDependencies({env:{...env,MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'0',MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'0'}}),null);
});

test('R5 recovery runtime is constructed only for explicit LAB opt-in and complete restricted configuration',()=>{
 const recoveryEnv={...env,MULTIPLAN_AUTH_LAB_ENABLED:'1',MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'0',MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'1',MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:randomBytes(32).toString('base64url'),MULTIPLAN_STAGE7_CHECKPOINT_DB_URL:'postgresql://multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh:synthetic@aws-1-us-east-1.pooler.supabase.com:5432/postgres?sslmode=verify-full',MULTIPLAN_STAGE7_R5_CA_FILE:'synthetic-ca',MULTIPLAN_STAGE7_R5_ASSERTION_KID:'synthetic-kid',MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64:randomBytes(32).toString('base64url'),MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow'};
 recoveryEnv.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64=coordKey;
 assert.equal(createR5InitializationRuntimeDependencies({env:recoveryEnv}),null,'Shadow signing key cannot reuse the shared canonical/checkpoint coordinator key');
 recoveryEnv.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64=randomBytes(32).toString('base64url');
 let postgresCreated=0;
 const deps=createR5InitializationRuntimeDependencies({env:recoveryEnv,postgresFactory:()=>{postgresCreated++;throw Error('must not connect until an authenticated resume request');},readCaFile:()=>rootCertificates[0]});
 assert.equal(typeof deps?.r5Resumer,'function');assert.equal(postgresCreated,0);
 assert.equal(createR5InitializationRuntimeDependencies({env:{...recoveryEnv,MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'0'},readCaFile:()=>rootCertificates[0]}),null);
 assert.equal(createR5InitializationRuntimeDependencies({env:{...recoveryEnv,MULTIPLAN_STAGE7_CHECKPOINT_DB_URL:'postgresql://wrong'},readCaFile:()=>rootCertificates[0]}),null);
});

test('runtime factory owns signed canonical and checkpoint writes; same request retry stays idempotent',async()=>{
 const calls=[];let attemptWrite=0;
 let contextSaved=false;
 const fetchImpl=async(url,init)=>{
  const u=new URL(url),request=new Request(url,init),raw=await request.clone().text();
  const auth=request.headers.get('authorization')??'',actor=auth.includes('teacher-B')?'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb':owner;
  if(u.pathname==='/auth/v1/user')return Response.json({id:actor,aud:'authenticated'});
  if(u.pathname==='/rest/v1/plan_runs')return Response.json(actor===owner?[{run_id:run,user_id:owner}]:[]);
  const proof=await verifyR5CoordinatorRequest({request,rawBody:raw,key:coordKey});assert.ok(proof?.nonce);
  const body=JSON.parse(raw);calls.push({path:u.pathname,body,authorization:request.headers.get('authorization'),nonce:proof.nonce});
  if(u.pathname===R5_COORDINATOR_FUNCTION_PATH){
   if(body.operation==='put_canonical_context'){contextSaved=true;return Response.json({code:'LAB_PRIVATE_BUNDLE',operation:body.operation,owner_id:owner,run_id:run,attempt_id:attempt,context_hash:hash(context),sources_hash:hash(source)},{headers:{'cache-control':'no-store'}});}
   if(body.operation==='read_canonical_context')return contextSaved?Response.json({code:'LAB_PRIVATE_BUNDLE',operation:body.operation,owner_id:owner,run_id:run,attempt_id:attempt,context_hash:hash(context),sources_hash:hash(source),private_context:context},{headers:{'cache-control':'no-store'}}):Response.json({code:'CANONICAL_CONTEXT_NOT_PERSISTED'},{status:404,headers:{'cache-control':'no-store'}});
  }
  if(u.pathname===R5_COORDINATOR_CHECKPOINT_PATH){attemptWrite++;return Response.json({code:attemptWrite===1?'LAB_CHECKPOINT_INITIALIZED':'LAB_CHECKPOINT_STATE',status:attemptWrite===1?'CREATED':'ALREADY_EXISTS',run_id:run,attempt_id:attempt,request_id,revision:1,checkpoint_sha256:'d'.repeat(64)},{status:attemptWrite===1?201:200,headers:{'cache-control':'no-store'}});}
  throw Error('UNEXPECTED_URL');
 };
 const deps=createR5InitializationRuntimeDependencies({env,fetchImpl});assert.ok(deps);
 const proof=await deps.ownershipBoundary.verify({authorization:`Bearer ${'synthetic-owner-token-'.repeat(3)}`,run_id:run});
 const requestAuth=`Bearer ${'synthetic-owner-token-'.repeat(3)}`;
 const canonical=await deps.canonicalStoreFactory({authorization:requestAuth,owner,run_id:run,attempt_id:attempt});
 const saved=await canonical.exclusive(async io=>{assert.equal(await io.read(),null);await io.write(context);return io.read();});
 assert.equal(saved.digest,hash(context));assert.deepEqual(saved.data,context);
 const checkpoint={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings:{owner,run_id:run,attempt_id:attempt,canonical_context_hash:hash(context),sources_hash:hash(source),versions,code_version:code,execution_options_hash:'e'.repeat(64)},sources:source,graph_id:'44444444-4444-5444-8444-444444444444',stages:{},review_state:null,final:null,initialization:{version:'R5_INITIAL_ATTEMPT_V1',request_id,request_hash:'b'.repeat(64),input_hash:hash({run_id:run,request_hash:'b'.repeat(64),sources_hash:hash(source),versions}),sources_hash:hash(source),attempt_id:attempt}};
 const checkpointStore=await deps.checkpointStoreFactory({authorization:requestAuth,owner,run_id:run,attempt_id:attempt,resume:false});
 await checkpointStore.exclusive(async io=>{assert.equal(await io.read(),null);await io.guard();await io.write(checkpoint);await io.write(checkpoint);});
 assert.equal(attemptWrite,2);assert.equal(calls.filter(x=>x.path===R5_COORDINATOR_FUNCTION_PATH&&x.body.operation==='put_canonical_context').length,1);
 const canonicalWrite=calls.find(x=>x.path===R5_COORDINATOR_FUNCTION_PATH&&x.body.operation==='put_canonical_context');
 assert.deepEqual(canonicalWrite.body,{operation:'put_canonical_context',run_id:run,attempt_id:attempt,delivery:'coordinator',context},'run-specific source context must cross only in the HMAC-signed private coordinator delivery');
 const privateCall=calls.find(x=>x.path===R5_COORDINATOR_CHECKPOINT_PATH);assert.equal(privateCall.body.request_id,request_id);assert.equal(privateCall.authorization,requestAuth);assert.equal(privateCall.body.checkpoint.initialization.request_id,request_id);
 assert.notEqual(calls.at(-1).nonce,calls.at(-2).nonce,'each HTTP delivery gets a fresh durable SQL nonce');
 await assert.rejects(deps.ownershipBoundary.transaction({},async()=>{}),/R5_INITIALIZATION_OWNER_PROOF_INVALID/);
 const tokenB=`Bearer ${'synthetic-teacher-B-token-'.repeat(3)}`;
 await assert.rejects(deps.ownershipBoundary.verify({authorization:tokenB,run_id:run}),/RECOVERY_OWNED_RUN_NOT_FOUND/);
 assert.equal(proof.owner,owner);
});

test('checkpoint Postgres transport verifies underlying pooler session_user without tenant suffix',async()=>{
 const url='postgresql://multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh:synthetic@aws-1-us-east-1.pooler.supabase.com:5432/postgres?sslmode=verify-full';
 const assertionKey=randomBytes(32).toString('base64url');
 const makeRow=(sessionUser)=>({
  current_user:'multiplan_recovery_checkpoint_executor',session_user:sessionUser,login_canlogin:true,
  login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,
  role_super:false,role_bypass:false,role_createdb:false,role_createrole:false,role_replication:false,role_inherit:false,
  can_set_owner:false,can_set_other_executor:false,direct_table_privilege_count:'0',rpc_count:'5',
  rpc_create_stage_attempt:true,rpc_acquire:true,rpc_append_stage_state:true,rpc_read_state:true,rpc_read_stage_attempt:true
 });
 const makeTransport=(sessionUser)=>createR5CheckpointPostgresTransport({
  postgresFactory:()=>({begin:async fn=>{
   const tx=async()=>[];
   tx.unsafe=async(sql)=>{
    if(sql.includes('pg_current_xact_id'))return [{txid:'42'}];
    if(sql.includes('direct_table_privilege_count'))return [makeRow(sessionUser)];
    if(sql.includes('read_state'))return [{json_build_object:{lab_result:{revision:1,payload:'ok'}}}];
    return [];
   };
   return fn(tx);
  },end:async()=>{}}),
  connectionUrl:url,caPem:rootCertificates[0],identity:{owner,run_id:run},attemptId:attempt,
  env:{get:k=>k==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?'test-kid':k==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?assertionKey:undefined}
 });
 const good=makeTransport('multiplan_stage7_checkpoint_login');
 assert.deepEqual(await good(`SELECT json_build_object('lab_result', multiplan_recovery.read_state('${attempt}'::uuid));`),{revision:1,payload:'ok'});
 await good.close();
 const bad=makeTransport('postgres');
 await assert.rejects(bad(`SELECT json_build_object('lab_result', multiplan_recovery.read_state('${attempt}'::uuid));`),/R5_CHECKPOINT_TRANSACTION_UNCONFIRMED/);
 await bad.close();
});

test('R5 recovery reconciles request-bound PROJECT_BLUEPRINT durable result without output.input_hash and rejects forged request evidence',async()=>{
 const shadowKey=randomBytes(32).toString('base64url'),assertionKey=randomBytes(32).toString('base64url');
 const recoveryEnv={...env,MULTIPLAN_AUTH_LAB_ENABLED:'1',MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'0',MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'1',MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:shadowKey,MULTIPLAN_STAGE7_CHECKPOINT_DB_URL:'postgresql://multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh:synthetic@aws-1-us-east-1.pooler.supabase.com:5432/postgres?sslmode=verify-full',MULTIPLAN_STAGE7_R5_CA_FILE:'synthetic-ca',MULTIPLAN_STAGE7_R5_ASSERTION_KID:'synthetic-kid',MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64:assertionKey,MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow'};
 const bpReqId='55555555-5555-4555-8555-555555555555',opInputHash='c'.repeat(64);
 const {localReviewCodeVersion}=await import('../shadow/pipeline-v1/local-review-checkpoint.mjs');
 const codeVer=localReviewCodeVersion();
 const ctx={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:run}),owner,run_id:run,versions,code_version:codeVer,sources:source,sources_hash:hash(source),source_bindings:sourceBinding(source)};
 const {canonical}=await import('../shadow/project-blueprint-v1/contracts.mjs');
 const {createHash}=await import('node:crypto');
 const canonicalPart={payload:canonical(ctx),payload_sha256:hash(ctx)};
 const bindings={owner,run_id:run,attempt_id:attempt,canonical_context_hash:hash(ctx),sources_hash:hash(source),versions,code_version:codeVer};
 const data={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings,sources:source,graph_id:'66666666-6666-4666-8666-666666666666',stages:{},review_state:null,provider_operations:{[bpReqId]:{operation_id:bpReqId,request_id:bpReqId,family:'PROJECT_BLUEPRINT',version:'PROJECT_BLUEPRINT_SHADOW_V1_R3',input_hash:opInputHash,state:'SENT',result:null,result_hash:null}},final:null};
 const payload=JSON.stringify({data,digest:hash(data)});
 const bundle={bundle_version:'RECOVERY_BUNDLE_V1',owner_id:owner,run_id:run,attempt_id:attempt,canonical:canonicalPart,checkpoint:{payload,payload_sha256:createHash('sha256').update(payload).digest('hex'),revision:12,bindings,versions:{checkpoint_version:data.version,code_version:codeVer,canonical_versions:versions}},operations:[{attempt_id:attempt,request_id:bpReqId,input_hash:opInputHash,family:'PROJECT_BLUEPRINT',code_version:codeVer,registered_revision:12}]};
 const makeRun=(requestPartResponse)=>{
  let savedReconciled=false;
  const fetchImpl=async(url,init)=>{
   const u=new URL(url),raw=init?.body?String(init.body):'';
   if(u.pathname==='/auth/v1/user')return Response.json({id:owner,aud:'authenticated'});
   if(u.pathname==='/rest/v1/plan_runs')return Response.json([{run_id:run,user_id:owner}]);
   if(u.pathname===R5_COORDINATOR_FUNCTION_PATH)return Response.json({code:'LAB_PRIVATE_BUNDLE',operation:'read_bundle',owner_id:owner,run_id:run,attempt_id:attempt,bundle_digest:hash(bundle),private_bundle:bundle},{headers:{'cache-control':'no-store'}});
   if(u.pathname==='/functions/v1/plan-project-blueprint-v1-shadow'){
    const body=JSON.parse(raw);
    if(body.task==='EVIDENCE_READ'&&body.part==='result')return Response.json({http_status:200,body:{provider:'google',output:{problem_frame:{summary:'ok'}}}});
    if(body.task==='EVIDENCE_READ'&&body.part==='request')return requestPartResponse();
   }
   throw Error('UNEXPECTED_URL:'+u.pathname);
  };
  const postgresFactory=()=>({begin:async fn=>{
   const tx=async()=>[];
   tx.unsafe=async(sql)=>{
    if(sql.includes('pg_current_xact_id'))return [{txid:'42'}];
    if(sql.includes('direct_table_privilege_count'))return [{current_user:'multiplan_recovery_checkpoint_executor',session_user:'multiplan_stage7_checkpoint_login',login_canlogin:true,login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,role_super:false,role_bypass:false,role_createdb:false,role_createrole:false,role_replication:false,role_inherit:false,can_set_owner:false,can_set_other_executor:false,direct_table_privilege_count:'0',rpc_count:'5',rpc_create_stage_attempt:true,rpc_acquire:true,rpc_append_stage_state:true,rpc_read_state:true,rpc_read_stage_attempt:true}];
    if(sql.includes('read_state'))return [{json_build_object:{lab_result:{revision:12,finished:false,payload,payload_sha256:bundle.checkpoint.payload_sha256,bindings,versions:bundle.checkpoint.versions}}}];
    if(sql.includes('acquire'))return [{json_build_object:{lab_result:{fence:4}}}];
    if(sql.includes('append_stage_state')){savedReconciled=true;throw Object.assign(Error('STOP_AFTER_RECONCILE'),{code:'STOP_AFTER_RECONCILE'});}
    return [];
   };
   return fn(tx);
  },end:async()=>{}});
  const deps=createR5InitializationRuntimeDependencies({env:recoveryEnv,fetchImpl,postgresFactory,readCaFile:()=>rootCertificates[0],readWindow:async()=>null});
  return {deps,didSave:()=>savedReconciled};
 };
 const good=makeRun(()=>Response.json({status:'STARTED',task:'GENERATE',input_hash:'e'.repeat(64),signed_request_sha256:'f'.repeat(64)}));
 await good.deps.r5Resumer({authorization:`Bearer ${'synthetic-owner-token-'.repeat(3)}`,run_id:run,attempt_id:attempt});
 assert.equal(good.didSave(),true,'valid request-bound durable blueprint result must reconcile and commit');
 const forged=makeRun(()=>Response.json({status:'STARTED',task:'PROJECT_COMPOSITION',input_hash:'e'.repeat(64),signed_request_sha256:'f'.repeat(64)}));
 const blocked=await forged.deps.r5Resumer({authorization:`Bearer ${'synthetic-owner-token-'.repeat(3)}`,run_id:run,attempt_id:attempt});
 assert.equal(forged.didSave(),false);
 assert.equal(blocked.reason,'DURABLE_RESULT_UNAVAILABLE');
});

test('recovery blueprintRunner throws on transient PROVIDER_UNAVAILABLE instead of returning an incomplete stage artifact',async()=>{
 const {createCertifiedRecoveryExecutionContext}=await import('../lib/v0124/certified-runtime.mjs');
 const ctx=await createCertifiedRecoveryExecutionContext({
  endpoint:'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow',
  shadowCoordinatorKey:randomBytes(32).toString('base64url'),
  publishableKey:pub,
  owner_id:owner,
  run_id:run,
  sources:source,
  authorization:`Bearer ${'synthetic-owner-token-'.repeat(3)}`,
  fetchImpl:async()=>{throw Error('MUST_NOT_FETCH');}
 });
 await assert.rejects(
  ctx.drivers.blueprintRunner(source,{blueprintProvider:async()=>{const e=Error('PROVIDER_ERROR:503');e.code='PROVIDER_UNAVAILABLE';throw e;}}),
  err=>err?.code==='PROVIDER_UNAVAILABLE'&&err?.message==='BLUEPRINT_PROVIDER_UNAVAILABLE'
 );
});
