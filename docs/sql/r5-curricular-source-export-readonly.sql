-- Full read-only export of the four lookup tables from the original project.
-- Run only after reviewing pda_metadata's columns from the preflight script.
-- psql settings keep the result as one machine-readable JSON document.
\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on
\pset pager off
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT jsonb_build_object(
  'format','MULTIPLAN-CURRICULAR-CATALOG-V1',
  'source_project_ref','dvcrwzxznuqongutnifn',
  'source_database',current_database(),
  'source_postgres_version',current_setting('server_version'),
  'schema',jsonb_build_object(
    'pda',(SELECT jsonb_agg(jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default,'is_generated',is_generated,'generation_expression',generation_expression) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='pda'),
    'pda_metadata',(SELECT jsonb_agg(jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default,'is_generated',is_generated,'generation_expression',generation_expression) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata'),
    'projects_ltg',(SELECT jsonb_agg(jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default,'is_generated',is_generated,'generation_expression',generation_expression) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='projects_ltg'),
    'project_pda',(SELECT jsonb_agg(jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default,'is_generated',is_generated,'generation_expression',generation_expression) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='project_pda')
  ),
  'tables',jsonb_build_object(
    'pda',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.pda_id),'[]'::jsonb) FROM public.pda x),
    'pda_metadata',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.pda_id),'[]'::jsonb) FROM public.pda_metadata x),
    'projects_ltg',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.project_id),'[]'::jsonb) FROM public.projects_ltg x),
    'project_pda',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.project_id,x.pda_id),'[]'::jsonb) FROM public.project_pda x)
  ),
  'counts',jsonb_build_object(
    'pda',(SELECT count(*) FROM public.pda),
    'pda_metadata',(SELECT count(*) FROM public.pda_metadata),
    'projects_ltg',(SELECT count(*) FROM public.projects_ltg),
    'project_pda',(SELECT count(*) FROM public.project_pda)
  )
);
ROLLBACK;
