# MULTIPLAN R5 autonomous execution log

Updated: 2026-12-03

## R5-ERR-001 — PowerShell npm wrapper blocked

| Field | Result |
|---|---|
| Stage | Application regression suite |
| Original error | `npm : No se puede cargar el archivo C:\Program Files\nodejs\npm.ps1 porque la ejecución de scripts está deshabilitada en este sistema` (`PSSecurityException`; the PowerShell shim did not execute the test script). |
| Root cause | The process execution policy blocks `npm.ps1`; this is a shell wrapper issue, not a test or application failure. |
| File affected | None. |
| Correction | Invoked the same package scripts through `npm.cmd`, without changing execution policy or project configuration. |
| Regression test | `npm.cmd test`; `npm.cmd run check:v0124`. |
| Result | PASS: package test script completed with 36 reported tests; syntax check completed successfully. |
| Commit | `1e5ac9a` (recovery integration); execution-log follow-up commit pending. |

## R5-ERR-002 — Failed runs were omitted from checkpoint availability checks

| Field | Result |
|---|---|
| Stage | LAB history and resume availability |
| Original error | Code-path defect: the history summary candidate filter only admitted `GENERATING`, `PENDING`, `QUEUED`, `PREPARED`, and `INITIALIZING`, so a `FAILED`/`ERROR` plan row could hide an otherwise valid durable R5 bundle. |
| Root cause | The history candidate filter treated plan status as the sole eligibility signal instead of inspecting durable evidence for failed preflight runs. |
| File affected | `lib/consolidation-r1/history-routes.mjs`. |
| Correction | Include `FAILED` and `ERROR` preflight rows in private bundle verification. Resume remains unavailable unless the full bundle validates and has the expected revision/hash. |
| Regression test | `LAB history checks failed preflight runs for verified durable checkpoints before offering resume`. |
| Result | PASS; final focused suite 80 PASS, 0 FAIL, 0 SKIP. |
| Commit | `1e5ac9a` (recovery integration); execution-log follow-up commit pending. |

## Current acceptance status

- Local application wiring: history summary, explicit resume control, unresolved-operation messaging, and existing final snapshot gate are integrated.
- PostgreSQL: the existing R5 PostgreSQL 17.12 integration test passed against the real local database/RPC definitions. The test uses synthetic identities and provider outputs.
- Regressions: focused suite 80 PASS; `npm.cmd test` PASS; `npm.cmd run check:v0124` PASS; `git diff --check` PASS.
- Existing isolated local UI server: read-only `GET /health` on `127.0.0.1:62047` returned HTTP 200 and the served page contained `Mis planeaciones` and `Reanudar`; the process was left untouched. No teacher-authenticated browser action was performed.
- NOT RUN: a real Supabase-LAB teacher generation and browser-close/sign-in-again recovery, DOCX export from that recovered LAB snapshot, or remote A/B authorization acceptance. No R5 window/flag change or generation occurred.
- The configured `supabase functions list --remote=uttzuegoegquowakyfoh` call returned `failed to list functions: TransportError`; a secrets-name inventory also exited 1 and did not establish any remote flag/window values. No values were printed.
- The CLI deployment attempt for the explicitly missing curricular dependency `evaluate-pda-gemini-lab` returned `HostedMutationConsentRequiredError` and stated `Nothing was changed`; the function was not deployed. The candidate's local Deno check and 8 focused Node/Deno auth tests passed, with `verify_jwt=true`.
- Next external gates: obtain explicit consent for the CLI-required one-function LAB deployment, then restore a working read-only remote control-plane path to inspect the window/flags and conduct the real A/B acceptance. Keep R5 closed until those controls are verifiably bounded.

## R5-ERR-003 — LAB control-plane preflight transport unavailable

| Field | Result |
|---|---|
| Stage | Read-only LAB function and secret-name preflight |
| Original error | `supabase functions list --remote=uttzuegoegquowakyfoh`: `failed to list functions: TransportError`. The secrets-name inventory returned CLI exit 1; its raw stderr was intentionally not emitted. |
| Root cause | Supabase CLI control-plane transport did not complete from this session; current remote flag/window state could not be verified. |
| File affected | None. |
| Correction | No repeated blind request and no remote state changes. The exact project ref remained pinned in each attempted command. |
| Regression test | Not applicable; this is external control-plane access. |
| Result | BLOCKED; remote flags/windows are UNKNOWN, not PASS. |
| Commit | Pending. |

## R5-ERR-004 — CLI hosted-mutation consent gate

| Field | Result |
|---|---|
| Stage | Deploy missing `evaluate-pda-gemini-lab` dependency to LAB |
| Original error | `HostedMutationConsentRequiredError`: CLI required confirmation before `--yes`, and stated `Nothing was changed`. |
| Root cause | The Supabase CLI requires explicit hosted-mutation consent in agent mode. |
| File affected | None. |
| Correction | No retry with `--yes`; request one explicit approval for this exact LAB function only. |
| Regression test | Local `deno check` PASS; 5 Node tests and 3 Deno Auth tests PASS. |
| Result | BLOCKED; no deployment occurred. |
| Commit | Pending. |

### Follow-up supplied by the user

The user subsequently confirmed that `evaluate-pda-gemini-lab` was deployed to LAB with `verify_jwt=true`. This supersedes its earlier “missing” status for planning purposes. Codex did not redeploy it and could not independently verify the current remote function inventory in this session because the Supabase CLI control-plane request failed.

## R5-ERR-005 — LAB acceptance could not start without control-plane state and teacher session

| Field | Result |
|---|---|
| Stage | First authenticated remote checkpoint and interruption/recovery acceptance |
| Original error | `supabase functions list --remote=uttzuegoegquowakyfoh` and `supabase secrets list --remote=uttzuegoegquowakyfoh` both exited 1 in this session. No raw CLI output containing environment details was recorded. |
| Root cause | Current remote feature/window state could not be read, and no authenticated teacher bearer/session was available to this process. Without those two facts the harness cannot be safely invoked or its prior state restored. |
| File affected | This execution log only. |
| Correction | No remote flags, windows, secrets, deployments, or data were changed. The already-running local LAB server was left in place. A valid unauthenticated initialization request returned HTTP 401 `R5_INITIALIZATION_AUTH_REQUIRED`; history and generation requests without bearer returned HTTP 401. The local page returned HTTP 200 and contained the history and resume controls. |
| Regression test | `node --test tests/r5-attempt-initialization-route.test.mjs tests/r5-normal-resume-route.test.mjs tests/consolidation-r1-history.test.mjs`: 16 PASS, 0 FAIL, 0 SKIP. |
| Result | BLOCKED for remote checkpoint/recovery. Local UI and unauthenticated access guards PASS. No checkpoint was created or claimed. |
| Commit | Pending. |

## Current acceptance update — 2026-12-03

- The local server on `127.0.0.1:62047` is healthy (HTTP 200); its served application includes “Mis planeaciones” and “Reanudar”. It was not restarted.
- Anonymous history and generation requests were rejected with HTTP 401. A valid-shaped initialization request without bearer was rejected with HTTP 401 `R5_INITIALIZATION_AUTH_REQUIRED`.
- The focused initialization, recovery-route, history, and resume UI tests passed: 16/16.
- Remote function/secret inventory and current harness window values remain UNKNOWN because the CLI exited 1. The LAB flags/window were not modified.
- No legitimate A/B session was available to this execution process. No remote checkpoint, interruption, resume, snapshot, or Word export was attempted. These outcomes are NOT_RUN, not PASS.
- Do not infer that the deployment or acceptance failed; only the control-plane/session path was unavailable. The user-confirmed evaluator deployment was not repeated.

## Current local implementation status — 2026-12-03

- Auth UI regression behavior and proxy observability: focused tests pass.
- Methodology/material/evaluator Edge candidates: Deno checks pass; shared LAB Auth helper tests pass.
- Additive curriculum/search candidates: PostgreSQL 17.12 integration passes locally; no remote SQL or deployments were executed.
- Remaining: remote LAB schema/data/function compatibility, real authenticated HTTP calls, Gemini-provider behavior, and separate deployment authorization.

### R5-ERR-006 — Frontend contract test rejected valid object shorthand

- Original failure: test required `pdas:` / `type:` syntax although the existing UI emits shorthand properties `pdas` / `type`.
- Root cause: test asserted serialization syntax rather than the request contract.
- Correction: adjusted `tests/r5-curricular-edge-candidate.test.mjs` to accept shorthand and verify the backend reads `body.<field>`.
- Verification: focused Node suite 20 PASS, 0 FAIL.
- Result: PASS. No commit created in this task.

### R5-ERR-007 — Package builder produced invalid ZIP manifest paths

- Original errors: `PACKAGE_ENTRY_MISSING:1/README-DEPLOY.md`, then `PACKAGE_MANIFEST_MISSING_FROM_ZIP`.
- Root cause: Windows path conversion and directory ZIP entries did not match normalized manifest paths.
- Correction: `scripts/curricular/package-r5-lab-candidates.ps1` now computes paths from a guarded absolute prefix, writes normalized file-only archive entries, and verifies each manifest hash after reopening. New output names preserve earlier ZIPs.
- Verification: four packages rebuilt and their declared files/entry counts/hash manifests validated.
- Result: PASS. No commit created in this task.

Final focused-suite update (2026-12-03): after adding two static migration/rollback contract checks, Node reports 22 PASS, 0 FAIL, 0 SKIP. `git diff --check` passes; only line-ending normalization warnings were emitted for existing working-tree files.

## R5-ERR-008 — Initialization retry was misclassified as resume after a closed preflight

| Field | Result |
|---|---|
| Stage | LAB initialization and frontend retry synchronization |
| Original evidence | User-reported LAB sequence: initializer HTTP 404 / `PLAN_RUN_PREFLIGHT_DISABLED`, `/api/gemini-plan` HTTP 503 with the same code, then a later recovery request HTTP 404 `RECOVERY_OWNED_RUN_NOT_FOUND`. |
| Root cause | The browser persisted the stable initialization UUID after the explicit preflight-disabled response. On the next identical form submission, the UI unconditionally converted every reused UUID into `RESUME`. The disabled initializer exits before Auth/DB writes, so the subsequent owner-scoped lookup correctly finds no run. |
| Files affected | `lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs`; `tests/plan-run-preflight-ui.test.mjs`; prepared operator script `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`. |
| Correction | Same-ID retries after an explicit preflight rejection or explicit `PLAN_RUN_INITIALIZATION_UNCONFIRMED` response use `NEW` to reconcile through the initializer's unique key/idempotency contract; they cannot start a second pipeline for an existing row. A transport exception without an initializer response remains `RESUME`, because the request may already have entered provider work. Confirmed initialization also remains `RESUME`. The window script remains LAB-pinned, read-only by default, requires typed confirmation for its 8-minute window, and unsets only its explicit admission/window list in `finally`. |
| Regression test | `node --test tests/plan-run-preflight-ui.test.mjs`: 13 PASS, 0 FAIL, 0 SKIP. Combined focused Auth/proxy/UI tests: 17 PASS, 0 FAIL, 0 SKIP. Bridge/server modules pass `node --check`; scoped `git diff --check` passes. |
| Additional observation | The initial run showed four old fixture failures; two were resolved by the prior explicit-error `safeNewRetry` handling. The remaining two came from failing to classify the initializer's explicit `PLAN_RUN_INITIALIZATION_UNCONFIRMED` response as an idempotent admission-reconciliation case. Both now pass, while the distinct no-response transport test continues to use `RESUME`. No error checks were loosened. |
| Result | Local retry/fixture correction PASS. Remote acceptance remains NO-GO; no remote flags were changed. Active server serves an older bridge, and this shell cannot reconstruct the complete LAB runtime profile (current publishable key receives Auth 401; checkpoint URL and contract versions are not present). The old listener is kept running to avoid outage until the replacement profile validates. |
| Commit | Pending. |

## R5-ERR-009 — Incomplete profile diagnostic returned success exit code

| Field | Result |
|---|---|
| Stage | LAB runtime-profile validation |
| Original error | `load-lab-profile.ps1` printed `R5_LAB_PROFILE=BLOCKED` but returned exit code 0 when invoked without `-Start`. |
| Root cause | The missing-dependencies branch used a normal `return`, which did not set a nonzero script status. |
| File affected | `scripts/stage7-r5/load-lab-profile.ps1` |
| Correction | Set `$global:LASTEXITCODE = 1` before the blocked diagnostic return. No secret values are emitted. |
| Regression test | Windows PowerShell 5.1 parse and sanitized profile invocation; expected exit 1 with missing names only. |
| Result | PASS: Windows PowerShell 5.1 invocation now returns exit code 1 for the incomplete profile, while printing only missing names and sanitized status. |
| Commit | Pending. |

## R5-ERR-010 — Window preflight swallowed PowerShell/native CLI failures

| Field | Result |
|---|---|
| Stage | Read-only controlled-window preflight |
| Original error | Supabase CLI `secrets list` failed with a network-class error, but the script collapsed it to a generic diagnostic and returned success exit code 0. |
| Root cause | Windows PowerShell 5.1 can promote native stderr to a terminating error under `ErrorActionPreference=Stop`; the script also caught and swallowed its sanitized failure. |
| File affected | `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1` |
| Correction | Native CLI output is captured under a temporary `Continue` preference and decision uses the CLI exit code; failure is sanitized to `R5_LAB_CLI_OPERATION_FAILED` and propagated after `finally`. The cleanup allowlist remains exactly the 11 initializer/checkpoint admission and test-window names; HMAC, DB URLs, publishable/service keys and Gemini secret are excluded. |
| Verification | PowerShell 5.1 parser PASS; local CLI version 3.4.0 PASS; read-only remote `secrets list` blocked by network; the script now exits 1 and performs no writes when preflight fails. Supabase `secrets unset --help` confirms named multi-secret syntax, but cleanup was not executed. |
| Result | Code correction PASS; remote window remains unopened and unchanged. |
| Commit | Pending. |

### 2026-12-03 controlled-server preparation

- Active listener identified as `node.exe` PID 28568 on loopback port 62047. `/health` returned HTTP 200 with `SINGLE_APP_SERVER_R1`; served UI contains the LAB project ref, contains no production ref, and has the experimental preflight marker, but does not contain `safeNewRetry` or the recent auth/observability source markers. The active process is stale relative to the local working tree.
- Port 3000 still has one listener; it was not inspected further, stopped, or modified.
- The protected DPAPI loader validated its ACLs and recovered the coordinator/assertion/Shadow key formats in memory. It did not log values. Current profile validation is BLOCKED: LAB Auth rejects the available publishable key with HTTP 401; `MULTIPLAN_STAGE7_R5_VERSIONS_JSON`, `MULTIPLAN_STAGE7_CHECKPOINT_DB_URL`, and `MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT` are absent from Process/User/Machine scopes. `SUPABASE_URL` is pinned by the loader to LAB; no replacement server was started.
- `Invoke-Controlled-LabR5Window.ps1` and the profile/start scripts parse under Windows PowerShell 5.1. CLI local version is 3.4.0; read-only LAB `secrets list` failed with a network-class error. The default preflight now exits nonzero and did not alter remote secrets. No window was opened.
- Static review confirms browser UUID -> `x-multiplan-initialization-id` -> server header -> initializer `initialization_id`; the initializer derives the owner from verified Auth and compares it with the temporary owner allowlist. The window script prompts for that same browser UUID and owner ID. Its cleanup targets only the 11 named initializer/checkpoint admission keys; it excludes DB URLs, HMAC, publishable/service keys, and Gemini secrets. The script also waits for Enter or the 8-minute expiry and always attempts that cleanup in `finally`.
- The formerly failing preflight fixture now passes 14/14. Combined auth/proxy/preflight tests pass 18/18. These are local tests, not remote acceptance.
- Restart was deliberately withheld because the replacement process cannot pass the pinned LAB Auth and R5 profile checks; stopping PID 28568 first would leave no usable LAB server. Remote flag state was not re-read because the CLI read path was unavailable, and no remote mutation was attempted.

### 2026-12-03 R5 controlled-window harness correction

- Supersedes the earlier harness-path/profile observations above for this run only: the operator reports the protected profile now passes and the active LAB server is retained. This session did not read the operator's separate PowerShell environment or repeat any credential/profile recovery.
- Root causes corrected in `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`: fixed-cache CLI path; PowerShell enumerated the `HashSet`; error sanitization rejected colon-bearing missing-name diagnostics; preflight incorrectly required transient admission/window values; and cleanup could remove pre-existing initializer gate names. CLI path discovery now selects local Supabase CLI 3.4.0 and validates `--project-ref`, `--workdir`, JSON listing, env-file and confirmation flags with per-command help. All CLI calls pin `uttzuegoegquowakyfoh`.
- Remote contract classification is grounded in deployed sources: initializer gate + owner/run/time allowlist are admission values; canonical/checkpoint enable flags and checkpoint time bounds are window values; the ACK-loss flag is optional and is enabled only by explicit `-EnableAckLossProbe`; canonical versions and code version are required by the worker, sourced from the validated local R5 profile and `localReviewCodeVersion()`, then provisioned only for the temporary window. The dynamic signed coordinator delivery supplies context; fixed `CANONICAL_ORIGINAL_CONTEXT_JSON` is legacy-only. Static `CHECKPOINT_SEEDS_JSON` is not required for dynamic attempts. No remote secret value was read or changed.
- Script hardening: checks the complete Process profile without printing values, verifies the active `62047` loopback server's generation/review/history/DOCX health capabilities and LAB-only page markers, checks the restricted env file ACL before writing, preserves the secret-name set as one object, reports safe error stage/type/line, refuses a pre-existing worker activation gate with unknown value, and closes gates before removing the initializer/checkpoint window values and runtime contract values provisioned by this harness. Temporary files are removed in `finally`; ACK-loss probing defaults off and can only be enabled explicitly.
- Directed test: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/stage7-r5-window-harness.test.ps1` under Windows PowerShell 5.1: **20/20 PASS** (final run). It exercised actual CLI 3.4.0 discovery/help parsing (no remote API call), the live local health/UI read checks, profile validation with synthetic keys, preflight success/missing/collision, cleanup warning accuracy, cleanup, re-preflight after closure, ACK-probe opt-in and partial-set failure cleanup. These are local/mocked secret-store tests, not a remote preflight or LAB acceptance.
- Current evidence: the actual LAB server returned HTTP 200 on `/health`, reported its existing generation, review, DOCX and history routes ready, and its page contained the LAB ref, preflight marker and `safeNewRetry` but no production ref. One listener owns loopback port 62047. No request was made to port 3000. No remote secrets were listed or mutated in this intervention; actual preflight is therefore **NOT_RUN**.
- Status: local harness correction PASS; remote window remains unopened. Before a window, run read-only preflight in the operator's already-profiled PowerShell. If it passes, a separate explicit `-OpenWindow` invocation is still required; this work did not open it. Commit/push: pending; no unrelated working-tree changes were staged.

### 2026-12-03 R5 profile-validation regression correction

| ID | Stage | Original error | Root cause | File | Correction | Regression | Result | Commit |
|---|---|---|---|---|---|---|---|---|
| R5-ERR-LOCAL-001 | PowerShell 5.1 full-profile preflight | `R5_LAB_PROFILE_CHECKPOINT_TLS_TARGET_INVALID` | The validator decoded the PostgreSQL URL user-info and immediately split it at `:`, retaining only the login, while its strict check correctly required the complete `restricted_login:password` pair. | `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1` | Preserve the decoded user-info for the anchored restricted-login/nonempty-password check; the URL remains checked for exact pooler host, port, database path, and `sslmode=verify-full`. | `tests/stage7-r5-window-harness.test.ps1` with synthetic URL; reran complete targeted harness. | PASS, 19/19 | Pending. |

- The same correction pass removed non-ASCII console strings from the PowerShell 5.1 script to prevent mojibake when Windows PowerShell reads UTF-8 without a BOM. Cleanup-unconfirmed output now explicitly says to stop using R5 until remote closure is confirmed; it no longer claims an automatic timeout for the canonical activation gate.
- Final local verification in this session: CLI 3.4.0 resolver/help checks PASS; read-only health/UI checks against the existing `127.0.0.1:62047` server PASS; full synthetic-profile validation PASS; preflight/error/cleanup/reopen scenarios PASS; **19/19** total. These use a mocked secret store for mutation scenarios. The authenticated remote read-only preflight was not repeated from Codex and the remote window was not opened or changed.

### 2026-12-03 LAB launcher and profile consolidation

- Added `scripts/stage7-r5/Start-Multiplan-LAB.ps1` and root `Start-Multiplan-LAB.cmd` as one entrypoint for first-time configuration, normal start/reuse, controlled window, and stop. The profile is pinned to `uttzuegoegquowakyfoh`, stores only the public publishable key and non-secret connection/contract fields in an ACL-restricted LocalAppData file, and stores the checkpoint password as CurrentUser DPAPI ciphertext. Existing coordinator/assertion/Shadow DPAPI files remain untouched. The password is validated with `psql` read-only `SELECT current_user` under `verify-full` and the pinned IPv4 pooler. The browser key is accepted only after LAB Auth returns HTTP 200. It synchronizes the public-key environment aliases in the child process, then restores the parent process environment.
- The minimal `canonical_store=POSTGRES_CANONICAL_V1` version contract is derived only after checking the initialization runtime, canonical worker and checkpoint contracts. No user-supplied version JSON is needed for the initial profile; attempt-specific code/checkpoint hashes remain produced by the existing contracts.
- The launcher reuses a healthy LAB instance only after `/health`, LAB-only UI markers, and an unauthenticated POST that must stop at `401 R5_INITIALIZATION_AUTH_REQUIRED`; this confirms the local initialization gate without reaching the initializer or writing a run. The controlled remote window is a separate explicit `-Window` mode and keeps ACK-loss disabled unless the dedicated opt-in switch is passed. Server child launches hidden and is bound by the existing start script to loopback 62047; stop only targets a verified Node entrypoint on that loopback port and never 3000.
- Fixed a real operator-harness mismatch: `secrets list` was returned as JSON in the test adapter while `Get-LabSecretNames` parsed only table rows. It now explicitly requests the CLI-supported JSON format, extracts only names, and rejects blank/malformed output. The test adapter validates both `--project-ref VALUE` and `--project-ref=VALUE` forms without permitting a non-LAB target.
- Removed the legacy loader's forwarding of an R5 enable switch: its `-Start` path remains off; the unified launcher uses the isolated start script's explicit R5 switch only after the protected profile passes.
- Verification: Windows PowerShell 5.1 launcher tests **23/23 PASS**, including a real read-only check of the currently running 62047 instance and an independent PowerShell child process reading a synthetic DPAPI test value; Node profile-loader regression **4/4 PASS**; controlled-window harness **20/20 PASS** with synthetic CLI mutations only. Existing server health/UI and local init gate were checked via HTTP; the unauthenticated init probe returned 401 before any initializer/write.
- Configuration status: no persistent `MULTIPLAN-LAB-R5-Profile` file or checkpoint-password DPAPI file exists in this agent session. The available process publishable key is rejected by LAB Auth (401); it was not persisted. The one-time configuration command was started and reached the public-key prompt, then cancelled before credential input or any profile write. The user must run the configuration entrypoint once in an interactive PowerShell session to provide the valid public key and original checkpoint password. R5 remote flags/windows and databases were not modified; no real generation was attempted. Commit/push pending.

## R5-ERR-011 — Window status was announced before effective gates and local/Edge responses were conflated

| Field | Result |
|---|---|
| Stage | Controlled LAB window and UI initialization binding |
| Evidence | A local request to `/api/r5/attempt-initialization` can return `405 METHOD_NOT_ALLOWED` when called with a non-POST method. Supabase logged separate `POST` requests to `initialize-plan-run-v1` returning 404. In the deployed initializer contract, POST 404 can be `PLAN_RUN_PREFLIGHT_DISABLED` before Auth when one of its two gates or the admission window is not effective. The status log alone does not expose the response code, so it cannot identify which remote gate failed. |
| Root cause | The window script treated successful `secrets set` as proof that Edge secrets had propagated and immediately printed `OPEN`; the UI independently generated its own initialization UUID instead of binding it to the authorization record. The two observed HTTP responses come from different request paths/method handling and are not by themselves evidence of a local routing rewrite defect. |
| Files affected | `lib/consolidation-r1/r5-window-authorization-probe.mjs`, `lib/consolidation-r1/server.mjs`, `lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs`, `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`, `scripts/stage7-r5/Start-Multiplan-LAB.ps1`, focused tests. |
| Correction | Added a same-origin authenticated probe that validates the teacher via LAB Auth, then sends only deliberately invalid POST contracts to the initializer, canonical worker and checkpoint harness. Initializer invalid mode is rejected after Auth/admission and before any `plan_runs` query or insert; the other two workers reject `{}` before RPC/DB. The exact expected responses prove the effective gates. The UI adopts the server-authorized UUID before dispatching generation and blocks dispatch on probe/auth/binding failure. The PowerShell controller waits for a restricted local verification marker before announcing the window operational; it always closes and reconciles the temporary gates in `finally`. Availability retry is bounded to three probe attempts and never retries a generation. |
| Diagnostics | Separate codes cover local method mismatch, teacher Auth rejection, A/B identity mismatch, expired/not-started window, initializer gates, canonical/checkpoint gates, secret/config propagation, missing function, and remote availability. Supabase's HTTP status alone remains insufficient to distinguish those cases; the response body from the authenticated probe provides the classification. |
| PowerShell regressions | CLI invocation now uses explicit named `-Arguments` binding. The secret parser accepts empty/singleton JSON and decorated multi-line table output while checking CLI exit code and pinned LAB project. The checkpoint test passes the full project-qualified pooler login via a stable argument array and expects SQL `current_user` to be the underlying restricted role. |
| Verification | Node probe/UI/route tests **32/32 PASS** before the final local-server recheck; PowerShell 5.1 window harness **25/25 PASS** with synthetic CLI adapter and actual local server read-only health checks; launcher **25/25 PASS** after restart, including profile DPAPI load, real Session Pooler IPv4/TLS `verify-full` `SELECT current_user`, local init 401 and local probe 401 before remote fetch. Normal consolidated server now serves the new probe path on 62047. Remote authorization probe/window and real generation were not run. |
| Result | Local fix PASS. Remote window state remains untouched by this work; full generation remains NOT_RUN pending the explicit window confirmation and a teacher action in the authenticated LAB UI. |
| Commit | Not created in this intervention. |

### Follow-up verification — local route versus remote Edge POST

- Reproduced against the active local server on `127.0.0.1:62047`: `GET /api/r5/attempt-initialization` returns `405 {"code":"METHOD_NOT_ALLOWED"}`; a valid-shape local POST without a bearer returns `401 {"code":"R5_INITIALIZATION_AUTH_REQUIRED"}`. A POST with `{}` is rejected locally with 400 before authentication because the route requires exactly `run_id` and `request_id`.
- These cannot be the same HTTP request traversing that local handler: the GET exits at the method guard before invoking the initializer, while Supabase recorded a separate POST to its Edge endpoint. Thus this is not a local method rewrite causing Supabase's 404. The remote response body was not available in the reported evidence; `404 PLAN_RUN_PREFLIGHT_DISABLED` is one contract-defined possibility, but the exact gate/function condition is unconfirmed until the authenticated non-mutating probe runs.
- Regression verification after the UUID synchronization changes: focused Node tests **32/32 PASS**; Windows PowerShell 5.1 window harness **25/25 PASS**; Windows PowerShell 5.1 launcher **25/25 PASS**; `git diff --check` PASS (only existing LF/CRLF normalization warnings). The PowerShell harness uses a mocked CLI for remote mutation paths; its printed effective-window PASS is test output, not remote evidence.
- Remote status, secrets, and flags were not modified. No authenticated remote probe, window opening, generation, checkpoint, snapshot, or Word export was run in this follow-up.

### R5-ERR-012 — Canonical worker request contract and same-run continuation

| Field | Result |
|---|---|
| Stage | First canonical-context handoff after successful LAB `plan_runs` initialization |
| Original evidence | User-reported LAB execution: authorization probe succeeded; `initialize-plan-run-v1` returned HTTP 201 and persisted a `GENERATING` `plan_runs` row; canonical worker v31 then returned HTTP 400. |
| Root cause | The deployed worker v31 accepts only `{operation, run_id, attempt_id, delivery?}` and its legacy `configuredOriginalSources` path reads one static `MULTIPLAN_STAGE7_CANONICAL_ORIGINAL_CONTEXT_JSON`, bound to a specific owner/run/attempt. That is not a source for a new dynamic execution. Removing `context` from the coordinator envelope therefore avoids the 400 but leaves the private `put_canonical_context` handler without this run's actual sources. Separately, v31's UUIDv4 validation for `attempt_id` conflicts with R5's deterministic UUIDv5. |
| Corrections | The local worker candidate already supports UUIDv5 `attempt_id` and accepts `context` only on `delivery=coordinator`; it verifies the HMAC over the exact raw body, verifies teacher JWT and owner via Auth/RLS, then validates the context's owner/run/version/code/source contracts and hashes before durable write. `v18-adapter.mjs` uses the static env fallback only on the legacy non-coordinator path. The local transport now again includes the dynamic context only in that signed private write envelope, and still checks receipt hashes before acknowledging; no context is exposed to the browser. A 400 `LAB_REQUEST_INVALID` is sanitized. The controller pins the existing run UUID via `-InitializationId` for a separately authorized continuation. |
| Continuation defects found by the focused regression | The already-created run was previously treated as terminal `PLAN_RUN_ALREADY_INITIALIZED`, so the R5 initializer could not finish its separate canonical/checkpoint initialization on an identical retry. LAB now permits that same run to return only to the R5 initializer when both local initialization and pipeline gates are enabled; the deployed Edge initializer must revalidate the teacher JWT, owner/RLS, exact input hash and versions. Conflicting input remains 409. The route also incorrectly required a UUIDv4 attempt ID even though R5 derives deterministic UUIDv5 IDs; attempt IDs now accept valid UUID versions 1–5 while the browser initialization ID remains constrained to v4. |
| Files | `shadow/pipeline-v1/r5-private-bundle-transport.mjs`, `lib/consolidation-r1/r5-attempt-initialization-route.mjs`, `lib/v0125/plan-run-preflight.mjs`, `lib/v0125/unified-preview-server-route.mjs`, `lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs`, `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`, `tests/stage7-r5-private-bundle-transport.test.mjs`, `tests/plan-run-preflight.test.mjs`, `tests/plan-run-preflight-ui.test.mjs`, `tests/stage7-r5-window-harness.test.ps1`. |
| Regression | Focused Node suite after restoring the signed context envelope: **11/11 PASS**, including worker HTTP acceptance of a UUIDv5 attempt, context delivery with `loadOriginalSources` deliberately unavailable, tamper/unsigned rejection, canonical receipt hashes, and coordinator runtime binding. Existing PowerShell 5.1 continuation harness: **30/30 PASS**. Deno check PASS and relevant Deno tests **6/6 PASS**. Repository `npm.cmd test` and `npm.cmd run check:v0124` PASS. All 19 worker-candidate manifest entries match local SHA-256. No SQL/RPC/security grant was changed. |
| Remote state | No second window was opened and no request was sent to LAB during this correction. The local worker candidate package targets only `uttzuegoegquowakyfoh`; its manifest now reflects the current shared coordinator-auth file hash. The deployed v31 still requires a LAB-only update to this candidate before the signed dynamic context and UUIDv5 attempt can work. The reported `GENERATING` row remains the continuation target, but its canonical context/checkpoint status was not reread here. A real retry under a separately authorized LAB window is required to confirm durable initialization, provider execution and final snapshot. |
| Commit | Not created in this intervention. |

### 2026-12-05 Management API adapter for controlled R5 windows

- Added `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1` as the operator entrypoint over the existing `Invoke-Controlled-LabR5Window.ps1` and its `labCliAdapter` seam. The Management API host and project ref are pinned to LAB. HTTP redirects are rejected, TLS certificate validation remains enabled, token bytes are unprotected only in the current PowerShell process, and API error bodies/secret values are never printed.
- Before the first window write, the script snapshots only the R5 names it may change into an ACL-restricted, CurrentUser-DPAPI encrypted recovery file. It rejects any pre-existing temporary-name collision or open initializer gate. Window cleanup restores exact original presence and values, verifies them through a fresh GET, and removes the encrypted backup only after verified restoration. If a process is interrupted and the backup remains, `-RestorePending` performs the same exact restoration before another window may be opened. ACK-loss stays off by default.
- Added `tests/r5-management-window-safety.test.ps1`: Windows PowerShell 5.1 parser PASS; **12/12 PASS** using synthetic values and an in-memory API adapter. It covers same-user DPAPI, read-only GET-only path, secret-output redaction, LAB project pinning, pre-open/collision rejection, encrypted baseline ACL, and exact restoration. No remote write was made by these tests.
- Live execution from the Codex process failed closed before any API request: current account `CodexSandboxOffline` is not the DPAPI file owner `Sanchez O`; result `R5_MGMT_DPAPI_WRONG_WINDOWS_IDENTITY`. Thus token validity/read access remains based on the user's independently reported PowerShell result; Management API write scope and remote flags were not checked by this process. Supabase documents `edge_functions_secrets_read` for GET and `edge_functions_secrets_write` for both bulk create and bulk delete; write capability is not treated as verified until the controlled operation's first closed-configuration POST succeeds.
- The existing window harness full test was attempted and stopped before any remote operation because `127.0.0.1:62047` was not listening in this process context. Its selector-only checks passed. No LAB window, generation, checkpoint, recovery, final snapshot, Word export, or PR update was performed. The user's `Sanchez O` PowerShell session must run the operator command; no token or browser session was transferred.

### R5-ERR-013 — DPAPI ciphertext file terminator

| Field | Result |
|---|---|
| Stage | Management API token unprotect in `Invoke-R5ManagementWindow.ps1` |
| Original error | User-reported `R5_MANAGEMENT_WINDOW_RESULT=BLOCKED:R5_MGMT_DPAPI_DECRYPT_FAILED`. A Windows PowerShell 5.1 synthetic reproduction showed `ConvertTo-SecureString` rejects `ConvertFrom-SecureString` ciphertext when a trailing CRLF is passed through (`System.FormatException`). |
| Root cause | The manager used `ReadAllText` and passed the complete file verbatim. `Set-Content -Encoding UTF8` emits a BOM and line terminator; the user's direct `Get-Content` path had removed the line ending before conversion, while the manager had not. The configured path already matches `%APPDATA%\MULTIPLAN\supabase-management.dpapi`; no ACL, owner, token, or remote configuration change was needed. |
| Correction | The manager now strips only surrounding BOM/ASCII whitespace, validates the remaining ciphertext as even-length hexadecimal, and only then calls `ConvertTo-SecureString`. Malformed ciphertext fails with a sanitized format code; token material is not logged. |
| Regression | PowerShell 5.1 safety tests **14/14 PASS**, including a synthetic UTF-8-BOM + CRLF file matching the Windows PowerShell output shape and malformed-cipher rejection. `git diff --check` PASS. No real token was read and no Management API/Supabase request or window operation was performed. |
| Files | `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1`, `tests/r5-management-window-safety.test.ps1`. |
| Status | Local correction PASS. Real-user DPAPI read and read-only LAB secret listing remain to be rerun by the user in their PowerShell identity; no remote window was opened. |

### R5-ERR-014 — Management API adapter lost in PowerShell closure

| Field | Result |
|---|---|
| Stage | Controlled-window Management API adapter invocation |
| Original error | User-reported `R5_LAB_WINDOW_ERROR_CODE=R5_LAB_CLI_PROCESS_START_FAILED` at line 162 despite a valid DPAPI token and working Management API GET. |
| Root cause | The manager wrapped callbacks to `Invoke-R5ManagementAdapter` and `Restore-R5RemoteBaseline` in `GetNewClosure()`. PowerShell places those scriptblocks in a private dynamic module scope, where the dot-sourced helper functions are not visible. The generic `Invoke-LabCli` catch translated the resulting `CommandNotFoundException` into a misleading CLI process-start error. |
| Correction | Removed `GetNewClosure()` from both callbacks so the existing adapter and verified-restore function resolve in the caller's script scope. The adapter mode skips CLI resolution; the earlier 17/17 test covered nested-scope adapter invocation. |
| Regression | Windows PowerShell 5.1 safety tests **17/17 PASS** at this correction. Nested-scope test invokes the adapter plus `Get-LabSecretNames` through the real harness functions with a mocked GET-only Management API; asserts correct LAB target and no CLI process path. DPAPI BOM/CRLF regression remains covered. `git diff --check` PASS. No real Management API request or remote write was made. |
| Files | `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1`, `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`, `tests/r5-management-window-safety.test.ps1`. |
| Status | Adapter behavior verified locally. Actual write permission remains unverified; no window may be opened until the user's read-only preflight succeeds and a separate authorized method confirms write/restoration capability. |

### R5-ERR-015 — Misattributed code-version stage and opaque Management API error

| Field | Result |
|---|---|
| Stage | Local code version completed, then remote secret-name preflight |
| Original error | User-reported stage `CODE_VERSION_DERIVATION`, code `R5_MGMT_REQUEST_FAILED`, line 161. That code is only emitted from `Invoke-R5ManagementApi`; code-version derivation is a local Node subprocess. |
| Root cause | `Get-R5CodeVersion` left the diagnostic stage set after success, so the subsequent authenticated read appeared to fail during local hashing. The API error handler discarded HTTP status and exception class, preventing classification. The exact underlying status/type from that prior run cannot be recovered because it was discarded. |
| Correction | Successful local hashing restores its caller stage; the secret read now sets `MANAGEMENT_API_SECRET_READ_PREFLIGHT`. Read failures report the fixed request (`GET https://api.supabase.com/v1/projects/uttzuegoegquowakyfoh/secrets`) and sanitized HTTP status, transport enum or exception type. Error codes distinguish auth (401), permission (403), wrong endpoint/project (404), input/format, DNS, TLS, timeout, rate limit, server failure and unexpected response. Response bodies, request headers, token and secret values are never logged. Adapter mode uses a local transport-capability check and does not send CLI-only `--version` through the Management API adapter. |
| Regression | Windows PowerShell 5.1 safety tests **25/25 PASS**: actual local `Get-R5CodeVersion` stage restoration; adapter rejects CLI-only commands without process fallback; one mocked read-only LAB GET; sanitization/classification for 401, 403 read/write, 404, DNS, TLS and unexpected exception. `git diff --check` PASS. No real remote request/write was made. |
| Files | `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`, `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1`, `tests/r5-management-window-safety.test.ps1`. |
| Status | Local implementation PASS. One user-side read-only preflight is needed to identify the actual HTTP/transport result under the DPAPI-owning Windows identity. No window or remote write was opened. |

### R5-ERR-016 — PowerShell 5.1 GET body coercion and JSON collection adaptation

| Field | Result |
|---|---|
| Stage | Management API secret-list GET, Windows PowerShell 5.1 |
| Original error | User reported `R5_MGMT_REQUEST_FAILED:GET_MethodInvocationException` (`http_status=0`). In a real local repro after switching to `Invoke-RestMethod`, the safe exception chain identified `ProtocolViolationException` at `HttpWebRequest.CheckProtocol`. |
| Root cause | The API method accepted `[AllowNull()][string]$Body`; PowerShell 5.1 may bind an explicitly supplied `$null` as an empty string. The old non-null test then sent `-Body ''` on GET, which violates `HttpWebRequest`'s GET protocol. After that was fixed, the actual secret-list response exposed a second PS 5.1 behavior: `ConvertTo-Json -InputObject` on the raw `Object[]` serialized its collection adapter as a `Count/value` object, so the downstream name parser received one object without `name`. |
| Correction | `Invoke-R5ManagementApi` now branches by HTTP verb and never binds `Body`/`ContentType` for GET; POST/DELETE require a non-empty JSON body. GET response items are materialized through `@($result)` before `ConvertTo-Json`, preserving the top-level JSON array. The existing API host/project/path pin, TLS 1.2 negotiation with normal certificate validation, 20-second timeout, redirect rejection, DPAPI token lifetime, and sanitized exception-chain reporting remain intact. A `-ReadOnlySecretsPreflight` mode exercises only the pinned GET and reports a count, never names or values. |
| Regression | Windows PowerShell 5.1 transport tests **9/9 PASS**: GET omits body parameters even when caller passed `$null`; POST retains JSON body; top-level array survives PS 5.1 JSON serialization; nested `MethodInvocationException`/`WebException` is classified and logged structurally without messages, headers or token. Existing manager safety tests **26/26 PASS**; `git diff --check` PASS. |
| Live check | Under the DPAPI-owning Windows identity, `Invoke-R5ManagementWindow.ps1 -ReadOnlySecretsPreflight` returned `R5_MANAGEMENT_API_READONLY_PREFLIGHT=PASS;PROJECT=uttzuegoegquowakyfoh;SECRET_COUNT=30;VALUES=NOT_DISPLAYED` (exit 0). No remote writes or window opening occurred. |
| Follow-up | The full controlled-window preflight subsequently read 30 secrets but correctly stopped on an existing temporary-name collision for `MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED`, `MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED`, and `MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED`. No values were printed and no write was attempted. This is a separate safe-closure prerequisite, not a Management API read failure. |
| Files | `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1`, `tests/r5-management-api-transport.test.ps1`, `tests/r5-management-window-safety.test.ps1`, `docs/R5-AUTONOMOUS-EXECUTION-LOG.md`. |
| Status | Read-only LAB Management API preflight PASS. No controlled window opened; no secrets changed. |

### R5-ERR-017 — Existing LAB window flags and exact-state restoration

| Field | Result |
|---|---|
| Stage | Controlled-window collision preflight / restoration |
| Original error | The administrator stopped on existing names `MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED`, `MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED`, and `MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED`. |
| Root cause | The previous rule treated any existing name as an unsafe collision, even when the deployed workers activate only on the exact value `1`. It could neither classify the current values nor preserve a preexisting value/absence distinction. |
| Correction | Added read-only `-InspectExistingState`, reporting only gate state, timestamp validity, and match status for the ACL-restricted DPAPI baseline. The Management API path now snapshots every allowlisted R5 name before writes, rejects any exact-open gate or active/scheduled valid window, re-reads and compares the exact current baseline before admitting preexisting gate names, then restores exact values and absent names and verifies them. The CLI-only route still rejects uninspectable gate collisions. |
| Regression | Windows PowerShell 5.1 manager safety tests **39/39 PASS**. Synthetic tests cover closed preexisting flags, a preexisting absent ACK-loss flag, durable DPAPI baseline creation before mutation, drift rejection, pending-baseline restore, unrelated secret preservation, and exact value/presence verification. `git diff --check` PASS. |
| Live check | Read-only Management API query against LAB `uttzuegoegquowakyfoh`: no encrypted baseline exists; all five activation gates are present but effectively closed under deployed exact-`1` checks; both initializer and checkpoint timestamp pairs are unparseable; aggregate window is `INVALID_OR_INCOMPLETE`. No remote writes occurred. With no prior baseline, whether these names originated from a previous attempt or permanent configuration is not provable; the next authorized window can safely adopt the exact current allowlisted state as its baseline before changing anything. |
| Files | `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1`, `scripts/stage7-r5/Invoke-Controlled-LabR5Window.ps1`, `tests/r5-management-window-safety.test.ps1`, `docs/R5-AUTONOMOUS-EXECUTION-LOG.md`. |
| Status | Safe exact-state baseline and restoration implemented and locally verified. No remote mutation/window/generation performed. The first real window still requires the manager's interactive owner/confirmation inputs and teacher A's authenticated probe. |


### 2026-12-06 — Recuperación R5 LAB: huellas SHA-256, no valores originales

- Seleccionada la sesión Windows Sanchez O. Verificación remota GET únicamente en Supabase LAB. El intento en el entorno restringido falló por resolución; la consulta autorizada confirmó RESTORE_PENDING y un respaldo DPAPI del proyecto válido, fechado 06:39:28 UTC. No se divulgó ningún valor ni huella.
- Diagnóstico confirmado en las 13 variables autorizadas: la respuesta remota contiene la SHA-256 de la cadena guardada en la entrada DPAPI. El respaldo contiene huellas, no originales reproducibles. Cuatro huellas del respaldo coinciden con SHA-256 de la bandera activada; la quinta con la bandera cerrada. Las cinco huellas remotas no corresponden a SHA-256 de la bandera activada. Esto verifica que el valor efectivo de las cinco no es la cadena de activación, pero no certifica que el estado original se recuperó. El lector antiguo comparaba la huella con un literal y trataba las fechas digeridas como fechas en claro.
- Causa del fallo: se reenviaron huellas como valores en una restauración previa; la API volvió a calcular la huella. Repetir RestorePending no puede reparar el estado. El código compara después de releer; esta discrepancia se reprodujo con la lectura real, no se atribuyó a red ni a DPAPI.
- Cambio local: Invoke-R5ManagementWindow.ps1 rechaza las huellas de compuertas en las rutas RestorePending y OpenWindow antes de escribir o descartar el respaldo. Se conservó el original con sufijo .before-digest-guard-20261206.bak. Cuatro pruebas dirigidas de PowerShell 5.1 pasaron, incluida la prueba de restauración que no llega a comparar, mutar ni borrar. No se modificó producción, Supabase LAB, el respaldo DPAPI ni el run. No se abrió ninguna ventana ni se generó un checkpoint.
- Estado: contenido original de las 13 variables no recuperado. Antes de escribir, localizar una fuente autorizada anterior a la ventana que contenga la presencia y valores reales; verificar los candidatos contra huellas históricas cuando existan. Si no existe, definir y confirmar una nueva configuración cerrada de LAB en vez de afirmar que es una restauración exacta. Verificar por SHA-256 al releer y nunca reutilizar como valores los campos de la respuesta de listado.

### 2026-12-06 — Sesion local reabierta despues del reinicio

- PowerShell abierto en el repositorio. Perfil persistente LAB cargado sin volver a pedir credenciales; existen el archivo DPAPI de administracion y el respaldo de recuperacion.
- Servidor LAB 127.0.0.1:62047 reiniciado y /health devolvio HTTP 200. No se abrio ventana remota R5 ni se repitio RestorePending. Puerto 3000 sin intervenir.
- Abierto en Codex el hilo existente Continúa los últimos fixes; su ultimo turno R5 ya estaba completado. No se inicio otro turno ni se reenviaron comandos antiguos.

### 2026-12-06 - Nueva base cerrada verificada en Supabase LAB

- Se revisaron candidatos locales en el repositorio y el perfil LAB; no se identifico una copia previa verificable con los valores originales. Al iniciar no se detecto un arnes activo. El GET real confirmo que las 13 entradas seguian correspondiendo al estado de doble huella documentado.
- En el proyecto LAB uttzuegoegquowakyfoh se envio un unico POST limitado a las cinco compuertas de inicializacion, release, worker canonico, checkpoint y prueba de perdida de ACK, todas con valor literal 0. No se usaron las huellas como entradas.
- El GET posterior verifico 5 de 5 huellas SHA-256 del valor 0. Todas las demas entradas publicadas por la API permanecieron iguales, incluido el resto de la configuracion R5. La huella local del archivo DPAPI fue identica antes y despues. No se eliminaron variables ni datos, no se abrio ninguna ventana, y no se toco produccion. No se muestran valores protegidos.
- Esto establece una base cerrada, no una restauracion exacta. El archivo DPAPI anterior se retiene como evidencia y no debe usarse para restaurar. Antes de reabrir R5, el administrador debe separar huellas de valores, reconstruir los parametros temporales desde el perfil autorizado y verificar el probe autenticado sin generar un plan nuevo.

### 2026-12-08 — Restaurador DPAPI: respaldo de huellas no equivale a respaldo de secretos

- Incidencia: `-RestorePending` terminaba en `R5_MGMT_REMOTE_DIGEST_NOT_A_RESTORABLE_VALUE` aunque el reporte presentaba las compuertas como `PRESENT_CLOSED`.
- Causa confirmada en el flujo local: `Get-R5RemoteSecrets` obtiene `value` del endpoint de listado de Management API y `Save-R5RemoteBaseline` los copia literalmente al JSON `MULTIPLAN_R5_REMOTE_BASELINE_V1` antes de cifrarlo con DPAPI. La evidencia remota de solo lectura ya registrada el 2026-12-06 determinó que esos `value` eran huellas SHA-256, no los secretos originales. El error REMOTE aparecía primero porque el guard examinaba el estado actual como si fuera fuente de escritura; quitarlo solo habría reenviado huellas y cambiado los secretos efectivos.
- Corrección: el inspector clasifica esos respaldos como `RESTORE_BLOCKED_HASH_ONLY`; el restaurador bloquea el respaldo hash-only antes de escribir y lo conserva. Reconoce conservadoramente la huella de la compuerta literal `1`; antes de cualquier escritura requiere las cinco compuertas cerradas y ambos pares temporales `ABSENT` o `EXPIRED`. Fechas no parseables/incompletas bloquean como no verificables. Si se dispone de valores literales exactos, la restauración compara presencia y valores tras escribir y conserva el archivo DPAPI.
- Regresiones PowerShell 5.1: restauración exacta idempotente; respaldo hash-only conservado sin GET/POST/DELETE; compuerta abierta, ventana activa y ventana no verificable sin escrituras; la huella de `1` no se reporta cerrada; se conserva el alcance allowlist.
- Resultado local: `tests/r5-management-window-safety.test.ps1` **64/64 PASS** bajo Windows PowerShell 5.1 con identidad Windows normal. La ejecución en sandbox falló antes de los casos en la comprobación ACL (`R5_MGMT_BACKUP_ACL_REJECTED`); la repetición bajo la identidad Windows normal pasó. Esta intervención no hizo llamadas reales a Supabase ni escrituras remotas.
- Estado: la evidencia histórica indica que el respaldo DPAPI existente contiene hashes y no permite recuperar la línea base original. No se afirma restauración remota ni comparación de valores actuales con originales. Se requiere una fuente autorizada anterior que contenga los valores literales exactos; una huella no se puede invertir. No se abrió ventana ni se generó planeación.

### 2026-12-08 — Reconciliación de solo lectura de la línea base R5 LAB

- Consulta ejecutada por el administrador protegido contra el proyecto fijado `uttzuegoegquowakyfoh`; solo se usó GET. Salida: `R5_REMOTE_WRITES=NONE`. No se consultó ni modificó producción.
- Estado remoto: las cinco compuertas enumeradas están `PRESENT_CLOSED`. Para las cuatro compuertas de inicialización, release, canonical y checkpoint, la huella histórica corresponde a estado abierto y la actual a estado cerrado. La compuerta ACK-loss coincide con la huella histórica cerrada. No se reactivó ninguna.
- Las variables `MULTIPLAN_PLAN_RUN_TEST_USER_ID`, `MULTIPLAN_PLAN_RUN_TEST_RUN_ID`, `MULTIPLAN_PLAN_RUN_TEST_STARTS_AT`, `MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT`, `MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT`, `MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT`, `MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON` y `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION` tienen actualmente como contenido efectivo una cadena que coincide, por SHA-256, con la huella guardada en el respaldo; no son los valores originales recuperados. No se intentó invertir esas huellas.
- Fuente exacta recuperable: `MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON` coincide con el valor del perfil local `lab-profile.json`. La búsqueda limitada a documentación y artefactos R5 no encontró valores candidatos exactos para las identidades/fechas temporales ni para `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION`; el checkout actual tampoco coincide con la huella histórica de esta última. Ningún valor se mostró en la salida.
- Las fechas de ventana de inicializador y checkpoint resultan `UNPARSEABLE`; por ello no se certifica su ausencia ni expiración a partir de esta lectura. Las compuertas cerradas impiden inferir una autorización operativa, pero la ventana queda no verificable y el arnés debe seguir bloqueado.
- Acción segura: conservar intacto el DPAPI original y mantener cerradas las cinco compuertas. No restaurar hashes, no sobrescribir las variables temporales desconocidas y no abrir ventana. `MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON` puede restaurarse exactamente desde el perfil local, pero requiere autorización explícita de escritura remota. Para volver a probar, las seis variables de identidad/ventana deben recibir una nueva línea base temporal aprobada y verificable; el código de versión debe obtenerse de una fuente de release confiable o definirse como nueva configuración, no derivarse de la huella.
- Regresión local: pruebas PowerShell 5.1 del administrador **69/69 PASS** con datos sintéticos; `git diff --check` PASS después de esta anotación. La consulta real no hizo escrituras. No se abrió ventana ni se ejecutó generación.
- Estado: reconciliación de nombres/huellas y compuertas completada; respaldo original no restaurable exactamente. Para dejar una línea base coherente que permita retomar checkpoints se necesita autorización separada para modificar las variables concretas indicadas, después de acordar su valor autorizado y verificar la ventana cerrada.

### 2026-12-09 — Reconciliación LAB preparada, sin escrituras remotas

- Implementación local en `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1`: modos `-PrepareReconciliation` y `-ApplyReconciliation`. La preparación valida `project_ref` y host de `lab-profile.json`, valida JSON de versiones contra la huella histórica, exige las cinco compuertas en el estado cerrado literal verificable y comprueba que los seis valores temporales actuales sean exactamente los estados digest-replay documentados. El apply requiere `-AuthorizeRemoteReconciliation` y `ShouldProcess`/confirmación interactiva; queda fijado al proyecto LAB.
- Antes de cualquier mutación, el apply crea y relee un archivo DPAPI separado `reconciliation-fingerprints-<UTC>-<GUID>.dpapi`, con ACL de usuario/SYSTEM. El formato guarda presencia, estado derivado y SHA-256 de cada valor devuelto por la lista de Management API para los nombres permitidos y los demás nombres remotos. Está marcado `NON_RESTORABLE`; no contiene valores de secretos ni puede usarse para restaurar. La ruta se verifica antes de continuar.
- Si se autoriza el apply en otro turno, la única operación preparada es restaurar exactamente `MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON` desde el perfil LAB y eliminar solo los seis nombres temporales acordados. Hace GET previo, POST exacto, DELETE allowlisted y GET de verificación; comprueba ausencia de los seis, cinco compuertas cerradas, y que todas las huellas/presencias fuera de ese conjunto (incluido `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION`) no cambien. No abre ventana ni genera. No se implementó valor nuevo para code version.
- El detector local de procesos inicialmente contó el PowerShell padre del propio comando como una segunda ventana. Se corrigió excluyendo únicamente el PID del proceso actual y su cadena de ancestros, y manteniendo bloqueo de cualquier proceso independiente del arnés/prueba. No se emiten líneas de comandos.
- Pruebas dirigidas Windows PowerShell 5.1: **81/81 PASS** con transporte y datos sintéticos. Cubren rechazo sin autorización, preflight GET-only, snapshot DPAPI no restaurable, preservación de huellas de nombres no permitidos, orden GET→snapshot→POST→DELETE→GET, verificación de cambios exactos, gates cerrados, ventana no abierta y detección de procesos independientes. No constituyen aceptación remota de la operación de escritura.
- Preflight real `-PrepareReconciliation`: `R5_RECONCILIATION_PREPARED=PASS`, proyecto LAB; perfil LAB coincide; cinco compuertas cerradas; ACK-loss cerrado; no se detectó proceso local R5 independiente. Ventana inicializador y checkpoint permanecen `UNPARSEABLE`, con admisión efectivamente cerrada por las compuertas. Archivo DPAPI de evidencia creado y luego comprobado bajo Sanchez O: 22,476 bytes, propietario igual al usuario actual, ACL protegida. Nombre: `reconciliation-fingerprints-20261209-022737-184Z-bea20c1c82784f38be49e423b3424ff7.dpapi`. El resultado confirma `R5_RECONCILIATION_REMOTE_WRITES=NONE`.
- Ejecución autorizada de `-ApplyReconciliation`: el primer lanzamiento con `-Confirm:$false` se detuvo en binding de Windows PowerShell 5.1, antes de iniciar el script. El lanzamiento interactivo recibió confirmación para la operación exacta, pero encontró un proceso PowerShell R5 pendiente en la comprobación de CIM. Se rechazaron los prompts no relacionados de alias CIM; la invocación se canceló antes de snapshot o escrituras. El proceso fue identificado en memoria como la invocación R5 interrumpida de este turno y solo ese PID se detuvo. Sin otras ventanas/pruebas locales detectadas, se ejecutó de nuevo el apply autorizado.
- Resultado remoto del apply: `R5_RECONCILIATION_APPLY=PASS`; el POST restauró `MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON` desde el perfil exacto y el DELETE retiró exclusivamente los seis nombres temporales autorizados. El GET posterior verificó versiones igual al perfil y a la huella de baseline; los seis temporales ya no aparecen; las cinco compuertas permanecen cerradas; todas las demás variables, incluida `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION`, conservan presencia y huellas anteriores. No se abrió ventana ni hubo generación.
- Verificación independiente final de solo lectura: initializer y checkpoint `ABSENT`; cinco compuertas `PRESENT_CLOSED`; ACK-loss coincide con la línea base cerrada; `VERSIONS_JSON` coincide con baseline y `lab-profile.json`; los seis nombres son `MISSING_CURRENT`; `CANONICAL_CODE_VERSION` continúa con el estado digest-replay previo, sin modificarlo. La consulta informó `R5_REMOTE_WRITES=NONE`.
- Snapshot DPAPI previo a escrituras retenido y verificado bajo Sanchez O: `reconciliation-fingerprints-20261209-025448-563Z-5f2a4d5e33b64922b0cdab3aa2650576.dpapi`, 22,476 bytes, propietario usuario actual y ACL protegida. El snapshot anterior de preparación también permanece intacto. Ninguno contiene valores restaurables.
- Sin cambios en producción ni otras variables/configuraciones/datos. El respaldo DPAPI original permanece intacto.

### 2026-12-08 (hora de Ciudad de México) — Nueva línea base canónica y preparación local

- Una consulta de solo lectura a LAB devolvió cero contextos canónicos, intentos, checkpoints y reservas de proveedor. El run autorizado sigue `GENERATING`, sin progreso durable de R5. El ejecutable del listener reprodujo la candidata con Node 24.19.0.
- `Invoke-R5ManagementWindow.ps1 -EstablishCanonicalBaseline` verifica el listener LAB, el estado del respaldo histórico, la ausencia de dependencias con visibilidad completa, las cinco compuertas cerradas y las seis variables temporales ausentes. Conserva evidencia DPAPI antes de la escritura. Tras un único POST, compara la huella esperada y el inventario restante. Solo después mueve el respaldo histórico intacto a `management-window-baseline-historical.dpapi` para retirar el pendiente administrativo. Ante una respuesta ambigua el siguiente intento empieza con GET y omite la escritura si la huella ya coincide.
- El administrador real confirmó las precondiciones de secretos y guardó evidencia cifrada. Las rutas `database/query/read-only` y `database/query` con `read_only: true` rechazaron el permiso del token DPAPI. El resultado fue `R5_BASELINE_DATABASE_READ_PERMISSION_REQUIRED`, antes del POST de secretos. El respaldo original sigue pendiente y `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION` aún no se ha establecido. La última evidencia de este turno fue `reconciliation-fingerprints-20261209-045906-469Z-f711af67aaf1497a97c3d3b740810e33.dpapi` (hora UTC en el nombre).
- La ventana administrada conserva `VERSIONS_JSON` y `CANONICAL_CODE_VERSION` como configuración fija. El diario DPAPI guarda las huellas de los temporales autorizados. El cierre comprueba que le pertenecen, apaga las compuertas, verifica el cierre antes de eliminar esos nombres y archiva la evidencia. `-RestorePending` retoma un diario interrumpido. Los registros históricos ambiguos se rechazan como fuente de valores para POST.
- `Start-Multiplan-LAB.ps1 -RestartForR5 -NoBrowser` cargó el perfil persistente y autenticó el usuario checkpoint con TLS. Reinició exclusivamente el listener LAB `127.0.0.1:62047`. Los endpoints locales de inicialización y probe devolvieron HTTP 401 con sus códigos esperados ante solicitudes sin sesión y no hicieron llamadas remotas. La ventana remota permaneció cerrada.
- Windows PowerShell 5.1: `r5-canonical-baseline.test.ps1` 11/11 y `r5-management-api-transport.test.ps1` 9/9 con respuestas sintéticas. Las suites anteriores de seguridad y arnés se detuvieron en el entorno aislado por ACL de DPAPI y falta de una CLI 3.4.0 visible, respectivamente. No hubo prueba remota de ventana ni checkpoint.

### 2026-12-08 (hora de Ciudad de México) — Línea base canónica aplicada con credenciales separadas

- Los archivos DPAPI existentes permitieron verificar los dos permisos por separado. `supabase-management.dpapi` se usó como ADMIN únicamente para la consulta fija de PostgreSQL de solo lectura. `supabase-management.dpapi.backup-20261208-231255` se usó como WRITE para leer secretos y actualizar exclusivamente `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION` en LAB. Las credenciales se cargaron en memoria y los archivos originales se conservaron intactos. La asignación local `management-credential-routing.dpapi` conserva los nombres de archivo y el proyecto, sin contener valores de tokens.
- La nueva línea base se estableció con la huella autorizada `409ecb3f874eaa6e5aea8154cd6c364fda1fc51c21e4db932f5bc31dab15041b`. El POST se hizo tras verificar las dependencias y volver a leer las compuertas. El GET posterior verificó la huella remota y el inventario de las demás variables. Evidencia DPAPI anterior al POST: `reconciliation-fingerprints-20261209-052204-823Z-c8dcf89296824d9ea1c9e11491562ec3.dpapi`.
- La verificación independiente de solo lectura confirmó la huella remota, las cinco compuertas cerradas, los seis temporales ausentes y el respaldo histórico legible bajo `management-window-baseline-historical.dpapi`. No quedó un diario ni una restauración administrativa pendiente. La verificación no abrió una ventana ni inició una generación.
- Windows PowerShell 5.1 con respuestas sintéticas: transporte 14/14, línea base y cierre 11/11. Se comprobó que una credencial faltante no provoca el uso de la otra y que ADMIN solo puede enviarse al contrato de consulta de solo lectura.

### 2026-12-08 (hora de Ciudad de México) — Preparación de la primera pausa funcional

- Se recargó únicamente el listener LAB `127.0.0.1:62047`. El perfil DPAPI y PostgreSQL checkpoint con TLS pasaron. Las rutas locales de inicialización y probe rechazaron la solicitud sin sesión antes de contactar Supabase. El cálculo de `localReviewCodeVersion()` sigue coincidiendo con la línea base con Node 24.19.0.
- El probe usa la sesión docente a través de la interfaz y publica confirmación solo al recibir las tres respuestas esperadas del contrato. El archivo de confirmación ahora vincula el UUID y los dos límites de tiempo, para que un comprobante viejo nunca autorice una ventana posterior para el mismo run. Los rechazos transitorios de compuertas reciben hasta tres intentos de probe. Los rechazos de identidad no se reintentan.
- El administrador ofrece `-OpenWindow -PauseAfterFirstStage` para una ventana nueva de ocho minutos y ACK-loss apagado. El servidor interrumpe la ejecución de prueba después de confirmar una etapa válida en almacenamiento. La reanudación comprueba la etapa recuperada y evita volver a interrumpirse en ese punto. El diario de cierre limita las escrituras de compuertas al literal `0` y retira solo los temporales de la ventana confirmada. Las huellas del diario se usan exclusivamente para comparar.
- El historial indica que el run anterior `0af9aeeb-9a8b-4b78-b7a6-b8b4deca8f27` carece de checkpoint y no se utilizará como caso de reanudación. La próxima ejecución debe usar un UUID nuevo. Se verificará el checkpoint de la primera etapa en PostgreSQL antes de reanudar ese mismo UUID desde «Mis planeaciones», y se comprobarán el snapshot final y la exportación Word. La apertura y generación requieren autorización para esta prueba concreta.
- Pasaron 28/28 pruebas dirigidas de runtime, UI y probe, 13/13 de línea base, cierre y comprobante de ventana en PowerShell 5.1, `npm test` y `npm run check:v0124`. El soporte de loopback de las dos pruebas HTTP requirió ejecutar fuera del sandbox. No se ejecutó el probe autenticado contra LAB ni se abrió una ventana en esta intervención.

### 2026-12-09 — Cierre recuperado y rechazo HMAC reproducido

- Se recuperó el diario DPAPI de la ventana anterior mediante `-RestorePending`. La lectura real de LAB pasó de cuatro compuertas abiertas a cinco cerradas. Los seis temporales quedaron ausentes. ADMIN conservó lectura de PostgreSQL y el mismo WRITE pudo cerrar las compuertas. El cierre del administrador reintenta hasta tres veces los GET que fallen por DNS o transporte transitorio. El diario archiva evidencia y las escrituras de cierre solo contienen los valores previstos.
- La solicitud de las 06:37:42.969 UTC creó el run `5b9eb714-2dc6-46b4-95bb-a3095faba763`, del mismo docente que la ejecución previa. PostgreSQL confirmó `GENERATING`, sin contexto canónico, intentos ni checkpoints. Se conservó ese UUID y se intentó solo la lectura firmada de la ejecución existente durante una ventana de ocho minutos, con ACK-loss apagado. El probe real entregó `LAB_COORDINATOR_AUTH_REQUIRED`. El administrador cerró esa ventana y la lectura independiente confirmó cinco compuertas cerradas, seis temporales ausentes y ningún diario pendiente.
- Las huellas de las cuatro credenciales DPAPI R5 comparadas coinciden exactamente con LAB. El verificador desplegado de coordinador coincidía con el código local antes del parche. Este exigía que `Request.url` conservara el prefijo público `/functions/v1`; la ruta corta del runtime reproducía el rechazo aunque la firma y el cuerpo fueran válidos. El candidato acepta solo las dos representaciones exactas de cada worker, mantiene el texto firmado y diagnostica por código la ruta, encabezados, vigencia y firma. Falta confirmar el comportamiento con un despliegue LAB del candidato.
- Se recuperó `recommend-methodology-v1` de LAB en la versión que devolvió la API, `ACTIVE` v41 con JWT. `index.ts` y `model-response.mjs` se sincronizaron con el contenido desplegado, incluido `gemini-3.5-flash-lite`; las demás fuentes ya coincidían. Se conservó una copia del entrypoint local anterior en `artifacts/`. No se desplegó el recomendador.
- Los candidatos bajo `artifacts/r5-lab-edge-auth-candidate-20261209/` conservan las fuentes remotas completas de rollback (worker v53 y harness v55) y solo sustituyen el helper firmado y su adaptador por función. Los hashes de archivos se verificaron. Pasaron 36 pruebas dirigidas de aplicación, 11 de firmas y transporte, la prueba de manifiestos, `npm test`, `npm run check:v0124` y `deno check` de las tres funciones. Word y checkpoint con datos reales siguen pendientes.

### 2026-12-09 (continuación por Antigravity) — Desbloqueo completo de infraestructura R5, persistencia real de checkpoints, pausa/reanudación real y diagnóstico de `PDA_COMPONENT_OFFSETS_V1`

- **Respaldo previo y línea base preservada:** antes de editar se creó respaldo completo del árbol no confirmado de Codex en `artifacts/r5-backup-before-antigravity-20261209/` (sin credenciales ni DPAPI). No se modificó ningún archivo dentro de `shadow/`, conservando `localReviewCodeVersion() === 409ecb3f874eaa6e5aea8154cd6c364fda1fc51c21e4db932f5bc31dab15041b` (`CODE_VERSION_MATCH=true`). Producción (`dvcrwzxznuqongutnifn`) y puerto `3000` no fueron tocados.
- **Resolución de `R5_WINDOW_SIGNED_CANONICAL_REJECTED` (HTTP 503) y `R5_PRIVATE_BUNDLE_HTTP_REJECTED` (HTTP 403):**
  1. Se agregó la CA pública de Supabase en `supabase/functions/_shared/supabase-root-ca-2021.mjs` (`rejectUnauthorized: true`, `servername`, `minVersion: 'TLSv1.2'`) en los `v18-primitives.mjs` del worker canónico y del checkpoint harness (causa original: `SELF_SIGNED_CERT_IN_CHAIN` al conectar al pooler `aws-1-us-east-1.pooler.supabase.com:5432`).
  2. Se corrigió la traducción de SQLSTATE `42501`/`P0001` en `worker-core.mjs` y `checkpoint-core.mjs`, el `read_bundle` cuando aún no existe contexto/intento (retorna `404 RECOVERY_ATTEMPT_NOT_FOUND` tras verificar propiedad viva), los casts `::integer` y columnas `can_put`/`can_read_context`/`can_read_bundle` en `checkpoint-harness/v18-primitives.mjs`, y la ruta corta de `verifyR5ShadowCoordinatorRequest` en `supabase/functions/_shared/r5-coordinator-auth.mjs`.
  3. Despliegues en LAB `uttzuegoegquowakyfoh` (todos `ACTIVE`, `verify_jwt=true`): `multiplan-stage7-worker-canonical-r5-lab` v88, `multiplan-stage7-checkpoint-harness-r5-lab` v72 y `plan-project-blueprint-v1-shadow` v62.
  4. Migración SQL aplicada por rol puente efímero PG17 (`r5_read_canonical_context_uninitialized_bridge_fix`, respaldo previo en `artifacts/r5-lab-edge-tls-and-pg-candidate-20261209/rollback-read-canonical-context-before-20261209.sql`): `multiplan_recovery_isolated.read_canonical_context` retorna `null` únicamente cuando el propietario vivo aún no tiene `run_bindings`, conservando propietario, `SECURITY DEFINER`, `search_path`, ACLs y rechazo `42501` entre docentes.
  5. Sincronización exclusiva del secreto LAB `MULTIPLAN_STAGE7_CHECKPOINT_DB_URL` con la URL verificada del perfil DPAPI (`OTHER_CHANGED=0`, evidencia solo de huellas en `artifacts/r5-lab-edge-tls-and-pg-candidate-20261209/checkpoint-db-url-sync-evidence-20261209.json`), resolviendo `R5_PRIVATE_CHECKPOINT_REJECTED`.
- **Correcciones del coordinador local y la UI (sin modificar `shadow/`):**
  - `lib/consolidation-r1/r5-checkpoint-postgres-transport.mjs`: validación de `session_user === 'multiplan_stage7_checkpoint_login'` (el pooler omite sufijo de tenant), desempaquetado de `row.json_build_object.lab_result`, `connect_timeout: 20`, `idle_timeout: 30` y lista completa de códigos `P0001` para diagnóstico.
  - `lib/v0124/certified-runtime.mjs`: enlace de `blueprintOptions` dentro de `drivers.blueprintRunner` (conserva `execution_options_hash`), paso de token/identidad verificados al transporte split-critical, limpieza del `input_hash` reconciliado antes de `compileAuthoring`, preservación del ciclo de 4 focos `REVIEW` y `blueprintEvidenceStore`, y relanzamiento de `PROVIDER_UNAVAILABLE` para evitar que un `503` selle la etapa como `COMPLETED + INCOMPLETE`.
  - `lib/consolidation-r1/r5-initialization-runtime.mjs`: `leaseSeconds: 300`, `acquireWaitMs: 5000`, `readDurableResult` con soporte para `sessiongraph-*` y verificación criptográfica de `part: 'request'` en familias cuyo esquema omite `output.input_hash`, diagnóstico seguro `R5_RESUME_DIAGNOSTIC`, y detección de etapas `COMPLETED + INCOMPLETE` como `INTEGRITY_BLOCKED` en `readRecoverySummary`.
  - `scripts/stage7-r5/start-lab-isolated.ps1`: habilitación de `MULTIPLAN_CERTIFIED_R2_ENABLED=1` y `MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED=1` únicamente bajo `-EnableR5ForAuthorizedLabTest`.
  - `lib/consolidation-r1/server.mjs` y `lib/v0124/history-fidelity.mjs`: `server.requestTimeout = 900_000` (evita corte a 300 s de Node en ejecuciones multi-etapa) y timeouts de persistencia/readback de snapshot de `25 s` / `20 s`.
  - `lib/consolidation-r1/ui/history-ui.mjs`, `v084c-ui.mjs`, `result-guard-ui.mjs`: diferenciación clara entre pausa controlada `R5_ACCEPTANCE_CHECKPOINT_PAUSED`, `R5_RECOVERY_PENDING_EVIDENCE`, `R5_RECOVERY_LEASE_BUSY`, `LAB_EVIDENCE_BLOCKED` y errores reales; fijación síncrona de `state.canonicalPlanHash` al abrir una planeación del historial.
- **Pruebas autónomas:** `39/39` pruebas dirigidas R5/reconciliación/ciclo HTTP completo (`NEW pause -> RESUME -> persist-final-plan-snapshot-v1 -> history -> valid DOCX PK\x03\x04`), `36/36` `npm test` (+ fidelidad y DOCX), `npm run check:v0124` y `deno check` de las 3 Edge Functions en PASS. Verificación UTF-8 directa contra LAB confirmó `persist-final-plan-snapshot-v1` v99 (`ACTIVE`, `verify_jwt=true`) y coincidencia exacta de `planRunRequestHash` (`engine_match=true`, `retrieval_match=true`, `request_hash_match=true`).
- **Resultados funcionales reales en Supabase-LAB (`uttzuegoegquowakyfoh`):**
  - Run `5b9eb714-2dc6-46b4-95bb-a3095faba763` (`attempt_id` `07d7fe36-03ef-55d8-ab04-aa2300b3bc97`): alcanzó 25 checkpoints reales (`PROJECT_COMPOSITION=VALID`, reconciliación real en 4 ms de `b8179c85...` tras `STALE_RECOVERY_LEASE`, `REVIEW GLOBAL` y `REVIEW PDA` HTTP 200). Antes del parche de `PROVIDER_UNAVAILABLE`, un HTTP 503 transitorio de Gemini en `REVIEW STAGES` selló la revisión 25 como `PROJECT_BLUEPRINT COMPLETED/INCOMPLETE` (inmutable por `IMMUTABLE_STAGE_RESULT`; conservado sin borrado).
  - Run `fa2d309a-3f9b-425d-897d-0ddf41469d64` (`attempt_id` `30b4092b-95a0-5f59-9c53-eb12bb63b2bf`): validó de punta a punta la infraestructura R5 real con **42 checkpoints durables en PostgreSQL LAB** y **11 llamadas reales consecutivas a Gemini (todas HTTP 200, cero errores de TLS, JWT, firma, lease, transporte o timeout)**:
    1. Inicialización `NEW` HTTP 201 + contexto canónico + Etapa 1 `PROJECT_COMPOSITION` (`VALID`, rev 8) + pausa controlada real (`R5_ACCEPTANCE_CHECKPOINT_PAUSED`). Nota operativa: con `leaseSeconds: 300` y `leaseMode: 'reacquire'` (sin RPC `release`), al reanudar inmediatamente tras la pausa hay que esperar a que venza el lease o reducir el lease solo en la pasada inicial de pausa.
    2. Reanudación real desde «Mis planeaciones» reutilizando `PROJECT_COMPOSITION` sin reenviar a Gemini, ejecutando `PROJECT_BLUEPRINT` rev 1 (`GENERATE` + 4 `REVIEW`) y rev 2 (`REPAIR` + 4 `REVIEW`) hasta revisión 42.
    3. **Bloqueo restante (pedagógico/modelo dentro de `shadow/`, fuera de infraestructura R5):** en `fa2d309a...` rev 42 pasaron **todos los gates deterministas** (`non_pass_det=null`) y **10/12 gates semánticos** (`BPS-001..003`, `BPS-006..012`, incluido `BPS-007` con `stage_checks_count=5`), y el propio revisor calificó `bps004=PASS, bps005=PASS` para ambos PDA (`F5-ENS-5-053` y `F5-ENS-5-054`). Sin embargo, `shadow/project-blueprint-v1/semantic-evidence.mjs` (`PDA_COMPONENT_OFFSETS_V1`) marcó `BPS-004` y `BPS-005` como `NOT_EVALUABLE` porque `gemini-3.5-flash-lite` falló al contar índices UTF-16 exactos (`F5-ENS-5-053`: devolvió fin `265` vs longitud real `319`; `F5-ENS-5-054`: devolvió fin `240` vs longitud real `283`). Al estar dentro de `shadow/project-blueprint-v1/`, cualquier ajuste de ese contrato cambia `localReviewCodeVersion()` y requiere actualización explícita de la línea base `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION`.
- **Cierre remoto verificado (`Invoke-R5ManagementWindow.ps1 -InspectExistingState`):** las 5 compuertas confirmadas en `PRESENT_CLOSED`, ventanas `INITIALIZER_WINDOW`, `CHECKPOINT_WINDOW` y `TEST_WINDOW` en `ABSENT`, `BASELINE_STATE=NO_BASELINE` y sin diario DPAPI pendiente. La generación completa hasta `SESSION_AUTHORING` → `SESSION_CRITICAL_REVIEW` → snapshot final y descarga de `.docx` real en LAB queda condicionada únicamente a la decisión sobre el contrato de offsets UTF-16 `PDA_COMPONENT_OFFSETS_V1` (o probar con un PDA más corto que el modelo logre indexar).

### 2026-12-12 (continuación por Antigravity) — Cierre seguro, clasificación forense de los 9 runs en LAB y validación integral aislada de 11 puntos de R5 con proveedor simulado

- **Cambio de estrategia y estado seguro verificado (sin nuevas ventanas ni llamadas a Gemini):**
  - Siguiendo la directriz de separar la validación de infraestructura R5 de los problemas estructurales del motor pedagógico (`BPS-004`/`BPS-005`/`BPD-019`, que Codex aborda en paralelo), se detuvo la apertura de ventanas R5 y las generaciones reales con Gemini.
  - **Cierre remoto verificado (`Invoke-R5ManagementWindow.ps1 -InspectExistingState`):** `R5_EXISTING_STATE_TARGET=uttzuegoegquowakyfoh`, `R5_BASELINE_STATE=NO_BASELINE`, `R5_INITIALIZER_WINDOW_STATE=ABSENT`, `R5_CHECKPOINT_WINDOW_STATE=ABSENT`, `R5_TEST_WINDOW_STATE=ABSENT`, y las **5 compuertas confirmadas en `PRESENT_CLOSED`**. Un diario DPAPI pendiente previo tras suspensión del equipo fue restaurado y verificado limpiamente (`RESTORED_VERIFIED`).
  - **Servidor LAB local (`127.0.0.1:62047`):** detenido limpiamente (`Start-Multiplan-LAB.ps1 -Stop` -> `R5_LAB_SERVER=ALREADY_STOPPED`). Puerto `3000` y producción (`dvcrwzxznuqongutnifn`) intactos.
  - **Preservación total en PostgreSQL LAB:** consulta de solo lectura confirmó **0 leases activos** (`lease_active=false` en los 9 intentos) y conservación íntegra de todos los `plan_runs`, `canonical_contexts`, `attempts`, `checkpoints` y `provider_operations` sin borrados.

- **Mejoras técnicas aplicadas antes del pivote (desplegadas solo en LAB cuando aplica):**
  - `supabase/functions/plan-project-blueprint-v1-shadow/handler.mjs` (desplegada como **v130**, `ACTIVE`, `verify_jwt=true`): reintento acotado dentro del mismo `request_id` únicamente ante errores explícitos pre-inferencia de Gemini (`503 UNAVAILABLE` / `429 RESOURCE_EXHAUSTED` con cero candidatos); nunca reintenta `500`/`502`/`504`, errores de red ni respuestas con candidatos. Cubierto por 3 pruebas nuevas en `tests/stage7-r5-shadow-security.test.mjs`.
  - `shadow/project-blueprint-v1/{provider.mjs,semantic-evidence.mjs,grade-contribution-contract.mjs,authoring-proposal.mjs}` y `shadow/pipeline-v1/session-provider-split-critical.mjs`: eliminación del `operation_quote.enum` largo en `REVIEW STAGES` (que causó HTTP 400 FSA state overflow en Gemini en el run `4db319da`), acotamiento a 400 caracteres en `FUNCTIONAL` y verificación determinista UTF-16 basada en citas literales (`PDA_COMPONENT_QUOTES_V1`) manteniendo cobertura completa del PDA y controles locales estrictos. Línea base local y remota LAB sincronizada: `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f`.
  - `lib/consolidation-r1/r5-initialization-runtime.mjs`: `leaseSeconds: 90`, `acquireWaitMs: 10000`.
  - `lib/consolidation-r1/server.mjs`: soporte simétrico opcional de `readRecoverySummary` inyectable en `createConsolidatedServer` (`readRecoverySummary ?? r5InitializationDependencies?.readRecoverySummary`) sin cambiar el comportamiento de runtime en LAB/producción.

- **Clasificación forense con evidencia de los 9 runs históricos en PostgreSQL LAB (`uttzuegoegquowakyfoh`):**
  - **Hallazgo central:** **0 de los 9 runs fallaron por un defecto real de recuperación/persistencia R5** tras las correcciones de infraestructura. En los 8 runs que superaron la Etapa 1 (`PROJECT_COMPOSITION`), la inicialización, el contexto canónico, los checkpoints durables, la pausa tras Etapa 1, la recuperación con el mismo `run_id` desde «Mis planeaciones» y la reutilización de la Etapa 1 funcionaron correctamente (hasta rev 42).
  - Tabla de evidencia:
    1. `5b9eb714-2dc6-46b4-95bb-a3095faba763` (rev 25, `code_ver 409ecb3f874e`): **Fallo del proveedor (Gemini 503 `PROVIDER_UNAVAILABLE`)** en `REVIEW STAGES` + defecto previo ya corregido en `blueprintRunner` que sellaba `INCOMPLETE`. Recuperación R5 previa correcta.
    2. `fa2d309a-3f9b-425d-897d-0ddf41469d64` (rev 42, `code_ver 409ecb3f874e`, 11/11 HTTP 200): **Rechazo pedagógico posterior a recuperación correcta** — `BPS-004`/`BPS-005` `NOT_EVALUABLE` por error de conteo UTF-16 del modelo (`265/319`, `240/283`).
    3. `73945655-0878-45c5-8ec7-9002e36fe77e` (rev 7, `code_ver 9082a2379283`): **Fallo del proveedor (Gemini 503)** en `PROJECT_COMPOSITION` (previo a v130).
    4. `bd858a21-2ff5-44d5-8a99-1d3675da0180` (rev 22, `code_ver 9082a2379283`): **Fallo del proveedor (Gemini 503)** en `REVIEW PDA` + bloqueo esperado de reenvío (`UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY` en trigger PG `guard_operation_reservation()`). Recuperación R5 previa correcta; mitigado para futuras corridas con v130.
    5. `4db319da-9512-4463-b46f-01725670b41c` (rev 27, `code_ver 9082a2379283`): **Otro problema de ejecución / contrato de esquema con proveedor (Gemini HTTP 400 `INVALID_ARGUMENT` por exceso de estados FSA)** debido al `operation_quote.enum` de ~1,572 caracteres en `REVIEW STAGES` (ya corregido). Recuperación R5 previa correcta.
    6. `175def5a-3588-466c-8299-fe158c51978c` (rev 42, `code_ver 17cb5e139064`, 11/11 HTTP 200): **Rechazo pedagógico posterior a recuperación correcta** (`BPS-004`/`BPS-005` `NOT_EVALUABLE`: verbo `Indaga` omitido en `expected_evidence` y puntuación `;` vs `.`).
    7. `f73a627d-975f-4262-9ee2-43180b5fa5ce` (rev 30, `code_ver f7fcec1d0f9d`, 7/7 HTTP 200): **Rechazo pedagógico posterior a recuperación correcta** (`BPS-004`/`BPS-005`: evidencia genérica y colapso de anclas a `"Indaga"`).
    8. `48283d81-e4bf-4403-9901-4f076688a416` (rev 42, `code_ver 7c1d562b0e53`, 11/11 HTTP 200): **Rechazo pedagógico posterior a recuperación correcta** (`BPS-004`/`BPS-005`: verificación estricta de citas/anclas pese a cobertura completa en Blueprint rev 2).
    9. `1f00a08f-79a2-45ce-9f90-83d6e1ae9184` (rev 18, `code_ver 71aeb8503b07`, 3/3 HTTP 200): **Rechazo pedagógico / de autoría posterior a recuperación correcta** (`BPD-019 ACTION_QUOTE_NOT_LITERAL` por erratas de copia de 1 carácter del LLM: `"trabalho"`/`"in"`).
  - *Nota operativa:* los reintentos inmediatos antes del vencimiento del lease produjeron `RECOVERY_BUSY` transitorio (no fallo de integridad), los intentos tras cierre de ventana de 8 min devolvieron `R5_PRIVATE_BUNDLE_HTTP_REJECTED`, y los runs antiguos de `code_version` distinto rechazan por diseño (`BINDING_MISMATCH` = incompatibilidad criptográfica esperada de versión).

- **Prueba integral aislada de infraestructura R5 con proveedor simulado / respuestas certificadas offline (11/11 requisitos, cero bypass pedagógicos):**
  - **Declaración explícita:** `tests/r5-isolated-e2e-simulated-provider.test.mjs` ejecuta en modo `SIMULATED_PROVIDER_R5_INFRASTRUCTURE_E2E` (`live_gemini_validation: false`). Valida de punta a punta la infraestructura R5 con **todos los compiladores, validadores pedagógicos, gates críticos, hashes, bundle/checkpoint validators, rutas HTTP y exportador DOCX reales activos** usando las respuestas certificadas offline de `tests/fixtures/stage-recovery-synthetic.mjs`. **No sustituye una futura validación con Gemini en vivo** cuando Codex complete la simplificación pedagógica.
  - **Cobertura comprobada (11/11 PASS):** (1) Inicialización HTTP `POST /api/gemini-plan` (`planRunCreates=1`, `canonicalWrites=1`); (2) Checkpoint durable rev 5 (`PROJECT_COMPOSITION=VALID`); (3) Interrupción controlada real (`409 R5_ACCEPTANCE_CHECKPOINT_PAUSED`, `PROJECT_BLUEPRINT_GENERATE=0`); (4) Recuperación explícita con el mismo `run_id` (`POST /api/v0125/unified-plan`, `plan_run_mode: RESUME`); (5) Reutilización estricta de Etapa 1 (`PROJECT_COMPOSITION=1`, sin reenvío); (6) Continuación completa hasta `READY_FOR_TEACHER` (rev 36) pasando todos los compiladores y gates reales (`PROJECT_BLUEPRINT`, `SESSION_AUTHORING`, `SESSION_REVIEW`, `WORKED`, `METHODOLOGY`, `FUNCTIONAL`, todos `= 1`); (7) Persistencia inmutable de snapshot `FINAL-PLAN-SNAPSHOT-V1` (`snapshotPersists=1`, `canonical_plan_hash` verificado); (8) Historial `GET /api/history` (`R5_INCOMPLETE` + `recovery_available=true` antes de reanudar -> `READY_FOR_TEACHER` + `FINAL_OUTPUT_SNAPSHOT` después); (9) Descarga Word `POST /api/export/docx` (18,467 bytes OOXML ZIP válido con `word/document.xml` conteniendo el proyecto); (10) Ausencia de duplicaciones (re-reanudación idempotente devuelve el mismo `canonical_plan_hash` con **0 llamadas de proveedor y 0 escrituras nuevas**); (11) Aislamiento por usuario (Docente B obtiene 0 ítems en listado, `404` en detalle y `404` al intentar reanudar el `run_id` del Docente A con 0 trabajo de proveedor).
  - **Resultados completos de regresión (offline, sin ventanas LAB ni Gemini):**
    - Suite R5 consolidada (6 archivos, incluido `tests/r5-isolated-e2e-simulated-provider.test.mjs`): **87/87 PASS**.
    - `npm test` (fidelidad, caché de revisión, coherencia, DOCX, ciclo completo y 36 pruebas de snapshot/historial/ruta unificada): **PASS**.
    - `npm run check:v0124`: **PASS**.
    - `shadow/project-blueprint-v1/tests/semantic-evidence.test.mjs`: **24/24 PASS**.
