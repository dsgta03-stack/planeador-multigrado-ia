-- Start while session A is sleeping. Expect wait, then RECOVERY_BUSY after A commits.
\set ON_ERROR_STOP on
select pg_backend_pid() as session_b_backend;
begin;
set local lock_timeout='15s';
set local statement_timeout='20s';
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
select recovery_test.expect_failure(
 $$select multiplan_recovery.acquire('30000000-0000-4000-8000-000000000009',
 '40000000-0000-4000-8000-000000000002',0,recovery_test.bindings(),recovery_test.versions(),60)$$,
 'RECOVERY_BUSY');
commit;
