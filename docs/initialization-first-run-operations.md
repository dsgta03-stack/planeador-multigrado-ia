# First persistence test — operational preparation

## Prepared instance

Loopback preparation-only process: PID 32644, http://127.0.0.1:62045 . Started with Node --use-system-ca and MULTIPLAN_INITIALIZATION_TEST_ENABLED=1 scoped to the launched child. Historical servers were not touched. Logs: artifacts/initialization-preparation-20261121-010206-156.stdout.log and .stderr.log. This is not a planning server: generation routes return404; persistence requests return423 LOCAL_TEST_PREPARATION_LOCKED, regardless of credentials or remote flags. Closing/opening another port does not transfer browser sessionStorage automatically.

Open the URL manually. Sign in using the existing teacher account; do not create another account. Login uses the existing Supabase Auth UI; tokens remain managed internally by that UI. Do not print getSession(), storage contents, request headers, or network exports. Auth may perform validation/refresh requests automatically; there are NO automatic persistence or AI requests. Preparation controls themselves perform no Auth/DB requests.

Press **Preparar identificadores (sin enviar)**. Only teacher_uuid and initialization_id are displayed. The teacher UUID shown is a configuration aid; the remote server still obtains and validates authoritative identity with auth.getUser(). Keep this exact tab/origin and do not clear sessionStorage. Repeated preparation reuses the same UUID. This task did not log in or obtain either identifier.

## Variables for subsequent authorization (do not set now)

Remote:
- MULTIPLAN_PLAN_RUN_TEST_USER_ID = verified teacher UUID, confirmed administratively against Auth.
- MULTIPLAN_PLAN_RUN_TEST_RUN_ID = exact displayed UUID v4.
- MULTIPLAN_PLAN_RUN_TEST_STARTS_AT and MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT = explicit UTC timestamps with Z, <=10min.
- MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED remains absent/not1 until separately authorized.

Generate timestamps only immediately before an authorized operation:
```powershell
$testStartUtc=[DateTime]::UtcNow
$testEndUtc=$testStartUtc.AddMinutes(8)
$testStartUtc.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$testEndUtc.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
```
These commands do not configure secrets or enable anything. Do not put credentials in command arguments, logs or chat. Configure values through an authorized administrator's secure Supabase settings session, not the browser test body. Verify principal flag remains OFF while configuring other values.

## Execution sequence — NOT authorized or enabled now

The current preparation runner deliberately CANNOT send. Before actual execution, authorize a controlled local execution mode which preserves this origin, sessionStorage UUID and the generation-route lock. Do not use normal /api/gemini-plan or the normal planning controls. No remote code changes are needed for the initial insert. The localhost test route is already connected to the exact initialization endpoint and has no AI imports. Never turn on the general pipeline preflight flag as a shortcut.

Baseline read: zero preflight rows and zero matching test UUID. Confirm the selected account and UUID, window and verify_jwt=true remotely. Configure allowlist/window while principal flagOFF; enable principal flag last, with explicit authorization. Execute sequentially; never double click:

1. Send normal fixed synthetic input: expect201 PLAN_RUN_INITIALIZED and exact UUID.
2. Repeat identical: expect200 PLAN_RUN_ALREADY_INITIALIZED, same UUID; verify one row/hash/owner with read-only SQL.
3. Deliberate conflict button: changes only a fixed synthetic purpose string under the same UUID; expect409 PLAN_RUN_INITIALIZATION_CONFLICT, row unchanged. MUST NOT run conflict first (that could initialize the alternate input).
4. Optional explicitly authorized discard test on the existing UUID: expected503 TEST_RESPONSE_DISCARDED, followed by inspection and one explicit same-ID repeat200. This is a controlled discarded response, not proof of actual network failure handling remotely.
5. Immediately disable/unset principal remote flag. Verify authenticated internal404 PLAN_RUN_PREFLIGHT_DISABLED (not gateway401/403), then repeat read-only counts/hash check. Expiry is secondary protection, not a substitute for manual shutdown. No cleanup DELETE is authorized.

## Failures and stop rules

Unexpected HTTP status/code/UUID, real connection loss, unknown response or expiry: STOP all requests immediately. Never generate a replacement UUID. Administrator closes remote principal flag through the secure dashboard independently of localhost. Preserve only UUID and safe status/code for diagnosis; do not export session or full responses. Read the row by exact UUID/verified owner before any subsequent authorization to retry. If admin connectivity is unavailable, the preconfigured window rejects new admissions after expiry; an already-issued INSERT may finish after deadline. Do not extend the window as an automatic retry.

Expected409 conflict and expected503 deliberate-discard are scheduled test outcomes, not permission for automatic retry. Only progress under the agreed sequence after inspecting the safe result. If201 is lost, the record may already exist: do not repeat initialization until read-only inspection and explicit continuation authorization. A gateway401/403 is an Auth issue, not proof of the internal block. A403 PLAN_RUN_TEST_ACCESS_DENIED means teacher/UUID/window admission failed; do not change identity or UUID to work around it.

SQL read-only templates are in docs/sql/initialization-first-run-readonly.sql. After completion, preserve the synthetic row unless separate deletion authorization is granted. Its statusGENERATING is metadata from the existing initializer, not evidence that a pipeline ran. No service_role is supplied to the browser; only the Edge uses its internal service credential after validation/configuration checks.

Decision: GO for identifier preparation and login; NO-GO for writes now (hard local block, unknown real teacher/UUID, remote flagOFF). A separately authorized execution-mode activation plus verified parameters and read access are required. Mock PASS is not proof of real INSERT/Auth/RLS.
