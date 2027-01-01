// Audit ALL 1,418 existing v5 project_pda links against official SEP Vinculación
// tables, verified v6 project PDFs, and official PDA metadata (zero AI calls).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteJson, norm } from "./text-cleaners-v6.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SHARDS_ROOT = path.join(REPO_ROOT, "recovery", "curricular-source", "data");
const SEP_TABLES_PATH = "C:/Users/Sanchez O/multiplan-ltg-library/extracted-text/sep-vinculacion-tables.json";
const CHECKPOINT_DIR = "C:/Users/Sanchez O/multiplan-ltg-library/v6-checkpoints";

const STOPWORDS = new Set([
  "para", "como", "desde", "hasta", "sobre", "entre", "durante", "mediante", "hacia",
  "donde", "cuando", "cuales", "cual", "quien", "este", "esta", "estos", "estas",
  "todo", "toda", "todos", "todas", "otro", "otra", "otros", "otras", "mismo", "misma",
  "algo", "cada", "solo", "pero", "sino", "unos", "unas", "porque", "aunque",
  "diferentes", "diversos", "diversas", "situaciones", "contexto", "contextos",
  "cotidianas", "cotidiana", "entorno", "escuela", "comunidad", "familia", "aula",
  "identifica", "reconoce", "describe", "explica", "compara", "ordena", "representa",
  "resuelve", "problemas", "problematicas", "utiliza", "emplea", "apoyo", "partir",
  "manera", "forma", "formas", "traves", "elementos", "caracteristicas", "propiedades",
  "parte", "tipo", "tipos", "valor", "valores", "relacion", "relaciones", "proceso",
  "procesos", "cambios", "acciones", "puede", "pueden", "sean", "sido", "tiene",
  "tienen", "hacen", "hacer", "usando", "primero", "despues", "luego", "finalmente",
  "paulatinamente", "expresa", "oralmente", "escrita", "lengua", "materna", "espanol",
]);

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

function contentTokens(text) {
  return [...new Set(norm(text).split(" ").filter((w) => w.length >= 5 && !STOPWORDS.has(w)))];
}

function matchesSepTable(pda, proj, sepRows) {
  const g = String(pda.grade);
  const nc = norm(pda.content_official);
  const np = norm(proj.name);
  const probe = np.split(" ").slice(0, 4).join(" ");

  for (const row of sepRows) {
    const cell = row.grades?.[g];
    if (!cell || !cell.projects_text) continue;
    const rc = norm(row.content);
    const contentMatch =
      rc === nc ||
      (nc.length >= 22 && rc.includes(nc.slice(0, 26))) ||
      (rc.length >= 22 && nc.includes(rc.slice(0, 26)));
    if (!contentMatch) continue;
    const ns = norm(cell.projects_text);
    if (np.length >= 6 && (ns.includes(np) || (probe.length >= 10 && ns.includes(probe)))) {
      return { matched: true, sep_pdf_page: row.pdf_page ?? null, sep_content: row.content };
    }
  }
  return { matched: false, sep_pdf_page: null, sep_content: null };
}

function main() {
  const pdas = loadShards("pda");
  const links = loadShards("project_pda");
  const sep = JSON.parse(fs.readFileSync(SEP_TABLES_PATH, "utf8"));

  const pdasById = new Map(pdas.map((p) => [p.pda_id, p]));
  const projsById = new Map();
  const actsByProj = new Map();

  for (let g = 1; g <= 6; g++) {
    const ck = JSON.parse(
      fs.readFileSync(path.join(CHECKPOINT_DIR, `projects-activities-g${g}.checkpoint.json`), "utf8"),
    );
    for (const p of ck.projects) projsById.set(p.project_id, p);
    for (const a of ck.activities) {
      const list = actsByProj.get(a.project_id) || [];
      list.push(a);
      actsByProj.set(a.project_id, list);
    }
  }

  const audited = [];
  const counts = {
    OFFICIAL_SEP_VERIFIED: 0,
    CATALOG_V5_VERIFIED_PDF: 0,
    NEEDS_PEDAGOGICAL_REVIEW: 0,
  };
  let gradeMismatches = 0;
  let missingRefs = 0;

  for (const lk of links) {
    const pda = pdasById.get(lk.pda_id);
    const proj = projsById.get(lk.project_id);
    if (!pda || !proj) {
      missingRefs += 1;
      counts.NEEDS_PEDAGOGICAL_REVIEW += 1;
      audited.push({
        pda_id: lk.pda_id,
        project_id: lk.project_id,
        v5_existing: true,
        relation_type: "DIRECT_PROJECT",
        correspondence_status: "NEEDS_PEDAGOGICAL_REVIEW",
        reason: !pda ? "MISSING_PDA" : "MISSING_PROJECT",
        v5_verification_type: lk.verification_type ?? null,
        v5_note: lk.note ?? null,
      });
      continue;
    }

    const gradeOk = Number(pda.grade) === Number(proj.grade);
    if (!gradeOk) gradeMismatches += 1;

    const sepCheck = gradeOk ? matchesSepTable(pda, proj, sep.rows) : { matched: false, sep_pdf_page: null };

    // Lexical/content alignment with project related_contents + purpose + name
    const projText = norm(
      `${proj.name} ${proj.extracted_from_pdf.related_contents_cleaned.join(" ")} ${proj.extracted_from_pdf.purpose_extracted}`,
    );
    const nc = norm(pda.content_official);
    const exactContentInRelated = proj.extracted_from_pdf.related_contents_cleaned.some(
      (rc) => norm(rc) === nc || (nc.length >= 18 && norm(rc).includes(nc.slice(0, 22))),
    );
    const tokens = contentTokens(`${pda.content_official} ${pda.pda_official}`);
    const overlapTokens = tokens.filter((t) => projText.includes(t));

    // Identify supporting activity IDs for this project
    const projActs = (actsByProj.get(proj.project_id) || []).filter(
      (a) => a.curated_pedagogical.substance_level !== "LOW",
    );
    const supportingActIds = projActs.slice(0, 4).map((a) => a.activity_id);

    let status = "NEEDS_PEDAGOGICAL_REVIEW";
    let evidenceBasis = "";

    if (!gradeOk) {
      status = "NEEDS_PEDAGOGICAL_REVIEW";
      evidenceBasis = `GRADE_MISMATCH:pda_g${pda.grade}_vs_proj_g${proj.grade}`;
    } else if (sepCheck.matched) {
      status = "OFFICIAL_SEP_VERIFIED";
      evidenceBasis = `SEP_VINCULACION_PDF_P${sepCheck.sep_pdf_page ?? "n/d"}+PROJECT_PDF_${proj.pdf_sha256_prefix}`;
    } else if (
      proj.verification_status === "VERIFIED_PDF" &&
      (exactContentInRelated || overlapTokens.length >= 1)
    ) {
      status = "CATALOG_V5_VERIFIED_PDF";
      evidenceBasis = exactContentInRelated
        ? `RELATED_CONTENTS_EXACT+PROJECT_PDF_${proj.pdf_sha256_prefix}`
        : `V5_LINK+TOKEN_ALIGN(${overlapTokens.slice(0, 3).join(",")})+PROJECT_PDF_${proj.pdf_sha256_prefix}`;
    } else if (proj.verification_status === "VERIFIED_PDF") {
      // Keep flagged transparently if zero lexical alignment in project text
      status = "NEEDS_PEDAGOGICAL_REVIEW";
      evidenceBasis = `V5_LINK_ZERO_LEXICAL_OVERLAP+PROJECT_PDF_${proj.pdf_sha256_prefix}`;
    } else {
      status = "NEEDS_PEDAGOGICAL_REVIEW";
      evidenceBasis = "LOW_TEXT_PDF";
    }

    counts[status] += 1;

    audited.push({
      link_id: `V6-LK-V5-${lk.project_id}__${lk.pda_id}`,
      pda_id: lk.pda_id,
      grade: Number(pda.grade),
      field: pda.field,
      relation_type: "DIRECT_PROJECT",
      target_id: proj.project_id,
      target_kind: "project_ltg",
      book: proj.book,
      title: proj.name,
      pages_printed: `${proj.pages_printed.start}-${proj.pages_printed.end}`,
      pages_pdf: `${proj.pages_pdf.start}-${proj.pages_pdf.end}`,
      pdf_sha256_prefix: proj.pdf_sha256_prefix,
      supporting_activity_ids: supportingActIds,
      correspondence_status: status,
      evidence_basis: evidenceBasis,
      sep_vinculacion_confirmed: sepCheck.matched,
      exact_related_content_match: exactContentInRelated,
      overlap_tokens: overlapTokens.slice(0, 6),
      v5_existing: true,
      v5_verification_type: lk.verification_type ?? null,
      v5_note: lk.note ?? null,
    });
  }

  audited.sort((a, b) => a.grade - b.grade || a.pda_id.localeCompare(b.pda_id) || a.target_id.localeCompare(b.target_id));

  const outPath = path.join(CHECKPOINT_DIR, "existing-1418-links.checkpoint.json");
  const summary = {
    total_v5_links: links.length,
    counts,
    grade_mismatches: gradeMismatches,
    missing_refs: missingRefs,
    official_sep_verified_pct: Number(((counts.OFFICIAL_SEP_VERIFIED / links.length) * 100).toFixed(1)),
    verified_total_pct: Number(
      (((counts.OFFICIAL_SEP_VERIFIED + counts.CATALOG_V5_VERIFIED_PDF) / links.length) * 100).toFixed(1),
    ),
    needs_review_pct: Number(((counts.NEEDS_PEDAGOGICAL_REVIEW / links.length) * 100).toFixed(1)),
  };

  atomicWriteJson(outPath, {
    schema_version: "V6-EXISTING-1418-LINKS-CHECKPOINT-V1",
    generated_at: new Date().toISOString(),
    summary,
    links: audited,
  });

  console.log(`AUDIT_1418_COMPLETE: ${JSON.stringify(summary)}`);
}

main();
