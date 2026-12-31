import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadV5ReadOnlyData } from "./audit-math-pda-gaps.mjs";
import { stripEditorialCredits } from "./curation-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(__dirname, "ltg-library-manifest.json");
const PHASE2_PATH = path.join(__dirname, "phase2-verified-curation-sample.json");
const UNLINKED_PATH = path.join(__dirname, "unlinked-364-pda-coverage.json");

const ALLOWED_CATEGORIES = new Set([
  "DIRECT_PROJECT_LINK",
  "COMPLEMENTARY_ACTIVITY",
  "NUESTROS_SABERES_REFERENCE",
  "OTHER_LTG_SUPPORT",
  "NO_VERIFIABLE_LTG_CORRESPONDENCE",
]);

test("ltg-library-manifest.json records all 36 Drive PDFs with valid SHA-256 and page counts", () => {
  const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(m.pdfs_committed_to_git, false);
  assert.equal(m.totals.library_pdfs, 36);
  assert.equal(m.totals.missing_core_books, 0);
  assert.equal(m.totals.error_books, 0);
  assert.ok(m.totals.total_pages_indexed > 8000);

  for (const b of m.books) {
    assert.match(b.sha256, /^[0-9a-f]{64}$/);
    assert.ok(b.page_count > 0, `Expected positive page_count for ${b.filename}`);
    assert.ok(b.size_bytes > 0);
    assert.ok(b.source);
    assert.ok(b.text_availability);
    assert.ok(b.extraction_quality);
  }
});

test("phase2-verified-curation-sample.json verifies activities against original PDFs with strict provenance separation", () => {
  const data = loadV5ReadOnlyData();
  const actsById = new Map(data.activities.map((a) => [Number(a.id), a]));
  const projsById = new Map(data.projects.map((p) => [p.project_id, p]));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const maxPagesByKey = new Map();
  for (const b of manifest.books) {
    maxPagesByKey.set(`${b.grade}:${b.category}`, b.page_count);
  }

  const p2 = JSON.parse(fs.readFileSync(PHASE2_PATH, "utf8"));
  assert.equal(p2.ai_calls, 0);
  assert.equal(p2.catalog_v5_modified, false);
  assert.equal(p2.supabase_modified, false);
  assert.equal(p2.totals.project_books_indexed, 18);
  assert.equal(p2.totals.unresolved_books, 0);
  assert.equal(p2.totals.verified_against_pdf, p2.totals.total_curated_activities);
  assert.ok(p2.totals.total_curated_activities >= 29);

  // Every one of the 18 project books achieved 100% project title offset match
  for (const off of p2.printed_page_offsets) {
    assert.equal(off.matched_count, off.total_projects, `Offset mismatch in G${off.grade} ${off.category}`);
  }

  for (const rec of p2.curated_activities) {
    const v5Act = actsById.get(Number(rec.activity_id));
    const v5Proj = projsById.get(rec.project_id);
    assert.ok(v5Act, `Missing v5 activity ${rec.activity_id}`);
    assert.ok(v5Proj, `Missing v5 project ${rec.project_id}`);
    assert.equal(rec.before_v5.materials, v5Act.materials);
    assert.equal(rec.before_v5.evidence_or_record, v5Act.evidence_or_record);
    assert.ok(rec.verified_from_original_pdf);
    assert.ok(rec.curated_pedagogical_metadata);
    assert.match(rec.verified_from_original_pdf.pdf_sha256_prefix, /^[0-9a-f]{12}$/);
    assert.ok(rec.verified_from_original_pdf.extracted_chars_in_slice >= 100);

    // Check PDF page bounds never exceed real book page_count
    const [pStart, pEnd] = rec.verified_from_original_pdf.pdf_pages_verified.split("-").map(Number);
    const cat = rec.book.toLowerCase().includes("aula")
      ? "proyectos_de_aula"
      : rec.book.toLowerCase().includes("escolar")
        ? "proyectos_escolares"
        : "proyectos_comunitarios";
    const maxP = maxPagesByKey.get(`${rec.grade}:${cat}`);
    assert.ok(pStart >= 1 && pEnd >= pStart && pEnd <= maxP, `Page bounds out of range for act ${rec.activity_id}: ${pStart}-${pEnd} > ${maxP}`);

    // No editorial credits leaked into materials_verified
    for (const mat of rec.verified_from_original_pdf.materials_verified) {
      assert.equal(
        stripEditorialCredits(mat).removedCredits.length,
        0,
        `Editorial credit leak in materials_verified of act ${rec.activity_id}: ${mat}`,
      );
    }
  }
});

test("unlinked-364-pda-coverage.json classifies all 364 unlinked PDAs with zero duplicates or invalid IDs", () => {
  const data = loadV5ReadOnlyData();
  const pdasById = new Map(data.pdas.map((p) => [p.pda_id, p]));
  const projsById = new Map(data.projects.map((p) => [p.project_id, p]));
  const linkedIds = new Set(data.links.map((l) => l.pda_id));

  const cov = JSON.parse(fs.readFileSync(UNLINKED_PATH, "utf8"));
  assert.equal(cov.ai_calls, 0);
  assert.equal(cov.catalog_v5_modified, false);
  assert.equal(cov.supabase_modified, false);
  assert.equal(cov.totals.unlinked_pdas_analyzed, 364);
  assert.equal(cov.totals.spc_unlinked_analyzed, 116);
  assert.equal(cov.spc_116_pdas.length, 116);
  assert.equal(cov.ea092f13_six_math_pdas.length, 6);
  assert.deepEqual(cov.library_books_loaded.nuestros_saberes_grades, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(cov.library_books_loaded.project_books_grades, [1, 2, 3, 4, 5, 6]);

  const seen = new Set();
  for (const row of cov.all_364_pdas) {
    assert.ok(!seen.has(row.pda_id), `Duplicate PDA ${row.pda_id}`);
    seen.add(row.pda_id);
    assert.ok(pdasById.has(row.pda_id), `Unknown PDA ${row.pda_id}`);
    assert.ok(!linkedIds.has(row.pda_id), `PDA ${row.pda_id} was already linked in v5`);
    assert.ok(ALLOWED_CATEGORIES.has(row.primary_category), `Invalid category ${row.primary_category}`);

    for (const mp of row.sep_vinculacion.matched_catalog_projects) {
      assert.ok(projsById.has(mp.project_id), `Unknown matched project ${mp.project_id}`);
    }
  }
  assert.equal(seen.size, 364);

  const catSum = Object.values(cov.totals.overall_by_category).reduce((a, b) => a + b, 0);
  assert.equal(catSum, 364);
  const spcSum = Object.values(cov.totals.spc_by_category).reduce((a, b) => a + b, 0);
  assert.equal(spcSum, 116);
});
