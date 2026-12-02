# Authenticated canonical LAB worker — prepared, not deployed

## Code and tested contract

`scripts/stage7-authenticated-canonical-worker.mjs` exports
`createAuthenticatedCanonicalLabWorker`. It is an executable Request/Response
handler core with injected server dependencies, not another recovery pipeline.
It is disabled by default and has no server entrypoint, automatic requests,
deployment config, generation action, checkpoint-publication action or AI import.

It reuses `createIsolatedOwnershipBoundary` and therefore the existing
`verifyExistingRecoveryOwner`: Supabase Auth user verification, then owned
plan_runs read using the SAME JWT and authenticated RLS. The existing isolated
boundary maps only these two read endpoints to the explicit LAB origin. The
production project and its original preflight fixture are denied. A proof is
single-use and expires after five seconds. Body owner/user_id/roles/sources and
all extra keys are rejected, not used as authentication evidence.

Allowed body: `{operation,run_id,attempt_id}`. Operations are exactly
`put_canonical_context`, `read_canonical_context`, `read_bundle`.

Server dependencies:

- `enabled: false` by default; explicit LAB target only, project
  `uttzuegoegquowakyfoh`, TLS verify-full target descriptor.
- publishable Auth key and Auth fetch adapter; no keys in request bodies.
- trusted exact canonical versions/code version and expected nonprivileged DB
  login name. These are pinned server inputs, never browser-selected versions.
- `database.project_ref` and `database.transaction(callback)`. The callback gets
  `tx.query(sql, parameters)` returning rows. The transaction promise MUST resolve
  only after COMMIT; any failure must roll back and discard/release the connection.
  The actual driver must independently enforce LAB hostname and TLS verification.
- `loadOriginalSources(verifiedIdentityAndAttempt)`: trusted original constraints,
  curriculum, methodology from the server's authorized original-context flow.
  It must not regenerate sources, query a model, use browser content or reconstruct
  original sources from checkpoint copies. Missing originals reject the PUT.

Before any RPC, the worker SET LOCALs only the executor role and verifies the
actual session login/role metadata: no superuser, BYPASSRLS, CREATEDB, CREATEROLE
or SET ROLE owner capability. It then SET LOCALs claims using bound parameters
derived solely from the verified identity. No grants, roles or permissions are
changed. RPC text is emitted only by the existing UUID-validating/hex-encoding
canonical adapters; there is no browser SQL action.

PUT builds identity bindings server-side, checks all three source schemas,
constraints/snapshot/source hashes, source bindings, official text preservation,
versions and code identity. Existing SQL enforces immutable initial insert and
original attempt linkage. Reads reuse canonical/bundle validators, including
attempts.versions. Private complete artifacts stay server-side; HTTP replies
contain only safe diagnostic hashes, identifiers, revision, unresolved states and
explicit false authorization flags. No full sources, claims, prompt, JWT, database
error messages or credentials are logged/returned.

UNKNOWN, RESERVED, SENT, incomplete critical families and incomplete stages give
LAB_EVIDENCE_BLOCKED. Even a verified complete read never grants recovery,
generation or publication. Existing curricular gates and operation reconciliation
remain mandatory outside this diagnostic worker. No provider call or retry is
implemented. After ambiguous COMMIT/response loss the response is unconfirmed;
an explicit authenticated read uses the original IDs.

## Compatibility with deployed v18: NOT VERIFIED

No exact deployed v18 source was found locally. The repository contains the
existing ownership boundary and historical reference packages, not its current
Edge entrypoint/driver. Those references were reused, but are not claimed to be
the deployed version. No remote source/credential was read and no deployed code
was changed.

Consequently the DB transaction interface above still needs mapping to v18's
actual driver. A provided project_ref field is not independent proof of which
server that driver connects to. Connection host/TLS, pool cleanup, rollback and
COMMIT acknowledgement must be inspected in the real driver, not inferred from
mock success. Do not copy this core into a new public arbitrary-SQL gateway.

Canonical contract dependency baseline:
`ed09a1809cc6ec6e71e4668d9951daa70aa19b52475edb7169d16aea68c4a829`.
This task did not change that migration or its permissions. Its installation and
catalog verification remain separately authorized operations.

## Local tests

`node --test tests/stage7-authenticated-canonical-worker.test.mjs tests/stage7-validation-package.test.mjs tests/recovery-ownership.test.mjs`

41 PASS / 0 FAIL / 0 SKIP, including 15 worker-specific tests. They cover A/B
ownership, B's own context, invalid/absent/expired Auth rejections, forged body
identities, disabled zero-I/O, privileged-login rejection, immutable context,
concurrent PUTs, missing original sources, hash/version corruption, PENDING and
UNKNOWN, failed COMMIT, lost response after COMMIT, target rejection and error
redaction. SQL concurrency here is simulated; these mocks do not replace the
previous real PostgreSQL lease/fence/immutability tests or real Supabase Auth.

Related regressions: 682 PASS / 2 SKIP / 0 FAIL. npm test, check:v0124, Node syntax
and git diff --check PASS. The two skips remain unavailable authentic positive
pedagogical witnesses; no curricular sufficiency is certified by this worker.
Logs use `artifacts/stage7-authenticated-worker-`.

Deno packaging is NOT validated. The first graph check failed resolving Node
type metadata in the restricted environment. A cache-only retry used a flag not
supported by installed Deno 2.1.4. No Deno PASS or deployable Edge bundle is
claimed. The module reuses existing schema validators that load local JSON files;
their inclusion, and the actual v18 driver/entrypoint, must be tested in the real
Supabase packaging context before deployment.

## Decision and minimum next action

**NO-GO for deployment yet**, even after SQL authorization alone. Local handler
preparation is complete. Obtain the exact v18 entrypoint and driver source/hash
through an authorized read/export, then map its existing verified-owner transaction
to this core and compile the complete isolated Edge package. Do not introduce new
authentication, broaden permissions or substitute a privileged connection.
Actual JWT and A/B acceptance must run later in LAB; production recovery stays off.

No roles, permissions, remote records, services, flags, production files or
historical plan artifacts were changed. No server was restarted, no model was
called, no function was deployed, and no commit/push/merge was made.
