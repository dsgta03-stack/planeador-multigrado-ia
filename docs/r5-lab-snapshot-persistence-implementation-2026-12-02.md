# R5 LAB final snapshot persistence

Date: 2026-12-02
Status: implemented locally; not deployed or validated against remote data.

## Scope and source gap

This change hardens `persist-final-plan-snapshot-v1` for the LAB project only. The read-only audit `docs/r5-lab-snapshot-persistence-gate-2026-12-02.md` reports `validator_json jsonb`, `updated_at`, RLS, and an owner-scoped read policy in LAB, with the snapshot function absent. No remote query or write was made during this implementation. The tracked schema-only reconstruction `artifacts/multiplan_plan_runs_ddl_completo_20261122.sql` is not independent confirmation of current LAB state.

The fetched audit records `initialize-plan-run-v1` ACTIVE v7 in LAB. This local implementation did not independently recheck that remote state.

## Endpoint contract

`POST /functions/v1/persist-final-plan-snapshot-v1` accepts exactly `{ "run_id": UUID, "snapshot": object }`. `snapshot.run_id` must equal the route `run_id`, and a final snapshot must contain at least one session. Client-supplied identity, hashes, metadata, versions, and other fields are rejected. The server computes SHA-256 over UTF-8 JSON using recursively sorted object keys, preserving array order; this is the same canonicalization used by `canonicalPlanHash` in the pipeline.

The endpoint validates the bearer with Supabase Auth `GET /auth/v1/user` using a publishable/anon key. It obtains the owner only from that response. It requires an existing run whose request hash recomputes from its stored `input_json`, whose engine/retrieval versions match `initialize-plan-run-v1`, and whose status is one of `GENERATING`, `VALIDATING`, or `APROBADO`. Database access remains server-side. Reads and writes include both `run_id` and the Auth-derived `user_id`; the atomic write also compares the complete prior `validator_json`, status, engine/retrieval versions, request hash and input JSON verified on read, and requires `final_output_snapshot` to be null. The conditional PostgREST PATCH is the compare-and-set boundary. Concurrent validator changes cause a re-read/retry, preserving unrelated fields; concurrent run-state or binding changes fail closed. A concurrently confirmed different snapshot returns 409. `model_output_json` and the R5 checkpoint tables are never written.

Responses are `201 SNAPSHOT_CREATED` for the first confirmed write, `200 SNAPSHOT_ALREADY_CONFIRMED` for the same verified snapshot, `409` for a different/corrupt/incomplete final snapshot, and `503 SNAPSHOT_WRITE_UNCONFIRMED` when a write outcome cannot be established. After an ambiguous write, the handler only reads to reconcile; it does not automatically issue another PATCH. A confirmed snapshot is immutable through this endpoint.

The app checks the ACK against its canonical hash, then reads the saved snapshot back from `plan_runs` using the same teacher bearer and RLS before returning `PERSISTED`. The canonical history consumer also recomputes and checks the stored hash. The generation route withholds its plan unless both checks succeed; an HTTP success or privileged write without a teacher-visible readback is not reported as saved.

## Runtime boundary

- The endpoint accepts only `https://uttzuegoegquowakyfoh.supabase.co`; any other project URL fails closed before Auth or database access.
- Auth uses `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY` with the user's bearer.
- `SUPABASE_SERVICE_ROLE_KEY` is used only inside the Edge Function's server-side PostgREST store. Every SELECT/PATCH is constrained by the Auth-derived owner and run ID; the client cannot supply either owner or service key. This is a privileged server path and must remain under review; it must never be copied into app/server/browser configuration.
- `supabase/config.toml` sets `verify_jwt = true` for the function. CORS no longer defaults to `*`; browser requests require an exact `ALLOWED_ORIGIN`, while the current server-to-server app call has no `Origin` header.
- The initializer and snapshot endpoint share the request-hash/version contract from `supabase/functions/_shared/plan-run-binding.mjs` so the stored `input_json` binding is recomputed identically.
- No SQL migration, role, RLS, or checkpoint change is included.

## Local verification

Executed for this implementation:

- Focused Node tests for the endpoint, canonical history, and generation route: 36 PASS, 0 FAIL.
- `node tests/history-fidelity-v1.mjs`: PASS.
- `node tests/snapshot-persist-fault-v1.mjs`: PASS.
- `deno check supabase/functions/persist-final-plan-snapshot-v1/index.ts`: PASS (Deno 2.9.8).
- `node --check` on changed runtime modules and `git diff --check`: PASS.

These tests use synthetic identities and stores. They do not prove remote RLS, Edge secrets, or remote persistence.

## Deployment prerequisites / blockers

1. The fetched read-only audit reports the required `plan_runs` columns, Data API owner read policy, active initializer v7, and absent snapshot endpoint. Confirm those facts remain current immediately before any separately authorized deployment; no remote query was made here.
2. Before deployment, verify that the Edge Function runtime has its server-only service-role secret and publishable/anon key without displaying values; confirm the privileged store has required write access and only the Edge environment can read the service key.
3. Run a controlled authenticated LAB test with teacher A and B: A gets 201 then same-body 200, a different final snapshot gets 409, B gets 404, and history returns the same snapshot/hash after a fresh session. Confirm no checkpoint or `model_output_json` changes.
4. Keep production untouched. This local change contains a hardcoded LAB URL guard and must not be repurposed for production without a separate design review.

Current deployment readiness: **NO-GO until these remote prerequisites are read-only confirmed and the explicit LAB test is authorized.**
