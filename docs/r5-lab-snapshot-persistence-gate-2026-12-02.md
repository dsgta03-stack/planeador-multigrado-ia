# R5 LAB — Final-snapshot persistence contract and deployment gate (2026-12-02)

## Verified read-only inventory

- LAB `uttzuegoegquowakyfoh`: `initialize-plan-run-v1` ACTIVE v7, R5 canonical worker ACTIVE v10, R5 checkpoint harness ACTIVE v8; their deployment metadata specifies `verify_jwt=true`.
- LAB `persist-final-plan-snapshot-v1`: **not deployed** (not present in active function inventory).
- Original project `dvcrwzxznuqongutnifn`: `persist-final-plan-snapshot-v1` ACTIVE v17. Its source was inspected; this is **reference code, not deployment authorization**.
- LAB `public.plan_runs`: `run_id uuid`, `user_id uuid`, `validator_json jsonb`, `updated_at timestamptz`, `status text` all exist. RLS is on. Authenticated read policy constrains `auth.uid() = user_id`; privileged service-role use must independently enforce ownership.
- LAB `public.plan_history` does **not** exist, but current `history-routes.mjs` already correctly reads `plan_runs` in LAB mode. **Do not create a redundant view**.
- LAB `plan_runs`: currently two old V2/PREPARED rows; none new from the R5 engine.

## Current snapshot endpoint contract

Client `persistSnapshot(authorization, plan, options)` sends:
`POST /functions/v1/persist-final-plan-snapshot-v1` with bearer teacher JWT, publishable key and JSON body `{run_id:plan.run_id,snapshot:plan}`.

Expected success payload: `{ok:true,run_id,snapshot_version:"FINAL-PLAN-SNAPSHOT-V1",hash_sha256:<canonical SHA-256>}`.
The application MUST NOT claim persisted unless it verifies the response hash and the saved snapshot can be read under the same teacher's JWT. The history route already checks the final snapshot metadata/hash in LAB.

Original v17 endpoint authenticates via `db.auth.getUser(token)`, selects `plan_runs` with BOTH `run_id` and `user_id`, computes canonical SHA-256, and writes `validator_json.final_output_snapshot` plus `final_output_snapshot_meta`. It uses a service-role client on the server side.

## Important gaps to correct before LAB deploy

1. **Atomicity and concurrency**: v17 does read-then-update of the full `validator_json`; simultaneous checkpoint/validator writers can lose updates. Prefer a narrow, reviewed transactional RPC in an unexposed schema or an equivalent Postgres conditional-update strategy with checked ownership/status/hash and row lock.
2. **Idempotency**: a retry for the same `run_id` and hash should return the previous confirmed hash without overwriting metadata; a different hash must fail with conflict. Do not overwrite a previously confirmed final snapshot.
3. **State and binding**: ensure `run_id`, authenticated user, allowed run status, engine version, and final snapshot identifiers match the existing run; reject cross-owner access.
4. **Hash equivalence**: match `canonicalPlanHash` byte-for-byte, not just the hash format; do not report `PERSISTED` on malformed responses or unconfirmed writes.
5. **Failure behavior**: fail closed on missing configuration or database error; do not expose payloads, JWTs, service-role keys or educator data in logs.
6. **CORS**: avoid permissive `*` unless deployment architecture requires it and the security review approves it.
7. **Deployment gate**: review function code, package lock/pins, JWT verification, underlying SQL/RPC requirements, LAB-only secrets, and targeted tests before requesting authorization to deploy.

## Acceptance route after code review

- Execute unit/contract tests locally; include mismatched JWT, missing row, other owner, same-hash retry, different-hash retry, concurrent writes and inconsistent stored hash.
- With separate authorization for LAB deployment and any schema migration, deploy to LAB only, then inspect current versions and run read-only inventory.
- With separate approval for LAB teacher test writes, verify teacher A sign-in → R5 initializer → actual provider generation → final snapshot and hash → logout/login → owned history/detail and DOCX; teacher B must not see A's record. Check retries and in-flight checkpoint/resume separately.
- No production changes, feature release, or `main` merge until the end-to-end acceptance is evidenced.

**Status:** preparation and design only; no remote mutations authorized or executed by this document.
