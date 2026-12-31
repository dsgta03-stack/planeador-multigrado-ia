import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanProjectPurposeAndProduct,
  detectActivityDefects,
  normalizeOcrMaterials,
  stripEditorialCredits,
  validateCuratedSample,
} from "./curation-lib.mjs";
import { loadV5ReadOnlyData, TARGET_MATH_PDA_IDS } from "./audit-math-pda-gaps.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function buildIndex() {
  const data = loadV5ReadOnlyData();
  return {
    pdasById: new Map(data.pdas.map((r) => [r.pda_id, r])),
    projectsById: new Map(data.projects.map((r) => [r.project_id, r])),
    activitiesById: new Map(data.activities.map((r) => [Number(r.id), r])),
    linksByPdaId: data.links.reduce((map, l) => {
      const list = map.get(l.pda_id) || [];
      list.push(l);
      map.set(l.pda_id, list);
      return map;
    }, new Map()),
  };
}

test("stripEditorialCredits removes author, state, and Escenario header tail", () => {
  const raw =
    "En este proyecto identificarás patrones simétricos en artesanías. Autora: Luz María Luna Martínez Profesora-Investigadora de la Escuela Normal Superior de México ciudad de méxico Rutila Vega Rubio, tlaxcala 139 Escenario comunitario La semana pasada vinieron de visita.";
  const res = stripEditorialCredits(raw);
  assert.ok(res.removedCredits.length >= 2);
  assert.equal(
    res.cleaned,
    "En este proyecto identificarás patrones simétricos en artesanías.",
  );
});

test("normalizeOcrMaterials cleans 'o ' bullets, credits, broken semicolons, and instructions", () => {
  const bullets = normalizeOcrMaterials(
    "o Hojas de colores o Una cartulina u hoja de rotafolio; o Un juego de geometría o Lápices de colores",
  );
  assert.deepEqual(bullets.items, [
    "Hojas de colores",
    "Una cartulina u hoja de rotafolio",
    "Un juego de geometría",
    "Lápices de colores",
  ]);
  assert.ok(bullets.warnings.includes("MATERIALS_OCR_BULLETS"));

  const creditOnly = normalizeOcrMaterials("Luz Fernanda Jacinto Rodero, ciudad de méxico");
  assert.deepEqual(creditOnly.items, []);
  assert.ok(creditOnly.warnings.includes("MATERIALS_AUTHOR_CREDIT"));

  const brokenSemi = normalizeOcrMaterials(
    "Una canica; Una cinta métrica; flexómetro; Una regla de 15 cm con divisiones en los; centímetros y milímetros; Un gis",
  );
  assert.ok(brokenSemi.items.includes("Una regla de 15 cm con divisiones en los centímetros y milímetros"));
  assert.ok(brokenSemi.warnings.includes("MATERIALS_BROKEN_PHRASE_SEMI"));

  const leakedInstr = normalizeOcrMaterials(
    "Colocaremos la cinta en: 2. Tomando en cuenta los acuerdos a los que llegaron en comunidad, realicen la Cinta de prevención de la obesidad. 3. Hagan un cartel usando una cartulina y plumones. Lola Pelayo, jalisco a) En él expliquen al resto de la comunidad escolar para qué sirve la Cinta de prevención de la obesidad...",
  );
  assert.deepEqual(leakedInstr.items, []);
  assert.ok(leakedInstr.warnings.includes("MATERIALS_AUTHOR_CREDIT"));
  assert.ok(leakedInstr.removedFragments.length >= 1);
});

test("cleanProjectPurposeAndProduct flags duplicate and truncated central_product", () => {
  const res = cleanProjectPurposeAndProduct({
    name: "Descubre un tesoro en el suelo",
    purpose:
      "En este proyecto reconocerás la relación del suelo y los pueblos originarios. Descubre un tesoro en el suelo Alex Flores Avila, puebla",
    central_product:
      "En este proyecto reconocerás la relación del suelo y los pueblos originarios",
  });
  assert.ok(res.defects.includes("PURPOSE_CREDIT"));
  assert.ok(res.defects.includes("CENTRAL_PRODUCT_DUP_PURPOSE"));
  assert.equal(res.needsPdfReextraction, true);
  assert.ok(!res.cleanedPurpose.includes("Alex Flores Avila"));
});

test("detectActivityDefects catches boilerplate, dangling colon, credit leak, and truncation", () => {
  const defects1580 = detectActivityDefects({
    activity_summary:
      "Momento «Socializamos y aplicamos» del proyecto «¡Ingenieras e ingenieros a la obra!», delimitado conforme a los encabezados y páginas impresas del Libro de Texto Gratuito.",
    guiding_questions: "¿Cómo pueden hacer construcciones respetuosas?",
    evidence_or_record: "a) Escriban una ficha descriptiva que incluya:",
    materials: "Luz Fernanda Jacinto Rodero, ciudad de méxico",
    product_contribution: "",
  });
  assert.ok(defects1580.includes("SUMMARY_BOILERPLATE_DELIMITADO"));
  assert.ok(defects1580.includes("EVIDENCE_DANGLING_COLON"));
  assert.ok(defects1580.includes("MATERIALS_AUTHOR_CREDIT"));

  const defects1134 = detectActivityDefects({
    activity_summary:
      "Momento “Reflexionamos el camino andado” del proyecto “Conservemos la flora y la fauna”, delimitado conforme a los encabezados y páginas impresas del Libro de Texto Gratuito.",
    guiding_questions: null,
    evidence_or_record:
      "Filomena Tun Cocon, quintana roo Filomena Tun Cocon, quintana roo 129 Escenario comunitario a) Elaboren una historieta para difundirla en un boletín o en el per",
    materials: null,
    product_contribution: "",
  });
  assert.ok(defects1134.includes("EVIDENCE_AUTHOR_CREDIT"));
  assert.ok(defects1134.includes("EVIDENCE_TRUNCATED"));
});

test("phase1-math-curation-sample.json passes strict provenance and integrity validation", () => {
  const v5Index = buildIndex();
  const samplePath = path.join(__dirname, "phase1-math-curation-sample.json");
  const sample = JSON.parse(fs.readFileSync(samplePath, "utf8"));

  assert.equal(sample.catalog_v5_modified, false);
  assert.equal(sample.supabase_modified, false);
  assert.equal(sample.ai_calls, 0);

  const ids = sample.items.map((i) => i.pda_id).sort();
  assert.deepEqual(ids, [...TARGET_MATH_PDA_IDS].sort());

  for (const item of sample.items) {
    assert.equal(item.before_v5.existing_links, 0);
  }

  // Grades 1, 4, and 5 must NOT force project links
  for (const noProjId of ["F3-SPC-1-026", "F4-SPC-4-047", "F5-SPC-5-060"]) {
    const item = sample.items.find((i) => i.pda_id === noProjId);
    assert.equal(item.disposition, "NO_DIRECT_PROJECT_FOUND");
    assert.equal(item.proposed_project_pda_links.length, 0);
  }

  // Check provenance validation helper
  const validation = validateCuratedSample(sample, v5Index);
  assert.equal(validation.ok, true, `Validation errors: ${validation.errors.join(", ")}`);

  // Verify truncated activities 1580, 1590, 1134, 761 are explicitly pending PDF verification
  const actMap = new Map();
  for (const item of sample.items) {
    for (const ps of item.project_samples) {
      for (const as of ps.activity_samples) {
        actMap.set(as.activity_id, as);
      }
    }
  }
  for (const truncId of [761, 763, 764, 1134, 1580, 1590, 1706]) {
    assert.equal(actMap.get(truncId)?.after_curated.pending_pdf_verification, true, `Expected ${truncId} to be flagged pending_pdf_verification`);
  }
  assert.deepEqual(actMap.get(1578)?.after_curated.verified_from_source.materials_cleaned, [
    "Hojas de colores",
    "Una cartulina u hoja de rotafolio",
    "Un juego de geometría",
    "Lápices de colores",
  ]);
  assert.deepEqual(actMap.get(1580)?.after_curated.verified_from_source.materials_cleaned, []);
  assert.equal(actMap.get(1580)?.after_curated.verified_from_source.evidence_truncated_flag, true);
  assert.equal(
    actMap.get(108)?.after_curated.verified_from_source.materials_cleaned.includes(
      "Una regla de 15 cm con divisiones en los centímetros y milímetros",
    ),
    true,
  );
});

test("phase1-audit-summary.json matches expected v5 catalog counts", () => {
  const summaryPath = path.join(__dirname, "phase1-audit-summary.json");
  const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
  assert.equal(summary.totals.pda, 1333);
  assert.equal(summary.totals.projects_ltg, 427);
  assert.equal(summary.totals.ltg_activities, 2364);
  assert.equal(summary.totals.project_pda_links, 1418);
  assert.equal(summary.totals.math6_unlinked, 6);
  assert.equal(summary.totals.pda_unlinked, 364);
});
