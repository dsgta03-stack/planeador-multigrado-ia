import { createAuthenticatedCanonicalLabWorker } from '../supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/worker-core.mjs';
import { createR5CoordinatorHeaders } from '../supabase/functions/_shared/r5-coordinator-auth.mjs';
import { sources } from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import { canonical, hash, sourceBinding } from '../shadow/project-blueprint-v1/contracts.mjs';
import { createHash } from 'node:crypto';
import { validateLabPostgresRecoveryBundle } from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';

const REF='uttzuegoegquowakyfoh';
const PATH='/functions/v1/multiplan-stage7-worker-canonical-r5-lab';
const RUN='11111111-1111-4111-8111-111111111111';
const ATTEMPT='22222222-2222-4222-8222-222222222222';
const OWNER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TOKEN=`Bearer ${'synthetic-teacher-jwt-'.repeat(3)}`;
const bytes=crypto.getRandomValues(new Uint8Array(32));
const key=btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const codeVersion='a'.repeat(64);
const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture:'R5_PRIVATE_BUNDLE_HTTP_V1'};
const src=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner:OWNER,run_id:RUN}),owner:OWNER,run_id:RUN,versions,code_version:codeVersion,sources:src,sources_hash:hash(src),source_bindings:sourceBinding(src)};
const bindings={owner:OWNER,run_id:RUN,attempt_id:ATTEMPT,canonical_context_hash:hash(context),sources_hash:hash(src),versions,code_version:codeVersion};
const data={bindings,sources:src,stages:{},review_state:{data:{families:{}}},provider_operations:{}};
const checkpoint={data,digest:hash(data)};
const serializedCheckpoint=canonical(checkpoint);
const rawSha=(text:string)=>createHash('sha256').update(text,'utf8').digest('hex');
const bundle={bundle_version:'RECOVERY_BUNDLE_V1',owner_id:OWNER,run_id:RUN,attempt_id:ATTEMPT,revision:7,
 canonical:{payload:canonical(context),payload_sha256:hash(context)},
 checkpoint:{payload:serializedCheckpoint,payload_sha256:rawSha(serializedCheckpoint),digest:checkpoint.digest,bindings,versions:{checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:codeVersion,canonical_versions:versions},revision:7},operations:[]};
validateLabPostgresRecoveryBundle(bundle,RUN,ATTEMPT);

Deno.test('Deno HTTP worker returns full bundle only to signed coordinator after same-JWT Auth/RLS and SQL boundary',async()=>{
 const authz:string[]=[];let dbCalls=0;let nonceSeen='',sqlSeen='',safeFailure='';
 const createWorker:any=createAuthenticatedCanonicalLabWorker;
 const handler=createWorker({enabled:true,target:{project_ref:REF,url:`https://${REF}.supabase.co`,database_host:'aws-1-us-east-2.pooler.supabase.com',pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:'sb_publishable_synthetic_only',versions,codeVersion,expectedLoginRole:'multiplan_stage7_isolated_login',
  onSafeFailure:(code:string)=>{safeFailure=code;},
  fetchImpl:async(input:string|URL|Request,init?:RequestInit)=>{
   const url=new URL(input instanceof Request?input.url:input.toString()),h=new Headers(init?.headers);authz.push(h.get('authorization')??'');
   if(url.pathname==='/auth/v1/user')return Response.json({id:OWNER,aud:'authenticated'});
   if(url.pathname==='/rest/v1/plan_runs')return Response.json([{run_id:RUN,user_id:OWNER}]);
   throw Error('unexpected auth request');
  },
  verifyCoordinatorRequest:({request,rawBody}:{request:Request;rawBody:string})=>import('../supabase/functions/_shared/r5-coordinator-auth.mjs').then(m=>m.verifyR5CoordinatorRequest({request,rawBody,key,expectedPath:PATH,onSafeFailure:(code:string)=>{safeFailure=code;}})),
  database:{project_ref:REF,transaction:async(fn:any,identity:any,attempt:string,scopes:string[],nonce?:string)=>{
   dbCalls++;nonceSeen=nonce??'';try{return await fn({query:async(sql:string)=>{sqlSeen=sql;
    if(sql.includes('effective_role'))return [{effective_role:'multiplan_recovery_canonical_executor',login:'multiplan_stage7_isolated_login',login_canlogin:true,
     login_super:false,login_bypass:false,login_createdb:false,login_createrole:false,login_replication:false,login_inherit:false,
     executor_super:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,executor_replication:false,executor_canlogin:false,
     can_set_owner:false,can_set_broad_executor:false,can_set_checkpoint_executor:false,executor_can_set_owner:false,executor_can_set_broad_executor:false,executor_can_set_checkpoint_executor:false,
     can_put:true,can_read_context:true,can_read_bundle:true,can_create_stage:false,can_acquire:false,can_append_stage:false,can_read_state:false,
     table_read:false,table_insert:false,checkpoint_update:false,direct_table_privilege_count:0,callable_isolated_function_count:3,identity_assertion_present:true}];
    const contextRead=`SELECT multiplan_recovery_isolated.read_canonical_context('${RUN}','${ATTEMPT}') AS lab_result;`;
    const bundleRead=`SELECT multiplan_recovery_isolated.read_bundle('${RUN}','${ATTEMPT}') AS lab_result;`;
    if(sql===contextRead)return [{lab_result:bundle.canonical}];
    if(sql===bundleRead)return [{lab_result:bundle}];
    throw Error('unexpected SQL');
   }});}catch(e){sqlSeen=`ERROR:${(e as Error)?.message??'unknown'}`;throw e;}
  }}
 });
 const server=Deno.serve({hostname:'127.0.0.1',port:0},handler);const address=server.addr as Deno.NetAddr;
 try{
  const body=JSON.stringify({operation:'read_bundle',run_id:RUN,attempt_id:ATTEMPT,delivery:'coordinator'});
  const headers=await createR5CoordinatorHeaders({key,nonce:crypto.randomUUID(),rawBody:body});
  const response=await fetch(`http://127.0.0.1:${address.port}${PATH}`,{method:'POST',headers:{authorization:TOKEN,'content-type':'application/json',...headers},body});
  const json=await response.json();
  if(response.status!==200||json.code!=='LAB_PRIVATE_BUNDLE'||json.private_bundle?.canonical?.payload!==canonical(context)||json.private_bundle?.checkpoint?.payload!==serializedCheckpoint)throw Error(`private bundle delivery failed:${response.status}:${json.code??'NO_CODE'}:failure=${safeFailure}:auth=${authz.length}:db=${dbCalls}:ctx=${json.private_bundle?.canonical?.payload===canonical(context)}:cp=${json.private_bundle?.checkpoint?.payload===serializedCheckpoint}:${sqlSeen}`);
  if(response.headers.get('cache-control')?.includes('no-store')!==true||response.headers.has('access-control-allow-origin'))throw Error('private response cache/CORS policy invalid');
  if(authz.length!==2||authz.some(x=>x!==TOKEN)||nonceSeen!==headers['x-multiplan-r5-nonce'])throw Error('same JWT or replay nonce was not carried to the SQL boundary');
  if(JSON.stringify(json).includes(key)||JSON.stringify(json).includes(TOKEN))throw Error('secret leaked in response');
  const before=dbCalls;
  const denied=await fetch(`http://127.0.0.1:${address.port}${PATH}`,{method:'POST',headers:{authorization:TOKEN,'content-type':'application/json'},body});
  if(denied.status!==403||dbCalls!==before)throw Error('unsigned browser request reached private DB path');
  const tampered=JSON.stringify({operation:'read_bundle',run_id:RUN,attempt_id:'33333333-3333-4333-8333-333333333333',delivery:'coordinator'});
  const altered=await fetch(`http://127.0.0.1:${address.port}${PATH}`,{method:'POST',headers:{authorization:TOKEN,'content-type':'application/json',...headers},body:tampered});
  if(altered.status!==403||dbCalls!==before)throw Error('body tampering reached private DB path');
  const publicResponse=await fetch(`http://127.0.0.1:${address.port}${PATH}`,{method:'POST',headers:{authorization:TOKEN,'content-type':'application/json'},body:JSON.stringify({operation:'read_bundle',run_id:RUN,attempt_id:ATTEMPT})});
  const publicJson=await publicResponse.json();
  if(publicResponse.status!==200||publicJson.private_bundle!==undefined||publicJson.code!=='LAB_EVIDENCE_BLOCKED')throw Error('public teacher path exposed payload or changed blocked result');
 }finally{await server.shutdown();}
});
