-- Read-only contract recovery for a separately authorized source project.
-- This file contains SELECT statements only. It does not export curriculum
-- text, modify objects, or connect to a project by itself.
-- Run only after the operator confirms the source project and authorization.
-- Run the first five result sets before the aggregate data query at the end.

-- 1. Presence and physical table properties. Missing tables remain visible.
WITH wanted(table_name) AS (
  VALUES ('pda'), ('project_pda'), ('projects_ltg'), ('ltg_project_activities')
)
SELECT w.table_name,
       c.oid IS NOT NULL AS exists,
       CASE WHEN c.oid IS NOT NULL THEN pg_get_userbyid(c.relowner) END AS owner,
       c.relkind,
       c.relpersistence,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       obj_description(c.oid, 'pg_class') AS table_comment
FROM wanted w
LEFT JOIN pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = w.table_name
ORDER BY w.table_name;

-- 2. Columns and exact PostgreSQL types, defaults, nullability and comments.
SELECT c.relname AS table_name,
       a.attnum AS ordinal_position,
       a.attname AS column_name,
       format_type(a.atttypid, a.atttypmod) AS postgres_type,
       NOT a.attnotnull AS nullable,
       pg_get_expr(d.adbin, d.adrelid) AS column_default,
       a.attidentity AS identity_kind,
       a.attgenerated AS generated_kind,
       col_description(c.oid, a.attnum) AS column_comment
FROM pg_namespace n
JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind IN ('r', 'p')
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
WHERE n.nspname = 'public'
  AND c.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
ORDER BY c.relname, a.attnum;

-- 3. Primary/unique/foreign/check/exclusion constraints, including validation.
SELECT src_ns.nspname AS source_schema,
       src.relname AS source_table,
       con.conname AS constraint_name,
       con.contype AS constraint_type,
       pg_get_constraintdef(con.oid, true) AS definition,
       con.convalidated AS validated,
       con.condeferrable AS deferrable,
       con.condeferred AS initially_deferred,
       dst_ns.nspname AS referenced_schema,
       dst.relname AS referenced_table
FROM pg_namespace src_ns
JOIN pg_class src ON src.relnamespace = src_ns.oid
JOIN pg_constraint con ON con.conrelid = src.oid
LEFT JOIN pg_class dst ON dst.oid = con.confrelid AND con.confrelid <> 0
LEFT JOIN pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
WHERE (
        src_ns.nspname = 'public'
    AND src.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
      )
   OR (
        con.contype = 'f'
    AND dst_ns.nspname = 'public'
    AND dst.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
      )
ORDER BY src_ns.nspname, src.relname, con.conname;

-- 3b. Catalog dependencies that point to any of the four table objects.
-- This identifies dependent database objects without reading table rows.
WITH targets AS (
  SELECT c.oid
  FROM pg_namespace n
  JOIN pg_class c ON c.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND c.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
)
SELECT pg_describe_object(d.classid, d.objid, d.objsubid) AS dependent_object,
       pg_describe_object(d.refclassid, d.refobjid, d.refobjsubid) AS referenced_object,
       d.deptype AS dependency_type
FROM pg_depend d
JOIN targets t ON d.refclassid = 'pg_class'::regclass AND d.refobjid = t.oid
ORDER BY referenced_object, dependent_object;

-- 4. Index definitions, including unique/primary indexes and validity.
SELECT t.relname AS table_name,
       i.relname AS index_name,
       x.indisprimary AS is_primary,
       x.indisunique AS is_unique,
       x.indisvalid AS is_valid,
       pg_get_indexdef(i.oid) AS definition
FROM pg_namespace n
JOIN pg_class t ON t.relnamespace = n.oid
JOIN pg_index x ON x.indrelid = t.oid
JOIN pg_class i ON i.oid = x.indexrelid
WHERE n.nspname = 'public'
  AND t.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
ORDER BY t.relname, i.relname;

-- 5. RLS policies, table grants, and non-internal triggers.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
ORDER BY tablename, policyname;

SELECT c.relname AS table_name,
       CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
       grantor.rolname AS grantor,
       a.privilege_type,
       a.is_grantable
FROM pg_namespace n
JOIN pg_class c ON c.relnamespace = n.oid
CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
LEFT JOIN pg_roles grantee ON grantee.oid = a.grantee
LEFT JOIN pg_roles grantor ON grantor.oid = a.grantor
WHERE n.nspname = 'public'
  AND c.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
ORDER BY c.relname, grantee, a.privilege_type;

SELECT c.relname AS table_name,
       t.tgname AS trigger_name,
       t.tgenabled AS enabled_state,
       pg_get_userbyid(p.proowner) AS trigger_function_owner,
       pg_get_triggerdef(t.oid, true) AS definition
FROM pg_namespace n
JOIN pg_class c ON c.relnamespace = n.oid
JOIN pg_trigger t ON t.tgrelid = c.oid AND NOT t.tgisinternal
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND c.relname IN ('pda', 'project_pda', 'projects_ltg', 'ltg_project_activities')
ORDER BY c.relname, t.tgname;

-- 6. Aggregate data inventory only; no curriculum text or row-level records.
-- Requires the four relations to exist in the selected source project.
WITH catalog_rows(table_name, row_json) AS (
  SELECT 'pda', to_jsonb(t) FROM public.pda AS t
  UNION ALL SELECT 'project_pda', to_jsonb(t) FROM public.project_pda AS t
  UNION ALL SELECT 'projects_ltg', to_jsonb(t) FROM public.projects_ltg AS t
  UNION ALL SELECT 'ltg_project_activities', to_jsonb(t) FROM public.ltg_project_activities AS t
), metadata AS (
  SELECT r.table_name, kv.key AS field_name, kv.value AS field_value
  FROM catalog_rows r
  CROSS JOIN LATERAL jsonb_each_text(r.row_json) AS kv(key, value)
  WHERE kv.key ~* '(active|verification_status|verification_type|version|revision|source|provenance|origin|import|hash|edition|publisher|document|catalog|curriculum|official)'
    AND kv.key !~* '(url|uri|token|secret|password|credential|email|phone|user|owner|contact|address)'
)
SELECT table_name,
       field_name,
       count(*) AS rows_with_field,
       count(DISTINCT field_value) AS distinct_values,
       CASE WHEN field_name ~* '(active|verification_status|verification_type|version|revision|edition|publisher|catalog|curriculum)'
            THEN jsonb_agg(DISTINCT to_jsonb(field_value))
            ELSE NULL
       END AS safe_categorical_values
FROM metadata
GROUP BY table_name, field_name
ORDER BY table_name, field_name;

-- 7. Table row counts, without exposing any row content.
SELECT 'pda' AS table_name, count(*) AS row_count FROM public.pda
UNION ALL SELECT 'project_pda', count(*) FROM public.project_pda
UNION ALL SELECT 'projects_ltg', count(*) FROM public.projects_ltg
UNION ALL SELECT 'ltg_project_activities', count(*) FROM public.ltg_project_activities
ORDER BY table_name;
