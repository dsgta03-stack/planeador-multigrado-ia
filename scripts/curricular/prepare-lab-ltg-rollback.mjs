import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('../../recovery/curricular-source/ltg-activities.source-manifest.json', import.meta.url), 'utf8'));
const hash = value => createHash('sha256').update(value, 'utf8').digest('hex');
const digest = /^[a-f0-9]{64}$/;
const invalid = code => { throw Error(code); };

export function buildActivityRollback(backup, expected = manifest) {
  if (expected.target_project_ref !== 'uttzuegoegquowakyfoh' ||
      !Number.isSafeInteger(expected.row_count) || !digest.test(expected.sha256)) invalid('LTG_ROLLBACK_MANIFEST_INVALID');
  const lines = backup.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const baseline = new Map(expected.lab_baseline);
  if (!lines.length || lines.length !== baseline.size || baseline.size !== expected.lab_baseline.length) invalid('LTG_BACKUP_COUNT_MISMATCH');
  const rows = lines.map(line => ({ line, id: JSON.parse(line).id })).sort((a, b) => a.id - b.id);
  if (new Set(rows.map(r => r.id)).size !== baseline.size ||
    rows.some(({ id, line }) => !Number.isSafeInteger(id) || hash(line) !== baseline.get(String(id)))) invalid('LTG_BACKUP_DIGEST_MISMATCH');
  const baselineHash = hash(rows.map(x => x.line).join('\n'));
  const payload = '[\n' + rows.map(x => x.line).join(',\n') + '\n]';
  let tag = '$ltg_backup$';
  while (payload.includes(tag)) tag = tag.replace(/\$$/, '_$');
  const fields = [
    'project_id','activity_order','page_start','page_end','activity_type','title',
    'activity_summary','organization','materials','guiding_questions','evidence_or_record',
    'product_contribution','semantic_tags','source_excerpt','verification_status','source_file_id',
    'extraction_method','verified_at','created_at',
  ];
  const rowDigest = "encode(sha256(convert_to(string_agg(to_jsonb(a)::text,E'\\n' ORDER BY id),'UTF8')),'hex')";
  return `-- LAB only. Run before release, after quiescence and backup are verified.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '5s';
DO $guard$
BEGIN
  IF current_setting('multiplan.target_project_ref', true) IS DISTINCT FROM 'uttzuegoegquowakyfoh'
     OR current_setting('multiplan.ltg_rollback_before_use', true) IS DISTINCT FROM '1'
     OR current_user <> 'postgres'
  THEN RAISE EXCEPTION 'LTG_ROLLBACK_TARGET_NOT_AUTHORIZED'; END IF;
END
$guard$;
LOCK TABLE public.projects_ltg IN SHARE MODE;
LOCK TABLE public.ltg_project_activities IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE ltg_restore_rows ON COMMIT DROP AS
SELECT * FROM jsonb_populate_recordset(NULL::public.ltg_project_activities,${tag}${payload}${tag}::jsonb);
ALTER TABLE ltg_restore_rows ADD PRIMARY KEY (id), ADD UNIQUE (project_id, activity_order);
DO $restore$
DECLARE live_count integer; live_hash text;
BEGIN
  SELECT count(*),${rowDigest} INTO live_count, live_hash FROM public.ltg_project_activities a;
  IF live_count = ${rows.length} AND live_hash = '${baselineHash}' THEN RETURN; END IF;
  IF live_count <> ${expected.row_count} OR live_hash IS DISTINCT FROM '${expected.sha256}'
  THEN RAISE EXCEPTION 'LTG_ROLLBACK_CURRENT_STATE_MISMATCH'; END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE confrelid='public.ltg_project_activities'::regclass)
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.ltg_project_activities'::regclass AND NOT tgisinternal)
  THEN RAISE EXCEPTION 'LTG_ROLLBACK_EXTERNAL_DEPENDENCY'; END IF;
  DELETE FROM public.ltg_project_activities a WHERE NOT EXISTS (SELECT 1 FROM ltg_restore_rows r WHERE r.id=a.id);
  UPDATE public.ltg_project_activities a SET ${fields.map(field => `${field}=r.${field}`).join(', ')}
  FROM ltg_restore_rows r WHERE a.id=r.id;
  SELECT count(*),${rowDigest} INTO live_count, live_hash FROM public.ltg_project_activities a;
  IF live_count <> ${rows.length} OR live_hash IS DISTINCT FROM '${baselineHash}'
  THEN RAISE EXCEPTION 'LTG_ROLLBACK_POST_STATE_MISMATCH'; END IF;
END
$restore$;
COMMIT;
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [backup, destination] = process.argv.slice(2);
  try {
    if (!backup || !destination) invalid('LTG_ROLLBACK_INPUT_REQUIRED');
    writeFileSync(destination, buildActivityRollback(readFileSync(backup, 'utf8')), { flag: 'wx' });
    console.log('LTG_ROLLBACK_CANDIDATE_PREPARED');
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'LTG_ROLLBACK_PREPARATION_FAILED');
    process.exitCode = 1;
  }
}
