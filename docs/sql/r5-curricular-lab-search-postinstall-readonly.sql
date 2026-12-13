-- Read-only post-install audit. Run against uttzuegoegquowakyfoh after the catalog + RPC sequence.
SELECT current_database() AS database_name, current_user AS executor, current_setting('server_version') AS postgres_version;
SELECT 'catalog_counts' AS check_name,
       (SELECT count(*) FROM public.pda) AS pda,
       (SELECT count(*) FROM public.pda_metadata) AS pda_metadata,
       (SELECT count(*) FROM public.projects_ltg) AS projects_ltg,
       (SELECT count(*) FROM public.project_pda) AS project_pda;
SELECT grade, count(*) AS active_verified_pda
FROM public.pda WHERE active IS TRUE AND verification_status='Verificado'
GROUP BY grade ORDER BY grade;
SELECT 'integrity' AS check_name,
       (SELECT count(*) FROM public.pda p LEFT JOIN public.pda_metadata m USING (pda_id) WHERE p.active IS TRUE AND p.verification_status='Verificado' AND m.pda_id IS NULL) AS verified_pda_without_metadata,
       (SELECT count(*) FROM public.project_pda pp LEFT JOIN public.projects_ltg pr USING (project_id) LEFT JOIN public.pda p USING (pda_id) WHERE pp.active IS TRUE AND (pr.project_id IS NULL OR p.pda_id IS NULL)) AS active_relation_orphans,
       (SELECT count(*) FROM public.pda WHERE fts IS NULL) AS pda_fts_null,
       (SELECT count(*) FROM public.pda_metadata WHERE metadata_fts IS NULL) AS metadata_fts_null;
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
       has_table_privilege('service_role',c.oid,'SELECT') AS service_role_select
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY c.relname;
SELECT schemaname, tablename, policyname, roles, cmd, qual
FROM pg_policies WHERE schemaname='public' AND tablename IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY tablename, policyname;
SELECT p.proname AS function_name, pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_function_result(p.oid) AS result, p.prosecdef AS security_definer,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('evaluate_pda_relevance_lab_v2','evaluate_pda_relevance_lab_v3','evaluate_pda_relevance_lab_v4','evaluate_pda_relevance_lab_v5','retrieve_case_candidates_v3_problem_first','projects_for_pda')
ORDER BY p.proname;
SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname='public' AND tablename IN ('pda','pda_metadata','projects_ltg','project_pda')
ORDER BY tablename,indexname;
