import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceDir = path.join(root, "recovery/curricular-source/sql");
const output = path.join(root, "artifacts/r5-curricular-lab-functions-v1-proposed.sql");
const requiredFunctions = [
  ["retrieve_case_candidates_v3_problem_first", "p_grades smallint[], p_problem text, p_context text, p_interests text, p_limit_per_grade integer"],
  ["evaluate_pda_relevance_lab_v2", "p_grades smallint[], p_problem text, p_context text, p_interests text, p_sessions integer, p_minutes integer, p_limit_per_grade integer"],
  ["evaluate_pda_relevance_lab_v3", "p_grades smallint[], p_problem text, p_context text, p_interests text, p_sessions integer, p_minutes integer, p_limit_per_grade integer"],
  ["evaluate_pda_relevance_lab_v4", "p_grades smallint[], p_problem text, p_context text, p_interests text, p_sessions integer, p_minutes integer, p_limit_per_grade integer"],
  ["projects_for_pda", "p_pda_ids text[]"],
];
const sourceFiles = [
  "retrieve_case_candidates_v3_problem_first.sql",
  "evaluate_pda_relevance_lab_v2.sql",
  "evaluate_pda_relevance_lab_v3.sql",
  "evaluate_pda_relevance_lab_v4.sql",
  "projects_for_pda.sql",
];

const expectedColumns = {
  pda: { fts: "tsvector", pda_id: "text", active: "bool", verification_status: "text", grade: "int2" },
  pda_metadata: { metadata_fts: "tsvector", pda_id: "text", semantic_domains: "_text", possible_problems: "_text", compatible_contexts: "_text", cognitive_actions: "_text", potential_interests: "_text", observable_support_needs: "_text", potential_axes: "_text", multigrade_potential: "text", search_text: "text", metadata_version: "text", review_status: "text", metadata_origin: "text" },
  projects_ltg: { project_id: "text", active: "bool", verification_status: "text", grade: "int2" },
  project_pda: { project_id: "text", pda_id: "text", active: "bool", verification_type: "text" },
};

function guardFor(table, columns) {
  const checks = Object.entries(columns).map(([name,type]) => `
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name='${name}' AND udt_name='${type}') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:${table}.${name}'; END IF;`).join("");
  const generated = table === "pda_metadata" ? `
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_fts' AND is_generated='ALWAYS' AND generation_expression ILIKE '%to_tsvector%' AND generation_expression ILIKE '%search_text%') THEN RAISE EXCEPTION 'R5_REQUIRED_GENERATED_COLUMN_MISMATCH:pda_metadata.metadata_fts'; END IF;` : "";
  return `
    IF to_regclass('public.${table}') IS NULL THEN RAISE EXCEPTION 'R5_REQUIRED_TABLE_MISSING:${table}'; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.${table}'::regclass) THEN RAISE EXCEPTION 'R5_REQUIRED_RLS_DISABLED:${table}'; END IF;
    IF has_table_privilege('anon','public.${table}','SELECT') THEN RAISE EXCEPTION 'R5_ANON_SELECT_PRESENT:${table}'; END IF;
    IF NOT has_table_privilege('authenticated','public.${table}','SELECT') THEN RAISE EXCEPTION 'R5_AUTHENTICATED_SELECT_MISSING:${table}'; END IF;${checks}${generated}`;
}

const bodies = [];
for (const file of sourceFiles) {
  const text = (await readFile(path.join(sourceDir,file),"utf8")).replace(/\r\n/g,"\n");
  if (!text.includes("CREATE OR REPLACE FUNCTION public.")) throw new Error(`SOURCE_FUNCTION_MISSING:${file}`);
  const body = text.replace(/^--[^\n]*\n/, "").trim();
  // Recovered source files end at the dollar-quoted function body without a
  // statement terminator; the combined migration must terminate each CREATE.
  bodies.push(body.endsWith(";") ? body : `${body};`);
}
for (const [name] of requiredFunctions) {
  if (!bodies.some((body) => body.includes(`FUNCTION public.${name}(`))) throw new Error(`RECOVERED_FUNCTION_MISSING:${name}`);
}

const targetFunctionSigs = [
  ["public.retrieve_case_candidates_v3_problem_first(smallint[],text,text,text,integer)","retrieve_case_candidates_v3_problem_first"],
  ["public.evaluate_pda_relevance_lab_v2(smallint[],text,text,text,integer,integer,integer)","evaluate_pda_relevance_lab_v2"],
  ["public.evaluate_pda_relevance_lab_v3(smallint[],text,text,text,integer,integer,integer)","evaluate_pda_relevance_lab_v3"],
  ["public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)","evaluate_pda_relevance_lab_v4"],
  ["public.projects_for_pda(text[])","projects_for_pda"],
];
const acl = targetFunctionSigs.map(([signature]) => `REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION ${signature} TO authenticated;`).join("\n");
const securityInvoker = targetFunctionSigs.map(([signature]) => `ALTER FUNCTION ${signature} SECURITY INVOKER;`).join("\n");
const functionAbsent = targetFunctionSigs.map(([signature,name]) => `    IF to_regprocedure('${signature}') IS NOT NULL THEN RAISE EXCEPTION 'R5_EXISTING_FUNCTION_REQUIRES_REVIEW:${name}'; END IF;`).join("\n");

const sql = `-- PROPOSED LAB-only install of recovered curricular search routines.
-- Target project: uttzuegoegquowakyfoh. NOT EXECUTED.
-- Requires the verified pda_metadata LAB migration and validated source catalog import first.
-- v1 is intentionally omitted: v4 calls v3 -> v2 -> retrieve_case_candidates_v3_problem_first.
BEGIN;
DO $r5_preflight$ BEGIN
    IF current_setting('multiplan.target_project_ref',true) IS DISTINCT FROM 'uttzuegoegquowakyfoh' THEN RAISE EXCEPTION 'R5_LAB_TARGET_MARKER_REQUIRED'; END IF;
${functionAbsent}
${Object.entries(expectedColumns).map(([table,columns])=>guardFor(table,columns)).join("\n")}
    IF NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='pda_metadata' AND p.policyname='authenticated_read_metadata_for_verified_pda' AND p.cmd='SELECT' AND p.roles @> ARRAY['authenticated']::name[] AND p.qual ILIKE '%pda_id%' AND p.qual ILIKE '%active%' AND p.qual ILIKE '%verification_status%' AND p.qual ILIKE '%Verificado%') THEN RAISE EXCEPTION 'R5_PDA_METADATA_VERIFIED_AUTHENTICATED_POLICY_REQUIRED'; END IF;
    IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='pda_metadata') <> 1 THEN RAISE EXCEPTION 'R5_UNEXPECTED_PDA_METADATA_POLICY_PRESENT'; END IF;
    IF NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='public.pda_metadata'::regclass) THEN RAISE EXCEPTION 'R5_PDA_METADATA_RLS_MODE_MISMATCH'; END IF;
    IF (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.pda_metadata'::regclass) <> 'postgres' THEN RAISE EXCEPTION 'R5_PDA_METADATA_OWNER_MISMATCH'; END IF;
    IF has_table_privilege('service_role','public.pda_metadata','SELECT') THEN RAISE EXCEPTION 'R5_PDA_METADATA_SERVICE_ROLE_GRANT_PRESENT'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass AND conname='pda_metadata_pkey' AND contype='p' AND cardinality(conkey)=1 AND conkey[1]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.pda_metadata'::regclass AND attname='pda_id')) THEN RAISE EXCEPTION 'R5_PDA_METADATA_PRIMARY_KEY_MISMATCH'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass AND conname='pda_metadata_pda_id_fkey' AND contype='f' AND confdeltype='c' AND confrelid='public.pda'::regclass) THEN RAISE EXCEPTION 'R5_PDA_METADATA_FOREIGN_KEY_MISMATCH'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='pda_metadata' AND indexname='idx_pda_metadata_fts' AND indexdef ILIKE '%USING gin (metadata_fts)%') THEN RAISE EXCEPTION 'R5_PDA_METADATA_GIN_INDEX_MISSING'; END IF;
END $r5_preflight$;
${bodies.join("\n\n")}
${securityInvoker}
${acl}
COMMIT;
`;

const replaceGenerated = process.argv.includes("--replace-generated");
await writeFile(output,sql,replaceGenerated?undefined:{flag:"wx"});
console.log(`Prepared ${path.relative(root,output)}; includes ${targetFunctionSigs.length} transitive/runtime-required routines. No database was contacted.`);
