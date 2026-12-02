-- Session settings are operator acknowledgements, NOT proof of project identity.
-- The target guard must ALSO pin URL, DB hostname and verified TLS externally.
do $guard$
declare ref text:=current_setting('multiplan.validation.project_ref',true);
begin
 if ref is null or ref !~ '^[a-z]{20}$' or ref='dvcrwzxznuqongutnifn'
 or current_setting('multiplan.validation.authorized_isolated',true) is distinct from 'YES'
 then raise exception 'ISOLATED_TARGET_REQUIRED'; end if;
 if current_user in ('anon','authenticated','service_role') then raise exception 'MIGRATION_ROLE_REQUIRED'; end if;
 if to_regclass('public.plan_runs') is null then raise exception 'VERIFIED_PLAN_RUNS_SCHEMA_REQUIRED'; end if;
 if exists(select 1 from public.plan_runs) then raise exception 'EMPTY_ISOLATED_PLAN_RUNS_REQUIRED'; end if;
 if exists(select 1 from pg_roles where rolname in ('multiplan_recovery_owner','multiplan_recovery_executor','multiplan_stage7_worker'))
 or to_regnamespace('multiplan_recovery') is not null then raise exception 'FRESH_ISOLATED_RECOVERY_REQUIRED'; end if;
end $guard$;
