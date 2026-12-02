# Read-only recovery of an initialized run

GET /api/history/:run_id?metadata=1 reuses the existing history route and the existing verifyExistingRecoveryOwner boundary. It sends GET /auth/v1/user and then GET /rest/v1/plan_runs with the same teacher JWT and publishable API key. The row query filters by the Auth-verified owner and UUID, supplements RLS, and rejects null/foreign/mismatched ownership. No service_role, client owner assertion, INSERT, initialization endpoint, checkpoint resume or pipeline is used.

Only run_id,status,engine_version,retrieval_version,request_hash leave the backend. user_id is used internally to check ownership and omitted from the response. Existing history behavior without metadata=1 is unchanged. The original narrow owner-check helper return shape is unchanged unless includeMetadata=true.

200 PLAN_RUN_FOUND identifies the record. GENERATING means PENDING, and pipeline_activity=NOT_ESTABLISHED_BY_RECORD explicitly prevents treating initialization metadata as an active Gemini job. initialized_by_preflight identifies the initialization contract, not a resumable pipeline checkpoint. No sessions or plan are returned.

401 AUTH_REQUIRED means missing/invalid session;403 ACCESS_DENIED means Auth rejected access;404 PLAN_NOT_FOUND means missing OR invisible OR ownership mismatch (deliberately indistinguishable);503 PLAN_RUN_READ_UNAVAILABLE means network/configuration/malformed upstream response. No arbitrary provider text is reflected.

In the isolated execution runner MULTIPLAN_PLAN_RUN_RECOVERY_ONLY=1 rejects persistence operations with423 INITIALIZATION_DISABLED_READ_ONLY, including direct calls; sends/discard/conflict controls are disabled. Only GET metadata is exposed from the history handler. The remote initialization switch staysOFF.

After the authorized local code load, reload http://127.0.0.1:62046 in the same browser/tab without clearing sessionStorage. Sign in normally if required; press Consultar intento existente (sólo lectura). The saved UUID b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7 is reused without replacing it. No query runs automatically on reload. The auth fetch wrapper validates/refreshes the session before the explicit query. Never print/copy tokens or storage dumps. Share only HTTP status,code and non-sensitive run metadata if needed.

The agent currently has no connected browser tool or legitimate session handle. Do not substitute privileged credentials or extract a browser JWT to fabricate a live RLS check. Simulated tests are not real recovery evidence. A real successful200 through the authenticated browser is still needed to close that verification.
