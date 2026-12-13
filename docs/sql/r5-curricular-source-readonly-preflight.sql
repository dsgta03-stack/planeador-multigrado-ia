-- Read-only inventory for the curricular source project only.
-- Execute after setting the connection explicitly to dvcrwzxznuqongutnifn.
-- No row-level curricular content, personal data, secrets, or writes are selected.
\set ON_ERROR_STOP on
\set QUIET on
\pset pager off
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT current_database() AS database_name, current_user AS db_role,
       inet_server_addr() AS server_address, inet_server_port() AS server_port,
       current_setting('server_version') AS postgres_version;

-- Exact column contracts, types, defaults, identity/generated attributes.
SELECT c.table_name, c.ordinal_position, c.column_name, c.data_type,
       c.udt_schema, c.udt_name, c.is_nullable, c.column_default,
       c.is_identity, c.identity_generation, c.is_generated, c.generation_expression
FROM information_schema.columns c
WHERE c.table_schema='public'
  AND c.table_name IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY c.table_name,c.ordinal_position;

-- Owners, RLS, FORCE RLS, and raw ACL strings (expanded separately below).
SELECT n.nspname AS schema_name, c.relname AS table_name,
       pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls,
       c.relacl::text AS acl
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p')
  AND c.relname IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY c.relname;

-- Constraints, including exact expression/deferral semantics.
SELECT c.conrelid::regclass::text AS table_name, c.conname,
       c.contype, c.convalidated, c.condeferrable, c.condeferred,
       pg_get_constraintdef(c.oid,true) AS definition
FROM pg_constraint c
WHERE c.conrelid IN ('public.pda'::regclass,'public.pda_metadata'::regclass,
                     'public.projects_ltg'::regclass,'public.project_pda'::regclass)
ORDER BY 1,2;

-- Indexes and their predicates/expressions.
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname='public'
  AND tablename IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY tablename,indexname;

-- RLS policies.
SELECT schemaname, tablename, policyname, permissive, roles, cmd,
       qual, with_check
FROM pg_policies
WHERE schemaname='public'
  AND tablename IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY tablename,policyname;

-- Effective table privileges and explicit ACL entries for API roles.
SELECT table_name, role_name,
       has_table_privilege(role_name::name, format('public.%I',table_name), 'SELECT') AS can_select,
       has_table_privilege(role_name::name, format('public.%I',table_name), 'INSERT') AS can_insert,
       has_table_privilege(role_name::name, format('public.%I',table_name), 'UPDATE') AS can_update,
       has_table_privilege(role_name::name, format('public.%I',table_name), 'DELETE') AS can_delete
FROM (VALUES ('pda'),('pda_metadata'),('projects_ltg'),('project_pda')) t(table_name)
CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(role_name)
ORDER BY table_name,role_name;

-- Triggers and sequence/default dependencies on the selected tables.
SELECT t.tgrelid::regclass::text AS table_name, t.tgname,
       pg_get_triggerdef(t.oid,true) AS definition
FROM pg_trigger t
WHERE NOT t.tgisinternal
  AND t.tgrelid IN ('public.pda'::regclass,'public.pda_metadata'::regclass,
                    'public.projects_ltg'::regclass,'public.project_pda'::regclass)
ORDER BY 1,2;
SELECT s.oid::regclass::text AS sequence_name, d.refobjid::regclass::text AS dependent_table,
       a.attname AS dependent_column, pg_get_expr(ad.adbin,ad.adrelid) AS column_default
FROM pg_class s
JOIN pg_depend d ON d.objid=s.oid AND d.refclassid='pg_class'::regclass
JOIN pg_attribute a ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid
LEFT JOIN pg_attrdef ad ON ad.adrelid=a.attrelid AND ad.adnum=a.attnum
WHERE s.relkind='S' AND d.deptype IN ('a','i') AND d.refobjid IN (
  'public.pda'::regclass,'public.pda_metadata'::regclass,
  'public.projects_ltg'::regclass,'public.project_pda'::regclass
)
ORDER BY 1;

-- Direct SQL dependencies of the recovered lookup functions.
SELECT p.oid::regprocedure::text AS function_signature,
       pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid) AS referenced_object
FROM pg_proc p
JOIN pg_namespace pn ON pn.oid=p.pronamespace
JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid
WHERE pn.nspname='public'
  AND p.proname IN ('retrieve_case_candidates_v3_problem_first',
      'evaluate_pda_relevance_lab_v1','evaluate_pda_relevance_lab_v2',
      'evaluate_pda_relevance_lab_v3','evaluate_pda_relevance_lab_v4','projects_for_pda')
ORDER BY 1,2;

-- Aggregate status/provenance only; no curricular text is returned.
SELECT 'pda' AS table_name, count(*) AS rows,
       count(*) FILTER (WHERE active) AS active_rows,
       count(*) FILTER (WHERE active AND lower(verification_status)='verificado') AS active_verified,
       jsonb_object_agg(grade::text, grade_count ORDER BY grade) AS rows_by_grade
FROM (SELECT grade,active,verification_status,count(*) OVER (PARTITION BY grade) AS grade_count FROM public.pda) q;
SELECT 'pda_metadata' AS table_name, count(*) AS rows,
       count(DISTINCT pda_id) AS distinct_pda_ids,
       jsonb_object_agg(coalesce(review_status,'<NULL>'),n ORDER BY coalesce(review_status,'<NULL>')) AS rows_by_review_status
FROM (SELECT review_status,pda_id,count(*) OVER (PARTITION BY review_status) AS n FROM public.pda_metadata) q;
SELECT 'projects_ltg' AS table_name, count(*) AS rows,
       count(*) FILTER (WHERE active) AS active_rows,
       count(*) FILTER (WHERE active AND lower(verification_status)='verificado') AS active_verified,
       jsonb_object_agg(coalesce(verification_status,'<NULL>'),n ORDER BY coalesce(verification_status,'<NULL>')) AS rows_by_status
FROM (SELECT active,verification_status,count(*) OVER (PARTITION BY verification_status) AS n FROM public.projects_ltg) q;
SELECT 'project_pda' AS table_name, count(*) AS rows,
       count(*) FILTER (WHERE active) AS active_rows,
       count(*) FILTER (WHERE active AND lower(verification_type)='verificado') AS active_verified
FROM public.project_pda;

ROLLBACK;
