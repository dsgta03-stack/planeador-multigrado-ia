-- UNEXECUTED TEST FIXTURE. Synthetic schema, NOT a recovered production DDL.
-- Requires a fresh, disposable PostgreSQL cluster and a superuser connection.
-- Refuses pre-existing application/auth tables. No DROP or production access.
\set ON_ERROR_STOP on
do $$ begin
 if current_database() !~ '^multiplan_recovery_test_' or to_regclass('public.plan_runs') is not null
 or exists(select 1 from pg_namespace where nspname='auth') then raise exception 'EMPTY_ISOLATED_DATABASE_REQUIRED'; end if;
end $$;
create schema auth;
-- Only models a trusted gateway's DB context; does NOT verify a JWT/session.
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.plan_runs(run_id uuid primary key,user_id uuid not null);
alter table public.plan_runs enable row level security;
insert into public.plan_runs values
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002');
\ir ../recovery-checkpoints-v1.proposed.sql

create schema recovery_test;
revoke all on schema recovery_test from public;
create function recovery_test.sources() returns jsonb language sql immutable as $$
 select '{"constraints":{},"curriculum":{},"methodology":{}}'::jsonb
$$;
create function recovery_test.bindings() returns jsonb language sql immutable as $$
 select jsonb_build_object('blueprint_hash',repeat('1',64),'graph_hash',repeat('2',64),
 'sources_hash',repeat('3',64),'critical_input_hash',repeat('5',64),'composition_id','synthetic-composition',
 'graph_id','synthetic-graph','graph_revision',1)
$$;
create function recovery_test.versions() returns jsonb language sql immutable as $$
 select jsonb_build_object('checkpoint_version','LOCAL_REVIEW_CHECKPOINT_V1','code_version',repeat('4',64))
$$;
create function recovery_test.state() returns jsonb language sql immutable as $$
 select jsonb_build_object('version','LOCAL_REVIEW_CHECKPOINT_V1','code_version',repeat('4',64),
 'owner','20000000-0000-4000-8000-000000000001','project_id','10000000-0000-4000-8000-000000000001',
 'sources',recovery_test.sources(),'families','{}'::jsonb,'finished',false,
 'snapshot',jsonb_build_object('blueprintEnvelope','{}'::jsonb,'blueprintApproval','{}'::jsonb,
 'graph',jsonb_build_object('graph_id','synthetic-graph','revision',1),
 'projectComposition',jsonb_build_object('composition_id','synthetic-composition'),
 'proposal','{}'::jsonb,'semantic','{}'::jsonb,'semanticProvider','{}'::jsonb,
 'blueprint_hash',repeat('1',64),'graph_hash',repeat('2',64)))
$$;
-- This is a storage-shape fixture, not a valid curricular plan or phase-1 digest.
create function recovery_test.append(p_attempt uuid,p_holder uuid,p_fence bigint,p_rev bigint,p_state jsonb,p_retry boolean default false)
 returns bigint language plpgsql as $$
declare raw text;
begin
 raw:=jsonb_build_object('data',p_state,'digest',repeat('c',64))::text;
 return multiplan_recovery.append_state(p_attempt,p_holder,p_fence,p_rev,raw,encode(sha256(convert_to(raw,'UTF8')),'hex'),p_retry);
end $$;
create function recovery_test.expect_failure(p_sql text,p_message text) returns void
 language plpgsql security invoker as $$
begin
 begin
  execute p_sql;
 exception when others then
  if sqlerrm=p_message or sqlstate=p_message then return; end if;
  raise exception 'UNEXPECTED_TEST_ERROR: % / %',sqlstate,sqlerrm;
 end;
 raise exception 'EXPECTED_FAILURE_NOT_OBSERVED';
end $$;
create function recovery_test.simulate_write_failure() returns trigger language plpgsql as $$
begin
 if current_setting('recovery_test.fail_write',true)='on' then raise exception 'SIMULATED_WRITE_FAILURE' using errcode='23514'; end if;
 return new;
end $$;
create trigger isolated_simulate_write_failure after insert on multiplan_recovery.operations
 for each row execute function recovery_test.simulate_write_failure();
revoke all on all functions in schema recovery_test from public;
grant usage on schema recovery_test to multiplan_recovery_executor;
grant execute on all functions in schema recovery_test to multiplan_recovery_executor;
