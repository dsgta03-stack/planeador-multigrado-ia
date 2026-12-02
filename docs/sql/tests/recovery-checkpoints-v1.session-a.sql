-- UNEXECUTED. Two INDEPENDENT psql connections required, not two calls in a mock.
\set ON_ERROR_STOP on
select pg_backend_pid() as session_a_backend;
begin;
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
select multiplan_recovery.acquire('30000000-0000-4000-8000-000000000009',
 '40000000-0000-4000-8000-000000000001',0,recovery_test.bindings(),recovery_test.versions(),60);
\echo SESSION_A_HOLDS_ROW_LOCK__START_SESSION_B_NOW
-- Barrier delay is TEST ONLY. Production must never hold a DB transaction over HTTP.
select pg_sleep(10);
commit;
