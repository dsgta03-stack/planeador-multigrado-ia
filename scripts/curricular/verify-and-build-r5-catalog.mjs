import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SOURCE_PROJECT_REF = "dvcrwzxznuqongutnifn";
export const LAB_PROJECT_REF = "uttzuegoegquowakyfoh";
export const TABLES = Object.freeze({
  pda: ["pda_id"],
  pda_metadata: ["pda_id"],
  projects_ltg: ["project_id"],
  project_pda: ["project_id", "pda_id"],
});
export const EXPECTED_COUNTS = Object.freeze({ pda: 1333, pda_metadata: 1333, projects_ltg: 427, project_pda: 1418 });
export const SOURCE_PDA_FTS_EXPRESSION = `(setweight(to_tsvector('spanish'::regconfig, COALESCE(content_official, ''::text)), 'A'::"char") || setweight(to_tsvector('spanish'::regconfig, COALESCE(pda_official, ''::text)), 'A'::"char") || setweight(to_tsvector('spanish'::regconfig, COALESCE(field, ''::text)), 'B'::"char"))`;
const REGENERATED_SOURCE_COLUMNS = Object.freeze({
  pda: { fts: SOURCE_PDA_FTS_EXPRESSION },
});
const REQUIRED_TYPES = Object.freeze({
  pda: { pda_id: "text", phase: "int2", grade: "int2", field: "text", content_official: "text", pda_official: "text", active: "bool", verification_status: "text", fts: "tsvector" },
  pda_metadata: { pda_id: "text", semantic_domains: "_text", possible_problems: "_text", compatible_contexts: "_text", cognitive_actions: "_text", potential_interests: "_text", observable_support_needs: "_text", potential_axes: "_text", multigrade_potential: "text", search_text: "text", metadata_version: "text", review_status: "text", metadata_origin: "text", metadata_fts: "tsvector" },
  projects_ltg: { project_id: "text", phase: "int2", grade: "int2", book: "text", name: "text", active: "bool", verification_status: "text" },
  project_pda: { project_id: "text", pda_id: "text", active: "bool", verification_type: "text" },
});

const fail = (code) => { throw new Error(code); };
const idOf = (row, keys) => keys.map((key) => String(row?.[key] ?? "")).join("\u0000");
const PROVISIONAL_NOTE_PREFIX = "LAB provisional sample; not editorially certified | source note: ";
const LAB_PDA_FTS_EXPRESSION = SOURCE_PDA_FTS_EXPRESSION;
const PREIMPORT_COUNTS = Object.freeze({ pda: 8, projects_ltg: 1, project_pda: 8 });
const PREIMPORT_PDA_IDS = Object.freeze(Array.from({ length: 8 }, (_, index) => `F5-ENS-5-${String(index + 52).padStart(3, "0")}`));
const PREIMPORT_PROJECT_ID = "F5-LTG-5-AUL-017";

function normalizedExpression(value) { return String(value ?? "").replace(/\s+/g, "").toLowerCase(); }
function sqlLiteral(value) { return `'${String(value).replaceAll("'", "''")}'`; }

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function sha256(value) { return createHash("sha256").update(value).digest("hex"); }

export function validateCatalog(catalog, expectedCounts = EXPECTED_COUNTS) {
  if (catalog?.format !== "MULTIPLAN-CURRICULAR-CATALOG-V1") fail("CATALOG_FORMAT_INVALID");
  if (catalog?.source_project_ref !== SOURCE_PROJECT_REF) fail("CATALOG_SOURCE_PROJECT_MISMATCH");
  if (!catalog.schema || !catalog.tables || !catalog.counts) fail("CATALOG_SCHEMA_OR_TABLES_MISSING");

  const tables = {};
  for (const table of Object.keys(TABLES)) {
    const rows = catalog.tables[table];
    const schema = catalog.schema[table];
    if (!Array.isArray(rows) || !Array.isArray(schema) || schema.length === 0) fail(`CATALOG_TABLE_OR_SCHEMA_MISSING:${table}`);
    const columnNames = schema.map((column) => column?.name);
    if (columnNames.some((name) => typeof name !== "string" || !name) || new Set(columnNames).size !== columnNames.length) fail(`CATALOG_SCHEMA_INVALID:${table}`);
    const generatedColumns = new Set([
      ...schema.filter((column) => column?.is_generated === "ALWAYS").map((column) => column.name),
      ...Object.keys(REGENERATED_SOURCE_COLUMNS[table] ?? {}),
    ]);
    for (const name of Object.keys(REGENERATED_SOURCE_COLUMNS[table] ?? {})) {
      const column = schema.find((item) => item.name === name);
      if (!column || column.udt_name !== "tsvector") fail(`CATALOG_REGENERATED_COLUMN_CONTRACT_MISMATCH:${table}.${name}`);
      if (table === "pda" && name === "fts" && (column.is_generated !== "ALWAYS" || normalizedExpression(column.generation_expression) !== normalizedExpression(SOURCE_PDA_FTS_EXPRESSION))) fail("CATALOG_SOURCE_PDA_FTS_GENERATION_CONTRACT_MISMATCH");
    }
    const expectedKeys = columnNames.filter((name) => !generatedColumns.has(name)).sort();
    const actualTypes = new Map(schema.map((column) => [column.name, column.udt_name]));
    for (const [column, type] of Object.entries(REQUIRED_TYPES[table])) {
      if (actualTypes.get(column) !== type) fail(`CATALOG_REQUIRED_COLUMN_TYPE_MISMATCH:${table}.${column}`);
    }
    const primary = TABLES[table];
    if (!primary.every((key) => columnNames.includes(key))) fail(`CATALOG_PRIMARY_KEY_COLUMNS_MISSING:${table}`);
    const seen = new Set();
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) fail(`CATALOG_ROW_INVALID:${table}`);
      const keys = Object.keys(row).sort();
      if (keys.length !== expectedKeys.length || keys.some((key, index) => key !== expectedKeys[index])) fail(`CATALOG_ROW_COLUMNS_MISMATCH:${table}`);
      const key = idOf(row, primary);
      if (primary.some((field) => !String(row[field] ?? "")) || seen.has(key)) fail(`CATALOG_DUPLICATE_OR_EMPTY_KEY:${table}`);
      seen.add(key);
    }
    if (Number(catalog.counts[table]) !== rows.length || rows.length !== expectedCounts[table]) fail(`CATALOG_COUNT_MISMATCH:${table}`);
    tables[table] = [...rows].sort((a, b) => idOf(a, primary).localeCompare(idOf(b, primary)));
  }

  const pdaById = new Set(tables.pda.map((row) => String(row.pda_id)));
  const metadataById = new Set(tables.pda_metadata.map((row) => String(row.pda_id)));
  if (pdaById.size !== metadataById.size || [...pdaById].some((id) => !metadataById.has(id))) fail("CATALOG_PDA_METADATA_NOT_ONE_TO_ONE");
  const projects = new Set(tables.projects_ltg.map((row) => String(row.project_id)));
  for (const row of tables.project_pda) {
    if (!pdaById.has(String(row.pda_id)) || !projects.has(String(row.project_id))) fail("CATALOG_ORPHAN_PROJECT_PDA_RELATION");
  }

  for (const row of tables.pda) {
    const grade = Number(row.grade);
    if (!Number.isInteger(grade) || grade < 1 || grade > 6 || row.active !== true || row.verification_status !== "Verificado" || typeof row.content_official !== "string" || typeof row.pda_official !== "string") fail("CATALOG_PDA_NOT_ACTIVE_VERIFIED_OR_INDEXABLE");
  }
  for (const row of tables.pda_metadata) {
    if (!Array.isArray(row.semantic_domains) || !Array.isArray(row.cognitive_actions) || !Array.isArray(row.potential_axes) || typeof row.search_text !== "string") fail("CATALOG_PDA_METADATA_NOT_INDEXABLE");
  }
  const generatedMetadataFts = catalog.schema.pda_metadata.find((column) => column.name === "metadata_fts");
  if (generatedMetadataFts?.is_generated !== "ALWAYS" || !String(generatedMetadataFts.generation_expression ?? "").toLowerCase().includes("to_tsvector") || !String(generatedMetadataFts.generation_expression ?? "").includes("search_text")) fail("CATALOG_METADATA_FTS_GENERATION_CONTRACT_MISMATCH");
  for (const row of tables.projects_ltg) {
    const grade = Number(row.grade);
    if (!Number.isInteger(grade) || grade < 1 || grade > 6) fail("CATALOG_PROJECT_GRADE_INVALID");
  }
  const normalizedTables = Object.fromEntries(Object.keys(TABLES).map((table) => [table, tables[table].map(canonicalize)]));
  const canonicalPayload = JSON.stringify(canonicalize(normalizedTables));
  return {
    counts: Object.fromEntries(Object.keys(TABLES).map((table) => [table, tables[table].length])),
    normalizedTables,
    canonicalPayload,
    canonicalPayloadSha256: sha256(Buffer.from(canonicalPayload, "utf8")),
    projectVerificationCounts: tables.projects_ltg.reduce((acc, row) => {
      const status = String(row.verification_status ?? "<NULL>");
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {}),
  };
}

function dollarQuote(value, suffix) {
  let n = 0;
  let tag;
  do { tag = `$r5_${suffix}_${n++}$`; } while (value.includes(tag));
  return `${tag}${value}${tag}`;
}

function schemaGuardSql(table, schema) {
  const schemaForTargetComparison = table === "pda"
    ? schema.map((column) => column.name === "fts" ? Object.fromEntries(Object.entries(column).filter(([key]) => !["is_generated", "generation_expression"].includes(key))) : column)
    : schema;
  const schemaJson = JSON.stringify(schemaForTargetComparison);
  const quoted = dollarQuote(schemaJson, `schema_${table}`);
  const literal = quoted;
  const actual = table === "pda"
    ? `jsonb_agg(CASE WHEN column_name='fts' THEN jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default) ELSE jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default,'is_generated',is_generated,'generation_expression',generation_expression) END ORDER BY ordinal_position)`
    : `jsonb_agg(jsonb_build_object('name',column_name,'data_type',data_type,'udt_schema',udt_schema,'udt_name',udt_name,'nullable',is_nullable,'default',column_default,'is_generated',is_generated,'generation_expression',generation_expression) ORDER BY ordinal_position)`;
  const ftsGuard = table === "pda" ? `
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='fts' AND udt_name='tsvector' AND ((is_generated='ALWAYS' AND lower(regexp_replace(generation_expression, '[[:space:]]', '', 'g'))=${sqlLiteral(normalizedExpression(SOURCE_PDA_FTS_EXPRESSION))}) OR (is_generated='NEVER' AND is_nullable='YES' AND column_default IS NULL AND generation_expression IS NULL))) THEN RAISE EXCEPTION 'R5_TARGET_PDA_FTS_SCHEMA_UNSUPPORTED'; END IF;` : "";
  return `  IF (SELECT ${actual} FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}') IS DISTINCT FROM ${literal}::jsonb THEN RAISE EXCEPTION 'R5_TARGET_SCHEMA_MISMATCH:${table}'; END IF;${ftsGuard}`;
}

function snapshotRowsByTable(snapshot) {
  if (!snapshot || snapshot.source_project !== LAB_PROJECT_REF || snapshot.snapshot_kind !== "preimport_readonly") fail("LAB_PREIMPORT_SNAPSHOT_INVALID");
  const expected = { pda: PREIMPORT_COUNTS.pda, projects_ltg: PREIMPORT_COUNTS.projects_ltg, project_pda: PREIMPORT_COUNTS.project_pda };
  const result = {};
  for (const table of Object.keys(expected)) {
    const rows = snapshot[table]?.rows;
    if (!Array.isArray(rows) || rows.length !== expected[table]) fail(`LAB_PREIMPORT_SNAPSHOT_COUNT_MISMATCH:${table}`);
    const seen = new Set();
    for (const row of rows) {
      const key = idOf(row, TABLES[table]);
      if (TABLES[table].some((field) => !row?.[field]) || seen.has(key)) fail(`LAB_PREIMPORT_SNAPSHOT_KEY_INVALID:${table}`);
      seen.add(key);
    }
    result[table] = rows;
  }
  const pdaIds = result.pda.map((row) => row.pda_id).sort();
  if (JSON.stringify(pdaIds) !== JSON.stringify([...PREIMPORT_PDA_IDS].sort())) fail("LAB_PREIMPORT_PDA_ID_SET_MISMATCH");
  if (result.projects_ltg[0].project_id !== PREIMPORT_PROJECT_ID) fail("LAB_PREIMPORT_PROJECT_ID_MISMATCH");
  const relationIds = result.project_pda.map((row) => idOf(row, TABLES.project_pda)).sort();
  const expectedRelationIds = PREIMPORT_PDA_IDS.map((pdaId) => `${PREIMPORT_PROJECT_ID}\u0000${pdaId}`).sort();
  if (JSON.stringify(relationIds) !== JSON.stringify(expectedRelationIds)) fail("LAB_PREIMPORT_RELATION_COMPOSITE_KEY_SET_MISMATCH");
  return result;
}

export function compareLabPreimportSnapshot(snapshot, normalizedTables) {
  const rows = snapshotRowsByTable(snapshot);
  const summary = {};
  for (const table of Object.keys(rows)) {
    const sourceByKey = new Map(normalizedTables[table].map((row) => [idOf(row, TABLES[table]), row]));
    const differingAnnotations = [];
    for (const snapshotRow of rows[table]) {
      const sourceRow = sourceByKey.get(idOf(snapshotRow, TABLES[table]));
      if (!sourceRow) fail(`LAB_PREIMPORT_KEY_NOT_IN_SOURCE:${table}`);
      const annotation = table === "pda" || table === "projects_ltg" ? "audit_note" : "note";
      const provisional = snapshotRow[annotation];
      if (typeof sourceRow[annotation] !== "string" || provisional !== `${PROVISIONAL_NOTE_PREFIX}${sourceRow[annotation]}`) fail(`LAB_PREIMPORT_ANNOTATION_NOT_AUTHORIZED:${table}`);
      differingAnnotations.push({ key: idOf(snapshotRow, TABLES[table]), field: annotation });
      const ignored = new Set([annotation, ...(table === "pda" ? ["fts"] : [])]);
      const project = (row) => Object.fromEntries(Object.entries(row).filter(([key]) => !ignored.has(key)));
      if (JSON.stringify(canonicalize(project(snapshotRow))) !== JSON.stringify(canonicalize(project(sourceRow)))) fail(`LAB_PREIMPORT_NON_ANNOTATION_DIFFERENCE:${table}`);
      if (table === "pda" && Object.hasOwn(snapshotRow, "fts")) fail("LAB_PREIMPORT_SNAPSHOT_MUST_OMIT_FTS");
    }
    summary[table] = { rows: rows[table].length, composite_keys: rows[table].map((row) => idOf(row, TABLES[table])).sort(), annotation_differences: differingAnnotations };
  }
  return { rows, summary };
}

function snapshotSql(rows) {
  const tables = ["pda", "projects_ltg", "project_pda"];
  const staging = tables.map((table) => {
    const json = dollarQuote(JSON.stringify(rows[table]), `lab_snapshot_${table}`);
    return `CREATE TEMP TABLE _r5_lab_snapshot_${table} ON COMMIT DROP AS SELECT * FROM public.${table} WHERE false;\nINSERT INTO _r5_lab_snapshot_${table} SELECT r.* FROM jsonb_populate_recordset(NULL::public.${table}, ${json}::jsonb) AS r;`;
  }).join("\n\n");
  const postchecks = tables.map((table) => {
    const keys = TABLES[table].join(", ");
    const keyPredicate = TABLES[table].map((key) => `d.${key}=src.${key}`).join(" AND ");
    const scope = table === "pda" ? `d.pda_id IN (SELECT pda_id FROM _r5_lab_snapshot_pda)` : `d.project_id='${PREIMPORT_PROJECT_ID}'`;
    const targetJson = table === "pda" ? "(to_jsonb(d) - 'fts')" : "to_jsonb(d)";
    const sourceJson = table === "pda" ? "(to_jsonb(src) - 'fts')" : "to_jsonb(src)";
    const ftsCheck = table === "pda" ? ` OR d.fts IS DISTINCT FROM ${LAB_PDA_FTS_EXPRESSION.replaceAll("content_official", "src.content_official").replaceAll("pda_official", "src.pda_official").replaceAll("field", "src.field")}` : "";
    return `IF (SELECT count(*) FROM public.${table} d WHERE ${scope}) <> ${PREIMPORT_COUNTS[table]} OR EXISTS (SELECT 1 FROM _r5_lab_snapshot_${table} s JOIN _r5_stage_${table} src USING (${keys}) LEFT JOIN public.${table} d ON ${keyPredicate} WHERE d.${TABLES[table][0]} IS NULL OR ${targetJson} IS DISTINCT FROM ${sourceJson}${ftsCheck}) THEN RAISE EXCEPTION 'R5_LAB_RECONCILED_STATE_MISMATCH:${table}'; END IF;`;
  }).join("\n  ");
  const pdaUpdate = `IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='fts' AND is_generated='ALWAYS') THEN
    UPDATE public.pda d SET audit_note=src.audit_note FROM _r5_lab_snapshot_pda snap JOIN _r5_stage_pda src USING (pda_id) WHERE d.pda_id=snap.pda_id;
  ELSE
    UPDATE public.pda d SET audit_note=src.audit_note, fts=src.fts FROM _r5_lab_snapshot_pda snap JOIN _r5_stage_pda src USING (pda_id) WHERE d.pda_id=snap.pda_id;
  END IF;`;
  return `${staging}\n\nDO $r5_lab_reconcile$ BEGIN
  IF (SELECT count(*) FROM _r5_lab_snapshot_pda) <> 8 OR (SELECT count(*) FROM _r5_lab_snapshot_projects_ltg) <> 1 OR (SELECT count(*) FROM _r5_lab_snapshot_project_pda) <> 8 THEN RAISE EXCEPTION 'R5_LAB_PREIMPORT_SNAPSHOT_COUNT_MISMATCH'; END IF;
  IF EXISTS (SELECT 1 FROM _r5_lab_snapshot_project_pda s LEFT JOIN _r5_stage_project_pda src USING (project_id,pda_id) WHERE src.project_id IS NULL) THEN RAISE EXCEPTION 'R5_LAB_SNAPSHOT_RELATION_ID_NOT_IN_SOURCE'; END IF;
  IF EXISTS (SELECT 1 FROM _r5_lab_snapshot_pda s LEFT JOIN _r5_stage_pda src USING (pda_id) WHERE src.pda_id IS NULL) OR EXISTS (SELECT 1 FROM _r5_lab_snapshot_projects_ltg s LEFT JOIN _r5_stage_projects_ltg src USING (project_id) WHERE src.project_id IS NULL) THEN RAISE EXCEPTION 'R5_LAB_SNAPSHOT_KEY_NOT_IN_SOURCE'; END IF;

  IF NOT EXISTS (
    SELECT 1 WHERE
      NOT EXISTS (SELECT 1 FROM _r5_lab_snapshot_pda s LEFT JOIN public.pda d USING (pda_id) WHERE d.pda_id IS NULL OR (to_jsonb(d)-'fts') IS DISTINCT FROM (to_jsonb(s)-'fts') OR d.fts IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM _r5_lab_snapshot_projects_ltg s LEFT JOIN public.projects_ltg d USING (project_id) WHERE d.project_id IS NULL OR to_jsonb(d) IS DISTINCT FROM to_jsonb(s))
      AND NOT EXISTS (SELECT 1 FROM _r5_lab_snapshot_project_pda s LEFT JOIN public.project_pda d USING (project_id,pda_id) WHERE d.project_id IS NULL OR to_jsonb(d) IS DISTINCT FROM to_jsonb(s))
      AND (SELECT count(*) FROM public.project_pda WHERE project_id='${PREIMPORT_PROJECT_ID}')=8
  ) THEN
    IF NOT EXISTS (
      SELECT 1 WHERE
        NOT EXISTS (SELECT 1 FROM _r5_lab_snapshot_pda s JOIN _r5_stage_pda src USING (pda_id) LEFT JOIN public.pda d USING (pda_id) WHERE d.pda_id IS NULL OR (to_jsonb(d)-'fts') IS DISTINCT FROM (to_jsonb(src)-'fts') OR d.fts IS DISTINCT FROM src.fts)
        AND NOT EXISTS (SELECT 1 FROM _r5_lab_snapshot_projects_ltg s JOIN _r5_stage_projects_ltg src USING (project_id) LEFT JOIN public.projects_ltg d USING (project_id) WHERE d.project_id IS NULL OR to_jsonb(d) IS DISTINCT FROM to_jsonb(src))
        AND NOT EXISTS (SELECT 1 FROM _r5_lab_snapshot_project_pda s JOIN _r5_stage_project_pda src USING (project_id,pda_id) LEFT JOIN public.project_pda d USING (project_id,pda_id) WHERE d.project_id IS NULL OR to_jsonb(d) IS DISTINCT FROM to_jsonb(src))
        AND (SELECT count(*) FROM public.project_pda WHERE project_id='${PREIMPORT_PROJECT_ID}')=8
    ) THEN RAISE EXCEPTION 'R5_LAB_PREIMPORT_SNAPSHOT_MISMATCH'; END IF;
  ELSE
    ${pdaUpdate}
    UPDATE public.projects_ltg d SET audit_note=src.audit_note FROM _r5_lab_snapshot_projects_ltg snap JOIN _r5_stage_projects_ltg src USING (project_id) WHERE d.project_id=snap.project_id;
    UPDATE public.project_pda d SET note=src.note FROM _r5_lab_snapshot_project_pda snap JOIN _r5_stage_project_pda src USING (project_id,pda_id) WHERE d.project_id=snap.project_id AND d.pda_id=snap.pda_id;
  END IF;

  ${postchecks}
END $r5_lab_reconcile$;`;
}

export function buildLabImportSql(catalog, validation, catalogFileSha256, options = {}) {
  const authorizedSnapshot = options.labSnapshot ? compareLabPreimportSnapshot(options.labSnapshot, validation.normalizedTables) : null;
  const guard = Object.keys(TABLES).map((table) => schemaGuardSql(table, catalog.schema[table])).join("\n");
  const stageStatements = Object.keys(TABLES).map((table) => {
    const json = JSON.stringify(validation.normalizedTables[table]);
    const quoted = dollarQuote(json, `rows_${table}`);
    return `CREATE TEMP TABLE _r5_stage_${table} ON COMMIT DROP AS SELECT * FROM public.${table} WHERE false;\nINSERT INTO _r5_stage_${table} SELECT r.* FROM jsonb_populate_recordset(NULL::public.${table}, ${quoted}::jsonb) AS r;`;
  }).join("\n\n");
  const regenerated = Object.entries(REGENERATED_SOURCE_COLUMNS).flatMap(([table, columns]) => Object.entries(columns).map(([column, expression]) => `UPDATE _r5_stage_${table} SET ${column} = ${expression};`)).join("\n");
  const generatedChecks = Object.keys(TABLES).flatMap((table) => catalog.schema[table].filter((column) => column.is_generated === "ALWAYS").map((column) => {
    if (table === "pda_metadata" && column.name === "metadata_fts") return `IF EXISTS (SELECT 1 FROM _r5_stage_pda_metadata WHERE metadata_fts IS NOT NULL) THEN RAISE EXCEPTION 'R5_SOURCE_MUST_OMIT_GENERATED_METADATA_FTS'; END IF;`;
    if (table === "pda" && column.name === "fts") return `IF EXISTS (SELECT 1 FROM _r5_stage_pda WHERE fts IS NULL OR fts IS DISTINCT FROM ${LAB_PDA_FTS_EXPRESSION.replaceAll("content_official", "content_official").replaceAll("pda_official", "pda_official").replaceAll("field", "field")}) THEN RAISE EXCEPTION 'R5_SOURCE_REGENERATED_PDA_FTS_MISMATCH'; END IF;`;
    return `RAISE EXCEPTION 'R5_UNSUPPORTED_GENERATED_COLUMN:${table}.${column.name}';`;
  })).join("\n");
  const lockList = Object.keys(TABLES).map((table) => `public.${table}`).join(", ");
  const preconditions = Object.keys(TABLES).map((table) => `
  IF NOT coalesce((SELECT relrowsecurity FROM pg_class WHERE oid='public.${table}'::regclass),false) THEN RAISE EXCEPTION 'R5_TARGET_RLS_NOT_ENABLED:${table}'; END IF;
  IF has_table_privilege('anon','public.${table}','SELECT') THEN RAISE EXCEPTION 'R5_TARGET_ANON_SELECT_PRESENT:${table}'; END IF;
  IF NOT has_table_privilege('authenticated','public.${table}','SELECT') THEN RAISE EXCEPTION 'R5_TARGET_AUTHENTICATED_SELECT_MISSING:${table}'; END IF;`).join("");
  const comparisons = Object.keys(TABLES).map((table) => {
    const keys = TABLES[table].join(", ");
    const generated = catalog.schema[table].filter((column) => column.is_generated === "ALWAYS").map((column) => column.name);
    const existingJson = generated.reduce((expr, column) => `(${expr} - '${column}')`, "to_jsonb(d)");
    const stageJson = generated.reduce((expr, column) => `(${expr} - '${column}')`, "to_jsonb(s)");
    return `
  IF EXISTS (SELECT 1 FROM public.${table} d LEFT JOIN _r5_stage_${table} s USING (${keys}) WHERE s.${TABLES[table][0]} IS NULL) THEN RAISE EXCEPTION 'R5_TARGET_HAS_ROWS_OUTSIDE_SOURCE:${table}'; END IF;
  IF EXISTS (SELECT 1 FROM public.${table} d JOIN _r5_stage_${table} s USING (${keys}) WHERE ${existingJson} IS DISTINCT FROM ${stageJson}) THEN RAISE EXCEPTION 'R5_TARGET_ROW_CONFLICT:${table}'; END IF;`;
  }).join("");
  const inserts = Object.keys(TABLES).map((table) => {
    if (table === "pda") return `DO $r5_insert_pda$ DECLARE cols text; vals text; BEGIN
  SELECT string_agg(format('%I',column_name),', ' ORDER BY ordinal_position), string_agg(format('s.%I',column_name),', ' ORDER BY ordinal_position) INTO cols, vals FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND is_generated <> 'ALWAYS';
  IF cols IS NULL OR vals IS NULL THEN RAISE EXCEPTION 'R5_TARGET_PDA_INSERT_COLUMNS_UNAVAILABLE'; END IF;
  EXECUTE format('INSERT INTO public.pda (%s) SELECT %s FROM _r5_stage_pda s WHERE NOT EXISTS (SELECT 1 FROM public.pda d WHERE d.pda_id=s.pda_id)',cols,vals);
END $r5_insert_pda$;`;
    const generated = new Set(catalog.schema[table].filter((column) => column.is_generated === "ALWAYS").map((column) => column.name));
    const writable = catalog.schema[table].map((column) => column.name).filter((name) => !generated.has(name));
    if (!writable.length) fail(`CATALOG_NO_WRITABLE_COLUMNS:${table}`);
    const quote = (name) => `"${name.replaceAll('"', '""')}"`;
    const columns = writable.map(quote).join(", ");
    const values = writable.map((name) => `s.${quote(name)}`).join(", ");
    return `INSERT INTO public.${table} (${columns}) SELECT ${values} FROM _r5_stage_${table} s WHERE NOT EXISTS (SELECT 1 FROM public.${table} d WHERE ${TABLES[table].map((key) => `d.${key}=s.${key}`).join(" AND ")});`;
  }).join("\n");
  const finalCounts = Object.entries(EXPECTED_COUNTS).map(([table, count]) => `  IF (SELECT count(*) FROM public.${table}) <> ${count} THEN RAISE EXCEPTION 'R5_FINAL_COUNT_MISMATCH:${table}'; END IF;`).join("\n");
  const generatedPostchecks = [
    `  IF EXISTS (SELECT 1 FROM public.pda WHERE fts IS DISTINCT FROM ${LAB_PDA_FTS_EXPRESSION}) THEN RAISE EXCEPTION 'R5_TARGET_PDA_FTS_MISMATCH'; END IF;`,
    ...catalog.schema.pda_metadata.filter((column) => column.is_generated === "ALWAYS").map((column) => {
    if (column.name === "metadata_fts") return `  IF EXISTS (SELECT 1 FROM public.pda_metadata WHERE metadata_fts IS DISTINCT FROM to_tsvector('spanish'::regconfig, COALESCE(search_text, ''::text))) THEN RAISE EXCEPTION 'R5_TARGET_GENERATED_METADATA_FTS_MISMATCH'; END IF;`;
    return `  RAISE EXCEPTION 'R5_UNSUPPORTED_GENERATED_COLUMN:pda_metadata.${column.name}';`;
  })
  ].join("\n");
  const reconciliation = authorizedSnapshot ? snapshotSql(authorizedSnapshot.rows) : "";
  return `-- Generated from a source-read-only catalog export. LAB-only apply candidate; NOT executed.
-- Source project: ${SOURCE_PROJECT_REF}; target project: ${LAB_PROJECT_REF}.
-- Catalog file SHA-256: ${catalogFileSha256}; normalized payload SHA-256: ${validation.canonicalPayloadSha256}.
-- The transaction-local marker is an operator error guard, not cryptographic destination proof.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL row_security=off;
DO $r5_guard$ BEGIN
  IF current_setting('multiplan.target_project_ref',true) IS DISTINCT FROM '${LAB_PROJECT_REF}' THEN RAISE EXCEPTION 'R5_LAB_TARGET_MARKER_REQUIRED'; END IF;
  IF NOT pg_has_role(current_user,'postgres','USAGE') AND current_user <> 'postgres' THEN RAISE EXCEPTION 'R5_IMPORT_ADMIN_ROLE_REQUIRED'; END IF;
${preconditions}
${guard}
END $r5_guard$;
LOCK TABLE ${lockList} IN SHARE ROW EXCLUSIVE MODE;
${stageStatements}
${regenerated}
DO $r5_generated$ BEGIN
${generatedChecks}
END $r5_generated$;
${reconciliation}
DO $r5_validate$ BEGIN
${comparisons}
END $r5_validate$;
${inserts}
DO $r5_counts$ BEGIN
${finalCounts}
${generatedPostchecks}
END $r5_counts$;
COMMIT;
`;
}

async function main() {
  const [input, manifestPath, importSqlPath] = process.argv.slice(2);
  if (!input || !manifestPath || !importSqlPath) throw new Error("USAGE: node scripts/curricular/verify-and-build-r5-catalog.mjs <catalog.json> <manifest.json> <lab-import.sql>");
  const raw = await readFile(input);
  const catalog = JSON.parse(raw.toString("utf8"));
  const validation = validateCatalog(catalog);
  const rawSha256 = sha256(raw);
  const manifest = {
    format: "MULTIPLAN-CURRICULAR-CATALOG-MANIFEST-V1",
    source_project_ref: SOURCE_PROJECT_REF,
    target_project_ref: LAB_PROJECT_REF,
    normalization: "JSON UTF-8 without BOM; recursive lexicographic object-key order; rows sorted by primary key; JSON.stringify compact form; SHA-256",
    source_file: path.basename(input),
    source_file_sha256: rawSha256,
    canonical_payload_sha256: validation.canonicalPayloadSha256,
    expected_counts: validation.counts,
    project_verification_counts: validation.projectVerificationCounts,
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await writeFile(importSqlPath, buildLabImportSql(catalog, validation, rawSha256), { flag: "wx" });
  console.log(JSON.stringify({ status: "CATALOG_VALIDATED", counts: validation.counts, sourceFileSha256: rawSha256, canonicalPayloadSha256: validation.canonicalPayloadSha256, projectVerificationCounts: validation.projectVerificationCounts }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`CATALOG_REJECTED:${error.message}`); process.exitCode = 1; });
}
