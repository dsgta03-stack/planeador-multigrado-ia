import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLabImportSql, compareLabPreimportSnapshot, LAB_PROJECT_REF, SOURCE_PDA_FTS_EXPRESSION } from "./verify-and-build-r5-catalog.mjs";
import { buildCatalogFromShards, parseJsonRejectDuplicateKeys } from "./build-r5-curricular-shards.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fail = (code) => { throw new Error(code); };
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (file) => {
  let text = (await readFile(file)).toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return parseJsonRejectDuplicateKeys(text);
};
const writeNew = async (file, data) => writeFile(file, data, { flag: "wx" });

async function main() {
  const [dataDirectory, baseSchemaFile, snapshotDirectory, sourceManifestFile, outputPrefix] = process.argv.slice(2);
  if (![dataDirectory, baseSchemaFile, snapshotDirectory, sourceManifestFile, outputPrefix].every(Boolean)) {
    fail("USAGE: node scripts/curricular/prepare-r5-lab-snapshot-import.mjs <data-dir> <base-schema.json> <snapshot-dir> <source-manifest.json> <output-prefix>");
  }
  const sourceManifest = await readJson(sourceManifestFile);
  if (sourceManifest.source_project_ref !== "dvcrwzxznuqongutnifn" || !/^[0-9a-f]{40}$/i.test(sourceManifest.commit ?? "")) fail("SOURCE_PROVENANCE_MANIFEST_INVALID");

  const baseSchema = await readJson(baseSchemaFile);
  const pdaFts = baseSchema.pda?.find((column) => column.name === "fts");
  if (!pdaFts || pdaFts.udt_name !== "tsvector" || pdaFts.default !== null) fail("BASE_PDA_FTS_CONTRACT_UNEXPECTED");
  const sourceSchema = structuredClone(baseSchema);
  Object.assign(sourceSchema.pda.find((column) => column.name === "fts"), {
    nullable: "YES",
    is_generated: "ALWAYS",
    generation_expression: SOURCE_PDA_FTS_EXPRESSION,
  });
  const sourceSchemaFile = `${outputPrefix}.source-schema.json`;
  await writeNew(sourceSchemaFile, `${JSON.stringify(sourceSchema, null, 2)}\n`);

  const built = await buildCatalogFromShards({ dataDirectory, schemaFile: sourceSchemaFile, sourceCommit: sourceManifest.commit });
  const snapshotFiles = ["pda.json", "projects_ltg.json", "project_pda.json"];
  const snapshot = { source_project: LAB_PROJECT_REF, snapshot_kind: "preimport_readonly" };
  const snapshotInventory = [];
  for (const file of snapshotFiles) {
    const bytes = await readFile(path.join(snapshotDirectory, file));
    const parsed = parseJsonRejectDuplicateKeys(bytes.toString("utf8").replace(/^\uFEFF/, ""));
    if (parsed.source_project !== LAB_PROJECT_REF || parsed.snapshot_kind !== "preimport_readonly" || !Array.isArray(parsed.rows)) fail(`LAB_SNAPSHOT_FILE_INVALID:${file}`);
    snapshot[parsed.table] = parsed;
    snapshotInventory.push({ file, sha256: sha256(bytes), rows: parsed.rows.length });
  }
  const compared = compareLabPreimportSnapshot(snapshot, built.validation.normalizedTables);
  const importSql = buildLabImportSql(built.catalog, built.validation, built.compositeSourceDigest, { labSnapshot: snapshot });
  const sqlFile = `${outputPrefix}.sql`;
  await writeNew(sqlFile, importSql);

  const comparison = {
    format: "MULTIPLAN-R5-LAB-PREIMPORT-COMPARE-V2",
    target_project_ref: LAB_PROJECT_REF,
    source_project_ref: "dvcrwzxznuqongutnifn",
    relation_key: ["project_id", "pda_id"],
    comparison_method: "Exact composite primary keys; compare all non-annotation fields; permit only the verified provisional annotation text and the reported NULL target pda.fts.",
    remote_writes_performed: false,
    remote_deployments_performed: false,
    counts: Object.fromEntries(Object.entries(compared.summary).map(([table, value]) => [table, value.rows])),
    matching_identifiers: Object.fromEntries(Object.entries(compared.summary).map(([table, value]) => [table, value.composite_keys])),
    differing_annotations: Object.fromEntries(Object.entries(compared.summary).map(([table, value]) => [table, value.annotation_differences.length])),
    source_fts_expression_sha256: sha256(Buffer.from(SOURCE_PDA_FTS_EXPRESSION, "utf8")),
    allowed_target_fts_state: "pda.fts is an ordinary nullable tsvector; the 8 snapshot rows must have NULL before reconciliation.",
  };
  const compareFile = `${outputPrefix}.comparison.json`;
  await writeNew(compareFile, `${JSON.stringify(comparison, null, 2)}\n`);
  const manifest = {
    format: "MULTIPLAN-R5-LAB-CURRICULAR-SNAPSHOT-IMPORT-V2",
    source_project_ref: "dvcrwzxznuqongutnifn",
    target_project_ref: LAB_PROJECT_REF,
    source_commit: built.sourceCommit,
    source_read_only: true,
    target_applied: false,
    source_manifest_sha256: sha256(await readFile(sourceManifestFile)),
    source_data_manifest_sha256: built.manifestSha256,
    source_schema_reference_sha256: built.schemaSha256,
    verified_source_schema_adjustment: "pda.fts set to GENERATED ALWAYS using the exact expression from the LAB live-recheck evidence; no other schema field changed.",
    pda_fts_expression: SOURCE_PDA_FTS_EXPRESSION,
    source_shard_count: built.hashInventory.length,
    source_shard_hashes: built.hashInventory,
    lab_snapshot_files: snapshotInventory,
    lab_snapshot_comparison_sha256: sha256(await readFile(compareFile)),
    import_sql_sha256: sha256(await readFile(sqlFile)),
    normalized_payload_sha256: built.validation.canonicalPayloadSha256,
    expected_counts: built.validation.counts,
    reconciliation: {
      permitted_pre_state: "Exactly the 8 PDA, 1 project and 8 composite-key links in the supplied LAB snapshot; exact rows except pda.fts NULL and the documented provisional audit_note/note values.",
      permitted_post_state: "Those same rows equal the canonical source rows, with pda.fts equal to the source weighted Spanish tsvector expression.",
      changes: ["pda.audit_note for the eight fixed PDA IDs", "projects_ltg.audit_note for the fixed project ID", "project_pda.note for the eight fixed (project_id,pda_id) pairs", "pda.fts for those eight rows only if the target column is ordinary"],
      any_other_state: "Abort transaction; no deletes, relinks or overwrite of other fields.",
      retry: "Accept only the exact reconciled post-state; do not reapply annotation edits.",
    },
    outputs: [sqlFile, compareFile, sourceSchemaFile].map((file) => ({ file: path.basename(file), sha256: sha256(requireBuffer(file)) })),
  };
  function requireBuffer(file) { return Buffer.from(file === sqlFile ? importSql : file === compareFile ? `${JSON.stringify(comparison, null, 2)}\n` : `${JSON.stringify(sourceSchema, null, 2)}\n`); }
  const manifestFile = `${outputPrefix}.manifest.json`;
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeNew(manifestFile, manifestText);
  process.stdout.write(`${JSON.stringify({ status: "R5_LAB_IMPORT_CANDIDATE_BUILT", target: LAB_PROJECT_REF, counts: built.validation.counts, snapshot: comparison.counts, differingAnnotations: comparison.differing_annotations, compositeRelationKeys: comparison.matching_identifiers.project_pda.length, ftsExpression: "weighted source expression", outputs: [sqlFile, compareFile, sourceSchemaFile, manifestFile].map((file) => ({ file: path.basename(file), sha256: sha256(file === manifestFile ? Buffer.from(manifestText) : requireBuffer(file)) })) })}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(`R5_LAB_IMPORT_CANDIDATE_REJECTED:${error.message}`); process.exitCode = 1; });
