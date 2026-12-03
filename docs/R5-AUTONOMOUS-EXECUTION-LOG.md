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
