# Controlled persistence test — prepared locally, not activated

No live session, remote request, deployment or active-server restart was used in preparation.

## Mechanism

Local flag `MULTIPLAN_INITIALIZATION_TEST_ENABLED=1` exposes two buttons in the existing authenticated UI and POST `/api/initialization-persistence-test`. With the flag absent, neither controls nor an operational route are exposed. The normal preflight/pipeline flags remain OFF. The new route imports no pipeline or provider and calls only the fixed initialization endpoint. It forwards the existing Bearer header plus the configured publishable API key, never a service key.

The existing auth fetch wrapper obtains/refreshed the session normally. Test code checks only that MultiplanAuth has a session; it does not read token properties. It stores only one UUID v4 in sessionStorage (`multiplan-initialization-test-v1`). Keep the tab/session intact through retries. No automatic retries; concurrent identical requests remain protected by the remote run_id primary key. No button creates a fresh UUID. An ambiguous response MUST reuse the displayed UUID, even if a tab was closed; do not start another attempt.

All requests send this fixed, non-curricular input:

```json
{"test_marker":"MULTIPLAN_PREFLIGHT_PERSISTENCE_TEST_V1","purpose":"Synthetic persistence protocol only; no planning or curriculum"}
```

The second button discards a successful upstream response after it arrives and returns `503 TEST_RESPONSE_DISCARDED`. This verifies client uncertainty after completion, not an actual wire failure. The next explicit send should return 200 for the same UUID. No full provider response is forwarded or logged.

## Prerequisites for a separately authorized real test

The currently deployed v2 does NOT contain the owner/time restrictions prepared here. Do not enable its global switch for this test. A separately authorized deployment of the updated function is required first; the existing deployment ZIP is stale and has deliberately not been replaced.

Keep verify_jwt=true. Configure the immutable Auth user UUID via a trusted administrative source, never a client body or editable metadata. Edge configuration must include:

- MULTIPLAN_PLAN_RUN_TEST_USER_ID: the one verified test teacher UUID (do not publish it).
- MULTIPLAN_PLAN_RUN_TEST_STARTS_AT: explicit UTC ISO timestamp.
- MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT: explicit UTC ISO timestamp, at most ten minutes after start.
- MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED: remains OFF until separately authorized.

Missing/invalid/outside window configuration returns 404 PLAN_RUN_PREFLIGHT_DISABLED before service credentials, Auth or DB. A different authenticated user returns 403 PLAN_RUN_TEST_ACCESS_DENIED before DB. Identity is derived exclusively from auth.getUser(). Input owner fields are not authoritative. Time is checked again before INSERT. An already-issued DB operation may finish after expiry; no cancellation of committed work is promised. Window expiry stops new admissions automatically, but does not unset the remote secret.

After an authorized local restart with only the isolated test flag enabled, use the existing login; never copy JWTs. Record only the displayed UUID/status/code. First send:201; explicit identical repeat:200; discard response and repeat:503 then200. This is one test attempt with one UUID and one expected row, not multiple initialization attempts. Mismatched-input 409 is covered locally; the browser route intentionally does not accept arbitrary input.

## Read-only verification and reversal

Before opening the window, record the count of rows with the exact marker through an authorized administrative read or owner-scoped RLS read. After the test, verify one row with the displayed run_id, verified owner, exact synthetic input and stable request_hash, engine/retrieval versions. Never select or display teacher personal information. Example administrative read template (bind parameters, do not paste credentials):

```sql
select run_id, request_hash, engine_version, retrieval_version,
       (user_id = :verified_teacher_id) as owner_matches,
       input_json = :exact_synthetic_input::jsonb as input_matches
from public.plan_runs
where run_id = :test_run_id;

select count(*) from public.plan_runs
where input_json ->> 'test_marker' = 'MULTIPLAN_PREFLIGHT_PERSISTENCE_TEST_V1';
```

Close remote MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED (unset or !=1), regardless of expiry. Repeat the same UUID through the authenticated test route: expect 404 PLAN_RUN_PREFLIGHT_DISABLED, not gateway401/403. Confirm marker count remains one and the row hash/owner are unchanged. Disable the local test flag at the next authorized restart; hide the controls until then by keeping the remote switch closed. Do not delete automatically. A later separately authorized cleanup must target the exact UUID AND verified user_id AND exact test marker; inspect the row before authorizing deletion. The synthetic row uses existing GENERATING status but no pipeline ran; it is not a recoverable plan. Existing history may show this synthetic row; no schema or history changes were made.

## Limits / decision

Mock tests establish protocol behavior, not remote RLS, live Auth, schema constraints or pedagogical quality. Expiry relies on Edge server time. The allowlist permits the selected user during the short window; it is not a one-request quota. Safe retries require the same UUID. No production recovery or WORKED V2 is enabled. GO conditional on authorized restricted-function deployment, trusted teacher binding, window configuration, authorized local restart and read-only count capability. NO-GO to enabling the currently deployed unrestricted v2.
