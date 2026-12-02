\set ON_ERROR_STOP on
begin;
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$
declare id uuid:='30000000-0000-4000-8000-000000000008';
 holder uuid:='40000000-0000-4000-8000-000000000008'; lease jsonb; s jsonb:=recovery_test.state();
begin
 perform multiplan_recovery.create_attempt(id,'10000000-0000-4000-8000-000000000001',recovery_test.sources(),recovery_test.bindings(),recovery_test.versions());
 lease:=multiplan_recovery.acquire(id,holder,0,recovery_test.bindings(),recovery_test.versions(),300);
 s:=jsonb_set(s,'{families,WORKED}',jsonb_build_object('focus','WORKED','status','PENDING',
 'code_version',repeat('4',64),'input_hash',repeat('5',64),
 'request_id','sessiongraph-review-worked-70000000-0000-4000-8000-000000000001'));
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,0,%L::jsonb)',
 id,holder,(lease->>'fence')::bigint,s),'23505');
 if (multiplan_recovery.read_state(id)->>'revision')::bigint<>0 then raise exception 'DUPLICATE_LEFT_PARTIAL_STATE'; end if;
 raise notice 'GLOBAL_REQUEST_ID_UNIQUENESS_VERIFIED';
end $$;
rollback;
