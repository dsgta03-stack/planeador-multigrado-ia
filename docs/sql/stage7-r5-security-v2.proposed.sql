-- Stage 7 R5 security v2. LOCAL PostgreSQL 17.12 validation candidate only.
-- Additive to final6 + installed R5. No role, public.plan_runs, or remote mutation.
-- The temporary bridge follows the previously tested R5 PostgreSQL-17 ADMIN-FALSE pattern.
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='multiplan_recovery_isolated') OR to_regrole('multiplan_recovery_isolated_owner') IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_namespace n JOIN pg_proc p ON p.pronamespace=n.oid
   WHERE n.nspname='extensions' AND p.proname='hmac' AND p.pronargs=3 AND p.proargtypes='17 17 25'::oidvector)
 OR NOT EXISTS(SELECT 1 FROM pg_namespace n JOIN pg_proc p ON p.pronamespace=n.oid
   WHERE n.nspname='multiplan_recovery_isolated' AND p.proname='read_bundle' AND p.proargtypes='2950 2950'::oidvector)
 THEN RAISE EXCEPTION 'R5_SECURITY_V2_PREREQUISITE_MISSING'; END IF;
 IF NOT has_schema_privilege('multiplan_recovery_isolated_owner','extensions','USAGE')
 OR NOT has_function_privilege('multiplan_recovery_isolated_owner','extensions.hmac(bytea,bytea,text)','EXECUTE')
 THEN RAISE EXCEPTION 'R5_SECURITY_V2_HMAC_PRIVILEGE_MISSING'; END IF;
END $$;
CREATE ROLE multiplan_stage7_r5_security_v2_installer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT multiplan_recovery_isolated_owner TO multiplan_stage7_r5_security_v2_installer WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT multiplan_stage7_r5_security_v2_installer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
SET LOCAL ROLE multiplan_stage7_r5_security_v2_installer;
SET LOCAL ROLE multiplan_recovery_isolated_owner;
CREATE TABLE multiplan_recovery_isolated.r5_identity_assertion_keys(
 key_id text PRIMARY KEY CHECK(key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
 hmac_secret bytea NOT NULL CHECK(octet_length(hmac_secret)>=32),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE UNIQUE INDEX r5_one_active_identity_key ON multiplan_recovery_isolated.r5_identity_assertion_keys((active)) WHERE active;
ALTER TABLE multiplan_recovery_isolated.r5_identity_assertion_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE multiplan_recovery_isolated.r5_identity_assertion_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY r5_internal_key_access ON multiplan_recovery_isolated.r5_identity_assertion_keys FOR ALL TO multiplan_recovery_isolated_owner USING(true) WITH CHECK(true);
CREATE TABLE multiplan_recovery_isolated.r5_identity_assertion_uses(
 jti uuid PRIMARY KEY, transaction_id xid8 NOT NULL, actor_id uuid NOT NULL, run_id uuid NOT NULL,
 attempt_id uuid NOT NULL, audience text NOT NULL, payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz NOT NULL, consumed_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX r5_assertion_expiry ON multiplan_recovery_isolated.r5_identity_assertion_uses(expires_at);
ALTER TABLE multiplan_recovery_isolated.r5_identity_assertion_uses ENABLE ROW LEVEL SECURITY;
ALTER TABLE multiplan_recovery_isolated.r5_identity_assertion_uses FORCE ROW LEVEL SECURITY;
CREATE POLICY r5_internal_nonce_access ON multiplan_recovery_isolated.r5_identity_assertion_uses FOR ALL TO multiplan_recovery_isolated_owner USING(true) WITH CHECK(true);
REVOKE ALL ON multiplan_recovery_isolated.r5_identity_assertion_keys,multiplan_recovery_isolated.r5_identity_assertion_uses FROM PUBLIC,anon,authenticated,service_role,
 multiplan_recovery_isolated_executor,multiplan_recovery_canonical_executor,multiplan_recovery_checkpoint_executor,
 multiplan_stage7_isolated_login,multiplan_stage7_checkpoint_login;
CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.lock_owned(p_attempt uuid)
 returns multiplan_recovery_isolated.attempts language plpgsql security definer
 set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare a multiplan_recovery_isolated.attempts;
begin
 select * into a from multiplan_recovery_isolated.attempts where attempt_id=p_attempt for update;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_worker_identity(a.run_id,p_attempt);
 return a;
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.create_attempt(p_attempt uuid,p_run uuid,p_sources jsonb,p_bindings jsonb,p_versions jsonb)
 returns void language plpgsql security definer set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare k text;
begin
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

 if not exists(select 1 from multiplan_recovery_isolated.run_bindings where run_id=p_run and owner_id=multiplan_recovery_isolated.verified_actor_uid())
 then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 if p_sources is null or jsonb_typeof(p_sources)<>'object' or not(p_sources ?& array['constraints','curriculum','methodology'])
 or jsonb_typeof(p_bindings) is distinct from 'object' or jsonb_typeof(p_versions) is distinct from 'object' then raise exception 'RECOVERY_BINDINGS_REQUIRED'; end if;
 foreach k in array array['constraints','curriculum','methodology'] loop
  if jsonb_typeof(p_sources->k) is distinct from 'object' then raise exception 'RECOVERY_BINDINGS_REQUIRED'; end if;
 end loop;
 foreach k in array array['blueprint_hash','graph_hash','sources_hash','critical_input_hash'] loop
  if coalesce(p_bindings->>k,'') !~ '^[a-f0-9]{64}$' then raise exception 'RECOVERY_BINDINGS_REQUIRED'; end if;
 end loop;
 if coalesce(p_bindings->>'composition_id','')='' or coalesce(p_bindings->>'graph_id','')=''
 or coalesce(p_bindings->>'graph_revision','') not in ('1','2')
 or p_versions->>'checkpoint_version' is distinct from 'LOCAL_REVIEW_CHECKPOINT_V1'
 or coalesce(p_versions->>'code_version','') !~ '^[a-f0-9]{64}$' then raise exception 'RECOVERY_BINDINGS_REQUIRED'; end if;
 insert into multiplan_recovery_isolated.attempts(attempt_id,run_id,owner_id,sources,bindings,versions)
 values(p_attempt,p_run,multiplan_recovery_isolated.verified_actor_uid(),p_sources,p_bindings,p_versions);
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.create_stage_attempt(
 p_attempt uuid,p_run uuid,p_sources jsonb,p_bindings jsonb,p_versions jsonb)
returns void language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
begin
 perform set_config('multiplan.r5.rpc_scope','create_stage_attempt',true);
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

 if multiplan_recovery_isolated.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
 if not exists(select 1 from multiplan_recovery_isolated.run_bindings
 where run_id=p_run and owner_id=multiplan_recovery_isolated.verified_actor_uid()) then raise exception 'RECOVERY_FORBIDDEN'; end if;
 if jsonb_typeof(p_sources) is distinct from 'object'
 or not(p_sources ?& array['constraints','curriculum','methodology'])
 or jsonb_typeof(p_bindings) is distinct from 'object'
 or jsonb_typeof(p_versions) is distinct from 'object'
 or p_bindings->>'owner' is distinct from multiplan_recovery_isolated.verified_actor_uid()::text
 or p_bindings->>'run_id' is distinct from p_run::text
 or p_bindings->>'attempt_id' is distinct from p_attempt::text
 or coalesce(p_bindings->>'sources_hash','') !~ '^[a-f0-9]{64}$'
 or coalesce(p_bindings->>'code_version','') !~ '^[a-f0-9]{64}$'
 or p_versions->>'checkpoint_version' is distinct from 'PIPELINE_STAGE_CHECKPOINT_V1'
 then raise exception 'RECOVERY_BINDINGS_REQUIRED'; end if;
 insert into multiplan_recovery_isolated.attempts(attempt_id,run_id,owner_id,sources,bindings,versions)
 values(p_attempt,p_run,multiplan_recovery_isolated.verified_actor_uid(),p_sources,p_bindings,p_versions);
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.acquire(p_attempt uuid,p_holder uuid,p_revision bigint,p_bindings jsonb,p_versions jsonb,p_seconds integer default 60)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare a multiplan_recovery_isolated.attempts;
begin
 perform set_config('multiplan.r5.rpc_scope','acquire',true);
 perform multiplan_recovery_isolated.assert_worker_identity((select run_id from multiplan_recovery_isolated.attempts where attempt_id=p_attempt),p_attempt);

 a:=multiplan_recovery_isolated.lock_owned(p_attempt);
 if p_holder is null or p_seconds is null or p_seconds not between 1 and 300 then raise exception 'INVALID_RECOVERY_LEASE'; end if;
 if a.finished then raise exception 'RECOVERY_FINISHED'; end if;
 if a.bindings is distinct from p_bindings or a.versions is distinct from p_versions then raise exception 'RECOVERY_VERSION_OR_BINDING_MISMATCH'; end if;
 if p_revision is null or a.revision<>p_revision then raise exception 'STALE_RECOVERY_REVISION'; end if;
 if a.lease_until>clock_timestamp() then raise exception 'RECOVERY_BUSY'; end if;
 update multiplan_recovery_isolated.attempts set holder=p_holder,fence=fence+1,
 lease_until=clock_timestamp()+make_interval(secs=>p_seconds) where attempt_id=p_attempt returning * into a;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 return jsonb_build_object('revision',a.revision,'fence',a.fence,'lease_until',a.lease_until);
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.append_stage_state(
 p_attempt uuid,p_holder uuid,p_fence bigint,p_revision bigint,p_payload text,p_sha256 text)
returns bigint language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare a multiplan_recovery_isolated.attempts; doc jsonb; s jsonb; old_s jsonb;
 item record; r jsonb; old_r jsonb; n bigint; actual text; f text; graph_changed boolean; reserved multiplan_recovery_isolated.operations;
begin
 perform set_config('multiplan.r5.rpc_scope','append_stage_state',true);
 perform multiplan_recovery_isolated.assert_worker_identity((select run_id from multiplan_recovery_isolated.attempts where attempt_id=p_attempt),p_attempt);

 a:=multiplan_recovery_isolated.lock_owned(p_attempt);
 perform multiplan_recovery_isolated.assert_lease(a,p_holder,p_fence,p_revision);
 if p_payload is null or octet_length(p_payload)>8000000 then raise exception 'INVALID_CHECKPOINT'; end if;
 actual:=encode(sha256(convert_to(p_payload,'UTF8')),'hex');
 if actual is distinct from p_sha256 then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 doc:=p_payload::jsonb; s:=doc->'data';
 if jsonb_typeof(s) is distinct from 'object'
 or not(s ?& array['version','bindings','sources','graph_id','stages','review_state','final'])
 or s->>'version' is distinct from 'PIPELINE_STAGE_CHECKPOINT_V1'
 or s->'bindings' is distinct from a.bindings or s->'sources' is distinct from a.sources
 or jsonb_typeof(s->'stages') is distinct from 'object'
 or coalesce(s->>'graph_id','')='' then raise exception 'INVALID_STAGE_CHECKPOINT'; end if;
 if a.revision>0 then
 select payload::jsonb->'data' into old_s from multiplan_recovery_isolated.checkpoints
 where attempt_id=p_attempt and revision=a.revision;
 if old_s->>'graph_id' is distinct from s->>'graph_id' then raise exception 'IMMUTABLE_GRAPH_ID'; end if;
 if exists(select 1 from jsonb_object_keys(old_s->'stages') k
 where not((s->'stages') ? k)) then raise exception 'STAGE_HISTORY_REMOVAL'; end if;
 end if;
 graph_changed:=(old_s->'review_state'->'data'->'snapshot'->>'graph_hash')
 is distinct from (s->'review_state'->'data'->'snapshot'->>'graph_hash');
 n:=a.revision+1;
 insert into multiplan_recovery_isolated.checkpoints(attempt_id,revision,fence,payload,payload_sha256)
 values(p_attempt,n,p_fence,p_payload,actual);
 for item in select key,value from jsonb_each(s->'stages') loop
 r:=item.value; old_r:=old_s->'stages'->item.key;
 if coalesce(r->>'stage','') not in ('PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REPAIR','SESSION_REVIEW')
 or coalesce(r->>'request_id','')='' or coalesce(r->>'input_hash','') !~ '^[a-f0-9]{64}$'
 or coalesce(r->>'operation','') not in ('PENDING','ACCEPTED','FAILED','COMPLETED')
 or jsonb_typeof(r->'dependencies') is distinct from 'object'
 then raise exception 'INVALID_STAGE_OPERATION'; end if;
 if old_r is null then
 if r->>'operation'<>'PENDING' or r->'artifact' is distinct from 'null'::jsonb then raise exception 'RESERVATION_BEFORE_SEND_REQUIRED'; end if;
 insert into multiplan_recovery_isolated.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version)
 values(r->>'request_id',p_attempt,n,r->>'stage',r->>'input_hash',a.bindings->>'code_version');
 else
 if (old_r->>'request_id',old_r->>'stage',old_r->>'input_hash',old_r->'dependencies',old_r->'sequence')
 is distinct from (r->>'request_id',r->>'stage',r->>'input_hash',r->'dependencies',r->'sequence')
 then raise exception 'IMMUTABLE_STAGE_OPERATION'; end if;
 if old_r->>'operation' in ('COMPLETED','FAILED') and old_r is distinct from r then raise exception 'IMMUTABLE_STAGE_RESULT'; end if;
 if old_r->>'operation'='ACCEPTED' and r->>'operation'='PENDING' then raise exception 'INVALID_STAGE_TRANSITION'; end if;
 end if;
 if r->>'operation'='COMPLETED' and (jsonb_typeof(r->'artifact') is distinct from 'object'
 or coalesce(r->>'output_hash','') !~ '^[a-f0-9]{64}$'
 or coalesce(r->>'validation','') not in ('VALID','REJECTED','INCOMPLETE')) then raise exception 'INCOMPLETE_STAGE_ARTIFACT'; end if;
 end loop;
 -- Retain critical-family reservations already used by phase1; no REVIEW resend.
 foreach f in array array['WORKED','METHODOLOGY','FUNCTIONAL'] loop
 r:=s->'review_state'->'data'->'families'->f;
 old_r:=old_s->'review_state'->'data'->'families'->f;
 if r is null then
 if old_r is not null and not graph_changed then raise exception 'REVIEW_HISTORY_REMOVAL'; end if;
 continue;
 end if;
 if coalesce(r->>'status','') not in ('PENDING','ACCEPTED','FAILED','COMPLETED')
 or coalesce(r->>'request_id','')='' or coalesce(r->>'input_hash','') !~ '^[a-f0-9]{64}$'
 then raise exception 'INVALID_REVIEW_OPERATION'; end if;
 if old_r is null or (graph_changed and old_r->>'input_hash' is distinct from r->>'input_hash') then
 if r->>'status'<>'PENDING' then raise exception 'RESERVATION_BEFORE_SEND_REQUIRED'; end if;
 insert into multiplan_recovery_isolated.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version)
 values(r->>'request_id',p_attempt,n,f,r->>'input_hash',a.bindings->>'code_version') on conflict(request_id) do nothing;
 select * into reserved from multiplan_recovery_isolated.operations where request_id=r->>'request_id';
 if not found or reserved.attempt_id is distinct from p_attempt or reserved.family is distinct from f
 or reserved.input_hash is distinct from r->>'input_hash' or reserved.code_version is distinct from a.bindings->>'code_version' then raise exception 'PROVIDER_RESERVATION_CONFLICT'; end if;
 elsif old_r->>'status' in ('COMPLETED','FAILED') and old_r is distinct from r then raise exception 'IMMUTABLE_REVIEW_RESULT';
 elsif old_r->>'request_id' is distinct from r->>'request_id' or old_r->>'input_hash' is distinct from r->>'input_hash' then raise exception 'IMMUTABLE_REVIEW_OPERATION';
 end if;
 end loop;
 -- Wire operations reuse the same private operation reservations and revision log.
 -- Optional for legacy stage checkpoints; when present, no history may disappear.
 if s ? 'provider_operations' then
 if jsonb_typeof(s->'provider_operations') is distinct from 'object' then raise exception 'INVALID_PROVIDER_OPERATIONS'; end if;
 if exists(select 1 from jsonb_object_keys(coalesce(old_s->'provider_operations','{}'::jsonb)) k
 where not((s->'provider_operations') ? k)) then raise exception 'PROVIDER_HISTORY_REMOVAL'; end if;
 for item in select key,value from jsonb_each(s->'provider_operations') loop
 r:=item.value;old_r:=old_s->'provider_operations'->item.key;
 if item.key !~ '^[a-zA-Z0-9-]{12,100}$' or r->>'operation_id' is distinct from item.key or r->>'request_id' is distinct from item.key
 or r->>'contract' is distinct from 'PROVIDER_OPERATION_V1'
 or coalesce(r->>'family','') not in ('PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REPAIR','SESSION_REVIEW','WORKED','METHODOLOGY','FUNCTIONAL')
 or coalesce(r->>'version','')='' or coalesce(r->>'input_hash','') !~ '^[a-f0-9]{64}$'
 or coalesce(r->>'request_hash','') !~ '^[a-f0-9]{64}$'
 or coalesce(r->>'state','') not in ('RESERVED','SENT','COMPLETED','FAILED','UNKNOWN')
 then raise exception 'INVALID_PROVIDER_OPERATION'; end if;
 if old_r is null then
 if r->>'state'<>'RESERVED' or r->'result' is distinct from 'null'::jsonb then raise exception 'PROVIDER_RESERVATION_REQUIRED'; end if;
 if r ? 'supersedes' and not exists(select 1 from jsonb_each(old_s->'provider_operations') prev
 where prev.key=r->>'supersedes' and prev.value->>'state'='FAILED'
 and prev.value->>'request_hash'=r->>'request_hash') then raise exception 'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY'; end if;
 insert into multiplan_recovery_isolated.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version,supersedes)
 values(item.key,p_attempt,n,r->>'family',r->>'input_hash',a.bindings->>'code_version',r->>'supersedes') on conflict(request_id) do nothing;
 select * into reserved from multiplan_recovery_isolated.operations where request_id=item.key;
 if not found or reserved.attempt_id is distinct from p_attempt or reserved.family is distinct from r->>'family'
 or reserved.input_hash is distinct from r->>'input_hash' or reserved.code_version is distinct from a.bindings->>'code_version' then raise exception 'PROVIDER_RESERVATION_CONFLICT'; end if;
 else
 if (old_r->>'request_id',old_r->>'family',old_r->>'version',old_r->>'input_hash',old_r->>'request_hash',old_r->>'supersedes')
 is distinct from (r->>'request_id',r->>'family',r->>'version',r->>'input_hash',r->>'request_hash',r->>'supersedes') then raise exception 'IMMUTABLE_PROVIDER_BINDING'; end if;
 if old_r->>'state' in ('COMPLETED','FAILED') and old_r is distinct from r then raise exception 'IMMUTABLE_PROVIDER_RESULT'; end if;
 if old_r->>'state'='RESERVED' and r->>'state' not in ('RESERVED','SENT')
 or old_r->>'state' in ('SENT','UNKNOWN') and r->>'state'='RESERVED'
 or old_r->>'state'='UNKNOWN' and r->>'state'='SENT' then raise exception 'INVALID_PROVIDER_TRANSITION'; end if;
 end if;
 if r->>'state' in ('COMPLETED','FAILED') and (jsonb_typeof(r->'result') is distinct from 'object'
 or coalesce(r->>'result_hash','') !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(r->'result'->'http_status') is distinct from 'number'
 or jsonb_typeof(r->'result'->'body') is distinct from 'object') then raise exception 'PROVIDER_RESULT_REQUIRED'; end if;
 if r->>'state'='COMPLETED' and ((r->'result'->>'http_status')::integer not between 200 and 299
 or r->'result'->'body'->>'code'='SHADOW_EXECUTION_FAILED')
 or r->>'state'='FAILED' and (r->'result'->>'http_status')::integer between 200 and 299 then raise exception 'PROVIDER_RESULT_STATE_MISMATCH'; end if;
 end loop;
 elsif old_s ? 'provider_operations' then raise exception 'PROVIDER_HISTORY_REMOVAL';
 end if;
 if exists(select 1 from jsonb_each(s->'stages') st,
 jsonb_each(coalesce(s->'provider_operations','{}'::jsonb)) op
 where st.value->>'operation'='COMPLETED' and st.value->>'validation'='VALID'
 and op.value->>'family'=st.value->>'stage' and op.value->>'state' not in ('COMPLETED','FAILED'))
 then raise exception 'PROVIDER_OPERATIONS_UNRESOLVED'; end if;
 if exists(select 1 from jsonb_each(coalesce(s->'review_state'->'data'->'families','{}'::jsonb)) fam
 join jsonb_each(coalesce(s->'provider_operations','{}'::jsonb)) op on op.key=fam.value->>'request_id'
 where fam.value->>'status'='COMPLETED' and op.value->>'state'<>'COMPLETED')
 then raise exception 'PROVIDER_OPERATIONS_UNRESOLVED'; end if;
 -- Semantic sufficiency is NOT certified by SQL. Trusted backend reruns real gates.
 if s->'final'<>'null'::jsonb and exists(select 1 from jsonb_each(coalesce(s->'provider_operations','{}'::jsonb)) op
 where op.value->>'state' not in ('COMPLETED','FAILED')) then raise exception 'PROVIDER_OPERATIONS_UNRESOLVED'; end if;
 if s->'final'<>'null'::jsonb and (
 s->'final'->'artifact'->>'status' is distinct from 'READY_FOR_TEACHER'
 or s->'final'->'artifact'->'session_gate'->>'status' is distinct from 'PASS'
 or s->'final'->'artifact'->'session_critical_gate'->>'status' is distinct from 'PASS'
 ) then raise exception 'FINAL_GATES_REQUIRED'; end if;
 -- Validation/inserts can outlive a lease. Reject and roll back the entire write.
 perform multiplan_recovery_isolated.assert_lease(a,p_holder,p_fence,p_revision);
 update multiplan_recovery_isolated.attempts set revision=n,finished=(s->'final'<>'null'::jsonb)
 where attempt_id=p_attempt and holder=p_holder and fence=p_fence
 and revision=p_revision and lease_until>clock_timestamp();
 if not found then raise exception 'STALE_RECOVERY_LEASE'; end if;
 return n;
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.read_state(p_attempt uuid)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
DECLARE result jsonb; raw_payload text; v_bound_run uuid;
begin
 perform set_config('multiplan.r5.rpc_scope','read_state',true);
 select run_id into v_bound_run from multiplan_recovery_isolated.attempts where attempt_id=p_attempt;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_worker_identity(v_bound_run,p_attempt);

 if multiplan_recovery_isolated.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_live_plan_run_owner((select run_id from multiplan_recovery_isolated.attempts where attempt_id=p_attempt));
 -- One statement snapshot for consistent head and payload; it does not acquire a lease.
 select jsonb_build_object('revision',a.revision,'bindings',a.bindings,'versions',a.versions,
 'payload',c.payload,'payload_sha256',c.payload_sha256,'finished',a.finished,
 'resumable',coalesce(a.revision>0 and c.payload::jsonb->'data'->'snapshot'<>'null'::jsonb,false))
 into result from multiplan_recovery_isolated.attempts a left join multiplan_recovery_isolated.checkpoints c
 on c.attempt_id=a.attempt_id and c.revision=a.revision where a.attempt_id=p_attempt;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 raw_payload:=result->>'payload';
 if (result->>'revision')::bigint>0 and (raw_payload is null or encode(sha256(convert_to(raw_payload,'UTF8')),'hex') is distinct from result->>'payload_sha256')
 then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 return result;
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.read_stage_attempt(p_run uuid,p_attempt uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp
as $r5_read$
declare
  u uuid:=multiplan_recovery_isolated.verified_actor_uid();
  a multiplan_recovery_isolated.attempts;
begin
 perform set_config('multiplan.r5.rpc_scope','read_stage_attempt',true);
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

  if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
  -- The live run check uses one generic denial for absent and foreign runs.
  perform multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
  select * into a
  from multiplan_recovery_isolated.attempts
  where run_id=p_run and attempt_id=p_attempt and owner_id=u
  for share;
  -- For a run already proven to belong to this caller, absent/mismatched
  -- attempt IDs have the same result and reveal no foreign attempt metadata.
  if not found then return null; end if;
  return jsonb_build_object(
    'attempt_id',a.attempt_id,'run_id',a.run_id,'owner_id',a.owner_id,
    'bindings',a.bindings,'versions',a.versions,'revision',a.revision,
    'finished',a.finished,'sources_hash',a.bindings->>'sources_hash');
end
$r5_read$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.put_canonical_context(
 p_run uuid,p_attempt uuid,p_payload text,p_sha256 text,p_sources text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare u uuid:=multiplan_recovery_isolated.verified_actor_uid(); d jsonb; c multiplan_recovery_isolated.canonical_contexts;
begin
 perform set_config('multiplan.r5.rpc_scope','put_canonical_context',true);
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

 -- Owned run read needs no UPDATE privilege. The unique run key and ON CONFLICT
 -- serialize concurrent first writes; incompatible losers are rejected below.
 if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
 insert into multiplan_recovery_isolated.run_bindings(run_id,owner_id) values(p_run,u) on conflict(run_id) do nothing;
 perform 1 from multiplan_recovery_isolated.run_bindings where run_id=p_run and owner_id=u;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 if p_payload is null or octet_length(p_payload)>8000000 or p_sources is null
 or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from p_sha256 then
 raise exception 'CANONICAL_CONTEXT_CORRUPT'; end if;
 d:=p_payload::jsonb;
 if d->>'context_version' is distinct from 'CANONICAL_RECOVERY_CONTEXT_V1'
 or d->>'owner' is distinct from u::text or d->>'run_id' is distinct from p_run::text
 or p_attempt is null or jsonb_typeof(d->'versions') is distinct from 'object'
 or d->'versions'='{}'::jsonb or coalesce(d->>'code_version','') !~ '^[a-f0-9]{64}$'
 or d->'versions'->>'canonical_store' is distinct from 'POSTGRES_CANONICAL_V1'
 or jsonb_typeof(d->'sources') is distinct from 'object'
 or not(d->'sources' ?& array['constraints','curriculum','methodology'])
 or d->'sources' is distinct from p_sources::jsonb
 or d->>'sources_hash' is distinct from encode(sha256(convert_to(p_sources,'UTF8')),'hex')
 then raise exception 'CANONICAL_CONTEXT_BINDING_MISMATCH'; end if;
 insert into multiplan_recovery_isolated.canonical_contexts(run_id,owner_id,initial_attempt_id,context_version,
 payload,payload_sha256,sources_sha256,versions,code_version)
 values(p_run,u,p_attempt,d->>'context_version',p_payload,p_sha256,d->>'sources_hash',d->'versions',d->>'code_version')
 on conflict(run_id) do nothing;
 select * into c from multiplan_recovery_isolated.canonical_contexts where run_id=p_run;
 if c.initial_attempt_id is distinct from p_attempt then raise exception 'CANONICAL_CONTEXT_ATTEMPT_MISMATCH'; end if;
 if c.payload is distinct from p_payload or c.payload_sha256 is distinct from p_sha256 then
 raise exception 'CANONICAL_CONTEXT_IMMUTABLE'; end if;
 return multiplan_recovery_isolated.read_canonical_context(p_run,p_attempt);
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.read_canonical_context(p_run uuid,p_attempt uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare c multiplan_recovery_isolated.canonical_contexts;
begin
 perform set_config('multiplan.r5.rpc_scope','read_canonical_context',true);
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

 if multiplan_recovery_isolated.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
 if not exists(select 1 from multiplan_recovery_isolated.run_bindings where run_id=p_run and owner_id=multiplan_recovery_isolated.verified_actor_uid()) then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 select * into c from multiplan_recovery_isolated.canonical_contexts where run_id=p_run;
 if not found then return null; end if;
 if c.initial_attempt_id is distinct from p_attempt then raise exception 'CANONICAL_CONTEXT_ATTEMPT_MISMATCH'; end if;
 if encode(sha256(convert_to(c.payload,'UTF8')),'hex') is distinct from c.payload_sha256 then
 raise exception 'CANONICAL_CONTEXT_CORRUPT'; end if;
 return jsonb_build_object('payload',c.payload,'payload_sha256',c.payload_sha256);
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.read_bundle(p_run uuid,p_attempt uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery_isolated,pg_temp as $$
declare u uuid:=multiplan_recovery_isolated.verified_actor_uid(); b jsonb; c jsonb; a jsonb; s jsonb;
begin
 perform set_config('multiplan.r5.rpc_scope','read_bundle',true);
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

 if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
 -- All records, including operation reservations, are captured in THIS SELECT.
 select jsonb_build_object('bundle_version','RECOVERY_BUNDLE_V1','owner_id',u,
 'run_id',p.run_id,'attempt_id',a0.attempt_id,
 'canonical',jsonb_build_object('payload',c0.payload,'payload_sha256',c0.payload_sha256),
 'checkpoint',jsonb_build_object('revision',a0.revision,'bindings',a0.bindings,'versions',a0.versions,
 'payload',cp.payload,'payload_sha256',cp.payload_sha256,'finished',a0.finished),
 'operations',coalesce(ops.items,'[]'::jsonb)) into b
 from multiplan_recovery_isolated.run_bindings p
 join multiplan_recovery_isolated.canonical_contexts c0 on c0.run_id=p.run_id and c0.owner_id=u
 join multiplan_recovery_isolated.attempts a0 on a0.run_id=p.run_id and a0.owner_id=u
 and a0.attempt_id=c0.initial_attempt_id
 left join multiplan_recovery_isolated.checkpoints cp on cp.attempt_id=a0.attempt_id and cp.revision=a0.revision
 left join lateral (select jsonb_agg(to_jsonb(o) order by o.request_id) items
 from multiplan_recovery_isolated.operations o where o.attempt_id=a0.attempt_id
 and o.registered_revision<=a0.revision) ops on true
 where p.run_id=p_run and p.owner_id=u and a0.attempt_id=p_attempt;
 if b is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 c:=(b->'canonical'->>'payload')::jsonb; a:=b->'checkpoint';
 if c->'versions'->>'canonical_store' is distinct from 'POSTGRES_CANONICAL_V1'
 or a->'versions' is distinct from jsonb_build_object('checkpoint_version','PIPELINE_STAGE_CHECKPOINT_V1',
 'code_version',c->>'code_version','canonical_versions',c->'versions')
 then raise exception 'RECOVERY_VERSION_OR_BINDING_MISMATCH'; end if;
 if (a->>'revision')::bigint=0 then raise exception 'RECOVERY_CHECKPOINT_NOT_PERSISTED'; end if;
 if a->>'payload' is null then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 s:=(a->>'payload')::jsonb->'data';
 if encode(sha256(convert_to(b->'canonical'->>'payload','UTF8')),'hex') is distinct from b->'canonical'->>'payload_sha256'
 or encode(sha256(convert_to(a->>'payload','UTF8')),'hex') is distinct from a->>'payload_sha256'
 then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 if c->>'owner' is distinct from u::text or c->>'run_id' is distinct from p_run::text
 or a->'bindings'->>'owner' is distinct from u::text
 or a->'bindings'->>'run_id' is distinct from p_run::text
 or a->'bindings'->>'attempt_id' is distinct from p_attempt::text
 or a->'bindings'->>'canonical_context_hash' is distinct from b->'canonical'->>'payload_sha256'
 or a->'bindings'->>'sources_hash' is distinct from c->>'sources_hash'
 or a->'bindings'->'versions' is distinct from c->'versions'
 or a->'bindings'->>'code_version' is distinct from c->>'code_version'
 or s->'bindings' is distinct from a->'bindings' or s->'sources' is distinct from c->'sources'
 then raise exception 'RECOVERY_VERSION_OR_BINDING_MISMATCH'; end if;
 return b;
end $$;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.current_r5_identity_assertion()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,extensions,multiplan_recovery_isolated,pg_temp AS $$
DECLARE token text; parts text[]; payload_bytes bytea; supplied_mac bytea; expected_mac bytea;
        payload_text text; claims jsonb; kid text; secret bytea; actor uuid; run_id uuid;
        attempt_id uuid; v_jti uuid; issued bigint; expires bigint; now_s bigint; signed_txid xid8; scope_name text;
        tx xid8; previous multiplan_recovery_isolated.r5_identity_assertion_uses; inserted integer:=0; diff integer:=0; i integer;
        b64 text; cleanup_ids uuid[];
BEGIN
 token := current_setting('multiplan.r5.identity_assertion', true);
 IF token IS NULL OR length(token)>8192 OR length(token)-length(replace(token,'.',''))<>1 THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 parts := string_to_array(token,'.');
 IF parts[1] !~ '^[A-Za-z0-9_-]+$' OR parts[2] !~ '^[A-Za-z0-9_-]+$' THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 b64 := translate(parts[1],'-_','+/');
 payload_bytes := decode(b64 || repeat('=',(4-length(b64)%4)%4),'base64');
 b64 := translate(parts[2],'-_','+/');
 supplied_mac := decode(b64 || repeat('=',(4-length(b64)%4)%4),'base64');
 IF octet_length(payload_bytes)>4096 OR octet_length(supplied_mac)<>32 THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 payload_text := convert_from(payload_bytes,'UTF8');
 claims := payload_text::jsonb;
 IF jsonb_typeof(claims) IS DISTINCT FROM 'object' OR
    (SELECT count(*) FROM jsonb_object_keys(claims))<>12 OR
    NOT(claims ?& ARRAY['v','iss','aud','scope','sub','run_id','attempt_id','txid','iat','exp','jti','kid']) THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 kid := claims->>'kid';
 IF kid !~ '^[A-Za-z0-9._-]{1,64}$' THEN RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501'; END IF;
 SELECT k.hmac_secret INTO secret FROM multiplan_recovery_isolated.r5_identity_assertion_keys k
 WHERE k.key_id=kid AND k.active;
 IF secret IS NULL OR octet_length(secret)<32 THEN RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501'; END IF;
 expected_mac := extensions.hmac(payload_bytes,secret,'sha256');
 -- Compare every byte; do not short-circuit on a matching prefix.
 IF octet_length(expected_mac)<>octet_length(supplied_mac) THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 FOR i IN 0..octet_length(expected_mac)-1 LOOP
   diff := diff | (get_byte(expected_mac,i) # get_byte(supplied_mac,i));
 END LOOP;
 IF diff<>0 THEN RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501'; END IF;
 IF claims->>'v' IS DISTINCT FROM 'R5_IDENTITY_ASSERTION_V2' OR
    claims->>'iss' IS DISTINCT FROM 'multiplan-stage7-r5-backend' OR
    claims->>'aud' IS DISTINCT FROM 'multiplan-stage7-r5-postgres' THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 BEGIN
   actor := (claims->>'sub')::uuid; run_id := (claims->>'run_id')::uuid;
   attempt_id := (claims->>'attempt_id')::uuid; v_jti := (claims->>'jti')::uuid;
   signed_txid := (claims->>'txid')::xid8;
   issued := (claims->>'iat')::bigint; expires := (claims->>'exp')::bigint;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501'; END;
 now_s := floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF actor IS NULL OR run_id IS NULL OR attempt_id IS NULL OR v_jti IS NULL OR signed_txid IS NULL OR
    issued>now_s+10 OR expires<=now_s OR expires<=issued OR expires-issued>60 THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 tx := pg_current_xact_id();
 IF signed_txid IS DISTINCT FROM tx THEN RAISE EXCEPTION 'R5_ASSERTION_REPLAY' USING errcode='42501'; END IF;
 IF jsonb_typeof(claims->'scope') IS DISTINCT FROM 'array' OR
    jsonb_array_length(claims->'scope') NOT BETWEEN 1 AND 5 OR
    EXISTS(SELECT 1 FROM jsonb_array_elements_text(claims->'scope') s WHERE s NOT IN
      ('put_canonical_context','read_canonical_context','read_bundle','create_stage_attempt','acquire','append_stage_state','read_state','read_stage_attempt')) OR
    (SELECT count(DISTINCT s) FROM jsonb_array_elements_text(claims->'scope') s)<>jsonb_array_length(claims->'scope') THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 INSERT INTO multiplan_recovery_isolated.r5_identity_assertion_uses(jti,transaction_id,actor_id,run_id,attempt_id,audience,payload_sha256,expires_at)
 VALUES(v_jti,tx,actor,run_id,attempt_id,claims->>'aud',encode(sha256(payload_bytes),'hex'),to_timestamp(expires))
 ON CONFLICT(jti) DO NOTHING;
 GET DIAGNOSTICS inserted = ROW_COUNT;
 IF inserted=0 THEN
   SELECT * INTO previous FROM multiplan_recovery_isolated.r5_identity_assertion_uses u WHERE u.jti=v_jti FOR UPDATE;
   IF NOT FOUND OR previous.transaction_id IS DISTINCT FROM tx OR
      (previous.actor_id,previous.run_id,previous.attempt_id,previous.audience,previous.payload_sha256)
      IS DISTINCT FROM (actor,run_id,attempt_id,claims->>'aud',encode(sha256(payload_bytes),'hex')) THEN
     RAISE EXCEPTION 'R5_ASSERTION_REPLAY' USING errcode='42501';
   END IF;
 END IF;
 -- Bounded expiry cleanup. Expired assertions are already invalid; rows are
 -- retained briefly to make recent replay diagnostics deterministic.
 WITH stale AS (SELECT jti FROM multiplan_recovery_isolated.r5_identity_assertion_uses
                WHERE expires_at<clock_timestamp()-interval '60 seconds'
                ORDER BY expires_at LIMIT 128)
 DELETE FROM multiplan_recovery_isolated.r5_identity_assertion_uses u USING stale WHERE u.jti=stale.jti;
 RETURN claims;
EXCEPTION WHEN SQLSTATE '42501' THEN RAISE;
        WHEN OTHERS THEN RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
END $$;
CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.verified_actor_uid()
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,multiplan_recovery_isolated,pg_temp AS $$
DECLARE claims jsonb;
BEGIN
 claims := multiplan_recovery_isolated.current_r5_identity_assertion();
 RETURN (claims->>'sub')::uuid;
END $$;
CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.assert_worker_identity(p_run uuid,p_attempt uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,multiplan_recovery_isolated,pg_temp AS $$
DECLARE claims jsonb; actor uuid;
        scope_name text;
BEGIN
 claims := multiplan_recovery_isolated.current_r5_identity_assertion();
 actor := (claims->>'sub')::uuid;
 scope_name := current_setting('multiplan.r5.rpc_scope',true);
 IF claims->>'run_id' IS DISTINCT FROM p_run::text OR
    claims->>'attempt_id' IS DISTINCT FROM p_attempt::text OR
    scope_name IS NULL OR NOT (claims->'scope' ? scope_name) THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 PERFORM multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
 RETURN actor;
END $$;
CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.guard_operation_reservation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,multiplan_recovery_isolated,pg_temp AS $$
DECLARE head_revision bigint; head_state jsonb; candidate jsonb; desired_supersedes text;
        prior record; prior_state text; prior_result jsonb; prior_result_hash text; definitive boolean;
BEGIN
 -- append functions already lock this row; taking the same lock here makes
 -- the invariant hold for every privileged insertion path and serializes any
 -- future path that uses the private operation journal.
 SELECT revision INTO head_revision FROM multiplan_recovery_isolated.attempts WHERE attempt_id=NEW.attempt_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PROVIDER_RESERVATION_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM multiplan_recovery_isolated.operations o WHERE o.request_id=NEW.request_id) THEN
   RETURN NEW; -- exact request_id replay remains governed by the RPC's binding checks/PK.
 END IF;
 SELECT payload::jsonb->'data' INTO head_state FROM multiplan_recovery_isolated.checkpoints
 WHERE attempt_id=NEW.attempt_id AND revision=head_revision;
 SELECT payload::jsonb->'data' INTO candidate FROM multiplan_recovery_isolated.checkpoints
 WHERE attempt_id=NEW.attempt_id AND revision=NEW.registered_revision;
 IF candidate IS NOT NULL THEN
   desired_supersedes := candidate->'provider_operations'->NEW.request_id->>'supersedes';
   IF desired_supersedes IS NULL THEN
     SELECT x.value->>'supersedes' INTO desired_supersedes
       FROM jsonb_each(candidate->'stages') x
       WHERE x.value->>'request_id'=NEW.request_id LIMIT 1;
   END IF;
 END IF;
 IF NEW.supersedes IS NOT NULL AND desired_supersedes IS NOT NULL AND NEW.supersedes IS DISTINCT FROM desired_supersedes THEN
   RAISE EXCEPTION 'PROVIDER_RESERVATION_CONFLICT';
 END IF;
 IF NEW.supersedes IS NULL AND desired_supersedes IS NOT NULL THEN NEW.supersedes := desired_supersedes; END IF;
 SELECT o.request_id,o.registered_revision INTO prior
 FROM multiplan_recovery_isolated.operations o
 WHERE o.attempt_id=NEW.attempt_id AND o.family=NEW.family AND o.input_hash=NEW.input_hash
   AND o.request_id<>NEW.request_id
 ORDER BY o.registered_revision DESC,o.request_id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF head_state IS NULL THEN RAISE EXCEPTION 'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY'; END IF;
 SELECT po.value->>'state',po.value->'result',po.value->>'result_hash' INTO prior_state,prior_result,prior_result_hash
 FROM jsonb_each(coalesce(head_state->'provider_operations','{}'::jsonb)) po
 WHERE po.key=prior.request_id;
 IF prior_state IS NULL THEN
   SELECT st.value->>'operation' INTO prior_state
   FROM jsonb_each(coalesce(head_state->'stages','{}'::jsonb)) st
   WHERE st.value->>'request_id'=prior.request_id LIMIT 1;
 END IF;
 IF prior_state IS NULL THEN
   SELECT fam.value->>'status' INTO prior_state
   FROM jsonb_each(coalesce(head_state->'review_state'->'data'->'families','{}'::jsonb)) fam
   WHERE fam.value->>'request_id'=prior.request_id LIMIT 1;
 END IF;
 IF prior_state IS DISTINCT FROM 'FAILED' THEN
   RAISE EXCEPTION 'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY';
 END IF;
 -- A replacement requires a durable, structured terminal failure and an
 -- explicit edge to the immediately previous reservation. UNKNOWN/PENDING,
 -- absent evidence, malformed results and success are never supersedable.
 definitive := prior_result IS NOT NULL AND jsonb_typeof(prior_result)='object'
   AND jsonb_typeof(prior_result->'http_status')='number'
   -- Only a durable, non-transient client/contract rejection is terminal.
   -- Timeouts, conflicts, rate limits and every 5xx remain non-retryable.
   AND (prior_result->>'http_status')::integer BETWEEN 400 AND 499
   AND (prior_result->>'http_status')::integer NOT IN (408,409,425,429)
   AND jsonb_typeof(prior_result->'body')='object'
   AND coalesce(prior_result_hash,'') ~ '^[a-f0-9]{64}$';
 IF NOT definitive OR NEW.supersedes IS DISTINCT FROM prior.request_id THEN
   RAISE EXCEPTION 'UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY';
 END IF;
 RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS operation_reservation_guard ON multiplan_recovery_isolated.operations;
CREATE TRIGGER operation_reservation_guard BEFORE INSERT ON multiplan_recovery_isolated.operations
FOR EACH ROW EXECUTE FUNCTION multiplan_recovery_isolated.guard_operation_reservation();
GRANT SELECT ON multiplan_recovery_isolated.operations TO postgres;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM multiplan_recovery_isolated.operations GROUP BY attempt_id,family,input_hash HAVING count(*)>1)
 THEN RAISE EXCEPTION 'R5_SECURITY_V2_EXISTING_DUPLICATE_RESERVATIONS_REQUIRE_REVIEW'; END IF;
END $$;
SET LOCAL ROLE multiplan_recovery_isolated_owner;
REVOKE SELECT ON multiplan_recovery_isolated.operations FROM postgres;
REVOKE ALL ON FUNCTION multiplan_recovery_isolated.current_r5_identity_assertion(),multiplan_recovery_isolated.verified_actor_uid(),multiplan_recovery_isolated.assert_worker_identity(uuid,uuid),multiplan_recovery_isolated.guard_operation_reservation() FROM PUBLIC,anon,authenticated,service_role,
 multiplan_recovery_canonical_executor,multiplan_recovery_checkpoint_executor,multiplan_recovery_isolated_executor;
GRANT EXECUTE ON FUNCTION multiplan_recovery_isolated.current_r5_identity_assertion(),multiplan_recovery_isolated.verified_actor_uid(),multiplan_recovery_isolated.assert_worker_identity(uuid,uuid) TO multiplan_recovery_isolated_owner;
GRANT USAGE,CREATE ON SCHEMA multiplan_recovery_isolated TO postgres;
GRANT EXECUTE ON FUNCTION multiplan_recovery_isolated.current_r5_identity_assertion() TO postgres;
RESET ROLE;
-- Existing live-run guard is intentionally postgres-owned; preserve that owner
-- and its fixed search_path while replacing only its GUC-based identity logic.
CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.assert_live_plan_run_owner(p_run uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE claims jsonb; actor uuid; actual_owner uuid;
BEGIN
 claims := multiplan_recovery_isolated.current_r5_identity_assertion();
 actor := (claims->>'sub')::uuid;
 IF claims->>'run_id' IS DISTINCT FROM p_run::text THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
 SELECT p.user_id INTO actual_owner FROM public.plan_runs p WHERE p.run_id=p_run FOR SHARE OF p;
 IF NOT FOUND OR actual_owner IS DISTINCT FROM actor THEN
   RAISE EXCEPTION 'RECOVERY_FORBIDDEN' USING errcode='42501';
 END IF;
END $$;
REVOKE ALL ON FUNCTION multiplan_recovery_isolated.assert_live_plan_run_owner(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION multiplan_recovery_isolated.assert_live_plan_run_owner(uuid) TO multiplan_recovery_isolated_owner,multiplan_recovery_isolated_executor;
SET LOCAL ROLE multiplan_recovery_isolated_owner;
REVOKE CREATE ON SCHEMA multiplan_recovery_isolated FROM postgres;
RESET ROLE;
REVOKE multiplan_recovery_isolated_owner FROM multiplan_stage7_r5_security_v2_installer;
REVOKE multiplan_stage7_r5_security_v2_installer FROM postgres;
DROP ROLE multiplan_stage7_r5_security_v2_installer;
COMMIT;
