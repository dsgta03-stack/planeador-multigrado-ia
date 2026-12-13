import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceDir = path.join(root, "recovery/curricular-source/sql");
const out = path.join(root, "artifacts/r5-curricular-lab-search-v1-proposed.sql");
const sha = (value) => createHash("sha256").update(value).digest("hex");

const specs = [
  ["retrieve_case_candidates_v3_problem_first.sql", "retrieve_case_candidates_v3_problem_first", "retrieve_case_candidates_v3_problem_first", "smallint[], text, text, text, integer"],
  ["evaluate_pda_relevance_lab_v2.sql", "evaluate_pda_relevance_lab_v2", "evaluate_pda_relevance_lab_v2", "smallint[], text, text, text, integer, integer, integer"],
  ["evaluate_pda_relevance_lab_v3.sql", "evaluate_pda_relevance_lab_v3", "evaluate_pda_relevance_lab_v3", "smallint[], text, text, text, integer, integer, integer"],
];

async function loadDefinition(file, oldName, newName) {
  const source = await readFile(path.join(sourceDir, file), "utf8");
  let sql = source.replace(/^--[^\r\n]*\r?\n/, "").trim();
  if (!sql.includes(`CREATE OR REPLACE FUNCTION public.${oldName}(`)) throw new Error(`SOURCE_FUNCTION_CONTRACT_NOT_FOUND:${oldName}`);
  sql = sql.replaceAll(`public.${oldName}`, `public.${newName}`)
    .replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION");
  if (!sql.endsWith(";")) sql += ";";
  return { sql, sourceSha256: sha(source) };
}

const definitions = [];
const sourceHashes = {};
for (const [file, oldName, newName] of specs) {
  const item = await loadDefinition(file, oldName, newName);
  definitions.push(item.sql);
  sourceHashes[file] = item.sourceSha256;
}

const v4 = await readFile(path.join(sourceDir, "evaluate_pda_relevance_lab_v4.sql"), "utf8");
sourceHashes["evaluate_pda_relevance_lab_v4.sql"] = sha(v4);
let v5 = v4.replace(/^--[^\r\n]*\r?\n/, "").trim();
v5 = v5.replace("CREATE OR REPLACE FUNCTION public.evaluate_pda_relevance_lab_v4(", "CREATE FUNCTION public.evaluate_pda_relevance_lab_v5(");
v5 = v5.replace("evidence_basis text)", "evidence_basis text, semantic_domains text[], multigrade_potential text)");
v5 = v5.replaceAll("public.evaluate_pda_relevance_lab_v3", "public.evaluate_pda_relevance_lab_v3");
const selectStart = v5.indexOf("select e.*");
const selectEnd = v5.indexOf(") e;", selectStart);
if (selectStart < 0 || selectEnd < 0) throw new Error("V5_WRAPPER_SELECT_CONTRACT_NOT_FOUND");
const selectBlock = v5.slice(selectStart, selectEnd + 4);
v5 = v5.slice(0, selectStart) + selectBlock
  .replace("select e.*", "select e.*, m.semantic_domains, m.multigrade_potential")
  .replace(/\) e;$/, ") e\njoin public.pda_metadata m on m.pda_id = e.pda_id;") + v5.slice(selectEnd + 4);
if (!v5.endsWith(";")) v5 += ";";
definitions.push(v5);

const signatures = [
  ["retrieve_case_candidates_v3_problem_first", "smallint[],text,text,text,integer"],
  ["evaluate_pda_relevance_lab_v2", "smallint[],text,text,text,integer,integer,integer"],
  ["evaluate_pda_relevance_lab_v3", "smallint[],text,text,text,integer,integer,integer"],
  ["evaluate_pda_relevance_lab_v5", "smallint[],text,text,text,integer,integer,integer"],
];
const functionNames = signatures.map(([name]) => name);

const header = `-- MULTIPLAN-LAB additive curricular search migration candidate v1.
-- Target project: uttzuegoegquowakyfoh. Never run against production.
-- Recovered function bodies are derived from read-only source references; hashes below identify those exact sources.
-- Existing evaluate_pda_relevance_lab_v4 and projects_for_pda are validated but never replaced.
-- Existing metadata and curricular imports are separate preceding steps.
-- This migration adds the three missing helper RPCs plus evaluate_pda_relevance_lab_v5.
-- Source SHA-256: ${JSON.stringify(sourceHashes)}
BEGIN;
DO $r5_search_preflight$
DECLARE fn regprocedure; result_text text;
BEGIN
  IF current_setting('multiplan.target_project_ref', true) IS DISTINCT FROM 'uttzuegoegquowakyfoh' THEN RAISE EXCEPTION 'R5_LAB_TARGET_MARKER_REQUIRED'; END IF;
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R5_SEARCH_INSTALLER_MUST_BE_POSTGRES'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN RAISE EXCEPTION 'R5_REQUIRED_SUPABASE_ROLES_MISSING'; END IF;
  IF to_regclass('public.pda') IS NULL OR to_regclass('public.pda_metadata') IS NULL OR to_regclass('public.projects_ltg') IS NULL OR to_regclass('public.project_pda') IS NULL THEN RAISE EXCEPTION 'R5_CURRICULAR_TABLE_MISSING'; END IF;
  IF (SELECT count(*) FROM public.pda) <> 1333 OR (SELECT count(*) FROM public.pda_metadata) <> 1333 OR (SELECT count(*) FROM public.projects_ltg) <> 427 OR (SELECT count(*) FROM public.project_pda) <> 1418 THEN RAISE EXCEPTION 'R5_CURRICULAR_CATALOG_COUNTS_MISMATCH'; END IF;
  IF (SELECT count(DISTINCT grade) FROM public.pda WHERE active IS TRUE AND verification_status='Verificado' AND grade BETWEEN 1 AND 6) <> 6 THEN RAISE EXCEPTION 'R5_CURRICULAR_GRADE_COVERAGE_MISMATCH'; END IF;
  IF EXISTS (SELECT 1 FROM public.pda p LEFT JOIN public.pda_metadata m USING (pda_id) WHERE p.active IS TRUE AND p.verification_status='Verificado' AND m.pda_id IS NULL) THEN RAISE EXCEPTION 'R5_VERIFIED_PDA_METADATA_MISSING'; END IF;
  IF EXISTS (SELECT 1 FROM public.project_pda pp LEFT JOIN public.projects_ltg pr USING (project_id) LEFT JOIN public.pda p USING (pda_id) WHERE pp.active IS TRUE AND (pr.project_id IS NULL OR p.pda_id IS NULL)) THEN RAISE EXCEPTION 'R5_PROJECT_PDA_REFERENCE_MISSING'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['pda','pda_metadata','projects_ltg','project_pda']) AS t(name) JOIN pg_class c ON c.oid=to_regclass('public.'||t.name) WHERE NOT c.relrowsecurity) THEN RAISE EXCEPTION 'R5_CURRICULAR_RLS_REQUIRED'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['pda','pda_metadata','projects_ltg','project_pda']) AS t(name) WHERE NOT has_table_privilege('authenticated','public.'||t.name,'SELECT') OR has_table_privilege('anon','public.'||t.name,'SELECT')) THEN RAISE EXCEPTION 'R5_CURRICULAR_TABLE_ACL_MISMATCH'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='pda' AND cmd IN ('SELECT','ALL') AND roles @> ARRAY['authenticated']::name[]) OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='pda_metadata' AND cmd IN ('SELECT','ALL') AND roles @> ARRAY['authenticated']::name[]) OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='projects_ltg' AND cmd IN ('SELECT','ALL') AND roles @> ARRAY['authenticated']::name[]) OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='project_pda' AND cmd IN ('SELECT','ALL') AND roles @> ARRAY['authenticated']::name[]) THEN RAISE EXCEPTION 'R5_AUTHENTICATED_SELECT_POLICY_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='fts' AND udt_name='tsvector' AND (is_generated='NEVER' OR (is_generated='ALWAYS' AND generation_expression ILIKE '%to_tsvector%' AND generation_expression ILIKE '%pda_official%'))) OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_fts' AND is_generated='ALWAYS' AND generation_expression ILIKE '%to_tsvector%' AND generation_expression ILIKE '%search_text%') OR EXISTS (SELECT 1 FROM public.pda WHERE fts IS DISTINCT FROM (setweight(to_tsvector('spanish'::regconfig, COALESCE(content_official, ''::text)), 'A'::\"char\") || setweight(to_tsvector('spanish'::regconfig, COALESCE(pda_official, ''::text)), 'A'::\"char\") || setweight(to_tsvector('spanish'::regconfig, COALESCE(field, ''::text)), 'B'::\"char\"))) OR EXISTS (SELECT 1 FROM public.pda_metadata WHERE metadata_fts IS DISTINCT FROM to_tsvector('spanish'::regconfig, COALESCE(search_text, ''::text))) THEN RAISE EXCEPTION 'R5_SEARCH_FTS_SCHEMA_MISMATCH'; END IF;
  fn := to_regprocedure('public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)');
  IF fn IS NULL OR (SELECT prosecdef FROM pg_proc WHERE oid=fn) OR NOT has_function_privilege('authenticated',fn,'EXECUTE') THEN RAISE EXCEPTION 'R5_EXISTING_V4_CONTRACT_MISMATCH'; END IF;
  fn := to_regprocedure('public.projects_for_pda(text[])');
  IF fn IS NULL OR (SELECT prosecdef FROM pg_proc WHERE oid=fn) OR NOT has_function_privilege('authenticated',fn,'EXECUTE') THEN RAISE EXCEPTION 'R5_EXISTING_PROJECTS_RPC_CONTRACT_MISMATCH'; END IF;
  SELECT regexp_replace(pg_get_function_result(fn), '[[:space:]]', '', 'g') INTO result_text;
  IF result_text <> 'TABLE(project_idtext,gradesmallint,booktext,scenariotext,nametext,start_pagetext,end_pagetext,pda_idtext,verification_typetext)' THEN RAISE EXCEPTION 'R5_EXISTING_PROJECTS_RPC_RETURN_MISMATCH'; END IF;
${signatures.map(([name, args]) => `  IF to_regprocedure('public.${name}(${args})') IS NOT NULL THEN RAISE EXCEPTION 'R5_SEARCH_RPC_ALREADY_EXISTS:${name}'; END IF;`).join("\n")}
END $r5_search_preflight$;
`;

const grants = signatures.map(([name, args]) => `REVOKE ALL PRIVILEGES ON FUNCTION public.${name}(${args}) FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.${name}(${args}) TO authenticated;`).join("\n");
const postflight = `
DO $r5_search_postflight$
DECLARE fn regprocedure;
BEGIN
${functionNames.map((name, index) => {
  const args = signatures[index][1];
  return `  fn := to_regprocedure('public.${name}(${args})'); IF fn IS NULL OR (SELECT prosecdef FROM pg_proc WHERE oid=fn) OR NOT has_function_privilege('authenticated',fn,'EXECUTE') OR has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('service_role',fn,'EXECUTE') THEN RAISE EXCEPTION 'R5_SEARCH_RPC_ACL_OR_SECURITY_MISMATCH:${name}'; END IF;`;
}).join("\n")}
  IF to_regprocedure('public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)') IS NULL THEN RAISE EXCEPTION 'R5_EXISTING_V4_WAS_CHANGED'; END IF;
END $r5_search_postflight$;
COMMIT;
`;

const migration = header + definitions.join("\n\n") + "\n" + grants + "\n" + postflight;
if (/CREATE OR REPLACE|ALTER\s+TABLE[^;]*(DISABLE|NO FORCE)\s+ROW\s+LEVEL\s+SECURITY|DROP\s+FUNCTION/i.test(migration)) throw new Error("R5_SEARCH_MIGRATION_NOT_ADDITIVE");
if (migration.includes("dvcrwzxznuqongutnifn.supabase.co")) throw new Error("R5_SEARCH_MIGRATION_HAS_PRODUCTION_ENDPOINT");
await writeFile(out, migration, { flag: "w" });
console.log(JSON.stringify({ path: path.relative(root, out), sha256: sha(migration), functions: functionNames, sourceHashes }, null, 2));
