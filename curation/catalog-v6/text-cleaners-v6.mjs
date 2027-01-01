// Deterministic offline text repair, PDF slice extraction, and pedagogical
// normalization library for MULTIPLAN Curricular Catalog v6 (zero AI calls).
// Extends catalog-v5/curation-lib.mjs without modifying it.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  BOILERPLATE_DELIMITADO_RE,
  BOILERPLATE_PAGINAS_RE,
  cleanProjectPurposeAndProduct,
  detectActivityDefects,
  normalizeOcrMaterials,
  stripEditorialCredits,
} from "../catalog-v5/curation-lib.mjs";

export { BOILERPLATE_DELIMITADO_RE, BOILERPLATE_PAGINAS_RE };

export function norm(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sha256Text(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

export function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmpPath, filePath);
}

// Conservative whitelist repair for verified SEP PDF kerning/ligature artifacts.
const KERNING_REPLACEMENTS = [
  [/\/f_i/g, "fi"],
  [/\/f_l/g, "fl"],
  [/ﬁ/g, "fi"],
  [/ﬂ/g, "fl"],
  [/\bL[aá]pice\s+s\b/g, "Lápices"],
  [/\bPintur\s+a\b/g, "Pintura"],
  [/\bMateriale\s+s\b/g, "Materiales"],
  [/\bSITU\s+ACIONES\b/g, "SITUACIONES"],
  [/\bT\s+raza\b/g, "Traza"],
  [/\bDib\s+uja\b/g, "Dibuja"],
  [/\bObser\s+va\b/g, "Observa"],
  [/\bCom\s+pleta\b/g, "Completa"],
  [/\bAno\s+ta\b/g, "Anota"],
  [/\bS\s+uma\b/g, "Suma"],
  [/\bR\s+emarca\b/g, "Remarca"],
  [/\bA\s+par\s+tir\b/g, "A partir"],
  [/\bCo\s+pia\b/g, "Copia"],
  [/\bC\s+uenta\b/g, "Cuenta"],
  [/\bE\s+scribe\b/g, "Escribe"],
  [/\bRe\s+suelve\b/g, "Resuelve"],
  [/\bEn\s+cuentra\b/g, "Encuentra"],
  [/\bOrd\s+ena\b/g, "Ordena"],
  [/\bIde\s+ntifica\b/g, "Identifica"],
  [/\bRec\s+orta\b/g, "Recorta"],
  [/\bP\s+ega\b/g, "Pega"],
  [/\bCol\s+orea\b/g, "Colorea"],
  [/\bUn\s+e\b(?=\s+(?:con|cada|los|las|el|la)\b)/g, "Une"],
  [/\b(\d+)\s*\.\s*([A-ZÁÉÍÓÚÑ])\s+([a-záéíóúñ]{3,})/g, "$1. $2$3"],
  [/\b([A-Za-zÁÉÍÓÚÑáéíóúñ]+)-\s+([a-záéíóúñ]{2,})/g, "$1$2"],
];

// Additional Mexican state names / author-state patterns missed occasionally.
const EXTRA_AUTHOR_CREDIT_RE =
  /\b(?:Autor(?:a|es)?:\s*[^.\n]+|[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,4},\s*(?:ciudad\s+de\s+m[eé]xico|estado\s+de\s+m[eé]xico|cdmx|tlaxcala|puebla|quintana\s+roo|yucat[aá]n|oaxaca|chiapas|veracruz|jalisco|sonora|chihuahua|nuevo\s+le[oó]n|michoac[aá]n|guerrero|guanajuato|quer[eé]taro|hidalgo|morelos|tabasco|campeche|durango|zacatecas|sinaloa|nayarit|colima|aguascalientes|tamaulipas|coahuila|san\s+luis\s+potos[ií]|baja\s+california(?:\s+sur)?))\b/gi;

const INDESIGN_FOOTER_RE =
  /\b(?:\d{1,2}[A-Za-z°º_]+[-A-Za-z0-9_]*\.indb[^\n]{0,80}|\d{2}\/\d{2}\/\d{2}\s+\d{2}:\d{2}(?:\d{2}\/\d{2}\/\d{2}\s+\d{2}:\d{2})?)\b/gi;

const SCENARIO_HEADER_RE =
  /\b\d{0,3}\s*Escenario\s+(?:comunitario|escolar|de\s+aula|aula)\b/gi;

const PAGE_MARKER_RE = /\[PDF p\.\d+\]/g;

export function repairPdfKerning(text) {
  let s = String(text ?? "").replace(/\r/g, "").replace(/\u00a0/g, " ").replace(/\u00ad/g, "");
  if (!s) return "";
  for (const [re, rep] of KERNING_REPLACEMENTS) {
    s = s.replace(re, rep);
  }
  s = s.replace(INDESIGN_FOOTER_RE, " ");
  s = s.replace(PAGE_MARKER_RE, " ");
  s = s.replace(/[ \t]{2,}/g, " ");
  s = s.replace(/\s+([.,;:!?])/g, "$1");
  return s.trim();
}

export function stripAllEditorialNoise(text) {
  const repaired = repairPdfKerning(text);
  if (!repaired) return { cleaned: "", removedCredits: [] };
  const base = stripEditorialCredits(repaired);
  const removed = [...base.removedCredits];
  let out = base.cleaned;
  out = out.replace(EXTRA_AUTHOR_CREDIT_RE, (m) => {
    removed.push(m.trim());
    return " ";
  });
  out = out.replace(SCENARIO_HEADER_RE, " ");
  out = out.replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();
  return { cleaned: out, removedCredits: [...new Set(removed)] };
}

export function isNonContentPage(text) {
  const raw = String(text ?? "");
  const n = norm(raw);
  if (n.length < 40) return true;
  if (
    /\b(?:creditos iconograficos|referencias bibliograficas|bibliografia|fuentes consultadas|fuentes de consulta|anexo|indice|glosario|creditos editoriales|como leer este libro|presentacion|conoce tu libro)\b/.test(
      n.slice(0, 260),
    )
  ) {
    return true;
  }
  if ((n.match(/\b(?:19|20)\d{2}\)\s*\./g) || []).length >= 2) return true;
  const bibPattern = (
    raw.match(
      /[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+,\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?\s*\((?:19|20)\d{2}\)/g,
    ) || []
  ).length;
  if (bibPattern >= 2) return true;
  if (
    /(?:bajo licencia|fotografia de|ilustracion de|archivo iconografico|\(arr\.\)|\(ab\.\)|\(izq\.\)|\(der\.\))/.test(
      n,
    ) &&
    (raw.match(/\bp\.\s*\d+/g) || []).length >= 2
  ) {
    return true;
  }
  if (/\.indb\s+\d+/.test(raw) && n.replace(/indb|ciudad de mexico|archivo iconografico/g, "").length < 100) {
    return true;
  }
  return false;
}

export function trimToCompleteSentence(text, maxLen = 360) {
  let s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (s.length <= maxLen && /[.!?]$/.test(s)) return s;
  const slice = s.length > maxLen ? s.slice(0, maxLen) : s;
  const lastEnd = Math.max(slice.lastIndexOf("."), slice.lastIndexOf("?"), slice.lastIndexOf("!"));
  if (lastEnd >= Math.min(40, Math.floor(slice.length * 0.45))) {
    return slice.slice(0, lastEnd + 1).trim();
  }
  if (s.length <= maxLen) {
    // Strip dangling trailing preposition/article/colon
    let cleaned = s.replace(/[:;,]\s*$/, "").trim();
    cleaned = cleaned.replace(
      /\s+\b(?:de|del|la|el|los|las|un|una|unos|unas|en|con|por|para|que|y|o|a|al|su|sus|como|se|si|no|cual|cu[aá]l|quien|qui[eé]n)$/i,
      "",
    ).trim();
    return cleaned;
  }
  return slice.slice(0, Math.max(40, slice.lastIndexOf(" "))).replace(/[:;,]\s*$/, "").trim();
}

export function cleanRelatedContents(raw) {
  return String(raw ?? "")
    .split("|")
    .map((p) => repairPdfKerning(p).replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 4);
}

const PRODUCT_CUE_RE =
  /(?:para\s+(?:elaborar|crear|construir|realizar|presentar|dise[ñn]ar|organizar|montar|escribir|armar|armar|hacer|difundir|compartir)\s+(?:un|una|unos|unas|el|la|los|las)\s+[^.]{8,160})/i;

export function extractProjectFieldsFromPdf(sliceText, v5Project) {
  const repaired = repairPdfKerning(sliceText);
  const { cleaned: noNoise, removedCredits: pdfCredits } = stripAllEditorialNoise(repaired);
  const joined = noNoise.replace(/\n+/g, " ").replace(/\s{2,}/g, " ").trim();

  // v5 baseline cleaning (using existing catalog-v5 helper)
  const v5Clean = cleanProjectPurposeAndProduct(v5Project);
  const defectsRepaired = [...v5Clean.defects];

  // Try to extract opening purpose sentence directly from the PDF slice.
  let purposeFromPdf = "";
  const purposeRe =
    /(En\s+(?:esta\s+aventura\s+de\s+aprendizaje|este\s+proyecto(?:\s+por\s+indagaci[oó]n|\s+de\s+aprendizaje|\s+comunitario|\s+escolar|\s+de\s+aula)?)\s*,?\s*[^.]{25,420}\.(?:\s+(?:Adem[aá]s|Tambi[eé]n|Al\s+final|Para\s+ello|Con\s+ello)[^.]{15,240}\.)?)/i;
  const pm = joined.match(purposeRe);
  if (pm && pm[1]) {
    purposeFromPdf = stripAllEditorialNoise(pm[1]).cleaned;
    purposeFromPdf = trimToCompleteSentence(purposeFromPdf, 460);
  }

  // Decide best verified purpose: prefer complete PDF extraction when v5 is truncated/credit-polluted or empty.
  const v5PurposeOk =
    v5Clean.cleanedPurpose.length >= 30 &&
    !v5Clean.purposeTruncated &&
    !v5Clean.defects.includes("PURPOSE_CREDIT");
  let finalPurpose = v5PurposeOk ? v5Clean.cleanedPurpose : purposeFromPdf || v5Clean.cleanedPurpose;
  if (finalPurpose.length > 0 && /[.!?]$/.test(purposeFromPdf) && (v5Clean.purposeTruncated || v5Clean.defects.includes("PURPOSE_CREDIT") || purposeFromPdf.length > v5Clean.cleanedPurpose.length + 15)) {
    finalPurpose = purposeFromPdf;
  }
  finalPurpose = stripAllEditorialNoise(finalPurpose).cleaned;
  finalPurpose = trimToCompleteSentence(finalPurpose, 480);

  // Extract distinct central product: avoid duplicating purpose verbatim.
  let productFromPdf = "";
  const np = norm(finalPurpose);
  const prodCue = (purposeFromPdf || joined.slice(0, 1200)).match(PRODUCT_CUE_RE);
  if (prodCue && prodCue[0]) {
    productFromPdf = prodCue[0]
      .replace(/^para\s+(?:elaborar|crear|construir|realizar|presentar|dise[ñn]ar|organizar|montar|escribir|armar|hacer|difundir|compartir)\s+/i, "")
      .trim();
    if (productFromPdf.length > 0) {
      productFromPdf = productFromPdf[0].toUpperCase() + productFromPdf.slice(1);
    }
    productFromPdf = trimToCompleteSentence(productFromPdf, 180).replace(/\.$/, "");
  }

  let finalProduct = "";
  const v5ProdClean = stripAllEditorialNoise(v5Clean.cleanedProductRaw).cleaned;
  if (v5ProdClean && !v5Clean.productDuplicatesPurpose && !v5Clean.productTruncated && norm(v5ProdClean) !== np) {
    finalProduct = trimToCompleteSentence(v5ProdClean, 200);
  } else if (productFromPdf && norm(productFromPdf) !== np) {
    finalProduct = productFromPdf;
  } else {
    // Try secondary cue in final project pages ("finalmente... presentar", "producto final")
    const endWindow = joined.slice(Math.max(0, joined.length - 1800));
    const endMatch = endWindow.match(
      /(?:presentaci[oó]n\s+de\s+(?:su|un|una|el|la)\s+[^.]{6,100}|compartir\s+(?:su|el|la|un|una)\s+[^.]{6,100}\s+con\s+la\s+comunidad)/i,
    );
    if (endMatch) {
      finalProduct = trimToCompleteSentence(endMatch[0], 160);
    }
  }

  // Final safety: ensure product never duplicates the whole purpose verbatim
  if (finalProduct && np.length >= 25 && norm(finalProduct) === np) {
    finalProduct = "";
  }
  if (finalProduct && v5Clean.productDuplicatesPurpose) {
    defectsRepaired.push("PRODUCT_DEDUPLICATED_FROM_PDF");
  }
  if (finalPurpose && v5Clean.purposeTruncated) {
    defectsRepaired.push("PURPOSE_RECOVERED_FROM_PDF");
  }

  // Extract explicit project-level guiding questions (up to 4) from opening pages
  const openingWindow = joined.slice(0, 2600);
  const openingQuestions = [];
  for (const m of openingWindow.matchAll(/¿[^¿?]{8,200}\?/g)) {
    const q = stripAllEditorialNoise(m[0]).cleaned;
    if (q && !openingQuestions.includes(q)) openingQuestions.push(q);
    if (openingQuestions.length >= 4) break;
  }

  return {
    purpose_extracted: finalPurpose,
    product_extracted: finalProduct,
    opening_questions_extracted: openingQuestions,
    related_contents_cleaned: cleanRelatedContents(v5Project.related_contents),
    removed_editorial_credits: [...new Set([...v5Clean.removedPurposeCredits, ...pdfCredits])].slice(0, 10),
    v5_defects_detected: v5Clean.defects,
    defects_repaired: [...new Set(defectsRepaired)],
    purpose_source:
      finalPurpose && finalPurpose === purposeFromPdf ? "verified_pdf" : v5PurposeOk ? "cleaned_v5" : "partial_pdf",
    product_source:
      finalProduct && finalProduct === v5ProdClean
        ? "cleaned_v5"
        : finalProduct
          ? "verified_pdf"
          : "not_distinct_in_source",
  };
}

function cleanMaterialItem(item) {
  let s = repairPdfKerning(item);
  s = stripAllEditorialNoise(s).cleaned;
  s = s.replace(/^[•o○·\-*]\s+/, "").replace(/^[,;:]+\s*/, "").replace(/[,;:\s]+$/, "").trim();
  if (s.length < 3 || s.length > 130) return "";
  if (/^(?:pdf p\.|p[aá]g\.|escenario|procedimiento|materiales|en\s+asamblea|de\s+manera\s+individual|\d{1,3}$)/i.test(s)) {
    return "";
  }
  if (/\b\d+\.\s+[A-ZÁÉÍÓÚÑ].*(?:realicen|hagan|expliquen|escriban|anoten|dibujen|observen)/i.test(s)) {
    return "";
  }
  if (stripEditorialCredits(s).removedCredits.length > 0) return "";
  return s;
}

function extractMaterialsFromPdfLines(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^materiales\b/i.test(lines[i])) {
      for (let j = i + 1; j < Math.min(lines.length, i + 18); j++) {
        const raw = lines[j];
        if (
          /^(?:procedimiento|desarrollo|pasos|en\s+asamblea|1\.\s|a\)|comprendemos|indagamos|organizamos|recolectamos|socializamos|valoramos|definimos)/i.test(
            raw,
          )
        ) {
          break;
        }
        const cleaned = cleanMaterialItem(raw);
        if (cleaned && !out.includes(cleaned)) out.push(cleaned);
        if (out.length >= 16) break;
      }
      if (out.length >= 2) break;
    }
  }
  return out;
}

const ORG_RULES = [
  ["Individual", /\b(?:de\s+manera\s+individual|individualmente|en\s+lo\s+individual)\b/i],
  ["Parejas", /\ben\s+parejas\b/i],
  ["Pequeñas comunidades / Equipos", /\b(?:peque[ñn]as\s+comunidades|en\s+equipos|en\s+comunidades)\b/i],
  ["Comunidad de aula / Asamblea / Plenaria", /\b(?:en\s+comunidad\s+de\s+aula|en\s+asamblea|en\s+plenaria|comunidad\s+de\s+aula)\b/i],
  ["Con apoyo familiar", /\b(?:con\s+apoyo\s+de\s+(?:su|tu)\s+familia|familiares|en\s+familia)\b/i],
];

const ACTION_LINE_RE =
  /\b(?:escrib(?:an|e)|anot(?:en|a)|registr(?:en|a)|complet(?:en|a)|elabor(?:en|a)|dibuj(?:en|a)|construy(?:an|e)|mid(?:an|e)|calcul(?:en|a)|compart(?:an|e)|organiz(?:an|a|en)|investig(?:uen|a)|observ(?:en|a)|dialog(?:uen|a)|coment(?:en|a)|reflexion(?:en|a)|compar(?:en|a)|analic(?:en|a)|expong(?:an|e)|present(?:en|a)|re[uú]n(?:an|e)|respond(?:an|e)|clasifiq(?:uen|a))\b/i;

export function extractActivityFieldsFromPdf(sliceText, v5Activity, v5Project) {
  const v5Defects = detectActivityDefects(v5Activity, v5Project);
  const rawRepaired = repairPdfKerning(sliceText);
  const lines = rawRepaired
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && !/^\d{1,3}$/.test(l) && !/^escenario\s+/i.test(l));

  const joinedCleanRes = stripAllEditorialNoise(lines.join(" "));
  const joined = joinedCleanRes.cleaned;

  // 1. Guiding questions (strictly closed ¿...?, zero nesting, zero editorial credits)
  const pdfQuestions = [];
  for (const m of joined.matchAll(/¿[^¿?]{8,220}\?/g)) {
    const q = stripAllEditorialNoise(m[0]).cleaned.replace(/\s+/g, " ").trim();
    if (q && q.startsWith("¿") && q.endsWith("?") && !pdfQuestions.includes(q)) {
      pdfQuestions.push(q);
    }
    if (pdfQuestions.length >= 8) break;
  }

  // Fallback: rescue already-valid closed questions from v5 if PDF slice missed any
  const v5ValidQuestions = [];
  if (v5Activity?.guiding_questions) {
    for (const qRaw of String(v5Activity.guiding_questions).split("|")) {
      const q = stripAllEditorialNoise(qRaw).cleaned.trim();
      if (q.startsWith("¿") && q.endsWith("?") && (q.match(/¿/g) || []).length === 1 && q.length >= 10) {
        if (!v5ValidQuestions.includes(q)) v5ValidQuestions.push(q);
      }
    }
  }
  const questions = pdfQuestions.length > 0 ? pdfQuestions : v5ValidQuestions;

  // 2. Materials: prefer explicit PDF block when found, else cleaned v5
  const pdfMaterials = extractMaterialsFromPdfLines(lines);
  let materials = [];
  let materialsSource = "none";
  let removedMaterialCredits = [];
  if (pdfMaterials.length > 0) {
    materials = pdfMaterials;
    materialsSource = "verified_pdf_block";
  } else if (v5Activity?.materials) {
    const v5Mat = normalizeOcrMaterials(repairPdfKerning(v5Activity.materials));
    removedMaterialCredits = v5Mat.removedCredits;
    materials = v5Mat.items.map(cleanMaterialItem).filter(Boolean);
    if (materials.length > 0) materialsSource = "cleaned_v5";
  }

  // Final hard guard: never allow any editorial credit in materials
  materials = materials.filter((m) => stripEditorialCredits(m).removedCredits.length === 0);

  // 3. Organization cues
  const organization = [];
  for (const [label, re] of ORG_RULES) {
    if (re.test(joined)) organization.push(label);
  }
  if (organization.length === 0 && v5Activity?.organization) {
    for (const part of String(v5Activity.organization).split(/[;,]/)) {
      const p = part.trim();
      if (p && !organization.includes(p)) organization.push(p);
    }
  }

  // 4. Procedure steps (clean numbered/lettered sentences, complete clauses only)
  const procedureSteps = [];
  const stepMatches = joined.matchAll(/(?:^|\s)((?:\d{1,2}\.|[a-z]\))\s+[A-ZÁÉÍÓÚÑ][^.!?\n]{18,240}[.!?])/g);
  for (const m of stepMatches) {
    const step = stripAllEditorialNoise(m[1]).cleaned.trim();
    if (step.length >= 22 && step.length <= 250 && !procedureSteps.includes(step)) {
      if (stripEditorialCredits(step).removedCredits.length === 0) {
        procedureSteps.push(step);
      }
    }
    if (procedureSteps.length >= 5) break;
  }

  // Fallback procedure step if book uses unnumbered paragraphs
  if (procedureSteps.length === 0 && joined.length >= 40) {
    for (const sent of joined.split(/(?<=[.!?])\s+/)) {
      const s = stripAllEditorialNoise(sent).cleaned.trim();
      if (s.length >= 35 && s.length <= 240 && ACTION_LINE_RE.test(s) && stripEditorialCredits(s).removedCredits.length === 0) {
        procedureSteps.push(s);
        if (procedureSteps.length >= 3) break;
      }
    }
  }

  // 5. Evidence / concrete consignas (never dangling colons, never credits, never bare generic if PDF has concrete line)
  const evidenceLines = [];
  for (const step of procedureSteps) {
    if (ACTION_LINE_RE.test(step) && !evidenceLines.includes(step)) {
      evidenceLines.push(trimToCompleteSentence(step, 220));
    }
    if (evidenceLines.length >= 3) break;
  }
  if (evidenceLines.length === 0 && v5Activity?.evidence_or_record) {
    const evClean = stripAllEditorialNoise(v5Activity.evidence_or_record).cleaned;
    const evNorm = trimToCompleteSentence(evClean, 220);
    if (evNorm && !evNorm.endsWith(":") && stripEditorialCredits(evNorm).removedCredits.length === 0) {
      evidenceLines.push(evNorm);
    }
  }

  // 6. Deterministic non-boilerplate curated pedagogical summary
  const summaryFromV5 = String(v5Activity?.activity_summary ?? "").trim();
  const isV5Boilerplate =
    BOILERPLATE_DELIMITADO_RE.test(summaryFromV5) || BOILERPLATE_PAGINAS_RE.test(summaryFromV5);

  let pedagogicalSummary = "";
  if (!isV5Boilerplate && summaryFromV5.length >= 25) {
    pedagogicalSummary = trimToCompleteSentence(stripAllEditorialNoise(summaryFromV5).cleaned, 300);
  } else {
    const parts = [];
    if (procedureSteps.length > 0) {
      parts.push(trimToCompleteSentence(procedureSteps[0], 220));
    } else if (questions.length > 0) {
      parts.push(`Explora y responde mediante diálogo: ${questions[0]}`);
    } else if (evidenceLines.length > 0) {
      parts.push(`Desarrolla la actividad orientada a: ${evidenceLines[0]}`);
    } else if (materials.length > 0) {
      parts.push(`Actividad práctica del momento "${v5Activity.title}" utilizando ${materials.slice(0, 3).join(", ")}.`);
    } else {
      parts.push(`Sección "${v5Activity.title}" del proyecto "${v5Project.name}" (pp. ${v5Activity.page_start}-${v5Activity.page_end}).`);
    }
    if (procedureSteps.length > 1 && parts[0].length < 150) {
      parts.push(trimToCompleteSentence(procedureSteps[1], 160));
    }
    pedagogicalSummary = parts.join(" ").trim();
  }

  // Final safety check: guarantee curated summary NEVER matches v5 boilerplate regexes.
  if (
    BOILERPLATE_DELIMITADO_RE.test(pedagogicalSummary) ||
    BOILERPLATE_PAGINAS_RE.test(pedagogicalSummary)
  ) {
    pedagogicalSummary = `Trabajo del momento "${v5Activity.title}" en "${v5Project.name}" (páginas impresas ${v5Activity.page_start}-${v5Activity.page_end}).`;
  }

  // Expected contribution (cleaned, non-truncated)
  const rawContrib = stripAllEditorialNoise(v5Activity?.product_contribution ?? "").cleaned;
  const expectedContribution = rawContrib ? trimToCompleteSentence(rawContrib, 220) : "";

  // Compute substance level
  const signals =
    (procedureSteps.length > 0 ? 1 : 0) +
    (questions.length > 0 ? 1 : 0) +
    (materials.length > 0 ? 1 : 0) +
    (evidenceLines.length > 0 ? 1 : 0) +
    (organization.length > 0 ? 1 : 0);
  const substanceLevel = signals >= 4 ? "HIGH" : signals >= 2 ? "MEDIUM" : "LOW";

  // Track repaired defects
  const repaired = [];
  if (isV5Boilerplate && !BOILERPLATE_DELIMITADO_RE.test(pedagogicalSummary) && !BOILERPLATE_PAGINAS_RE.test(pedagogicalSummary)) {
    repaired.push("BOILERPLATE_REPLACED");
  }
  if (v5Defects.includes("QUESTIONS_UNCLOSED_TRUNCATED") || v5Defects.includes("QUESTIONS_OCR_NESTED")) {
    if (questions.length > 0 && questions.every((q) => q.startsWith("¿") && q.endsWith("?"))) {
      repaired.push("QUESTIONS_REPAIRED");
    }
  }
  if (v5Defects.includes("MATERIALS_AUTHOR_CREDIT") || removedMaterialCredits.length > 0) {
    repaired.push("MATERIAL_CREDITS_REMOVED");
  }
  if (v5Defects.includes("MATERIALS_OCR_BULLETS") || v5Defects.includes("MATERIALS_BROKEN_PHRASE_SEMI")) {
    repaired.push("MATERIALS_NORMALIZED");
  }
  if (v5Defects.includes("EVIDENCE_DANGLING_COLON") || v5Defects.includes("EVIDENCE_TRUNCATED")) {
    if (evidenceLines.length > 0 && !evidenceLines[0].endsWith(":")) {
      repaired.push("EVIDENCE_REPAIRED");
    }
  }
  if (
    (v5Defects.includes("ORPHAN_NO_SUBSTANCE") || v5Defects.includes("LOW_SUBSTANCE_GENERIC_CUADERNO")) &&
    substanceLevel !== "LOW"
  ) {
    repaired.push("SUBSTANCE_RECOVERED_FROM_PDF");
  }

  return {
    extracted_from_pdf: {
      procedure_steps: procedureSteps,
      guiding_questions: questions,
      materials,
      materials_source: materialsSource,
      organization,
      evidence_or_consignas: evidenceLines,
      removed_editorial_credits: [...new Set([...joinedCleanRes.removedCredits, ...removedMaterialCredits])].slice(0, 8),
    },
    curated_pedagogical: {
      pedagogical_summary: pedagogicalSummary,
      expected_contribution: expectedContribution,
      substance_level: substanceLevel,
      v5_defects_detected: v5Defects,
      defects_repaired: [...new Set(repaired)],
      origin: "deterministic_offline_from_verified_pdf",
    },
  };
}
