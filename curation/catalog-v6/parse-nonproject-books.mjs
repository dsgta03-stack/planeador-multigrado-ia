// Resumable parser for ALL 18 non-project official LTG books (grades 1-6).
// Segments them into genuine conceptual entries, exercises, readings, and maps —
// NEVER disguising non-project books as projects.
// Saves per-grade checkpoints in C:\Users\Sanchez O\multiplan-ltg-library\v6-checkpoints\
// Zero AI calls.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  atomicWriteJson,
  isNonContentPage,
  norm,
  repairPdfKerning,
  stripAllEditorialNoise,
  trimToCompleteSentence,
} from "./text-cleaners-v6.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.resolve(__dirname, "..", "catalog-v5", "ltg-library-manifest.json");
const CHECKPOINT_DIR = "C:/Users/Sanchez O/multiplan-ltg-library/v6-checkpoints";

const TOC_PAGE_RANGES = {
  multiples_lenguajes: [4, 5],
  trazos_y_numeros: [5, 5],
  trazos_y_palabras: [5, 5],
  cartografia: [4, 5],
  mexico_grandeza_diversidad: [5, 8],
  nuestros_saberes_1: [6, 7],
  nuestros_saberes_2: [6, 9],
  nuestros_saberes_3: [6, 9],
  nuestros_saberes_4: [6, 9],
  nuestros_saberes_5: [6, 7],
  nuestros_saberes_6: [6, 7],
};

const RESOURCE_META = {
  nuestros_saberes: { type: "NUESTROS_SABERES_CONCEPT", prefix: "NS", relation_type: "NUESTROS_SABERES" },
  trazos_y_numeros: { type: "TRAZOS_Y_NUMEROS_EXERCISE", prefix: "TYN", relation_type: "TRAZOS_Y_NUMEROS" },
  trazos_y_palabras: { type: "TRAZOS_Y_PALABRAS_ACTIVITY", prefix: "TYP", relation_type: "TRAZOS_Y_PALABRAS" },
  multiples_lenguajes: { type: "MULTIPLES_LENGUAJES_READING", prefix: "ML", relation_type: "MULTIPLES_LENGUAJES" },
  cartografia: { type: "OTHER_LTG_RESOURCE", prefix: "CAR", relation_type: "OTHER_LTG_RESOURCE" },
  mexico_grandeza_diversidad: { type: "OTHER_LTG_RESOURCE", prefix: "MGD", relation_type: "OTHER_LTG_RESOURCE" },
};

const SKIP_TITLES_RE =
  /^(?:[íi]ndice|presentaci[oó]n|conoce\s+tu\s+libro|c[oó]mo\s+leer\s+este\s+libro|cr[eé]ditos(?:\s+iconogr[aá]ficos|\s+editoriales|\s+bibliogr[aá]ficos)?|bibliograf[ií]a|referencias(?:\s+bibliogr[aá]ficas)?|fuentes(?:\s+de\s+consulta|\s+consultadas)?|anexos?|glosario|campos\s+formativos|ejes\s+articuladores|componentes\s+[a-z\s]+|cap[ií]tulo\s+[ivx]+)$/i;

function joinWrappedTocLines(lines) {
  const joined = [];
  let buf = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^[íi]ndice(?:\s+\d+)?$/i.test(line)) {
      if (buf) { joined.push(buf); buf = ""; }
      continue;
    }
    if (/^COMPONENTES\s+(?:SOCIALES|NATURALES|ECON[OÓ]MICOS|HIST[OÓ]RICOS|POL[IÍ]TICOS)/i.test(line)) {
      if (buf) { joined.push(buf); buf = ""; }
      continue;
    }
    if (/^Cap[ií]tulo\s+[IVX]+\b/i.test(line)) {
      if (buf) { joined.push(buf); buf = ""; }
      continue;
    }
    // Skip trailing page headers like "Índice 5" or single page number
    if (/^\d{1,3}$/.test(line)) continue;
    // Skip stray lowercase continuation fragment at very start of a page only if buffer empty & no digits
    const combined = buf ? `${buf} ${line}` : line;
    if (/\d{1,3}\s*$/.test(line) || /\b[A-Za-zÁÉÍÓÚÑáéíóúñ][^0-9]{2,}\s+\d{1,3}\s+[A-ZÁÉÍÓÚÑ¿¡]/.test(line)) {
      joined.push(combined);
      buf = "";
    } else if (combined.length <= 130) {
      buf = combined;
    } else {
      joined.push(combined);
      buf = "";
    }
  }
  if (buf) joined.push(buf);
  return joined;
}

function parseTocEntries(cache, startP, endP, minContentPage, maxPage) {
  const rawEntries = [];
  for (let p = startP; p <= endP; p++) {
    const pg = cache.pages[p - 1];
    if (!pg) continue;
    const raw = String(pg.text ?? "").replace(/\r/g, "");
    // Replace dot leaders and Unicode replacement chars (U+FFFD) with spaces
    const cleaned = raw.replace(/[\ufffd]+/g, " ").replace(/\.{2,}/g, " ").replace(/[…•·]{2,}/g, " ");
    const rawLines = cleaned.split("\n").map((l) => l.trim()).filter(Boolean);
    const lines = joinWrappedTocLines(rawLines);

    // Some PDFs collapse multiple TOC entries onto a single line like "Texto A 10 Texto B 12"
    for (const line of lines) {
      if (/^[íi]ndice(?:\s+\d+)?$/i.test(line)) continue;
      // Clean orphan leading lowercase preposition/conjunction only if clearly mid-phrase from column break
      const re = /([A-Za-zÁÉÍÓÚÑáéíóúñ¿¡"“][^0-9\n]{2,140}?)\s+(\d{1,3})(?=\s|$|[A-ZÁÉÍÓÚÑ¿¡])/g;
      let hitCount = 0;
      for (const m of line.matchAll(re)) {
        const title = repairPdfKerning(m[1])
          .replace(/^[,;:\-–—\s]+/, "")
          .replace(/[,;:\-–—\s.]+$/, "")
          .replace(/\s{2,}/g, " ")
          .trim();
        const pageNum = Number(m[2]);
        if (!Number.isFinite(pageNum) || pageNum < minContentPage || pageNum > maxPage) continue;
        if (title.length < 3 || title.length > 140) continue;
        if (SKIP_TITLES_RE.test(title) || /\bcr[eé]ditos\s+(?:bibliogr[aá]ficos|iconogr[aá]ficos|editoriales)\b/i.test(title)) continue;
        if (/^(?:de|del|la|el|y|en|a|con|por|para)$/i.test(title)) continue;
        if (/^\d+$/.test(title)) continue;
        // Skip section headers all-caps only when they are Cartografía category banners
        if (/^COMPONENTES\s+(?:SOCIALES|NATURALES|ECON[OÓ]MICOS|HIST[OÓ]RICOS|POL[IÍ]TICOS)/i.test(title)) continue;
        rawEntries.push({ title, printed_start: pageNum });
        hitCount += 1;
      }
      // Single-entry fallback if line ends with digits and regex missed digits inside title
      if (hitCount === 0) {
        const m2 = line.match(/^(.{3,120}?)\s+(\d{1,3})$/);
        if (m2) {
          const title = repairPdfKerning(m2[1]).replace(/[\s.]+$/, "").trim();
          const pageNum = Number(m2[2]);
          if (
            Number.isFinite(pageNum) &&
            pageNum >= minContentPage &&
            pageNum <= maxPage &&
            !SKIP_TITLES_RE.test(title) &&
            title.length >= 3
          ) {
            rawEntries.push({ title, printed_start: pageNum });
          }
        }
      }
    }
  }

  // Deduplicate by (norm(title), printed_start) and sort by printed_start ascending
  const seen = new Set();
  const unique = [];
  for (const e of rawEntries) {
    const key = `${norm(e.title)}|${e.printed_start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(e);
  }
  unique.sort((a, b) => a.printed_start - b.printed_start || a.title.localeCompare(b.title));
  return unique;
}

function findTrailingCreditsStart(cache, minStart) {
  for (let p = Math.max(minStart, cache.page_count - 18); p <= cache.page_count; p++) {
    const pg = cache.pages[p - 1];
    if (!pg) continue;
    const n = norm(pg.text.slice(0, 260));
    if (/\b(?:creditos iconograficos|referencias bibliograficas|bibliografia|fuentes de consulta|fuentes consultadas)\b/.test(n)) {
      return p - 1;
    }
  }
  return cache.page_count;
}

function extractUnitSubstance(cache, pdfStart, pdfEnd, category, title) {
  const pages = [];
  for (let p = pdfStart; p <= Math.min(cache.page_count, pdfEnd); p++) {
    const pg = cache.pages[p - 1];
    if (pg && !isNonContentPage(pg.text)) pages.push(pg);
  }
  if (pages.length === 0) return null;
  const joinedRaw = pages.map((p) => p.text).join("\n");
  const { cleaned: noNoise } = stripAllEditorialNoise(joinedRaw);
  const flat = noNoise.replace(/\n+/g, " ").replace(/\s{2,}/g, " ").trim();

  // Guiding questions inside unit
  const questions = [];
  for (const m of flat.matchAll(/¿[^¿?]{8,200}\?/g)) {
    const q = m[0].trim();
    if (!questions.includes(q)) questions.push(q);
    if (questions.length >= 4) break;
  }

  // Action/consigna lines for exercises (Trazos y números / Trazos y palabras / Nuestros saberes family section)
  const consignas = [];
  for (const m of flat.matchAll(/(?:^|\s)((?:\d{1,2}\.|[a-z]\))\s+[A-ZÁÉÍÓÚÑ][^.!?\n]{14,200}[.!?])/g)) {
    const c = m[1].trim();
    if (!consignas.includes(c)) consignas.push(c);
    if (consignas.length >= 4) break;
  }

  // Build concise definition/excerpt (skip leading duplicate title & EXPLOREMOS/PROFUNDICEMOS labels)
  let body = flat
    .replace(/^(?:EXPLOREMOS|PROFUNDICEMOS|SITUACIONES\s+PARA\s+APRENDER\s+EN\s+FAMILIA)\s+/i, "")
    .replace(new RegExp(`^\\d{0,3}\\s*${norm(title).slice(0, 18)}\\s*`, "i"), "")
    .trim();
  // Remove leading isolated page number
  body = body.replace(/^\d{1,3}\s+/, "").trim();
  const excerpt = trimToCompleteSentence(body, category === "nuestros_saberes" ? 360 : 300);

  const hasFamilyCue = /situaciones\s+para\s+aprender\s+en\s+familia/i.test(flat);
  const hasExploreCue = /\b(?:exploremos|profundicemos)\b/i.test(flat);

  return {
    excerpt,
    questions,
    consignas,
    has_family_activity: hasFamilyCue,
    has_depth_section: hasExploreCue,
    extracted_chars: flat.length,
    clean_pages_count: pages.length,
  };
}

function main() {
  const force = process.argv.includes("--force");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const nonProjectBooks = manifest.books.filter(
    (b) => !["proyectos_de_aula", "proyectos_escolares", "proyectos_comunitarios"].includes(b.category),
  );

  const totalByCategory = {};
  let grandTotalUnits = 0;

  for (let g = 1; g <= 6; g++) {
    const ckPath = path.join(CHECKPOINT_DIR, `nonproject-resources-g${g}.checkpoint.json`);
    if (!force && fs.existsSync(ckPath)) {
      const existing = JSON.parse(fs.readFileSync(ckPath, "utf8"));
      grandTotalUnits += existing.resources.length;
      for (const [k, v] of Object.entries(existing.summary.by_category)) {
        totalByCategory[k] = (totalByCategory[k] || 0) + v;
      }
      console.log(`RESUME G${g}: ${existing.resources.length} units`);
      continue;
    }

    const gradeBooks = nonProjectBooks.filter((b) => Number(b.grade) === g);
    const resources = [];
    const byCategory = {};
    const bookReports = [];

    for (const b of gradeBooks) {
      const meta = RESOURCE_META[b.category];
      if (!meta) continue;
      const cache = JSON.parse(fs.readFileSync(b.extracted_pages_json, "utf8"));
      const tocKey = b.category === "nuestros_saberes" ? `nuestros_saberes_${g}` : b.category;
      const [tocStart, tocEnd] = TOC_PAGE_RANGES[tocKey] || [4, 7];
      const minContentPage = tocEnd + 1;
      const lastContentPage = findTrailingCreditsStart(cache, minContentPage + 5);

      const tocEntries = parseTocEntries(cache, tocStart, tocEnd, minContentPage, lastContentPage);
      const bookUnits = [];

      // Deduplicate IDs if multiple entries start on the same printed page
      const pageSeq = new Map();

      for (let i = 0; i < tocEntries.length; i++) {
        const entry = tocEntries[i];
        const startP = entry.printed_start;
        // Find next entry with strictly greater printed_start
        let nextStart = lastContentPage + 1;
        for (let j = i + 1; j < tocEntries.length; j++) {
          if (tocEntries[j].printed_start > startP) {
            nextStart = tocEntries[j].printed_start;
            break;
          }
        }
        // Cap unit span conservatively so one missing TOC entry never creates a 50-page blob
        const maxSpan = b.category === "mexico_grandeza_diversidad" ? 16 : b.category === "multiples_lenguajes" ? 10 : b.category === "cartografia" ? 4 : 6;
        const endP = Math.min(lastContentPage, Math.max(startP, nextStart - 1), startP + maxSpan - 1);

        const substance = extractUnitSubstance(cache, startP, endP, b.category, entry.title);
        if (!substance || substance.extracted_chars < 50) continue;

        const seq = (pageSeq.get(startP) || 0) + 1;
        pageSeq.set(startP, seq);
        const pageStr = String(startP).padStart(3, "0");
        const resourceId = seq === 1 ? `V6-${meta.prefix}-G${g}-P${pageStr}` : `V6-${meta.prefix}-G${g}-P${pageStr}-${seq}`;

        bookUnits.push({
          resource_id: resourceId,
          grade: g,
          book: b.title,
          book_category: b.category,
          resource_type: meta.type,
          relation_type: meta.relation_type,
          title: entry.title,
          pages_printed: { start: startP, end: endP },
          pages_pdf: { start: startP, end: endP },
          pdf_file: b.filename,
          pdf_sha256_prefix: b.sha256.slice(0, 12),
          pdf_edition: b.edition,
          pdf_isbn: b.isbn,
          extracted_from_pdf: {
            excerpt: substance.excerpt,
            guiding_questions: substance.questions,
            consignas: substance.consignas,
            has_family_activity: substance.has_family_activity,
            has_depth_section: substance.has_depth_section,
            extracted_chars: substance.extracted_chars,
          },
          origin: "toc_verified_offline_pdf",
        });
      }

      resources.push(...bookUnits);
      byCategory[b.category] = (byCategory[b.category] || 0) + bookUnits.length;
      totalByCategory[b.category] = (totalByCategory[b.category] || 0) + bookUnits.length;
      bookReports.push({
        book: b.title,
        category: b.category,
        toc_pages: `${tocStart}-${tocEnd}`,
        last_content_page: lastContentPage,
        toc_entries_parsed: tocEntries.length,
        units_emitted: bookUnits.length,
      });
    }

    resources.sort((a, b) => a.resource_id.localeCompare(b.resource_id));
    grandTotalUnits += resources.length;

    atomicWriteJson(ckPath, {
      schema_version: "V6-NONPROJECT-RESOURCES-CHECKPOINT-V1",
      grade: g,
      generated_at: new Date().toISOString(),
      summary: { total_units: resources.length, by_category: byCategory, books: bookReports },
      resources,
    });
    console.log(`DONE G${g}: ${resources.length} units | ${bookReports.map((r) => `${r.category}:${r.units_emitted}/${r.toc_entries_parsed}`).join(", ")}`);
  }

  console.log(`NONPROJECT_ALL_COMPLETE: ${JSON.stringify({ grand_total_units: grandTotalUnits, by_category: totalByCategory })}`);
}

main();
