# MULTIPLAN-LAB curricular recovery implementation — 2026-12-03

Scope: local implementation, tests, and review packages only. No Supabase project was changed, no migration was applied, no Edge Function was deployed, and no generation flag was enabled.

## Implemented

- Auth UI now refreshes an expired access token once, removes a session after definitive 401/403 or invalid-refresh responses, returns to the login form, and preserves the session after transient network/server errors. Concurrent validation/refresh calls are shared. API calls validate the session before forwarding its bearer token.
- The existing curricular Edge proxy now supplies/preserves a request ID, preserves upstream HTTP status, identifies the invoked Edge Function, classifies Auth/RPC/provider/gateway failures, and emits allowlisted sanitized error codes rather than upstream response text.
- `recommend-methodology-v1` keeps its existing four-method ranking and deterministic alternative, requires the existing `Multiplan` secret after Auth, and sanitizes provider/network failures. It keeps `verify_jwt=true`.
- `generate-teaching-material-lab` authenticates first, reads selected verified PDA through the same teacher JWT/RLS client, rejects invalid selections, guards the Gemini secret, and sanitizes provider/catalog errors. It keeps `verify_jwt=true`.
- `evaluate-pda-gemini-lab` candidate uses the additive `evaluate_pda_relevance_lab_v5` contract and maps RPC/provider failures to sanitized codes. It keeps `verify_jwt=true`.
- An additive search migration candidate restores the recovered helper RPC definitions and adds v5 without replacing the existing simplified v4 or `projects_for_pda`. It guards exact LAB target, installer identity, full catalog counts, six-grade verified coverage, metadata/link integrity, FTS consistency, RLS, table ACL, existing RPC contracts, and absence of name collisions. The rollback drops only the four new search RPCs with `RESTRICT`; it does not remove data, metadata, or R5 objects.

## Focused verification

- Node focused suite: **22 PASS, 0 FAIL, 0 SKIP**. It covers Auth rejection/refresh, proxy sanitization/request IDs, methodology options/fallback, frontend/Edge request contracts, LAB Auth/RLS helper, catalog shard integrity, migration guards, and rollback scope.
- Deno `check`: PASS for all three Edge entrypoints (`recommend-methodology-v1`, `generate-teaching-material-lab`, `evaluate-pda-gemini-lab`).
- Deno Auth helper tests: **3 PASS, 0 FAIL**.
- PostgreSQL **17.12 real local disposable server**: `R5_LAB_IMPORT_POSTGRES17_PASS`. Starting from the authorized synthetic preimport snapshot (8 PDA/1 project/8 links), it imported 1,333 PDA, 1,333 metadata rows, 427 projects, 1,418 links; FTS had 1,333 populated rows and zero mismatches; grade search returned results for grades 1–6; rerun was idempotent; out-of-snapshot state was rejected; transaction rollback/atomicity passed; existing v4 and `projects_for_pda` remained unchanged; new RPC ACL checks passed. This is local database evidence, not remote LAB acceptance.
- Package builder validates each ZIP by reopening it and matching every manifest path and SHA-256. ZIPs contain no credential values.
- `git diff --check`: PASS.

## Independent review packages

All packages target only `uttzuegoegquowakyfoh`; all Edge configs declare `verify_jwt=true`.

| Package | SHA-256 | Decision |
|---|---|---|
| `artifacts/r5-lab-recommend-methodology-v1-final-20261203.zip` | `e315ce72588cbb53354044509cc123318047ca92ec5d1395ec05121b6c14dda6` | Local candidate ready for review; remote deployment still needs separate authorization and real Auth/Gemini verification. |
| `artifacts/r5-lab-generate-teaching-material-final-20261203.zip` | `b63977760994c9769478f89a1b9b4f9de581840b0adcc7c79b931c08f300c8fa` | Local candidate ready for review; remote deployment still needs separate authorization and active verified catalog rows. |
| `artifacts/r5-lab-evaluate-pda-gemini-v5-final-20261203.zip` | `bffc34b26c84c255b047042ca279857c29964b64c25b2716aacd896971ade4e8` | Depends on additive SQL v1 and complete LAB catalog; not deploy-ready before those prerequisites are installed and checked. |
| `artifacts/r5-lab-curricular-full-restore-search-v1-final-20261203.zip` | `cdb1226ff53530af694dbf0ffff34ef167bba75c775af2909c2afadc004acb4c` | Review bundle, not applied. Contains source export, metadata schema, import v5, search RPC migration, read-only verification, rollback, and a manifest. |

The migration file hashes are:

- Search RPC migration: `3bafc41dc637b933f98423b1e4d72d90e0f10a05dd02478779afd02e961995ee`
- Search RPC rollback: `33a0fc16132fbd295f837da19d7b21cd73ac414e46df4da1d8b8dd56f2aecb61`
- Catalog import v5: `f4433923a66b9d724774fb59dbcd8c78e817809a2b7597aacd7f6c2a853c63aa`
- `pda_metadata` schema proposal: `e69f391491a97a825bb3b6ffa855e7ec39ad4ec8c295145edaef5085e46eb3fd`

## GO / NO-GO by component

- Auth session behavior: **GO for local code**; real LAB login and 401/403 behavior have not been repeated in this intervention.
- Methodology: **GO for local package review; NO-GO for deployment/acceptance** until its LAB function is deployed, secret presence is verified by name, and a real authenticated request is tested.
- Catalog and advanced search: **GO for local PostgreSQL validation; NO-GO for remote application** until separately authorized. The candidate requires exact 1,333/1,333/427/1,418 target state checks, so it intentionally fails closed if the live LAB differs.
- Materials: **GO for local package review; NO-GO for remote acceptance** until deployment, valid catalog rows, secret presence, and authenticated request verification.
- Observability: **GO locally**; no remote HTTP responses were inspected in this task.

## Later LAB procedure (not executed)

1. Take and verify a LAB backup; read the target snapshot and compare its exact counts, IDs and authorized provisional rows.
2. Review `DEPLOY-MANIFEST.json` from the catalog bundle. In a LAB-only SQL session set `multiplan.target_project_ref` to `uttzuegoegquowakyfoh`; install `001-pda-metadata-schema.sql`, then `002-catalog-import-v5.sql`, then `003-versioned-search-rpc-v1.sql`. Abort on any preflight error; do not repair the target ad hoc.
3. Run `verification/postinstall-readonly.sql`; compare row counts, FTS, RLS, policies, grants, and RPC signatures against the manifest.
4. Separately authorize deployments of methodology and materials. Deploy the evaluator only after search SQL succeeds. Preserve `verify_jwt=true` for all three.
5. With real LAB teacher sessions, test Auth A and B, owner-scoped verified PDA search for grades 1–6, methodology response, material generation, and cross-user denial. Capture request IDs/status/codes but no JWTs, prompts containing personal data, or secrets.
6. On failure, roll back the new search RPCs using `rollback/003-versioned-search-rpc-v1.sql` in the same LAB-only, marker-verified session. Keep the data/schema until a separately reviewed backup-backed rollback is authorized. Roll back Edge Functions individually to their recorded prior versions.

For an independently extracted Edge ZIP, the verified CLI 3.4.0 syntax is:

```powershell
$cli = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx\b96a6bd565c470ce\node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
$work = '<path to an empty extraction directory containing supabase/>'
& $cli functions deploy recommend-methodology-v1 --remote=uttzuegoegquowakyfoh --use-api --workdir=$work --yes
& $cli functions deploy generate-teaching-material-lab --remote=uttzuegoegquowakyfoh --use-api --workdir=$work --yes
& $cli functions deploy evaluate-pda-gemini-lab --remote=uttzuegoegquowakyfoh --use-api --workdir=$work --yes
```

Run only the function whose package has been reviewed and whose prerequisites are satisfied; do not batch all three before the catalog sequence. The included `supabase/config.toml` sets `verify_jwt=true`; do not pass `--no-verify-jwt`. Before replacing an existing function, download and hash its remote source as a rollback copy. If a newly introduced function had no prior version, rollback is the explicitly targeted `functions delete <name> --remote=uttzuegoegquowakyfoh`; if a version existed, deploy the verified backup from its own work directory. Confirm the remote version and JWT setting after either action. These commands were prepared, not run.

No remote step above has been performed. No Gemini request was made in this intervention.
