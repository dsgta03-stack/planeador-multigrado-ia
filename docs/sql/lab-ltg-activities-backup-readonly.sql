-- Future LAB backup only, using the verified project connection. Output raw NDJSON.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT to_jsonb(a)::text FROM public.ltg_project_activities AS a ORDER BY a.id;
COMMIT;
