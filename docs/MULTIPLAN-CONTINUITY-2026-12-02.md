# MULTIPLAN continuity — 2026-12-02

## Repository snapshot

- Repository: `dsgta03-stack/planeador-multigrado-ia`.
- Consolidation snapshot began at `respaldo/multiplan-r5-2026-12-02`, HEAD `b3c688997a54babc235a9e03e3234a1cc4b6b28b`.
- Current integration branch: `codex/r5-lab-auth-isolation-20261202`, based on the existing PR #11 head `7e05e191e9b67807abbe99c7979ba694197ca17e`.
- At the start of consolidation, remote `main` resolved to `cc63bbafa9c1d580f27c3ded8d64e9c5e9945164`, which is an ancestor of the local branch. The backup branch did not yet exist on the remote.
- `npm start` runs `node server-consolidation-r1.mjs`.

## What is in this branch

The consolidated working set includes the existing pipeline and shadow modules, Stage 7 checkpoint/recovery coordination, R5 authenticated LAB workers and initialization route, Deno lock/config files, focused Node/Deno/PostgreSQL tests, and the stage reports and SQL review materials under `docs/` and `docs/sql/`.

The root `AGENTS.md` records the repository boundaries and safe verification practices. `.gitignore` keeps local credentials, access folders, generated artifacts, logs, database clusters, and scratch backups out of Git. Those ignored files remain on the workstation; they are not deleted by this consolidation.

The R5 V2 security migration is preserved as a **proposed** SQL artifact under `docs/sql/`. The source artifact had SHA-256 `77b6c6ea44102d9b6f3516a3725128b48193eaac00df24946f490cac8e5fd18b`; the tracked copy removes one whitespace-only line and has SHA-256 `4d992dedbb2a7ff2735f0959ae6132301a0b43256d945d65b937f7ffe44c3d07`. This formatting-only cleanup does not change SQL statements. Its local PostgreSQL test result does not mean that migration has been applied remotely.

## Stage 7 / R5 status at this snapshot

- Local work includes the canonical worker, checkpoint harness, private coordinator transport, dynamic attempt initialization/continuation, and the experimental resume coordinator. Recovery and initialization remain disabled by default.
- The prior session reported local PostgreSQL 17.12 coverage for dynamic continuation, idempotency, concurrency and fencing, plus passing focused Node and Deno checks. Those results are historical evidence; this consolidation does not recertify remote Auth/RLS or repeat all suites.
- The latest task context reports `initialize-plan-run-v1` ACTIVE v7 in LAB; this was not independently rechecked in this local-only update. The canonical worker and checkpoint harness remain as previously user-confirmed. Confirm current remote state before any later deployment; this document is not a live inventory.
- The LAB curriculum schema is installed, and the 23-record fifth-grade sample was reported imported as provisional test data. Its editorial/source pagination audit was explicitly deferred. Treat it as provisional, not as a fully certified catalog.
- A local deployment ZIP for `initialize-plan-run-v1` was requested. Its existence or integrity does not imply deployment. No initializer deployment, R5 activation, real generation, or production change is authorized by this continuity note.
- Supabase production project `dvcrwzxznuqongutnifn` remains out of scope. No production changes are part of this branch.

## Next safe work

1. Review the branch diff and CI/test results; resolve only defects introduced by consolidation.
2. Keep generated local evidence and credentials out of commits. Synthetic test fixtures may remain tracked when clearly synthetic.
3. Before any LAB action, verify the project ref, function version, `verify_jwt`, and disabled flags through read-only checks. Remote writes, deployments, migrations, and opening test windows require separate explicit authorization.
4. Do not call the feature production recovery or production-ready until real authenticated ownership, durable persistence, provider uncertainty handling, and curricular gates have been accepted in the intended environment.

## Verification record for this consolidation

This consolidation ran:

- `npm.cmd test`: PASS (all six repository integration scripts).
- `npm.cmd run check:v0124`: PASS.
- `node --test` restricted to the 127 `*.test.mjs` files under `tests/` and `shadow/`: 1,181 PASS, 61 SKIP, 0 FAIL. The skips are environment-gated cases; no remote database was used.
- Deno checks for the initializer and both R5 worker entrypoints: PASS.
- Focused Deno worker/auth tests: 6 PASS, 0 FAIL. The optional PostgreSQL Deno test requiring an environment-provided connection was not run.
- `git diff --cached --check`: PASS after whitespace-only cleanup.

Historical test counts from earlier sessions are not presented as newly executed results. No Supabase migration, deployment, feature activation, production change, or GitHub write occurred during this consolidation.

## R5 application integration update — 2026-12-02

The existing PR #11 branch was checked out without replacing the backup branch or rewriting history. Current LAB routing, final snapshot persistence, and acceptance blockers are recorded in `docs/r5-lab-app-integration-status-2026-12-02.md`.

## Final snapshot persistence update — 2026-12-02

The local `persist-final-plan-snapshot-v1` candidate now validates user identity through Supabase Auth, pins itself to the LAB project URL, and uses owner/run-scoped compare-and-set persistence. It returns 201 for first creation, 200 for the same verified snapshot, and rejects conflicting or corrupt final snapshots without overwriting them. The app only returns a generated plan when the persisted hash matches the canonical plan hash. See `docs/r5-lab-snapshot-persistence-implementation-2026-12-02.md` for changed files, tests, and remote acceptance prerequisites.

The read-only audit `docs/r5-lab-snapshot-persistence-gate-2026-12-02.md` records the current LAB inventory and the absent snapshot function. This implementation was validated locally only; no remote policies, secrets, function versions, or persistence were queried or changed. Deployment remains **NO-GO** until the function is separately authorized for LAB deployment and the controlled A/B persistence and history test is completed.

## LAB acceptance attempt — 2026-12-02

The latest task context reports initializer v7, canonical worker v10, checkpoint harness v8, and final snapshot function v1 active in LAB. A read-only CLI secrets inventory could not be completed from this environment because of TLS transport failure, so remote flags/windows remain unknown. The running server on port 3000 serves production Auth and was left untouched; the Codex process lacks the isolated LAB runtime inputs and authenticated A/B sessions. No request, generation, persistence write, or remote mutation occurred. Acceptance is **BLOCKED**. The complete evidence, next safe sequence, and the remaining code limitation (`PLAN_RUN_RESUME_NOT_CONNECTED`) are in `docs/r5-lab-acceptance-attempt-2026-12-02.md`.

## Durable resume integration — 2026-12-02

The existing consolidated server now passes the R5 resumer created by `createR5InitializationRuntimeDependencies` into the normal `/api/v0125/unified-plan` route. In explicit LAB mode, `NEW` uses the existing preflight/initializer, then resumes through the existing `experimental-private-resume` coordinator; `RESUME` checks the current owner with the teacher JWT, binds the stable request ID to the run, and enters that same coordinator. The final plan reaches the existing snapshot persister only after its curricular gates return `READY_FOR_TEACHER`; history continues to use the existing owner-filtered LAB `plan_runs` path and final snapshot reader. Production is not routed into this LAB resumer.

The new server-only `lib/consolidation-r1/r5-checkpoint-postgres-transport.mjs` uses the restricted checkpoint login, exact LAB Session Pooler destination, verified TLS, existing RPCs, transaction-local executor role, and transaction-bound signed identity assertion. The private scope checks server-issued owner identity, reads complete durable evidence and provider receipts before pipeline continuation, and closes the SQL client. The browser's same-body retry reuses the original UUID and becomes `RESUME`; history exposes an explicit resume button only for pending rows. Nothing sends automatically on page load/login/history refresh. R5 flags remain disabled by default.

An isolated launcher was added at `scripts/stage7-r5/start-lab-isolated.ps1`. It binds to `127.0.0.1:62047`, never reuses or restarts port 3000, verifies exact LAB URL and key consistency, and sets local process flags only for that invocation. The current process is missing the LAB Auth/configuration, coordinator, R5 endpoint, restricted DB URL, CA path, and assertion configuration; none of their values were read. Port 62047 was free. The launcher parsed successfully, but was not launched because the required configuration is absent. Remote flags/windows were not queried or changed.

Follow-up: `scripts/stage7-r5/load-lab-profile.ps1` now loads the already-authorized coordinator/assertion DPAPI files only into process memory, validates their ACL and format, and can optionally invoke the isolated launcher with R5 off. A real local DPAPI check passed (both distinct 32-byte keys, KID, ACL, and CA parse); its values were never printed or saved. The current generic public key returned HTTP 401 from LAB Auth settings. Required checkpoint URL, version JSON, and certified endpoint credentials were absent from checked environment scopes. Loader source tests passed 4/4 and PowerShell 5.1 parsing passed; direct `.ps1` execution was not run because the effective execution policy is `Restricted`, and no policy bypass/change was attempted. The existing server on 62047 returned health/UI 200 and served LAB routing; it was left running. See the acceptance-attempt report for exact variables and the single remaining profile recovery procedure.

Verification for this local change: focused Node suites **112 PASS / 0 FAIL / 0 SKIP**; `npm.cmd test` **PASS**; `npm.cmd run check:v0124` **PASS**; PowerShell launcher parse **PASS**. No remote Auth session, provider, database connection, deployment, migration, or LAB write was performed. This is local integration evidence only, not remote acceptance. See `docs/r5-lab-acceptance-attempt-2026-12-02.md` for the exact remaining acceptance prerequisites and procedure.

The implementation and the first acceptance record were committed as `9edfac7` and pushed to `codex/r5-lab-auth-isolation-20261202` for PR #11. A follow-up acceptance-doc clarification is being committed separately. Remote acceptance remains blocked until the exact LAB process configuration is available, read-only remote gates/window are verified, and a separate short-window authorization is provided.

## LAB startup readiness follow-up — 2026-12-02

The isolated launcher now verifies the supplied publishable key with a GET to LAB Auth settings and fails closed on rejection, before starting `npm start`. The user-scoped generic key returned HTTP 401 from LAB; `SUPABASE_URL` and the dedicated LAB publishable key are absent. DPAPI coordinator/assertion files and their restricted ACL remain valid, encoded lengths match, and the existing CA certificate is parseable/current, but the restricted checkpoint URL and certified endpoint credential/version inputs are absent. Port 62047 is free; port 3000 is listening and untouched. The server and real A/B Auth were not started. Details and exact remaining requirements are in `docs/r5-lab-acceptance-attempt-2026-12-02.md`.

## Shadow authentication contract follow-up

The local `plan-project-blueprint-v1-shadow` path now requires both a teacher
JWT (`verify_jwt=true`, Auth `/user` validation, and `plan_runs` ownership read
under the same JWT/RLS) and a request-specific coordinator HMAC. Shadow uses a
fixed LAB audience/path, a distinct HKDF domain and dedicated Shadow key; the
body hash binds owner, run, operation, request ID and operation content. A
create-only nonce object is consumed before work. Evidence and traces are
owner/run scoped and immutable; same-request retries recover the existing
receipt without a second provider submission. Provider output and errors are
sanitized. The full contract and remaining caveats are documented in
`docs/stage7-r5-shadow-auth-contract.md`.

Focused local Node coverage for this change passed 38/38. These tests use
synthetic Auth, Storage and provider responses and do not establish remote
acceptance. Supabase documents Edge secrets as project-scoped and available
to deployed function runtimes; consequently the dedicated HMAC key prevents
cross-protocol reuse but is not isolated from compromised sibling functions
that can read their environment. No HMAC key was generated or provisioned,
and no Edge function was deployed. Remote readiness remains blocked on
explicit acceptance of that trust boundary, private-bucket verification, and
secure provisioning of the dedicated Shadow key.

## Durable recovery shown in normal LAB history — 2026-12-03

The normal LAB history route now asks the existing R5 runtime for a server-only, owner-checked summary of durable checkpoint bundles for unfinished preflight `plan_runs`. It validates the full private bundle before projecting only the revision, SHA-256, completed-stage count, last confirmed stage, verified session count, and unresolved operation count. The HTTP response never contains the bundle or curricular payload. The history UI labels incomplete/blocked/unavailable work and offers an explicit `Reanudar` action only for a verified bundle. Failed preflight rows are checked too; a row status alone never enables recovery. Unresolved provider results retain their request ID and are reported as blocked rather than resent. The final plan remains hidden until existing curricular gates pass and final snapshot persistence is confirmed.

Focused tests passed 80/80; the local PostgreSQL 17.12 recovery integration passed against the existing R5 RPCs; `npm.cmd test` and `npm.cmd run check:v0124` passed. These results do not prove LAB Auth sessions, remote generation, browser-close recovery, history reopen, or DOCX export in LAB. No remote writes/deployment, R5 activation, or production access occurred. See `docs/r5-durable-recovery-ui-integration-2026-12-03.md`. Keep remote R5 gates closed pending separately authorized end-to-end LAB acceptance.
