# R5 LAB application integration status — 2026-12-02

## Local changes

The consolidated server now selects one Supabase destination for authenticated UI/API routes. With `MULTIPLAN_AUTH_LAB_ENABLED=1`, it requires the exact LAB project URL and a publishable key, pins outbound requests to `uttzuegoegquowakyfoh.supabase.co`, rejects redirects, and does not fall back to production. With the flag absent, the original project target remains the default.

The existing unified plan route now uses the selected target for Auth/RLS preflight, curriculum lookup, the explicitly configured LAB pipeline endpoint, R5 attempt initialization, and final snapshot persistence. A successful plan response is withheld unless the final snapshot persistence returns `PERSISTED` with a SHA-256. The LAB history routes read `plan_runs` with the teacher JWT and expose a plan as `READY_FOR_TEACHER` only when its saved final snapshot hash verifies and it has sessions. Detail reads verify the persisted snapshot hash. The existing authenticated worker and SQL allowlists were not changed.

Changed implementation and tests:

- `lib/consolidation-r1/supabase-runtime-target.mjs` — centralized production/LAB destination boundary.
- `lib/consolidation-r1/server.mjs`, `edge-function-proxy.mjs`, `history-routes.mjs` — normal-server route wiring, Auth config, owner-scoped history, and LAB-only outbound requests.
- `lib/v0125/unified-preview-server-route.mjs`, `canonical-plan-services.mjs`, `lib/v0125/canonical-history.mjs`, `lib/v0124/history-fidelity.mjs` — LAB dependencies and confirmed final-snapshot persistence/hash checks.
- `lib/consolidation-r1/ui/history-ui.mjs` — renders persisted completion status consistently.
- `tests/r5-lab-auth-isolation.test.mjs`, `tests/v0125-unified-preview-server-route-v1.mjs`, `tests/generation-exclusion.test.mjs`, `tests/final-multigrade-integration.test.mjs`, `shadow/pipeline-v1/tests/session-transport-trace.test.mjs` — LAB routing, fail-closed persistence, and corrected test contracts.

## Verification performed in this update

- Focused changed-route and R5 tests: 59 PASS, 0 FAIL.
- Full Node test run over 128 `*.test.mjs` files in `tests/` and `shadow/`: 1,186 PASS, 61 SKIP, 0 FAIL. The skips are environment-gated; no remote database was used.
- `npm.cmd test`: PASS (six package integration scripts).
- `npm.cmd run check:v0124`: PASS.
- `npm.cmd run test:routes`: PASS (nine child suites).
- `node --check` on all changed runtime modules: PASS.
- Normal entrypoint `npm.cmd start` on an isolated local port: `/health` HTTP 200 and `/` HTTP 200; the process was stopped after the check. R5 flags were removed only from that test process.
- `git diff --check`: PASS.

These are local tests. They do not establish current remote Auth/RLS state, remote function deployment, a real provider generation, or real final-snapshot persistence.

## LAB acceptance status — 2026-12-02 update

The read-only audit in `docs/r5-lab-snapshot-persistence-gate-2026-12-02.md` is the earlier inventory: it reports initializer v7 active and the snapshot endpoint absent at that time. The latest user-provided deployment state reports initializer v7, canonical worker v10, checkpoint harness v8, and snapshot endpoint v1 active, all JWT-verified. That newer deployment state was not independently queried in this run.

The requested full cycle—generate, save, log out/in, recover, cross-owner denial and DOCX—has not been demonstrated against LAB. In this run the existing local server on port 3000 returned `/health` HTTP 200, but its served Auth configuration targets the original production project. It was left untouched. The Codex process has no LAB opt-in, URL, R5 coordinator key, versions, LAB pipeline endpoint/token/identity, provider token, or dedicated Auth-check publishable key. A generic `SUPABASE_PUBLISHABLE_KEY` is present but was not inspected or used because its project scope is not established.

There is also a code-level limitation for interrupted runs: the unified route returns `PLAN_RUN_RESUME_NOT_CONNECTED` when preflight identifies a resumable run. The normal route initializes R5, calls the certified generation endpoint, and persists the completed snapshot, but it does not resume the R5 checkpoint coordinator after an interruption. A completed snapshot may be tested for history separately; it cannot certify durable mid-pipeline resume.

The read-only `supabase secrets list --remote=uttzuegoegquowakyfoh` could not complete from this environment (`NETWORK_TLS`); therefore the remote initializer gates, test-user/run/window values, worker activation flags, and Edge runtime secrets remain **UNKNOWN**, not absent. No password/session was available to this process. The existing Auth-only script accepts credentials only through hidden interactive TTY input and clears its in-memory sessions; it was not run. No plan run was created, no provider call or persistence request was sent, and no R5 flags were changed.

Acceptance is **BLOCKED** until a LAB-only local process configuration and secure A/B sessions are available, the remote release/test window is inspected and explicitly authorized, and the deployed functions complete the controlled write test. Keep the provisional curricular sample labeled provisional. See `docs/r5-lab-acceptance-attempt-2026-12-02.md` for the exact observations and safe next procedure.
