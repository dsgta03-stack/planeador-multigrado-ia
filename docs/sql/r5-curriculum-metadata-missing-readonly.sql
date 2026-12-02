-- Supplemental read-only inventory for the curriculum source contract.
-- SELECT-only catalog queries. This file does not export curriculum rows,
-- execute application functions, or change database state.
-- Run only against the explicitly authorized source project.

-- 1. Owners and raw ACLs for public schema and the four source relations.
WITH targets AS (
  SELECT 'schema'::text AS object_kind, n.oid, n.nspname AS object_name,
         n.nspowner AS owner_oid, n.nspacl AS raw_acl,
         COALESCE(n.nspacl, acldefault('n', n.nspowner)) AS effective_acl
  FROM pg_namespace n WHERE n.nspname = 'public'
  UNION ALL
  SELECT CASE WHEN c.relkind = 'S' THEN 'sequence' ELSE 'relation' END,
         c.oid, n.nspname || '.' || c.relname, c.relowner, c.relacl,
         COALESCE(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 'S' ELSE 'r' END, c.relowner))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND (c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
         OR c.relkind = 'S' AND c.oid IN (
           SELECT d.objid FROM pg_depend d
           JOIN pg_class t ON t.oid = d.refobjid
           JOIN pg_namespace tn ON tn.oid = t.relnamespace
           WHERE d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass
             AND d.deptype IN ('a','i') AND tn.nspname = 'public'
             AND t.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
         ))
)
SELECT object_kind, object_name, pg_get_userbyid(owner_oid) AS owner,
       raw_acl::text AS acl_as_stored,
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
       grantor.rolname AS grantor, x.privilege_type, x.is_grantable
FROM targets t
LEFT JOIN LATERAL aclexplode(t.effective_acl) x ON true
LEFT JOIN pg_roles grantee ON grantee.oid = x.grantee
LEFT JOIN pg_roles grantor ON grantor.oid = x.grantor
ORDER BY object_kind, object_name, grantee, privilege_type;

-- 2. Column-level ACLs, if any, on the four relations.
SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name,
       a.attacl::text AS acl_as_stored,
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
       grantor.rolname AS grantor, x.privilege_type, x.is_grantable
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN LATERAL aclexplode(a.attacl) x ON true
LEFT JOIN pg_roles grantee ON grantee.oid = x.grantee
LEFT JOIN pg_roles grantor ON grantor.oid = x.grantor
WHERE n.nspname = 'public'
  AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
  AND a.attacl IS NOT NULL
ORDER BY c.relname, a.attnum, grantee, privilege_type;

-- 3. Sequence ownership, properties, defaults that refer to sequences,
-- owner and ACL. No sequence values are read.
WITH target_relations AS (
  SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
), owned_sequences AS (
  SELECT DISTINCT seq.oid
  FROM pg_depend d JOIN pg_class seq ON seq.oid = d.objid
  WHERE d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass
    AND d.deptype IN ('a','i') AND seq.relkind = 'S'
    AND d.refobjid IN (SELECT oid FROM target_relations)
), default_sequences AS (
  SELECT DISTINCT seq.oid
  FROM pg_attrdef ad JOIN pg_class t ON t.oid = ad.adrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  JOIN pg_depend d ON d.classid = 'pg_attrdef'::regclass AND d.objid = ad.oid
  JOIN pg_class seq ON seq.oid = d.refobjid AND seq.relkind = 'S'
  WHERE n.nspname = 'public'
    AND t.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
), seqs AS (SELECT oid FROM owned_sequences UNION SELECT oid FROM default_sequences)
SELECT n.nspname AS sequence_schema, s.relname AS sequence_name,
       pg_get_userbyid(s.relowner) AS owner, format_type(ps.seqtypid, NULL) AS sequence_type,
       ps.seqstart, ps.seqincrement, ps.seqmin, ps.seqmax, ps.seqcache, ps.seqcycle,
       pg_get_serial_sequence(format('%I.%I', tn.nspname, t.relname), a.attname) AS owned_by,
       pg_get_expr(ad.adbin, ad.adrelid) AS referring_default,
       s.relacl::text AS acl_as_stored, obj_description(s.oid, 'pg_class') AS sequence_comment
FROM seqs q JOIN pg_class s ON s.oid = q.oid
JOIN pg_namespace n ON n.oid = s.relnamespace
JOIN pg_sequence ps ON ps.seqrelid = s.oid
LEFT JOIN pg_depend own ON own.classid = 'pg_class'::regclass AND own.objid = s.oid
  AND own.refclassid = 'pg_class'::regclass AND own.deptype IN ('a','i')
LEFT JOIN pg_class t ON t.oid = own.refobjid
LEFT JOIN pg_namespace tn ON tn.oid = t.relnamespace
LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = own.refobjsubid
LEFT JOIN pg_attrdef ad ON ad.adrelid = t.oid AND ad.adnum = a.attnum
ORDER BY n.nspname, s.relname;

-- 4. Object dependencies crossing the four-table boundary (both directions).
WITH targets AS (
  SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
), edges AS (
  SELECT d.classid, d.objid, d.objsubid, d.refclassid, d.refobjid, d.refobjsubid, d.deptype
  FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid IN (SELECT oid FROM targets)
  UNION
  SELECT d.classid, d.objid, d.objsubid, d.refclassid, d.refobjid, d.refobjsubid, d.deptype
  FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid IN (SELECT oid FROM targets)
)
SELECT pg_describe_object(classid, objid, objsubid) AS dependent_or_source_object,
       pg_describe_object(refclassid, refobjid, refobjsubid) AS referenced_or_target_object,
       deptype AS dependency_type
FROM edges ORDER BY 1, 2, 3;

-- 5. Routine owners, security attributes, definitions and ACLs for routines
-- directly dependent on these relations or referenced by their column defaults.
WITH targets AS (
  SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
), routines AS (
  SELECT DISTINCT p.oid
  FROM pg_depend d JOIN pg_proc p ON d.refclassid = 'pg_proc'::regclass AND p.oid = d.refobjid
  WHERE d.classid = 'pg_class'::regclass AND d.objid IN (SELECT oid FROM targets)
  UNION
  SELECT DISTINCT p.oid
  FROM pg_depend d JOIN pg_proc p ON d.classid = 'pg_proc'::regclass AND p.oid = d.objid
  WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid IN (SELECT oid FROM targets)
)
SELECT n.nspname AS routine_schema, p.proname AS routine_name,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_userbyid(p.proowner) AS owner, l.lanname AS language,
       p.prosecdef AS security_definer, p.provolatile AS volatility,
       p.proconfig AS function_settings, pg_get_functiondef(p.oid) AS definition,
       p.proacl::text AS acl_as_stored,
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
       grantor.rolname AS grantor, x.privilege_type, x.is_grantable
FROM routines r JOIN pg_proc p ON p.oid = r.oid
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language l ON l.oid = p.prolang
LEFT JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) x ON true
LEFT JOIN pg_roles grantee ON grantee.oid = x.grantee
LEFT JOIN pg_roles grantor ON grantor.oid = x.grantor
ORDER BY n.nspname, p.proname, identity_arguments, grantee;

-- 6. Comments on the source schema, tables, columns, and associated sequences.
SELECT 'schema'::text AS object_kind, n.nspname AS object_name, NULL::text AS subobject_name,
       obj_description(n.oid, 'pg_namespace') AS comment
FROM pg_namespace n WHERE n.nspname = 'public'
UNION ALL
SELECT 'table', n.nspname || '.' || c.relname, NULL,
       obj_description(c.oid, 'pg_class')
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
UNION ALL
SELECT 'column', n.nspname || '.' || c.relname, a.attname,
       col_description(c.oid, a.attnum)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = 'public'
  AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
UNION ALL
SELECT 'sequence', n.nspname || '.' || c.relname, NULL,
       obj_description(c.oid, 'pg_class')
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'S' AND c.oid IN (
  SELECT d.objid FROM pg_depend d JOIN pg_class t ON t.oid = d.refobjid
  JOIN pg_namespace tn ON tn.oid = t.relnamespace
  WHERE d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass
    AND d.deptype IN ('a','i') AND tn.nspname = 'public'
    AND t.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
)
ORDER BY object_kind, object_name, subobject_name;

-- 7. Default privileges relevant to public schema and owners of the four tables.
WITH owners AS (
  SELECT DISTINCT c.relowner AS owner_oid
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('pda','project_pda','projects_ltg','ltg_project_activities')
)
SELECT pg_get_userbyid(d.defaclrole) AS creator_role,
       CASE WHEN d.defaclnamespace = 0 THEN '(all schemas)' ELSE n.nspname END AS schema_scope,
       d.defaclobjtype AS object_type, d.defaclacl::text AS acl_as_stored,
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
       grantor.rolname AS grantor, x.privilege_type, x.is_grantable
FROM pg_default_acl d
LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
LEFT JOIN LATERAL aclexplode(d.defaclacl) x ON true
LEFT JOIN pg_roles grantee ON grantee.oid = x.grantee
LEFT JOIN pg_roles grantor ON grantor.oid = x.grantor
WHERE (d.defaclnamespace = 0 OR n.nspname = 'public')
  AND d.defaclrole IN (SELECT owner_oid FROM owners)
ORDER BY creator_role, schema_scope, object_type, grantee, privilege_type;

-- 8. Schema-level grants, including effective defaults where schema ACL is NULL.
SELECT n.nspname AS schema_name, pg_get_userbyid(n.nspowner) AS owner,
       n.nspacl::text AS acl_as_stored,
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
       grantor.rolname AS grantor, x.privilege_type, x.is_grantable
FROM pg_namespace n
LEFT JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) x ON true
LEFT JOIN pg_roles grantee ON grantee.oid = x.grantee
LEFT JOIN pg_roles grantor ON grantor.oid = x.grantor
WHERE n.nspname = 'public'
ORDER BY grantee, privilege_type;
