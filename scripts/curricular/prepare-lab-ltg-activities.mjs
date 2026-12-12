import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('../../recovery/curricular-source/ltg-activities.source-manifest.json', import.meta.url), 'utf8'));
const sha256 = value => createHash('sha256').update(value, 'utf8').digest('hex');
const digestPattern = /^[a-f0-9]{64}$/;
const columns = [
  'id', 'project_id', 'activity_order', 'page_start', 'page_end', 'activity_type',
  'title', 'activity_summary', 'organization', 'materials', 'guiding_questions',
  'evidence_or_record', 'product_contribution', 'semantic_tags', 'source_excerpt',
  'verification_status', 'source_file_id', 'extraction_method', 'verified_at', 'created_at',
];
const stages = columns.join(', ');
const updates = columns.slice(1).map(name => `${name}=source.${name}`).join(', ');
const reject = code => { throw Error(code); };

export function validateActivityExport(input, expected = manifest) {
  const lines = input.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  if (lines.length !== expected.row_count || sha256(lines.join('\n')) !== expected.sha256) reject('LTG_EXPORT_DIGEST_MISMATCH');
  const projects = new Set();
  const slots = new Set();
  const records = lines.map((line, offset) => {
    const row = JSON.parse(line);
    if (Object.keys(row).length !== columns.length || columns.some(name => !Object.hasOwn(row, name)) ||
      row.id !== expected.first_id + offset || !Number.isInteger(row.activity_order) || row.activity_order < 1 ||
      typeof row.project_id !== 'string' || !row.project_id || row.verification_status !== 'verified' ||
      typeof row.source_file_id !== 'string' || !row.source_file_id || typeof row.source_excerpt !== 'string' || !row.source_excerpt ||
      !Array.isArray(row.semantic_tags) || row.semantic_tags.some(tag => typeof tag !== 'string')) reject('LTG_EXPORT_ROW_INVALID');
    const slot = JSON.stringify([row.project_id, row.activity_order]);
    if (slots.has(slot)) reject('LTG_EXPORT_DUPLICATE_PROJECT_ORDER');
    slots.add(slot);
    projects.add(row.project_id);
    return row;
  });
  if (projects.size !== expected.project_count || records.at(-1).id !== expected.last_id) reject('LTG_EXPORT_COVERAGE_MISMATCH');
  return lines;
}

export function buildActivityImport(input, expected = manifest) {
  if (expected.target_project_ref !== 'uttzuegoegquowakyfoh' ||
    !digestPattern.test(expected.sha256) || !expected.lab_baseline.length ||
    expected.lab_baseline.some(([id, digest]) => !/^[1-9][0-9]*$/.test(id) || !digestPattern.test(digest))) reject('LTG_MANIFEST_INVALID');
  const lines = validateActivityExport(input, expected);
  const baseline = expected.lab_baseline.map(([id, hash]) => `(${id}, '${hash}')`).join(', ');
  const records = `[${lines.join(',\n')}]`;
  let tag = '$ltg_export$';
  while (records.includes(tag)) tag = tag.replace(/\$$/, '_$');
  return `-- LTG consolidation candidate. Requires reviewed LAB-only connection and backup.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '5s';
DO $target$
BEGIN
  IF current_setting('multiplan.target_project_ref', true) IS DISTINCT FROM 'uttzuegoegquowakyfoh'
    OR current_user <> 'postgres' THEN RAISE EXCEPTION 'LTG_TARGET_NOT_AUTHORIZED'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.ltg_project_activities'::regclass)
    OR NOT has_table_privilege('authenticated','public.ltg_project_activities','SELECT')
    OR has_any_column_privilege('anon','public.ltg_project_activities','SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('anon','public.ltg_project_activities','DELETE,TRUNCATE,TRIGGER')
    OR has_any_column_privilege('authenticated','public.ltg_project_activities','INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated','public.ltg_project_activities','DELETE,TRUNCATE,TRIGGER')
    OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ltg_project_activities'
       AND cmd='SELECT' AND roles=ARRAY['authenticated']::name[] AND qual='(lower(verification_status) = ''verified''::text)')
    OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='ltg_project_activities') <> 1
  THEN RAISE EXCEPTION 'LTG_RLS_OR_GRANTS_MISMATCH'; END IF;
END
$target$;
LOCK TABLE public.projects_ltg IN SHARE MODE;
LOCK TABLE public.ltg_project_activities IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE ltg_import_rows ON COMMIT DROP AS
SELECT ${stages} FROM jsonb_populate_recordset(NULL::public.ltg_project_activities,${tag}${records}${tag}::jsonb);
ALTER TABLE ltg_import_rows ADD PRIMARY KEY (id), ADD UNIQUE (project_id, activity_order);
DO $reconcile$
DECLARE live_count integer; live_hash text;
BEGIN
  IF EXISTS (SELECT 1 FROM ltg_import_rows s LEFT JOIN public.projects_ltg p USING (project_id) WHERE p.project_id IS NULL)
  THEN RAISE EXCEPTION 'LTG_PARENT_PROJECT_MISSING'; END IF;
  SELECT count(*), encode(sha256(convert_to(string_agg(to_jsonb(a)::text,E'\\n' ORDER BY id),'UTF8')),'hex')
    INTO live_count, live_hash FROM public.ltg_project_activities a;
  IF live_count = ${expected.row_count} AND live_hash = '${expected.sha256}' THEN RETURN; END IF;
  IF live_count <> ${expected.lab_baseline.length} OR EXISTS (
    SELECT 1 FROM (VALUES ${baseline}) AS approved(id,digest)
    LEFT JOIN public.ltg_project_activities a USING (id)
    LEFT JOIN ltg_import_rows source ON source.id=approved.id AND source.project_id=a.project_id
       AND source.activity_order=a.activity_order
    WHERE source.id IS NULL OR encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex') IS DISTINCT FROM approved.digest
  ) THEN RAISE EXCEPTION 'LTG_LAB_BASELINE_MISMATCH'; END IF;
  UPDATE public.ltg_project_activities a SET ${updates}
  FROM ltg_import_rows source WHERE a.id=source.id;
  INSERT INTO public.ltg_project_activities (${stages})
    SELECT ${columns.map(name => 'source.'+name).join(', ')} FROM ltg_import_rows source
    WHERE NOT EXISTS (SELECT 1 FROM public.ltg_project_activities a WHERE a.id=source.id);
  SELECT count(*), encode(sha256(convert_to(string_agg(to_jsonb(a)::text,E'\\n' ORDER BY id),'UTF8')),'hex')
    INTO live_count, live_hash FROM public.ltg_project_activities a;
  IF live_count <> ${expected.row_count} OR live_hash IS DISTINCT FROM '${expected.sha256}'
  THEN RAISE EXCEPTION 'LTG_POST_IMPORT_DIGEST_MISMATCH'; END IF;
END
$reconcile$;
COMMIT;
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw Error('Usage: node prepare-lab-ltg-activities.mjs source.ndjson output.sql');
  try {
    writeFileSync(output, buildActivityImport(readFileSync(input, 'utf8')), { flag: 'wx' });
    console.log('LTG_IMPORT_CANDIDATE_PREPARED');
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'LTG_IMPORT_PREPARATION_FAILED');
    process.exitCode = 1;
  }
}
