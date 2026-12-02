# Recovery Stage 7 — canonical context and atomic LAB bundle

## Decision: NO-GO for remote installation now

Preparation and local testing are authorized. Remote installation is not.
More importantly, the available LAB `postgres` identity reportedly has neither
CREATE in the private schema nor SET ROLE to its owner. The package cannot be
installed by that identity. SQL Editor is not an alternative if it uses the same
database identity. Do not grant membership, CREATE, BYPASSRLS, service_role or
additional administrative privileges to overcome this restriction.

An operator must identify an **already authorized** installation session that
can assume `multiplan_recovery_owner` (or is that owner), then have that operator
execute the reviewed transaction. The owner is NOLOGIN in the lab model; simply
attempting to connect under that role is not a valid procedure. If no authorized
maintenance identity exists, installation remains blocked and requires the
platform administrator/provider, outside this task. The runtime worker must
never acquire installation privileges.

## What was actually compared

User-confirmed LAB facts: project `uttzuegoegquowakyfoh`, PostgreSQL 17.12,
worker version 18, private RLS enabled/forced, schema owner
`multiplan_recovery_owner`, no canonical context or read_bundle installed,
available installer lacks CREATE/SET ROLE. No authorized connector or fresh
version-18 source/catalog export was available in this session. No remote
request was made. Local historical catalog exports are not current LAB evidence.

`docs/sql/stage7-lab-canonical-catalog-readonly.sql` is the exact metadata-only
query prepared for later authorized comparison. It exports no users, tokens,
checkpoint bodies or rows. Compare function identities, fingerprints, owners,
ACLs, search_path and forced RLS against the approved Stage 7 catalog before DDL.
Version 18 by itself does not establish which SQL actions its worker supports.

## Package and additive differences

Build offline:

```powershell
node scripts/build-stage7-lab-canonical-package.mjs
```

Output: `artifacts/recovery-stage7-lab-canonical-20261124/migration.sql` and
`manifest.json`. A single BEGIN/COMMIT includes preflight, existing tested
canonical-context SQL and the new bundle function. Sources:

- `docs/sql/recovery-canonical-context-v1.proposed.sql` (unchanged tested contract).
- `docs/sql/recovery-read-bundle-v1.proposed.sql`.

Adds one private immutable canonical table, nine constraints, its two unique
indexes, one forced-RLS ownership policy, two triggers and four functions
(read/put canonical, attempt-binding trigger function, read_bundle). The only
runtime grants proposed are EXECUTE for the existing private executor on the
three new callable RPC functions. Browser roles receive none. No role membership,
Auth grants, public plan_runs DDL, existing lease/fencing function or existing
operation/checkpoint table is replaced.

Final audit corrections: `attempts.versions` must equal the exact envelope
`{checkpoint_version: 'PIPELINE_STAGE_CHECKPOINT_V1', code_version,
canonical_versions: <original canonical versions>}`. Both the INSERT guard and
read_bundle compare it; matching only bindings.versions is insufficient. The
local checkpoint adapter supplies that envelope only for the new shared mode.

Canonical registration requires POSTGRES_CANONICAL_V1. Once that independent
context exists, the INSERT guard applies even if the caller removes the marker
from every attempt field. A marker without context also rejects. Historical
attempts with no canonical enrollment and no shared marker keep their previous
version contract; no historical record is rewritten or backfilled from sources
inside checkpoints. The private worker, not browser input, selects this mode.

At revision zero, read_bundle returns the explicit exception
RECOVERY_CHECKPOINT_NOT_PERSISTED after identity/version checks. It creates no
checkpoint and supplies no resumable evidence. This is distinct from approval,
UNKNOWN reconciliation or permission to resend an operation.

First-write immutability, original attempt/owner/run binding, certified
normalization and source hashes remain unchanged. The original attempt scope is
not expanded to new attempts. A missing original context cannot be reconstructed
from checkpoint copies.

Preflight rejects unavailable ownership privileges, mismatched schema ownership,
missing Stage 7 function signatures or forced-RLS tables, and unexpected existing
canonical/read_bundle objects. It fails before DDL and grants. Unexpected existing
objects require catalog review, not IF NOT EXISTS or automatic replacement.

## Atomic read contract

`multiplan_recovery.read_bundle(p_run uuid,p_attempt uuid)` returns
RECOVERY_BUNDLE_V1 with private owner/run/attempt binding, original canonical
payload/digest, complete head checkpoint/digest/bindings/version/revision and all
operation reservations visible at that head. A **single SELECT** joins all data
at one PostgreSQL statement snapshot. Stored provider states and complete results
remain in the checkpoint journal; the operation table keeps reservations. It does
not invent an independent provider result store.

The function enforces owned plan_runs, forced RLS, matching original attempt,
context/checkpoint hashes and cross-bindings. It is SECURITY DEFINER with pinned
pg_catalog/private search_path, owned by the existing non-BYPASSRLS owner.
No identity is accepted as a request parameter. Identity still comes exclusively
from transaction-local claims set by the private worker after real Auth/owned-run
verification. The claims helper does not verify JWTs.

`readLabPostgresRecoveryBundle` in the existing canonical adapter verifies raw
digests, certified record/source hashes, owner/run/attempt/version bindings and
reservation correspondence. The resulting artifacts still require existing
source validators and pipeline gates. This is a prepared read path, not an
enabled HTTP resume route.

A bundle does not acquire a lease, guarantee a still-current head after its
transaction ends, permit a dispatch, or grant PASS. The next acquire/publication
must use expected revision and existing fencing. PENDING/UNKNOWN must reconcile
the same request_id; absence of a result stays blocking. A durable 503 is not a
transport error or permission to regenerate approved stages.

## Local verification and limits

The existing disposable 17.12 database was cloned to the explicit local database
`multiplan_recovery_test_lab_prep_20261124`. Only in that clone, the previous local
canonical additions were removed to reproduce LAB's reported missing objects.
The original local database and all historical files were preserved. The composed
migration then installed successfully in one transaction under the local
authorized installer. Local postgres is privileged; that success does **not**
imply the managed remote postgres can install it.

The restricted worker installer was rejected with
AUTHORIZED_SCHEMA_OWNER_INSTALLER_REQUIRED; reapplication was rejected before DDL.
No worker privilege increase was used. Tests execute real transactions under the
existing restricted worker login and real forced RLS.

Evidence logs:

- `artifacts/stage7-lab-bundle-tests-final.log`: additive installation rejection,
  verified bundle, owner/unauthenticated rejection, UNKNOWN/503, corrupt response,
  missing reservations and a repeatable-read snapshot during concurrent COMMIT.
- `artifacts/stage7-lab-shared-regression.log` and
  `artifacts/stage7-lab-security-regression.log`: existing 25 PostgreSQL tests on
  the newly migrated clone, including restart, lost COMMIT response, same ID,
  leases/fencing, A/B, immutable context, real gates with simulated providers.
- `artifacts/stage7-lab-code-regressions.log`: existing related regressions.
- `artifacts/stage7-lab-npm.log`, `artifacts/stage7-lab-check.log`.

Final audit results: **42 PostgreSQL tests PASS, 0 FAIL, 0 SKIP** (25 previous
plus 7 bundle/migration tests and 10 final-audit tests; includes five parent
containers). Logs use the `artifacts/stage7-final-migration-` prefix. The exact
regenerated migration SHA-256 is recorded in manifest.json. Related code
regressions: **682 PASS, 2 SKIP, 0 FAIL**. npm test, check:v0124, modified-file
syntax and git diff --check PASS. A comparison of 21 prior runtime modules found
no change; the new prepared bundle reader is confined to the lab canonical
adapter, which was outside that older 21-file manifest. No production route,
prompt, gate or stage recovery function changed.

One initial concurrent-read test attempted SET TRANSACTION after the transport
had already queried claims. PostgreSQL correctly rejected that ordering. The
test now opens its independent restricted connection with BEGIN ISOLATION LEVEL
REPEATABLE READ before claims. The production/default isolation was not changed.

No remote JWT verification was performed. Two authentic positive pedagogical
witness cases remain omitted; simulated provider findings cannot establish real
pedagogical sufficiency. No actual provider was invoked.

## Prepared real Auth acceptance (NOT RUN)

Reuses `scripts/stage7-validation-contract.mjs` and the existing
verifyExistingRecoveryOwner boundary, not a second JWT decoder. Bind the target
explicitly to `uttzuegoegquowakyfoh`; reject production project, its original
preflight UUID and arbitrary endpoint URLs. Obtain version-18 worker source/API
contract and file hashes first; no worker request shape is assumed here.

Use two authorized disposable LAB accounts A/B and synthetic owned runs. Their
creation is a separate authorization, not performed here. In isolated browser
profiles, legitimate Supabase clients keep JWTs internally and submit to the
verified private worker over HTTPS. No JWT copying, output or extra persistence.
No service-role credential in the browser. The worker obtains user via Auth,
queries the same owned run with the same JWT/RLS, then issues one-shot verified
server context and SET LOCAL claims inside the DB transaction. Reject owner/run
fields supplied by the browser as identity evidence.

| Case | Required evidence / acceptance |
|---|---|
| Valid JWT A + A run/attempt | Auth 200, owned-run read, matching bundle/versions/digests |
| Valid JWT B + B run/attempt | Equivalent isolated success |
| A JWT + B run/attempt; reverse | Denied, no payload or write |
| A run + attempt from another run | Denied even if UUID valid |
| Missing/invalid JWT | Rejected before DB, zero DB operation counter |
| Legitimate expired LAB JWT | Auth rejects before DB; no refresh/resend loop; obtain new proof only after explicit valid session |
| PENDING/UNKNOWN no durable result | Same ID, non-ready, zero new provider sends |
| Corrupt digest/version/mismatched snapshot | Reject locally/server-side, no gate bypass |
| Lost HTTP reply after confirmed COMMIT | Read/reconcile same ID and immutable head; no new GENERATE/REVIEW |
| Worker restart / two workers | New valid Auth proof, lease/fence/revision checks, one writer |

Do not manufacture an expired JWT by signing/altering a token. Use a legitimate
LAB session that expires with refresh disabled only in the dedicated acceptance
client; never change an existing MULTIPLAN session. Never log the token. Record
only safe status, test-case ID, version, hash, revision and counters. A wrong
gateway rejection is not evidence of internal ownership validation.

Hash corruption and response loss should be fault-injected in the isolated test
transport, not produced by disabling RLS/triggers or corrupting stored rows. The
template `auth-acceptance.template.json` defaults every real case to NOT_RUN.
The concrete worker HTTP calls remain blocked until version-18's actual allowed
operations are verified; do not invent a new public arbitrary-SQL action.

## Exact prerequisites and reversal

1. Fresh authorized metadata export and exact deployed worker-18 source/hash/API.
2. Existing installation identity with SET ROLE owner and owner CREATE, verified
   before starting the transaction. The owner must also retain the existing
   SELECT(run_id,user_id) and REFERENCES(run_id) privileges on public.plan_runs
   and its owned-run RLS policy. Verify them; do not grant around missing rights.
   No privilege escalation workaround.
3. Separate explicit authorization to apply this exact migration digest in LAB.
4. Verified private DB transport (TLS, transaction-local role/claims, COMMIT
   acknowledgement); no privileged browser access or shared unverified owner.
5. Authorized disposable Auth users/runs and test window, providers disabled.

If installation fails before COMMIT, PostgreSQL rolls back all additions. After
COMMIT, disable the experimental worker access first if acceptance fails; retain
evidence and data. Do not auto-drop the canonical table or any checkpoints.
Destructive cleanup requires separate authorization and a verified LAB-only
target. Never run the full original Stage 7 installer again over the live schema.

Current conclusion: audit corrections locally validated; **technical GO to
request controlled installation**, provided the already authorized installation
identity and reviewed catalog/worker contracts are available. Otherwise execution
remains NO-GO. The user reports that the remote catalog and SQL audit have been
reviewed; this correction task made no remote query and did not grant installation
rights. The previously reported restricted postgres connection is not promoted.
Production recovery remains disabled regardless of future LAB acceptance.
