// PostgreSQL 17.12 integration for the dynamic checkpoint-harness path.
// Only loopback PostgreSQL is used; Auth and coordinator requests are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import postgres from '../artifacts/preflight-tools/deno-cache/npm/registry.npmjs.org/postgres/3.4.3/src/index.js';
import {createStage7CheckpointHarness,CHECKPOINT_RPC_ALLOWLIST} from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/checkpoint-core.mjs';
import {createR5CoordinatorHeaders,verifyR5CoordinatorRequest,R5_COORDINATOR_CHECKPOINT_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {signR5IdentityAssertion} from '../supabase/functions/_shared/r5-identity-assertion.mjs';
import {createR5PrivateLocalTransport,createSyntheticR5LocalOwnershipBoundary} from '../shadow/pipeline-v1/r5-private-local-transport.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle} from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {sources} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {canonical,hash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';

const enabled=process.env.MULTIPLAN_STAGE7_R5_DYNAMIC_PG==='1';
const HOST='127.0.0.1',PORT=55449,DB='stage7_r5_security_v2_final',LAB='uttzuegoegquowakyfoh';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const pg=(user='postgres')=>postgres(`postgres://${user}@${HOST}:${PORT}/${DB}`,{max:2,prepare:false,connect_timeout:5,idle_timeout:3});
const sha=x=>createHash('sha256').update(x).digest('hex');
const uuidSql=x=>`'${x}'::uuid`;
const safeName=()=>`s7_teacher_${randomUUID().replaceAll('-','')}`;

function dynamicFixture(owner,runId,attemptId,requestId){
 const source=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
 const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture_version:'R5_DYNAMIC_POSTGRES_V1'};
 const codeVersion=sha('r5-dynamic-postgres-test-code-v1');
 const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:runId}),owner,run_id:runId,versions,code_version:codeVersion,sources:source,sources_hash:hash(source),source_bindings:sourceBinding(source)};
 const requestHash=hash({contract:'R5_TEST_INITIALIZATION_V1',run_id:runId,attempt_id:attemptId,request_id:requestId});
 const checkpoint={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings:{owner,run_id:runId,attempt_id:attemptId,sources_hash:hash(source),versions,code_version:codeVersion,canonical_context_hash:hash(context),execution_options_hash:sha('r5-dynamic-options-v1')},sources:source,graph_id:randomUUID(),stages:{},review_state:null,final:null,initialization:{version:'R5_INITIAL_ATTEMPT_V1',request_id:requestId,attempt_id:attemptId,request_hash:requestHash,input_hash:hash({run_id:runId,request_hash:requestHash,sources_hash:hash(source),versions}),sources_hash:hash(source)}};
 return {source,versions,codeVersion,context,checkpoint,requestHash};
}

test('dynamic continuation persists and recovers one PENDING operation through real PostgreSQL 17 RPCs',{skip:!enabled,timeout:300000},async t=>{
 const admin=pg(),teacherA=safeName(),teacherB=safeName(),loginUrls=new Map(),tokenA=`Bearer ${'synthetic-local-teacher-a-'.repeat(3)}`,tokenB=`Bearer ${'synthetic-local-teacher-b-'.repeat(3)}`,tokenActors=new Map([[tokenA,A],[tokenB,B]]);
 const coordinatorKey=randomBytes(32).toString('base64url'),identityKey=randomBytes(32),kid=`r5-dynamic-${randomUUID()}`;
 const identityEnv={get:name=>name==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?kid:name==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?identityKey.toString('base64url'):undefined};
 const coordinatorEnv={get:name=>name==='MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64'?coordinatorKey:undefined};
 const setupRuns=[],transports=[],rpcCalls=[];let databaseTransactions=0,providers=0,priorActiveKids=[];
 const keyHex=identityKey.toString('hex');
 try{
  const version=(await admin`select current_setting('server_version') as v`)[0].v;
  assert.equal(version,'17.12');
  assert.deepEqual([...CHECKPOINT_RPC_ALLOWLIST].sort(),['acquire','append_stage_state','create_stage_attempt','read_stage_attempt','read_state']);
  await admin.unsafe(`CREATE ROLE ${teacherA} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT NOBYPASSRLS`);
  await admin.unsafe(`CREATE ROLE ${teacherB} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT NOBYPASSRLS`);
  await admin.unsafe(`GRANT authenticated TO ${teacherA} WITH ADMIN FALSE, INHERIT FALSE, SET TRUE`);
  await admin.unsafe(`GRANT authenticated TO ${teacherB} WITH ADMIN FALSE, INHERIT FALSE, SET TRUE`);
  t.diagnostic('synthetic teacher roles created and granted SET-only authenticated membership');
  loginUrls.set(A,`postgres://${teacherA}@${HOST}:${PORT}/${DB}`);loginUrls.set(B,`postgres://${teacherB}@${HOST}:${PORT}/${DB}`);
  for(const [owner,runId] of [[A,randomUUID()],[B,randomUUID()]]){
   setupRuns.push({owner,runId});
   await admin`insert into auth.users(id) values(${owner}::uuid) on conflict do nothing`;
   const input={fixture:'R5_DYNAMIC_POSTGRES_V1',owner,run_id:runId};
   await admin`insert into public.plan_runs(run_id,user_id,input_json,request_hash) values(${runId}::uuid,${owner}::uuid,${input}::jsonb,${sha(canonical(input))})`;
  }
  t.diagnostic('synthetic Auth and plan_runs rows prepared');
  priorActiveKids=(await admin`select key_id from multiplan_recovery_isolated.r5_identity_assertion_keys where active`).map(x=>x.key_id);
  await admin`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=false where active`;
  await admin`insert into multiplan_recovery_isolated.r5_identity_assertion_keys(key_id,hmac_secret,active) values(${kid},decode(${keyHex},'hex'),true)`;

  const boundary=createSyntheticR5LocalOwnershipBoundary({postgres,loginUrls,tokenActors});
  const checkedA=await boundary.verify({authorization:tokenA,run_id:setupRuns.find(x=>x.owner===A).runId});
  assert.equal(checkedA.owner,A);
  await assert.rejects(boundary.verify({authorization:tokenB,run_id:setupRuns.find(x=>x.owner===A).runId}),/R5_LOCAL_RLS_OWNERSHIP_DENIED/);
  t.diagnostic('authenticated ownership and cross-owner RLS verified on PostgreSQL');
  const realAuthFetch=async(input,init)=>{
   const request=input instanceof Request?input:new Request(input,init),u=new URL(request.url),authorization=request.headers.get('authorization')??'',actor=tokenActors.get(authorization);
   if(!actor)return Response.json({code:'AUTH_INVALID'},{status:401});
   if(u.pathname==='/auth/v1/user')return Response.json({id:actor,aud:'authenticated'});
   if(u.pathname!=='/rest/v1/plan_runs')throw Error('UNEXPECTED_AUTH_ROUTE');
   const runId=u.searchParams.get('run_id')?.replace(/^eq\./,'')??'',userId=u.searchParams.get('user_id')?.replace(/^eq\./,'')??'';
   const ownerClient=postgres(loginUrls.get(actor),{max:1,prepare:false,connect_timeout:5,idle_timeout:2});
   try{
    const rows=await ownerClient.begin(async tx=>{
     await tx.unsafe('SET LOCAL ROLE authenticated');
     await tx`select set_config('request.jwt.claim.sub',${actor},true),set_config('request.jwt.claims',${JSON.stringify({sub:actor,role:'authenticated',aud:'authenticated'})},true)`;
     return tx`select run_id::text,user_id::text from public.plan_runs where run_id=${runId}::uuid and user_id=${userId}::uuid limit 1`;
    });
    return Response.json(rows);
   }finally{await ownerClient.end({timeout:2});}
  };
  const profileUrl=profile=>`postgres://${profile==='canonical'?'multiplan_stage7_isolated_login':'multiplan_stage7_checkpoint_login'}@${HOST}:${PORT}/${DB}`;
  const makeTransport=(profile,identity,attemptId,nonce)=>{
   const tr=createR5PrivateLocalTransport({postgres,url:profileUrl(profile),profile,identity,attempt_id:attemptId,env:identityEnv,labOnly:true,assertionNonce:nonce});transports.push(tr);return tr;
  };
  const transaction=async(identity,fn,attemptId,scopes,nonce)=>{
   databaseTransactions++;
   const client=pg('multiplan_stage7_checkpoint_login');
   try{return await client.begin(async tx=>{
    await tx.unsafe('SET LOCAL ROLE multiplan_recovery_checkpoint_executor');
    const txid=(await tx`select pg_current_xact_id()::text as txid`)[0].txid;
    const assertion=await signR5IdentityAssertion({env:identityEnv,subject:identity.owner,runId:identity.run_id,attemptId,transactionId:txid,scopes,nonce});
    await tx`select set_config('multiplan.r5.identity_assertion',${assertion},true)`;
    const [role]=await tx`select current_user as effective_role,session_user as login,
     (select rolsuper from pg_roles where rolname=current_user) as role_super,
     (select rolbypassrls from pg_roles where rolname=current_user) as role_bypass,
     pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') as login_can_set_owner,
     (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='multiplan_recovery_isolated' and c.relkind in ('r','p') and (has_table_privilege(current_user,c.oid,'SELECT') or has_table_privilege(current_user,c.oid,'INSERT') or has_table_privilege(current_user,c.oid,'UPDATE') or has_table_privilege(current_user,c.oid,'DELETE'))) as table_privileges,
     (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='multiplan_recovery_isolated' and has_function_privilege(current_user,p.oid,'EXECUTE')) as rpc_count`;
    assert.equal(role.effective_role,'multiplan_recovery_checkpoint_executor');assert.equal(role.login,'multiplan_stage7_checkpoint_login');
    assert.equal(role.role_super,false);assert.equal(role.role_bypass,false);assert.equal(role.login_can_set_owner,false);assert.equal(Number(role.table_privileges),0);assert.equal(Number(role.rpc_count),5);
    return await fn({query:async(sql,parameters=[])=>{
     const m=/^SELECT json_build_object\('lab_result',multiplan_recovery_isolated\.([a-z_]+)\((.*)\)\);$/s.exec(sql);
     if(!m||!CHECKPOINT_RPC_ALLOWLIST.includes(m[1]))throw Error('LOCAL_CHECKPOINT_RPC_DENIED');
     rpcCalls.push(m[1]);
     // Execute the generated statement unchanged against PostgreSQL. No SQL or
     // function result is synthesized by this adapter.
     return await tx.unsafe(sql,parameters);
    }});
   });}catch(error){t.diagnostic(`database_error code=${error?.code??'none'} message=${error?.message??'none'}`);throw error;}finally{await client.end({timeout:3});}
  };
  const now=Date.now(),window={enabled:'1',startsAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+240000).toISOString()};
  const handler=createStage7CheckpointHarness({enabled:true,window,ackLossProbeEnabled:true,target:{project_ref:LAB},publishableKey:'sb_publishable_synthetic_local_only',fetchImpl:realAuthFetch,verifyCoordinatorRequest:args=>verifyR5CoordinatorRequest({...args,key:coordinatorKey}),loadSeed:async()=>null,database:{project_ref:LAB,transaction}});
  const signed=async(body,authorization=tokenA)=>{
   const raw=JSON.stringify(body),headers={authorization,'content-type':'application/json'};
   if(['initialize_stage_attempt','continue_dynamic_attempt'].includes(body.operation))Object.assign(headers,await createR5CoordinatorHeaders({key:coordinatorKey,pathname:R5_COORDINATOR_CHECKPOINT_PATH,nonce:randomUUID(),rawBody:raw}));
   return handler(new Request(`https://${LAB}.supabase.co${R5_COORDINATOR_CHECKPOINT_PATH}`,{method:'POST',headers,body:raw}));
  };
  const runA=setupRuns.find(x=>x.owner===A).runId,runB=setupRuns.find(x=>x.owner===B).runId;
  const identityA=await boundary.verify({authorization:tokenA,run_id:runA});
  await assert.rejects(boundary.verify({authorization:tokenB,run_id:runA}),/R5_LOCAL_RLS_OWNERSHIP_DENIED/);
  const attemptId=randomUUID(),initRequestId=randomUUID(),fixture=dynamicFixture(A,runA,attemptId,initRequestId);
  const canonicalTransport=makeTransport('canonical',identityA,attemptId,randomUUID());
  const canonicalStore=createLabPostgresCanonicalContext({transport:canonicalTransport,runId:runA,attemptId,labOnly:true,initialize:true});
  await canonicalStore.exclusive(async io=>io.write(fixture.context));
  await canonicalTransport.close();
  const initialized=await signed({operation:'initialize_stage_attempt',delivery:'coordinator',run_id:runA,attempt_id:attemptId,request_id:initRequestId,canonical_context:fixture.context,checkpoint:fixture.checkpoint});
  const initBody=await initialized.json();assert.equal(initialized.status,201,JSON.stringify(initBody));assert.equal(initBody.status,'CREATED');assert.equal(initBody.revision,1);
  const crossBefore=databaseTransactions;
  const crossOwner=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:runA,attempt_id:attemptId},tokenB);
  assert.equal(crossOwner.status,404);assert.equal((await crossOwner.json()).code,'LAB_OWNED_RUN_NOT_FOUND');assert.equal(databaseTransactions,crossBefore);

  const verifyRaw=async id=>{
   const state=await admin`select revision,payload,payload_sha256 from multiplan_recovery_isolated.checkpoints where attempt_id=${id}::uuid order by revision desc limit 1`;
   const ops=await admin`select request_id,family,input_hash,registered_revision from multiplan_recovery_isolated.operations where attempt_id=${id}::uuid order by registered_revision,request_id`;
   if(state.length){assert.equal(sha(state[0].payload),state[0].payload_sha256);assert.equal(hash(JSON.parse(state[0].payload).data),JSON.parse(state[0].payload).digest);}
   return {state:state[0]??null,ops};
  };
  const first=await verifyRaw(attemptId);assert.equal(Number(first.state.revision),1);assert.equal(first.ops.length,0);
  const expireLease=async id=>{const rows=await admin`update multiplan_recovery_isolated.attempts set lease_until=clock_timestamp()-interval '1 second' where attempt_id=${id}::uuid returning attempt_id`;assert.equal(rows.length,1);};
  await expireLease(attemptId);
  const lost=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:runA,attempt_id:attemptId,drop_ack:true});
  const lostBody=await lost.json();assert.equal(lost.status,503,JSON.stringify(lostBody));assert.equal(lostBody.code,'LAB_ACK_DROPPED_AFTER_COMMIT');assert.equal(lostBody.operation_state,'RESERVED');assert.match(lostBody.request_id,/^[a-f0-9-]{36}$/i);
  let persisted=await verifyRaw(attemptId);assert.equal(Number(persisted.state.revision),2);assert.equal(persisted.ops.length,1);assert.equal(persisted.ops[0].request_id,lostBody.request_id);assert.equal(persisted.ops[0].family,'METHODOLOGY');
  const appendedBefore=rpcCalls.filter(x=>x==='append_stage_state').length;
  const recovered=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:runA,attempt_id:attemptId});const recoveredBody=await recovered.json();
  assert.equal(recovered.status,200);assert.equal(recoveredBody.status,'ALREADY_PERSISTED');assert.equal(recoveredBody.operation_state,'RESERVED');assert.equal(recoveredBody.request_id,lostBody.request_id);assert.equal(recoveredBody.revision,2);
  assert.equal(rpcCalls.filter(x=>x==='append_stage_state').length,appendedBefore,'same request recovery must not append a duplicate');

  await expireLease(attemptId);
  const acquiredResponse=await signed({operation:'acquire',run_id:runA,attempt_id:attemptId}),acquired=await acquiredResponse.json();
  assert.equal(acquiredResponse.status,200);assert.equal(acquired.status,'LEASE_ACQUIRED');assert.ok(Number(acquired.fence)>1);
  const alternate=await signed({operation:'append_alternate_request_probe',run_id:runA,attempt_id:attemptId,holder_id:acquired.holder_id,fence:acquired.fence,revision:acquired.revision});
  assert.equal(alternate.status,409);assert.equal((await alternate.json()).code,'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY');
  persisted=await verifyRaw(attemptId);assert.equal(Number(persisted.state.revision),2);assert.equal(persisted.ops.length,1);

  const sent=await signed({operation:'append_stage_state',run_id:runA,attempt_id:attemptId,holder_id:acquired.holder_id,fence:acquired.fence,revision:2,state:'SENT'});assert.equal(sent.status,200);assert.equal((await sent.json()).revision,3);
  await expireLease(attemptId);
  const acquiredUnknownResponse=await signed({operation:'acquire',run_id:runA,attempt_id:attemptId}),acquiredUnknown=await acquiredUnknownResponse.json();
  assert.equal(acquiredUnknownResponse.status,200);assert.equal(acquiredUnknown.status,'LEASE_ACQUIRED');
  const unknown=await signed({operation:'append_stage_state',run_id:runA,attempt_id:attemptId,holder_id:acquiredUnknown.holder_id,fence:acquiredUnknown.fence,revision:3,state:'UNKNOWN'});
  assert.equal(unknown.status,200);assert.equal((await unknown.json()).revision,4);
  const blockedRetry=await signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:runA,attempt_id:attemptId}),blockedBody=await blockedRetry.json();
  assert.equal(blockedRetry.status,200);assert.equal(blockedBody.status,'ALREADY_PERSISTED');assert.equal(blockedBody.operation_state,'UNKNOWN');assert.equal(blockedBody.request_id,lostBody.request_id);assert.equal(blockedBody.blocked,true);
  const alternateUnknown=await signed({operation:'append_alternate_request_probe',run_id:runA,attempt_id:attemptId,holder_id:acquiredUnknown.holder_id,fence:acquiredUnknown.fence,revision:4});
  assert.equal(alternateUnknown.status,409);assert.equal((await alternateUnknown.json()).code,'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY');
  persisted=await verifyRaw(attemptId);assert.equal(Number(persisted.state.revision),4);assert.equal(persisted.ops.length,1);assert.equal(persisted.ops[0].request_id,lostBody.request_id);
  const checkpointTransport=makeTransport('canonical',identityA,attemptId,randomUUID());
  const bundle=await readLabPostgresRecoveryBundle({transport:checkpointTransport,runId:runA,attemptId,labOnly:true});await checkpointTransport.close();
  assert.equal(bundle.revision,4);assert.equal(bundle.operations.length,1);assert.equal(bundle.operations[0].request_id,lostBody.request_id);assert.equal(bundle.operations[0].family,'METHODOLOGY');
  assert.equal(bundle.checkpoint.data.review_state.data.families.METHODOLOGY.status,'PENDING');
  assert.equal(bundle.checkpoint.data.provider_operations[lostBody.request_id].state,'UNKNOWN');
  assert.equal(hash(bundle.context.data.sources),fixture.context.sources_hash);assert.equal(bundle.checkpoint.data.bindings.canonical_context_hash,hash(bundle.context.data));
  assert.equal(providers,0,'this reservation-only cycle must not call any provider');

  // Independent attempt on the same owner's run: two real PostgreSQL
  // transactions contend to reserve an identical dynamic operation.
  const identityB=await boundary.verify({authorization:tokenB,run_id:runB});
  const raceAttempt=randomUUID(),raceInitId=randomUUID(),raceFixture=dynamicFixture(B,runB,raceAttempt,raceInitId);
  const raceCanonicalTransport=makeTransport('canonical',identityB,raceAttempt,randomUUID());
  await createLabPostgresCanonicalContext({transport:raceCanonicalTransport,runId:runB,attemptId:raceAttempt,labOnly:true,initialize:true}).exclusive(io=>io.write(raceFixture.context));
  await raceCanonicalTransport.close();
  const raceInit=await signed({operation:'initialize_stage_attempt',delivery:'coordinator',run_id:runB,attempt_id:raceAttempt,request_id:raceInitId,canonical_context:raceFixture.context,checkpoint:raceFixture.checkpoint},tokenB);
  assert.equal(raceInit.status,201);await expireLease(raceAttempt);
  const appendStart=rpcCalls.filter(x=>x==='append_stage_state').length;
  const race=await Promise.all([
   signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:runB,attempt_id:raceAttempt},tokenB),
   signed({operation:'continue_dynamic_attempt',delivery:'coordinator',run_id:runB,attempt_id:raceAttempt},tokenB),
  ]);
  const raceBodies=await Promise.all(race.map(x=>x.json()));
  assert.ok(race.every(x=>[200,409].includes(x.status)));
  assert.ok(race.some(x=>x.status===200));
  for(let i=0;i<race.length;i++)if(race[i].status===409)assert.equal(raceBodies[i].code,'RECOVERY_BUSY');
  assert.ok(rpcCalls.filter(x=>x==='append_stage_state').length-appendStart<=1,'concurrent requests publish at most one checkpoint');
  const racePersisted=await verifyRaw(raceAttempt);assert.equal(racePersisted.ops.length,1);assert.equal(Number(racePersisted.state.revision),2);
  assert.equal(raceBodies.filter(x=>x.request_id&&x.request_id!==raceBodies.find(y=>y.request_id)?.request_id).length,0);
  const raceOperationId=racePersisted.ops[0].request_id;assert.ok(raceBodies.every(x=>!x.request_id||x.request_id===raceOperationId));
  const finalRead=await signed({operation:'read_state',run_id:runB,attempt_id:raceAttempt},tokenB);const finalReadBody=await finalRead.json();
  assert.equal(finalRead.status,200);assert.equal(finalReadBody.revision,2);assert.equal(finalReadBody.checkpoint_sha256,racePersisted.state.payload_sha256);
  assert.equal(providers,0);
  t.diagnostic(`pg=${version} schema=final6+R5+V2 actual_rpc_calls=${rpcCalls.length} operations=${persisted.ops.length}/1 primary_revision=1->2->3->4 ack_loss=503/resolved_same_id=true alternate_id=409 unknown=BLOCKED A_owner=PASS B_cross_owner=404 concurrency_statuses=${race.map((x,i)=>`${x.status}:${raceBodies[i].code??raceBodies[i].status}`).join(',')} concurrency_revision=${racePersisted.state.revision} concurrent_operation_rows=${racePersisted.ops.length} sha256=${persisted.state.payload_sha256} providers=${providers}`);
 }finally{
  for(const tr of transports)try{await tr.close();}catch{}
  try{
   await admin`delete from multiplan_recovery_isolated.r5_identity_assertion_keys where key_id=${kid}`;
   if(priorActiveKids.length)await admin`update multiplan_recovery_isolated.r5_identity_assertion_keys set active=true where key_id=any(${priorActiveKids}::text[])`;
   await admin`delete from public.plan_runs where run_id=any(${setupRuns.map(x=>x.runId)}::uuid[])`;
  const existingTeachers=await admin`select rolname from pg_roles where rolname=any(${[teacherA,teacherB]}::text[])`;
  for(const row of existingTeachers){await admin.unsafe(`REVOKE authenticated FROM ${row.rolname}`);await admin.unsafe(`DROP ROLE ${row.rolname}`);}
  }finally{await admin.end({timeout:4});}
 }
});
