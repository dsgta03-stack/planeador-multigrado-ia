# MULTIPLAN Stage 7 R5 — LAB authorization review

This is a local review package only. It does not authorize SQL, role changes,
secrets, deployment, or remote writes. The R5 candidates and final4/final6
artifacts remain unchanged.

## Current remote facts and decision

The LAB catalog facts supplied for this review are: the four R5 login/executor
roles and `read_stage_attempt(uuid,uuid)` are absent; schema owner is
`multiplan_recovery_isolated_owner`; `postgres` has ADMIN OPTION but lacks SET
OPTION on that owner and has no CREATE on its schema. The supplied catalog also
confirms `assert_live_plan_run_owner(uuid)` is owned by `postgres`, is
`SECURITY DEFINER`, has exactly `search_path=pg_catalog, pg_temp`, and has the
final6 ACL. `public.plan_runs` is owned by `postgres`, has RLS enabled (FORCE
off), and `postgres` has BYPASSRLS plus SELECT. The original worker v18 and
production are outside this work.

The lack of direct SET/CREATE is solvable for an authorized install without
granting any worker access to the owner. The proposed transaction creates a
temporary NOLOGIN bridge role, grants it SET (not ADMIN/INHERIT) on the schema
owner, grants the `postgres` install session SET on that temporary role, uses
the role chain only inside one transaction, then revokes both edges and drops
the bridge before COMMIT. This uses the existing ADMIN OPTION and CREATEROLE;
it does not alter the workers' privileges. PostgreSQL 17 documents that ADMIN
controls membership grants while SET controls `SET ROLE`, and that SET chains
work through indirect memberships. This path still requires explicit human
approval and must be confirmed by the read-only preflight and the transaction's
own guards before execution.

PostgreSQL also gives a CREATEROLE creator an ADMIN-only membership on roles it
creates (without SET or INHERIT). The proposed audit expects that management
edge from `postgres` to each R5 role with `admin_option=true`,
`set_option=false`, and `inherit_option=false`; it is retained for controlled
rollback and does not give workers additional rights. The only runtime edge
is each LOGIN to its matching executor with ADMIN/INHERIT false and SET true.
Any other membership fails the post-install audit.

The earlier `OWNER_CANNOT_VERIFY_LIVE_PLAN_RUN_UNDER_RLS` check was a false
block: it tested the schema owner as though it were the guard's execution
identity. In final6 the guard is deliberately created after `RESET ROLE`, so
its owner is `postgres`; its `SECURITY DEFINER` body selects the current
`plan_runs.user_id` and locks the row `FOR SHARE`. The corrected preflight no
longer requires a SELECT policy for the isolated schema owner. Instead, it
fails closed unless the guard has the exact final6 owner (`postgres`),
signature/return type, `SECURITY DEFINER`, exact fixed search path, and
whitespace-normalized body; `plan_runs` must still be owned by `postgres`, have
RLS enabled with FORCE disabled, and be selectable by that exact guard owner.
It also verifies the function ACL: only `postgres`, the isolated schema owner,
and the existing private `multiplan_recovery_isolated_executor` can have
EXECUTE; the owner and private executor must have it, while PUBLIC, `anon`,
`authenticated`, and `service_role` must not. The new R5 executor is not given
direct EXECUTE on the guard: it invokes only its allowlisted SECURITY DEFINER
RPCs, which perform the owner check internally. An arbitrary BYPASSRLS role is
not accepted. This removes the false preflight block, but it does not prove
installation or runtime acceptance; no remote preflight has been run by this
change.

## Trust boundary: JWT versus PostgreSQL claims

The candidate HTTP workers validate the bearer through Supabase Auth, then use
the exact same bearer for a read-only `plan_runs` request under RLS. They derive
the actor from the Auth response and reject caller-supplied owner/claim fields.
Only after those checks does the server open its LAB-only database connection
and set transaction-local `request.jwt.claim.sub` / `request.jwt.claims`.

Those PostgreSQL settings are ordinary session GUCs. PostgreSQL does not
cryptographically attest that the verified worker set them. Anyone who obtains
either restricted DB login credential can connect, set a different `sub`, and
invoke its granted SECURITY DEFINER RPCs. The SQL functions' owner checks then
trust that GUC. Thus the boundary is: a valid Supabase JWT is verified by the
trusted Edge worker; the database trusts possession of the server-only DB
credential and the fixed worker code. It is not a defense against compromise
of that credential or arbitrary SQL access as that login.

Controls required for any eventual acceptance:

- Keep each DB credential only in the matching Edge Function secret store; no
  browser, logs, build artifact, or shared environment.
- Use the separate canonical/checkpoint logins, `NOINHERIT`, no admin options,
  no direct table privileges, and only the exact RPC allowlists below.
- Reject body-provided owner, `sub`, claims, SQL, database/schema/function
  names, and unknown fields. Never derive identity from request JSON.
- Restrict each function to LAB and exact DB hostname with TLS verification;
  no fallback to production or legacy schema. Rotate/remove credentials at
  test close.
- Include a negative direct-DB test that attempts `set_config` with the other
  teacher's UUID. The expected security finding is that a holder of the DB
  credential can forge this GUC; do not label that test PASS for anti-spoofing.
  Acceptance must explicitly accept this worker-secret trust model, or the
  contract must be redesigned to use a verifiable signed actor assertion / a
  database-authenticated JWT path before deployment.

## `read_stage_attempt` privacy contract

The helper is additive and is created by the consolidated install script. It
first invokes `assert_live_plan_run_owner(p_run)`, whose SQLSTATE and message
are the same `42501 / RECOVERY_FORBIDDEN` for an absent run and a run owned by
someone else. Only after that succeeds does it select by the full tuple
`run_id`, `attempt_id`, and authenticated actor `owner_id`, using `FOR SHARE`.
For an already-owned run, an absent attempt or an attempt ID belonging to
another run returns the same SQL `NULL`; it does not return foreign metadata.
The returned object contains binding/version/revision metadata and hashes, not
the original source bodies or checkpoint payload. It must still be treated as
private owner data and is reachable only by the checkpoint executor RPC.

The HTTP harness already maps an inaccessible run to the same
`LAB_OWNED_RUN_NOT_FOUND` response for foreign and nonexistent run IDs. Invalid
JWTs are rejected before database access. A same-owner run with an absent
attempt is distinguished from an inaccessible run only after ownership has
been proven, which does not reveal another teacher's resource existence.

## Exact local files

- Read-only fail-closed preflight: `artifacts/stage7-r5/preflight-readonly.sql`
- One-transaction proposed install: `artifacts/stage7-r5/install-r5.proposed.sql`
- Read-only ACL/catalog audit: `artifacts/stage7-r5/audit-roles.proposed.sql`
- Proposed rollback/access revocation: `artifacts/stage7-r5/rollback-roles.proposed.sql`
- Existing fragments `provision-roles.proposed.sql` and
  `read-stage-attempt.proposed.sql` are retained for review but explicitly
  superseded; do not run them separately.
- Candidate code/manifests: `supabase/functions/multiplan-stage7-worker-canonical-r5-lab/`
  and `supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/`.

The read-only preflight verifies PostgreSQL 17, expected schema owner and
owner attributes, exact owner membership baseline, presence/owner of the 18
final6 functions, required signatures, absence of R5 role/helper conflicts,
absence of PUBLIC function EXECUTE, isolated-table RLS state, and the exact
certified `postgres`-owned live-run guard/ACL described above. It performs no
DML/DDL. The supplied catalog facts appear to satisfy the former false-block
condition, but the full preflight still needs to be executed read-only in LAB;
this local review is not a substitute for server catalog verification.

## Single controlled sequence, with authorization gates

1. **Human gate A — security review.** Review the GUC trust-boundary finding
   and accept it explicitly or require redesign. Confirm the actual guard
   catalog matches the exact final6 owner/definition/path/ACL checks. The
   supplied evidence suggests it does; any mismatch means stop. No remote
   installation is authorized by this package.
2. **Human gate B — read-only inspection.** Run
   `artifacts/stage7-r5/preflight-readonly.sql` using the exact authorized
   `postgres` installation session. Save only sanitized output. Any exception
   means stop; no grants or DDL.
3. **Human gate C — SQL installation approval.** Review the hash/diff of
   `artifacts/stage7-r5/install-r5.proposed.sql`, then authorize its execution
   separately. It creates two NOLOGIN executors, two LOGIN roles without
   passwords, exact one-to-one SET memberships, schema USAGE for executors,
   exact RPC grants, and `read_stage_attempt`. It creates a temporary NOLOGIN
   bridge for the owner, uses the chain within the transaction, then removes
   it before COMMIT. A failed guard or SQL statement rolls back all work.
4. **Human gate D — credentials/deployment.** Only after committed catalog
   verification, set each login secret out-of-band, then separately authorize
   deploying the two candidate functions under new names with `verify_jwt=true`
   and flags absent/disabled. Do not replace worker v18.
5. **Acceptance A/B.** Use two legitimate synthetic Auth sessions. For each,
   call Auth `/user` and `plan_runs` SELECT with the same JWT; prove own-run
   access and cross-owner denial. Invalid/expired tokens must cause zero DB
   calls. Test absent and foreign run IDs have identical external status/code.
   Then test canonical writes/reads and checkpoint create/acquire/append/read,
   including duplicate request ID, lost ACK after confirmed COMMIT, stale
   revision/fence, and `PENDING`/`UNKNOWN`; no provider is invoked.
6. **Claim-spoof probe.** Under separately approved isolated test credentials,
   attempt direct SQL `set_config('request.jwt.claim.sub', <other user>, true)`
   and call one owner RPC. Record whether it can impersonate. Given the current
   SQL, this is expected to demonstrate the GUC trust limit, not to pass an
   anti-spoof control. Do not run unless gate A explicitly accepts this test
   and its risk.
7. **Disable.** Remove/turn off each function's server flag first; verify the
   disabled response. Revoke/remove function secrets out-of-band and verify
   no new DB sessions can start. Do not delete synthetic checkpoint data.
8. **Human gate E — rollback approval.** Only then run
   `artifacts/stage7-r5/rollback-roles.proposed.sql`. It sets LOGIN roles
   NOLOGIN, revokes their executor memberships and exact function rights, and
   removes schema USAGE. It retains roles, functions, and evidence. Check for
   active sessions separately; this script does not terminate sessions. Any
   role/data deletion needs another authorization.
9. Re-run the read-only audit. Confirm no R5 memberships, logins are NOLOGIN,
   worker v18 and legacy schema are unchanged, and no R5 flags/secrets remain.

## Status

The specific owner/RLS preflight false block is corrected locally. Remote
provisioning, deployment, Auth/RLS acceptance, and writes remain **NO-GO**:
the read-only preflight has not been run against LAB with the revised checks;
the R5 roles and `read_stage_attempt(uuid,uuid)` are absent; the proposed
installer has not been executed; restricted-login `SET ROLE`, real Auth/RLS
A/B isolation, and durable write/read acceptance remain untested. The
PostgreSQL session-claim spoofing boundary remains a documented security risk
requiring an explicit trust decision or a redesigned verifiable actor
assertion. No remote action has been run by this work.
