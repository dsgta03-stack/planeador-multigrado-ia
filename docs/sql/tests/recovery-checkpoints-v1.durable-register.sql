-- Real local PostgreSQL test. Commit the reservation BEFORE a separate reader
-- may authorize the simulated send. No provider/HTTP invocation in this file.
\set ON_ERROR_STOP on
begin;
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$
declare id uuid:='30000000-0000-4000-8000-000000000007';
 holder uuid:='40000000-0000-4000-8000-000000000007'; lease jsonb; s jsonb:=recovery_test.state();
begin
 perform multiplan_recovery.create_attempt(id,'10000000-0000-4000-8000-000000000001',recovery_test.sources(),recovery_test.bindings(),recovery_test.versions());
 lease:=multiplan_recovery.acquire(id,holder,0,recovery_test.bindings(),recovery_test.versions(),300);
 s:=jsonb_set(s,'{families,WORKED}',jsonb_build_object('focus','WORKED','status','PENDING',
 'code_version',repeat('4',64),'input_hash',repeat('5',64),
 'request_id','sessiongraph-review-worked-70000000-0000-4000-8000-000000000001'));
 perform recovery_test.append(id,holder,(lease->>'fence')::bigint,0,s);
end $$;
commit;
\echo WRITER_COMMITTED
