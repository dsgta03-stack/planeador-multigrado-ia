-- Proposed LAB-only SQL fix (review artifact; requires explicit authorization before applying to uttzuegoegquowakyfoh).
-- Target: multiplan_recovery_isolated.read_canonical_context(uuid, uuid)
-- Administrative mechanism:
--   Uses the existing Codex PostgreSQL 17 ephemeral bridge pattern (ADMIN FALSE,
--   INHERIT FALSE, SET TRUE) inside a single transaction so postgres does not
--   self-grant SET/ADMIN or acquire schema CREATE privileges. The bridge role
--   is revoked and dropped before COMMIT.
-- Rationale:
--   assert_worker_identity(p_run, p_attempt) and assert_live_plan_run_owner(p_run) already
--   verify the signed R5 identity assertion and live public.plan_runs ownership (FOR SHARE).
--   Previously, checking "not exists(run_bindings where run_id=p_run and owner_id=actor)"
--   raised RECOVERY_FORBIDDEN (42501) even for a live-owned GENERATING run whose
--   put_canonical_context has not executed yet (zero rows in run_bindings), making
--   "if not found then return null;" unreachable and blocking both the signed window
--   probe and initial canonical-context preparation.
-- Security preserved:
--   - Any stale or cross-owner run_bindings row (owner_id IS DISTINCT FROM actor) still
--     raises RECOVERY_FORBIDDEN (42501).
--   - Non-owners, deleted runs, or transferred runs are rejected earlier by
--     assert_live_plan_run_owner(p_run).
--   - Owner (multiplan_recovery_isolated_owner), SECURITY DEFINER, fixed search_path,
--     function ACLs, and postgres's set_option=false / inherit_option=false remain unchanged.

BEGIN;

DO $$ BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'R5_BRIDGE_REQUIRES_POSTGRES';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'multiplan_recovery_isolated'
      AND p.proname = 'read_canonical_context'
      AND pg_get_userbyid(p.proowner) = 'multiplan_recovery_isolated_owner'
  ) THEN
    RAISE EXCEPTION 'R5_READ_CANONICAL_CONTEXT_PREREQUISITE_MISSING';
  END IF;
END $$;

CREATE ROLE multiplan_stage7_r5_read_ctx_fix_installer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT multiplan_recovery_isolated_owner TO multiplan_stage7_r5_read_ctx_fix_installer WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT multiplan_stage7_r5_read_ctx_fix_installer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
SET LOCAL ROLE multiplan_stage7_r5_read_ctx_fix_installer;
SET LOCAL ROLE multiplan_recovery_isolated_owner;

CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.read_canonical_context(p_run uuid, p_attempt uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'multiplan_recovery_isolated', 'pg_temp'
AS $function$
declare c multiplan_recovery_isolated.canonical_contexts;
begin
 perform set_config('multiplan.r5.rpc_scope','read_canonical_context',true);
 perform multiplan_recovery_isolated.assert_worker_identity(p_run,p_attempt);

 if multiplan_recovery_isolated.verified_actor_uid() is null then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 perform multiplan_recovery_isolated.assert_live_plan_run_owner(p_run);
 if exists(select 1 from multiplan_recovery_isolated.run_bindings where run_id=p_run and owner_id is distinct from multiplan_recovery_isolated.verified_actor_uid()) then raise exception 'RECOVERY_FORBIDDEN' using errcode='42501'; end if;
 if not exists(select 1 from multiplan_recovery_isolated.run_bindings where run_id=p_run and owner_id=multiplan_recovery_isolated.verified_actor_uid()) then return null; end if;
 select * into c from multiplan_recovery_isolated.canonical_contexts where run_id=p_run;
 if not found then return null; end if;
 if c.initial_attempt_id is distinct from p_attempt then raise exception 'CANONICAL_CONTEXT_ATTEMPT_MISMATCH'; end if;
 if encode(sha256(convert_to(c.payload,'UTF8')),'hex') is distinct from c.payload_sha256 then
 raise exception 'CANONICAL_CONTEXT_CORRUPT'; end if;
 return jsonb_build_object('payload',c.payload,'payload_sha256',c.payload_sha256);
end $function$;

RESET ROLE;
REVOKE multiplan_recovery_isolated_owner FROM multiplan_stage7_r5_read_ctx_fix_installer;
REVOKE multiplan_stage7_r5_read_ctx_fix_installer FROM postgres;
DROP ROLE multiplan_stage7_r5_read_ctx_fix_installer;

COMMIT;
