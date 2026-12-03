-- LAB-only migration candidate from the exact recovered reference DDL.
-- Source project: dvcrwzxznuqongutnifn; target project: uttzuegoegquowakyfoh.
-- Source SHA-256: 9b649739d3635b40e1c9e877691b078d93ba9ac82cf912c748cf09415295431c. This candidate is not applied remotely.
-- LAB policy is intentionally narrower than source grants: Auth users may read metadata
-- only for an active, verified official PDA; anon/service_role receive no table ACL.
BEGIN;
DO $r5_preflight$ BEGIN
  IF current_setting('multiplan.target_project_ref',true) IS DISTINCT FROM 'uttzuegoegquowakyfoh' THEN RAISE EXCEPTION 'R5_LAB_TARGET_MARKER_REQUIRED'; END IF;
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R5_METADATA_INSTALLER_MUST_BE_POSTGRES'; END IF;
  IF to_regclass('public.pda') IS NULL THEN RAISE EXCEPTION 'R5_REQUIRED_TABLE_MISSING:pda'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='pda_id' AND udt_name='text' AND is_nullable='NO') THEN RAISE EXCEPTION 'R5_PDA_PRIMARY_KEY_TYPE_MISMATCH'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda'::regclass AND contype='p' AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.pda'::regclass AND attname='pda_id')]::smallint[]) THEN RAISE EXCEPTION 'R5_PDA_PRIMARY_KEY_REQUIRED'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.pda'::regclass) THEN RAISE EXCEPTION 'R5_PDA_RLS_REQUIRED'; END IF;
  IF NOT has_table_privilege('authenticated','public.pda','SELECT') OR has_table_privilege('anon','public.pda','SELECT') THEN RAISE EXCEPTION 'R5_PDA_READ_GRANTS_INCOMPATIBLE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='pda' AND policyname='authenticated_read_verified_pda' AND cmd='SELECT' AND roles @> ARRAY['authenticated']::name[] AND qual ILIKE '%verification_status%') THEN RAISE EXCEPTION 'R5_PDA_VERIFIED_POLICY_REQUIRED'; END IF;
  IF to_regclass('public.pda_metadata') IS NOT NULL THEN
    IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata') <> 14 OR EXISTS (
      SELECT 1 FROM (VALUES ('pda_id','text','NO','NEVER',NULL,NULL),('semantic_domains','_text','NO','NEVER','''{}''::text[]',NULL),('possible_problems','_text','NO','NEVER','''{}''::text[]',NULL),('compatible_contexts','_text','NO','NEVER','''{}''::text[]',NULL),('cognitive_actions','_text','NO','NEVER','''{}''::text[]',NULL),('potential_interests','_text','NO','NEVER','''{}''::text[]',NULL),('observable_support_needs','_text','NO','NEVER','''{}''::text[]',NULL),('potential_axes','_text','NO','NEVER','''{}''::text[]',NULL),('multigrade_potential','text','YES','NEVER',NULL,NULL),('search_text','text','NO','NEVER','''''::text',NULL),('metadata_version','text','NO','NEVER','''V1''::text',NULL),('review_status','text','NO','NEVER','''Inicial''::text',NULL),('metadata_origin','text','NO','NEVER','''IA heurística V1; no sustituye texto oficial''::text',NULL),('metadata_fts','tsvector','NO','ALWAYS',NULL,'to_tsvector(''spanish''::regconfig, COALESCE(search_text, ''''::text))')) AS expected(name,udt_name,is_nullable,is_generated,column_default,generation_expression)
      LEFT JOIN information_schema.columns actual ON actual.table_schema='public' AND actual.table_name='pda_metadata' AND actual.column_name=expected.name
      WHERE actual.column_name IS NULL OR actual.udt_name<>expected.udt_name OR actual.is_nullable<>expected.is_nullable OR actual.is_generated<>expected.is_generated OR actual.column_default IS DISTINCT FROM expected.column_default OR actual.generation_expression IS DISTINCT FROM expected.generation_expression
    ) THEN RAISE EXCEPTION 'R5_EXISTING_METADATA_SCHEMA_REQUIRES_REVIEW'; END IF;
    IF (SELECT count(*) FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass) <> 2 OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass AND conname='pda_metadata_pkey' AND contype='p' AND cardinality(conkey)=1 AND conkey[1]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.pda_metadata'::regclass AND attname='pda_id')) OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass AND conname='pda_metadata_pda_id_fkey' AND contype='f' AND confdeltype='c' AND confrelid='public.pda'::regclass AND cardinality(conkey)=1 AND conkey[1]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.pda_metadata'::regclass AND attname='pda_id') AND confkey[1]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.pda'::regclass AND attname='pda_id')) THEN RAISE EXCEPTION 'R5_EXISTING_METADATA_CONSTRAINTS_REQUIRE_REVIEW'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='pda_metadata' AND indexname='idx_pda_metadata_fts' AND indexdef ILIKE '%USING gin (metadata_fts)%') THEN RAISE EXCEPTION 'R5_EXISTING_METADATA_GIN_INDEX_REQUIRED'; END IF;
    IF NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='public.pda_metadata'::regclass) THEN RAISE EXCEPTION 'R5_EXISTING_METADATA_RLS_MISMATCH'; END IF;
    IF (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.pda_metadata'::regclass) <> 'postgres' THEN RAISE EXCEPTION 'R5_EXISTING_METADATA_OWNER_MISMATCH'; END IF;
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.pda_metadata'::regclass AND NOT tgisinternal) THEN RAISE EXCEPTION 'R5_EXISTING_METADATA_TRIGGER_REQUIRES_REVIEW'; END IF;
  END IF;
END $r5_preflight$;

-- REFERENCE-ONLY reconstruction from exact pg_catalog metadata queried from production
-- Source project: dvcrwzxznuqongutnifn. No production writes were performed.
-- This is NOT a migration. Review against the existing LAB schema and safe access design.
-- Column order, types, defaults, generated expression, constraints, indexes, and ACL inspected.
CREATE TABLE IF NOT EXISTS public.pda_metadata (
  pda_id text NOT NULL,
  semantic_domains text[] NOT NULL DEFAULT '{}'::text[],
  possible_problems text[] NOT NULL DEFAULT '{}'::text[],
  compatible_contexts text[] NOT NULL DEFAULT '{}'::text[],
  cognitive_actions text[] NOT NULL DEFAULT '{}'::text[],
  potential_interests text[] NOT NULL DEFAULT '{}'::text[],
  observable_support_needs text[] NOT NULL DEFAULT '{}'::text[],
  potential_axes text[] NOT NULL DEFAULT '{}'::text[],
  multigrade_potential text,
  search_text text NOT NULL DEFAULT ''::text,
  metadata_version text NOT NULL DEFAULT 'V1'::text,
  review_status text NOT NULL DEFAULT 'Inicial'::text,
  metadata_origin text NOT NULL DEFAULT 'IA heurística V1; no sustituye texto oficial'::text,
  metadata_fts tsvector GENERATED ALWAYS AS (to_tsvector('spanish'::regconfig, COALESCE(search_text, ''::text))) STORED,
  CONSTRAINT pda_metadata_pkey PRIMARY KEY (pda_id),
  CONSTRAINT pda_metadata_pda_id_fkey FOREIGN KEY (pda_id) REFERENCES public.pda(pda_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pda_metadata_fts ON public.pda_metadata USING gin (metadata_fts);
ALTER TABLE public.pda_metadata ENABLE ROW LEVEL SECURITY;
-- Production: RLS enabled, FORCE RLS disabled, ZERO policies, ZERO user triggers.
-- LAB intentionally does not copy the source service_role grant.
-- No GRANT to authenticated/anon in the source. Do not add one without explicit policy design.


REVOKE ALL PRIVILEGES ON TABLE public.pda_metadata FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.pda_metadata TO authenticated;
DO $r5_policy$ DECLARE existing_qual text; existing_roles name[]; existing_cmd text;
BEGIN
  SELECT qual,roles,cmd INTO existing_qual,existing_roles,existing_cmd FROM pg_policies
    WHERE schemaname='public' AND tablename='pda_metadata' AND policyname='authenticated_read_metadata_for_verified_pda';
  IF NOT FOUND THEN
    EXECUTE 'CREATE POLICY authenticated_read_metadata_for_verified_pda ON public.pda_metadata FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.pda p WHERE p.pda_id = pda_metadata.pda_id AND p.active IS TRUE AND p.verification_status = ''Verificado''))';
  ELSIF existing_cmd <> 'SELECT' OR NOT (existing_roles @> ARRAY['authenticated']::name[]) OR existing_qual NOT ILIKE '%pda_id%' OR existing_qual NOT ILIKE '%active%' OR existing_qual NOT ILIKE '%verification_status%' OR existing_qual NOT ILIKE '%Verificado%' THEN
    RAISE EXCEPTION 'R5_EXISTING_METADATA_POLICY_MISMATCH';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='pda_metadata') <> 1 THEN RAISE EXCEPTION 'R5_UNEXPECTED_METADATA_POLICY_PRESENT'; END IF;
END $r5_policy$;
DO $r5_postflight$ BEGIN
  IF NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='public.pda_metadata'::regclass) THEN RAISE EXCEPTION 'R5_METADATA_RLS_POSTCHECK_FAILED'; END IF;
  IF (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.pda_metadata'::regclass) <> 'postgres' THEN RAISE EXCEPTION 'R5_METADATA_OWNER_POSTCHECK_FAILED'; END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata') <> 14 THEN RAISE EXCEPTION 'R5_METADATA_COLUMN_COUNT_POSTCHECK_FAILED'; END IF;
  IF has_table_privilege('anon','public.pda_metadata','SELECT') OR has_table_privilege('service_role','public.pda_metadata','SELECT') OR NOT has_table_privilege('authenticated','public.pda_metadata','SELECT') THEN RAISE EXCEPTION 'R5_METADATA_EFFECTIVE_GRANTS_MISMATCH'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_fts' AND is_generated='ALWAYS' AND generation_expression ILIKE '%to_tsvector%' AND generation_expression ILIKE '%search_text%') THEN RAISE EXCEPTION 'R5_METADATA_GENERATED_FTS_MISMATCH'; END IF;
END $r5_postflight$;
COMMIT;
