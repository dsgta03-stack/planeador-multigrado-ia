import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fixture} from './fixtures/stage-recovery-synthetic.mjs';
import {createStage7CheckpointHarness,CHECKPOINT_RPC_ALLOWLIST} from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/checkpoint-core.mjs';
import {verifyExistingRecoveryOwner} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/recovery-ownership.mjs';
import {createIsolatedOwnershipBoundary,assertIsolatedTarget} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/ownership-boundary.mjs';
import {createAuthenticatedCanonicalLabWorker,isAllowedLabOperationQuery} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/worker-core.mjs';
import {createV18CanonicalHandler} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/v18-adapter.mjs';
import {createV18Primitives as canonicalPrimitives} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/v18-primitives.mjs';
import {createV18Primitives as checkpointPrimitives} from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/v18-primitives.mjs';
import {canonical,hash} from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/contracts.mjs';
const ROOT='supabase/functions/';
const LAB='uttzuegoegquowakyfoh',API=`https://${LAB}.supabase.co`;
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RUN_A='11111111-1111-4111-8111-111111111111',RUN_B='22222222-2222-4222-8222-222222222222';
const ATT_A='33333333-3333-4333-8333-333333333333',ATT_B='44444444-4444-4444-8444-444444444444';
const REQ='sessiongraph-review-methodology-55555555-5555-4555-8555-555555555555';
const ALT='sessiongraph-review-methodology-66666666-6666-4666-8666-666666666666';
const CODE='a'.repeat(64),INPUT='b'.repeat(64),REQUEST='c'.repeat(64),sha=s=>createHash('sha256').update(s).digest('hex');
const role='multiplan_recovery_canonical_executor';
const roleQuery={effective_role:role,login:'multiplan_stage7_isolated_login',login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,login_canlogin:true,executor_super:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,executor_replication:false,executor_canlogin:false,can_set_owner:false,can_set_broad_executor:false,can_set_checkpoint_executor:false,executor_can_set_owner:false,executor_can_set_broad_executor:false,executor_can_set_checkpoint_executor:false,can_put:true,can_read_context:true,can_read_bundle:true,can_create_stage:false,can_acquire:false,can_append_stage:false,can_read_state:false,table_read:false,table_insert:false,checkpoint_update:false,identity_assertion_present:true,direct_table_privilege_count:0,callable_isolated_function_count:3};
function canonicalSql(){return [
 `SELECT multiplan_recovery_isolated.read_canonical_context('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222') AS lab_result;`,
 `SELECT multiplan_recovery_isolated.read_bundle('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222') AS lab_result;`,
 `SELECT multiplan_recovery_isolated.put_canonical_context('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',convert_from(decode('abcd','hex'),'UTF8'),convert_from(decode('${'b'.repeat(64)}','hex'),'UTF8'),convert_from(decode('ef01','hex'),'UTF8')) AS lab_result;`
];}
function seed(owner,run_id,attempt_id){
 const sources={test_fixture:'SYNTHETIC_ONLY',constraints:{fixture:true},curriculum:{fixture:true},methodology:{fixture:true}};
 const cv={canonical_store:'POSTGRES_CANONICAL_V1'},bindings={owner,run_id,attempt_id,sources_hash:hash(sources),canonical_context_hash:'d'.repeat(64),code_version:CODE,critical_input_hash:INPUT,versions:cv};
 return {owner,run_id,attempt_id,sources,bindings,versions:{checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:CODE,canonical_versions:cv},request_id:REQ,alternate_request_id:ALT,input_hash:INPUT,request_hash:REQUEST,graph_id:`synthetic-${attempt_id}`};
}
function fakeDatabase(seeds){
 const attempts=new Map(),heads=new Map(),leases=new Map(),operations=new Map(),counts={create:0,acquire:0,append:0,read:0,queries:[]};let queue=Promise.resolve();
 const transaction=(identity,fn)=>{const run=queue.then(()=>fn({query:async(sql)=>{
  counts.queries.push(sql);
  if(!/^SELECT json_build_object\('lab_result',multiplan_recovery_isolated\.(?:create_stage_attempt|acquire|append_stage_state|read_state|read_stage_attempt)\(/.test(sql)||/;\s*\S/.test(sql))throw Object.assign(Error('LAB_RPC_NOT_ALLOWED'),{code:'LAB_RPC_NOT_ALLOWED'});
  const call=/multiplan_recovery_isolated\.([a-z_]+)\(/.exec(sql)?.[1];
  const uuids=[...sql.matchAll(/'([0-9a-f-]{36})'(?:::uuid)?/gi)].map(x=>x[1]);
  const attemptId=call==='read_stage_attempt'?uuids[1]:uuids[0];
  if(call==='read_stage_attempt'){const a=attempts.get(attemptId);return [{lab_result:a??null}];}
  if(call==='read_state'){counts.read++;const a=attempts.get(attemptId);if(!a)throw Object.assign(Error('RECOVERY_FORBIDDEN'),{code:'RECOVERY_FORBIDDEN'});return [{lab_result:heads.get(attemptId)??{revision:0,bindings:a.bindings,versions:a.versions,payload:null,payload_sha256:null,finished:false,resumable:false}}];}
  if(call==='create_stage_attempt'){
   counts.create++;if(attempts.has(attemptId))throw Object.assign(Error('duplicate attempt'),{code:'23505'});
   const vals=[...sql.matchAll(/decode\('([0-9a-f]+)','hex'\)/g)].map(x=>JSON.parse(Buffer.from(x[1],'hex').toString()));
   const [sources,bindings,versions]=vals;const s=seeds.find(x=>x.attempt_id===attemptId);
   if(!s||hash(sources)!==hash(s.sources)||hash(bindings)!==hash(s.bindings)||hash(versions)!==hash(s.versions))throw Error('seed mismatch');
   attempts.set(attemptId,{attempt_id:attemptId,run_id:s.run_id,owner_id:s.owner,bindings:s.bindings,versions:s.versions,sources_hash:s.bindings.sources_hash,revision:0,finished:false});return [{lab_result:null}];
  }
  if(call==='acquire'){
   counts.acquire++;const holder=uuids[1],revision=Number(/acquire\([^,]+,[^,]+,(\d+)/.exec(sql)?.[1]);const a=attempts.get(attemptId),head=heads.get(attemptId);const current=Number(head?.revision??0);
   if(!a||current!==revision)throw Object.assign(Error('STALE_RECOVERY_REVISION'),{code:'STALE_RECOVERY_REVISION'});
   const old=leases.get(attemptId);if(old&&old.until>Date.now())throw Object.assign(Error('RECOVERY_BUSY'),{code:'RECOVERY_BUSY'});
   const fence=(old?.fence??0)+1,lease={holder,fence,until:Date.now()+60000};leases.set(attemptId,lease);return [{lab_result:{revision,fence,lease_until:new Date(lease.until).toISOString()}}];
  }
  if(call==='append_stage_state'){
   counts.append++;const m=/append_stage_state\('([0-9a-f-]{36})'::uuid,'([0-9a-f-]{36})'::uuid,(\d+),(\d+),convert_from\(decode\('([0-9a-f]+)'/.exec(sql);if(!m)throw Error('bad append SQL');
   const [,aid,holder,fenceText,revText,payloadHex]=m,payload=Buffer.from(payloadHex,'hex').toString(),fence=Number(fenceText),revision=Number(revText);
   const a=attempts.get(aid),head=heads.get(aid)??{revision:0},lease=leases.get(aid);if(!a||!lease||lease.holder!==holder||lease.fence!==fence||lease.until<=Date.now()||head.revision!==revision)throw Object.assign(Error('STALE_RECOVERY_LEASE'),{code:'STALE_RECOVERY_LEASE'});
   const digestMatches=[...sql.matchAll(/'([0-9a-f]{64})'/g)].map(x=>x[1]).at(-1);if(sha(payload)!==digestMatches)throw Object.assign(Error('CHECKPOINT_DIGEST_MISMATCH'),{code:'CHECKPOINT_DIGEST_MISMATCH'});
   const data=JSON.parse(payload).data;for(const [id,op]of Object.entries(data.provider_operations??{})){
    const prior=operations.get(id);if(prior&&(prior.attempt_id!==aid||prior.family!==op.family||prior.input_hash!==op.input_hash))throw Object.assign(Error('PROVIDER_RESERVATION_CONFLICT'),{code:'PROVIDER_RESERVATION_CONFLICT'});
    if(op.supersedes){const prev=operations.get(op.supersedes);if(!prev||prev.state!=='FAILED')throw Object.assign(Error('UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY'),{code:'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY'});}
    if(prior&&prior.state!==op.state&&!((prior.state==='RESERVED'&&op.state==='SENT')||(prior.state==='SENT'&&op.state==='UNKNOWN')))throw Object.assign(Error('INVALID_PROVIDER_TRANSITION'),{code:'INVALID_PROVIDER_TRANSITION'});
   }
   const next=revision+1;for(const [id,op]of Object.entries(data.provider_operations??{}))operations.set(id,{attempt_id:aid,family:op.family,input_hash:op.input_hash,state:op.state});
   const row={revision:next,bindings:a.bindings,versions:a.versions,payload,payload_sha256:digestMatches,finished:false,resumable:false};heads.set(aid,row);a.revision=next;return [{lab_result:next}];
  }
  throw Object.assign(Error('LAB_RPC_NOT_ALLOWED'),{code:'LAB_RPC_NOT_ALLOWED'});
 }}));queue=run.catch(()=>{});return run;};
 return {project_ref:LAB,transaction,attempts,heads,leases,operations,counts,expire:id=>{const l=leases.get(id);if(l)l.until=Date.now()-1;}};
}
function setupHarness({ackLossProbeEnabled=true,windowMinutes=5}={}){
 const sa=seed(A,RUN_A,ATT_A),sb=seed(B,RUN_B,ATT_B),seeds=[sa,sb],tokens={['tokA'.padEnd(48,'x')]:A,['tokB'.padEnd(48,'x')]:B},fetches=[],db=fakeDatabase(seeds);
 const fetchImpl=async(url,opts)=>{const u=new URL(url);fetches.push({url:u.origin+u.pathname,authorization:opts.headers.authorization,method:opts.method});if(u.origin!==API)throw Error('NON_LAB_EGRESS');const actor=tokens[opts.headers.authorization?.slice(7)];if(u.pathname==='/auth/v1/user')return Response.json(actor?{id:actor,aud:'authenticated'}:{},{status:actor?200:401});if(u.pathname==='/rest/v1/plan_runs'){const q=u.searchParams,run=q.get('run_id')?.slice(3),owner=q.get('user_id')?.slice(3);const row=[{run_id:RUN_A,user_id:A},{run_id:RUN_B,user_id:B}].find(x=>x.run_id===run&&x.user_id===owner&&owner===actor);return Response.json(row?[row]:[]);}throw Error('LAB_PATH_NOT_ALLOWED');};
 const now=Date.now(),window={enabled:'1',startsAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+windowMinutes*60000).toISOString()};
 const handler=createStage7CheckpointHarness({enabled:true,window,target:{project_ref:LAB},publishableKey:'sb_publishable_synthetic',fetchImpl,database:db,loadSeed:async(id,attempt)=>seeds.find(s=>s.owner===id.owner&&s.run_id===id.run_id&&s.attempt_id===attempt)??null,ackLossProbeEnabled,});
 const call=async({actor=A,runId=RUN_A,attemptId=ATT_A,operation='read_state',extra={},authorization=true}={})=>{const token=actor===A?'tokA'.padEnd(48,'x'):'tokB'.padEnd(48,'x');const req=new Request('http://local.test/checkpoint',{method:'POST',headers:authorization?{authorization:`Bearer ${token}`}:{},body:JSON.stringify({operation,run_id:runId,attempt_id:attemptId,...extra})});const res=await handler(req);return {status:res.status,body:await res.json()};};
 return {handler,call,db,fetches,seeds,window};
}

test('R5 canonical HTTP accepts only three isolated RPCs and rejects production/legacy targets',async()=>{
 const [read,readBundle,put]=canonicalSql();for(const sql of [read,readBundle,put])assert.equal(isAllowedLabOperationQuery(sql),true);
 for(const bad of [read.replace('multiplan_recovery_isolated.','multiplan_recovery.'),read+' SELECT 1;',read.replace('read_canonical_context','acquire')])assert.equal(isAllowedLabOperationQuery(bad),false);
 assert.throws(()=>assertIsolatedTarget({project_ref:'dvcrwzxznuqongutnifn',url:'https://dvcrwzxznuqongutnifn.supabase.co',database_host:'db.dvcrwzxznuqongutnifn.supabase.co',sslmode:'verify-full',authorized_isolated:true}),/ISOLATED_TARGET_REQUIRED/);
 assert.throws(()=>createIsolatedOwnershipBoundary({target:{project_ref:LAB,url:API,database_host:`db.${LAB}.supabase.co`,sslmode:'verify-full',authorized_isolated:true},executorRole:'multiplan_recovery_isolated_executor'}),/ISOLATED_EXECUTOR_ROLE_REQUIRED/);
});

test('R5 canonical worker is disabled by default and both function configs require verify_jwt',async()=>{
 const response=await createAuthenticatedCanonicalLabWorker()(new Request('http://local.test',{method:'POST',body:'{}'}));
 assert.equal(response.status,404);assert.equal((await response.json()).code,'LAB_CANONICAL_WORKER_DISABLED');
 const config=readFileSync('supabase/config.toml','utf8');
 for(const name of ['multiplan-stage7-worker-canonical-r5-lab','multiplan-stage7-checkpoint-harness-r5-lab']){
  assert.match(config,new RegExp(`\\[functions\\.${name.replaceAll('-','\\-')}\\]\\s+verify_jwt = true`));
 }
 const canonicalEntry=readFileSync(ROOT+'multiplan-stage7-worker-canonical-r5-lab/index.ts','utf8'),harnessEntry=readFileSync(ROOT+'multiplan-stage7-checkpoint-harness-r5-lab/index.ts','utf8');
 assert.match(canonicalEntry,/MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED.*!==\s*'1'/);assert.match(harnessEntry,/MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED.*!==\s*'1'/);
 const legacyEntry=readFileSync(ROOT+'multiplan-stage7-worker-isolated-r4-lab/index.ts','utf8');assert.match(legacyEntry,/MULTIPLAN_STAGE7_CANONICAL_ENABLED.*!==\s*'1'/);assert.doesNotMatch(legacyEntry,/MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED/);
});

test('R5 owner verifier has no production fallback and uses same JWT for Auth and RLS',async()=>{
 const seen=[];const tok='Bearer '+''.padEnd(48,'x');const fetchImpl=async(url,opts)=>{seen.push({url:new URL(url).origin+new URL(url).pathname,auth:opts.headers.authorization});return new URL(url).pathname==='/auth/v1/user'?Response.json({id:A,aud:'authenticated'}):Response.json([{run_id:RUN_A,user_id:A}]);};
 assert.deepEqual(await verifyExistingRecoveryOwner({authorization:tok,run_id:RUN_A,publishableKey:'sb_publishable_test',supabaseUrl:API,fetchImpl}),{owner:A,run_id:RUN_A});
 assert.equal(seen.length,2);assert.ok(seen.every(x=>x.url.startsWith(API)));assert.ok(seen.every(x=>x.auth===tok));
 await assert.rejects(verifyExistingRecoveryOwner({authorization:tok,run_id:RUN_A,publishableKey:'sb_publishable_test',supabaseUrl:'https://dvcrwzxznuqongutnifn.supabase.co',fetchImpl}),/RECOVERY_AUTH_CONFIGURATION_REQUIRED/);
 assert.ok(seen.every(x=>!x.url.includes('dvcrwzxznuqongutnifn')));
});

test('R5 database transports require the LAB Session Pooler IPv4 host, project-scoped login, port 5432 and TLS',()=>{
 const cases=[
  [canonicalPrimitives,'MULTIPLAN_STAGE7_CANONICAL_DB_URL','multiplan_stage7_isolated_login'],
  [checkpointPrimitives,'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL','multiplan_stage7_checkpoint_login'],
 ];
 for(const [factory,key,login] of cases){
  const pooler='aws-1-us-east-2.pooler.supabase.com',valid=`postgresql://${login}.${LAB}:synthetic-only@${pooler}:5432/postgres?sslmode=verify-full`;
  const env={get:name=>name===key?valid:name==='MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'?pooler:null};
  assert.match(factory({env,fetchImpl:async()=>{throw Error('unused');},postgres:()=>{throw Error('unused');}}).dbUrl(),new RegExp(`^postgresql://${login}\\.${LAB}:`));
  for(const bad of [valid.replace(pooler,'aws-0-example.pooler.supabase.com'),valid.replace(pooler,'db.dvcrwzxznuqongutnifn.supabase.co'),valid.replace(':5432/',':6543/'),valid.replace('sslmode=verify-full','sslmode=disable'),valid.replace(`${login}.${LAB}`,`other_login.${LAB}`)]){
   const invalidEnv={get:name=>name===key?bad:name==='MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'?pooler:null};
   assert.throws(()=>factory({env:invalidEnv,fetchImpl:async()=>{},postgres:()=>{}}).dbUrl(),/WORKER_DB_CONFIG_INVALID/);
  }
 }
});

test('R5 PostgreSQL adapters SET only their distinct least-privilege roles with verified TLS',async()=>{
 const profiles=[
  {factory:canonicalPrimitives,envKey:'MULTIPLAN_STAGE7_CANONICAL_DB_URL',login:'multiplan_stage7_isolated_login',role:'multiplan_recovery_canonical_executor',count:3,marker:`MULTIPLAN_STAGE7_ISOLATED:${LAB}:6e9f447abbefa0dc34d9fabe85fe2036a732c8b5a2bf4c51776d048cf58f2f02`},
  {factory:checkpointPrimitives,envKey:'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL',login:'multiplan_stage7_checkpoint_login',role:'multiplan_recovery_checkpoint_executor',count:5,marker:`MULTIPLAN_STAGE7_ISOLATED:${LAB}:6e9f447abbefa0dc34d9fabe85fe2036a732c8b5a2bf4c51776d048cf58f2f02`},
 ];
 for(const p of profiles){
  const assertionKey=Buffer.alloc(32,7).toString('base64url'),sqlCalls=[],pooler='aws-1-us-east-2.pooler.supabase.com',env={get:key=>key===p.envKey?`postgresql://${p.login}.${LAB}:synthetic-only@${pooler}:5432/postgres?sslmode=verify-full`:key==='MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'?pooler:key==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?'test-kid':key==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?assertionKey:null};let options;
  const row={effective_role:p.role,login:p.login,actor:A,installation:p.marker,identity_assertion_present:true,direct_table_privilege_count:0,callable_isolated_function_count:p.count,login_canlogin:true,executor_canlogin:false};
  for(const k of ['login_super','login_bypass','login_createdb','login_createrole','login_replication','login_inherit','executor_super','executor_bypass','executor_createdb','executor_createrole','executor_replication','executor_inherit','executor_can_set_owner','executor_can_set_broad_executor','executor_can_set_checkpoint_executor','executor_can_set_canonical_executor','can_set_owner','can_set_broad_executor','can_set_checkpoint_executor','can_set_canonical_executor','can_put','can_read_context','can_read_bundle','can_create_stage','can_acquire','can_append_stage','can_read_state','can_read_attempt','direct_table_read','direct_table_insert','direct_checkpoint_update'])row[k]=false;
  for(const k of ['can_put','can_read_context','can_read_bundle'])if(p.count===3)row[k]=true;
  for(const k of ['can_create_stage','can_acquire','can_append_stage','can_read_state','can_read_attempt'])if(p.count===5)row[k]=true;
  const tx=async(strings,...values)=>{const sql=strings.join('?');sqlCalls.push(sql);return sql.includes('effective_role')?[row]:sql.includes('pg_current_xact_id')?[{txid:'99112233'}]:[];};
  tx.unsafe=async(sql)=>{sqlCalls.push(sql);return [];};
  const postgres=(_url,opts)=>{options=opts;return {begin:async fn=>fn(tx),end:async()=>{}};};
  const primitives=p.factory({env,fetchImpl:async()=>Response.json({}),postgres});
  assert.equal(await primitives.asIsolatedWorker(A,RUN_A,ATT_A,['read_state'],async()=> 'ok'),'ok');
  assert.ok(sqlCalls.includes(`SET LOCAL ROLE ${p.role}`));assert.ok(sqlCalls.some(s=>s.includes('pg_current_xact_id')));assert.ok(sqlCalls.some(s=>s.includes('identity_assertion')));assert.equal(options.ssl.rejectUnauthorized,true);assert.match(options.ssl.ca??'',/BEGIN CERTIFICATE/);assert.equal(options.ssl.servername,pooler);assert.equal(options.max,1);
  if(p.count===5){
   const roleSql=sqlCalls.find(s=>s.includes('effective_role'))??'';
   assert.match(roleSql,/as can_put/i);assert.match(roleSql,/as can_read_context/i);assert.match(roleSql,/as can_read_bundle/i);
   assert.match(roleSql,/::integer as direct_table_privilege_count/i);assert.match(roleSql,/::integer as callable_isolated_function_count/i);
  }
 }
 assert.notEqual(profiles[0].login,profiles[1].login);assert.notEqual(profiles[0].role,profiles[1].role);
});

test('R5 canonical handler commits only through three RPCs and all outbound requests stay in LAB',async()=>{
 const sources=structuredClone(fixture().src),targets=[],queries=[],roles=[],authTokens=[];let saved=null;
 const env={get:key=>key==='SUPABASE_PUBLISHABLE_KEYS'?JSON.stringify({default:'sb_publishable_test'}):key==='SUPABASE_URL'?API:key==='MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'?'aws-1-us-east-2.pooler.supabase.com':null};
 const v18={verifyTeacher:async request=>{authTokens.push(request.headers.get('authorization'));return A;},asIsolatedWorker:async(actor,runId,attemptId,scopes,fn)=>{
  assert.equal(actor,A);assert.equal(runId,RUN_A);assert.equal(attemptId,ATT_A);assert.deepEqual(scopes,['put_canonical_context','read_canonical_context']);return fn({unsafe:async(sql)=>{
   queries.push(sql);if(sql.startsWith('SET LOCAL ROLE')){roles.push(sql);return [];}
   if(sql.includes('FROM pg_roles'))return [structuredClone(roleQuery)];
   if(sql.includes('set_config'))return [];
   assert.equal(isAllowedLabOperationQuery(sql),true,'closed SQL allowlist');
   const op=sql.match(/multiplan_recovery_isolated\.([a-z_]+)\(/)?.[1];
   if(op==='put_canonical_context'){
    const vals=[...sql.matchAll(/decode\('([a-f0-9]+)','hex'\)/g)].map(m=>Buffer.from(m[1],'hex').toString());
    saved={payload:vals[0],payload_sha256:vals[1]};return [{lab_result:saved}];
   }
   if(op==='read_canonical_context')return [{lab_result:saved}];
   throw Error('unexpected RPC');
  }});
 }};
 const fetchImpl=async(url,options)=>{const parsed=new URL(url);targets.push(parsed.origin+parsed.pathname);assert.equal(parsed.origin,API);return Response.json([{run_id:RUN_A,user_id:A}]);};
 const handler=createV18CanonicalHandler({v18,env,fetchImpl,enabled:true,versions:{canonical_store:'POSTGRES_CANONICAL_V1'},codeVersion:CODE,loadOriginalSources:async identity=>identity.owner===A&&identity.run_id===RUN_A&&identity.attempt_id===ATT_A?sources:null});
 const response=await handler(new Request('http://local.test',{method:'POST',headers:{authorization:'Bearer '+''.padEnd(48,'x')},body:JSON.stringify({operation:'put_canonical_context',run_id:RUN_A,attempt_id:ATT_A})}));
 const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));assert.equal(body.generation_authorized,false);assert.ok(saved);assert.ok(roles.every(x=>x==='SET LOCAL ROLE multiplan_recovery_canonical_executor'));assert.ok(queries.filter(x=>x.startsWith('SELECT multiplan_recovery_isolated.')).every(isAllowedLabOperationQuery));assert.deepEqual(targets,[`${API}/rest/v1/plan_runs`]);assert.ok(authTokens.every(x=>x==='Bearer '+''.padEnd(48,'x')));assert.doesNotMatch(JSON.stringify(body),/Bearer|sb_publishable|constraints_hash/);
});

test('checkpoint harness stays off without a valid short UTC window and performs zero Auth/DB calls',async()=>{
 const s=setupHarness(),disabled=createStage7CheckpointHarness({enabled:false,target:{project_ref:LAB},database:s.db,loadSeed:async()=>null});
 const r=await disabled(new Request('http://local.test',{method:'POST',body:'{}'}));assert.equal(r.status,404);assert.equal(s.db.counts.queries.length,0);
 const expired=createStage7CheckpointHarness({enabled:true,target:{project_ref:LAB},database:s.db,loadSeed:async()=>null,window:{enabled:'1',startsAt:'2026-11-25T00:00:00',expiresAt:'2026-11-25T00:20:00Z'}});
 assert.equal((await expired(new Request('http://local.test',{method:'POST',body:'{}'}))).status,404);assert.equal(s.fetches.length,0);
});

test('checkpoint HTTP denies missing JWT, cross-owner run and arbitrary SQL/body fields',async()=>{
 const s=setupHarness();assert.equal((await s.call({authorization:false})).status,401);
 const invalid=await s.handler(new Request('http://local.test',{method:'POST',headers:{authorization:`Bearer ${'z'.repeat(48)}`},body:JSON.stringify({operation:'read_state',run_id:RUN_A,attempt_id:ATT_A})}));assert.equal(invalid.status,401);assert.equal(s.db.counts.create,0);
 assert.equal((await s.call({actor:B,runId:RUN_A,attemptId:ATT_A})).body.code,'LAB_OWNED_RUN_NOT_FOUND');
 assert.equal((await s.call({actor:A,runId:RUN_B,attemptId:ATT_B})).body.code,'LAB_OWNED_RUN_NOT_FOUND');
 assert.equal(s.db.counts.create,0);
 const injected=await s.call({operation:'create_stage_attempt',extra:{sql:'DROP TABLE plan_runs'}});assert.equal(injected.status,400);assert.equal(s.db.counts.create,0);
 const claimed=await s.call({operation:'create_stage_attempt',extra:{owner_id:B,claims:{sub:B}}});assert.equal(claimed.status,400);assert.equal(s.db.counts.create,0);
 assert.ok(CHECKPOINT_RPC_ALLOWLIST.every(n=>['create_stage_attempt','acquire','append_stage_state','read_state','read_stage_attempt'].includes(n)));
 assert.deepEqual([...new Set(s.db.counts.queries.map(q=>/multiplan_recovery_isolated\.([a-z_]+)\(/.exec(q)?.[1]).filter(Boolean))].sort(),[]);
});

test('checkpoint transport failures fail closed without retry or provider dispatch',async()=>{
 let authFetches=0,dbCalls=0;
 const seedA=seed(A,RUN_A,ATT_A),window={enabled:'1',startsAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()};
 const make=fetchImpl=>createStage7CheckpointHarness({enabled:true,window,target:{project_ref:LAB},publishableKey:'sb_publishable_synthetic',fetchImpl,database:{project_ref:LAB,transaction:async()=>{dbCalls++;throw Error('synthetic db transport failure');}},loadSeed:async()=>seedA});
 const authFailure=make(async()=>{authFetches++;throw Error('synthetic TLS/DNS failure');});
 const req=()=>new Request('http://local.test',{method:'POST',headers:{authorization:`Bearer ${'t'.repeat(48)}`},body:JSON.stringify({operation:'create_stage_attempt',run_id:RUN_A,attempt_id:ATT_A})});
 const first=await authFailure(req());assert.equal(first.status,503);assert.equal(authFetches,1);assert.equal(dbCalls,0);
 const dbFailure=make(async url=>{authFetches++;const path=new URL(url).pathname;return path==='/auth/v1/user'?Response.json({id:A,aud:'authenticated'}):Response.json([{run_id:RUN_A,user_id:A}]);});
 const second=await dbFailure(req());assert.equal(second.status,503);assert.equal(dbCalls,1);assert.equal(authFetches,3);
 assert.doesNotMatch(await first.text(),/synthetic|TLS|DNS/);assert.doesNotMatch(await second.text(),/synthetic|database/);
});

test('PostgreSQL deadlock SQLSTATE maps to the stable busy response without exposing database text',async()=>{
 const s=setupHarness();s.db.transaction=async()=>{throw Object.assign(Error('deadlock detected'),{code:'40P01'});};
 const response=await s.call({operation:'read_state'});
 assert.equal(response.status,409);assert.equal(response.body.code,'RECOVERY_BUSY');
 assert.doesNotMatch(JSON.stringify(response.body),/deadlock|SQLSTATE|40P01/i);
});

test('attempt creation reconciles by owner/run/attempt metadata and does not duplicate after ACK loss',async()=>{
 const s=setupHarness();
 const r=await s.call({operation:'create_stage_attempt'});assert.equal(r.status,201);assert.equal(r.body.status,'CREATED');assert.equal(r.body.code,'LAB_CHECKPOINT_INITIALIZED');assert.equal(s.db.counts.create,1);
 const again=await s.call({operation:'create_stage_attempt'});assert.equal(again.status,200);assert.equal(again.body.status,'ALREADY_EXISTS');assert.equal(again.body.code,'LAB_CHECKPOINT_STATE');assert.equal(s.db.counts.create,1);
 const b=await s.call({actor:B,runId:RUN_B,attemptId:ATT_B,operation:'create_stage_attempt'});assert.equal(b.status,201);assert.equal(s.db.counts.create,2);
 const concurrent=setupHarness();const both=await Promise.all([concurrent.call({operation:'create_stage_attempt'}),concurrent.call({operation:'create_stage_attempt'})]);assert.equal(both.filter(x=>x.body.status==='CREATED').length,1);assert.equal(concurrent.db.counts.create,1);
});

test('same request_id survives lost ACK, PENDING/UNKNOWN stay blocked, incompatible second id is rejected',async()=>{
 const s=setupHarness();await s.call({operation:'create_stage_attempt'});const lease=(await s.call({operation:'acquire'})).body;assert.equal(lease.status,'LEASE_ACQUIRED');
 const args={holder_id:lease.holder_id,fence:lease.fence,revision:0,state:'RESERVED',drop_ack:true};
 const lost=await s.call({operation:'append_stage_state',extra:args});assert.equal(lost.status,503);assert.equal(lost.body.code,'LAB_ACK_DROPPED_AFTER_COMMIT');assert.equal(lost.body.request_id,REQ);assert.equal(s.db.counts.append,1);assert.equal(s.db.operations.size,1);
 const reconciled=await s.call({operation:'append_stage_state',extra:args});assert.equal(reconciled.status,200);assert.equal(reconciled.body.code,'LAB_CHECKPOINT_BLOCKED');assert.equal(s.db.counts.append,1);assert.equal(reconciled.body.unresolved[0].request_id,REQ);
 const sent=await s.call({operation:'append_stage_state',extra:{...args,revision:1,state:'SENT',drop_ack:false}});assert.equal(sent.status,200);assert.equal(s.db.counts.append,2);
 const unknown=await s.call({operation:'append_stage_state',extra:{...args,revision:2,state:'UNKNOWN',drop_ack:false}});assert.equal(unknown.body.code,'LAB_CHECKPOINT_BLOCKED');assert.equal(unknown.body.unresolved[0].state,'UNKNOWN');assert.equal(unknown.body.generation_authorized,false);
  const conflict=await s.call({operation:'append_alternate_request_probe',extra:{holder_id:lease.holder_id,fence:lease.fence,revision:3}});assert.equal(conflict.status,409);assert.equal(conflict.body.code,'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY');assert.equal(s.db.counts.append,4);assert.equal(s.db.operations.size,1);assert.equal(s.db.heads.get(ATT_A).revision,3);
});

test('lease fencing allows one holder; expired lease increments fence and rejects the old holder',async()=>{
 const s=setupHarness();await s.call({operation:'create_stage_attempt'});const l1=(await s.call({operation:'acquire'})).body;assert.equal(l1.status,'LEASE_ACQUIRED');
 const busy=await s.call({operation:'acquire'});assert.equal(busy.status,409);assert.equal(busy.body.code,'RECOVERY_BUSY');
 s.db.expire(ATT_A);const l2=(await s.call({operation:'acquire'})).body;assert.equal(l2.status,'LEASE_ACQUIRED');assert.ok(l2.fence>l1.fence);
 const stale=await s.call({operation:'append_stage_state',extra:{holder_id:l1.holder_id,fence:l1.fence,revision:0,state:'RESERVED'}});assert.equal(stale.status,409);assert.equal(stale.body.code,'STALE_RECOVERY_LEASE');assert.equal(s.db.heads.get(ATT_A),undefined);assert.equal(s.db.operations.size,0);
});

test('R5 local packages and proposed SQL stay isolated and credential-free',async()=>{
 const canonicalDir=ROOT+'multiplan-stage7-worker-canonical-r5-lab/';const harnessDir=ROOT+'multiplan-stage7-checkpoint-harness-r5-lab/';
 const c=readFileSync(canonicalDir+'v18-primitives.mjs','utf8'),core=readFileSync(canonicalDir+'vendor/worker-core.mjs','utf8');
 assert.match(c,/SET LOCAL ROLE \$\{EXECUTOR\}/);assert.match(c,/MULTIPLAN_STAGE7_CANONICAL_DB_URL/);assert.match(core,/const EXECUTOR='multiplan_recovery_canonical_executor'/);
 assert.doesNotMatch(c+core,/dvcrwzxznuqongutnifn|rejectUnauthorized\s*:\s*false/);assert.match(core,/service_role/); // explicitly rejected identity, never selected
 const hcore=readFileSync(harnessDir+'checkpoint-core.mjs','utf8'),hidx=readFileSync(harnessDir+'index.ts','utf8');
 assert.match(hcore,/ROLE='multiplan_recovery_checkpoint_executor'/);assert.match(hcore,/append_stage_state/);assert.match(hidx,/MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT/);assert.doesNotMatch(hcore+hidx,/dvcrwzxznuqongutnifn|service_role|gemini|anthropic/i);
 const canonicalDb=readFileSync(canonicalDir+'v18-primitives.mjs','utf8'),checkpointDb=readFileSync(harnessDir+'v18-primitives.mjs','utf8');
 assert.match(canonicalDb,/DB_LOGIN='multiplan_stage7_isolated_login',EXECUTOR='multiplan_recovery_canonical_executor'/);
 assert.match(checkpointDb,/DB_LOGIN='multiplan_stage7_checkpoint_login',EXECUTOR='multiplan_recovery_checkpoint_executor'/);
 assert.match(core,/callable_isolated_function_count!==3/);assert.match(checkpointDb,/callable_isolated_function_count!==5/);
 assert.match(core,/can_set_checkpoint_executor/);assert.match(checkpointDb,/can_set_canonical_executor/);
 const provisioning=readFileSync('artifacts/stage7-r5/install-r5.proposed.sql','utf8'),readAttempt=readFileSync('artifacts/stage7-r5/read-stage-attempt.proposed.sql','utf8'),audit=readFileSync('artifacts/stage7-r5/audit-roles.proposed.sql','utf8'),rollback=readFileSync('artifacts/stage7-r5/rollback-roles.proposed.sql','utf8');
 assert.match(provisioning,/with admin false, inherit false, set true/);assert.match(provisioning,/nobypassrls/);assert.doesNotMatch(provisioning,/grant\b[^;]*service_role|password\s+'[^']+/i);
 assert.match(readAttempt,/superseded/i);assert.match(provisioning,/create function multiplan_recovery_isolated\.read_stage_attempt/i);
 assert.match(provisioning,/security definer/i);assert.match(provisioning,/for share/i);assert.match(provisioning,/assert_live_plan_run_owner/);assert.match(provisioning,/revoke all on function multiplan_recovery_isolated\.read_stage_attempt/i);
 assert.match(audit,/pg_auth_members/);assert.match(audit,/has_function_privilege/);assert.match(audit,/has_table_privilege/);
 assert.match(rollback,/alter role multiplan_stage7_isolated_login nologin/i);assert.match(rollback,/alter role multiplan_stage7_checkpoint_login nologin/i);assert.doesNotMatch(rollback,/delete from|truncate|drop table/i);
 const sql=readFileSync('artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql','utf8');assert.equal(sha(sql),'de3b0043c0da8acca43afe79d2ca44058f06982b041e93ab5b5ecc09a2f71255');
});

test('R5 candidate manifests cover shipped imports and pin compatible SQL contracts',()=>{
 const candidates=[
  ['supabase/functions/multiplan-stage7-worker-canonical-r5-lab/','canonical-worker-r5'],
  ['supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/','checkpoint-harness-r5'],
 ];
 const final6=readFileSync('artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql');
 const securityV2=readFileSync('artifacts/stage7-r5-security-v2-20261125/migration.sql','utf8');
 assert.match(securityV2,/CREATE TABLE multiplan_recovery_isolated\.r5_identity_assertion_uses/);
 assert.match(securityV2,/CREATE OR REPLACE FUNCTION multiplan_recovery_isolated\.current_r5_identity_assertion\(\)/);
 assert.match(securityV2,/R5_IDENTITY_ASSERTION_V2/);assert.match(securityV2,/R5_ASSERTION_REPLAY/);
 for(const [dir,name] of candidates){
  const manifest=JSON.parse(readFileSync(dir+'manifest.json','utf8'));
  assert.equal(manifest.candidate,name);
  assert.equal(manifest.sql_final6_version,'stage7_isolated_schema_r4_final6');
  assert.equal(manifest.sql_final6_sha256,sha(final6));
  assert.equal(manifest.sql_security_v2_version,'R5_SECURITY_V2');
  assert.equal(manifest.sql_security_v2_sha256,sha(readFileSync('artifacts/stage7-r5-security-v2-20261125/migration.sql')));
  for(const [relative,digest] of Object.entries(manifest.files))assert.equal(sha(readFileSync(dir+relative)),digest,`${name}:${relative}`);
  for(const [relative,digest] of Object.entries(manifest.shared_dependencies))assert.equal(sha(readFileSync(relative)),digest,`${name}:${relative}`);
  const imports=new Set();
  for(const relative of Object.keys(manifest.files).filter(path=>/\.(?:mjs|ts)$/.test(path))){
   const source=readFileSync(dir+relative,'utf8');
   for(const match of source.matchAll(/from\s+['"]\.\.\/_shared\/([^'"]+)['"]/g))imports.add('supabase/functions/_shared/'+match[1].replaceAll('\\','/'));
  }
  assert.deepEqual([...imports].sort(),Object.keys(manifest.shared_dependencies).sort(),`${name}:shared imports`);
 }
});

test('R5 authorization package pins the certified live-run guard and installer preconditions',async()=>{
 const pre=readFileSync('artifacts/stage7-r5/preflight-readonly.sql','utf8');
 const install=readFileSync('artifacts/stage7-r5/install-r5.proposed.sql','utf8');
 const final6=readFileSync('artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql','utf8');
 const ownership=readFileSync('supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/ownership-boundary.mjs','utf8');
 const ownerVerifier=readFileSync('supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/recovery-ownership.mjs','utf8');
 const primitives=readFileSync('supabase/functions/multiplan-stage7-worker-canonical-r5-lab/v18-primitives.mjs','utf8');
 assert.match(pre,/begin read only/i);assert.match(pre,/set local search_path=pg_catalog/i);assert.match(pre,/R5_PREFLIGHT_BLOCKED:LIVE_OWNER_GUARD_CERTIFICATION_MISMATCH/);
 assert.doesNotMatch(pre,/OWNER_CANNOT_VERIFY_LIVE_PLAN_RUN_UNDER_RLS/);
 assert.match(pre,/R5_PREFLIGHT_BLOCKED:UNEXPECTED_ISOLATED_FUNCTION_INVENTORY/);
 assert.match(pre,/R5_PREFLIGHT_BLOCKED:ISOLATED_TABLE_RLS_DRIFT/);assert.match(pre,/SQL_FINAL6_MARKER_MISMATCH/);
 assert.match(pre,/admin_option/);assert.match(pre,/set_option/);assert.match(pre,/pg_auth_members/);
 assert.match(pre,/admin_option and not m\.inherit_option and not m\.set_option/i);
 assert.match(pre,/r\.rolname='postgres' and r\.rolbypassrls/);
 assert.match(pre,/p\.prosecdef and p\.prokind='f'/);
 assert.match(pre,/l\.lanname='plpgsql'/);assert.match(pre,/p\.proargnames=array\['p_run'\]/);
 assert.match(pre,/p\.provolatile='v' and not p\.proisstrict and p\.proparallel='u'/);
 assert.match(pre,/p\.proconfig=array\['search_path=pg_catalog, pg_temp'\]/);
 assert.ok(pre.includes("btrim(regexp_replace(p.prosrc,'[[:space:]]+',' ','g'))"));
 assert.ok(pre.includes("btrim(regexp_replace(expected_guard_body,'[[:space:]]+',' ','g'))"));
 assert.doesNotMatch(pre,/regexp_replace\(btrim\(p\.prosrc\)/);
 assert.match(pre,/p\.oid<>guard_oid and p\.proowner<>owner_oid/);
 assert.match(pre,/c\.relowner=guard_owner_oid/);
 assert.match(pre,/has_table_privilege\(guard_owner_oid,c\.oid,'SELECT'\)/);
 assert.match(pre,/has_function_privilege\('service_role',guard_oid,'EXECUTE'\)/);
 assert.match(pre,/acl\.grantee not in \(guard_owner_oid,owner_oid,internal_executor_oid\)/);
 assert.match(pre,/multiplan_recovery_isolated_executor/);
 assert.doesNotMatch(pre,/has_function_privilege\(canonical_executor_oid,guard_oid,'EXECUTE'\)/);
 assert.doesNotMatch(pre,/has_table_privilege\('multiplan_recovery_isolated_owner','public\.plan_runs','SELECT'\)/);
 const guardSource=final6.match(/create function multiplan_recovery_isolated\.assert_live_plan_run_owner\(p_run uuid\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/i)?.[1];
 assert.ok(guardSource);assert.match(guardSource,/for share of p/i);assert.match(guardSource,/actual_owner is distinct from actor/i);
 const expectedBody=pre.match(/expected_guard_body constant text := \$r5_guard_body\$([\s\S]*?)\$r5_guard_body\$;/i)?.[1];
 const installExpectedBody=install.match(/expected_guard_body constant text := \$r5_guard_body\$([\s\S]*?)\$r5_guard_body\$;/i)?.[1];
 const normalizeSql=s=>s.trim().replace(/\s+/g,' ');
 assert.ok(expectedBody);assert.ok(installExpectedBody);
 assert.equal(normalizeSql(expectedBody),normalizeSql(guardSource));
 assert.equal(normalizeSql(installExpectedBody),normalizeSql(guardSource));
 assert.match(install,/R5_INSTALL_BLOCKED:LIVE_OWNER_GUARD_CERTIFICATION_MISMATCH/);
 assert.match(install,/set local search_path=pg_catalog/i);
 assert.ok(install.includes("btrim(regexp_replace(p.prosrc,'[[:space:]]+',' ','g'))"));
 assert.ok(install.includes("btrim(regexp_replace(expected_guard_body,'[[:space:]]+',' ','g'))"));
 assert.doesNotMatch(install,/regexp_replace\(btrim\(p\.prosrc\)/);
 assert.match(install,/p\.oid<>guard_oid and p\.proowner<>owner_oid/);
 assert.doesNotMatch(install,/OWNER_CANNOT_VERIFY_LIVE_PLAN_RUN_UNDER_RLS/);
 assert.match(install,/r\.rolname='postgres' and r\.rolbypassrls/);
 assert.match(install,/p\.proconfig=array\['search_path=pg_catalog, pg_temp'\]/);
 assert.match(install,/l\.lanname='plpgsql'/);assert.match(install,/p\.proargnames=array\['p_run'\]/);
 assert.match(install,/has_function_privilege\('anon',guard_oid,'EXECUTE'\)/);
 assert.match(install,/has_function_privilege\('authenticated',guard_oid,'EXECUTE'\)/);
 assert.match(install,/has_function_privilege\('service_role',guard_oid,'EXECUTE'\)/);
 assert.match(install,/acl\.grantee not in \(guard_owner_oid,owner_oid,internal_executor_oid\)/);
 assert.match(install,/multiplan_stage7_r5_installer/);assert.match(install,/grant multiplan_recovery_isolated_owner to multiplan_stage7_r5_installer/i);
 assert.match(install,/admin_option and not inherit_option and not set_option/i);
 assert.match(install,/set local role multiplan_stage7_r5_installer;\s*set local role multiplan_recovery_isolated_owner/i);
 assert.match(install,/revoke multiplan_recovery_isolated_owner from multiplan_stage7_r5_installer/i);
 assert.match(install,/revoke multiplan_stage7_r5_installer from postgres/i);
 assert.match(install,/drop role multiplan_stage7_r5_installer/i);
 assert.doesNotMatch(install,/grant\s+multiplan_recovery_isolated_owner\s+to\s+multiplan_stage7_(?:isolated|checkpoint)_login/i);
 assert.match(install,/assert_live_plan_run_owner\(p_run\)/);assert.match(install,/errcode='42501'/);assert.match(install,/where run_id=p_run and attempt_id=p_attempt and owner_id=u/i);assert.match(install,/for share/i);
 assert.match(final6,/current_setting\('request\.jwt\.claim\.sub'/);
 const rollback=readFileSync('artifacts/stage7-r5/rollback-roles.proposed.sql','utf8');
 assert.match(rollback,/admin_option and not inherit_option and not set_option/i);
 assert.match(final6,/security invoker/i);assert.match(final6,/security definer/i);
 assert.match(ownership,/verifyExistingRecoveryOwner/);assert.match(primitives,/\/auth\/v1\/user/);assert.match(ownerVerifier,/\/rest\/v1\/plan_runs/);
 // Only the backend-issued transaction-bound assertion reaches SQL; mutable
 // JWT claim GUCs must never become the database identity source.
 assert.match(primitives,/set_config\('multiplan\.r5\.identity_assertion'/);assert.match(primitives,/pg_current_xact_id\(\)/);assert.doesNotMatch(primitives,/set_config\('request\.jwt\.claim/);
 const checkpointCore=readFileSync('supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/vendor/worker-core.mjs','utf8');
 assert.doesNotMatch(checkpointCore,/set_config\('request\.jwt\.claim/);
});

test('PostgreSQL 17 bridge avoids self-granting ADMIN and revokes both membership paths',()=>{
 const install=readFileSync('artifacts/stage7-r5/install-r5.proposed.sql','utf8');
 const rollback=readFileSync('artifacts/stage7-r5/rollback-roles.proposed.sql','utf8');
 const pg17=readFileSync('artifacts/stage7-r5/test-role-bridge-postgres17.sql','utf8');
 for(const sql of [install,rollback]){
  assert.match(sql,/grant multiplan_stage7_r5_installer to postgres\s+with admin false, inherit false, set true/i);
  assert.doesNotMatch(sql,/grant multiplan_stage7_r5_installer to postgres\s+with admin true/i);
  assert.match(sql,/set local role multiplan_stage7_r5_installer;\s*set local role multiplan_recovery_isolated_owner/i);
  assert.match(sql,/revoke multiplan_recovery_isolated_owner from multiplan_stage7_r5_installer/i);
  assert.match(sql,/revoke multiplan_stage7_r5_installer from postgres/i);
  assert.match(sql,/drop role multiplan_stage7_r5_installer/i);
 }
 assert.match(pg17,/server_version_num.*170000/i);
 assert.match(pg17,/0LP01/);
 assert.match(pg17,/admin false, inherit false, set true/i);
 assert.match(pg17,/set local role stage7_r5_bridge_test/i);
 assert.match(pg17,/set local role stage7_r5_owner_test/i);
 assert.match(pg17,/drop role stage7_r5_bridge_test/i);
});

test('R5 security v2 SQL binds identity to a signed transaction and blocks transient supersedes',()=>{
 const sql=readFileSync('artifacts/stage7-r5-security-v2-20261125/migration.sql','utf8');
 const builder=readFileSync('artifacts/stage7-r5-security-v2-20261125/build-migration.mjs','utf8');
 assert.match(sql,/R5_IDENTITY_ASSERTION_V2/);assert.match(sql,/claims->>'txid'/);assert.match(sql,/R5_ASSERTION_REPLAY/);
 assert.match(sql,/operation_reservation_guard/);assert.match(sql,/BETWEEN 400 AND 499/);assert.match(sql,/NOT IN \(408,409,425,429\)/);
 assert.doesNotMatch(sql,/BETWEEN 400 AND 599/);assert.match(builder,/R5_IDENTITY_ASSERTION_V2/);
 assert.match(sql,/SET LOCAL ROLE multiplan_stage7_r5_security_v2_installer/);assert.match(sql,/DROP ROLE multiplan_stage7_r5_security_v2_installer/);
});
