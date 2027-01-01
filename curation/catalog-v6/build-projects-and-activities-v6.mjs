// Resumable batch processor for ALL 427 projects and 2,364 activities (grades 1-6).
// Writes atomic per-grade checkpoints to C:\Users\Sanchez O\multiplan-ltg-library\v6-checkpoints\
// Zero AI calls. Zero modifications to v5, LAB, or production.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  atomicWriteJson,
  extractActivityFieldsFromPdf,
  extractProjectFieldsFromPdf,
  norm,
} from "./text-cleaners-v6.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.resolve(__dirname, "..", "catalog-v5", "ltg-library-manifest.json");
const AUDIT_DIR =
  "C:/Users/Sanchez O/.gemini/antigravity/brain/2ebd03ad-17e6-4825-a33c-11f37e5c414d/scratch/catalog-v5-audit";
const CHECKPOINT_DIR = "C:/Users/Sanchez O/multiplan-ltg-library/v6-checkpoints";

function bookCategoryForName(bookName) {
  const n = norm(bookName);
  if (n.includes("aula")) return "proyectos_de_aula";
  if (n.includes("escolar")) return "proyectos_escolares";
  if (n.includes("comunitar")) return "proyectos_comunitarios";
  return null;
}

function detectBookBestOffset(bookCache, gradeProjects) {
  const votes = new Map();
  const matchedByProjectId = new Map();
  for (const proj of gradeProjects) {
    const titleNorm = norm(proj.name);
    const words = titleNorm.split(" ").filter(Boolean);
    const probe4 = words.slice(0, 4).join(" ");
    const probe3 = words.slice(0, 3).join(" ");
    const startPrinted = Number(proj.start_page);
    if (!probe3 || !Number.isFinite(startPrinted)) continue;

    let hitPage = null;
    for (let delta = -4; delta <= 8; delta++) {
      const idx = startPrinted + delta - 1;
      if (idx < 0 || idx >= bookCache.pages.length) continue;
      const nt = norm(bookCache.pages[idx].text);
      if ((probe4 && nt.includes(probe4)) || nt.includes(probe3)) {
        hitPage = idx + 1;
        break;
      }
    }
    if (hitPage === null) {
      for (let i = 0; i < bookCache.pages.length; i++) {
        const nt = norm(bookCache.pages[i].text);
        if ((probe4 && nt.includes(probe4)) || (probe3.length >= 12 && nt.includes(probe3))) {
          hitPage = i + 1;
          break;
        }
      }
    }
    if (hitPage !== null) {
      const off = hitPage - startPrinted;
      votes.set(off, (votes.get(off) || 0) + 1);
      matchedByProjectId.set(proj.project_id, { pdf_start: hitPage, offset: off, exact_match: true });
    }
  }
  let bestOffset = 0;
  let bestVotes = -1;
  for (const [off, v] of votes.entries()) {
    if (v > bestVotes) {
      bestOffset = off;
      bestVotes = v;
    }
  }
  return { bestOffset, matchedByProjectId };
}

function getSlice(bookCache, pdfStart, pdfEnd) {
  const s = Math.max(1, Math.min(bookCache.page_count, pdfStart));
  const e = Math.max(s, Math.min(bookCache.page_count, pdfEnd));
  const pages = [];
  for (let p = s; p <= e; p++) {
    const pg = bookCache.pages[p - 1];
    if (pg) pages.push(pg);
  }
  return {
    pdf_start: s,
    pdf_end: e,
    text: pages.map((p) => `[PDF p.${p.pdf_page}]\n${p.text}`).join("\n\n"),
    char_count: pages.reduce((sum, p) => sum + (p.char_count || 0), 0),
  };
}

function main() {
  const force = process.argv.includes("--force");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const projectsAll = JSON.parse(fs.readFileSync(path.join(AUDIT_DIR, "projects_ltg_all_427.json"), "utf8"));
  const activitiesAll = JSON.parse(fs.readFileSync(path.join(AUDIT_DIR, "ltg_activities_all_2364.json"), "utf8"));

  const projectBooks = manifest.books.filter((b) =>
    ["proyectos_de_aula", "proyectos_escolares", "proyectos_comunitarios"].includes(b.category),
  );
  const bookByKey = new Map(projectBooks.map((b) => [`${b.grade}:${b.category}`, b]));

  const globalStats = {
    grades_processed: 0,
    grades_resumed: 0,
    projects_total: 0,
    projects_verified_pdf: 0,
    projects_purpose_repaired: 0,
    projects_product_deduplicated: 0,
    activities_total: 0,
    activities_verified_pdf: 0,
    activities_boilerplate_replaced: 0,
    activities_questions_repaired: 0,
    activities_material_credits_removed: 0,
    activities_materials_normalized: 0,
    activities_evidence_repaired: 0,
    activities_substance_recovered: 0,
    substance_counts: { HIGH: 0, MEDIUM: 0, LOW: 0 },
  };

  for (let g = 1; g <= 6; g++) {
    const ckPath = path.join(CHECKPOINT_DIR, `projects-activities-g${g}.checkpoint.json`);
    if (!force && fs.existsSync(ckPath)) {
      const existing = JSON.parse(fs.readFileSync(ckPath, "utf8"));
      accumulateStats(globalStats, existing.stats);
      globalStats.grades_resumed += 1;
      console.log(`RESUME G${g}: ${existing.projects.length} projects, ${existing.activities.length} activities`);
      continue;
    }

    const gradeProjects = projectsAll.filter((p) => Number(p.grade) === g);
    const gradeProjectIds = new Set(gradeProjects.map((p) => p.project_id));
    const gradeActivities = activitiesAll.filter((a) => gradeProjectIds.has(a.project_id));

    // Load the 3 project books for this grade
    const bookData = new Map();
    for (const cat of ["proyectos_de_aula", "proyectos_escolares", "proyectos_comunitarios"]) {
      const entry = bookByKey.get(`${g}:${cat}`);
      if (!entry) throw new Error(`Missing project book for G${g} ${cat}`);
      const cache = JSON.parse(fs.readFileSync(entry.extracted_pages_json, "utf8"));
      const catProjects = gradeProjects.filter((p) => bookCategoryForName(p.book) === cat);
      const offInfo = detectBookBestOffset(cache, catProjects);
      bookData.set(cat, { entry, cache, ...offInfo });
    }

    const outProjects = [];
    const projMetaById = new Map();

    for (const v5Proj of gradeProjects) {
      const cat = bookCategoryForName(v5Proj.book);
      const bd = bookData.get(cat);
      if (!bd) throw new Error(`Unknown book category for ${v5Proj.project_id}: ${v5Proj.book}`);
      const printedStart = Number(v5Proj.start_page);
      const printedEnd = Number(v5Proj.end_page);
      const span = Math.max(0, printedEnd - printedStart);
      const match = bd.matchedByProjectId.get(v5Proj.project_id);
      const projOffset = match ? match.offset : bd.bestOffset;
      const pdfStart = match ? match.pdf_start : printedStart + projOffset;
      const pdfEnd = Math.min(bd.cache.page_count, pdfStart + span);

      const slice = getSlice(bd.cache, pdfStart, pdfEnd);
      const extracted = extractProjectFieldsFromPdf(slice.text, v5Proj);

      projMetaById.set(v5Proj.project_id, { bd, projOffset, pdfStart: slice.pdf_start, pdfEnd: slice.pdf_end });

      outProjects.push({
        project_id: v5Proj.project_id,
        grade: Number(v5Proj.grade),
        book: v5Proj.book,
        book_category: cat,
        scenario: v5Proj.scenario,
        name: v5Proj.name,
        pages_printed: { start: printedStart, end: printedEnd },
        pages_pdf: { start: slice.pdf_start, end: slice.pdf_end },
        page_offset_applied: projOffset,
        offset_source: match ? "exact_project_title_match" : "book_mode_offset",
        pdf_file: bd.entry.filename,
        pdf_sha256_prefix: bd.entry.sha256.slice(0, 12),
        pdf_edition: bd.entry.edition,
        pdf_isbn: bd.entry.isbn,
        verification_status: slice.char_count >= 100 ? "VERIFIED_PDF" : "LOW_TEXT_PDF",
        extracted_from_pdf: {
          purpose_extracted: extracted.purpose_extracted,
          product_extracted: extracted.product_extracted,
          opening_questions_extracted: extracted.opening_questions_extracted,
          related_contents_cleaned: extracted.related_contents_cleaned,
          extracted_chars_in_slice: slice.char_count,
          removed_editorial_credits: extracted.removed_editorial_credits,
          purpose_source: extracted.purpose_source,
          product_source: extracted.product_source,
        },
        curated_pedagogical: {
          v5_defects_detected: extracted.v5_defects_detected,
          defects_repaired: extracted.defects_repaired,
          origin: "deterministic_offline_from_verified_pdf",
        },
        v5_compat: {
          active: Boolean(v5Proj.active),
          v5_verification_status: v5Proj.verification_status,
        },
      });
    }

    const outActivities = [];
    for (const v5Act of gradeActivities) {
      const v5Proj = gradeProjects.find((p) => p.project_id === v5Act.project_id);
      const pm = projMetaById.get(v5Act.project_id);
      const actPrintStart = Number(v5Act.page_start);
      const actPrintEnd = Number(v5Act.page_end);
      // Use project-specific offset clamped inside the project's verified PDF page bounds
      const rawPdfStart = actPrintStart + pm.projOffset;
      const rawPdfEnd = actPrintEnd + pm.projOffset;
      const clampedStart = Math.max(pm.pdfStart, Math.min(pm.pdfEnd, rawPdfStart));
      const clampedEnd = Math.max(clampedStart, Math.min(pm.pdfEnd, rawPdfEnd));

      const slice = getSlice(pm.bd.cache, clampedStart, clampedEnd);
      const curated = extractActivityFieldsFromPdf(slice.text, v5Act, v5Proj);

      outActivities.push({
        activity_id: Number(v5Act.id),
        project_id: v5Act.project_id,
        grade: g,
        book: v5Proj.book,
        activity_order: Number(v5Act.activity_order),
        activity_type: v5Act.activity_type,
        title: v5Act.title,
        pages_printed: { start: actPrintStart, end: actPrintEnd },
        pages_pdf: { start: slice.pdf_start, end: slice.pdf_end },
        page_offset_applied: pm.projOffset,
        pdf_file: pm.bd.entry.filename,
        pdf_sha256_prefix: pm.bd.entry.sha256.slice(0, 12),
        extracted_chars_in_slice: slice.char_count,
        verification_status: slice.char_count >= 50 ? "VERIFIED_PDF" : "LOW_TEXT_PDF",
        extracted_from_pdf: curated.extracted_from_pdf,
        curated_pedagogical: curated.curated_pedagogical,
        v5_compat: {
          v5_verification_status: v5Act.verification_status,
        },
      });
    }

    outProjects.sort((a, b) => a.project_id.localeCompare(b.project_id));
    outActivities.sort((a, b) => a.project_id.localeCompare(b.project_id) || a.activity_order - b.activity_order || a.activity_id - b.activity_id);

    const gStats = {
      projects_total: outProjects.length,
      projects_verified_pdf: outProjects.filter((p) => p.verification_status === "VERIFIED_PDF").length,
      projects_purpose_repaired: outProjects.filter((p) => p.curated_pedagogical.defects_repaired.includes("PURPOSE_RECOVERED_FROM_PDF")).length,
      projects_product_deduplicated: outProjects.filter((p) => p.curated_pedagogical.defects_repaired.includes("PRODUCT_DEDUPLICATED_FROM_PDF")).length,
      activities_total: outActivities.length,
      activities_verified_pdf: outActivities.filter((a) => a.verification_status === "VERIFIED_PDF").length,
      activities_boilerplate_replaced: outActivities.filter((a) => a.curated_pedagogical.defects_repaired.includes("BOILERPLATE_REPLACED")).length,
      activities_questions_repaired: outActivities.filter((a) => a.curated_pedagogical.defects_repaired.includes("QUESTIONS_REPAIRED")).length,
      activities_material_credits_removed: outActivities.filter((a) => a.curated_pedagogical.defects_repaired.includes("MATERIAL_CREDITS_REMOVED")).length,
      activities_materials_normalized: outActivities.filter((a) => a.curated_pedagogical.defects_repaired.includes("MATERIALS_NORMALIZED")).length,
      activities_evidence_repaired: outActivities.filter((a) => a.curated_pedagogical.defects_repaired.includes("EVIDENCE_REPAIRED")).length,
      activities_substance_recovered: outActivities.filter((a) => a.curated_pedagogical.defects_repaired.includes("SUBSTANCE_RECOVERED_FROM_PDF")).length,
      substance_counts: {
        HIGH: outActivities.filter((a) => a.curated_pedagogical.substance_level === "HIGH").length,
        MEDIUM: outActivities.filter((a) => a.curated_pedagogical.substance_level === "MEDIUM").length,
        LOW: outActivities.filter((a) => a.curated_pedagogical.substance_level === "LOW").length,
      },
    };

    atomicWriteJson(ckPath, {
      schema_version: "V6-PROJECTS-ACTIVITIES-CHECKPOINT-V1",
      grade: g,
      generated_at: new Date().toISOString(),
      stats: gStats,
      projects: outProjects,
      activities: outActivities,
    });
    accumulateStats(globalStats, gStats);
    globalStats.grades_processed += 1;
    console.log(`DONE G${g}: ${JSON.stringify(gStats)}`);
  }

  console.log(`ALL_GRADES_COMPLETE: ${JSON.stringify(globalStats)}`);
}

function accumulateStats(acc, s) {
  for (const k of [
    "projects_total",
    "projects_verified_pdf",
    "projects_purpose_repaired",
    "projects_product_deduplicated",
    "activities_total",
    "activities_verified_pdf",
    "activities_boilerplate_replaced",
    "activities_questions_repaired",
    "activities_material_credits_removed",
    "activities_materials_normalized",
    "activities_evidence_repaired",
    "activities_substance_recovered",
  ]) {
    acc[k] += s[k] || 0;
  }
  acc.substance_counts.HIGH += s.substance_counts?.HIGH || 0;
  acc.substance_counts.MEDIUM += s.substance_counts?.MEDIUM || 0;
  acc.substance_counts.LOW += s.substance_counts?.LOW || 0;
}

main();
