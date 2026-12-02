# Stage 7 R5 — catalog evidence and installation decision (2026-11-25)

This supplement records the LAB catalog facts supplied by the operator for the
R5 review. Codex did not connect to Supabase or execute SQL for this review.

## Frozen artifacts

- Frozen review bundle `artifacts/stage7-r5-review-authorization-final3-20261125.zip`
  SHA-256: `6602adc8eb13aaaa07a85f489f6a3e41d0487446c98bc00f037c8cb55a2f2ab7`.
- Installed SQL final6 SHA-256:
  `de3b0043c0da8acca43afe79d2ca44058f06982b041e93ab5b5ecc09a2f71255`.
- The exact SQL source is
  `artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql`.
- No bytes in final3 or final6 were changed.

## Supplied live-catalog evidence

The operator reports that LAB's
`multiplan_recovery_isolated.assert_live_plan_run_owner(uuid)` has owner
`postgres`, language `plpgsql`, return type `void`, `SECURITY DEFINER`, and
`search_path=pg_catalog, pg_temp`. The reported SHA-256 of the complete
`pg_get_functiondef` output is
`47e7e361f1440fcb9679114399500321a03f7b6826c60172158ed3824153262a`.
Reported EXECUTE ACL principals are only `postgres`,
`multiplan_recovery_isolated_owner`, and
`multiplan_recovery_isolated_executor`; `anon`, `authenticated`, and
`service_role` lack EXECUTE. `public.plan_runs` is owned by `postgres`, has
RLS enabled and FORCE disabled, and the guard owner can select it. The four
R5 roles/logins and `read_stage_attempt(uuid,uuid)` are absent.

These facts align with the corrected guard checks in the proposed preflight:
the check pins the role `postgres`, its BYPASSRLS attribute, function owner,
signature, language, return type, SECURITY DEFINER mode, argument name,
volatility/strictness/parallel properties, fixed search path, exact normalized
body from final6, table ownership/RLS/select capability, and the function ACL.
It does not accept an arbitrary BYPASSRLS owner. The reported function hash is
recorded as external evidence; the SQL preflight compares the body and catalog
properties directly and does not independently calculate that digest.

The operator also reports that `postgres` has CREATEROLE and ADMIN OPTION on
the schema owner but lacks SET OPTION and direct CREATE on the schema. This is
why the candidate uses a temporary, non-login bridge inside one transaction.

## Local audit finding and correction

The reviewed preflight and install guards had required the install session's
membership in the schema owner to have ADMIN OPTION and no SET OPTION, but did
not require `inherit_option=false`. That left the install precondition less
precise than the documented ADMIN-only bridge assumption. The local proposed
preflight, installer, and rollback guards now require the exact membership
shape: current installer member, ADMIN true, INHERIT false, SET false. The
preflight also requires this to be the sole membership to the schema owner.
The frozen final3 ZIP is unchanged; this source correction requires a
separately named review bundle if the corrected scripts are to be submitted.

After the operator reported a successful corrected read-only preflight in LAB,
two further compatibility corrections were requested. Body normalization now
collapses whitespace before trimming both the catalog body and the certified
body, in both the preflight and installer. Function ownership validation now
exempts only the exact OID of `assert_live_plan_run_owner(uuid)`, whose
legitimate owner is `postgres`; every other isolated-schema function must
remain owned by `multiplan_recovery_isolated_owner`. The installer mirrors the
preflight rule and independently checks the guard's certified owner and body.
Rollback does not require function ownership to disable logins and revoke
executor rights; it retains its separate exact installer-membership guard.

These latest changes are local and statically tested only. The earlier
successful LAB preflight does not validate these later bytes; the revised
preflight and installation are not marked PASS in LAB.

## Installer and privilege boundary

The proposed installer is one transaction. Its initial guard checks the
authorized `postgres` session, exact final6 schema marker/function inventory,
guard definition and ACL, RLS state, and absence of conflicting R5 names. It
creates two `NOLOGIN`, `NOINHERIT`, non-administrative executors and two
matching restricted logins with no password set by SQL. Each login gets only
`SET` membership in its own executor. The executors receive schema `USAGE`,
no direct table privileges, and exact RPC allowlists: three canonical RPCs
for the canonical worker and the checkpoint RPCs plus `read_stage_attempt`
for the harness.

The temporary `multiplan_stage7_r5_installer` is `NOLOGIN`, `NOINHERIT`, and
non-administrative. The script grants it only `SET` on the isolated schema
owner, grants the installer session a temporary `SET` path to that bridge,
uses the chain to create the helper as schema owner, then resets role, revokes
both membership edges, drops the bridge, and commits. The rollback first makes
both logins `NOLOGIN`, removes their executor memberships and exact RPC/schema
rights using the same temporary bridge, removes the bridge before commit, and
retains tables/data. It does not terminate existing sessions; those require a
separate audit and authorization.

This is a code review of the SQL text, not proof that managed Supabase accepts
every role-membership operation. Any failed statement should abort the
transaction; the installer must be executed as a single script and never in
fragments.

## PostgreSQL claim spoofing decision

The SQL actor helper reads `request.jwt.claim.sub` / `request.jwt.claims`.
Those are ordinary PostgreSQL session settings, not cryptographically signed
database assertions. The trusted Edge worker verifies the bearer through
Supabase Auth, uses the same bearer for the `plan_runs` RLS ownership read,
derives the actor from Auth, and only then sets transaction-local claims.
However, a holder of either worker database credential can connect directly,
set a different claim, and invoke that login's allowed SECURITY DEFINER RPCs.

Least-privilege logins, TLS, fixed LAB endpoint, no browser exposure, no SQL
endpoint, narrow RPC allowlists, short-lived test credentials, and rotation
reduce likelihood and blast radius. They do not prevent a credential holder
from spoofing the GUC. This trust model is acceptable only for a deliberately
isolated LAB acceptance where the operator explicitly accepts that credential
boundary and uses synthetic teacher accounts/data. It is **not sufficient as
an independent database-enforced tenant identity boundary for production**.
Production use requires redesign so the database verifies a signed actor
assertion or authenticates the teacher JWT itself before trusting ownership.

## Acceptance sequence and authorization gates

1. **Security gate:** explicitly accept the LAB-only database-credential/GUC
   trust model above. Otherwise stop and redesign before installation.
2. **Read-only gate:** run the corrected
   `artifacts/stage7-r5/preflight-readonly.sql` against LAB as the authorized
   `postgres` installation session. Retain sanitized output only. Require the
   exact guard metadata/body/ACL and exact ADMIN-only membership; any failure
   stops all writes.
3. **Install gate:** separately authorize and run the corrected
   `install-r5.proposed.sql` as one transaction. Record its file hash before
   execution. On any error, confirm rollback and do not retry fragments.
4. **Catalog gate:** run `audit-roles.proposed.sql`; verify two exact LOGIN to
   executor SET edges, no excess memberships, no worker table access, exact
   callable RPC inventories, no temporary bridge, correct helper owner/mode,
   and no changes to final6 or the legacy schema.
5. **Credential/deploy gate:** separately authorize out-of-band credentials
   for the two new LAB functions and deployment under independent names with
   `verify_jwt=true`, recovery disabled by default, and no changes to worker
   v18. Never put DB passwords in SQL, ZIPs, logs, or the browser.
6. **A/B Auth and RLS gate:** use two legitimate synthetic Auth users. For each,
   validate the same JWT with Auth `/user` and read `plan_runs` using that same
   bearer. A must access only A's run; B only B's; invalid/expired JWT must
   cause zero DB calls. Foreign and nonexistent run IDs must have the same
   external denial. This proves the HTTP path, not resistance to compromised
   DB credentials.
7. **Persistence gate:** with synthetic data and no AI providers, test
   canonical put/read, attempt creation, lease, checkpoint append/read,
   duplicate request reconciliation, lost ACK after COMMIT, stale revision
   and fencing rejection, and PENDING/UNKNOWN fail-closed behavior. Verify
   persisted IDs/hashes and no duplicate operation.
8. **Spoof boundary gate:** only under separately authorized synthetic LAB
   credentials, demonstrate whether direct SQL can change the actor GUC and
   call an owner RPC. Expected with this contract: spoofing is possible for a
   credential holder. Record it as a limitation, never as an anti-spoof PASS.
9. **Disable/rollback gate:** disable function flags first, verify disabled
   responses, remove DB credentials out of band, inspect active sessions, then
   separately authorize rollback. Run the role audit again. No records are
   deleted by rollback.

## Decision

**NO-GO for remote installation at present.** The supplied guard evidence
removes the former owner/RLS false block, and the local bridge membership check
is now stricter. But the corrected preflight has not run in LAB, the four R5
roles/helper are still absent, managed PostgreSQL has not accepted the bridge
transaction, and neither restricted-login `SET ROLE` nor real A/B
Auth/RLS/persistence acceptance has been demonstrated. Additionally, the
GUC-spoof boundary needs explicit LAB risk acceptance. This report authorizes
no remote action.
