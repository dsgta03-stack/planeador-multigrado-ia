-- Package-only compatibility helper. NOT a JWT verifier or a public RPC.
-- Empty-sub fallback matches the MULTIPLAN-LAB behavior confirmed by the user.
-- Complete remote Auth DDL comparison remains required; no remote SQL is run here.
-- ONLY a private trusted worker may populate these transaction-local settings,
-- after existing Supabase Auth + owned plan_runs verification. SQL access is trusted.
set local role multiplan_recovery_owner;
alter default privileges in schema multiplan_recovery revoke execute on functions from public;
create function multiplan_recovery.verified_actor_uid()
returns uuid language sql stable security invoker
set search_path=pg_catalog,multiplan_recovery,pg_temp
as $$
 select nullif(coalesce(
   nullif(current_setting('request.jwt.claim.sub',true),''),
   (current_setting('request.jwt.claims',true)::jsonb ->> 'sub')
 ),'')::uuid
$$;
revoke all on function multiplan_recovery.verified_actor_uid() from public;
-- The plan_runs table owner must resolve the helper while creating its policy.
-- Temporary, transaction-only installation privileges, explicitly removed below.
do $$ begin
 execute format('grant usage on schema multiplan_recovery to %I',session_user);
 execute format('grant execute on function multiplan_recovery.verified_actor_uid() to %I',session_user);
end $$;
reset role;
