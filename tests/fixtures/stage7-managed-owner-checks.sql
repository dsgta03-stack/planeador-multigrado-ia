-- Real RLS, synthetic subjects. Everything is rolled back, no enduring users/runs.
begin;
insert into auth.users values('20000000-0000-4000-8000-000000000001'),('20000000-0000-4000-8000-000000000002');
insert into public.plan_runs values
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002'),
 ('10000000-0000-4000-8000-000000000003',null);
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
do $$ begin
 if (select count(*) from public.plan_runs)<>1 or not exists(select 1 from public.plan_runs where run_id='10000000-0000-4000-8000-000000000001') then raise exception 'OWNER_A_ISOLATION'; end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.plan_runs)<>1 or not exists(select 1 from public.plan_runs where run_id='10000000-0000-4000-8000-000000000002') then raise exception 'OWNER_B_ISOLATION'; end if;
end $$;
set local role multiplan_recovery_executor;
select multiplan_recovery.create_stage_attempt('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',
 '{"constraints":{},"curriculum":{},"methodology":{}}',
 '{"owner":"20000000-0000-4000-8000-000000000002","run_id":"10000000-0000-4000-8000-000000000002","attempt_id":"30000000-0000-4000-8000-000000000002","sources_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","code_version":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}',
 '{"checkpoint_version":"PIPELINE_STAGE_CHECKPOINT_V1"}');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
do $$ begin
 begin perform multiplan_recovery.read_state('30000000-0000-4000-8000-000000000002'); raise exception 'CROSS_OWNER_ACCEPTED';
 exception when insufficient_privilege then if sqlerrm <> 'RECOVERY_FORBIDDEN' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 begin perform multiplan_recovery.read_state('30000000-0000-4000-8000-000000000002'); raise exception 'EMPTY_IDENTITY_ACCEPTED';
 exception when insufficient_privilege then if sqlerrm <> 'RECOVERY_FORBIDDEN' then raise; end if; end;
end $$;
rollback;
