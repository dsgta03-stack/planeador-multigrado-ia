-- PREPARED, NOT EXECUTED. psql -X -v ON_ERROR_STOP=1 -f this-file
-- On a fresh disposable DB named multiplan_recovery_test_* ONLY.
\set ON_ERROR_STOP on
\ir recovery-checkpoints-v1.fixture.sql
begin;
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$
declare
 id uuid:='30000000-0000-4000-8000-000000000001';
 run uuid:='10000000-0000-4000-8000-000000000001';
 worker_a uuid:='40000000-0000-4000-8000-000000000001';
 worker_b uuid:='40000000-0000-4000-8000-000000000002';
 lease jsonb; next_lease jsonb; s jsonb:=recovery_test.state(); family jsonb;
 fence bigint; rev bigint; raw text; readback jsonb;
begin
 perform multiplan_recovery.create_attempt(id,run,recovery_test.sources(),recovery_test.bindings(),recovery_test.versions());
 -- No owner argument. All ownership comes from the trusted request context.
 perform set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
 perform recovery_test.expect_failure(format('select multiplan_recovery.read_state(%L)',id),'RECOVERY_FORBIDDEN');
 perform recovery_test.expect_failure(format('select multiplan_recovery.acquire(%L,%L,0,%L::jsonb,%L::jsonb)',id,worker_a,recovery_test.bindings(),recovery_test.versions()),'RECOVERY_FORBIDDEN');
 perform set_config('request.jwt.claim.sub','',true);
 perform recovery_test.expect_failure(format('select multiplan_recovery.read_state(%L)',id),'RECOVERY_FORBIDDEN');
 perform set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
 perform recovery_test.expect_failure(format('select multiplan_recovery.acquire(%L,%L,0,%L::jsonb,%L::jsonb)',id,worker_a,recovery_test.bindings(),jsonb_set(recovery_test.versions(),'{code_version}','"obsolete"')),'RECOVERY_VERSION_OR_BINDING_MISMATCH');
 lease:=multiplan_recovery.acquire(id,worker_a,0,recovery_test.bindings(),recovery_test.versions(),300);
 fence:=(lease->>'fence')::bigint;
 -- Sequential exclusion check; TRUE simultaneous sessions are separate scripts.
 perform recovery_test.expect_failure(format('select multiplan_recovery.acquire(%L,%L,0,%L::jsonb,%L::jsonb)',id,worker_b,recovery_test.bindings(),recovery_test.versions()),'RECOVERY_BUSY');
 rev:=recovery_test.append(id,worker_a,fence,0,s);
 if rev<>1 then raise exception 'BAD_REVISION'; end if;
 readback:=multiplan_recovery.read_state(id);
 if readback->>'payload_sha256'<>encode(sha256(convert_to(readback->>'payload','UTF8')),'hex') then raise exception 'BAD_DIGEST'; end if;
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,0,%L::jsonb)',id,worker_a,fence,s),'STALE_RECOVERY_REVISION');
 raw:=jsonb_build_object('data',s,'digest',repeat('c',64))::text;
 perform recovery_test.expect_failure(format('select multiplan_recovery.append_state(%L,%L,%s,1,%L,%L)',id,worker_a,fence,raw,repeat('0',64)),'CHECKPOINT_DIGEST_MISMATCH');
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,1,%L::jsonb)',id,worker_a,fence,jsonb_set(s,'{snapshot}','{}')),'CHECKPOINT_BINDING_MISMATCH');
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,1,%L::jsonb)',id,worker_a,fence,jsonb_set(s,'{owner}','"20000000-0000-4000-8000-000000000002"')),'CHECKPOINT_BINDING_MISMATCH');
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,1,%L::jsonb)',id,worker_a,fence,jsonb_set(s,'{sources,curriculum}','{"altered":true}')),'CHECKPOINT_BINDING_MISMATCH');
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,1,%L::jsonb)',id,worker_a,fence,jsonb_set(s,'{snapshot,graph_hash}',to_jsonb(repeat('9',64)))),'CHECKPOINT_BINDING_MISMATCH');

 family:=jsonb_build_object('focus','WORKED','code_version',repeat('4',64),'input_hash',repeat('5',64),
 'request_id','sessiongraph-review-worked-50000000-0000-4000-8000-000000000001','status','PENDING');
 s:=jsonb_set(s,'{families,WORKED}',family);
 -- Failure AFTER operation insertion must roll back checkpoint, reservation and cursor.
 perform set_config('recovery_test.fail_write','on',true);
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,1,%L::jsonb)',id,worker_a,fence,s),'SIMULATED_WRITE_FAILURE');
 if (multiplan_recovery.read_state(id)->>'revision')::bigint<>1 then raise exception 'PARTIAL_COMMIT'; end if;
 perform set_config('recovery_test.fail_write','off',true);
 rev:=recovery_test.append(id,worker_a,fence,1,s); -- same ID succeeds: no orphan reservation
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,2,%L::jsonb,true)',id,worker_a,fence,jsonb_set(s,'{families,WORKED,request_id}','"sessiongraph-review-worked-50000000-0000-4000-8000-000000000002"')),'AMBIGUOUS_OPERATION_CANNOT_BE_REPLACED');
 s:=jsonb_set(s,'{families,WORKED,status}','"ACCEPTED"');
 rev:=recovery_test.append(id,worker_a,fence,rev,s);
 s:=jsonb_set(s,'{families,WORKED,status}','"COMPLETED"');
 s:=jsonb_set(s,'{families,WORKED,result}',jsonb_build_object('rows','[]'::jsonb,'provider',jsonb_build_object('focus','WORKED','request_id',family->>'request_id')));
 s:=jsonb_set(s,'{families,WORKED,result_hash}',to_jsonb(repeat('6',64)));
 rev:=recovery_test.append(id,worker_a,fence,rev,s);
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,%s,%L::jsonb)',id,worker_a,fence,rev,jsonb_set(s,'{families,WORKED,result,rows}','[{}]')),'TERMINAL_REVIEW_IS_IMMUTABLE');
 perform multiplan_recovery.release(id,worker_a,fence,rev);
 lease:=multiplan_recovery.acquire(id,worker_a,rev,recovery_test.bindings(),recovery_test.versions(),1);
 fence:=(lease->>'fence')::bigint;
 perform pg_sleep(1.1);
 perform recovery_test.expect_failure(format('select multiplan_recovery.renew(%L,%L,%s,%s)',id,worker_a,fence,rev),'STALE_RECOVERY_LEASE');
 perform recovery_test.expect_failure(format('select multiplan_recovery.release(%L,%L,%s,%s)',id,worker_a,fence,rev),'STALE_RECOVERY_LEASE');
 next_lease:=multiplan_recovery.acquire(id,worker_b,rev,recovery_test.bindings(),recovery_test.versions(),300);
 if (next_lease->>'fence')::bigint<=fence then raise exception 'FENCE_NOT_MONOTONIC'; end if;
 perform recovery_test.expect_failure(format('select recovery_test.append(%L,%L,%s,%s,%L::jsonb)',id,worker_a,fence,rev,s),'STALE_RECOVERY_LEASE');
 rev:=recovery_test.append(id,worker_b,(next_lease->>'fence')::bigint,rev,s);
 perform multiplan_recovery.release(id,worker_b,(next_lease->>'fence')::bigint,rev);
 -- No table bypass even by an authorized executor.
 perform recovery_test.expect_failure('update multiplan_recovery.checkpoints set payload=''{}''','42501');
 raise notice 'SEQUENTIAL_STORAGE_CASES_PASSED (only if this script actually executes)';
end $$;
reset role;
-- Even administrator updates to existing version rows hit the immutability trigger.
select recovery_test.expect_failure('update multiplan_recovery.checkpoints set payload=''{}''','IMMUTABLE_RECOVERY_RECORD');
rollback;
-- Schema/helpers remain solely for the separate concurrent-session test.
