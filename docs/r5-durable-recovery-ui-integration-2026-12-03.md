# R5 durable recovery in the normal history flow

## Scope

This change connects the existing Stage 7 checkpoint bundle to the LAB history UI. It does not add a second pipeline, storage system, database object, Edge Function, or provider. Production history behavior is unchanged; recovery summaries are only wired when the LAB R5 runtime is enabled.

## Runtime behavior

- The LAB history list remains owner-scoped through `plan_runs` read with the teacher bearer token and RLS.
- Only preflight-created rows without a final snapshot are candidates for a private bundle check. The server repeats the owner boundary check before reading the bundle.
- The existing R5 bundle transport validates the canonical context, checkpoint, revision, hashes, versions, and operation records. The history route receives only a sanitized projection: state, revision, checkpoint SHA-256, validated completed-stage count, last completed stage, verified session count, and unresolved operation count. The bundle and curricular payload never enter the HTTP response.
- The UI presents `Reanudar` only when that verified projection is available. Missing evidence or integrity errors are shown as blocked/unavailable and cannot be resumed from the UI.
- Failed preflight runs are also checked for an existing durable bundle. A failed plan row alone does not enable resume.
- Resume remains an explicit teacher action. An unresolved provider operation keeps its original `request_id`; the UI explains that it was not resent. The normal route returns a blocked response and does not persist or expose a plan until the existing curricular gates pass and the final snapshot is confirmed.

## Verification

- Focused history/server/preflight/checkpoint/resume tests: 80 PASS, 0 FAIL, 0 SKIP after this change.
- Real PostgreSQL 17.12 R5 integration test: PASS (one test). It exercised the existing SQL RPC path, checkpoint revision/hash changes, lease/fencing, durable result reconciliation after interruption, no provider replay for completed operations, gate approval/rejection, tenant isolation, assertion verification, and nonce concurrency. Provider responses and teacher identities were synthetic; this is not Supabase Auth/LAB acceptance.
- `npm.cmd test`: PASS (36 tests reported by the repository script).
- `npm.cmd run check:v0124`: PASS.
- Existing isolated local server: `GET http://127.0.0.1:62047/health` returned HTTP 200; the served page contains `Mis planeaciones` and `Reanudar`. This verifies the UI assets are served, not a teacher-authenticated browser journey. The process was not restarted or modified.
- No remote database write, function deployment, R5 activation, or production request was made.

## Acceptance boundary

The local code path is integrated and tested, but the full user cycle has not yet been proven against LAB Auth and a real LAB teacher session. The browser-close/sign-in-again journey, an actual LAB generation, final snapshot readback, history reopening, and DOCX export from that recovered LAB snapshot remain NOT RUN. Keep R5 remote switches closed until a separately authorized controlled LAB acceptance completes those checks.

## Changed files

- `lib/consolidation-r1/r5-initialization-runtime.mjs`
- `lib/consolidation-r1/history-routes.mjs`
- `lib/consolidation-r1/server.mjs`
- `lib/consolidation-r1/ui/history-ui.mjs`
- `lib/v0125/unified-preview-server-route.mjs`
- `tests/consolidation-r1-history.test.mjs`
- `tests/r5-normal-resume-route.test.mjs`
