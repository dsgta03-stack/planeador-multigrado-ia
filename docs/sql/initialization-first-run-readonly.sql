-- Read only. Replace NULL placeholders only in the authorized SQL editor.
-- Do not include tokens or personal information. UUIDs are configuration identifiers.
WITH parameters AS (
 SELECT NULL::uuid AS test_run_id, NULL::uuid AS verified_teacher_id
)
SELECT r.run_id,
       r.user_id = p.verified_teacher_id AS owner_matches,
       r.request_hash, r.status, r.engine_version, r.retrieval_version,
       r.input_json = '{"test_marker":"MULTIPLAN_PREFLIGHT_PERSISTENCE_TEST_V1","purpose":"Synthetic persistence protocol only; no planning or curriculum"}'::jsonb AS exact_synthetic_input,
       r.request_hash ~ '^[a-f0-9]{64}$' AS hash_format_valid
FROM public.plan_runs r CROSS JOIN parameters p
WHERE r.run_id = p.test_run_id;

WITH parameters AS (SELECT NULL::uuid AS test_run_id)
SELECT count(*) AS matching_uuid_rows
FROM public.plan_runs r CROSS JOIN parameters p WHERE r.run_id = p.test_run_id;

SELECT count(*) AS total_preflight_rows
FROM public.plan_runs WHERE retrieval_version = 'PLAN_RUN_PREFLIGHT_V1';

SELECT count(*) AS synthetic_test_rows
FROM public.plan_runs
WHERE input_json ->> 'test_marker' = 'MULTIPLAN_PREFLIGHT_PERSISTENCE_TEST_V1';
-- Counts under teacher RLS cover only visible rows, not global absence.
-- Re-read the same request_hash after200/409/shutdown. This checks immutability,
-- not an independent recomputation of the server's canonical input digest.
