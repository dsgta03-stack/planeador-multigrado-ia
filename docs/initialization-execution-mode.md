# Isolated execution mode — prepared, NOT started

Preparation server http://127.0.0.1:62045 is unchanged and remains hard-blocked423. The separate execution runner is scripts/initialization-test-execution.mjs. No pipeline server, generation route or AI provider is imported. The only outbound operation supported by its test handler is the fixed initialize-plan-run-v1 endpoint with the fixed synthetic input (or fixed synthetic conflict probe).

Execution is OFF by default. The CLI refuses to listen without MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED=1 and an existing configured SUPABASE_PUBLISHABLE_KEY. It binds only127.0.0.1:62046; if occupied, it fails without touching the owner. That port has not been reserved or used in this task.

## Command — run only after explicit authorization

In a separate PowerShell window at the repository:

Run from a normal Windows session with outbound HTTPS permission. A server launched
inside a network-restricted agent sandbox inherits that restriction: --use-system-ca
does not grant socket permissions. Safe GET comparison on 2026-11-21 reproduced
AggregateError/EACCES inside that environment and HTTP404 from Supabase outside it.
When launching through the agent, the launch itself must use the explicitly approved
unrestricted execution context, not only the connectivity probe. Do not disable TLS,
change firewall rules, or add retries to work around process isolation.

```powershell
Set-Location 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
if ($env:SUPABASE_PUBLISHABLE_KEY -notlike 'sb_publishable_*') {
    throw 'Existing publishable-key configuration unavailable; do not paste credentials'
}
$previousExecutionFlag = $env:MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED
try {
    $env:MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED = '1'
    node --use-system-ca scripts/initialization-test-execution.mjs --verify-https
} finally {
    if ($null -eq $previousExecutionFlag) {
        Remove-Item Env:MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED -ErrorAction SilentlyContinue
    } else {
        $env:MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED = $previousExecutionFlag
    }
}
```

Stop only this foreground process with Ctrl+C in its own PowerShell window. Do not stop by port, restart preparation, or touch the planning server. Closing this local process does NOT turn off a remote flag: remote shutdown is a separate mandatory administrative action.

Open http://127.0.0.1:62046 only after authorization. Opening the page sends no initialization. Supabase Auth can perform normal authentication/refresh calls. Use the existing legitimate account and click Preparar identificadores before any send. Do not print/copy session objects, token fields, headers, network dumps or passwords.

## IDs and identity

The existing preparation sessionStorage at62045 is untouched. The different origin62046 cannot share that storage automatically. The execution UI uses the exact already-confirmed UUID b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7 when its own storage is absent: it does not generate another UUID. If its storage already contains a different UUID, STOP; the server rejects it and does not overwrite it silently. Repeated identical/discard/conflict actions use the same stored ID. A different port also requires its own legitimate sign-in, with no transfer of tokens through terminal/chat.

Expected teacher binding for future remote configuration is ebd0b336-ccc2-4163-95f8-fb151f92c987. This is not sent as proof of ownership and is not trusted from client fields. The Edge must enforce its configured UUID, teacher and UTC window and validate the JWT using Auth. Browser getSession().user is only a display aid, never the authorization decision.

## Subsequent authorized sequence

Keep remote principal flagOFF now. A later separately authorized operation must verify remote version4/verify_jwt, matching teacher/run UUID and <=10min UTC-Z window before enabling the principal switch. Then perform201, identical200, conflict409 (same UUID, deliberately different fixed synthetic purpose). Conflict cannot be first: server rejects it locally until it observes201/200 for the exact authorized UUID. No arbitrary input or owner is accepted. No automatic retries. Only one outbound test request can run at a time in this process.

Optional explicit discard on the already-confirmed row yields503 TEST_RESPONSE_DISCARDED; the next authorized same-ID send should200. Real lost responses return503 without retry. Any unexpected HTTP result/UUID or lost response: STOP buttons, disable remote flag through the authorized administrative session, and inspect read-only data by the same UUID before deciding to continue. Do not generate a new UUID or extend expiry automatically. Restarting this runner does not resume anything automatically.

Read-only verification templates remain docs/sql/initialization-first-run-readonly.sql. Do not execute DELETE or cleanup. Disable the remote flag immediately after the authorized sequence and independently verify PLAN_RUN_PREFLIGHT_DISABLED. Current preparation task has not configured any remote flag, sent initialization or created a row.

Local regression verification: mock statuses201/200/409/403/404, lost/discarded responses, disabled execution, exact UUID/input, closed generation routes and zero automatic sends. These establish protocol behavior only, not real database/Auth results.

Decision: GO to request authorization for starting this execution runner. No authorization to enable remote persistence or press send is implied. Current preparation instance remains423.
