import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BOILERPLATE_DELIMITADO_RE,
  BOILERPLATE_PAGINAS_RE,
  stripEditorialCredits,
} from "../catalog-v5/curation-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const V5_SHARDS_ROOT = path.join(REPO_ROOT, "recovery", "curricular-source", "data");
const LTG_MANIFEST_PATH = path.resolve(__dirname, "..", "catalog-v5", "ltg-library-manifest.json");
const V6_MANIFEST_PATH = path.join(__dirname, "catalog-v6-manifest.json");
const V5_AUDIT_DIR =
  "C:/Users/Sanchez O/.gemini/antigravity/brain/2ebd03ad-17e6-4825-a33c-11f37e5c414d/scratch/catalog-v5-audit";

const ALLOWED_RELATIONS = new Set([
  "DIRECT_PROJECT",
  "COMPLEMENTARY_ACTIVITY",
  "NUESTROS_SABERES",
  "TRAZOS_Y_NUMEROS",
  "TRAZOS_Y_PALABRAS",
  "MULTIPLES_LENGUAJES",
  "OTHER_LTG_RESOURCE",
  "NONE",
]);

const ALLOWED_STATUSES = new Set([
  "OFFICIAL_SEP_VERIFIED",
  "CATALOG_V5_VERIFIED_PDF",
  "PEDAGOGICALLY_VERIFIED_OFFLINE",
  "AUTOMATED_PROPOSAL_PENDING_REVIEW",
  "NO_VERIFIABLE_CORRESPONDENCE",
]);

function verifyFileSha256(p, expected) {
  const bytes=fs.readFileSync(p);
  const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
  // Published blobs include both line-ending conventions. Keep their original digests.
  const lf=bytes.toString("utf8").replace(/\r\n/g,"\n");
  assert.ok([bytes,lf,lf.replace(/\n/g,"\r\n")].some(value=>hash(value)===expected),p);
}

function loadV5Shards(subdir) {
  const dir = path.join(V5_SHARDS_ROOT, subdir);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).rows || []);
}

function loadV6Kind(kind) {
  const out = [];
  for (let g = 1; g <= 6; g++) {
    const p = path.join(__dirname, "data", `${kind}_v6_g${g}.json`);
    out.push(...JSON.parse(fs.readFileSync(p, "utf8")).rows);
  }
  return out;
}

test("catalog-v6-manifest.json exists, validates all shard SHA-256 hashes, and respects GitHub size bounds", () => {
  const m = JSON.parse(fs.readFileSync(V6_MANIFEST_PATH, "utf8"));
  assert.equal(m.status, "OFFLINE_CANDIDATE_NOT_IMPORTED");
  assert.equal(m.ai_calls, 0);
  assert.equal(m.catalog_v5_modified, false);
  assert.equal(m.supabase_modified, false);
  assert.equal(m.pdfs_committed_to_git, false);
  assert.equal(m.shards.length, 30);

  // Validate schema file hash
  const schemaPath = path.join(__dirname, m.schema_file.file);
  verifyFileSha256(schemaPath, m.schema_file.sha256);

  // Validate source LTG library manifest hash
  const ltgPath = path.resolve(__dirname, m.source_ltg_library_manifest.file);
  verifyFileSha256(ltgPath, m.source_ltg_library_manifest.sha256);

  for (const sh of m.shards) {
    const full = path.join(__dirname, sh.file);
    assert.ok(fs.existsSync(full), `Missing shard ${sh.file}`);
    verifyFileSha256(full, sh.sha256);
    assert.ok(sh.size_bytes < 15 * 1024 * 1024, `Shard too large for GitHub: ${sh.file} (${sh.size_bytes})`);
  }
});

test("v6 preserves 100% backward compatibility with v5 IDs and existing 1,418 project_pda pairs", () => {
  const v5Pdas = loadV5Shards("pda");
  const v5Links = loadV5Shards("project_pda");
  const v5Projs = JSON.parse(fs.readFileSync(path.join(V5_AUDIT_DIR, "projects_ltg_all_427.json"), "utf8"));
  const v5Acts = JSON.parse(fs.readFileSync(path.join(V5_AUDIT_DIR, "ltg_activities_all_2364.json"), "utf8"));

  const v6Projs = loadV6Kind("projects");
  const v6Acts = loadV6Kind("activities");
  const v6Links = loadV6Kind("pda_resource_links");
  const v6Compact = loadV6Kind("compact_pda_retrieval");

  assert.equal(v6Projs.length, 427);
  assert.equal(v6Acts.length, 2364);
  assert.equal(v6Compact.length, 1333);

  const v6ProjIds = new Set(v6Projs.map((p) => p.project_id));
  const v6ActIds = new Set(v6Acts.map((a) => a.activity_id));
  const v6PdaIds = new Set(v6Compact.map((c) => c.pda_id));
  const v6ExistingPairs = new Set(
    v6Links.filter((l) => l.v5_existing).map((l) => `${l.target_id}__${l.pda_id}`),
  );

  for (const p of v5Projs) assert.ok(v6ProjIds.has(p.project_id), `Missing v5 project ${p.project_id}`);
  for (const a of v5Acts) assert.ok(v6ActIds.has(Number(a.id)), `Missing v5 activity ${a.id}`);
  for (const pda of v5Pdas) assert.ok(v6PdaIds.has(pda.pda_id), `Missing v5 PDA ${pda.pda_id}`);
  assert.equal(v6ExistingPairs.size, 1418);
  for (const lk of v5Links) {
    assert.ok(v6ExistingPairs.has(`${lk.project_id}__${lk.pda_id}`), `Missing v5 link ${lk.project_id}__${lk.pda_id}`);
  }
});

test("all 427 projects and 2,364 activities have valid provenance, page bounds, zero boilerplate, and zero credit leaks", () => {
  const ltg = JSON.parse(fs.readFileSync(LTG_MANIFEST_PATH, "utf8"));
  const maxPages = new Map(ltg.books.map((b) => [`${b.grade}:${b.category}`, b.page_count]));

  const v6Projs = loadV6Kind("projects");
  const v6Acts = loadV6Kind("activities");
  const projCat = new Map(v6Projs.map((p) => [p.project_id, p.book_category]));

  for (const p of v6Projs) {
    assert.ok(p.extracted_from_pdf && p.curated_pedagogical, `Missing provenance split on ${p.project_id}`);
    assert.match(p.pdf_sha256_prefix, /^[0-9a-f]{12}$/);
    const maxP = maxPages.get(`${p.grade}:${p.book_category}`);
    assert.ok(p.pages_pdf.start >= 1 && p.pages_pdf.end >= p.pages_pdf.start && p.pages_pdf.end <= maxP);
    if (p.extracted_from_pdf.purpose_extracted) {
      assert.equal(
        stripEditorialCredits(p.extracted_from_pdf.purpose_extracted).removedCredits.length,
        0,
        `Credit leak in project purpose ${p.project_id}`,
      );
    }
  }

  for (const a of v6Acts) {
    assert.ok(a.extracted_from_pdf && a.curated_pedagogical, `Missing provenance split on act ${a.activity_id}`);
    assert.match(a.pdf_sha256_prefix, /^[0-9a-f]{12}$/);
    const maxP = maxPages.get(`${a.grade}:${projCat.get(a.project_id)}`);
    assert.ok(a.pages_pdf.start >= 1 && a.pages_pdf.end >= a.pages_pdf.start && a.pages_pdf.end <= maxP);

    // Zero boilerplate summaries remaining
    const sum = a.curated_pedagogical.pedagogical_summary;
    assert.ok(!BOILERPLATE_DELIMITADO_RE.test(sum), `Boilerplate delimitado left in act ${a.activity_id}`);
    assert.ok(!BOILERPLATE_PAGINAS_RE.test(sum), `Boilerplate paginas left in act ${a.activity_id}`);

    // Zero editorial credits in materials
    for (const m of a.extracted_from_pdf.materials) {
      assert.equal(
        stripEditorialCredits(m).removedCredits.length,
        0,
        `Credit leak in materials of act ${a.activity_id}: ${m}`,
      );
    }
  }
});

test("nonproject_resources never disguise reference books as projects and exclude bibliography/credit titles", () => {
  const ltg = JSON.parse(fs.readFileSync(LTG_MANIFEST_PATH, "utf8"));
  const maxPages = new Map(ltg.books.map((b) => [`${b.grade}:${b.category}`, b.page_count]));
  const units = loadV6Kind("nonproject_resources");

  assert.ok(units.length > 2000, `Expected >2000 non-project units, got ${units.length}`);
  const seen = new Set();
  for (const u of units) {
    assert.ok(!seen.has(u.resource_id), `Duplicate resource_id ${u.resource_id}`);
    seen.add(u.resource_id);
    assert.notEqual(u.relation_type, "DIRECT_PROJECT", `Non-project book disguised as project: ${u.resource_id}`);
    assert.ok(ALLOWED_RELATIONS.has(u.relation_type));
    assert.ok(
      !/\bcr[eé]ditos\s+(?:bibliogr|iconogr|editor)|\bbibliograf[ií]a\b|\bfuentes\s+de\s+consulta\b/i.test(u.title),
      `Credit/bib title leaked: ${u.resource_id} ${u.title}`,
    );
    const maxP = maxPages.get(`${u.grade}:${u.book_category}`);
    assert.ok(u.pages_pdf.start >= 1 && u.pages_pdf.end >= u.pages_pdf.start && u.pages_pdf.end <= maxP);
  }
});

test("links and compact retrieval strictly separate verified support from proposals pending review", () => {
  const links = loadV6Kind("pda_resource_links");
  const compacts = loadV6Kind("compact_pda_retrieval");

  for (const lk of links) {
    assert.ok(ALLOWED_RELATIONS.has(lk.relation_type), `Invalid relation_type ${lk.relation_type}`);
    assert.ok(ALLOWED_STATUSES.has(lk.correspondence_status), `Invalid status ${lk.correspondence_status}`);
    if (lk.relation_type === "NONE") {
      assert.equal(lk.correspondence_status, "NO_VERIFIABLE_CORRESPONDENCE");
    }
    assert.ok(!/\(\)/.test(lk.evidence_basis || ""), `Empty basis parentheses on ${lk.link_id}`);
  }

  for (const c of compacts) {
    assert.equal(c.has_verified_support, c.verified_resources.length > 0);
    for (const vr of c.verified_resources) {
      assert.notEqual(
        vr.estado,
        "AUTOMATED_PROPOSAL_PENDING_REVIEW",
        `Proposal leaked into verified_resources of ${c.pda_id}`,
      );
      assert.notEqual(vr.estado, "NO_VERIFIABLE_CORRESPONDENCE");
    }
    for (const pr of c.proposals_pending_review) {
      assert.equal(pr.estado, "AUTOMATED_PROPOSAL_PENDING_REVIEW");
    }
  }

  const m = JSON.parse(fs.readFileSync(V6_MANIFEST_PATH, "utf8"));
  assert.ok(m.efficiency_metrics.avg_compact_bytes_per_pda < 5000, "Expected compact retrieval packs under 5 KB/PDA");
  assert.ok(m.efficiency_metrics.reduction_vs_full_library_pct > 99.9);
});
