do $$ begin
 if not has_schema_privilege('stage7_installer','auth','USAGE')
 or has_schema_privilege('stage7_installer','auth','USAGE WITH GRANT OPTION')
 or not has_function_privilege('stage7_installer','auth.uid()','EXECUTE')
 or has_function_privilege('stage7_installer','auth.uid()','EXECUTE WITH GRANT OPTION')
 then raise exception 'MANAGED_FIXTURE_NOT_REPRODUCED'; end if;
 if has_schema_privilege('multiplan_recovery_owner','auth','USAGE')
 or has_function_privilege('multiplan_recovery_owner','auth.uid()','EXECUTE')
 then raise exception 'AUTH_PRIVILEGES_UNEXPECTEDLY_DELEGATED'; end if;
 if (select prosecdef from pg_proc where oid='multiplan_recovery.verified_actor_uid()'::regprocedure)
 then raise exception 'HELPER_MUST_BE_INVOKER'; end if;
 if exists(select 1 from pg_proc p where p.pronamespace='multiplan_recovery'::regnamespace and p.prosrc like '%auth.uid()%')
 then raise exception 'PRIVATE_AUTH_DEPENDENCY'; end if;
end $$;
begin;
set local role multiplan_recovery_owner;
do $$ begin
 if multiplan_recovery.verified_actor_uid() is not null then raise exception 'MISSING_CLAIMS_MUST_BE_NULL'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002"}',true);
do $$ begin
 if multiplan_recovery.verified_actor_uid() <> '20000000-0000-4000-8000-000000000002'::uuid
 then raise exception 'JSON_CLAIMS_NOT_READ'; end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
do $$ begin
 if multiplan_recovery.verified_actor_uid() <> '20000000-0000-4000-8000-000000000001'::uuid
 then raise exception 'SUB_PRECEDENCE_CHANGED'; end if;
end $$;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if multiplan_recovery.verified_actor_uid() is distinct from '20000000-0000-4000-8000-000000000002'::uuid
 then raise exception 'EMPTY_SUB_JSON_FALLBACK_FAILED'; end if;
end $$;
select set_config('request.jwt.claim.sub','not-a-uuid',true);
do $$ begin
 begin perform multiplan_recovery.verified_actor_uid(); raise exception 'INVALID_UUID_ACCEPTED';
 exception when invalid_text_representation then null; end;
end $$;
rollback;
