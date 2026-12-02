-- R5 curriculum schema install preflight. SELECT-only; target via explicit LAB project ref.
-- Expected remote CLI target: uttzuegoegquowakyfoh. This file never writes.
SELECT current_database() AS database_name,
       current_user AS effective_user,
       session_user AS login_user,
       current_setting('server_version') AS postgres_version;

SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls
FROM pg_roles
WHERE rolname IN ('postgres', 'anon', 'authenticated')
ORDER BY rolname;

SELECT current_user AS effective_user,
       has_schema_privilege(current_user, 'public', 'USAGE') AS public_usage,
       has_schema_privilege(current_user, 'public', 'CREATE') AS public_create;

SELECT expected.table_name,
       to_regclass(format('public.%I', expected.table_name)) IS NOT NULL AS already_exists
FROM (VALUES ('pda'), ('projects_ltg'), ('project_pda'), ('ltg_project_activities'))
     AS expected(table_name)
ORDER BY expected.table_name;
