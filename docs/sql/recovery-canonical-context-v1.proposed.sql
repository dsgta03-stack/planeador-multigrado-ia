-- LAB REVIEW DRAFT. Additive to the installed Stage 7 private schema only.
-- No browser grants; no JWT verifier. Claims must come from the private worker
-- AFTER Supabase Auth + owned plan_runs verification. Never expose this SQL role.
begin;
set local role multiplan_recovery_owner;
create table multiplan_recovery.canonical_contexts(
 run_id uuid primary key references public.plan_runs(run_id),
 owner_id uuid not null,
 initial_attempt_id uuid not null unique,
 context_version text not null check(context_version='CANONICAL_RECOVERY_CONTEXT_V1'),
 payload text not null check(octet_length(payload)<=8000000),
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$'),
 sources_sha256 text not null check(sources_sha256 ~ '^[a-f0-9]{64}$'),
 versions jsonb not null check(jsonb_typeof(versions)='object'),
 code_version text not null check(code_version ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp()
);
alter table multiplan_recovery.canonical_contexts enable row level security;
alter table multiplan_recovery.canonical_contexts force row level security;
create policy owned_canonical_context on multiplan_recovery.canonical_contexts
 for all to multiplan_recovery_owner
 using(owner_id=(select multiplan_recovery.verified_actor_uid()) and exists(
 select 1 from public.plan_runs p where p.run_id=canonical_contexts.run_id
 and p.user_id=(select multiplan_recovery.verified_actor_uid())))
 with check(owner_id=(select multiplan_recovery.verified_actor_uid()) and exists(
 select 1 from public.plan_runs p where p.run_id=canonical_contexts.run_id
 and p.user_id=(select multiplan_recovery.verified_actor_uid())));
create trigger immutable_canonical_context before update or delete on multiplan_recovery.canonical_contexts
 for each row execute function multiplan_recovery.immutable_row();

create function multiplan_recovery.read_canonical_context(p_run uuid,p_attempt uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery as $$
declare c multiplan_recovery.canonical_contexts;
begin
 if multiplan_recovery.verified_actor_uid() is null or not exists(select 1 from public.plan_runs
 where run_id=p_run and user_id=multiplan_recovery.verified_actor_uid()) then
 raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 select * into c from multiplan_recovery.canonical_contexts where run_id=p_run;
 if not found then return null; end if;
 if c.initial_attempt_id is distinct from p_attempt then raise exception 'CANONICAL_CONTEXT_ATTEMPT_MISMATCH'; end if;
 if encode(sha256(convert_to(c.payload,'UTF8')),'hex') is distinct from c.payload_sha256 then
 raise exception 'CANONICAL_CONTEXT_CORRUPT'; end if;
 return jsonb_build_object('payload',c.payload,'payload_sha256',c.payload_sha256);
end $$;

create function multiplan_recovery.put_canonical_context(
 p_run uuid,p_attempt uuid,p_payload text,p_sha256 text,p_sources text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery as $$
declare u uuid:=multiplan_recovery.verified_actor_uid(); d jsonb; c multiplan_recovery.canonical_contexts;
begin
 -- Owned run read needs no UPDATE privilege. The unique run key and ON CONFLICT
 -- serialize concurrent first writes; incompatible losers are rejected below.
 perform 1 from public.plan_runs where run_id=p_run and user_id=u;
 if u is null or not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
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
 insert into multiplan_recovery.canonical_contexts(run_id,owner_id,initial_attempt_id,context_version,
 payload,payload_sha256,sources_sha256,versions,code_version)
 values(p_run,u,p_attempt,d->>'context_version',p_payload,p_sha256,d->>'sources_hash',d->'versions',d->>'code_version')
 on conflict(run_id) do nothing;
 select * into c from multiplan_recovery.canonical_contexts where run_id=p_run;
 if c.initial_attempt_id is distinct from p_attempt then raise exception 'CANONICAL_CONTEXT_ATTEMPT_MISMATCH'; end if;
 if c.payload is distinct from p_payload or c.payload_sha256 is distinct from p_sha256 then
 raise exception 'CANONICAL_CONTEXT_IMMUTABLE'; end if;
 return multiplan_recovery.read_canonical_context(p_run,p_attempt);
end $$;

-- Opt-in shared contexts must exist before an attempt is created, and cannot
-- be replaced with the source copy held inside a checkpoint.
create function multiplan_recovery.assert_stage_canonical_context() returns trigger
language plpgsql security invoker set search_path=pg_catalog,multiplan_recovery as $$
declare c multiplan_recovery.canonical_contexts;
begin
 select * into c from multiplan_recovery.canonical_contexts where run_id=new.run_id;
 if found or new.bindings->'versions'->>'canonical_store'='POSTGRES_CANONICAL_V1'
 or new.versions->'canonical_versions'->>'canonical_store'='POSTGRES_CANONICAL_V1' then
 if not found then raise exception 'CANONICAL_CONTEXT_NOT_PERSISTED'; end if;
 if c.owner_id is distinct from new.owner_id or c.initial_attempt_id is distinct from new.attempt_id
 or c.payload_sha256 is distinct from new.bindings->>'canonical_context_hash'
 or c.sources_sha256 is distinct from new.bindings->>'sources_hash'
 or c.versions is distinct from new.bindings->'versions'
 or new.bindings->'versions'->>'canonical_store' is distinct from 'POSTGRES_CANONICAL_V1'
 or new.versions is distinct from jsonb_build_object('checkpoint_version','PIPELINE_STAGE_CHECKPOINT_V1',
 'code_version',c.code_version,'canonical_versions',c.versions)
 or c.code_version is distinct from new.bindings->>'code_version'
 or c.payload::jsonb->'sources' is distinct from new.sources then
 raise exception 'CANONICAL_CONTEXT_BINDING_MISMATCH'; end if;
 end if;
 return new;
end $$;
create trigger stage_canonical_context before insert on multiplan_recovery.attempts
 for each row execute function multiplan_recovery.assert_stage_canonical_context();
revoke all on table multiplan_recovery.canonical_contexts from public,anon,authenticated,multiplan_recovery_executor;
revoke all on function multiplan_recovery.read_canonical_context(uuid,uuid),
 multiplan_recovery.put_canonical_context(uuid,uuid,text,text,text),
 multiplan_recovery.assert_stage_canonical_context() from public,anon,authenticated;
grant execute on function multiplan_recovery.read_canonical_context(uuid,uuid),
 multiplan_recovery.put_canonical_context(uuid,uuid,text,text,text) to multiplan_recovery_executor;
reset role;
commit;
