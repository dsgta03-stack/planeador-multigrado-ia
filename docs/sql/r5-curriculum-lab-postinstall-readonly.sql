-- Post-install verification for the four empty R5 curricular tables. SELECT-only.
-- Run only against LAB project ref uttzuegoegquowakyfoh after installation.

-- Object existence, owner and RLS state.
SELECT expected.table_name,
       c.oid IS NOT NULL AS exists,
       pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls
FROM (VALUES ('pda'), ('projects_ltg'), ('project_pda'), ('ltg_project_activities'))
     AS expected(table_name)
LEFT JOIN pg_class c
       ON c.oid = to_regclass(format('public.%I', expected.table_name))
ORDER BY expected.table_name;

-- Columns and type/nullability/default contract.
SELECT table_name, ordinal_position, column_name, data_type, udt_name,
       is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('pda', 'projects_ltg', 'project_pda', 'ltg_project_activities')
ORDER BY table_name, ordinal_position;

-- Constraints (15 expected from the recovered reference).
SELECT conrelid::regclass AS table_name, conname, contype,
       pg_get_constraintdef(oid, true) AS definition, convalidated
FROM pg_constraint
WHERE conrelid IN (
  'public.pda'::regclass,
  'public.projects_ltg'::regclass,
  'public.project_pda'::regclass,
  'public.ltg_project_activities'::regclass
)
ORDER BY table_name::text, conname;

-- Indexes (14 expected, including primary/unique constraint indexes).
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('pda', 'projects_ltg', 'project_pda', 'ltg_project_activities')
ORDER BY tablename, indexname;

-- Policies (4 expected, SELECT to authenticated only).
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('pda', 'projects_ltg', 'project_pda', 'ltg_project_activities')
ORDER BY tablename, policyname;

-- Effective privileges; expected: authenticated SELECT only, anon has no table privileges.
SELECT table_name,
       has_table_privilege('anon', format('public.%I', table_name), 'SELECT') AS anon_select,
       has_table_privilege('authenticated', format('public.%I', table_name), 'SELECT') AS authenticated_select,
       has_table_privilege('authenticated', format('public.%I', table_name), 'INSERT') AS authenticated_insert,
       has_table_privilege('authenticated', format('public.%I', table_name), 'UPDATE') AS authenticated_update,
       has_table_privilege('authenticated', format('public.%I', table_name), 'DELETE') AS authenticated_delete
FROM (VALUES ('pda'), ('projects_ltg'), ('project_pda'), ('ltg_project_activities'))
     AS expected(table_name)
ORDER BY table_name;

-- Grants recorded on each table (no rows or curriculum text are read here).
SELECT table_name, grantee, privilege_type, is_grantable
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('pda', 'projects_ltg', 'project_pda', 'ltg_project_activities')
ORDER BY table_name, grantee, privilege_type;

-- Empty-table check; this reads aggregate counts only.
SELECT 'pda' AS table_name, count(*) AS row_count FROM public.pda
UNION ALL SELECT 'projects_ltg', count(*) FROM public.projects_ltg
UNION ALL SELECT 'project_pda', count(*) FROM public.project_pda
UNION ALL SELECT 'ltg_project_activities', count(*) FROM public.ltg_project_activities
ORDER BY table_name;

-- No sequence/default is part of this empty-schema candidate.
SELECT c.oid::regclass AS sequence_name
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'S'
  AND c.relname = 'ltg_project_activities_id_seq';
