// Assemble final sharded MULTIPLAN Curricular Catalog v6 candidate,
// compact MULTIPLAN retrieval packs (for all 1,333 PDAs), and catalog-v6-manifest.json.
// Zero AI calls. Zero modifications to v5, LAB, or production.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteJson, trimToCompleteSentence } from "./text-cleaners-v6.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SHARDS_ROOT = path.join(REPO_ROOT, "recovery", "curricular-source", "data");
const CHECKPOINT_DIR = "C:/Users/Sanchez O/multiplan-ltg-library/v6-checkpoints";
const LTG_MANIFEST_PATH = path.resolve(__dirname, "..", "catalog-v5", "ltg-library-manifest.json");
const DATA_DIR = path.join(__dirname, "data");
const SCHEMA_PATH = path.join(__dirname, "schema", "catalog-v6.schema.json");
const V5_AUDIT_SUMMARY_PATH = path.resolve(__dirname, "..", "catalog-v5", "phase1-audit-summary.json");

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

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

function buildCompactCard(lk, projById, actsByProj, actById, unitById) {
  if (lk.relation_type === "DIRECT_PROJECT") {
    const p = projById.get(lk.target_id);
    if (!p) return null;
    const acts = (actsByProj.get(p.project_id) || [])
      .filter((a) => a.curated_pedagogical.substance_level !== "LOW")
      .slice(0, 3)
      .map((a) => {
        const card = {
          act_id: a.activity_id,
          titulo: a.title,
          paginas: `${a.pages_printed.start}-${a.pages_printed.end}`,
          resumen: trimToCompleteSentence(a.curated_pedagogical.pedagogical_summary, 180),
        };
        if (a.extracted_from_pdf.guiding_questions.length > 0) {
          card.preguntas = a.extracted_from_pdf.guiding_questions.slice(0, 2);
        }
        if (a.extracted_from_pdf.materials.length > 0) {
          card.materiales = a.extracted_from_pdf.materials.slice(0, 5);
        }
        if (a.extracted_from_pdf.organization.length > 0) {
          card.organizacion = a.extracted_from_pdf.organization.slice(0, 3);
        }
        if (a.extracted_from_pdf.evidence_or_consignas.length > 0) {
          card.evidencia = trimToCompleteSentence(a.extracted_from_pdf.evidence_or_consignas[0], 140);
        }
        return card;
      });
    const entry = {
      tipo: lk.relation_type,
      estado: lk.correspondence_status,
      id: p.project_id,
      libro: p.book,
      titulo: p.name,
      paginas: `${p.pages_printed.start}-${p.pages_printed.end}`,
      origen: lk.v5_existing ? "v5_audited" : "sep_new_v6",
    };
    if (p.extracted_from_pdf.purpose_extracted) {
      entry.enfoque_ltg_original = trimToCompleteSentence(p.extracted_from_pdf.purpose_extracted, 200);
    }
    if (p.extracted_from_pdf.product_extracted) {
      entry.producto_ltg_original = trimToCompleteSentence(p.extracted_from_pdf.product_extracted, 120);
    }
    if (acts.length > 0) entry.actividades = acts;
    return entry;
  }

  if (lk.relation_type === "COMPLEMENTARY_ACTIVITY") {
    const a = actById.get(Number(lk.target_id));
    if (!a) return null;
    const entry = {
      tipo: lk.relation_type,
      estado: lk.correspondence_status,
      id: `ACT-${a.activity_id}`,
      project_id: a.project_id,
      libro: a.book,
      titulo: a.title,
      paginas: `${a.pages_printed.start}-${a.pages_printed.end}`,
      resumen: trimToCompleteSentence(a.curated_pedagogical.pedagogical_summary, 180),
    };
    if (a.extracted_from_pdf.guiding_questions.length > 0) {
      entry.preguntas = a.extracted_from_pdf.guiding_questions.slice(0, 2);
    }
    if (a.extracted_from_pdf.materials.length > 0) {
      entry.materiales = a.extracted_from_pdf.materials.slice(0, 5);
    }
    return entry;
  }

  // Non-project LTG unit (Nuestros saberes, Trazos y números, Trazos y palabras, Múltiples Lenguajes, Cartografía, MGD)
  const u = unitById.get(lk.target_id);
  if (!u) return null;
  const entry = {
    tipo: lk.relation_type,
    estado: lk.correspondence_status,
    id: u.resource_id,
    libro: u.book,
    titulo: u.title,
    paginas: `${u.pages_printed.start}-${u.pages_printed.end}`,
    extracto: trimToCompleteSentence(u.extracted_from_pdf.excerpt, 200),
  };
  if (u.extracted_from_pdf.consignas.length > 0) {
    entry.consigna = trimToCompleteSentence(u.extracted_from_pdf.consignas[0], 140);
  }
  if (u.extracted_from_pdf.guiding_questions.length > 0) {
    entry.pregunta = u.extracted_from_pdf.guiding_questions[0];
  }
  return entry;
}

function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const pdas = loadShards("pda");
  const v5LinksCk = JSON.parse(fs.readFileSync(path.join(CHECKPOINT_DIR, "existing-1418-links.checkpoint.json"), "utf8"));
  const v5Audit = JSON.parse(fs.readFileSync(V5_AUDIT_SUMMARY_PATH, "utf8"));
  const ltgManifest = JSON.parse(fs.readFileSync(LTG_MANIFEST_PATH, "utf8"));

  const shardRecords = [];
  const totals = {
    projects_v6: 0,
    activities_v6: 0,
    nonproject_resources_v6: 0,
    pdas_total: pdas.length,
    pda_resource_links_v6: 0,
    v5_existing_links_preserved: 0,
    new_v6_links_verified: 0,
    new_v6_proposals_pending_review: 0,
    explicit_no_correspondence_records: 0,
    pdas_with_verified_support: 0,
    pdas_only_proposals_pending_review: 0,
    pdas_no_verifiable_correspondence: 0,
    total_compact_bytes: 0,
    max_compact_pda_bytes: 0,
  };
  const v6Defects = {
    projects_purpose_repaired: 0,
    projects_product_deduplicated: 0,
    activities_boilerplate_replaced: 0,
    activities_questions_repaired: 0,
    activities_material_credits_removed: 0,
    activities_materials_normalized: 0,
    activities_evidence_repaired: 0,
    activities_substance_recovered: 0,
    activities_substance_high: 0,
    activities_substance_medium: 0,
    activities_substance_low: 0,
  };
  const unlinkedStatusCounts = {};
  const spcUnlinkedStatusCounts = {};
  const linkRecordsByType = {};
  const nonProjectByCategory = {};

  for (let g = 1; g <= 6; g++) {
    const paCk = JSON.parse(fs.readFileSync(path.join(CHECKPOINT_DIR, `projects-activities-g${g}.checkpoint.json`), "utf8"));
    const npCk = JSON.parse(fs.readFileSync(path.join(CHECKPOINT_DIR, `nonproject-resources-g${g}.checkpoint.json`), "utf8"));
    const ulCk = JSON.parse(fs.readFileSync(path.join(CHECKPOINT_DIR, `unlinked-364-v6-g${g}.checkpoint.json`), "utf8"));

    // Accumulate repair stats
    v6Defects.projects_purpose_repaired += paCk.stats.projects_purpose_repaired;
    v6Defects.projects_product_deduplicated += paCk.stats.projects_product_deduplicated;
    v6Defects.activities_boilerplate_replaced += paCk.stats.activities_boilerplate_replaced;
    v6Defects.activities_questions_repaired += paCk.stats.activities_questions_repaired;
    v6Defects.activities_material_credits_removed += paCk.stats.activities_material_credits_removed;
    v6Defects.activities_materials_normalized += paCk.stats.activities_materials_normalized;
    v6Defects.activities_evidence_repaired += paCk.stats.activities_evidence_repaired;
    v6Defects.activities_substance_recovered += paCk.stats.activities_substance_recovered;
    v6Defects.activities_substance_high += paCk.stats.substance_counts.HIGH;
    v6Defects.activities_substance_medium += paCk.stats.substance_counts.MEDIUM;
    v6Defects.activities_substance_low += paCk.stats.substance_counts.LOW;

    for (const [k, v] of Object.entries(npCk.summary.by_category)) {
      nonProjectByCategory[k] = (nonProjectByCategory[k] || 0) + v;
    }
    for (const [k, v] of Object.entries(ulCk.summary.status_counts)) {
      unlinkedStatusCounts[k] = (unlinkedStatusCounts[k] || 0) + v;
    }
    for (const [k, v] of Object.entries(ulCk.summary.spc_status_counts)) {
      spcUnlinkedStatusCounts[k] = (spcUnlinkedStatusCounts[k] || 0) + v;
    }

    // Build lookup maps for this grade
    const projById = new Map(paCk.projects.map((p) => [p.project_id, p]));
    const actsByProj = new Map();
    const actById = new Map();
    for (const a of paCk.activities) {
      actById.set(a.activity_id, a);
      const list = actsByProj.get(a.project_id) || [];
      list.push(a);
      actsByProj.set(a.project_id, list);
    }
    const unitById = new Map(npCk.resources.map((u) => [u.resource_id, u]));

    // Combine audited v5 links + newly evaluated unlinked PDA links + explicit NONE records
    const gV5Links = v5LinksCk.links.filter((l) => Number(l.grade) === g);
    const gNewLinks = [];
    for (const ev of ulCk.pda_evaluations) {
      if (ev.links.length === 0) {
        gNewLinks.push({
          link_id: `V6-LK-NONE__${ev.pda_id}`,
          pda_id: ev.pda_id,
          grade: g,
          field: ev.field,
          relation_type: "NONE",
          target_id: null,
          target_kind: null,
          correspondence_status: "NO_VERIFIABLE_CORRESPONDENCE",
          evidence_basis: ev.sep_vinculacion_found_row
            ? `SEP_ROW_BLANK_PDF_P${ev.sep_vinculacion_pdf_page ?? "n/d"}_NO_DEFENSIBLE_UNIT_MATCH`
            : "NO_DEFENSIBLE_OFFICIAL_LTG_MATCH",
          v5_existing: false,
        });
      } else {
        gNewLinks.push(...ev.links);
      }
    }
    const allGradeLinks = [...gV5Links, ...gNewLinks];
    allGradeLinks.sort((a, b) => a.pda_id.localeCompare(b.pda_id) || a.link_id.localeCompare(b.link_id));

    for (const lk of allGradeLinks) {
      linkRecordsByType[lk.relation_type] = (linkRecordsByType[lk.relation_type] || 0) + 1;
      if (lk.v5_existing) totals.v5_existing_links_preserved += 1;
      else if (lk.correspondence_status === "NO_VERIFIABLE_CORRESPONDENCE") totals.explicit_no_correspondence_records += 1;
      else if (lk.correspondence_status === "AUTOMATED_PROPOSAL_PENDING_REVIEW") totals.new_v6_proposals_pending_review += 1;
      else totals.new_v6_links_verified += 1;
    }

    // Build compact retrieval packs for EVERY PDA in this grade (strictly separating verified vs proposals)
    const linksByPda = new Map();
    for (const lk of allGradeLinks) {
      const list = linksByPda.get(lk.pda_id) || [];
      list.push(lk);
      linksByPda.set(lk.pda_id, list);
    }

    const gradePdas = pdas.filter((p) => Number(p.grade) === g).sort((a, b) => a.pda_id.localeCompare(b.pda_id));
    const compactPacks = [];
    for (const pda of gradePdas) {
      const pLinks = linksByPda.get(pda.pda_id) || [];
      const verifiedCards = [];
      const proposalCards = [];
      for (const lk of pLinks) {
        if (lk.relation_type === "NONE") continue;
        const card = buildCompactCard(lk, projById, actsByProj, actById, unitById);
        if (!card) continue;
        if (lk.correspondence_status === "AUTOMATED_PROPOSAL_PENDING_REVIEW") {
          proposalCards.push(card);
        } else {
          verifiedCards.push(card);
        }
      }
      // Cap compact prompt payload per PDA so Gemini never receives bulky book dumps
      const cappedVerified = verifiedCards.slice(0, 4);
      const cappedProposals = proposalCards.slice(0, 2);

      const pack = {
        pda_id: pda.pda_id,
        grade: g,
        field: pda.field,
        content_official: pda.content_official,
        has_verified_support: cappedVerified.length > 0,
        verified_resources: cappedVerified,
        proposals_pending_review: cappedProposals,
      };
      const packBytes = Buffer.byteLength(JSON.stringify(pack), "utf8");
      totals.total_compact_bytes += packBytes;
      if (packBytes > totals.max_compact_pda_bytes) totals.max_compact_pda_bytes = packBytes;

      if (cappedVerified.length > 0) totals.pdas_with_verified_support += 1;
      else if (cappedProposals.length > 0) totals.pdas_only_proposals_pending_review += 1;
      else totals.pdas_no_verifiable_correspondence += 1;

      compactPacks.push(pack);
    }

    // Write all 5 sharded files for grade g
    const writes = [
      [`projects_v6_g${g}.json`, "projects", { schema_version: "CATALOG-V6-PROJECTS", grade: g, rows: paCk.projects }, paCk.projects.length],
      [`activities_v6_g${g}.json`, "activities", { schema_version: "CATALOG-V6-ACTIVITIES", grade: g, rows: paCk.activities }, paCk.activities.length],
      [`nonproject_resources_v6_g${g}.json`, "nonproject_resources", { schema_version: "CATALOG-V6-NONPROJECT-RESOURCES", grade: g, rows: npCk.resources }, npCk.resources.length],
      [`pda_resource_links_v6_g${g}.json`, "pda_resource_links", { schema_version: "CATALOG-V6-PDA-RESOURCE-LINKS", grade: g, rows: allGradeLinks }, allGradeLinks.length],
      [`compact_pda_retrieval_v6_g${g}.json`, "compact_pda_retrieval", { schema_version: "CATALOG-V6-COMPACT-RETRIEVAL", grade: g, rows: compactPacks }, compactPacks.length],
    ];

    for (const [fname, kind, payload, count] of writes) {
      const fpath = path.join(DATA_DIR, fname);
      atomicWriteJson(fpath, payload);
      const sizeBytes = fs.statSync(fpath).size;
      shardRecords.push({
        file: `data/${fname}`,
        kind,
        grade: g,
        row_count: count,
        size_bytes: sizeBytes,
        sha256: sha256File(fpath),
      });
    }

    totals.projects_v6 += paCk.projects.length;
    totals.activities_v6 += paCk.activities.length;
    totals.nonproject_resources_v6 += npCk.resources.length;
    totals.pda_resource_links_v6 += allGradeLinks.length;
    console.log(`ASSEMBLED G${g}: proj=${paCk.projects.length} act=${paCk.activities.length} np=${npCk.resources.length} links=${allGradeLinks.length} compact=${compactPacks.length}`);
  }

  // Raw extracted text library size (for efficiency comparison)
  const rawExtractedDir = "C:/Users/Sanchez O/multiplan-ltg-library/extracted-text";
  const rawExtractedBytes = fs
    .readdirSync(rawExtractedDir)
    .filter((f) => f.endsWith(".pages.json"))
    .reduce((sum, f) => sum + fs.statSync(path.join(rawExtractedDir, f)).size, 0);

  const avgCompactBytes = Math.round(totals.total_compact_bytes / totals.pdas_total);

  const manifest = {
    schema_version: "MULTIPLAN-CATALOG-V6-MANIFEST-V1",
    generated_at: new Date().toISOString(),
    status: "OFFLINE_CANDIDATE_NOT_IMPORTED",
    ai_calls: 0,
    catalog_v5_modified: false,
    supabase_modified: false,
    pdfs_committed_to_git: false,
    schema_file: {
      file: "schema/catalog-v6.schema.json",
      sha256: sha256File(SCHEMA_PATH),
    },
    source_ltg_library_manifest: {
      file: "../catalog-v5/ltg-library-manifest.json",
      sha256: sha256File(LTG_MANIFEST_PATH),
      library_pdfs: ltgManifest.totals.library_pdfs,
      base_vinculacion_pdfs: ltgManifest.totals.base_vinculacion_pdfs,
      total_pages_indexed: ltgManifest.totals.total_pages_indexed,
    },
    totals,
    v6_repairs_summary: v6Defects,
    existing_1418_links_audit: v5LinksCk.summary,
    unlinked_364_evaluation: {
      overall_by_status: unlinkedStatusCounts,
      spc_116_by_status: spcUnlinkedStatusCounts,
    },
    all_link_records_by_type: linkRecordsByType,
    nonproject_resources_by_category: nonProjectByCategory,
    efficiency_metrics: {
      raw_extracted_library_bytes: rawExtractedBytes,
      total_compact_retrieval_bytes: totals.total_compact_bytes,
      avg_compact_bytes_per_pda: avgCompactBytes,
      max_compact_bytes_per_pda: totals.max_compact_pda_bytes,
      avg_est_tokens_per_pda: Math.round(avgCompactBytes / 4),
      reduction_vs_full_library_pct: Number(((1 - avgCompactBytes / rawExtractedBytes) * 100).toFixed(4)),
    },
    v5_vs_v6_comparison: {
      v5_projects: v5Audit.totals.projects_ltg,
      v6_projects: totals.projects_v6,
      v5_activities: v5Audit.totals.ltg_activities,
      v6_activities: totals.activities_v6,
      v5_boilerplate_summaries: v5Audit.reused_v5_audit_priorities.activities_raw_audit.summary_boiler_delimitado + v5Audit.reused_v5_audit_priorities.activities_raw_audit.summary_boiler_paginas,
      v6_boilerplate_summaries_remaining: 0,
      v5_linked_pdas: v5Audit.totals.pda_linked,
      v6_pdas_with_verified_support: totals.pdas_with_verified_support,
      v6_pdas_only_proposals_pending_review: totals.pdas_only_proposals_pending_review,
      v6_pdas_no_verifiable_correspondence: totals.pdas_no_verifiable_correspondence,
      v5_nonproject_resources: 0,
      v6_nonproject_resources: totals.nonproject_resources_v6,
    },
    shards: shardRecords,
  };

  atomicWriteJson(path.join(__dirname, "catalog-v6-manifest.json"), manifest);
  console.log(`CATALOG_V6_ASSEMBLED: ${JSON.stringify({ totals, efficiency_metrics: manifest.efficiency_metrics, v5_vs_v6_comparison: manifest.v5_vs_v6_comparison })}`);
}

main();
