import { createHash } from "node:crypto";
import { buildActivityImport, validateActivityExport } from "./prepare-lab-ltg-activities.mjs";
import { buildActivityRollback } from "./prepare-lab-ltg-rollback.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const bin = process.env.MULTIPLAN_PG17_BIN || path.join(root, "artifacts/postgres-local-test-20261117/portable/pgsql/bin");
const psql = path.join(bin, "psql.exe");
const pgCtl = path.join(bin, "pg_ctl.exe");
const initdb = path.join(bin, "initdb.exe");
const sqlFiles = {
  schema: path.join(root, "artifacts/multiplan-curriculum-lab-empty-schema-20261201-install.sql"),
  metadata: path.join(root, "artifacts/r5-curricular-lab-pda-metadata-v1-proposed.sql"),
  functions: path.join(root, "artifacts/r5-curricular-lab-search-v1-proposed.sql"),
  projectsRpc: path.join(root, "recovery/curricular-source/sql/projects_for_pda.sql"),
  rollbackSearch: path.join(root, "artifacts/r5-curricular-lab-search-v1-rollback.sql"),
  import: path.join(root, "artifacts/r5-curricular-lab-import-20261203-v5.sql"),
};
const snapshotDir = path.join(root, "recovery/curricular-source/lab-preimport-snapshot-2026-12-03");
const fail = (message) => { throw new Error(message); };
let progressPath = "";
let lastProgress = "before-init";
const progress = (name) => { lastProgress = name; const line = `R5_PG17_STAGE:${name}\n`; if (progressPath) appendFileSync(progressPath, line); process.stderr.write(line); };

function exec(file, args, options = {}) {
  const result = spawnSync(file, args, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 120000, ...options });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

async function freeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function parseJson(bytes) {
  let text = bytes.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return JSON.parse(text);
}

function dollarQuote(value, suffix) {
  let index = 0;
  let tag;
  do { tag = `$seed_${suffix}_${index++}$`; } while (value.includes(tag));
  return `${tag}${value}${tag}`;
}

async function writeSeedFile(dir) {
  const seed = [];
  for (const table of ["pda", "projects_ltg", "project_pda"]) {
    const object = parseJson(await readFile(path.join(snapshotDir, `${table}.json`)));
    seed.push(`INSERT INTO public.${table} SELECT r.* FROM jsonb_populate_recordset(NULL::public.${table}, ${dollarQuote(JSON.stringify(object.rows), table)}::jsonb) AS r;`);
  }
  const file = path.join(dir, "seed-lab-preimport-snapshot.sql");
  await writeFile(file, `${seed.join("\n")}\n`, { flag: "wx" });
  return file;
}

async function main() {
  for (const file of [psql, pgCtl, initdb, ...Object.values(sqlFiles)]) {
    try { await readFile(file); } catch { fail(`REQUIRED_TEST_FILE_MISSING:${path.relative(root, file)}`); }
  }
  const version = exec(path.join(bin, "postgres.exe"), ["--version"]);
  if (version.status !== 0 || !/PostgreSQL\) 17\.12\b/.test(version.stdout)) fail("DISPOSABLE_SERVER_VERSION_NOT_17_12");

  const testDir = await mkdtemp(path.join(os.tmpdir(), "r5-lab-curriculum-pg17-"));
  if (path.dirname(testDir) !== os.tmpdir() || !path.basename(testDir).startsWith("r5-lab-curriculum-pg17-")) fail("UNSAFE_TEST_DIRECTORY");
  progressPath = path.join(testDir, "progress.log");
  const dataDir = path.join(testDir, "data");
  const logFile = path.join(testDir, "postgres.log");
  const port = await freeLoopbackPort();
  let serverStarted = false;
  const psqlArgs = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", "postgres"];
  const psqlFile = (file, extraArgs = []) => exec(psql, [...psqlArgs, ...extraArgs, "-f", file]);
  const requireSqlPass = (label, result) => { if (result.status !== 0) fail(`${label}_FAILED:${`${result.stderr}\n${result.stdout}`.trim().split(/\r?\n/).slice(-6).join(" | ")}`); };

  try {
    const init = exec(initdb, ["-D", dataDir, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
    if (init.status !== 0) fail(`INITDB_FAILED:${init.stderr.trim().split(/\r?\n/).slice(-2).join(" | ")}`);
    const start = exec(pgCtl, ["-D", dataDir, "-l", logFile, "-o", `-h 127.0.0.1 -p ${port} -c listen_addresses=127.0.0.1`, "-w", "start"], { stdio: "ignore" });
    if (start.status !== 0) {
      const startupLog = await readFile(logFile, "utf8").catch(() => "");
      fail(`POSTGRES_START_FAILED:${startupLog.trim().split(/\r?\n/).slice(-3).join(" | ")}`);
    }
    serverStarted = true;
    progress("server-started");

    const roleSetup = path.join(testDir, "roles.sql");
    await writeFile(roleSetup, "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;\n", { flag: "wx" });
    requireSqlPass("ROLES", psqlFile(roleSetup));
    progress("roles");
    requireSqlPass("EMPTY_SCHEMA", psqlFile(sqlFiles.schema));
    progress("schema");

    const markerWrapper = async (name, file) => {
      const wrapper = path.join(testDir, `${name}-wrapper.sql`);
      await writeFile(wrapper, `SET multiplan.target_project_ref = 'uttzuegoegquowakyfoh';\n\\i '${file.replaceAll("\\", "/")}'\n`, { flag: "wx" });
      return wrapper;
    };
    requireSqlPass("PDA_METADATA", psqlFile(await markerWrapper("metadata", sqlFiles.metadata)));
    progress("metadata-schema");
    const seedFile = await writeSeedFile(testDir);
    requireSqlPass("SNAPSHOT_SEED", psqlFile(seedFile));

    const importFile = await markerWrapper("import", sqlFiles.import);
    const pdaSnapshot = parseJson(await readFile(path.join(snapshotDir, "pda.json"))).rows;
    const snapshotAuditNote = pdaSnapshot[0].audit_note;
    const extraFixture = "INSERT INTO public.pda(pda_id,phase,grade,field,content_official,pda_official,verification_status,active,audit_note,fts) VALUES ('LOCAL-ONLY-EXTRA',3,1,'test','test','test','Verificado',true,'preserve fixture',NULL);";
    requireSqlPass("LOCAL_EXTRA_ROW_SETUP", exec(psql, [...psqlArgs, "-c", extraFixture]));
    const transactionNegative = psqlFile(importFile);
    if (transactionNegative.status === 0 || !`${transactionNegative.stdout}\n${transactionNegative.stderr}`.includes("R5_TARGET_HAS_ROWS_OUTSIDE_SOURCE:pda")) fail("POST_RECONCILIATION_CONFLICT_NOT_REJECTED");
    const rollbackEvidenceFile = path.join(testDir, "reconciliation-rollback-evidence.sql");
    const rollbackEvidenceSql = `SELECT (SELECT count(*) FROM public.pda)||'|'||(SELECT count(*) FROM public.pda_metadata)||'|'||(SELECT count(*) FROM public.projects_ltg)||'|'||(SELECT count(*) FROM public.project_pda)||'|'||(SELECT audit_note=${dollarQuote(snapshotAuditNote, "expected_note")} AND fts IS NULL FROM public.pda WHERE pda_id='F5-ENS-5-052');\n`;
    await writeFile(rollbackEvidenceFile, rollbackEvidenceSql, { flag: "wx" });
    const rollbackEvidence = psqlFile(rollbackEvidenceFile);
    requireSqlPass("RECONCILIATION_ROLLBACK_EVIDENCE", rollbackEvidence);
    if (!rollbackEvidence.stdout.includes("9|0|1|8|t")) fail("RECONCILIATION_CHANGES_DID_NOT_ROLL_BACK");
    requireSqlPass("LOCAL_EXTRA_ROW_CLEANUP", exec(psql, [...psqlArgs, "-c", "DELETE FROM public.pda WHERE pda_id='LOCAL-ONLY-EXTRA';"]));

    requireSqlPass("IMPORT_FIRST", psqlFile(importFile));
    progress("catalog-imported");
    const afterFirst = exec(psql, [...psqlArgs, "-c", "SELECT 'counts|' || (SELECT count(*) FROM public.pda) || '|' || (SELECT count(*) FROM public.pda_metadata) || '|' || (SELECT count(*) FROM public.projects_ltg) || '|' || (SELECT count(*) FROM public.project_pda); SELECT 'fts_mismatch|' || (SELECT count(*) FROM public.pda WHERE fts IS DISTINCT FROM (setweight(to_tsvector('spanish'::regconfig, COALESCE(content_official,''::text)), 'A'::\"char\") || setweight(to_tsvector('spanish'::regconfig, COALESCE(pda_official,''::text)), 'A'::\"char\") || setweight(to_tsvector('spanish'::regconfig, COALESCE(field,''::text)), 'B'::\"char\"))); SELECT 'orphans|' || (SELECT count(*) FROM public.project_pda x LEFT JOIN public.pda p USING (pda_id) LEFT JOIN public.projects_ltg pr USING (project_id) WHERE p.pda_id IS NULL OR pr.project_id IS NULL); SELECT 'ftsvectors|' || count(*) FILTER (WHERE fts IS NOT NULL) || '|' || count(*) FROM public.pda; SELECT 'index|' || count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='pda' AND indexname='idx_pda_fts';"]);
    requireSqlPass("POST_IMPORT_QUERIES", afterFirst);
    const summaryRows = afterFirst.stdout.split(/\r?\n/).filter((line) => /^(counts|fts_mismatch|orphans|ftsvectors|index)\|/.test(line));
    const values = Object.fromEntries(summaryRows.map((line) => { const [key, ...rest] = line.split("|"); return [key, rest]; }));
    assert.deepEqual(values.counts, ["1333", "1333", "427", "1418"]);
    assert.deepEqual(values.fts_mismatch, ["0"]);
    assert.deepEqual(values.orphans, ["0"]);
    assert.deepEqual(values.ftsvectors, ["1333", "1333"]);
    assert.deepEqual(values.index, ["1"]);

    const baselineFunctions = path.join(testDir, "baseline-functions.sql");
    const projectsSource = (await readFile(sqlFiles.projectsRpc, "utf8")).replace(/^--[^\r\n]*\r?\n/, "").replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION").trim().replace(/;?$/, ";");
    const v4Stub = `CREATE FUNCTION public.evaluate_pda_relevance_lab_v4(p_grades smallint[], p_problem text, p_context text DEFAULT ''::text, p_interests text DEFAULT ''::text, p_sessions integer DEFAULT 5, p_minutes integer DEFAULT 90, p_limit_per_grade integer DEFAULT 20) RETURNS TABLE(pda_id text, grade smallint, field text, content_official text, pda_official text, problem_direct_score numeric, context_score numeric, multigrade_score numeric, grade_score numeric, viability_score numeric, absolute_relevance numeric, relevance_label text, problem_gate_pass boolean, recommendation_status text, evidence_basis text) LANGUAGE sql SET search_path TO 'public' AS $v4$ SELECT NULL::text,NULL::smallint,NULL::text,NULL::text,NULL::text,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::text,NULL::boolean,NULL::text,NULL::text WHERE false $v4$;`;
    await writeFile(baselineFunctions, `${projectsSource}\n${v4Stub}\nREVOKE ALL ON FUNCTION public.projects_for_pda(text[]) FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION public.projects_for_pda(text[]) TO authenticated;\nREVOKE ALL ON FUNCTION public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer) FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer) TO authenticated;\n`, { flag: "wx" });
    requireSqlPass("BASELINE_RPC_SETUP", psqlFile(baselineFunctions));
    progress("baseline-rpcs");
    const v4DefinitionBefore = exec(psql, [...psqlArgs, "-c", "SELECT md5(pg_get_functiondef('public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)'::regprocedure)) || '|' || md5(pg_get_functiondef('public.projects_for_pda(text[])'::regprocedure));"]);
    requireSqlPass("BASELINE_RPC_FINGERPRINT", v4DefinitionBefore);

    const routinesFile = path.join(testDir, "functions-wrapper.sql");
    await writeFile(routinesFile, `SET multiplan.target_project_ref = 'uttzuegoegquowakyfoh';\n\\i '${sqlFiles.functions.replaceAll("\\", "/")}'\n`, { flag: "wx" });
    requireSqlPass("SEARCH_FUNCTIONS", psqlFile(routinesFile));
    progress("search-rpcs");
    const gradesSql = `WITH grade_seed AS (SELECT DISTINCT ON (grade) grade,pda_official FROM public.pda WHERE active IS TRUE AND verification_status='Verificado' AND grade BETWEEN 1 AND 6 ORDER BY grade,pda_id), query AS (SELECT array_agg(grade::smallint ORDER BY grade) grades,string_agg(pda_official,' ') problem FROM grade_seed), results AS (SELECT r.* FROM query q CROSS JOIN LATERAL public.evaluate_pda_relevance_lab_v5(q.grades,q.problem,'','',5,90,10) r), invalid AS (SELECT count(*) n FROM results WHERE cardinality(semantic_domains)=0 OR multigrade_potential IS NULL), per_grade AS (SELECT g.grade,count(r.pda_id)::int hits FROM generate_series(1,6) g(grade) LEFT JOIN results r ON r.grade=g.grade GROUP BY g.grade) SELECT CASE WHEN (SELECT n FROM invalid)=0 AND bool_and(hits>0) THEN 'GRADE_SEARCH_PASS|' ELSE 'GRADE_SEARCH_FAIL|' END || string_agg(grade::text || ':' || hits::text, ',' ORDER BY grade) FROM per_grade;`;
    const gradeFile = path.join(testDir, "six-grade-search.sql");
    await writeFile(gradeFile, `${gradesSql}\n`, { flag: "wx" });
    const gradeResult = psqlFile(gradeFile);
    progress("six-grade-search-executed");
    requireSqlPass("SIX_GRADE_SEARCH", gradeResult);
    const gradeLine = gradeResult.stdout.split(/\r?\n/).find((line) => line.startsWith("GRADE_SEARCH_PASS|"));
    const gradeCounts = gradeLine?.replace(/^GRADE_SEARCH_PASS\|/, "").split(",").map((item) => Number(item.split(":")[1])); if (!gradeLine?.startsWith("GRADE_SEARCH_PASS|") || gradeCounts?.length !== 6 || gradeCounts.some((count) => !Number.isInteger(count) || count < 1)) fail("SIX_GRADE_SEARCH_COUNTS_UNEXPECTED");

    const permissions = exec(psql, [...psqlArgs, "-c", "SELECT has_table_privilege('authenticated','public.pda','SELECT')::text || '|' || has_table_privilege('anon','public.pda','SELECT')::text || '|' || has_function_privilege('authenticated','public.evaluate_pda_relevance_lab_v5(smallint[],text,text,text,integer,integer,integer)','EXECUTE')::text || '|' || has_function_privilege('anon','public.evaluate_pda_relevance_lab_v5(smallint[],text,text,text,integer,integer,integer)','EXECUTE')::text;"]);
    requireSqlPass("PERMISSIONS", permissions);
    if (!permissions.stdout.includes("true|false|true|false")) fail("PERMISSION_CONTRACT_MISMATCH");
    const v4DefinitionAfter = exec(psql, [...psqlArgs, "-c", "SELECT md5(pg_get_functiondef('public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)'::regprocedure)) || '|' || md5(pg_get_functiondef('public.projects_for_pda(text[])'::regprocedure));"]);
    requireSqlPass("BASELINE_RPC_FINGERPRINT_AFTER", v4DefinitionAfter);
    if (v4DefinitionBefore.stdout.trim() !== v4DefinitionAfter.stdout.trim()) fail("EXISTING_V4_OR_PROJECTS_RPC_WAS_MODIFIED");
    const rlsCheck = exec(psql, [...psqlArgs, "-c", "SET ROLE authenticated; SELECT 'authenticated_visible|' || (SELECT count(*) FROM public.pda) || '|' || (SELECT count(*) FROM public.projects_ltg); SET ROLE anon; SELECT count(*) FROM public.pda;"]);
    if (rlsCheck.status === 0 || !`${rlsCheck.stdout}\n${rlsCheck.stderr}`.includes("permission denied")) fail("RLS_OR_ANON_DENIAL_CHECK_FAILED");
    if (!rlsCheck.stdout.includes("authenticated_visible|1333|425")) fail("AUTHENTICATED_RLS_FILTER_MISMATCH");

    requireSqlPass("IMPORT_IDEMPOTENT_RERUN", psqlFile(importFile));
    const rerunCounts = exec(psql, [...psqlArgs, "-c", "SELECT (SELECT count(*) FROM public.pda)||'|'||(SELECT count(*) FROM public.pda_metadata)||'|'||(SELECT count(*) FROM public.projects_ltg)||'|'||(SELECT count(*) FROM public.project_pda);"]);
    requireSqlPass("RERUN_COUNTS", rerunCounts);
    if (!rerunCounts.stdout.includes("1333|1333|427|1418")) fail("RERUN_DUPLICATED_OR_LOST_ROWS");

    requireSqlPass("LOCAL_NEGATIVE_SETUP", exec(psql, [...psqlArgs, "-c", "UPDATE public.pda SET audit_note='tampered outside authorized snapshot' WHERE pda_id='F5-ENS-5-052';"]));
    const negative = psqlFile(importFile);
    if (negative.status === 0 || !`${negative.stdout}\n${negative.stderr}`.includes("R5_LAB_PREIMPORT_SNAPSHOT_MISMATCH")) fail("UNAUTHORIZED_SNAPSHOT_STATE_NOT_REJECTED");
    const afterNegative = exec(psql, [...psqlArgs, "-c", "SELECT count(*)||'|'||(SELECT count(*) FROM public.pda_metadata)||'|'||(SELECT count(*) FROM public.projects_ltg)||'|'||(SELECT count(*) FROM public.project_pda)||'|'||(SELECT audit_note FROM public.pda WHERE pda_id='F5-ENS-5-052') FROM public.pda;"]);
    requireSqlPass("NEGATIVE_ROLLBACK_CHECK", afterNegative);
    if (!afterNegative.stdout.includes("1333|1333|427|1418|tampered outside authorized snapshot")) fail("NEGATIVE_IMPORT_WAS_NOT_ATOMIC");

    const sourceFile = process.env.MULTIPLAN_LTG_SOURCE_FILE;
    const sourceManifest = JSON.parse(await readFile(path.join(root, "recovery/curricular-source/ltg-activities.source-manifest.json"), "utf8"));
    const activityShape = "(id,project_id,activity_order,activity_type,activity_summary,source_excerpt,source_file_id)";
    let raw;
    let expectedActivities;
    if (sourceFile) {
      raw = validateActivityExport(await readFile(sourceFile, "utf8")).join("\n");
      expectedActivities = sourceManifest;
      const seeds = validateActivityExport(raw)
        .filter(line => sourceManifest.lab_baseline.some(([id]) => id === String(JSON.parse(line).id)))
        .map(line => ({ ...JSON.parse(line), activity_summary: "Synthetic provisional note" }));
      const seedSql = `INSERT INTO public.ltg_project_activities SELECT * FROM jsonb_populate_recordset(NULL::public.ltg_project_activities,${dollarQuote(JSON.stringify(seeds), "ltg_baseline")}::jsonb);`;
      const activitySeedFile = path.join(testDir, "ltg-source-fixture.sql");
      await writeFile(activitySeedFile, seedSql, { flag: "wx" });
      requireSqlPass("LTG_ACTUAL_SOURCE_FIXTURE", psqlFile(activitySeedFile));
    } else {
      const seedActivities = exec(psql, [...psqlArgs, "-c", `INSERT INTO public.ltg_project_activities ${activityShape}
        SELECT n, min(project_id), n, 'synthetic', 'Synthetic source '||n, 'Synthetic evidence', 'SYNTHETIC'
        FROM public.projects_ltg CROSS JOIN generate_series(1,2) n GROUP BY n;`]);
      requireSqlPass("LTG_FIXTURE", seedActivities);
      const activityRows = exec(psql, [...psqlArgs, "-c", "SET TIME ZONE 'UTC'; SELECT to_jsonb(a)::text FROM public.ltg_project_activities a ORDER BY id;"]);
      requireSqlPass("LTG_EXPORT", activityRows);
      raw = activityRows.stdout.trim().replaceAll("\r\n", "\n");
      expectedActivities = { target_project_ref: "uttzuegoegquowakyfoh", row_count: 2, project_count: 1, first_id: 1, last_id: 2 };
      requireSqlPass("LTG_PREIMPORT", exec(psql, [...psqlArgs, "-c", "UPDATE public.ltg_project_activities SET activity_summary='Synthetic provisional' WHERE id=1; DELETE FROM public.ltg_project_activities WHERE id=2;"]));
    }

    const baseline = exec(psql, [...psqlArgs, "-c", "SET TIME ZONE 'UTC'; SELECT to_jsonb(a)::text FROM public.ltg_project_activities a ORDER BY id;"]);
    requireSqlPass("LTG_BASELINE", baseline);
    const backup = baseline.stdout.trim().replaceAll("\r\n", "\n");
    const digest = value => createHash("sha256").update(value, "utf8").digest("hex");
    const baselineItems = backup.split("\n").map(line => [String(JSON.parse(line).id), digest(line)]);
    const activityManifest = { ...expectedActivities, sha256: digest(raw), lab_baseline: baselineItems };
    assert.throws(() => buildActivityImport(raw.replace('"id": 1,', '"id": 999,'), activityManifest), /LTG_EXPORT_DIGEST_MISMATCH/);
    assert.throws(() => buildActivityRollback(backup.replace('Synthetic provisional', 'bad backup'), activityManifest), /LTG_BACKUP_DIGEST_MISMATCH/);
    const activityFile = path.join(testDir, "import-ltg.sql");
    const rollbackFile = path.join(testDir, "rollback-ltg.sql");
    await writeFile(activityFile, buildActivityImport(raw, activityManifest), { flag: "wx" });
    await writeFile(rollbackFile, buildActivityRollback(backup, activityManifest), { flag: "wx" });
    assert.match(psqlFile(activityFile).stderr, /LTG_TARGET_NOT_AUTHORIZED/);
    assert.match(psqlFile(rollbackFile).stderr, /LTG_ROLLBACK_TARGET_NOT_AUTHORIZED/);
    const activityWrapper = await markerWrapper("activities", activityFile);
    const rollbackWrapper = await markerWrapper("activities-rollback", rollbackFile);
    const rollbackWithConfirmation = () => psqlFile(rollbackWrapper, ["-c", "SET multiplan.ltg_rollback_before_use='1'"]);
    requireSqlPass("LTG_IMPORT", psqlFile(activityWrapper));
    requireSqlPass("LTG_IMPORT_IDEMPOTENT", psqlFile(activityWrapper));
    if (process.env.MULTIPLAN_LTG_PACKAGE_DIR) {
      const catalog = path.join(process.env.MULTIPLAN_LTG_PACKAGE_DIR, "catalog");
      const fullInstaller = path.join(catalog, "apply-after-authorization.psql");
      const wrongTarget = psqlFile(fullInstaller, ["-v", "target_project_ref=not-lab"]);
      assert.notEqual(wrongTarget.status, 0);
      assert.match(wrongTarget.stderr, /division by zero/);
      const sameSourceSql = path.join(catalog, "migrations/004-ltg-activities.sql");
      requireSqlPass("LTG_PACKAGED_SQL_IDEMPOTENT", psqlFile(await markerWrapper("packaged-ltg", sameSourceSql)));
      const ltgVerificationSql = path.join(catalog, "verification/lab-ltg-activities-postinstall-readonly.sql");
      const ltgVerification = psqlFile(ltgVerificationSql);
      requireSqlPass("LTG_PACKAGED_VERIFICATION", ltgVerification);
      assert.match(ltgVerification.stdout, new RegExp(`2364\\|427\\|0\\|2364\\|2364\\|${sourceManifest.sha256}`));
      progress("activities-packaged-sql-and-verification-pass");
    }
    requireSqlPass("LTG_TEACHER_READ", exec(psql, [...psqlArgs, "-c", "SET ROLE authenticated; SELECT id FROM public.ltg_project_activities;"]));
    assert.match(exec(psql, [...psqlArgs, "-c", "SET ROLE anon; SELECT id FROM public.ltg_project_activities;"]).stderr, /permission denied/);
    assert.match(exec(psql, [...psqlArgs, "-c", "SET ROLE authenticated; UPDATE public.ltg_project_activities SET activity_summary='denied';"]).stderr, /permission denied/);
    requireSqlPass("LTG_ROLLBACK", rollbackWithConfirmation());
    requireSqlPass("LTG_ROLLBACK_IDEMPOTENT", rollbackWithConfirmation());
    const restored = exec(psql, [...psqlArgs, "-c", "SET TIME ZONE 'UTC'; SELECT to_jsonb(a)::text FROM public.ltg_project_activities a ORDER BY id;"]);
    requireSqlPass("LTG_EXACT_RECONCILIATION", restored);
    assert.equal(digest(restored.stdout.trim().replaceAll("\r\n", "\n")), digest(backup));
    requireSqlPass("LTG_IMPORT_AFTER_ROLLBACK", psqlFile(activityWrapper));
    requireSqlPass("LTG_TAMPER_FIXTURE", exec(psql, [...psqlArgs, "-c", "UPDATE public.ltg_project_activities SET activity_summary='unknown change' WHERE id=1;"]));
    assert.match(psqlFile(activityWrapper).stderr, /LTG_LAB_BASELINE_MISMATCH/);
    assert.match(rollbackWithConfirmation().stderr, /LTG_ROLLBACK_CURRENT_STATE_MISMATCH/);
    const untouched = exec(psql, [...psqlArgs, "-c", "SELECT activity_summary FROM public.ltg_project_activities WHERE id=1;"]);
    requireSqlPass("LTG_TAMPER_PRESERVED", untouched);
    assert.equal(untouched.stdout.trim(), "unknown change");
    progress(sourceFile ? "activities-full-source-import-and-rollback-pass" : "activities-synthetic-import-and-rollback-pass");


    const searchRollbackFile = await markerWrapper("search-rollback", sqlFiles.rollbackSearch);
    requireSqlPass("SEARCH_ROLLBACK", psqlFile(searchRollbackFile));
    const searchRollbackState = exec(psql, [...psqlArgs, "-c", "SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('evaluate_pda_relevance_lab_v5','evaluate_pda_relevance_lab_v3','evaluate_pda_relevance_lab_v2','retrieve_case_candidates_v3_problem_first'))||'|'||(SELECT count(*) FROM public.pda)||'|'||(SELECT count(*) FROM public.pda_metadata)||'|'||(SELECT count(*) FROM public.projects_ltg)||'|'||(SELECT count(*) FROM public.project_pda);"]);
    requireSqlPass("SEARCH_ROLLBACK_STATE", searchRollbackState);
    assert.equal(searchRollbackState.stdout.trim(), "0|1333|1333|427|1418");
    const searchRollbackBaseline = exec(psql, [...psqlArgs, "-c", "SELECT md5(pg_get_functiondef('public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)'::regprocedure)) || '|' || md5(pg_get_functiondef('public.projects_for_pda(text[])'::regprocedure));"]);
    requireSqlPass("SEARCH_ROLLBACK_BASELINE", searchRollbackBaseline);
    assert.equal(searchRollbackBaseline.stdout.trim(), v4DefinitionBefore.stdout.trim());
    progress("search-rollback-preserves-catalog-and-existing-rpcs");
    progress("all-assertions-pass");
    process.stdout.write(JSON.stringify({ status: "R5_LAB_IMPORT_POSTGRES17_PASS", postgres: version.stdout.trim(), port, initialSnapshot: { pda: 8, projects_ltg: 1, project_pda: 8 }, imported: { pda: 1333, pda_metadata: 1333, projects_ltg: 427, project_pda: 1418 }, fts: { generated_or_populated_rows: 1333, mismatch: 0, index_present: true }, gradeSearch: gradeLine.split("|")[1], idempotentRerun: true, outOfSnapshotStateRejected: true, reconciliationRollbackVerified: true, transactionAtomicityVerified: true }, null, 2) + "\n");
  } finally {
    if (serverStarted) {
      const stop = exec(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
      if (stop.status !== 0) process.stderr.write(`TEST_POSTGRES_STOP_WARNING:${stop.status}\n`);
    }
    if (path.dirname(testDir) === os.tmpdir() && path.basename(testDir).startsWith("r5-lab-curriculum-pg17-")) {
      for (let attempt = 0; attempt < 10; attempt++) {
        try { await rm(testDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 }); break; }
        catch (error) { if (attempt === 9) process.stderr.write(`TEST_TEMP_CLEANUP_WARNING:${error.code || "UNKNOWN"}\n`); else await new Promise((resolve) => setTimeout(resolve, 200)); }
      }
    }
  }
}

main().catch((error) => { process.stderr.write(`R5_LAB_IMPORT_POSTGRES17_FAIL:${error.message};LAST_STAGE:${lastProgress}\n`); process.exitCode = 1; });
