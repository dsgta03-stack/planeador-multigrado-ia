-- Additional read-only checks for the managed Auth privilege boundary.
do $managed_audit$ begin
 -- Supabase postgres inherits pg_read_all_data: effective USAGE cannot be
 -- used to detect whether the installer's temporary explicit GRANT remains.
 if exists (
  select 1
  from pg_namespace n
  cross join lateral aclexplode(n.nspacl) a
  where n.nspname='multiplan_recovery'
    and a.grantee=(select oid from pg_roles where rolname=session_user)
    and a.privilege_type='USAGE'
 )
 then raise exception 'TEMPORARY_INSTALLER_ACCESS_NOT_REMOVED'; end if;
 if has_schema_privilege('multiplan_recovery_owner','auth','USAGE')
 or has_function_privilege('multiplan_recovery_owner','auth.uid()','EXECUTE')
 then raise exception 'AUTH_PRIVILEGES_UNEXPECTEDLY_DELEGATED'; end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='multiplan_recovery' and p.proname='verified_actor_uid' and p.pronargs=0 and not p.prosecdef and p.provolatile='s')
 then raise exception 'PRIVATE_INVOKER_HELPER_REQUIRED'; end if;
 if exists(select 1 from pg_proc where pronamespace='multiplan_recovery'::regnamespace and prosrc like '%auth.uid()%')
 or exists(select 1 from pg_policy where polname like 'multiplan_recovery_%' and
 (coalesce(pg_get_expr(polqual,polrelid),'') like '%auth.uid()%'
 or coalesce(pg_get_expr(polwithcheck,polrelid),'') like '%auth.uid()%'))
 then raise exception 'PRIVATE_AUTH_DEPENDENCY'; end if;
end $managed_audit$;
