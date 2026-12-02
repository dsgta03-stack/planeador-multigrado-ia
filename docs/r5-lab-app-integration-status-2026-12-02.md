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

## LAB acceptance remains blocked

The read-only audit in `docs/r5-lab-snapshot-persistence-gate-2026-12-02.md` reports `initialize-plan-run-v1` ACTIVE v7 and `persist-final-plan-snapshot-v1` absent. No remote reads or writes were made during the snapshot implementation update. The initializer's release flags must remain closed until a separately authorized acceptance window. Runtime R5 initialization also requires its server-only restricted-worker and coordinator configuration.

The current `npm start` integration initializes the R5 attempt before using the existing certified pipeline endpoint, then persists the final snapshot through `persist-final-plan-snapshot-v1`. It does not wire `experimental-private-resume` into that normal generation route or turn each provider stage into R5 durable checkpoints. The final-snapshot function's deployment and LAB configuration also need a current read-only confirmation. Therefore the requested full cycle—generate, save, log out/in, recover, and cross-owner denial—has not been demonstrated against LAB, and R5 is not complete.

Do not enable flags, create a plan run, deploy functions, or run a real generation until the current LAB state is rechecked, the final-snapshot endpoint is separately authorized and deployed, runtime dependencies are configured, and durable-resume integration is completed and accepted. Keep the provisional curricular sample labeled provisional.
