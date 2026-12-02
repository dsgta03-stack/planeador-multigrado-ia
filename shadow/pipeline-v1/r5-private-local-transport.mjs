// PostgreSQL 17.12 disposable-LAB adapter for the existing recovery coordinator.
// Never mounted on HTTP and intentionally pinned to the local Stage 7 test DB.
import {signR5IdentityAssertion} from '../../supabase/functions/_shared/r5-identity-assertion.mjs';

const DB='stage7_r5_security_v2_final',PORT=55449,HOST='127.0.0.1',SCHEMA='multiplan_recovery_isolated';
const profiles=Object.freeze({
 canonical:Object.freeze({login:'multiplan_stage7_isolated_login',role:'multiplan_recovery_canonical_executor',rpc:new Set(['put_canonical_context','read_canonical_context','read_bundle'])}),
 checkpoint:Object.freeze({login:'multiplan_stage7_checkpoint_login',role:'multiplan_recovery_checkpoint_executor',rpc:new Set(['create_stage_attempt','acquire','append_stage_state','read_state','read_stage_attempt'])})
});
const trusted=new WeakSet();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const localScope=Symbol('stage7-local-verified-owner');
const err=code=>{throw Error(code);};

// Synthetic Auth token map + real local plan_runs RLS read. This is a LAB-only
// boundary; it does not pretend to verify a Supabase JWT.
export function createSyntheticR5LocalOwnershipBoundary({postgres,loginUrls,tokenActors}){
 if(typeof postgres!=='function'||!(loginUrls instanceof Map)||!(tokenActors instanceof Map))err('R5_LOCAL_AUTH_FIXTURE_REQUIRED');
 return Object.freeze({
  async verify({authorization,run_id}){
   if(!UUID.test(run_id??'')||typeof authorization!=='string')err('R5_LOCAL_AUTH_REQUIRED');
   const actor=tokenActors.get(authorization);
   if(!UUID.test(actor??''))err('R5_LOCAL_AUTH_INVALID');
   const loginUrl=loginUrls.get(actor);if(typeof loginUrl!=='string')err('R5_LOCAL_AUTH_INVALID');
   const db=postgres(loginUrl,{max:1,prepare:false,idle_timeout:2});
   try{
    const rows=await db.begin(async tx=>{
     await tx.unsafe('SET LOCAL ROLE authenticated');
     await tx`select set_config('request.jwt.claim.sub',${actor},true)`;
     await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:actor,role:'authenticated'})},true)`;
     return await tx`select run_id::text,user_id::text from public.plan_runs where run_id=${run_id}::uuid`;
    });
    if(rows.length!==1||rows[0].user_id!==actor)err('R5_LOCAL_RLS_OWNERSHIP_DENIED');
    const identity={owner:actor,run_id};Object.defineProperty(identity,localScope,{value:true,enumerable:true});
    Object.freeze(identity);trusted.add(identity);return identity;
   }finally{await db.end({timeout:2});}
  },
  async transaction(identity,fn){if(!trusted.has(identity))err('R5_LOCAL_VERIFIED_IDENTITY_REQUIRED');return fn(identity);}
 });
}

function statements(sql,profile){
 if(typeof sql!=='string'||sql.length>18_000_000||/--|\/\*|\*\/|\\/.test(sql))err('R5_LOCAL_SQL_DENIED');
 const parts=sql.split(';').map(x=>x.trim()).filter(Boolean);if(!parts.length||parts.length>8)err('R5_LOCAL_SQL_DENIED');
 const out=[];
 for(const part of parts){
  const m=new RegExp(`^SELECT (?:json_build_object\\('lab_result',${SCHEMA}\\.([a-z_]+)\\((.*)\\)\\)(?: AS lab_result)?|${SCHEMA}\\.([a-z_]+)\\((.*)\\)(?: AS lab_result)?)$`,'s').exec(part);
  if(!m)err('R5_LOCAL_SQL_DENIED');
  const name=m[1]||m[3];if(!profile.rpc.has(name))err('R5_LOCAL_RPC_DENIED');
  out.push({sql:part,name});
 }
 return out;
}

function checkRole(row,profile){
 const failed=[];
 if(!row||row.current_user!==profile.role)failed.push('effective_role');
 if(row?.session_user!==profile.login)failed.push('login');
 if(row?.login_canlogin!==true)failed.push('login_canlogin');
  for(const k of ['login_super','login_bypass','login_createdb','login_createrole','login_replication','login_inherit','role_super','role_bypass','role_createdb','role_createrole','role_replication','role_inherit','can_set_owner','can_set_other_executor'])if(row?.[k]!==false)failed.push(k);
 if(Number(row?.direct_table_privilege_count)!==0)failed.push('direct_table_privilege_count');
 if(Number(row?.rpc_count)!==profile.rpc.size)failed.push('rpc_count');
 for(const name of profile.rpc)if(row?.[`rpc_${name}`]!==true)failed.push(`rpc_${name}`);
 if(failed.length)err(`R5_LOCAL_ROLE_ISOLATION_FAILED:${failed.join(',')}`);
}

export function createR5PrivateLocalTransport({postgres,url,profile,identity,attempt_id,env,labOnly=false,assertionNonce}){
 const p=profiles[profile];
 let parsed;try{parsed=new URL(url);}catch{err('R5_LOCAL_DB_URL_INVALID');}
 if(labOnly!==true||!(trusted.has(identity)||identity?.[localScope]===true)||!p||parsed.protocol!=='postgres:'||parsed.hostname!==HOST||Number(parsed.port)!==PORT||parsed.pathname!==`/${DB}`||decodeURIComponent(parsed.username)!==p.login||parsed.password||parsed.search||parsed.hash||!UUID.test(identity.run_id)||!UUID.test(attempt_id)||typeof postgres!=='function'||!env?.get)err('R5_LOCAL_SCOPE_REQUIRED');
 const db=postgres(url,{max:1,prepare:false,ssl:false,connect_timeout:5,idle_timeout:5,max_lifetime:60});
 const transport=async sql=>{
  if(typeof sql!=='string'||/multiplan_recovery_(?!isolated)/.test(sql))err('R5_LOCAL_SQL_DENIED');
  const qualified=sql.replace(/\bmultiplan_recovery\./g,`${SCHEMA}.`);
  const calls=statements(qualified,p),scopeSet=new Set(calls.map(x=>x.name));
  // put_canonical_context verifies its persisted row by internally invoking the
  // authorized read RPC; include that nested SQL scope without widening HTTP.
  if(scopeSet.has('put_canonical_context'))scopeSet.add('read_canonical_context');
  const scopes=[...scopeSet];
  return db.begin(async tx=>{
   await tx.unsafe(`SET LOCAL ROLE ${p.role}`);
   const [{txid}]=await tx`select pg_current_xact_id()::text as txid`;
   const assertion=await signR5IdentityAssertion({env,subject:identity.owner,runId:identity.run_id,attemptId:attempt_id,transactionId:txid,scopes,nonce:assertionNonce});
   await tx`select set_config('multiplan.r5.identity_assertion',${assertion},true)`;
   const [role]=await tx.unsafe(`select current_user,session_user,
    (select rolcanlogin from pg_roles where rolname=session_user) as login_canlogin,
    (select rolsuper from pg_roles where rolname=session_user) as login_super,
    (select rolbypassrls from pg_roles where rolname=session_user) as login_bypass,
    (select rolcreatedb from pg_roles where rolname=session_user) as login_createdb,
    (select rolcreaterole from pg_roles where rolname=session_user) as login_createrole,
    (select rolreplication from pg_roles where rolname=session_user) as login_replication,
    (select rolinherit from pg_roles where rolname=session_user) as login_inherit,
    (select rolsuper from pg_roles where rolname=current_user) as role_super,
    (select rolbypassrls from pg_roles where rolname=current_user) as role_bypass,
    (select rolcreatedb from pg_roles where rolname=current_user) as role_createdb,
    (select rolcreaterole from pg_roles where rolname=current_user) as role_createrole,
    (select rolreplication from pg_roles where rolname=current_user) as role_replication,
    (select rolinherit from pg_roles where rolname=current_user) as role_inherit,
    pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') as can_set_owner,
    pg_has_role(session_user,'${profile==='canonical'?'multiplan_recovery_checkpoint_executor':'multiplan_recovery_canonical_executor'}','SET') as can_set_other_executor,
    (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='${SCHEMA}' and c.relkind in ('r','p') and (has_table_privilege(current_user,c.oid,'SELECT') or has_table_privilege(current_user,c.oid,'INSERT') or has_table_privilege(current_user,c.oid,'UPDATE') or has_table_privilege(current_user,c.oid,'DELETE'))) as direct_table_privilege_count,
    (select count(*) from pg_proc f join pg_namespace n on n.oid=f.pronamespace where n.nspname='${SCHEMA}' and has_function_privilege(current_user,f.oid,'EXECUTE')) as rpc_count,
    ${[...p.rpc].map(n=>`(select bool_and(has_function_privilege(current_user,p.oid,'EXECUTE')) from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='${SCHEMA}' and p.proname='${n}') as rpc_${n}`).join(',')}`);
   checkRole(role,p);
   let last=null;
   for(const call of calls){
    const rows=await tx.unsafe(call.sql);if(!rows.length)err('R5_LOCAL_RPC_RESULT_REQUIRED');
    const row=rows[0];
    if(call.sql.startsWith("SELECT json_build_object('lab_result',")){
     const wrapper=Object.values(row)[0];if(!wrapper||!Object.hasOwn(wrapper,'lab_result'))err('R5_LOCAL_RPC_RESULT_REQUIRED');last=wrapper.lab_result;
    }else last=Object.values(row)[0];
   }
   return last;
  });
 };
 transport.close=()=>db.end({timeout:3});
 Object.defineProperties(transport,{profile:{value:profile},identity:{value:Object.freeze({owner:identity.owner,run_id:identity.run_id,attempt_id})}});
 return transport;
}

export const R5_LOCAL_TEST_TARGET=Object.freeze({host:HOST,port:PORT,database:DB,schema:SCHEMA});
