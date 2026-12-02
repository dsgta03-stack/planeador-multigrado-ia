# R5 LAB acceptance attempt — 2026-12-02

## Outcome

**BLOCKED — no authenticated planning request or remote write was sent.** The deployment versions below are the task-provided state, not independently queried in this attempt:

- LAB project: `uttzuegoegquowakyfoh`.
- Initializer v7, canonical worker v10, checkpoint harness v8, and final-snapshot function v1: reported ACTIVE with JWT verification enabled.
- Two Auth test accounts: reported to exist.

## Checks actually performed

- Repository branch `codex/r5-lab-auth-isolation-20261202` was clean and synchronized with `origin` at `8766251903a27564df1952115a6b007a0c544fbd`.
- The active local `127.0.0.1:3000` process returned `/health` HTTP 200. Its served UI points Auth to production project `dvcrwzxznuqongutnifn`; this process was not restarted, reconfigured, or used for a request.
- The current Codex process lacks the LAB auth opt-in and `SUPABASE_URL`, the experimental preflight and R5 initialization flags, coordinator key, versions JSON, LAB certified-pipeline endpoint/token/identity, provider token, and the dedicated LAB Auth-check key. Only presence/absence was inspected; values were not read or printed. A generic publishable key is present but its project was not established and it was not used.
- `supabase secrets list --remote=uttzuegoegquowakyfoh` failed with a sanitized `NETWORK_TLS` classification, including one approved out-of-sandbox read attempt. Remote initializer flags, allowed teacher/run, temporal window, worker flags, and Edge secrets therefore remain **UNKNOWN**; failure to list them is not evidence of absence.
- `scripts/stage7-r5/verify-lab-auth-isolation.mjs` requires a dedicated LAB publishable key and an interactive TTY for hidden credential entry. No authenticated sessions or credentials were available to this process; the script was not run.
- No plan run was created, no generation/provider request was sent, no snapshot persistence was attempted, no flag was changed, and no remote resource was modified.

## Remaining blockers

1. Provide an isolated local PowerShell process configured explicitly for LAB, including `MULTIPLAN_AUTH_LAB_ENABLED=1`, the exact `SUPABASE_URL`, a LAB publishable key, LAB-only certified pipeline endpoint/token/identity, and the existing protected coordinator/version configuration. Do not reuse the currently running production-target process or the unverified generic publishable key.
2. Inspect the remote Edge secret names/status in the Supabase LAB dashboard or a working authenticated CLI session. Confirm both initializer gates and the test admission values, and the harness/canonical test windows. Do not infer these from local process variables. Any temporary window must be explicitly authorized, scoped to A and one run, UTC, and no longer than ten minutes; unset the activation secrets immediately after the approved test.
3. Reauthenticate the existing LAB accounts A/B through the hidden TTY-only `AUTH_ONLY` procedure. The helper clears both memory-only sessions at exit; a new session is required for the actual application test. Do not send credentials or tokens to chat.
4. The application still does not connect interrupted normal-generation runs to the R5 resume coordinator: `lib/v0125/unified-preview-server-route.mjs` returns `PLAN_RUN_RESUME_NOT_CONNECTED` on a resume decision. This acceptance can validate completed-plan snapshot/history behavior, but cannot certify recovery after mid-pipeline interruption until that route is integrated and tested locally.

## Safe acceptance sequence after blockers clear

1. Start a new isolated `npm start` process on a separate loopback port with only the LAB destination and dependencies. Verify its served auth target is LAB and its health endpoint responds; leave port 3000 untouched.
2. Complete hidden interactive Auth checks for A/B and verify distinct Auth identities. Use A's authenticated session to create one authorized LAB plan run and execute exactly one normal generation with the provisional LAB curriculum data. Record only run ID, response codes, hash, versions, and sanitized outcomes.
3. Confirm snapshot response 201, then repeat the same snapshot/request to confirm 200 and one durable row. A different snapshot must return 409; B must receive no visible row. Never retry a generation on an ambiguous provider result.
4. Sign A out and in again; verify history/detail returns the same snapshot and recomputed SHA-256, then export DOCX from that recovered plan. Verify B cannot list or open it.
5. Close the temporary initializer/harness windows and activation secrets immediately. Read back only the exact test run's owner, count, status, and snapshot hash; preserve records unless separately authorized for deletion.

This acceptance sequence was recorded before the local coordinator integration below. Remote snapshot/history behavior and remote mid-pipeline recovery must still be reported separately; neither has been accepted remotely. No production operation is part of this procedure.

## Recovery integration implementation update — 2026-12-02

The local branch now connects the LAB branch of `/api/v0125/unified-plan` to the existing R5 initializer and `experimental-private-resume` coordinator. `NEW` creates/reuses the initialized run and attempt, then invokes the coordinator. `RESUME` first verifies the run owner with the same teacher bearer, binds the request ID to the run ID, and recovers using the deterministic attempt ID. Only a `READY_FOR_TEACHER` result with the complete teacher projection proceeds to the existing immutable snapshot persistence and history path. Production routing still returns `PLAN_RUN_RESUME_NOT_CONNECTED` for a production resume request.

The resume coordinator opens a private scope only with the server-issued verified-owner identity, reads and checks the canonical context and full checkpoint bundle, reconciles provider evidence before entering the existing certified pipeline, and closes its restricted transport. The checkpoint adapter is server-only, pinned to the LAB Session Pooler host/database/login, requires TLS certificate verification, and permits only the existing checkpoint RPC set. It does not add RPCs or grant direct table access. A retry after `RECOVERY_BUSY` waits only within the bounded HTTP lease window; transport ambiguity and uncertain provider outcomes remain fail-closed. The UI stores only an initialization UUID, a request fingerprint, and sanitized state; repeating the same body selects `RESUME` with the same run/request ID. A teacher must explicitly click `Reanudar` in history; page load, login, and history refresh send no recovery request.

The isolated launcher is `scripts/stage7-r5/start-lab-isolated.ps1`. It binds only `127.0.0.1:62047`, refuses an occupied port, requires the exact LAB URL and a publishable key, and scopes all R5 flags to the child invocation. Without `-EnableR5ForAuthorizedLabTest`, R5 is off. With the switch, it still does not change or open any remote test window. It never touches the process on port 3000. Once the documented LAB-only process variables have been injected from the approved local secret store, the commands are `& .\scripts\stage7-r5\start-lab-isolated.ps1 -EnableR5ForAuthorizedLabTest` and, in a separate interactive PowerShell terminal, `node .\scripts\stage7-r5\verify-lab-auth-isolation.mjs AUTH_ONLY`. The latter prompts for A/B emails and passwords with raw-mode hidden input and clears its in-memory variables on exit; it does not save the sessions. Do not run the Auth command until its dedicated LAB publishable key is configured.


Before any remote acceptance, read-only inspection must establish the current LAB state of the exact remote gates: `MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED`, `MULTIPLAN_R5_LAB_INITIALIZER_RELEASE`, `MULTIPLAN_PLAN_RUN_TEST_USER_ID`, `MULTIPLAN_PLAN_RUN_TEST_RUN_ID`, `MULTIPLAN_PLAN_RUN_TEST_STARTS_AT`, `MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT`, `MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED`, `MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED`, `MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT`, `MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT`, and `MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED`. Do not activate or set any of these without a separate explicit authorization for one A user, one run, and a UTC window of at most ten minutes. The local process additionally needs the names checked by the launcher and runtime, including the LAB-only publishable key, coordinator/version inputs, certified LAB endpoint credentials, checkpoint DB URL, CA path, and assertion KID/key. Only report their presence, never their values.

Local verification for this implementation: focused recovery/route/client/runtime suites **112 PASS, 0 FAIL, 0 SKIP**; `npm.cmd test` **PASS**; `npm.cmd run check:v0124` **PASS**; `npm.cmd run test:routes` **PASS**; PowerShell 5.1 parser check for the launcher **PASS**; `git diff --check` **PASS**. The task environment had none of the required LAB runtime inputs, and the remote flags/window were not queried. No Auth session, HTTP server, provider request, remote write, or real LAB acceptance was performed. Thus the coordinator integration is locally implemented, but the earlier item 4 above is superseded as a local code limitation; the external configuration, Auth, and explicitly authorized temporary window remain blockers to acceptance.

Do not treat these local tests as PostgreSQL or Supabase acceptance. The curriculum sample remains provisional. The only permitted next real acceptance is an explicitly authorized, time-bounded LAB run with existing A/B accounts, a validated LAB-only process environment, and remote test-window settings checked first.
