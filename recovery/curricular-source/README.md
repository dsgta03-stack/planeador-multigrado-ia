# Curricular source recovery — reference only

Recovered via read-only Supabase connector from production project `dvcrwzxznuqongutnifn` on 2026-12-02. These are **source references**, not deployed files or approved migrations. Do not run them against production.

## Recovered Edge Functions
- `edge-functions/evaluate-pda-gemini-lab/index.ts` (production deployed version 22; verify_jwt=false, in-code Bearer user validation)
- `edge-functions/generate-teaching-material-lab/index.ts` (version 19; verify_jwt=false, in-code Bearer user validation)
- `edge-functions/recommend-methodology-v1/index.ts` (version 17; verify_jwt=true)

## Recovered SQL
- `sql/retrieve_case_candidates_v3_problem_first.sql`
- `sql/evaluate_pda_relevance_lab_v1.sql`
- `sql/evaluate_pda_relevance_lab_v2.sql`
- `sql/evaluate_pda_relevance_lab_v3.sql`
- `sql/evaluate_pda_relevance_lab_v4.sql`
- `sql/projects_for_pda.sql`

Known dependencies: `v4 → v3 → v2 → retrieve_case_candidates_v3_problem_first`, and `v2` relies on `pda_metadata` and `pda`. Inspect dependencies of `retrieve_case_candidates_v3_problem_first` before applying. `projects_for_pda` joins `project_pda` and `projects_ltg`. Preserve original data identity.

Production counts at extraction: `pda=1333`, `pda_metadata=1333`, `projects_ltg=427`, `project_pda=1418`. LAB previously measured `pda=8`, `projects_ltg=1`, `project_pda=8`, absent `pda_metadata` and listed SQL RPCs.

## Safety
- No production writes performed to recover these files.
- This branch does **not** alter the deployed functions or SQL.
- Review security and schema compatibility before any deployment.
- Do not copy users/auth secrets/private data, redirect LAB to production, enable R5 test-window gates or touch the original server on port 3000.
- Next: extract reference-only schema and catalog from production, inspect dependencies, prepare a guarded LAB-only migration and data import, then test APIs with LAB Auth.
