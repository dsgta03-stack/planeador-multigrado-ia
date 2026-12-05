import test from "node:test";
import assert from "node:assert/strict";
import { buildLabImportSql, SOURCE_PDA_FTS_EXPRESSION, validateCatalog } from "../scripts/curricular/verify-and-build-r5-catalog.mjs";

const column = (name, udt_name, options = {}) => ({ name, data_type: udt_name, udt_schema: "pg_catalog", udt_name, nullable: "NO", default: null, is_generated: "NEVER", generation_expression: null, ...options });
const schema = {
  pda: [column("pda_id","text"),column("phase","int2"),column("grade","int2"),column("field","text"),column("content_official","text"),column("pda_official","text"),column("active","bool"),column("verification_status","text"),column("fts","tsvector",{is_generated:"ALWAYS",generation_expression:SOURCE_PDA_FTS_EXPRESSION})],
  pda_metadata: [column("pda_id","text"),column("semantic_domains","_text"),column("possible_problems","_text"),column("compatible_contexts","_text"),column("cognitive_actions","_text"),column("potential_interests","_text"),column("observable_support_needs","_text"),column("potential_axes","_text"),column("multigrade_potential","text",{nullable:"YES"}),column("search_text","text"),column("metadata_version","text"),column("review_status","text"),column("metadata_origin","text"),column("metadata_fts","tsvector",{is_generated:"ALWAYS",generation_expression:"to_tsvector('spanish'::regconfig, COALESCE(search_text, ''::text))"})],
  projects_ltg: [column("project_id","text"),column("phase","int2"),column("grade","int2"),column("book","text"),column("name","text"),column("active","bool"),column("verification_status","text")],
  project_pda: [column("project_id","text"),column("pda_id","text"),column("active","bool"),column("verification_type","text")],
};

function fixture() {
  const tables = {
    pda: [{ pda_id:"P-1",phase:3,grade:1,field:"F",content_official:"C",pda_official:"P",active:true,verification_status:"Verificado" }],
    pda_metadata: [{ pda_id:"P-1",semantic_domains:["D"],possible_problems:[],compatible_contexts:[],cognitive_actions:["A"],potential_interests:[],observable_support_needs:[],potential_axes:[],multigrade_potential:"Alto",search_text:"meta",metadata_version:"V1",review_status:"Inicial",metadata_origin:"heuristic V1" }],
    projects_ltg: [{ project_id:"X-1",phase:3,grade:1,book:"B",name:"N",active:true,verification_status:"No verificado" }],
    project_pda: [{ project_id:"X-1",pda_id:"P-1",active:true,verification_type:"Verificado" }],
  };
  return { format:"MULTIPLAN-CURRICULAR-CATALOG-V1",source_project_ref:"dvcrwzxznuqongutnifn",schema:structuredClone(schema),tables,counts:Object.fromEntries(Object.entries(tables).map(([key,value])=>[key,value.length])) };
}
const tinyCounts = { pda:1,pda_metadata:1,projects_ltg:1,project_pda:1 };

test("catalog verifier checks source, counts, writable row shape, and references while allowing omitted tsvectors", () => {
  const valid = fixture();
  const accepted = validateCatalog(valid,tinyCounts);
  assert.match(accepted.canonicalPayloadSha256,/^[a-f0-9]{64}$/);
  assert.equal(accepted.projectVerificationCounts["No verificado"],1);
  const wrongSource = fixture(); wrongSource.source_project_ref = "uttzuegoegquowakyfoh";
  assert.throws(() => validateCatalog(wrongSource,tinyCounts),/CATALOG_SOURCE_PROJECT_MISMATCH/);
  const orphan = fixture(); orphan.tables.project_pda[0].pda_id = "missing";
  assert.throws(() => validateCatalog(orphan,tinyCounts),/CATALOG_ORPHAN_PROJECT_PDA_RELATION/);
  const wrongStatusCase = fixture(); wrongStatusCase.tables.pda[0].verification_status = "verificado";
  assert.throws(() => validateCatalog(wrongStatusCase,tinyCounts),/CATALOG_PDA_NOT_ACTIVE_VERIFIED_OR_INDEXABLE/);
  const missingColumn = fixture(); delete missingColumn.tables.pda[0].content_official;
  assert.throws(() => validateCatalog(missingColumn,tinyCounts),/CATALOG_ROW_COLUMNS_MISMATCH/);
  const missingSearchText = fixture(); delete missingSearchText.tables.pda_metadata[0].search_text;
  assert.throws(() => validateCatalog(missingSearchText,tinyCounts),/CATALOG_ROW_COLUMNS_MISMATCH/);
  const badFtsContract = fixture(); badFtsContract.schema.pda_metadata.find((item) => item.name === "metadata_fts").generation_expression = "upper(search_text)";
  assert.throws(() => validateCatalog(badFtsContract,tinyCounts),/CATALOG_METADATA_FTS_GENERATION_CONTRACT_MISMATCH/);
  const badPdaFtsContract = fixture(); badPdaFtsContract.schema.pda.find((item) => item.name === "fts").generation_expression = "to_tsvector('english', pda_official)";
  assert.throws(() => validateCatalog(badPdaFtsContract,tinyCounts),/CATALOG_SOURCE_PDA_FTS_GENERATION_CONTRACT_MISMATCH/);
});

test("generated LAB import is serializable, additive-only, schema-checked, and idempotent", () => {
  const catalog = fixture();
  const validation = validateCatalog(catalog,tinyCounts);
  const sql = buildLabImportSql(catalog,validation,"a".repeat(64));
  assert.match(sql,/BEGIN ISOLATION LEVEL SERIALIZABLE/);
  assert.match(sql,/multiplan\.target_project_ref/);
  assert.match(sql,/R5_TARGET_SCHEMA_MISMATCH:pda_metadata/);
  assert.match(sql,/R5_TARGET_ROW_CONFLICT:pda/);
  assert.match(sql,/R5_TARGET_HAS_ROWS_OUTSIDE_SOURCE:projects_ltg/);
  assert.match(sql,/WHERE NOT EXISTS/);
  assert.match(sql,/R5_FINAL_COUNT_MISMATCH:pda/);
  assert.match(sql,/LOCK TABLE public\.pda, public\.pda_metadata/);
  assert.match(sql,/UPDATE _r5_stage_pda SET fts = \(setweight\(to_tsvector\('spanish'::regconfig/);
  assert.match(sql,/R5_TARGET_PDA_FTS_SCHEMA_UNSUPPORTED/);
  assert.match(sql,/R5_TARGET_PDA_FTS_MISMATCH/);
  assert.match(sql,/DO \$r5_insert_pda\$/);
  assert.match(sql,/is_generated <> 'ALWAYS'/);
  assert.match(sql,/R5_TARGET_SCHEMA_MISMATCH:pda/);
  const metadataInsert = sql.split("\n").find((line) => line.startsWith("INSERT INTO public.pda_metadata ("));
  assert.ok(metadataInsert);
  assert.doesNotMatch(metadataInsert,/metadata_fts/);
  assert.match(sql,/R5_SOURCE_MUST_OMIT_GENERATED_METADATA_FTS/);
  assert.match(sql,/R5_TARGET_GENERATED_METADATA_FTS_MISMATCH/);
  assert.doesNotMatch(sql,/DELETE FROM|UPDATE public\.|ON CONFLICT.*DO UPDATE/i);
});
