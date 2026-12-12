-- Execute only on the verified original connection, after export authorization.
-- psql -X -q -A -t -v ON_ERROR_STOP=1 emits one PostgreSQL JSONB row per line.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT to_jsonb(a)::text AS row_json
FROM public.ltg_project_activities AS a
ORDER BY a.id;
COMMIT;
