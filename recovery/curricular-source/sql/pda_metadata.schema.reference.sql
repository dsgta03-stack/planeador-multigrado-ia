-- REFERENCE-ONLY reconstruction from exact pg_catalog metadata queried from production
-- Source project: dvcrwzxznuqongutnifn. No production writes were performed.
-- This is NOT a migration. Review against the existing LAB schema and safe access design.
-- Column order, types, defaults, generated expression, constraints, indexes, and ACL inspected.
CREATE TABLE public.pda_metadata (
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
CREATE INDEX idx_pda_metadata_fts ON public.pda_metadata USING gin (metadata_fts);
ALTER TABLE public.pda_metadata ENABLE ROW LEVEL SECURITY;
-- Production: RLS enabled, FORCE RLS disabled, ZERO policies, ZERO user triggers.
-- Production's explicit grants: postgres owns table and service_role has all 7 table privileges.
GRANT ALL PRIVILEGES ON TABLE public.pda_metadata TO service_role;
-- No GRANT to authenticated/anon in the source. Do not add one without explicit policy design.
