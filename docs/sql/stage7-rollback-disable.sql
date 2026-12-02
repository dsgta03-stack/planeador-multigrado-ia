-- Quarantine, NOT destructive down migration. Requires isolated target approval.
begin;
do $stop$
declare ref text:=current_setting('multiplan.validation.project_ref',true); marker text;
begin
 marker:=obj_description('multiplan_recovery'::regnamespace,'pg_namespace');
 if ref is null or ref='dvcrwzxznuqongutnifn' or ref !~ '^[a-z]{20}$'
 or current_setting('multiplan.validation.authorized_isolated',true) is distinct from 'YES'
 or marker is null or marker not like 'MULTIPLAN_STAGE7_ISOLATED:'||ref||':%'
 then raise exception 'ISOLATED_TARGET_REQUIRED'; end if;
end $stop$;
alter role multiplan_stage7_worker nologin;
revoke multiplan_recovery_executor from multiplan_stage7_worker;
-- Existing connections must also be closed by the isolated runner. Do not
-- terminate unrelated sessions or drop plan_runs/auth users here.
commit;
