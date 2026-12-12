BEGIN TRANSACTION READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT count(*) AS activities, count(DISTINCT a.project_id) AS projects,
       count(*) FILTER (WHERE p.project_id IS NULL) AS orphan_rows,
       count(*) FILTER (WHERE a.verification_status='verified') AS verified,
       count(a.source_file_id) AS with_source_file_id,
       encode(sha256(convert_to(string_agg(to_jsonb(a)::text,E'\n' ORDER BY a.id),'UTF8')),'hex') AS sha256
FROM public.ltg_project_activities a LEFT JOIN public.projects_ltg p USING (project_id);
SELECT relrowsecurity AS rls,
       has_table_privilege('authenticated',oid,'SELECT') AS authenticated_select,
       has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE') AS anon_access,
       has_any_column_privilege('authenticated',oid,'INSERT,UPDATE') AS runtime_write
FROM pg_class WHERE oid='public.ltg_project_activities'::regclass;
COMMIT;
