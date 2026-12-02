import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const schema='multiplan_recovery_isolated';
const owner='multiplan_recovery_isolated_owner';
const executor='multiplan_recovery_isolated_executor';
const out=join(root,process.env.MULTIPLAN_STAGE7_CANDIDATE_OUT??'artifacts/stage7-isolated-schema-candidate-20261124-r4-final');
if(existsSync(out))throw Error('OUTPUT_ALREADY_EXISTS');
const read=p=>readFileSync(join(root,p),'utf8');
const sha=x=>createHash('sha256').update(x).digest('hex');
const replace=(s,from,to,label,count=1)=>{
 const actual=s.split(from).length-1;
 if(actual!==count)throw Error(`SOURCE_SHAPE_CHANGED:${label}:${actual}`);
 return s.replaceAll(from,()=>to);
};
const stripTx=s=>s.replace(/^begin;\s*$/gim,'').replace(/^commit;\s*$/gim,'').trim();
const baseSource='docs/sql/recovery-checkpoints-v1.supabase.proposed.sql';
const stageSource='docs/sql/recovery-stage-checkpoints-v1.proposed.sql';
const claimsSource='docs/sql/stage7-private-claims.sql';
const canonicalSource='artifacts/recovery-stage7-lab-canonical-20261124/migration.sql';
let base=read(baseSource),stage=read(stageSource),claims=read(claimsSource),canonicalSql=read(canonicalSource);
const tableStart='create table multiplan_recovery.attempts(';
base=base.slice(base.indexOf(tableStart));
const canonicalStart=canonicalSql.indexOf('create table multiplan_recovery.canonical_contexts(');
const canonicalEnd=canonicalSql.lastIndexOf('reset role;');
if(canonicalStart<0||canonicalEnd<=canonicalStart)throw Error('CANONICAL_SOURCE_SHAPE_CHANGED');
canonicalSql=canonicalSql.slice(canonicalStart,canonicalEnd).trim();

for(const [label,source] of [['base',base],['stage',stage],['canonical',canonicalSql]]){
 if(source.includes('public.plan_runs')&&label==='base')continue;
 if(label==='stage'&&!source.includes('public.plan_runs'))throw Error('STAGE_PLAN_RUN_BINDING_NOT_FOUND');
}

const rename=s=>s.replaceAll('multiplan_recovery_owner',owner)
 .replaceAll('multiplan_recovery_executor',executor)
 .replace(/\bmultiplan_recovery\b/g,schema)
 .replaceAll('auth.uid()',`${schema}.verified_actor_uid()`);
base=rename(base);stage=rename(stage);canonicalSql=rename(canonicalSql);claims=rename(claims);

base=replace(base,'references public.plan_runs(run_id)',`references ${schema}.run_bindings(run_id)`,'attempt run FK');
base=replace(base,
 `exists(select 1 from public.plan_runs p where p.run_id=attempts.run_id and p.user_id=(select ${schema}.verified_actor_uid()))`,
 `exists(select 1 from ${schema}.run_bindings p where p.run_id=attempts.run_id and p.owner_id=(select ${schema}.verified_actor_uid()))`,
 'attempt RLS using/check',2);
base=replace(base,
 `if ${schema}.verified_actor_uid() is null or not exists(select 1 from public.plan_runs where run_id=p_run and user_id=${schema}.verified_actor_uid())`,
 `if ${schema}.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner(p_run);\n if not exists(select 1 from ${schema}.run_bindings where run_id=p_run and owner_id=${schema}.verified_actor_uid())`,
 'create_attempt owner check');

stage=replace(stage,
 `if ${schema}.verified_actor_uid() is null or not exists(select 1 from public.plan_runs\n where run_id=p_run and user_id=${schema}.verified_actor_uid())`,
 `if ${schema}.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner(p_run);\n if not exists(select 1 from ${schema}.run_bindings\n where run_id=p_run and owner_id=${schema}.verified_actor_uid())`,
 'create_stage_attempt owner check');

canonicalSql=replace(canonicalSql,'references public.plan_runs(run_id)',`references ${schema}.run_bindings(run_id)`,'canonical run FK');
canonicalSql=replace(canonicalSql,
 `select 1 from public.plan_runs p where p.run_id=canonical_contexts.run_id\n and p.user_id=(select ${schema}.verified_actor_uid())`,
 `select 1 from ${schema}.run_bindings p where p.run_id=canonical_contexts.run_id\n and p.owner_id=(select ${schema}.verified_actor_uid())`,
 'canonical context RLS using/check',2);
canonicalSql=replace(canonicalSql,
 `if ${schema}.verified_actor_uid() is null or not exists(select 1 from public.plan_runs\n where run_id=p_run and user_id=${schema}.verified_actor_uid()) then\n raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;`,
 `if ${schema}.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner(p_run);\n if not exists(select 1 from ${schema}.run_bindings where run_id=p_run and owner_id=${schema}.verified_actor_uid()) then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;`,
 'read canonical live owner and binding');
canonicalSql=replace(canonicalSql,
 `perform 1 from public.plan_runs where run_id=p_run and user_id=u;\n if u is null or not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;`,
 `if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner(p_run);\n insert into ${schema}.run_bindings(run_id,owner_id) values(p_run,u) on conflict(run_id) do nothing;\n perform 1 from ${schema}.run_bindings where run_id=p_run and owner_id=u;\n if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;`,
 'put canonical binds worker-verified run');
canonicalSql=replace(canonicalSql,'from public.plan_runs p\n join ',`from ${schema}.run_bindings p\n join `,'bundle ownership source');
canonicalSql=replace(canonicalSql,'and p.user_id=u and a0.attempt_id=p_attempt','and p.owner_id=u and a0.attempt_id=p_attempt','bundle owner column');
canonicalSql=replace(canonicalSql,
 `if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n -- All records, including operation reservations, are captured in THIS SELECT.`,
 `if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner(p_run);\n -- All records, including operation reservations, are captured in THIS SELECT.`,
 'bundle checks live plan owner');

if(/public\.plan_runs|auth\.uid\(\)|multiplan_recovery\b/.test(base+'\n'+stage+'\n'+canonicalSql))throw Error('EXTERNAL_SCHEMA_REFERENCE_REMAINS');

const helper=`
create function ${schema}.verified_actor_uid()
returns uuid language sql stable security invoker
set search_path=pg_catalog,${schema},pg_temp
as $$
 select nullif(coalesce(
   nullif(current_setting('request.jwt.claim.sub',true),''),
   (current_setting('request.jwt.claims',true)::jsonb ->> 'sub')
 ),'')::uuid
$$;

create table ${schema}.run_bindings(
 run_id uuid primary key,
 owner_id uuid not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table ${schema}.run_bindings enable row level security;
alter table ${schema}.run_bindings force row level security;
create policy owned_run_binding on ${schema}.run_bindings for all to ${owner}
 using(owner_id=(select ${schema}.verified_actor_uid()))
 with check(owner_id=(select ${schema}.verified_actor_uid()));
`;
base=helper+'\n'+base;
base=replace(base,
 `create table ${schema}.attempts(`,
 `create table ${schema}.attempts(`,
 'attempt table marker');
base=replace(base,
 `create function ${schema}.immutable_attempt_binding() returns trigger`,
 `create trigger immutable_run_binding before update or delete on ${schema}.run_bindings for each row execute function ${schema}.immutable_row();\ncreate function ${schema}.immutable_attempt_binding() returns trigger`,
 'immutable run binding trigger');

const sourceDigest=sha(JSON.stringify({base:read(baseSource),stage:read(stageSource),claims:read(claimsSource),canonical:read(canonicalSource),ownership_guard:'LIVE_PLAN_RUN_ROW_LOCK_V2'}));
const installHead=`-- Stage 7 isolated namespace candidate. LOCAL/LAB REVIEW ONLY; not applied remotely.
-- External identity proof: the private worker must verify Supabase Auth and the
-- same-JWT RLS read of public.plan_runs before opening this executor transaction.
-- A private definer guard locks/checks the current owner row for each transaction.
-- No grants, policies, columns, FKs or triggers are added to public.plan_runs.
begin;
do $$ declare db_owner name; begin
 if to_regnamespace('${schema}') is not null or to_regrole('${owner}') is not null or to_regrole('${executor}') is not null then raise exception 'ISOLATED_STAGE7_NAME_CONFLICT'; end if;
 if to_regclass('auth.users') is null or to_regprocedure('auth.uid()') is null or to_regclass('public.plan_runs') is null then raise exception 'AUTH_AND_PLAN_RUNS_REQUIRED'; end if;
 if not exists(select 1 from pg_attribute where attrelid='public.plan_runs'::regclass and attname='run_id' and atttypid='uuid'::regtype and not attisdropped)
 or not exists(select 1 from pg_attribute where attrelid='public.plan_runs'::regclass and attname='user_id' and atttypid='uuid'::regtype and not attisdropped)
 or not exists(select 1 from pg_class where oid='public.plan_runs'::regclass and relrowsecurity) then raise exception 'PLAN_RUNS_RLS_SCHEMA_REQUIRED'; end if;
 select pg_get_userbyid(datdba) into db_owner from pg_database where datname=current_database();
 if db_owner is distinct from session_user::name or not has_database_privilege(session_user,current_database(),'CREATE') then raise exception 'TEMPORARY_OWNER_INSTALLER_PRIVILEGE_REQUIRED'; end if;
 if not exists(select 1 from pg_roles where rolname=session_user and (rolcreaterole or rolsuper)) then raise exception 'ROLE_CREATION_INSTALLER_REQUIRED'; end if;
 if not exists(select 1 from pg_roles where rolname=session_user and (rolsuper or rolbypassrls))
 or not has_column_privilege(session_user,'public.plan_runs','user_id','SELECT')
 or not has_column_privilege(session_user,'public.plan_runs','user_id','UPDATE') then raise exception 'LIVE_PLAN_RUN_LOCK_PRIVILEGE_REQUIRED'; end if;
end $$;
create role ${owner} nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
create role ${executor} nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
do $$ begin
 execute format('grant %I to %I with set true, inherit false, admin false','${owner}',session_user);
 execute format('grant create on database %I to %I',current_database(),'${owner}');
end $$;
set local role ${owner};
create schema ${schema} authorization ${owner};
revoke all on schema ${schema} from public;
alter default privileges in schema ${schema} revoke execute on functions from public;
comment on schema ${schema} is 'MULTIPLAN_STAGE7_ISOLATED:uttzuegoegquowakyfoh:${sourceDigest}';
`;
const installTail=`
revoke all on all tables in schema ${schema} from public;
revoke all on all functions in schema ${schema} from public;
grant usage on schema ${schema} to ${executor};
grant execute on function ${schema}.create_attempt(uuid,uuid,jsonb,jsonb,jsonb),
 ${schema}.create_stage_attempt(uuid,uuid,jsonb,jsonb,jsonb),
 ${schema}.acquire(uuid,uuid,bigint,jsonb,jsonb,integer),
 ${schema}.renew(uuid,uuid,bigint,bigint,integer),
 ${schema}.append_state(uuid,uuid,bigint,bigint,text,text,boolean),
 ${schema}.append_stage_state(uuid,uuid,bigint,bigint,text,text),
 ${schema}.read_state(uuid),
 ${schema}.release(uuid,uuid,bigint,bigint),
 ${schema}.put_canonical_context(uuid,uuid,text,text,text),
 ${schema}.read_canonical_context(uuid,uuid),
 ${schema}.read_bundle(uuid,uuid) to ${executor};
reset role;
do $$ begin
 execute format('revoke create on database %I from %I',current_database(),'${owner}');
 execute format('revoke %I from %I','${owner}',session_user);
end $$;
commit;
`;
const liveOwnerGuard=`
 grant usage,create on schema ${schema} to session_user;
reset role;
create function ${schema}.assert_live_plan_run_owner(p_run uuid)
returns void language plpgsql security definer
 set search_path=pg_catalog,pg_temp as $$
 declare actor uuid:=nullif(coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),(current_setting('request.jwt.claims',true)::jsonb->>'sub')),'')::uuid; actual_owner uuid;
begin
 if actor is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 select p.user_id into actual_owner from public.plan_runs p where p.run_id=p_run for share of p;
 if not found or actual_owner is distinct from actor then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
end $$;
set local role ${owner};
revoke create on schema ${schema} from session_user;
reset role;
revoke all on function ${schema}.assert_live_plan_run_owner(uuid) from public,anon,authenticated;
grant execute on function ${schema}.assert_live_plan_run_owner(uuid) to ${owner},${executor};
set local role ${owner};
revoke usage on schema ${schema} from session_user;
`;
base=replace(base,
 `if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n return a;`,
 `if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner(a.run_id);\n return a;`,
 'lock-owned checks live plan owner');
base=replace(base,
 `if ${schema}.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n -- One statement snapshot for consistent head and payload; it does not acquire a lease.`,
 `if ${schema}.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;\n perform ${schema}.assert_live_plan_run_owner((select run_id from ${schema}.attempts where attempt_id=p_attempt));\n -- One statement snapshot for consistent head and payload; it does not acquire a lease.`,
 'read-state checks live plan owner');
base=base.replaceAll(`set search_path=pg_catalog,${schema} as $$`,()=>`set search_path=pg_catalog,${schema},pg_temp as $$`);
stage=stage.replaceAll(`set search_path=pg_catalog,${schema} as $$`,()=>`set search_path=pg_catalog,${schema},pg_temp as $$`);
canonicalSql=canonicalSql.replaceAll(`set search_path=pg_catalog,${schema} as $$`,()=>`set search_path=pg_catalog,${schema},pg_temp as $$`);
 const sql=installHead+stripTx(helper)+'\n'+liveOwnerGuard+'\n'+stripTx(base.slice(helper.length+1))+'\n'+stripTx(stage)+'\nset local role '+owner+';\n'+stripTx(canonicalSql)+'\n'+installTail;
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'migration.sql'),sql);
const manifest={format:'STAGE7_ISOLATED_SCHEMA_CANDIDATE_V1',project_ref:'uttzuegoegquowakyfoh',schema,owner_role:owner,executor_role:executor,source_digest:sourceDigest,sql_sha256:sha(sql),sources:{[baseSource]:sha(read(baseSource)),[stageSource]:sha(read(stageSource)),[claimsSource]:sha(read(claimsSource)),[canonicalSource]:sha(read(canonicalSource))},remote_installed:false,remote_privileges_modified:false,worker_login_membership:'NOT_PROVISIONED',auth_owner_proof:'PRIVATE_WORKER_AUTH_GET_USER_AND_SAME_JWT_PLAN_RUNS_RLS_READ_REQUIRED',external_auth_or_plan_runs_grants:[],installer_role_creation_side_effect:'POSTGRES17_NON_SUPERUSER_CREATEROLE_RETAINS_ADMIN_OPTION_ON_ROLES_IT_CREATES; SET MEMBERSHIP AND DATABASE CREATE ARE REVOKED; INSTALLER MUST REMAIN TRUSTED ADMIN',live_owner_guard:'SECURITY_DEFINER_LOCKS_PUBLIC_PLAN_RUNS_ROW_FOR_SHARE_AND_CHECKS_CLAIM',external_privileges_required:['installer must have SELECT and UPDATE on public.plan_runs.user_id','installer must be SUPERUSER or BYPASSRLS to execute the owner guard through FORCE RLS'],differences:['New schema and role names; no reuse/alteration of multiplan_recovery objects.','Private run binding is created only after Auth + same-JWT RLS proof; every RPC also checks the live plan_runs owner under a row lock.','No direct SQL grants, policies, columns, FKs or triggers are added to public.plan_runs.','The owner is temporarily given database CREATE and installer SET membership; those options are revoked before COMMIT. PostgreSQL 17 leaves ADMIN OPTION from role creation with a non-superuser CREATEROLE installer; the installer remains trusted and is never the worker.','A separately authorized private worker login must later be given SET-only membership in the isolated executor role.']};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
writeFileSync(join(out,'INSTALL-REVIEW.md'),`# Stage 7 isolated schema candidate\n\nCandidate only; not remotely installed. SQL SHA-256: \`${manifest.sql_sha256}\`.\n\nNo grants, policies, columns, FKs or triggers are added to existing \`auth\` or \`public.plan_runs\`. The private worker must prove the authenticated owner with Supabase Auth and a same-JWT RLS read before opening its transaction. The migration also installs a private SECURITY DEFINER guard, owned by the trusted installer, which explicitly compares the verified transaction claim to \`plan_runs.user_id\` and locks that row \`FOR SHARE\` for the enclosing transaction. This serializes owner changes/deletes against recovery operations. The function has a fixed safe search_path, qualifies \`public.plan_runs\`, returns no row data, and is executable only by the isolated owner/executor.\n\nInstallation requires a trusted installer that owns the current database, can create roles, has SELECT+UPDATE on \`public.plan_runs.user_id\`, and is SUPERUSER or BYPASSRLS so the guard can see the row under FORCE RLS. No such capability is granted to the worker. The owner and executor are NOLOGIN/NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOINHERIT/NOBYPASSRLS.\n\nThe temporary owner SET membership and database CREATE are revoked before COMMIT. PostgreSQL 17 automatically leaves ADMIN OPTION for a non-superuser CREATEROLE creator on the roles it creates, and that creator cannot revoke the bootstrap-granted membership; this is a persistent installer-only admin relationship, not worker membership. The installer must remain trusted. The executor login membership is deliberately not installed by this SQL.\n`);
console.log(JSON.stringify({output:out,schema,owner,executor,sql_sha256:manifest.sql_sha256,source_digest:sourceDigest,remote_operations:0}));
