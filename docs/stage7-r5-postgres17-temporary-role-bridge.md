# R5 temporary-role bridge — PostgreSQL 17 correction

## Failure and correction

The authorized LAB installer failed with SQLSTATE `0LP01` at
`GRANT multiplan_stage7_r5_installer TO postgres WITH ADMIN TRUE, ...`.
PostgreSQL rejects granting ADMIN back to the grantor when that would create
an ADMIN-grant cycle. PostgreSQL 17 also automatically gives a CREATEROLE
role an ADMIN-only membership on a role it creates, with INHERIT and SET
disabled. That automatic membership is recorded as granted by the bootstrap
superuser and cannot be changed by the CREATEROLE role.

The corrected bridge adds a *separate* membership row:

```sql
GRANT multiplan_stage7_r5_installer TO postgres
  WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
```

The bridge itself receives only `SET TRUE` membership in the isolated schema
owner (`ADMIN FALSE`, `INHERIT FALSE`). Thus `postgres` can use the chain
`postgres -> temporary installer -> schema owner` for the two `SET LOCAL ROLE`
commands, without granting ADMIN on the bridge or adding worker memberships.
The temporary installer has no LOGIN or administrative role attributes.

Cleanup first resets to the original session role, revokes the explicit
schema-owner grant from the bridge and the explicit SET-only self-membership,
then drops the bridge role before COMMIT. Dropping the role removes the
automatic creator ADMIN membership too. The rollback script uses the same
membership shape and cleanup sequence. Its durable post-rollback state is
limited to the intended login disablement and removed executor access; it
does not remove checkpoint data.

References: [PostgreSQL 17 GRANT](https://www.postgresql.org/docs/17/sql-grant.html),
[Role Attributes](https://www.postgresql.org/docs/17/role-attributes.html),
[Role Membership](https://www.postgresql.org/docs/17/role-membership.html),
and [SET ROLE](https://www.postgresql.org/docs/17/sql-set-role.html).

## Reproducible test

`artifacts/stage7-r5/test-role-bridge-postgres17.sql` is a self-contained
test for a disposable PostgreSQL 17 cluster. Run as a disposable superuser
with `psql -X -v ON_ERROR_STOP=1 -f ...`. It creates only three uniquely
named test roles and one test schema inside a transaction; it simulates a
non-superuser CREATEROLE installer, asserts that the old ADMIN grant fails
with `0LP01`, adds the ADMIN-false/SET-true membership, verifies both catalog
rows, exercises the chained `SET ROLE`, revokes the explicit memberships,
checks the creator membership remains only until `DROP ROLE`, and asserts no
temporary role/membership remains before commit. It drops its test schema and
roles in the same transaction.

This Codex environment has no `psql`, `postgres`, `pg_ctl`, `initdb`, Docker,
or Podman executable. The SQL behavior test is therefore **NOT RUN** here.
Static tests and the PostgreSQL 17 documentation/source behavior support the
correction, but they are not a substitute for running that script against
PostgreSQL 17 before another LAB installation attempt.

## Status

The installer and rollback source now use ADMIN false on the temporary
self-membership. The previous final5 package remains unchanged. The corrected
candidate is separately packaged as final6 with an internal SHA-256 manifest.
No remote migration, grant, role creation, function deployment, or production
change was performed.
