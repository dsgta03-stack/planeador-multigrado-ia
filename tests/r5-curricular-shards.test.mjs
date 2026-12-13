import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalogFromShards, parseJsonRejectDuplicateKeys } from "../scripts/curricular/build-r5-curricular-shards.mjs";
import { buildLabImportSql, compareLabPreimportSnapshot } from "../scripts/curricular/verify-and-build-r5-catalog.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("curricular PR12 shards match manifest counts, source/target and relational integrity", async () => {
  const sourceManifest=JSON.parse((await readFile(path.join(root,"recovery/curricular-source/source-manifest.json"),"utf8")).replace(/^\uFEFF/,""));
  const built = await buildCatalogFromShards({
    dataDirectory: path.join(root,"recovery/curricular-source/data"),
    schemaFile: path.join(root,"artifacts/r5-curricular-lab-import-20261203-v5.source-schema.json"),
    sourceCommit: sourceManifest.commit,
  });
  assert.deepEqual(built.validation.counts,{pda:1333,pda_metadata:1333,projects_ltg:427,project_pda:1418});
  assert.equal(built.hashInventory.length,28);
  assert.equal(built.manifest.target_applied,false);
  assert.equal(built.manifest.source_project_id,"dvcrwzxznuqongutnifn");
  assert.equal(built.manifest.target_project_id,"uttzuegoegquowakyfoh");
  assert.deepEqual(built.validation.projectVerificationCounts,{Verificado:425,"Sin PDA directo":2});
  assert.equal(built.validation.normalizedTables.pda[0].fts,undefined);
  assert.equal(built.validation.normalizedTables.pda_metadata[0].metadata_fts,undefined);
  const sql=buildLabImportSql(built.catalog,built.validation,built.compositeSourceDigest);
  assert.match(sql,/UPDATE _r5_stage_pda SET fts = \(setweight\(to_tsvector\('spanish'::regconfig/);
  assert.match(sql,/R5_TARGET_GENERATED_METADATA_FTS_MISMATCH/);
});

test("LAB recheck uses composite relation keys and authorizes only the exact 8/1/8 provisional annotations", async () => {
  const sourceManifest=JSON.parse((await readFile(path.join(root,"recovery/curricular-source/source-manifest.json"),"utf8")).replace(/^\uFEFF/,""));
  const built=await buildCatalogFromShards({dataDirectory:path.join(root,"recovery/curricular-source/data"),schemaFile:path.join(root,"artifacts/r5-curricular-lab-import-20261203-v5.source-schema.json"),sourceCommit:sourceManifest.commit});
  const snapshot={source_project:"uttzuegoegquowakyfoh",snapshot_kind:"preimport_readonly"};
  for(const table of ["pda","projects_ltg","project_pda"]) snapshot[table]=JSON.parse((await readFile(path.join(root,"recovery/curricular-source/lab-preimport-snapshot-2026-12-03",`${table}.json`),"utf8")).replace(/^\uFEFF/,""));
  const result=compareLabPreimportSnapshot(snapshot,built.validation.normalizedTables);
  assert.equal(result.summary.project_pda.rows,8);
  assert.equal(result.summary.project_pda.annotation_differences.length,8);
  assert.equal(new Set(result.summary.project_pda.composite_keys).size,8);
  assert.equal(result.summary.pda.annotation_differences.length,8);
  assert.equal(result.summary.projects_ltg.annotation_differences.length,1);
  const sql=buildLabImportSql(built.catalog,built.validation,built.compositeSourceDigest,{labSnapshot:snapshot});
  assert.match(sql,/R5_LAB_PREIMPORT_SNAPSHOT_MISMATCH/);
  assert.match(sql,/R5_LAB_RECONCILED_STATE_MISMATCH/);
  assert.match(sql,/UPDATE public\.project_pda d SET note=src\.note/);
  assert.match(sql,/UPDATE public\.projects_ltg d SET audit_note=src\.audit_note/);
  assert.match(sql,/R5_TARGET_PDA_FTS_MISMATCH/);
  assert.doesNotMatch(sql,/DELETE FROM/i);
  const changedKey=structuredClone(snapshot); changedKey.project_pda.rows[0].pda_id="F5-ENS-5-999";
  assert.throws(()=>compareLabPreimportSnapshot(changedKey,built.validation.normalizedTables),/LAB_PREIMPORT_RELATION_COMPOSITE_KEY_SET_MISMATCH/);
  const changedText=structuredClone(snapshot); changedText.pda.rows[0].pda_official+=" alterado";
  assert.throws(()=>compareLabPreimportSnapshot(changedText,built.validation.normalizedTables),/LAB_PREIMPORT_NON_ANNOTATION_DIFFERENCE:pda/);
  const changedAnnotation=structuredClone(snapshot); changedAnnotation.project_pda.rows[0].note="otra anotación";
  assert.throws(()=>compareLabPreimportSnapshot(changedAnnotation,built.validation.normalizedTables),/LAB_PREIMPORT_ANNOTATION_NOT_AUTHORIZED:project_pda/);
});

test("duplicate JSON keys are rejected before parsing source or manifest", () => {
  assert.throws(()=>parseJsonRejectDuplicateKeys('{"row":{"id":"a","id":"b"}}'),/SHARD_JSON_DUPLICATE_KEY/);
  assert.deepEqual(parseJsonRejectDuplicateKeys('{"row":{"id":"a"},"parts":[1,2]}'),{row:{id:"a"},parts:[1,2]});
});
