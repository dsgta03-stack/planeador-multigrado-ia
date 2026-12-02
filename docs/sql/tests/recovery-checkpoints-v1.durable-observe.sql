-- Run in another connection, also after restarting the disposable cluster.
\set ON_ERROR_STOP on
begin;
set local role multiplan_recovery_executor;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$
declare r jsonb; s jsonb;
begin
 r:=multiplan_recovery.read_state('30000000-0000-4000-8000-000000000007');
 s:=(r->>'payload')::jsonb->'data';
 if (r->>'revision')::bigint<>1 or s->'families'->'WORKED'->>'status'<>'PENDING'
 or s->'families'->'WORKED'->>'request_id'<>'sessiongraph-review-worked-70000000-0000-4000-8000-000000000001'
 then raise exception 'RESERVATION_NOT_DURABLE'; end if;
 raise notice 'RESERVATION_DURABLE_SAME_ID_NO_REVIEW_RESENT';
end $$;
commit;
