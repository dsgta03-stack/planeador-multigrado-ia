-- DRAFT ONLY. NOT APPLIED, NOT A REGISTERED SUPABASE MIGRATION.
-- Derived from the tested local contract; transaction body/functions unchanged.
-- Real schema facts supplied by the user; auth.uid definition and role provisioning pending.
-- No grants to browser roles and no backend login provisioning.
begin;
do $$
begin
 -- Supabase draft: metadata checks only; no application rows are queried here.
 if to_regclass('auth.users') is null then raise exception 'SUPABASE_AUTH_USERS_REQUIRED'; end if;
 if not exists(select 1 from pg_constraint c
   where c.conrelid=to_regclass('public.plan_runs') and c.contype='p'
   and c.conkey=array[(select attnum from pg_attribute where attrelid=to_regclass('public.plan_runs') and attname='run_id' and not attisdropped)]::smallint[])
 then raise exception 'PLAN_RUNS_PRIMARY_KEY_REQUIRED'; end if;
 if not exists(select 1 from pg_constraint c
   where c.conrelid=to_regclass('public.plan_runs') and c.confrelid='auth.users'::regclass
   and c.contype='f' and c.confdeltype='n'
   and c.conkey=array[(select attnum from pg_attribute where attrelid=to_regclass('public.plan_runs') and attname='user_id' and not attisdropped)]::smallint[]
   and c.confkey=array[(select attnum from pg_attribute where attrelid='auth.users'::regclass and attname='id' and not attisdropped)]::smallint[])
 then raise exception 'PLAN_RUNS_AUTH_OWNER_FK_REQUIRED'; end if;
 if to_regprocedure('auth.uid()') is null then raise exception 'AUTH_UID_REQUIRED'; end if;
 if to_regclass('public.plan_runs') is null then raise exception 'PLAN_RUNS_DDL_REQUIRED'; end if;
 if not exists(select 1 from pg_attribute where attrelid='public.plan_runs'::regclass and attname='run_id' and atttypid='uuid'::regtype and not attisdropped)
 or not exists(select 1 from pg_attribute where attrelid='public.plan_runs'::regclass and attname='user_id' and atttypid='uuid'::regtype and not attisdropped)
 then raise exception 'PLAN_RUNS_UUID_TYPES_REQUIRE_VERIFICATION'; end if;
 if not (select relrowsecurity from pg_class where oid='public.plan_runs'::regclass) then
  raise exception 'PLAN_RUNS_RLS_REQUIRED';
 end if;
end $$;

-- Fresh roles only. Existing roles require a separate privilege review.
create role multiplan_recovery_owner nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
create role multiplan_recovery_executor nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
create schema multiplan_recovery authorization multiplan_recovery_owner;
revoke all on schema multiplan_recovery from public;
grant usage on schema public,auth to multiplan_recovery_owner;
grant execute on function auth.uid() to multiplan_recovery_owner;
grant select(run_id,user_id) on public.plan_runs to multiplan_recovery_owner;
grant references(run_id) on public.plan_runs to multiplan_recovery_owner;
-- Narrow read policy for the internal function owner; no new browser grants.
create policy multiplan_recovery_owned_run_read on public.plan_runs
 for select to multiplan_recovery_owner using(user_id=(select auth.uid()));

set local role multiplan_recovery_owner;
alter default privileges in schema multiplan_recovery revoke execute on functions from public;

create table multiplan_recovery.attempts(
 attempt_id uuid primary key,
 run_id uuid not null references public.plan_runs(run_id), -- FK also requires actual uniqueness
 owner_id uuid not null,
 sources jsonb not null check(jsonb_typeof(sources)='object'),
 bindings jsonb not null check(jsonb_typeof(bindings)='object'),
 versions jsonb not null check(jsonb_typeof(versions)='object'),
 revision bigint not null default 0 check(revision>=0),
 fence bigint not null default 0 check(fence>=0),
 holder uuid,
 lease_until timestamptz,
 finished boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),
 check((holder is null)=(lease_until is null))
);
create index attempts_owner_run on multiplan_recovery.attempts(owner_id,run_id);
create table multiplan_recovery.checkpoints(
 attempt_id uuid not null references multiplan_recovery.attempts(attempt_id),
 revision bigint not null check(revision>0),
 fence bigint not null,
 payload text not null check(octet_length(payload)<=8000000),
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp(),
 primary key(attempt_id,revision)
);
-- Permanent reservation of request IDs: no reassignment to another attempt or family.
create table multiplan_recovery.operations(
 request_id text primary key,
 attempt_id uuid not null,
 registered_revision bigint not null,
 family text not null check(family in ('WORKED','METHODOLOGY','FUNCTIONAL')),
 input_hash text not null check(input_hash ~ '^[a-f0-9]{64}$'),
 code_version text not null check(code_version ~ '^[a-f0-9]{64}$'),
 supersedes text references multiplan_recovery.operations(request_id),
 foreign key(attempt_id,registered_revision) references multiplan_recovery.checkpoints(attempt_id,revision)
);

alter table multiplan_recovery.attempts enable row level security;
alter table multiplan_recovery.attempts force row level security;
alter table multiplan_recovery.checkpoints enable row level security;
alter table multiplan_recovery.checkpoints force row level security;
alter table multiplan_recovery.operations enable row level security;
alter table multiplan_recovery.operations force row level security;
create policy owned_attempt on multiplan_recovery.attempts for all to multiplan_recovery_owner
 using(owner_id=(select auth.uid()) and exists(select 1 from public.plan_runs p where p.run_id=attempts.run_id and p.user_id=(select auth.uid())))
 with check(owner_id=(select auth.uid()) and exists(select 1 from public.plan_runs p where p.run_id=attempts.run_id and p.user_id=(select auth.uid())));
create policy owned_checkpoint on multiplan_recovery.checkpoints for all to multiplan_recovery_owner
 using(exists(select 1 from multiplan_recovery.attempts a where a.attempt_id=checkpoints.attempt_id))
 with check(exists(select 1 from multiplan_recovery.attempts a where a.attempt_id=checkpoints.attempt_id));
create policy owned_operation on multiplan_recovery.operations for all to multiplan_recovery_owner
 using(exists(select 1 from multiplan_recovery.attempts a where a.attempt_id=operations.attempt_id))
 with check(exists(select 1 from multiplan_recovery.attempts a where a.attempt_id=operations.attempt_id));

create function multiplan_recovery.immutable_row() returns trigger
 language plpgsql set search_path=pg_catalog as $$
begin raise exception 'IMMUTABLE_RECOVERY_RECORD' using errcode='42501'; end $$;
create trigger immutable_checkpoint before update or delete on multiplan_recovery.checkpoints
 for each row execute function multiplan_recovery.immutable_row();
create trigger immutable_operation before update or delete on multiplan_recovery.operations
 for each row execute function multiplan_recovery.immutable_row();
create function multiplan_recovery.immutable_attempt_binding() returns trigger
 language plpgsql set search_path=pg_catalog as $$
begin
 if (new.attempt_id,new.run_id,new.owner_id,new.sources,new.bindings,new.versions,new.created_at)
 is distinct from (old.attempt_id,old.run_id,old.owner_id,old.sources,old.bindings,old.versions,old.created_at)
 then raise exception 'IMMUTABLE_ATTEMPT_BINDING' using errcode='42501'; end if;
 return new;
end $$;
create trigger immutable_attempt_binding before update on multiplan_recovery.attempts
 for each row execute function multiplan_recovery.immutable_attempt_binding();

create function multiplan_recovery.lock_owned(p_attempt uuid)
 returns multiplan_recovery.attempts language plpgsql security definer
 set search_path=pg_catalog,multiplan_recovery as $$
declare a multiplan_recovery.attempts;
begin
 if auth.uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 select * into a from multiplan_recovery.attempts where attempt_id=p_attempt for update;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 return a;
end $$;
create function multiplan_recovery.assert_lease(a multiplan_recovery.attempts,p_holder uuid,p_fence bigint,p_revision bigint)
 returns void language plpgsql set search_path=pg_catalog as $$
begin
 if a.finished then raise exception 'RECOVERY_FINISHED'; end if;
 if p_holder is null or p_fence is null or a.holder is distinct from p_holder or a.fence<>p_fence
 or a.lease_until is null or a.lease_until<=clock_timestamp() then raise exception 'STALE_RECOVERY_LEASE'; end if;
 if p_revision is null or a.revision<>p_revision then raise exception 'STALE_RECOVERY_REVISION'; end if;
end $$;

create function multiplan_recovery.create_attempt(p_attempt uuid,p_run uuid,p_sources jsonb,p_bindings jsonb,p_versions jsonb)
 returns void language plpgsql security definer set search_path=pg_catalog,multiplan_recovery as $$
declare k text;
begin
 if auth.uid() is null or not exists(select 1 from public.plan_runs where run_id=p_run and user_id=auth.uid())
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
 insert into multiplan_recovery.attempts(attempt_id,run_id,owner_id,sources,bindings,versions)
 values(p_attempt,p_run,auth.uid(),p_sources,p_bindings,p_versions);
end $$;

create function multiplan_recovery.acquire(p_attempt uuid,p_holder uuid,p_revision bigint,p_bindings jsonb,p_versions jsonb,p_seconds integer default 60)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,multiplan_recovery as $$
declare a multiplan_recovery.attempts;
begin
 a:=multiplan_recovery.lock_owned(p_attempt);
 if p_holder is null or p_seconds is null or p_seconds not between 1 and 300 then raise exception 'INVALID_RECOVERY_LEASE'; end if;
 if a.finished then raise exception 'RECOVERY_FINISHED'; end if;
 if a.bindings is distinct from p_bindings or a.versions is distinct from p_versions then raise exception 'RECOVERY_VERSION_OR_BINDING_MISMATCH'; end if;
 if p_revision is null or a.revision<>p_revision then raise exception 'STALE_RECOVERY_REVISION'; end if;
 if a.lease_until>clock_timestamp() then raise exception 'RECOVERY_BUSY'; end if;
 update multiplan_recovery.attempts set holder=p_holder,fence=fence+1,
 lease_until=clock_timestamp()+make_interval(secs=>p_seconds) where attempt_id=p_attempt returning * into a;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 return jsonb_build_object('revision',a.revision,'fence',a.fence,'lease_until',a.lease_until);
end $$;

create function multiplan_recovery.renew(p_attempt uuid,p_holder uuid,p_fence bigint,p_revision bigint,p_seconds integer default 60)
 returns timestamptz language plpgsql security definer set search_path=pg_catalog,multiplan_recovery as $$
declare a multiplan_recovery.attempts; until_at timestamptz;
begin
 a:=multiplan_recovery.lock_owned(p_attempt);perform multiplan_recovery.assert_lease(a,p_holder,p_fence,p_revision);
 if p_seconds is null or p_seconds not between 1 and 300 then raise exception 'INVALID_RECOVERY_LEASE'; end if;
 until_at:=clock_timestamp()+make_interval(secs=>p_seconds);
 update multiplan_recovery.attempts set lease_until=until_at where attempt_id=p_attempt and lease_until>clock_timestamp();
 if not found then raise exception 'STALE_RECOVERY_LEASE'; end if;
 return until_at;
end $$;

create function multiplan_recovery.append_state(p_attempt uuid,p_holder uuid,p_fence bigint,p_revision bigint,p_payload text,p_sha256 text,p_allow_retry boolean default false)
 returns bigint language plpgsql security definer set search_path=pg_catalog,multiplan_recovery as $$
declare a multiplan_recovery.attempts; doc jsonb; s jsonb; snap jsonb; old_state jsonb;
 f text; n jsonb; o jsonb; digest_text text; new_revision bigint;
begin
 a:=multiplan_recovery.lock_owned(p_attempt);perform multiplan_recovery.assert_lease(a,p_holder,p_fence,p_revision);
 if p_payload is null or octet_length(p_payload)>8000000 then raise exception 'INVALID_CHECKPOINT'; end if;
 digest_text:=encode(sha256(convert_to(p_payload,'UTF8')),'hex');
 if digest_text is distinct from p_sha256 then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 begin doc:=p_payload::jsonb;
 exception when invalid_text_representation then raise exception 'INVALID_CHECKPOINT_JSON'; end;
 s:=doc->'data';snap:=s->'snapshot';
 if jsonb_typeof(doc) is distinct from 'object' or jsonb_typeof(s) is distinct from 'object'
 or not(s ?& array['owner','project_id','version','code_version','sources','snapshot','families','finished'])
 or coalesce(doc->>'digest','') !~ '^[a-f0-9]{64}$'
 or s->>'owner' is distinct from a.owner_id::text or s->>'project_id' is distinct from a.run_id::text
 or s->>'version' is distinct from a.versions->>'checkpoint_version'
 or s->>'code_version' is distinct from a.versions->>'code_version'
 or s->'sources' is distinct from a.sources or jsonb_typeof(s->'families') is distinct from 'object'
 or jsonb_typeof(s->'finished') is distinct from 'boolean' then raise exception 'CHECKPOINT_BINDING_MISMATCH'; end if;
 if a.revision>0 then
  select c.payload::jsonb->'data' into old_state from multiplan_recovery.checkpoints c where c.attempt_id=p_attempt and c.revision=a.revision;
 end if;
 -- INITIALIZING is retained, but cannot contain operations or be called resumable.
 if snap is null or snap='null'::jsonb then
  if s->'families'<>'{}'::jsonb or (s->>'finished')::boolean or (old_state->'snapshot' is not null and old_state->'snapshot'<>'null'::jsonb)
  then raise exception 'INCOMPLETE_CHECKPOINT'; end if;
 else
  if jsonb_typeof(snap) is distinct from 'object' or not(snap ?& array['blueprintEnvelope','blueprintApproval','graph','proposal','semantic','semanticProvider','projectComposition'])
  or snap->>'blueprint_hash' is distinct from a.bindings->>'blueprint_hash'
  or snap->>'graph_hash' is distinct from a.bindings->>'graph_hash'
  or snap->'projectComposition'->>'composition_id' is distinct from a.bindings->>'composition_id'
  or snap->'graph'->>'graph_id' is distinct from a.bindings->>'graph_id'
  or snap->'graph'->>'revision' is distinct from a.bindings->>'graph_revision'
  then raise exception 'CHECKPOINT_BINDING_MISMATCH'; end if;
  foreach f in array array['blueprintEnvelope','blueprintApproval','graph','proposal','semantic','semanticProvider','projectComposition'] loop
   if jsonb_typeof(snap->f) is distinct from 'object' then raise exception 'INCOMPLETE_CHECKPOINT'; end if;
  end loop;
 end if;
 if exists(select 1 from jsonb_object_keys(s->'families') k where k not in ('WORKED','METHODOLOGY','FUNCTIONAL')) then raise exception 'INVALID_REVIEW_FAMILY'; end if;
 new_revision:=a.revision+1;
 insert into multiplan_recovery.checkpoints(attempt_id,revision,fence,payload,payload_sha256)
 values(p_attempt,new_revision,p_fence,p_payload,digest_text);
 foreach f in array array['WORKED','METHODOLOGY','FUNCTIONAL'] loop
  n:=s->'families'->f;o:=old_state->'families'->f;
  if n is null then
   if o is not null then raise exception 'REVIEW_OPERATION_REMOVED'; end if;
   continue;
  end if;
  if jsonb_typeof(n) is distinct from 'object' or n->>'focus' is distinct from f
  or n->>'code_version' is distinct from a.versions->>'code_version'
  or n->>'input_hash' is distinct from a.bindings->>'critical_input_hash'
  or coalesce(n->>'input_hash','') !~ '^[a-f0-9]{64}$'
  or coalesce(n->>'request_id','') !~ ('^sessiongraph-review-'||lower(f)||'-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
  or coalesce(n->>'status','') not in ('PENDING','ACCEPTED','FAILED','COMPLETED') then raise exception 'INVALID_REVIEW_OPERATION'; end if;
  if o is null or n->>'request_id' is distinct from o->>'request_id' then
   if n->>'status'<>'PENDING' then raise exception 'PENDING_REGISTRATION_REQUIRED'; end if;
   if o is not null and (o->>'status'<>'FAILED' or p_allow_retry is distinct from true or coalesce(o->>'provider_status','') not in ('429','500','502','503','504'))
   then raise exception 'AMBIGUOUS_OPERATION_CANNOT_BE_REPLACED'; end if;
   if o is not null and n->>'input_hash' is distinct from o->>'input_hash' then raise exception 'REVIEW_INPUT_CHANGED'; end if;
   insert into multiplan_recovery.operations(request_id,attempt_id,registered_revision,family,input_hash,code_version,supersedes)
   values(n->>'request_id',p_attempt,new_revision,f,n->>'input_hash',n->>'code_version',o->>'request_id');
  else
   if n->>'input_hash' is distinct from o->>'input_hash' then raise exception 'REVIEW_INPUT_CHANGED'; end if;
   if o->>'status' in ('COMPLETED','FAILED') and n is distinct from o then raise exception 'TERMINAL_REVIEW_IS_IMMUTABLE'; end if;
   if o->>'status'='ACCEPTED' and n->>'status'='PENDING' then raise exception 'INVALID_REVIEW_TRANSITION'; end if;
  end if;
  if n->>'status'='COMPLETED' and (jsonb_typeof(n->'result') is distinct from 'object'
   or jsonb_typeof(n->'result'->'rows') is distinct from 'array'
   or n->'result'->'provider'->>'request_id' is distinct from n->>'request_id'
   or n->'result'->'provider'->>'focus' is distinct from f or coalesce(n->>'result_hash','') !~ '^[a-f0-9]{64}$')
  then raise exception 'INVALID_COMPLETED_REVIEW'; end if;
 end loop;
 if (s->>'finished')::boolean and (s->>'final_status' is distinct from 'READY_FOR_TEACHER'
  or exists(select 1 from unnest(array['WORKED','METHODOLOGY','FUNCTIONAL']) as t(focus) where s->'families'->t.focus->>'status' is distinct from 'COMPLETED'))
 then raise exception 'INCOMPLETE_FINAL_CHECKPOINT'; end if;
 -- Recheck wall clock after validation: transaction rollback includes inserted rows.
 perform multiplan_recovery.assert_lease(a,p_holder,p_fence,p_revision);
 update multiplan_recovery.attempts set revision=new_revision,finished=(s->>'finished')::boolean
 where attempt_id=p_attempt and fence=p_fence and holder=p_holder and lease_until>clock_timestamp();
 if not found then raise exception 'STALE_RECOVERY_LEASE'; end if;
 return new_revision;
end $$;

create function multiplan_recovery.read_state(p_attempt uuid)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,multiplan_recovery as $$
declare result jsonb; raw_payload text;
begin
 if auth.uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 -- One statement snapshot for consistent head and payload; it does not acquire a lease.
 select jsonb_build_object('revision',a.revision,'bindings',a.bindings,'versions',a.versions,
 'payload',c.payload,'payload_sha256',c.payload_sha256,'finished',a.finished,
 'resumable',coalesce(a.revision>0 and c.payload::jsonb->'data'->'snapshot'<>'null'::jsonb,false))
 into result from multiplan_recovery.attempts a left join multiplan_recovery.checkpoints c
 on c.attempt_id=a.attempt_id and c.revision=a.revision where a.attempt_id=p_attempt;
 if not found then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 raw_payload:=result->>'payload';
 if (result->>'revision')::bigint>0 and (raw_payload is null or encode(sha256(convert_to(raw_payload,'UTF8')),'hex') is distinct from result->>'payload_sha256')
 then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 return result;
end $$;

create function multiplan_recovery.release(p_attempt uuid,p_holder uuid,p_fence bigint,p_revision bigint)
 returns void language plpgsql security definer set search_path=pg_catalog,multiplan_recovery as $$
declare a multiplan_recovery.attempts;
begin
 a:=multiplan_recovery.lock_owned(p_attempt);
 -- Completion does not prevent releasing the current live lease.
 if p_holder is null or a.holder is distinct from p_holder or a.fence is distinct from p_fence
 or a.revision is distinct from p_revision or a.lease_until is null or a.lease_until<=clock_timestamp()
 then raise exception 'STALE_RECOVERY_LEASE'; end if;
 update multiplan_recovery.attempts set holder=null,lease_until=null,fence=fence+1 where attempt_id=p_attempt and lease_until>clock_timestamp();
 if not found then raise exception 'STALE_RECOVERY_LEASE'; end if;
end $$;

revoke all on all tables in schema multiplan_recovery from public;
revoke all on all functions in schema multiplan_recovery from public;
grant usage on schema multiplan_recovery to multiplan_recovery_executor;
grant execute on function multiplan_recovery.create_attempt(uuid,uuid,jsonb,jsonb,jsonb),
 multiplan_recovery.acquire(uuid,uuid,bigint,jsonb,jsonb,integer),
 multiplan_recovery.renew(uuid,uuid,bigint,bigint,integer),
 multiplan_recovery.append_state(uuid,uuid,bigint,bigint,text,text,boolean),
 multiplan_recovery.read_state(uuid),
 multiplan_recovery.release(uuid,uuid,bigint,bigint) to multiplan_recovery_executor;
-- No table DML grants, no grants to anon/authenticated/PUBLIC, no login or role
-- membership for the backend. Provisioning that trusted backend is a later step.
reset role;
commit;
