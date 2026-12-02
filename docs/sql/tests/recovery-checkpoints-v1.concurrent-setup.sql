-- Run AFTER the sequential test, in the SAME isolated database. Unexecuted.
\set ON_ERROR_STOP on
begin;
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
select multiplan_recovery.create_attempt('30000000-0000-4000-8000-000000000009',
 '10000000-0000-4000-8000-000000000001',recovery_test.sources(),recovery_test.bindings(),recovery_test.versions());
commit;
