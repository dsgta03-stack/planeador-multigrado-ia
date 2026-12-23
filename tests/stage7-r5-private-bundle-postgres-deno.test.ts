import postgres from 'npm:postgres@3.4.3';
import {assertR5WindowScope} from '../supabase/functions/_shared/r5-window-scope.mjs';
import { createV18CanonicalHandler } from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/v18-adapter.mjs';
import { createR5CoordinatorHeaders } from '../supabase/functions/_shared/r5-coordinator-auth.mjs';

const get=(name:string)=>Deno.env.get(name)??'';
const url=get('R5_DENO_CANONICAL_DB_URL'),rlsA=get('R5_DENO_RLS_A_URL'),rlsB=get('R5_DENO_RLS_B_URL');
const ownerA=get('R5_DENO_OWNER_A'),ownerB=get('R5_DENO_OWNER_B'),run=get('R5_DENO_RUN_ID'),runB=get('R5_DENO_RUN_B'),attempt=get('R5_DENO_ATTEMPT_ID');
const tokenA=get('R5_DENO_TOKEN_A'),tokenB=get('R5_DENO_TOKEN_B'),kid=get('R5_DENO_ASSERTION_KID'),assertionKey=get('R5_DENO_ASSERTION_KEY_B64'),coordinatorKey=get('R5_DENO_COORDINATOR_KEY_B64');
const versions=JSON.parse(get('R5_DENO_VERSIONS_JSON'));
const codeVersion=get('R5_DENO_CODE_VERSION');
const ref='uttzuegoegquowakyfoh',path='/functions/v1/multiplan-stage7-worker-canonical-r5-lab';
const expectedLogin='multiplan_stage7_isolated_login';
const actorByToken=new Map([[tokenA,ownerA],[tokenB,ownerB]]);
const env={get:(name:string)=>name==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?kid:name==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?assertionKey:undefined};

Deno.test('Deno HTTP worker reads full bundle from real PostgreSQL 17.12 with synthetic Auth and RLS fixture',async()=>{
 if([url,rlsA,rlsB,ownerA,ownerB,run,runB,attempt,tokenA,tokenB,kid,assertionKey,coordinatorKey,codeVersion].some(x=>!x))throw Error('R5_LOCAL_DENO_PG_FIXTURE_REQUIRED');
 const publishableKey='sb_publishable_synthetic_local_test_only';let workerDbCalls=0,rlsChecks=0,safeFailure='',rlsFailure='',workerDbFailure='',roleSummary:any=null;const authPaths:string[]=[];
 const fakeAuthAndRls=async(input:string|URL|Request,init?:RequestInit)=>{
  const request=input instanceof Request?input:new Request(input,init),u=new URL(request.url),authorization=request.headers.get('authorization')??'',actor=actorByToken.get(authorization);authPaths.push(u.pathname);
  if(!actor)return Response.json({code:'AUTH_INVALID'},{status:401});
  if(u.pathname==='/auth/v1/user')return Response.json({id:actor,aud:'authenticated'});
  if(u.pathname==='/rest/v1/plan_runs'){
   rlsChecks++;
   const target=u.searchParams.get('run_id')?.replace(/^eq\./,'')??'';
   let connection;
   try{connection=postgres(actor===ownerA?rlsA:rlsB,{max:1,prepare:false,ssl:false,idle_timeout:2});}
   catch(error){rlsFailure=(error as {code?:string;name?:string}).code??(error as Error).name;throw error;}
   try{
    let rows;
    try{rows=await connection.begin(async tx=>{
     await tx.unsafe('SET LOCAL ROLE authenticated');
     await tx`select set_config('request.jwt.claim.sub',${actor},true),set_config('request.jwt.claims',${JSON.stringify({sub:actor,role:'authenticated',aud:'authenticated'})},true)`;
     return tx`select run_id::text,user_id::text from public.plan_runs where run_id=${target}::uuid limit 1`;
    });}catch(error){rlsFailure=(error as {code?:string;name?:string}).code??(error as Error).name;throw error;}
    return Response.json(rows);
   }finally{await connection.end({timeout:2});}
  }
  throw Error('R5_HTTP_TEST_UNEXPECTED_AUTH_PATH');
 };
 const asIsolatedWorker=async(owner:string,runId:string,attemptId:string,scopes:string[],operation:(tx:any)=>Promise<unknown>,nonce?:string)=>{
  workerDbCalls++;
  const connection=postgres(url,{max:1,prepare:false,ssl:false,idle_timeout:2});
  try{return await connection.begin(async tx=>{
   await tx.unsafe('SET LOCAL ROLE multiplan_recovery_canonical_executor');
   const txid=(await tx`select pg_current_xact_id()::text as txid`)[0].txid;
   const {signR5IdentityAssertion}=await import('../supabase/functions/_shared/r5-identity-assertion.mjs');
   const assertion=await signR5IdentityAssertion({env,subject:owner,runId,attemptId,transactionId:txid,scopes,nonce});
   await tx`select set_config('multiplan.r5.identity_assertion',${assertion},true)`;
   roleSummary=(await tx`select current_user as effective_role,session_user as login,
    (select rolcanlogin from pg_roles where rolname=current_user) as executor_canlogin,
    (select rolbypassrls from pg_roles where rolname=current_user) as executor_bypass,
    (select rolcanlogin from pg_roles where rolname=session_user) as login_canlogin,
    (select rolinherit from pg_roles where rolname=session_user) as login_inherit,
    pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') as can_set_owner,
    pg_has_role(session_user,'multiplan_recovery_isolated_executor','SET') as can_set_broad,
    pg_has_role(session_user,'multiplan_recovery_checkpoint_executor','SET') as can_set_checkpoint,
    has_function_privilege(current_user,'multiplan_recovery_isolated.read_bundle(uuid,uuid)','EXECUTE') as can_read_bundle,
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='multiplan_recovery_isolated' and has_function_privilege(current_user,p.oid,'EXECUTE')) as function_count,
    (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='multiplan_recovery_isolated' and c.relkind in ('r','p') and has_table_privilege(current_user,c.oid,'SELECT')) as table_read_count,
    current_setting('multiplan.r5.identity_assertion',true) is not null as assertion_present`)[0];
   return await operation(tx);
  });}catch(error){workerDbFailure=(error as {code?:string;name?:string}).code??(error as Error).name;throw error;}finally{await connection.end({timeout:2});}
 };
 // v18-adapter wires Auth, same-bearer RLS lookup and the actual handler. The
 // injectable v18 primitive is the only local adaptation: it uses the
 // production R5 role, assertion signer and PostgreSQL RPC on loopback.
 const scope=new Map([['SUPABASE_URL','https://'+ref+'.supabase.co'],['MULTIPLAN_R5_PERSISTENT_LAB_MODE','1'],['MULTIPLAN_R5_LAB_ALLOWED_USERS',ownerA]]);
 const wrapped=createV18CanonicalHandler({v18:{verifyTeacher:async(request:Request)=>actorByToken.get(request.headers.get('authorization')??'')??null,
   asIsolatedWorker},
  env:{get:(name:string)=>name==='SUPABASE_PUBLISHABLE_KEYS'?JSON.stringify({default:publishableKey}):name==='MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'?'aws-1-us-east-2.pooler.supabase.com':name==='MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64'?coordinatorKey:undefined},fetchImpl:fakeAuthAndRls,enabled:true,
  assertAdmission:(identity:{owner:string;run_id:string})=>assertR5WindowScope(scope,identity),
  versions,codeVersion,loadOriginalSources:async()=>null,onSafeFailure:(code:string)=>{safeFailure=code;},
 });
 const server=Deno.serve({hostname:'127.0.0.1',port:0},wrapped),address=server.addr as Deno.NetAddr;
 try{
  const body=JSON.stringify({operation:'read_bundle',run_id:run,attempt_id:attempt,delivery:'coordinator'}),headers=await createR5CoordinatorHeaders({key:coordinatorKey,nonce:crypto.randomUUID(),rawBody:body});
  const response=await fetch(`http://127.0.0.1:${address.port}${path}`,{method:'POST',headers:{authorization:tokenA,'content-type':'application/json',...headers},body});
  const result=await response.json();
  if(response.status!==200||result.code!=='LAB_PRIVATE_BUNDLE'||result.private_bundle?.run_id!==run||result.private_bundle?.attempt_id!==attempt||!result.private_bundle?.canonical?.payload||!result.private_bundle?.checkpoint?.payload||!Array.isArray(result.private_bundle?.operations))throw Error(`R5_DENO_PG_PRIVATE_READ_FAILED:${response.status}:${result.code??'NO_CODE'}:${safeFailure}:${rlsFailure}:${workerDbFailure}:${authPaths.join(',')}:${JSON.stringify(roleSummary)}`);
  if(response.headers.get('cache-control')?.toLowerCase().includes('no-store')!==true||response.headers.has('access-control-allow-origin'))throw Error('R5_DENO_PG_RESPONSE_POLICY_FAILED');
  if(workerDbCalls!==1||rlsChecks!==1)throw Error('R5_DENO_PG_AUTH_RLS_COUNT_FAILED');
  const replay=await fetch(`http://127.0.0.1:${address.port}${path}`,{method:'POST',headers:{authorization:tokenA,'content-type':'application/json',...headers},body});
  const replayResult=await replay.json();
  // SQLSTATE 42501 is a definitive refusal, not an uncertain transport failure.
  if(replay.status!==403||replayResult.code!=='RECOVERY_FORBIDDEN'||workerDbFailure!=='42501'||replayResult.private_bundle!==undefined)
   throw Error('R5_DENO_PG_COORDINATOR_REPLAY_NOT_REJECTED_'+replay.status+'_'+String(workerDbFailure).replace(/[^0-9A-Z]/g,'').slice(0,5));
  const crossBody=JSON.stringify({operation:'read_bundle',run_id:runB,attempt_id:attempt,delivery:'coordinator'}),crossHeaders=await createR5CoordinatorHeaders({key:coordinatorKey,nonce:crypto.randomUUID(),rawBody:crossBody});
  const before=workerDbCalls,cross=await fetch(`http://127.0.0.1:${address.port}${path}`,{method:'POST',headers:{authorization:tokenA,'content-type':'application/json',...crossHeaders},body:crossBody});
  if(cross.status!==404||workerDbCalls!==before)throw Error('R5_DENO_PG_CROSS_OWNER_NOT_DENIED');
  const publicBody=JSON.stringify({operation:'read_bundle',run_id:run,attempt_id:attempt}),publicResponse=await fetch(`http://127.0.0.1:${address.port}${path}`,{method:'POST',headers:{authorization:tokenA,'content-type':'application/json'},body:publicBody}),publicResult=await publicResponse.json();
  if(publicResponse.status!==200||publicResult.code!=='LAB_EVIDENCE_BLOCKED'||publicResult.private_bundle!==undefined||publicResult.canonical?.payload!==undefined)throw Error('R5_DENO_PG_PUBLIC_PAYLOAD_EXPOSED');
 }finally{await server.shutdown();}
});
