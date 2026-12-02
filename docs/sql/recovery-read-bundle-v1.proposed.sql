-- Private additive RPC. One statement snapshot; does NOT acquire a lease or
-- approve any artifact. Existing expected-revision/fencing and gates still apply.
begin;
set local role multiplan_recovery_owner;
create function multiplan_recovery.read_bundle(p_run uuid,p_attempt uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,multiplan_recovery as $$
declare u uuid:=multiplan_recovery.verified_actor_uid(); b jsonb; c jsonb; a jsonb; s jsonb;
begin
 if u is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 -- All records, including operation reservations, are captured in THIS SELECT.
 select jsonb_build_object('bundle_version','RECOVERY_BUNDLE_V1','owner_id',u,
 'run_id',p.run_id,'attempt_id',a0.attempt_id,
 'canonical',jsonb_build_object('payload',c0.payload,'payload_sha256',c0.payload_sha256),
 'checkpoint',jsonb_build_object('revision',a0.revision,'bindings',a0.bindings,'versions',a0.versions,
 'payload',cp.payload,'payload_sha256',cp.payload_sha256,'finished',a0.finished),
 'operations',coalesce(ops.items,'[]'::jsonb)) into b
 from public.plan_runs p
 join multiplan_recovery.canonical_contexts c0 on c0.run_id=p.run_id and c0.owner_id=u
 join multiplan_recovery.attempts a0 on a0.run_id=p.run_id and a0.owner_id=u
 and a0.attempt_id=c0.initial_attempt_id
 left join multiplan_recovery.checkpoints cp on cp.attempt_id=a0.attempt_id and cp.revision=a0.revision
 left join lateral (select jsonb_agg(to_jsonb(o) order by o.request_id) items
 from multiplan_recovery.operations o where o.attempt_id=a0.attempt_id
 and o.registered_revision<=a0.revision) ops on true
 where p.run_id=p_run and p.user_id=u and a0.attempt_id=p_attempt;
 if b is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 c:=(b->'canonical'->>'payload')::jsonb; a:=b->'checkpoint';
 if c->'versions'->>'canonical_store' is distinct from 'POSTGRES_CANONICAL_V1'
 or a->'versions' is distinct from jsonb_build_object('checkpoint_version','PIPELINE_STAGE_CHECKPOINT_V1',
 'code_version',c->>'code_version','canonical_versions',c->'versions')
 then raise exception 'RECOVERY_VERSION_OR_BINDING_MISMATCH'; end if;
 if (a->>'revision')::bigint=0 then raise exception 'RECOVERY_CHECKPOINT_NOT_PERSISTED'; end if;
 if a->>'payload' is null then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 s:=(a->>'payload')::jsonb->'data';
 if encode(sha256(convert_to(b->'canonical'->>'payload','UTF8')),'hex') is distinct from b->'canonical'->>'payload_sha256'
 or encode(sha256(convert_to(a->>'payload','UTF8')),'hex') is distinct from a->>'payload_sha256'
 then raise exception 'CHECKPOINT_DIGEST_MISMATCH'; end if;
 if c->>'owner' is distinct from u::text or c->>'run_id' is distinct from p_run::text
 or a->'bindings'->>'owner' is distinct from u::text
 or a->'bindings'->>'run_id' is distinct from p_run::text
 or a->'bindings'->>'attempt_id' is distinct from p_attempt::text
 or a->'bindings'->>'canonical_context_hash' is distinct from b->'canonical'->>'payload_sha256'
 or a->'bindings'->>'sources_hash' is distinct from c->>'sources_hash'
 or a->'bindings'->'versions' is distinct from c->'versions'
 or a->'bindings'->>'code_version' is distinct from c->>'code_version'
 or s->'bindings' is distinct from a->'bindings' or s->'sources' is distinct from c->'sources'
 then raise exception 'RECOVERY_VERSION_OR_BINDING_MISMATCH'; end if;
 return b;
end $$;
revoke all on function multiplan_recovery.read_bundle(uuid,uuid) from public,anon,authenticated;
grant execute on function multiplan_recovery.read_bundle(uuid,uuid) to multiplan_recovery_executor;
reset role;
commit;
