# Stage 7 — PostgreSQL canonical context shared across instances

## Implementation and scope

The existing `openCanonicalRecoveryContext` store interface and
`runShadowPipeline`/stage recovery are reused unchanged. The new
`lab-postgres-canonical-context.mjs` implements read/write/exclusive for that
interface through the existing local PostgreSQL transport. It never rebuilds
original sources from a stage checkpoint. No HTTP route imports the lab adapter;
recovery remains explicitly lab-only and disabled by default.

The additive SQL proposal is
`docs/sql/recovery-canonical-context-v1.proposed.sql`. It was installed only in
the disposable PostgreSQL 17.12 database
`multiplan_recovery_test_managed_grants`, 127.0.0.1:55443. No remote SQL, API,
provider calls or permission changes were performed.

One independent canonical row per owned run preserves complete constraints,
CurriculumSnapshotV1 and methodology, original attempt, exact versions and code
version. The payload uses the existing certified `canonical()` representation;
its SHA-256 and the normalized sources hash are verified before acceptance and
again after reads. The original context/source binding validators run unchanged.

There was no independent shared canonical store: `attempts.sources` is a stage
checkpoint copy. The single new private table is the original source of truth,
not another checkpoint system. Reusing the existing checkpoint copy as the
original would defeat the missing-original-context rejection.

## SQL contract and authorization

- `put_canonical_context(run, attempt, canonicalPayload, digest, canonicalSources)`:
  owned-run check; immutable insert; unique run key serializes competing creates;
  identical write is idempotent; any incompatible payload rejects. Completion is
  acknowledged only after the transport observes COMMIT.
- `read_canonical_context(run, attempt)`: owner/owned-run and original-attempt
  checks; returns the complete payload plus digest, or NULL when no context exists.
- The existing immutable-row trigger rejects UPDATE/DELETE. RLS is enabled and
  forced, including for the non-BYPASSRLS function-owner role.
- A new attempts INSERT trigger requires the canonical row and exact source,
  context hash, owner, attempt, versions and code binding when the explicit
  `POSTGRES_CANONICAL_V1` version option is selected. Legacy local proofs retain
  their previous contract. No approved-stage, lease, fence or operation function
  was replaced.
- Only the existing private executor gets EXECUTE on the two new RPC functions.
  No browser role gets schema access, table DML or RPC access. SECURITY DEFINER
  functions pin search_path to pg_catalog and the private schema.
- The new local test login is NOINHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB,
  NOCREATEROLE and NOREPLICATION. It can SET ROLE only to the existing executor;
  it cannot become the function owner or access tables directly. The old psql
  transport's postgres default is retained solely for existing fixture compatibility;
  all new shared-context workers explicitly use the restricted login.

The local verified-actor helper **does not verify a JWT**. It consumes the claims
of a trusted private worker. The existing `verifyExistingRecoveryOwner` boundary
is reused by both simulated instances with mocked Auth/owned-run responses. Tests
reject invalid Auth, absent identity and owner spoofing. This is not evidence of
Supabase Auth validation. The isolated local database uses its disposable local
authentication configuration; its role/claim simulation is not a browser-facing
security deployment.

The first context is deliberately bound to its original attempt. A different
attempt ID is rejected; this phase does not implement context sharing across new
attempts of one run or authorize a fresh generation from a recovered record.

## Actual cross-instance result

`artifacts/stage7-shared-canonical-proof/authorization-evidence.json` records the
latest independent-directory case. Process A commits the original context,
approved stage artifacts, WORKED and METHODOLOGY reservation. PENDING is committed
before dispatch; HTTP 202 moves the review family to ACCEPTED. A exits immediately
after the final METHODOLOGY result is committed, before updating its family to
COMPLETED. The provider-operation journal already holds that result.

Process B starts in a different directory containing only configuration and its
event log. No sources, canonical file, proposal or checkpoint is copied there.
It reads the original context and checkpoint from PostgreSQL, acquires a new
fence after lease expiry, retains the original METHODOLOGY request ID, reuses its
committed result and sends only FUNCTIONAL. The graph hash remains identical;
SGS and critical gates finish PASS, yielding READY_FOR_TEACHER.

Provider mock calls: **7 before / 1 after**. The seven include Blueprint GENERATE
and REVIEW separately. Completed Composition, Blueprint, Session Authoring, SGS,
WORKED and METHODOLOGY have zero repeated dispatches. EVIDENCE_READ calls are
counted separately and do not invoke a model. Simulated provider evidence is
held in an explicitly separate fixture directory; it is not canonical storage.

The earlier shared-store scenarios also cover recovery after fetch failure,
process exit with an uncommitted local response, SQL COMMIT acknowledgement loss,
PENDING before dispatch, UNKNOWN without result, durable 503 and rolled-back
reservation persistence. UNKNOWN/PENDING without evidence remain blocked;
durable 503 stays failed. A never-sent RESERVED operation can make its first
dispatch only after a later successful COMMIT; it is not an ambiguous resend.

## Tests and evidence

Final distinct PostgreSQL suites: **25 PASS, 0 FAIL, 0 SKIP**, including three
parent test containers (22 scenario/leaf tests):

- Shared process recovery: 10 PASS (`stage7-shared-first-run.log`).
- UTF-8 real-payload regression: 1 PASS (`stage7-shared-adversarial.log`).
- Final stale fence/missing or corrupt context/recovered negative gate: 4 PASS
  (`stage7-shared-adversarial-final.log`).
- Final authorization/immutability/independent-directory suite: 10 PASS
  (`stage7-shared-security-verified.log`).

The independent case's first test incorrectly expected the family still to be
PENDING after a committed 202. Actual state was ACCEPTED, as the contract requires.
The assertion was corrected to that exact boundary; no runtime transition was
changed. The earlier failing test log remains preserved.

Other checks: existing directed suite 38/38 PASS; related regression suite
682 PASS / 2 SKIP / 0 FAIL; npm test, check:v0124, modified-file syntax and
git diff --check PASS. The 38 are a subset of the regression run, not additional
unique tests. The two skips remain the unavailable authentic positive pedagogical
witnesses; no pedagogical approval is inferred from synthetic reviewer responses.

Negative controls include owner B read/write rejection, actual authenticated-role
RPC denial, missing identity, direct-table and privileged-role denial, corrupt
hash, altered official PDA text even with recomputed snapshot hash, incompatible
versions, missing/corrupt canonical reads with a valid checkpoint still present,
failed canonical COMMIT with zero provider dispatches, mismatched attempt binding,
new request ID rejection, concurrent resume exclusion, stale fence rejection and
recovered semantic FAIL remaining non-ready.

Additional evidence:

- `artifacts/stage7-shared-canonical-proof/report.json`: request IDs, independent
  PIDs, per-stage counters, gates and final graph hashes.
- `artifacts/stage7-shared-canonical-proof/integrity-report.json`: original shared
  context, source bindings, payload/inner digests, versions, graph and Composition
  hashes rechecked through PostgreSQL reads for nine persisted attempts.
- `artifacts/stage7-shared-canonical-proof/verify.mjs`: read-only verifier.
- `artifacts/stage7-shared-module-comparison.json`: 21 prior runtime modules
  compared; only the lab psql transport changed. No production route, gate,
  prompt, certified compiler, stage recovery or canonical validator changed.
- `artifacts/stage7-shared-canonical-proof/manifest.json`: current source hashes
  and private SQL object fingerprint evidence.

## Files changed in this phase

New: SQL proposal above; `shadow/pipeline-v1/lab-postgres-canonical-context.mjs`;
`tests/stage7-shared-canonical-postgres.test.mjs`; this report and evidence files.
Updated: `shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs` (restricted test
login option and safe error codes), `tests/fixtures/stage7-process-worker.mjs`,
`tests/stage7-process-recovery-postgres.test.mjs` (reused shared-store mode).
All previous working-tree changes remain uncommitted and preserved.

## Decision

**GO for an explicitly authorized, isolated Supabase-LAB validation; NO-GO for
production activation.** The original local-file dependency has been removed in
the tested shared mode. Remaining validation is actual JWT/owned-run authorization,
private worker connectivity and deployment permissions in the definitive lab.
This psql transport intentionally accepts only loopback disposable databases; it
cannot be pointed at Supabase by changing a URL. Any remote transport must keep
the same COMMIT acknowledgement and private verified-identity boundary.

UNKNOWN without sufficient evidence remains blocking. The original attempt is
not silently replaced, and completed approvals are never regenerated. No real
model or authentic pedagogical sufficiency was certified. No production recovery
flag, HTTP process, historic plan artifact, remote record or migration was touched.
