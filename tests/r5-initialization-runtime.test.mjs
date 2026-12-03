import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {createR5InitializationRuntimeDependencies} from '../lib/consolidation-r1/r5-initialization-runtime.mjs';
import {hash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';
import {sources} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {verifyR5CoordinatorRequest,R5_COORDINATOR_FUNCTION_PATH,R5_COORDINATOR_CHECKPOINT_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',run='11111111-1111-4111-8111-111111111111',attempt='22222222-2222-4222-8222-222222222222',request_id='33333333-3333-4333-8333-333333333333';
const pub='sb_publishable_local_only',coordKey=randomBytes(32).toString('base64url');
const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture_version:'R5_RUNTIME_FACTORY_TEST_V1'},code='a'.repeat(64);
const source=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:run}),owner,run_id:run,versions,code_version:code,sources:source,sources_hash:hash(source),source_bindings:sourceBinding(source)};
const env={MULTIPLAN_AUTH_LAB_ENABLED:'1',MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'1',SUPABASE_URL:'https://uttzuegoegquowakyfoh.supabase.co',SUPABASE_PUBLISHABLE_KEY:pub,SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:pub}),MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:coordKey,MULTIPLAN_STAGE7_R5_VERSIONS_JSON:JSON.stringify(versions)};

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
 const privateCall=calls.find(x=>x.path===R5_COORDINATOR_CHECKPOINT_PATH);assert.equal(privateCall.body.request_id,request_id);assert.equal(privateCall.authorization,requestAuth);assert.equal(privateCall.body.checkpoint.initialization.request_id,request_id);
 assert.notEqual(calls.at(-1).nonce,calls.at(-2).nonce,'each HTTP delivery gets a fresh durable SQL nonce');
 await assert.rejects(deps.ownershipBoundary.transaction({},async()=>{}),/R5_INITIALIZATION_OWNER_PROOF_INVALID/);
 const tokenB=`Bearer ${'synthetic-teacher-B-token-'.repeat(3)}`;
 await assert.rejects(deps.ownershipBoundary.verify({authorization:tokenB,run_id:run}),/RECOVERY_OWNED_RUN_NOT_FOUND/);
 assert.equal(proof.owner,owner);
});
