import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLabImportSql, EXPECTED_COUNTS, LAB_PROJECT_REF, SOURCE_PDA_FTS_EXPRESSION, SOURCE_PROJECT_REF, TABLES, validateCatalog } from "./verify-and-build-r5-catalog.mjs";

const fail = (code) => { throw new Error(code); };
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const tableOrder = Object.keys(TABLES);

// JSON.parse silently accepts duplicate object keys. Reject them before accepting
// shard envelopes or rows so source integrity does not depend on parser behavior.
export function parseJsonRejectDuplicateKeys(text) {
  let i = 0;
  const ws = () => { while (/\s/.test(text[i] ?? "") && i < text.length) i++; };
  const string = () => {
    const start = i++;
    let escaped = false;
    while (i < text.length) {
      const c = text[i++];
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') return JSON.parse(text.slice(start, i));
    }
    fail("SHARD_JSON_UNTERMINATED_STRING");
  };
  const value = () => {
    ws();
    if (text[i] === '"') return string();
    if (text[i] === "{") {
      i++; ws(); const keys = new Set();
      if (text[i] === "}") { i++; return; }
      while (i < text.length) {
        ws(); if (text[i] !== '"') fail("SHARD_JSON_OBJECT_KEY_INVALID");
        const key = string(); if (keys.has(key)) fail("SHARD_JSON_DUPLICATE_KEY"); keys.add(key);
        ws(); if (text[i++] !== ":") fail("SHARD_JSON_EXPECTED_COLON"); value(); ws();
        const sep = text[i++]; if (sep === "}") return; if (sep !== ",") fail("SHARD_JSON_EXPECTED_OBJECT_SEPARATOR");
      }
      fail("SHARD_JSON_UNTERMINATED_OBJECT");
    }
    if (text[i] === "[") {
      i++; ws(); if (text[i] === "]") { i++; return; }
      while (i < text.length) { value(); ws(); const sep = text[i++]; if (sep === "]") return; if (sep !== ",") fail("SHARD_JSON_EXPECTED_ARRAY_SEPARATOR"); }
      fail("SHARD_JSON_UNTERMINATED_ARRAY");
    }
    const start = i;
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
    if (start === i) fail("SHARD_JSON_VALUE_INVALID");
    try { JSON.parse(text.slice(start, i)); } catch { fail("SHARD_JSON_VALUE_INVALID"); }
  };
  value(); ws(); if (i !== text.length) fail("SHARD_JSON_TRAILING_CONTENT");
  return JSON.parse(text);
}

async function listFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await listFiles(absolute));
    else if (entry.isFile()) result.push(absolute);
    else fail("SHARD_NON_REGULAR_ENTRY");
  }
  return result;
}

function readUtf8Json(bytes, label) {
  let text = bytes.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  try { return parseJsonRejectDuplicateKeys(text); } catch (error) { throw new Error(`${label}:${error.message}`); }
}

export async function buildCatalogFromShards({ dataDirectory, schemaFile, sourceCommit }) {
  if (!/^[0-9a-f]{40}$/i.test(sourceCommit ?? "")) fail("SOURCE_COMMIT_REQUIRED");
  const manifestBytes = await readFile(path.join(dataDirectory, "manifest.json"));
  const manifest = readUtf8Json(manifestBytes, "DATA_MANIFEST");
  if (manifest.source_project_id !== SOURCE_PROJECT_REF || manifest.target_project_id !== LAB_PROJECT_REF || manifest.source_mode !== "READ_ONLY" || manifest.target_applied !== false) fail("DATA_MANIFEST_PROJECT_OR_MODE_MISMATCH");
  if (manifest.format !== "JSON column rows, generated tsvector columns excluded") fail("DATA_MANIFEST_FORMAT_UNSUPPORTED");
  const tableManifest = new Map((manifest.tables ?? []).map((item) => [item.name, item]));
  if (tableManifest.size !== tableOrder.length || tableOrder.some((name) => !tableManifest.has(name))) fail("DATA_MANIFEST_TABLE_SET_MISMATCH");

  const allFiles = await listFiles(dataDirectory);
  const shards = [];
  const hashInventory = [];
  const tables = {};
  for (const name of tableOrder) {
    const folder = path.join(dataDirectory, name);
    const tableFiles = allFiles.filter((file) => path.dirname(file) === folder).sort((a,b) => a.localeCompare(b));
    const descriptor = tableManifest.get(name);
    if (tableFiles.length !== descriptor.files || tableFiles.length === 0 || allFiles.some((file) => file !== path.join(dataDirectory,"manifest.json") && !tableFiles.includes(file) && !tableOrder.some((table) => file.startsWith(path.join(dataDirectory,table)+path.sep)))) fail(`DATA_FILE_SET_MISMATCH:${name}`);
    const seenPart = new Set(); let expectedParts = null;
    const rows = [];
    for (const file of tableFiles) {
      if (!/^part-\d{2}\.json$/.test(path.basename(file))) fail(`DATA_PART_NAME_INVALID:${name}`);
      const bytes = await readFile(file); const shard = readUtf8Json(bytes, `SHARD_INVALID:${name}:${path.basename(file)}`);
      if (shard.table !== name || shard.source_project_id !== SOURCE_PROJECT_REF || !Number.isInteger(shard.part) || !Number.isInteger(shard.parts) || shard.part < 1 || shard.part > shard.parts || !Array.isArray(shard.rows)) fail(`DATA_PART_ENVELOPE_INVALID:${name}`);
      expectedParts ??= shard.parts;
      if (expectedParts !== shard.parts || seenPart.has(shard.part)) fail(`DATA_PART_INDEX_INVALID:${name}`);
      seenPart.add(shard.part); rows.push(...shard.rows);
      hashInventory.push({ path: path.relative(dataDirectory, file).replaceAll("\\", "/"), bytes: bytes.length, sha256: sha256(bytes) });
    }
    if (expectedParts !== descriptor.files || seenPart.size !== descriptor.files || [...seenPart].sort((a,b)=>a-b).some((part,index)=>part !== index+1)) fail(`DATA_PARTS_INCOMPLETE:${name}`);
    if (rows.length !== descriptor.rows || rows.length !== EXPECTED_COUNTS[name]) fail(`DATA_ROW_COUNT_MISMATCH:${name}`);
    tables[name] = rows;
  }
  if (allFiles.length !== 1 + tableOrder.reduce((sum,name)=>sum+tableManifest.get(name).files,0)) fail("DATA_UNEXPECTED_FILE_COUNT");
  const schemaBytes = await readFile(schemaFile);
  const schema = readUtf8Json(schemaBytes, "SCHEMA_FILE_INVALID");
  if (Object.keys(schema).length !== tableOrder.length || tableOrder.some((name) => !Array.isArray(schema[name]))) fail("SCHEMA_TABLE_SET_MISMATCH");
  const catalog = { format: "MULTIPLAN-CURRICULAR-CATALOG-V1", source_project_ref: SOURCE_PROJECT_REF, schema, tables, counts: Object.fromEntries(tableOrder.map((name) => [name, tables[name].length])) };
  const validation = validateCatalog(catalog);
  hashInventory.sort((a,b)=>a.path.localeCompare(b.path));
  const compositeSourceDigest = sha256(Buffer.from(JSON.stringify({ manifest: sha256(manifestBytes), shards: hashInventory.map(({path,sha256})=>({path,sha256})) }), "utf8"));
  return { catalog, validation, manifest, hashInventory, sourceCommit: sourceCommit.toLowerCase(), manifestSha256: sha256(manifestBytes), schemaSha256: sha256(schemaBytes), compositeSourceDigest };
}

async function main() {
  const [dataDirectory, schemaFile, sourceCommit, outputManifest, outputSql] = process.argv.slice(2);
  if (![dataDirectory,schemaFile,sourceCommit,outputManifest,outputSql].every(Boolean)) fail("USAGE: node scripts/curricular/build-r5-curricular-shards.mjs <data-dir> <schema-json> <source-commit> <output-manifest> <output-import.sql>");
  const built = await buildCatalogFromShards({ dataDirectory, schemaFile, sourceCommit });
  const inputHash = built.compositeSourceDigest;
  const sql = buildLabImportSql(built.catalog, built.validation, inputHash);
  const report = {
    format: "MULTIPLAN-CURRICULAR-SHARDS-VERIFICATION-V1",
    source_project_id: SOURCE_PROJECT_REF,
    target_project_id: LAB_PROJECT_REF,
    source_commit: built.sourceCommit,
    target_applied: false,
    source_manifest_sha256: built.manifestSha256,
    schema_reference_sha256: built.schemaSha256,
    shard_file_count: built.hashInventory.length,
    shard_hashes: built.hashInventory,
    composite_source_sha256: inputHash,
    normalized_payload_sha256: built.validation.canonicalPayloadSha256,
    normalization: "UTF-8 compact JSON; recursive lexicographic object-key order; rows sorted by table primary key; SHA-256",
    regenerated_tsvector_columns: { pda: `fts = ${SOURCE_PDA_FTS_EXPRESSION}; metadata_fts is generated by the exact LAB table definition from search_text.` },
    counts: built.validation.counts,
    project_verification_counts: built.validation.projectVerificationCounts,
  };
  await writeFile(outputManifest, `${JSON.stringify(report,null,2)}\n`, { flag: "wx" });
  await writeFile(outputSql, sql, { flag: "wx" });
  process.stdout.write(`${JSON.stringify({status:"CATALOG_SHARDS_VALIDATED",counts:report.counts,shards:report.shard_file_count,compositeSourceSha256:inputHash,normalizedPayloadSha256:report.normalized_payload_sha256,projectVerificationCounts:report.project_verification_counts})}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(`CATALOG_SHARDS_REJECTED:${error.message}`); process.exitCode = 1; });
