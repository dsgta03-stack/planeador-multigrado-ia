// Server-only checkpoint RPC adapter. It accepts only the SQL emitted by the
// existing stage checkpoint store, connects as the restricted LAB login, and
// signs a transaction-bound identity assertion after Auth/RLS verification.
import {X509Certificate} from 'node:crypto';
import {signR5IdentityAssertion} from '../../supabase/functions/_shared/r5-identity-assertion.mjs';

const LAB='uttzuegoegquowakyfoh';
const POOLER='aws-1-us-east-1.pooler.supabase.com';
const DB_SESSION_USER='multiplan_stage7_checkpoint_login';
const LOGIN=`${DB_SESSION_USER}.${LAB}`;
const ROLE='multiplan_recovery_checkpoint_executor';
const SCHEMA='multiplan_recovery_isolated';
const RPCS=new Set(['create_stage_attempt','acquire','append_stage_state','read_state','read_stage_attempt']);
const SCOPE={
 create_stage_attempt:['create_stage_attempt','read_stage_attempt','read_state','acquire','append_stage_state'],
 read_state:['read_stage_attempt','read_state'],
 acquire:['acquire','read_stage_attempt','read_state'],
 append_stage_state:['append_stage_state','read_stage_attempt','read_state'],
 read_stage_attempt:['read_stage_attempt'],
};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=code=>Object.assign(Error(code),{code});

function validateTarget(connectionUrl,caPem){
 let url;try{url=new URL(connectionUrl);}catch{throw fail('R5_CHECKPOINT_DB_CONFIGURATION_INVALID');}
 if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!==POOLER||url.port!=='5432'||url.pathname!=='/postgres'||decodeURIComponent(url.username)!==LOGIN||!url.password||url.hash||url.searchParams.get('sslmode')!=='verify-full'||[...url.searchParams.keys()].some(k=>k!=='sslmode'))throw fail('R5_CHECKPOINT_DB_CONFIGURATION_INVALID');
 try{new X509Certificate(caPem);}catch{throw fail('R5_CHECKPOINT_CA_INVALID');}
 return url;
}

export function validateR5CheckpointPostgresTarget({connectionUrl,caPem}={}){validateTarget(connectionUrl,caPem);return true;}

function parseStatements(sql){
 if(typeof sql!=='string'||sql.length>18_000_000||/--|\/\*|\*\/|\\|\$\$|\b(?:insert|update|delete|alter|drop|create|grant|revoke|copy|do|call|set|reset|listen|notify)\b/i.test(sql))throw fail('R5_CHECKPOINT_SQL_DENIED');
 const statements=sql.split(';').map(x=>x.trim()).filter(Boolean);
 if(!statements.length||statements.length>8)throw fail('R5_CHECKPOINT_SQL_DENIED');
 return statements.map(statement=>{
  if(!/^SELECT\s+/i.test(statement))throw fail('R5_CHECKPOINT_SQL_DENIED');
  const names=[...statement.matchAll(/\bmultiplan_recovery\.([a-z_]+)\s*\(/gi)].map(x=>x[1].toLowerCase());
  if(names.length!==1||!RPCS.has(names[0]))throw fail('R5_CHECKPOINT_RPC_DENIED');
  const functions=[...statement.matchAll(/\b([a-z_][a-z0-9_]*)\s*\(/gi)].map(x=>x[1].toLowerCase());
  if(functions.some(name=>!['json_build_object','convert_from','decode'].includes(name)&&!RPCS.has(name)))throw fail('R5_CHECKPOINT_SQL_DENIED');
  // The store encodes all JSON/text as hex before interpolation. Restrict SQL
  // literals to fixed wrapper labels, UUIDs, numeric arguments, hex payloads,
  // and its fixed UTF8/hex cast labels.
  const literals=[...statement.matchAll(/'([^']*)'/g)].map(x=>x[1]);
  if(literals.some(value=>value!=='lab_result'&&value!=='hex'&&value!=='UTF8'&&!/^(?:[0-9a-f]{2})+$/i.test(value)&&!/^\d+$/.test(value)&&!UUID.test(value)))throw fail('R5_CHECKPOINT_SQL_DENIED');
  return {statement:statement.replace(/\bmultiplan_recovery\./g,`${SCHEMA}.`),rpc:names[0]};
 });
}

function verifyRole(row){
 const restricted=['login_super','login_bypass','login_createdb','login_createrole','login_replication','login_inherit','role_super','role_bypass','role_createdb','role_createrole','role_replication','role_inherit','can_set_owner','can_set_other_executor'];
 if(!row||row.current_user!==ROLE||row.session_user!==DB_SESSION_USER||row.login_canlogin!==true||Number(row.rpc_count)!==RPCS.size||Number(row.direct_table_privilege_count)!==0||restricted.some(k=>row[k]!==false)||[...RPCS].some(n=>row[`rpc_${n}`]!==true))throw fail('R5_CHECKPOINT_ROLE_ISOLATION_FAILED');
}

const ROLE_AUDIT=`select current_user,session_user,
 (select rolcanlogin from pg_catalog.pg_roles where rolname=session_user) as login_canlogin,
 (select rolsuper from pg_catalog.pg_roles where rolname=session_user) as login_super,
 (select rolbypassrls from pg_catalog.pg_roles where rolname=session_user) as login_bypass,
 (select rolcreatedb from pg_catalog.pg_roles where rolname=session_user) as login_createdb,
 (select rolcreaterole from pg_catalog.pg_roles where rolname=session_user) as login_createrole,
 (select rolreplication from pg_catalog.pg_roles where rolname=session_user) as login_replication,
 (select rolinherit from pg_catalog.pg_roles where rolname=session_user) as login_inherit,
 (select rolsuper from pg_catalog.pg_roles where rolname=current_user) as role_super,
 (select rolbypassrls from pg_catalog.pg_roles where rolname=current_user) as role_bypass,
 (select rolcreatedb from pg_catalog.pg_roles where rolname=current_user) as role_createdb,
 (select rolcreaterole from pg_catalog.pg_roles where rolname=current_user) as role_createrole,
 (select rolreplication from pg_catalog.pg_roles where rolname=current_user) as role_replication,
 (select rolinherit from pg_catalog.pg_roles where rolname=current_user) as role_inherit,
 pg_catalog.pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') as can_set_owner,
 pg_catalog.pg_has_role(session_user,'multiplan_recovery_canonical_executor','SET') as can_set_other_executor,
 (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='multiplan_recovery_isolated' and c.relkind in ('r','p') and (pg_catalog.has_table_privilege(current_user,c.oid,'SELECT') or pg_catalog.has_table_privilege(current_user,c.oid,'INSERT') or pg_catalog.has_table_privilege(current_user,c.oid,'UPDATE') or pg_catalog.has_table_privilege(current_user,c.oid,'DELETE'))) as direct_table_privilege_count,
 (select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='multiplan_recovery_isolated' and pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE')) as rpc_count,
 ${[...RPCS].map(name=>`(select coalesce(bool_and(pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE')),false) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='multiplan_recovery_isolated' and p.proname='${name}') as rpc_${name}`).join(',')}`;

export function createR5CheckpointPostgresTransport({postgresFactory,connectionUrl,caPem,identity,attemptId,env,cryptoImpl=globalThis.crypto,roleAudit=ROLE_AUDIT}={}){
 validateTarget(connectionUrl,caPem);
 if(typeof postgresFactory!=='function'||!UUID.test(identity?.owner??'')||!UUID.test(identity?.run_id??'')||!UUID.test(attemptId??'')||typeof env?.get!=='function')throw fail('R5_CHECKPOINT_DB_CONFIGURATION_INVALID');
 const client=postgresFactory(connectionUrl,{max:1,prepare:false,connect_timeout:20,idle_timeout:30,max_lifetime:300,ssl:{ca:caPem,rejectUnauthorized:true,servername:POOLER,minVersion:'TLSv1.2'}});
 let closed=false;
 const transport=async sql=>{
  if(closed)throw fail('R5_CHECKPOINT_DB_CLOSED');
  const statements=parseStatements(sql);
  const scopes=[...new Set(statements.flatMap(s=>SCOPE[s.rpc]))];
  return client.begin(async tx=>{
   await tx.unsafe(`SET LOCAL ROLE ${ROLE}`);
   const txRows=await tx.unsafe('select pg_catalog.pg_current_xact_id()::text as txid');
   const txid=String(txRows?.[0]?.txid??'');
   const assertion=await signR5IdentityAssertion({env,subject:identity.owner,runId:identity.run_id,attemptId,transactionId:txid,scopes,cryptoImpl});
   await tx`select pg_catalog.set_config('request.jwt.claim.sub',${identity.owner},true),pg_catalog.set_config('request.jwt.claims',${JSON.stringify({sub:identity.owner,role:'authenticated'})},true),pg_catalog.set_config('multiplan.r5.identity_assertion',${assertion},true)`;
   const roleRows=await tx.unsafe(roleAudit);verifyRole(roleRows?.[0]);
   let last=null;
   for(const {statement} of statements){
    const rows=await tx.unsafe(statement);
    if(!Array.isArray(rows)||rows.length!==1)throw fail('R5_CHECKPOINT_RPC_RESULT_INVALID');
    const row=rows[0];
    if(Object.hasOwn(row,'lab_result'))last=row.lab_result;
    else if(Object.keys(row).length===1&&row.json_build_object&&typeof row.json_build_object==='object'&&Object.hasOwn(row.json_build_object,'lab_result'))last=row.json_build_object.lab_result;
    else last=Object.values(row)[0];
   }
   return last;
  }).catch(error=>{
   const code=error?.code==='P0001'&&['RECOVERY_BUSY','STALE_RECOVERY_LEASE','STALE_RECOVERY_REVISION','RECOVERY_FINISHED','RECOVERY_FORBIDDEN','CHECKPOINT_DIGEST_MISMATCH','RECOVERY_VERSION_OR_BINDING_MISMATCH','INVALID_STAGE_OPERATION','INVALID_STAGE_TRANSITION','IMMUTABLE_STAGE_RESULT','PROVIDER_RESERVATION_CONFLICT','UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY','PROVIDER_OPERATIONS_UNRESOLVED','FINAL_GATES_REQUIRED','IMMUTABLE_PROVIDER_BINDING','IMMUTABLE_PROVIDER_RESULT','INVALID_PROVIDER_TRANSITION','PROVIDER_RESULT_REQUIRED','PROVIDER_RESULT_STATE_MISMATCH'].includes(error?.message)?error.message:null;
   if(code)throw fail(code);
   if(error?.code==='42501')throw fail('RECOVERY_FORBIDDEN');
   if(error?.code==='RECOVERY_BUSY')throw fail('RECOVERY_BUSY');
   throw fail('R5_CHECKPOINT_TRANSACTION_UNCONFIRMED');
  });
 };
 transport.close=async()=>{if(closed)return;closed=true;await client.end({timeout:3});};
 Object.defineProperties(transport,{profile:{value:'checkpoint'},identity:{value:Object.freeze({owner:identity.owner,run_id:identity.run_id,attempt_id:attemptId})}});
 return transport;
}

export const R5_CHECKPOINT_POSTGRES_TARGET=Object.freeze({projectRef:LAB,host:POOLER,port:5432,database:'postgres',login:LOGIN,executor:ROLE,schema:SCHEMA});
