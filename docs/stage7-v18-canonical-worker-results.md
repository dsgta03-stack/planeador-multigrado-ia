# Stage 7 — actual v18 transport adaptation (2026-11-24)

This report supersedes the missing-source/Deno limitations in
stage7-authenticated-canonical-worker-preparation.md. It does not certify remote
Auth, RLS, SQL installation or Edge deployment.

## Provenance and files

CLI 3.3.0 `supabase functions download --help` was consulted first. Its syntax
uses `--remote`, not `--project-ref`. Only multiplan-stage7-worker-lab from
uttzuegoegquowakyfoh was downloaded with `--use-api` to the isolated temporary
directory recorded in artifacts/stage7-v18-download-location.txt, outside Git.
No deployed file was modified. Version 18 is the externally confirmed version;
the download output itself does not attest a version number.

Original index.ts SHA-256:
27ea64740e420b65ce30bfa740157de3a87f2bf1a2189913f9a8b43e83198ef9.

Implementation:
- scripts/stage7-v18-canonical-adapter.mjs: connects the existing ownership
  boundary and canonical handler to v18 verifyTeacher/asWorker.
- scripts/build-stage7-v18-worker.mjs: digest-checked extraction and packaging.
- scripts/stage7-authenticated-canonical-worker.mjs: supplies the server-verified
  identity as the transaction adapter's second argument; no browser identity.
- artifacts/recovery-stage7-v18-canonical-worker/: isolated index.ts, exact
  npm:postgres@3.4.3 import, primitives, adapter, vendored existing modules,
  five static schema JSON imports, deno.json, deno.lock and SHA-256 manifest.
- tests/stage7-v18-adapter.test.mjs and tests/stage7-v18-deno.test.ts.
- tests/stage7-authenticated-canonical-worker.test.mjs: revision-zero regression.

Rebuild: `node scripts/build-stage7-v18-worker.mjs`. The external source must
still exist and match the approved digest. No .env or credential is bundled.

## Transport and SQL compatibility

dbUrl pins the LAB database/login, rejects plaintext sslmode, and preserves v18
pooler/direct URL rules. verifyTeacher still calls Supabase Auth /auth/v1/user
and requires authenticated audience. The existing same-JWT plan_runs RLS query
then proves run ownership. asWorker still uses postgres(), client.begin,
SET LOCAL ROLE multiplan_recovery_executor, transaction-local verified claims,
installation stamp checks and client.end. There is no REST replacement for SQL.
The core additionally rejects administrative login capabilities.

One deliberate security difference: postgres 3.4.3 src/connection.js interprets
ssl:'require' as rejectUnauthorized:false. The isolated variant uses
ssl:{rejectUnauthorized:true}. This is tested locally, but the actual LAB
certificate chain has NOT been verified. No TLS bypass should be added to make
deployment pass. No other connection limits or timeout values were changed.

Only put_canonical_context, read_canonical_context and read_bundle are dispatched.
The existing canonical adapters emit the SQL for the approved migration. No
legacy fixture/probe/generation dispatch or synthetic curriculum is bundled as
source data. Original sources must come from the server-owned envelope
MULTIPLAN_STAGE7_CANONICAL_ORIGINAL_CONTEXT_JSON (owner, run_id, attempt_id,
sources_hash, sources), never from request fields or checkpoint reconstruction.
Missing originals fail closed. This fixed envelope is for the isolated test;
it is not a scalable production context-ingestion service.

The entrypoint is disabled unless MULTIPLAN_STAGE7_CANONICAL_ENABLED is exactly
1. Additional server configuration: existing v18 DB/Auth variables,
MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON and
MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION. No values were configured remotely.
Bundle reads expose only safe metadata, not complete private artifacts, and
never authorize generation, recovery or publication. PENDING/UNKNOWN and
incomplete reviews remain blocking. Revision zero returns 409, not a fabricated
checkpoint. Success is returned only after client.begin resolves COMMIT.

## Executed checks

- 50/50 Node directed tests PASS: v18 Auth rejection, owner A/B, immutable source
  binding, hashes/versions, revision zero, pending/unknown, commit/rollback,
  lost-response handling, concurrency simulation and redaction.
- Deno 2.1.4 check of isolated index.ts: exit 0. TypeScript entrypoint and imports
  resolve; legacy JavaScript is not fully statically typed (checkJs=false).
- Deno runtime tests: 4 PASS, 0 FAIL. Actual pinned driver imported without a
  connection, disabled handler, packaged schema execution, missing JWT rejection.
- Composition/Blueprint/SessionGraph/pipeline suites: 612 PASS, 0 FAIL, 3 SKIP.
  Skips: real PostgreSQL lab integration (not enabled here), and two unavailable
  authentic positive pedagogical witnesses. This invocation differs from the
  earlier 682-test selection; no claim of rerunning that exact set is made.
- npm test, check:v0124, Node syntax and git diff --check: PASS.
- Approved migration SHA-256 remains
  ed09a1809cc6ec6e71e4668d9951daa70aa19b52475edb7169d16aea68c4a829.

Evidence logs: artifacts/stage7-v18-directed.log, stage7-v18-regressions.log,
stage7-v18-deno-tests.log, stage7-v18-npm-test.log, stage7-v18-check.log.

## Remaining gates and decision

Supabase Edge Runtime/eszip deployment packaging: NOT_RUN. Deno resolution and
runtime tests prove the local dependency graph, not deployed eszip behavior.
Real JWT expiry, two real teachers, remote role grants, database TLS trust and
remote canonical RPC compatibility remain NOT_RUN. Existing SQL was not
installed or changed remotely. The manifest records exact packaged bytes and
source provenance, but is not remote attestation.

GO for a subsequently authorized, disabled isolated test deployment once the
approved SQL and restricted login are installed and verified. NO-GO for enabling
recovery, production use or claiming real Auth/RLS acceptance. Before enabling,
validate actual Edge packaging and certificate trust, then execute the existing
LAB A/B acceptance procedure. No AI operation is necessary for those checks.

No servers, production routes, permissions, flags or historical plan artifacts
were changed. No model calls, migration, deployment, commit, push or merge.
