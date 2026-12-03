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
- NOT RUN: a real Supabase-LAB teacher generation and browser-close/sign-in-again recovery, DOCX export from that recovered LAB snapshot, or remote A/B authorization acceptance. No remote write/deployment or feature activation was performed.
- Next external gate: separately authorize and execute one controlled LAB end-to-end acceptance with real Auth A/B sessions and a valid LAB generation window; keep R5 disabled outside that window.
