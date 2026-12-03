# Remote LAB preflight — read-only, 2026-12-03

Project: `uttzuegoegquowakyfoh` (LAB), verified via direct Supabase connector even though Codex CLI reports transport errors.

## Current catalog and snapshot
- `public.pda`: 8 rows, RLS ON
- `public.projects_ltg`: 1 row, RLS ON
- `public.project_pda`: 8 rows, RLS ON
- `public.pda_metadata`: absent
- `public.evaluate_pda_relevance_lab_v4`: absent
- Local curricular snapshot stored in this branch under `lab-preimport-snapshot-2026-12-03/` (3 JSON files); it is **not** a database-level transactional backup.

## Collision review
- All 8 existing LAB PDA IDs (`F5-ENS-5-052` through `F5-ENS-5-059`) match the originals' MD5 of official content fields.
- Existing LAB project `F5-LTG-5-AUL-017` matches origin's MD5 of project name and book.
- This is partial field equality, not a proof of full-row equality.

## Tables
- Existing columns, PKs and FK checks inspected: `pda`, `projects_ltg`, `project_pda`. All three have RLS enabled.
- Existing LAB authenticated SELECT policies:
  - `pda`: `active=true AND lower(verification_status)='verificado'`
  - `projects_ltg`: `active=true AND lower(verification_status)='verificado'`
  - `project_pda`: `active=true AND lower(verification_type)='verificado'`
- Check overlap when importing original rows and preserve all LAB-only objects and data.

## Work still required
- Review and apply Codex's vetted `pda_metadata` DDL and SQL functions to LAB after appropriate pre-deployment backup.
- Import catalog safely and idempotently. Existing LAB snapshot above does not replace verified SQL backup.
- Deploy reviewed Edge sources to LAB only, then test live via authenticated LAB HTTP and provider.
- R5 remote flags must remain OFF until the separate scoped test-window approval.
- Production original untouched; no database writes or deployments performed in this work.
