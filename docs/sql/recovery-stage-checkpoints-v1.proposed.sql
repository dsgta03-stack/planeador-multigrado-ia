-- REVIEW DRAFT ONLY. NOT EXECUTED OR DEPLOYED. No grants to browser roles.
-- Requires recovery-checkpoints-v1.supabase.proposed.sql after independent review.
-- Reuses its private tables, RLS, immutable triggers, owner checks, leases/fences.
-- Validated locally against disposable PostgreSQL 17.12; never applied remotely.
begin;
set local role multiplan_recovery_owner;
alter table multiplan_recovery.operations drop constraint operations_family_check;
alter table multiplan_recovery.operations add constraint operations_family_check
 check(family in ('WORKED','METHODOLOGY','FUNCTIONAL','PROJECT_COMPOSITION',
 'PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REPAIR','SESSION_REVIEW'));

-- Earlier attempts have no graph yet. No fabricated graph/Blueprint binding.
create or replace function multiplan_recovery.create_stage_attempt(
 p_attempt uuid,p_run uuid,p_sources jsonb,p_bindings jsonb,p_versions jsonb)
returns void language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery as $$
begin
 if auth.uid() is null or not exists(select 1 from public.plan_runs
 where run_id=p_run and user_id=auth.uid()) then raise exception 'RECOVERY_FORBIDDEN'; end if;
 if jsonb_typeof(p_sources) is distinct from 'object'
 or not(p_sources ?& array['constraints','curriculum','methodology'])
 or jsonb_typeof(p_bindings) is distinct from 'object'
 or jsonb_typeof(p_versions) is distinct from 'object'
 or p_bindings->>'owner' is distinct from auth.uid()::text
 or p_bindings->>'run_id' is distinct from p_run::text
 or p_bindings->>'attempt_id' is distinct from p_attempt::text
 or coalesce(p_bindings->>'sources_hash','') !~ '^[a-f0-9]{64}$'
 or coalesce(p_bindings->>'code_version','') !~ '^[a-f0-9]{64}$'
 or p_versions->>'checkpoint_version' is distinct from 'PIPELINE_STAGE_CHECKPOINT_V1'
 then raise exception 'RECOVERY_BINDINGS_REQUIRED'; end if;
 insert into multiplan_recovery.attempts(attempt_id,run_id,owner_id,sources,bindings,versions)
 values(p_attempt,p_run,auth.uid(),p_sources,p_bindings,p_versions);
end $$;

create or replace function multiplan_recovery.append_stage_state(
 p_attempt uuid,p_holder uuid,p_fence bigint,p_revision bigint,p_payload text,p_sha256 text)
returns bigint language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery as $$
declare a multiplan_recovery.attempts; doc jsonb; s jsonb; old_s jsonb;
 item record; r jsonb; old_r jsonb; n bigint; actual text; f text; graph_changed boolean; reserved multiplan_recovery.operations;
begin
 a:=multiplan_recovery.lock_owned(p_attempt);
 perform multiplan_recovery.assert_lease(a,p_holder,p_fence,p_revision);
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
 select payload::jsonb->'data' into old_s from multiplan_recovery.checkpoints
 where attempt_id=p_attempt and revision=a.revision;
 if old_s->>'graph_id' is distinct from s->>'graph_id' then raise exception 'IMMUTABLE_GRAPH_ID'; end if;
 if exists(select 1 from jsonb_object_keys(old_s->'stages') k
 where not((s->'stages') ? k)) then raise exception 'STAGE_HISTORY_REMOVAL'; end if;
 end if;
 graph_changed:=(old_s->'review_state'->'data'->'snapshot'->>'graph_hash')
 is distinct from (s->'review_state'->'data'->'snapshot'->>'graph_hash');
 n:=a.revision+1;
 insert into multiplan_recovery.checkpoints(attempt_id,revision,fence,payload,payload_sha256)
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
 insert into multiplan_recovery.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version)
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
 insert into multiplan_recovery.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version)
 values(r->>'request_id',p_attempt,n,f,r->>'input_hash',a.bindings->>'code_version') on conflict(request_id) do nothing;
 select * into reserved from multiplan_recovery.operations where request_id=r->>'request_id';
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
 insert into multiplan_recovery.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version,supersedes)
 values(item.key,p_attempt,n,r->>'family',r->>'input_hash',a.bindings->>'code_version',r->>'supersedes') on conflict(request_id) do nothing;
 select * into reserved from multiplan_recovery.operations where request_id=item.key;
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
 perform multiplan_recovery.assert_lease(a,p_holder,p_fence,p_revision);
 update multiplan_recovery.attempts set revision=n,finished=(s->'final'<>'null'::jsonb)
 where attempt_id=p_attempt and holder=p_holder and fence=p_fence
 and revision=p_revision and lease_until>clock_timestamp();
 if not found then raise exception 'STALE_RECOVERY_LEASE'; end if;
 return n;
end $$;
revoke all on function multiplan_recovery.create_stage_attempt(uuid,uuid,jsonb,jsonb,jsonb),
 multiplan_recovery.append_stage_state(uuid,uuid,bigint,bigint,text,text) from public;
grant execute on function multiplan_recovery.create_stage_attempt(uuid,uuid,jsonb,jsonb,jsonb),
 multiplan_recovery.append_stage_state(uuid,uuid,bigint,bigint,text,text) to multiplan_recovery_executor;
reset role;
commit;
-- No additional table/index: attempts_owner_run, checkpoint PK and request_id PK
-- are reused. Existing RLS/immutable triggers apply. Deployment still requires
-- owner-scoped auth.uid transport, grants review and real concurrency tests.
