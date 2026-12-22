import {assertR5WindowScope} from '../supabase/functions/_shared/r5-window-scope.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {createR5CoordinatorHeaders,verifyR5CoordinatorRequest,R5_COORDINATOR_CHECKPOINT_PATH,R5_COORDINATOR_FUNCTION_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {createAuthenticatedCanonicalLabWorker} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/worker-core.mjs';
import {createStage7CheckpointHarness} from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/checkpoint-core.mjs';
import {sources} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {canonical,hash,constraintsHash,snapshotHash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';

const LAB='uttzuegoegquowakyfoh',API=`https://${LAB}.supabase.co`,owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const run='11111111-1111-4111-8111-111111111111',attempt='22222222-2222-5222-8222-222222222222',requestId='33333333-3333-4333-8333-333333333333';
const token=`Bearer ${'synthetic-teacher-jwt-'.repeat(3)}`,key=randomBytes(32).toString('base64url'),pub='sb_publishable_local_only';
const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture:'R5_DYNAMIC_HTTP_TEST_V1'},code='a'.repeat(64),src=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:run}),owner,run_id:run,versions,code_version:code,sources:src,sources_hash:hash(src),source_bindings:sourceBinding(src)};
const checkpoint={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings:{owner,run_id:run,attempt_id:attempt,sources_hash:hash(src),versions,code_version:code,canonical_context_hash:hash(context),execution_options_hash:'e'.repeat(64)},sources:src,graph_id:'44444444-4444-5444-8444-444444444444',stages:{},review_state:null,final:null,initialization:{version:'R5_INITIAL_ATTEMPT_V1',request_id:requestId,attempt_id:attempt,request_hash:'b'.repeat(64),input_hash:hash({run_id:run,request_hash:'b'.repeat(64),sources_hash:hash(src),versions}),sources_hash:hash(src)}};
const window={enabled:'1',startsAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()};
const authFetch=async(input,init)=>{const url=new URL(input instanceof Request?input.url:String(input)),headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined)),auth=headers.get('authorization');const actor=auth?.includes('teacher-B')?other:owner;if(url.pathname==='/auth/v1/user')return Response.json({id:actor,aud:'authenticated'});if(url.pathname==='/rest/v1/plan_runs')return Response.json(actor===owner?[{run_id:run,user_id:owner}]:[]);throw Error('unexpected auth endpoint');};

test('canonical worker accepts per-run context and UUIDv5 attempt only through signed coordinator delivery after Auth/RLS',async()=>{
 let db=0,seenNonce='',stored=null;
 const handler=createAuthenticatedCanonicalLabWorker({
  enabled:true,
  target:{project_ref:LAB,url:API,database_host:'aws-1-us-east-2.pooler.supabase.com',pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:pub,fetchImpl:authFetch,versions,codeVersion:code,expectedLoginRole:'multiplan_stage7_isolated_login',
  loadOriginalSources:()=>{throw Error('dynamic path must not use static fallback');},
  verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),
  database:{project_ref:LAB,transaction:async(fn,identity,attemptId,scopes,nonce)=>{
   db++;seenNonce=nonce;
   return fn({query:async sql=>{
    if(sql.includes('effective_role'))return [{effective_role:'multiplan_recovery_canonical_executor',login:'multiplan_stage7_isolated_login',login_canlogin:true,login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,executor_super:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,executor_replication:false,executor_canlogin:false,can_set_owner:false,can_set_broad_executor:false,can_set_checkpoint_executor:false,executor_can_set_owner:false,executor_can_set_broad_executor:false,executor_can_set_checkpoint_executor:false,can_put:true,can_read_context:true,can_read_bundle:true,can_create_stage:false,can_acquire:false,can_append_stage:false,can_read_state:false,table_read:false,table_insert:false,checkpoint_update:false,direct_table_privilege_count:0,callable_isolated_function_count:3,identity_assertion_present:true}];
    if(sql.includes('.put_canonical_context(')){stored=context;return [{lab_result:{payload:canonical(context),payload_sha256:hash(context)}}];}
    if(sql.includes('.read_canonical_context('))return [{lab_result:stored?{payload:canonical(stored),payload_sha256:hash(stored)}:null}];
    throw Error('unexpected RPC');
   }});
  }}
 });
 const body=JSON.stringify({operation:'put_canonical_context',run_id:run,attempt_id:attempt,delivery:'coordinator',context});
 const headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:randomUUID(),rawBody:body});
 const response=await handler(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json',...headers},body}));
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.code,'LAB_PRIVATE_BUNDLE');assert.equal(result.context_hash,hash(context));assert.equal(seenNonce,headers['x-multiplan-r5-nonce']);assert.equal(stored.owner,owner);
 const before=db;const unsigned=await handler(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body}));assert.equal(unsigned.status,403);assert.equal(db,before);
 const tampered=await handler(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json',...headers},body:body.replace('CANONICAL_RECOVERY_CONTEXT_V1','ALTERED')}));assert.equal(tampered.status,403);assert.equal(db,before);
  const teacherBody=JSON.stringify({operation:'put_canonical_context',run_id:run,attempt_id:attempt,context});const forbidden=await handler(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:teacherBody}));assert.equal(forbidden.status,400);
});

test('checkpoint harness initializes dynamic signed data transactionally, is idempotent, and reconciles ACK loss',async()=>{
 let meta=null,state=null,appendCalls=0,dropAck=false;const committedNonces=new Set();let dbCalls=0;
 const database={project_ref:LAB,transaction:async(identity,fn,attemptId,scopes,nonce)=>{
  dbCalls++;if(committedNonces.has(nonce))throw Object.assign(Error('R5_ASSERTION_REPLAY'),{code:'R5_ASSERTION_REPLAY'});
  const result=await fn({query:async sql=>{
   if(sql.includes('.read_stage_attempt('))return [{lab_result:meta}];
   if(sql.includes('.read_state('))return [{lab_result:state}];
   if(sql.includes('.create_stage_attempt(')){meta={owner_id:owner,run_id:run,attempt_id:attempt,bindings:checkpoint.bindings,versions:{checkpoint_version:checkpoint.version,code_version:code,canonical_versions:versions},sources_hash:hash(src),revision:0};return [{lab_result:null}];}
   if(sql.includes('.acquire('))return [{lab_result:{revision:0,fence:1,lease_until:new Date(Date.now()+60000).toISOString()}}];
   if(sql.includes('.append_stage_state(')){appendCalls++;const payload=sql.match(/decode\('([0-9a-f]+)'/)?.[1];assert.ok(payload);const raw=Buffer.from(payload,'hex').toString('utf8');state={revision:1,bindings:structuredClone(meta.bindings),versions:structuredClone(meta.versions),payload:raw,payload_sha256:createHash('sha256').update(raw).digest('hex'),finished:false,resumable:true};meta.revision=1;return [{lab_result:1}];}
   throw Error('unexpected RPC');
  }});
  committedNonces.add(nonce);if(dropAck){dropAck=false;throw Error('simulated ACK loss after commit');}return result;
 }};
 const handler=createStage7CheckpointHarness({enabled:true,window,target:{project_ref:LAB},publishableKey:pub,fetchImpl:authFetch,loadSeed:async()=>null,verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),database});
 const make=async(nonce=randomUUID(),whichToken=token,replace={})=>{
  const body=JSON.stringify({operation:'initialize_stage_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt,request_id:requestId,canonical_context:context,checkpoint,...replace});
  const headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_CHECKPOINT_PATH,nonce,rawBody:body});
  return handler(new Request(`https://${LAB}.supabase.co${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:whichToken,'content-type':'application/json',...headers},body}));
 };
 dropAck=true;const lost=await make();assert.equal(lost.status,503);assert.equal(appendCalls,1);assert.ok(state);
 const recovered=await make();const recoveredBody=await recovered.json();assert.equal(recovered.status,200);assert.equal(recoveredBody.status,'ALREADY_EXISTS');assert.equal(recoveredBody.request_id,requestId);assert.equal(recoveredBody.revision,1);assert.equal(appendCalls,1,'retry reads persisted state and does not append twice');
 const conflict=await make(randomUUID(),token,{request_id:'55555555-5555-4555-8555-555555555555'});assert.equal(conflict.status,409);assert.equal(appendCalls,1);
 const before=dbCalls;const cross=await make(randomUUID(),`Bearer ${'synthetic-teacher-B-token-'.repeat(3)}`);assert.equal(cross.status,404);assert.equal(dbCalls,before);
 const replayNonce=randomUUID();const replay1=await make(replayNonce);assert.equal(replay1.status,200);const replay2=await make(replayNonce);assert.equal(replay2.status,503);assert.equal(appendCalls,1);
});

test('dynamic checkpoint continues from durable evidence, reserves one PENDING request, reconciles ACK loss, and denies alternate IDs/A-B access',async()=>{
 let meta=null,state=null,appendCalls=0,lease=null,fence=0,queue=Promise.resolve();const committedNonces=new Set(),operations=new Map(),queries=[];
 const database={project_ref:LAB,expireLease(){if(lease)lease.until=Date.now()-1;},transaction(identity,fn,attemptId,scopes,nonce){
  const runTx=queue.then(async()=>{
   if(nonce&&committedNonces.has(nonce))throw Object.assign(Error('R5_ASSERTION_REPLAY'),{code:'R5_ASSERTION_REPLAY'});
   const result=await fn({query:async sql=>{queries.push(sql);
    if(sql.includes('.read_stage_attempt('))return [{lab_result:meta}];
    if(sql.includes('.read_state('))return [{lab_result:state}];
    if(sql.includes('.create_stage_attempt(')){meta={owner_id:owner,run_id:run,attempt_id:attempt,bindings:structuredClone(checkpoint.bindings),versions:{checkpoint_version:checkpoint.version,code_version:code,canonical_versions:versions},sources_hash:hash(src),revision:0};return [{lab_result:null}];}
    if(sql.includes('.acquire(')){
     const m=sql.match(/acquire\('[^']+'::uuid,'([^']+)'::uuid,(\d+),[\s\S]*?,(\d+)\)\);/);if(!m)throw Error('fake acquire contract mismatch');
     const [,holder,rev,seconds]=m;if(Number(rev)!==Number(state?.revision??0))throw Object.assign(Error('STALE_RECOVERY_REVISION'),{code:'STALE_RECOVERY_REVISION'});
     if(lease&&lease.until>Date.now())throw Object.assign(Error('RECOVERY_BUSY'),{code:'RECOVERY_BUSY'});
     lease={holder,fence:++fence,until:Date.now()+Number(seconds)*1000};return [{lab_result:{revision:Number(rev),fence:lease.fence,lease_until:new Date(lease.until).toISOString()}}];
    }
    if(sql.includes('.append_stage_state(')){
     appendCalls++;const m=sql.match(/append_stage_state\('([^']+)'::uuid,'([^']+)'::uuid,(\d+),(\d+),convert_from\(decode\('([0-9a-f]+)'/);if(!m)throw Error('fake append contract mismatch');
     const [,aid,holder,fenceText,revisionText,payloadHex]=m,payload=Buffer.from(payloadHex,'hex').toString(),revision=Number(revisionText);
     if(aid!==attempt||!lease||lease.holder!==holder||lease.fence!==Number(fenceText)||lease.until<=Date.now()||Number(state?.revision??0)!==revision)throw Object.assign(Error('STALE_RECOVERY_LEASE'),{code:'STALE_RECOVERY_LEASE'});
     const digest=[...sql.matchAll(/'([0-9a-f]{64})'/g)].map(x=>x[1]).at(-1);if(createHash('sha256').update(payload).digest('hex')!==digest)throw Object.assign(Error('CHECKPOINT_DIGEST_MISMATCH'),{code:'CHECKPOINT_DIGEST_MISMATCH'});
     const data=JSON.parse(payload).data,prior=state?.payload?JSON.parse(state.payload).data:null;
     for(const [id,op] of Object.entries(data.provider_operations??{})){
      const old=operations.get(id);if(old&&(old.attempt_id!==aid||old.family!==op.family||old.input_hash!==op.input_hash))throw Object.assign(Error('PROVIDER_RESERVATION_CONFLICT'),{code:'PROVIDER_RESERVATION_CONFLICT'});
      if(op.supersedes){const prev=operations.get(op.supersedes);if(!prev||prev.state!=='FAILED')throw Object.assign(Error('UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY'),{code:'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY'});}
      if(old&&old.state!==op.state&&!((old.state==='RESERVED'&&op.state==='SENT')||(old.state==='SENT'&&op.state==='UNKNOWN')))throw Object.assign(Error('INVALID_PROVIDER_TRANSITION'),{code:'INVALID_PROVIDER_TRANSITION'});
     }
     const next=revision+1;for(const [id,op] of Object.entries(data.provider_operations??{}))operations.set(id,{attempt_id:aid,family:op.family,input_hash:op.input_hash,state:op.state});
     state={revision:next,bindings:structuredClone(meta.bindings),versions:structuredClone(meta.versions),payload,payload_sha256:digest,finished:false,resumable:false};meta.revision=next;return [{lab_result:next}];
    }
    throw Error('unexpected dynamic RPC');
   }});
   if(nonce)committedNonces.add(nonce);return result;
  });queue=runTx.catch(()=>{});return runTx;
 }};
 const handler=createStage7CheckpointHarness({enabled:true,window,target:{project_ref:LAB},publishableKey:pub,fetchImpl:authFetch,loadSeed:async()=>null,verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),database,ackLossProbeEnabled:true});
 const signed=async(body,actorToken=token)=>{
  const raw=JSON.stringify(body),headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_CHECKPOINT_PATH,nonce:randomUUID(),rawBody:raw});
  return handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:actorToken,'content-type':'application/json',...headers},body:raw}));
 };
 const initialized=await signed({operation:'initialize_stage_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt,request_id:requestId,canonical_context:context,checkpoint});
 assert.equal(initialized.status,201,JSON.stringify(await initialized.clone().json()));assert.equal(state.revision,1);assert.deepEqual(JSON.parse(state.payload).data.provider_operations??{},{});
 const busy=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt});assert.equal(busy.status,409);assert.equal((await busy.json()).code,'RECOVERY_BUSY');assert.equal(appendCalls,1);assert.equal(operations.size,0);
 database.expireLease();
 const lost=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt,drop_ack:true});
 const lostBody=await lost.json();assert.equal(lost.status,503);assert.equal(lostBody.code,'LAB_ACK_DROPPED_AFTER_COMMIT');assert.equal(lostBody.operation_state,'RESERVED');assert.ok(lostBody.request_id);assert.equal(state.revision,2);assert.equal(appendCalls,2);assert.equal(operations.size,1);
 const retries=await Promise.all([1,2].map(()=>signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt})));
 const retryBodies=await Promise.all(retries.map(r=>r.json()));assert.ok(retries.every(r=>r.status===200));
 assert.ok(retryBodies.every(b=>b.status==='ALREADY_PERSISTED'&&b.request_id===lostBody.request_id&&b.unresolved[0].state==='RESERVED'));
 assert.equal(appendCalls,2,'simultaneous retries do not append or reserve another operation');assert.equal(operations.size,1);
 const read=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'read_state',run_id:run,attempt_id:attempt})}));
 const readBody=await read.json();assert.equal(read.status,200);assert.equal(readBody.revision,2);assert.equal(readBody.unresolved[0].request_id,lostBody.request_id);assert.equal(readBody.checkpoint_sha256,state.payload_sha256);
 const forged=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt,request_id:'55555555-5555-4555-8555-555555555555'})}));
 assert.equal(forged.status,400,'client cannot choose a seed or alternate request_id');assert.equal(appendCalls,2);
 for(const key of ['seed','initial_state','provider_operations','owner','input_hash','sources']){
  const rejected=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt,[key]:{attacker_controlled:true}})}));
  assert.equal(rejected.status,400,`client cannot provide ${key}`);
 }
 assert.equal(appendCalls,2);
 const unsigned=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt})}));
 assert.equal(unsigned.status,403);assert.equal(appendCalls,2);
 const cross=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt},`Bearer ${'synthetic-teacher-B-token-'.repeat(3)}`);
 assert.equal(cross.status,404);assert.equal((await cross.json()).code,'LAB_OWNED_RUN_NOT_FOUND');assert.equal(appendCalls,2);
 database.expireLease();
 const leaseResponse=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'acquire',run_id:run,attempt_id:attempt})}));
 const acquired=await leaseResponse.json();assert.equal(leaseResponse.status,200);assert.equal(acquired.status,'LEASE_ACQUIRED');
 const alt=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'append_alternate_request_probe',run_id:run,attempt_id:attempt,holder_id:acquired.holder_id,fence:acquired.fence,revision:2})}));
 assert.equal(alt.status,409);assert.equal((await alt.json()).code,'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY');assert.equal(operations.size,1);assert.equal(state.revision,2);
 const sent=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'append_stage_state',run_id:run,attempt_id:attempt,holder_id:acquired.holder_id,fence:acquired.fence,revision:2,state:'SENT'})}));
 assert.equal(sent.status,200);assert.equal((await sent.json()).blocked,true);assert.equal(state.revision,3);
 const unknown=await handler(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify({operation:'append_stage_state',run_id:run,attempt_id:attempt,holder_id:acquired.holder_id,fence:acquired.fence,revision:3,state:'UNKNOWN'})}));
 assert.equal(unknown.status,200);assert.equal((await unknown.json()).unresolved[0].state,'UNKNOWN');assert.equal(state.revision,4);assert.equal(operations.size,1);
 const beforeUnknownRecovery=appendCalls,recoveredUnknown=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt}),unknownBody=await recoveredUnknown.json();
 assert.equal(recoveredUnknown.status,200);assert.equal(unknownBody.status,'ALREADY_PERSISTED');assert.equal(unknownBody.request_id,lostBody.request_id);assert.equal(unknownBody.unresolved[0].state,'UNKNOWN');assert.equal(appendCalls,beforeUnknownRecovery);
 state.payload=`${state.payload} `;
 const corrupted=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:run,attempt_id:attempt});
 assert.equal(corrupted.status,409);assert.equal((await corrupted.json()).code,'CHECKPOINT_DIGEST_MISMATCH');assert.equal(appendCalls,beforeUnknownRecovery,'corrupt durable state cannot cause a new reservation');
});

test('canonical worker and checkpoint harness translate PostgreSQL SQLSTATE 42501/P0001 and emit safe diagnostic codes',async()=>{
 const seenWorkerCodes=[];
 let dbError=Object.assign(Error('RECOVERY_FORBIDDEN'),{code:'42501'});
 const worker=createAuthenticatedCanonicalLabWorker({
  enabled:true,
  target:{project_ref:LAB,url:API,database_host:'aws-1-us-east-1.pooler.supabase.com',pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:pub,fetchImpl:authFetch,versions,codeVersion:code,expectedLoginRole:'multiplan_stage7_isolated_login',
  verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),
  onSafeFailure:c=>seenWorkerCodes.push(c),
  database:{project_ref:LAB,transaction:async()=>{throw dbError;}}
 });
 const callWorker=async()=>{
  const body=JSON.stringify({operation:'read_canonical_context',run_id:run,attempt_id:attempt,delivery:'coordinator'});
  const headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:randomUUID(),rawBody:body});
  return worker(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json',...headers},body}));
 };
 const r42501=await callWorker();assert.equal(r42501.status,403);assert.equal((await r42501.json()).code,'RECOVERY_FORBIDDEN');
 dbError=Object.assign(Error('CANONICAL_CONTEXT_IMMUTABLE'),{code:'P0001'});
 const rP0001=await callWorker();assert.equal(rP0001.status,409);assert.equal((await rP0001.json()).code,'CANONICAL_CONTEXT_IMMUTABLE');
 dbError=Object.assign(Error('self-signed certificate in certificate chain'),{code:'SELF_SIGNED_CERT_IN_CHAIN'});
 const rTls=await callWorker();assert.equal(rTls.status,503);assert.equal((await rTls.json()).code,'LAB_OPERATION_UNCONFIRMED');
 assert.deepEqual(seenWorkerCodes,['RECOVERY_FORBIDDEN','CANONICAL_CONTEXT_IMMUTABLE','SELF_SIGNED_CERT_IN_CHAIN']);

 const seenCpCodes=[];
 const cp=createStage7CheckpointHarness({
  enabled:true,window,target:{project_ref:LAB},publishableKey:pub,fetchImpl:authFetch,loadSeed:async()=>null,
  verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),
  onSafeFailure:c=>seenCpCodes.push(c),
  database:{project_ref:LAB,transaction:async()=>{throw Object.assign(Error('RECOVERY_FORBIDDEN'),{code:'42501'});}}
 });
 const cpBody=JSON.stringify({operation:'read_state',run_id:run,attempt_id:attempt});
 const cpRes=await cp(new Request(`${API}${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json'},body:cpBody}));
 assert.equal(cpRes.status,403);assert.equal((await cpRes.json()).code,'RECOVERY_FORBIDDEN');
 assert.deepEqual(seenCpCodes,['RECOVERY_FORBIDDEN']);
});

test('read_bundle returns 404 RECOVERY_ATTEMPT_NOT_FOUND when owned run has no persisted canonical context yet',async()=>{
 const seenScopes=[];const seenSql=[];
 const worker=createAuthenticatedCanonicalLabWorker({
  enabled:true,
  target:{project_ref:LAB,url:API,database_host:'aws-1-us-east-1.pooler.supabase.com',pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:pub,fetchImpl:authFetch,versions,codeVersion:code,expectedLoginRole:'multiplan_stage7_isolated_login',
  verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),
  database:{project_ref:LAB,transaction:async(fn,identity,attemptId,scopes)=>{
   seenScopes.push(scopes);
   return fn({query:async sql=>{
    seenSql.push(sql);
    if(sql.includes('effective_role'))return [{effective_role:'multiplan_recovery_canonical_executor',login:'multiplan_stage7_isolated_login',login_canlogin:true,login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,executor_super:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,executor_replication:false,executor_canlogin:false,can_set_owner:false,can_set_broad_executor:false,can_set_checkpoint_executor:false,executor_can_set_owner:false,executor_can_set_broad_executor:false,executor_can_set_checkpoint_executor:false,can_put:true,can_read_context:true,can_read_bundle:true,can_create_stage:false,can_acquire:false,can_append_stage:false,can_read_state:false,table_read:false,table_insert:false,checkpoint_update:false,direct_table_privilege_count:0,callable_isolated_function_count:3,identity_assertion_present:true}];
    if(sql.includes('.read_canonical_context('))return [{lab_result:null}];
    throw Error('read_bundle must not be called when canonical context is absent');
   }});
  }}
 });
 const body=JSON.stringify({operation:'read_bundle',run_id:run,attempt_id:attempt,delivery:'coordinator'});
 const headers=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:randomUUID(),rawBody:body});
 const res=await worker(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json',...headers},body}));
 assert.equal(res.status,404);assert.equal((await res.json()).code,'RECOVERY_ATTEMPT_NOT_FOUND');
 assert.deepEqual(seenScopes,[['read_canonical_context','read_bundle']]);
 assert.ok(seenSql.some(s=>s.includes('.read_canonical_context(')));

 // When canonical_context already exists for this verified owner/run/attempt
 // but attempts row has not been created yet, read_bundle SQL raises 42501;
 // worker maps it to 404 RECOVERY_ATTEMPT_NOT_FOUND after read_canonical_context passed.
 const partialWorker=createAuthenticatedCanonicalLabWorker({
  enabled:true,
  target:{project_ref:LAB,url:API,database_host:'aws-1-us-east-1.pooler.supabase.com',pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:pub,fetchImpl:authFetch,versions,codeVersion:code,expectedLoginRole:'multiplan_stage7_isolated_login',
  verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key}),
  database:{project_ref:LAB,transaction:async fn=>fn({query:async sql=>{
   if(sql.includes('effective_role'))return [{effective_role:'multiplan_recovery_canonical_executor',login:'multiplan_stage7_isolated_login',login_canlogin:true,login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,executor_super:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,executor_replication:false,executor_canlogin:false,can_set_owner:false,can_set_broad_executor:false,can_set_checkpoint_executor:false,executor_can_set_owner:false,executor_can_set_broad_executor:false,executor_can_set_checkpoint_executor:false,can_put:true,can_read_context:true,can_read_bundle:true,can_create_stage:false,can_acquire:false,can_append_stage:false,can_read_state:false,table_read:false,table_insert:false,checkpoint_update:false,direct_table_privilege_count:0,callable_isolated_function_count:3,identity_assertion_present:true}];
   if(sql.includes('.read_canonical_context('))return [{lab_result:{payload:canonical(context),payload_sha256:hash(context)}}];
   if(sql.includes('.read_bundle('))throw Object.assign(Error('RECOVERY_FORBIDDEN'),{code:'42501'});
   throw Error('unexpected');
  }})}
 });
 const h2=await createR5CoordinatorHeaders({key,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:randomUUID(),rawBody:body});
 const res2=await partialWorker(new Request(`${API}${R5_COORDINATOR_FUNCTION_PATH}`,{method:'POST',headers:{authorization:token,'content-type':'application/json',...h2},body}));
 assert.equal(res2.status,404);assert.equal((await res2.json()).code,'RECOVERY_ATTEMPT_NOT_FOUND');
});


test('both Edge cores reject a different run of the same authenticated owner before transaction or nonce registration',async()=>{
 const authorizedRun='77777777-7777-4777-8777-777777777777';
 const values={
  MULTIPLAN_PLAN_RUN_TEST_USER_ID:owner,
  MULTIPLAN_PLAN_RUN_TEST_RUN_ID:authorizedRun,
  MULTIPLAN_PLAN_RUN_TEST_STARTS_AT:window.startsAt,
  MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT:window.expiresAt
 };
 const env={get:name=>values[name]};
 const assertAdmission=identity=>assertR5WindowScope(env,identity);
 let dbCalls=0;
 const database={project_ref:LAB,transaction:()=>{dbCalls++;throw Error('TEST_TRANSACTION');}};
 const sign=args=>verifyR5CoordinatorRequest({...args,key});
 const worker=createAuthenticatedCanonicalLabWorker({
  enabled:true,
  target:{project_ref:LAB,url:API,database_host:'aws-1-us-east-2.pooler.supabase.com',pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:pub,fetchImpl:authFetch,versions,codeVersion:code,expectedLoginRole:'multiplan_stage7_isolated_login',
  verifyCoordinatorRequest:sign,assertAdmission,database
 });
 const harness=createStage7CheckpointHarness({enabled:true,window,target:{project_ref:LAB},publishableKey:pub,
  fetchImpl:authFetch,verifyCoordinatorRequest:sign,assertAdmission,database,loadSeed:async()=>null});
 async function send(handler,pathname,operation){
  const body=JSON.stringify({operation,delivery:'coordinator',run_id:run,attempt_id:attempt});
  const headers=await createR5CoordinatorHeaders({key,pathname,nonce:randomUUID(),rawBody:body});
  return handler(new Request(API+pathname,{method:'POST',headers:{authorization:token,...headers},body}));
 }
 for (const [handler,path,op] of [[worker,R5_COORDINATOR_FUNCTION_PATH,'read_bundle'],[harness,R5_COORDINATOR_CHECKPOINT_PATH,'continue_dynamic_attempt']]){
  const rejected=await send(handler,path,op);
  assert.equal(rejected.status,403);
  assert.equal((await rejected.json()).code,'RECOVERY_FORBIDDEN');
 }
 assert.equal(dbCalls,0);
 values.MULTIPLAN_PLAN_RUN_TEST_RUN_ID=run;
 assert.doesNotThrow(()=>assertAdmission({owner,run_id:run}));
 assert.throws(()=>assertR5WindowScope(env,{owner,run_id:run},Date.parse(window.expiresAt)),/RECOVERY_FORBIDDEN/);
 await send(worker,R5_COORDINATOR_FUNCTION_PATH,'read_bundle');
 await send(harness,R5_COORDINATOR_CHECKPOINT_PATH,'continue_dynamic_attempt');
 assert.equal(dbCalls,2);
});
