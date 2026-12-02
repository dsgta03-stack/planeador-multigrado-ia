-- Read-only assertions. No tokens, users, row contents or function source printed.
do $audit$
declare r record;
begin
 if exists(select 1 from pg_roles where rolname in ('multiplan_recovery_owner','multiplan_recovery_executor','multiplan_stage7_worker')
 and (rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolcanlogin)) then raise exception 'UNSAFE_RECOVERY_ROLE'; end if;
 if (select count(*) from pg_roles where rolname in ('multiplan_recovery_owner','multiplan_recovery_executor','multiplan_stage7_worker'))<>3 then raise exception 'MISSING_RECOVERY_ROLE'; end if;
 if (select count(*) from pg_class where relnamespace='multiplan_recovery'::regnamespace and relkind='r' and relrowsecurity and relforcerowsecurity)<>3 then raise exception 'FORCE_RLS_REQUIRED'; end if;
 for r in select p.oid,p.oid::regprocedure as signature,p.proowner,p.prosecdef,p.proconfig from pg_proc p where p.pronamespace='multiplan_recovery'::regnamespace loop
  if r.proowner<>(select oid from pg_roles where rolname='multiplan_recovery_owner') then raise exception 'UNTRUSTED_FUNCTION_OWNER'; end if;
  if not coalesce(r.proconfig @> array['search_path=pg_catalog, multiplan_recovery, pg_temp'],false) then raise exception 'UNSAFE_SEARCH_PATH'; end if;
  if exists(select 1 from aclexplode(coalesce((select proacl from pg_proc where oid=r.oid),acldefault('f',r.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'PUBLIC_FUNCTION_EXECUTE'; end if;
  if has_function_privilege('authenticated',r.oid,'execute') or has_function_privilege('anon',r.oid,'execute') or has_function_privilege('service_role',r.oid,'execute') then raise exception 'UNEXPECTED_FUNCTION_ACCESS'; end if;
 end loop;
 if has_schema_privilege('authenticated','multiplan_recovery','usage') or has_schema_privilege('anon','multiplan_recovery','usage') or has_schema_privilege('service_role','multiplan_recovery','usage') then raise exception 'PRIVATE_SCHEMA_EXPOSED'; end if;
 if pg_has_role('multiplan_stage7_worker','multiplan_recovery_owner','MEMBER') or pg_has_role('authenticated','multiplan_recovery_executor','MEMBER') or pg_has_role('anon','multiplan_recovery_executor','MEMBER') then raise exception 'UNSAFE_ROLE_MEMBERSHIP'; end if;
 if has_table_privilege('multiplan_recovery_executor',(select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='multiplan_recovery' and c.relname='attempts'),'INSERT,UPDATE,DELETE') then raise exception 'DIRECT_DML_ALLOWED'; end if;
end $audit$;
