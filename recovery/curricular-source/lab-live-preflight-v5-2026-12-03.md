# Fresh read-only LAB preflight — 2026-12-03

Project: `uttzuegoegquowakyfoh`

Connected Supabase query confirms:
- `public.pda`: 8 rows; all rows equal the source-controlled LAB snapshot `lab-preimport-snapshot-2026-12-03/pda.json` in all explicitly captured fields
- `public.projects_ltg`: 1 row; exact snapshot equality
- `public.project_pda`: 8 rows; exact snapshot equality
- `public.pda_metadata`: absent
- `public.evaluate_pda_relevance_lab_v4`: absent

The snapshot comparison used the full original JSON field lists, sorted by primary keys, and compared all captured fields. It does not prove future unchanged state: re-run guard inside transaction immediately before changes.

Codex reports its candidate import v5 passed local PostgreSQL 17.12 validation including rollback, idempotency, FTS, and six-grade retrieval, but `artifacts/r5-curricular-lab-import-20261203-v5.sql` and local candidate migration files are **not present in this GitHub branch**. Do not execute a guessed replacement.

**No remote writes, deployment, or full database backup occurred during this preflight.** A snapshot of 17 curricular rows is not a complete database backup. Obtain and inspect exact v5 and metadata SQL files, preserve their SHA256, and prepare a real LAB backup before applying changes.

R5 remote generation flags remain OFF. Production is read-only.
