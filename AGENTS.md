# Repository guidance

## Project boundaries

- `server-consolidation-r1.mjs` is the local `npm start` entrypoint. Follow its existing dependency-injection and route-registration patterns; do not add a parallel server.
- Production planning behavior and the Stage 7/R5 shadow path are separate. Preserve that boundary and all curricular, semantic, ownership, and recovery gates.
- Stage 7/R5 remains experimental. Its feature flags must stay disabled by default. Never infer remote readiness from local tests.
- `supabase/functions/` contains independently deployed Edge Functions. Keep each function's `verify_jwt` configuration and RPC allowlists intact; do not deploy or run migrations unless the user separately authorizes the exact remote operation.
- `docs/sql/*.proposed.sql` and the Stage 7 R5 V2 security migration are review artifacts, not authorization to apply them.

## Security and data handling

- Never commit `.env` files, credentials, JWTs, database URLs containing passwords, private keys, DPAPI stores, local access folders, logs, database clusters, or generated artifacts. The root `.gitignore` encodes the common local-only paths; still inspect every staged change before committing.
- Tests may use synthetic credentials and identities. Keep them clearly synthetic and never substitute them for evidence from Auth, RLS, or PostgreSQL infrastructure.
- Do not send teacher identity, curriculum payloads, or recovery bundles to logs. Do not use service-role credentials to bypass ownership checks.
- The only production project is outside the permitted Stage 7 LAB scope. Confirm project IDs before any Supabase operation; remote writes require explicit authorization for that exact operation.

## Verification

- Run `npm test` and `npm run check:v0124` for changes affecting the consolidated application.
- Run focused Node tests for changed modules. PostgreSQL and Deno tests count as PASS only when those runtimes actually execute them; label unavailable checks `NOT_RUN`.
- Do not repeat broad suites without a code change or a specific unresolved failure that justifies it.
- Before committing, inspect `git diff --cached`, run `git diff --cached --check`, review the staged path list, and scan for secrets. Never force-push or rewrite `main`.
