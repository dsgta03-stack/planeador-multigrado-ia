import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SHARDS_ROOT = path.join(REPO_ROOT, "recovery", "curricular-source", "data");
const AUDIT_DIR =
  "C:/Users/Sanchez O/.gemini/antigravity/brain/2ebd03ad-17e6-4825-a33c-11f37e5c414d/scratch/catalog-v5-audit";

export const TARGET_MATH_PDA_IDS = [
  "F3-SPC-1-026",
  "F3-SPC-2-037",
  "F4-SPC-3-045",
  "F4-SPC-4-047",
  "F5-SPC-5-060",
  "F5-SPC-6-061",
];

function loadShards(subdir) {
  const dir = path.join(SHARDS_ROOT, subdir);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      return Array.isArray(parsed.rows) ? parsed.rows : [];
    });
}

export function loadV5ReadOnlyData() {
  const pdas = loadShards("pda");
  const links = loadShards("project_pda");
  const auditReport = JSON.parse(
    fs.readFileSync(path.join(AUDIT_DIR, "catalog_v5_full_audit_report.json"), "utf8"),
  );
  const curationInventory = JSON.parse(
    fs.readFileSync(path.join(AUDIT_DIR, "catalog_v5_curation_inventory.json"), "utf8"),
  );
  const projects = JSON.parse(
    fs.readFileSync(path.join(AUDIT_DIR, "projects_ltg_all_427.json"), "utf8"),
  );
  const activities = JSON.parse(
    fs.readFileSync(path.join(AUDIT_DIR, "ltg_activities_all_2364.json"), "utf8"),
  );
  return { pdas, links, auditReport, curationInventory, projects, activities };
}

function main() {
  const { pdas, links, auditReport, projects, activities } = loadV5ReadOnlyData();
  const linkedPdaIds = new Set(links.map((l) => l.pda_id));

  const coverageByField = {};
  for (const p of pdas) {
    const bucket = (coverageByField[p.field] ||= {
      total: 0,
      linked: 0,
      unlinked: 0,
      unlinked_pct: 0,
      by_grade_unlinked: {},
    });
    bucket.total += 1;
    if (linkedPdaIds.has(p.pda_id)) {
      bucket.linked += 1;
    } else {
      bucket.unlinked += 1;
      const g = String(p.grade);
      bucket.by_grade_unlinked[g] = (bucket.by_grade_unlinked[g] || 0) + 1;
    }
  }
  for (const stats of Object.values(coverageByField)) {
    stats.unlinked_pct = Number(((stats.unlinked / stats.total) * 100).toFixed(1));
  }

  const spcUnlinked = pdas.filter(
    (p) => p.field === "Saberes y Pensamiento Científico" && !linkedPdaIds.has(p.pda_id),
  );
  const spcUnlinkedByContent = {};
  for (const p of spcUnlinked) {
    spcUnlinkedByContent[p.content_official] =
      (spcUnlinkedByContent[p.content_official] || 0) + 1;
  }

  const math6Target = TARGET_MATH_PDA_IDS.map((id) => {
    const p = pdas.find((row) => row.pda_id === id);
    const pLinks = links.filter((l) => l.pda_id === id);
    return {
      pda_id: id,
      grade: p?.grade ?? null,
      phase: p?.phase ?? null,
      field: p?.field ?? null,
      content_official: p?.content_official ?? null,
      pda_official: p?.pda_official ?? null,
      existing_links: pLinks.length,
    };
  });

  const summary = {
    generated_from: "catalog_v5_readonly_offline_snapshot",
    catalog_modified: false,
    supabase_modified: false,
    ai_calls: 0,
    totals: {
      pda: pdas.length,
      pda_linked: linkedPdaIds.size,
      pda_unlinked: pdas.length - linkedPdaIds.size,
      projects_ltg: projects.length,
      ltg_activities: activities.length,
      project_pda_links: links.length,
      math6_unlinked: math6Target.filter((x) => x.existing_links === 0).length,
    },
    reused_v5_audit_priorities: {
      p1_orphan_or_low_substance: 140,
      p2_truncated_records: 431,
      p3_ocr_or_credits_exclusive: 23,
      p3_ocr_or_credits_cumulative: 65,
      p4_editorial_boilerplate_or_dup: 1392,
      projects_with_observations: 273,
      projects_raw_audit: auditReport.projects,
      activities_raw_audit: auditReport.activities,
    },
    relational_coverage_by_field: coverageByField,
    spc_unlinked_by_content: spcUnlinkedByContent,
    target_math_pdas_ea092f13: math6Target,
    evaluated_candidate_projects_by_grade: {
      "1": ["F3-LTG-1-AUL-010", "F3-LTG-1-AUL-011", "F3-LTG-1-ESC-009", "F3-LTG-1-ESC-010", "F3-LTG-1-ESC-012"],
      "2": ["F3-LTG-2-AUL-009", "F3-LTG-2-AUL-010", "F3-LTG-2-COM-007", "F3-LTG-2-ESC-007"],
      "3": ["F4-LTG-3-ESC-009", "F4-LTG-3-AUL-009", "F4-LTG-3-ESC-008", "F4-LTG-3-ESC-011"],
      "4": ["F4-LTG-4-COM-010", "F4-LTG-4-ESC-008", "F4-LTG-4-ESC-010"],
      "5": ["F5-LTG-5-COM-010", "F5-LTG-5-COM-011", "F5-LTG-5-ESC-009", "F5-LTG-5-AUL-011"],
      "6": ["F5-LTG-6-COM-011", "F5-LTG-6-COM-009", "F5-LTG-6-COM-010", "F5-LTG-6-AUL-012"],
    },
    local_source_availability: {
      available_on_disk: [
        "C:/Users/Sanchez O/Downloads/Descargas organizadas/Hojas de cálculo/BASE PROYECTOS LTG – FASE 3.xlsx (1.º grado únicamente, 69 proyectos)",
        "C:/Users/Sanchez O/Downloads/Descargas organizadas/Hojas de cálculo/Copia de BASE MAESTRA NEM – FASE 3.xlsx",
        "C:/Users/Sanchez O/Documents/docs. Venustiano Carranza Garza/Planeación y materiales/Libros y recursos/6° P6SDA NUESTROS SABERES.pdf",
        "C:/Users/Sanchez O/OneDrive/6° P6SDA NUESTROS SABERES_OCR.pdf",
        "C:/Users/Sanchez O/Desktop/snaptube/Download/Browser/ACTUALIZADO 6TO CONTENIDOS, PDA Y PROYECTOS conv[1].pdf",
        "C:/Users/Sanchez O/Downloads/Descargas organizadas/PDF/Programa_Sintetico_Fase_3.pdf",
        "C:/Users/Sanchez O/Desktop/snaptube/Download/planea/programa-analitico-5to-grado-me.pdf",
        "C:/Users/Sanchez O/Desktop/snaptube/Download/planea/6ss-programa-analitico-anual-y-proyectos-sexto-grado.pdf",
      ],
      missing_locally: [
        "18 PDF oficiales de Proyectos CONALITEG (P1PAA..P6PCA, Proyectos de Aula / Escolares / Comunitarios)",
        "Nuestros Saberes 1.º a 5.º grado (PDF oficiales locales)",
        "Múltiples Lenguajes: Trazos y números 1.º grado (PDF oficial local)",
      ],
      note_on_conaliteg_tls:
        "No se eludió TLS: con reloj local 2026-12-31, la conexión directa a libros.conaliteg.gob.mx reportó SEC_E_CERT_EXPIRED.",
    },
  };

  const outPath = path.join(__dirname, "phase1-audit-summary.json");
  fs.writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify({
      status: "AUDIT_SUMMARY_WRITTEN",
      path: outPath,
      totals: summary.totals,
    }),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
