// Deterministic offline cleaning, defect detection, and provenance validation
// helpers for MULTIPLAN catalog v5 curation (Phase 1 — zero AI, zero writes).

export const BOILERPLATE_DELIMITADO_RE =
  /^Momento\s+[«"“][^»"”]+[»"”]\s+del\s+proyecto\s+[«"“][^»"”]+[»"”],\s*delimitado\s+conforme\s+a\s+los\s+encabezados\s+y\s+p[aá]ginas\s+impresas\s+del\s+Libro\s+de\s+Texto\s+Gratuito\.?$/i;

export const BOILERPLATE_PAGINAS_RE =
  /^Momento\s+[«"“][^»"”]+[»"”]\s+del\s+proyecto\s+[«"“][^»"”]+[»"”],\s*verificado\s+en\s+las\s+p[aá]ginas?\s+[\d–-]+\s+del\s+LTG\./i;

const CREDIT_PATTERNS = [
  /Autor(?:a|es)?:\s*[^.\n]+?(?:ciudad\s+de\s+m[eé]xico|estado\s+de\s+m[eé]xico|tlaxcala|puebla|quintana\s+roo|yucat[aá]n|oaxaca|chiapas|veracruz|jalisco|sonora|chihuahua|nuevo\s+le[oó]n|michoac[aá]n|guerrero|guanajuato|quer[eé]taro|hidalgo|morelos|tabasco|campeche|durango|zacatecas|sinaloa|nayarit|colima|aguascalientes|tamaulipas|coahuila|san\s+luis\s+potos[ií]|baja\s+california(?:\s+sur)?)(?:\s+\d{1,3}\s+Escenario\s+\w+)?/gi,
  /\b(?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,4}),\s*(?:ciudad\s+de\s+m[eé]xico|estado\s+de\s+m[eé]xico|tlaxcala|puebla|quintana\s+roo|yucat[aá]n|oaxaca|chiapas|veracruz|jalisco|sonora|chihuahua|nuevo\s+le[oó]n|michoac[aá]n|guerrero|guanajuato|quer[eé]taro|hidalgo|morelos|tabasco|campeche|durango|zacatecas|sinaloa|nayarit|colima|aguascalientes|tamaulipas|coahuila|san\s+luis\s+potos[ií]|baja\s+california(?:\s+sur)?)\b/g,
];

const INSTRUCTION_IN_MATERIALS_RE =
  /^(?:colocaremos\s+la\s+cinta|tomando\s+en\s+cuenta|cambiar\s+la\s+forma|procedimiento|en\s+asamblea|escribe\s+|anoten\s+)/i;

const DANGLING_END_WORDS =
  /\b(?:de|del|la|el|los|las|un|una|unos|unas|en|con|por|para|que|y|o|a|al|su|sus|como|se|si|no|que|cual|cu[aá]l|quien|qui[eé]n)$/i;

const GENERIC_CUADERNO_RE =
  /^(?:registro\s+o\s+respuestas\s+en\s+el\s+cuaderno|anoten\s+(?:sus\s+)?(?:respuestas|ideas|conclusiones|acuerdos)(?:\s+a\s+los\s+que\s+lleguen|\s+alcanzados)?\s+en\s+(?:el|su)\s+cuaderno|escriban\s+(?:sus\s+)?(?:acuerdos|reflexiones|ideas|respuestas)(?:\s+a\s+los\s+que\s+lleguen)?\s+en\s+(?:el|su)\s+cuaderno|escr[ií]banlos\s+en\s+su\s+cuaderno)\.?$/i;

function normForCompare(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function stripEditorialCredits(text) {
  const input = String(text ?? "");
  if (!input.trim()) return { cleaned: "", removedCredits: [] };

  const removedCredits = [];
  let working = input;

  for (const re of CREDIT_PATTERNS) {
    re.lastIndex = 0;
    working = working.replace(re, (match) => {
      const trimmed = match.trim();
      if (trimmed) removedCredits.push(trimmed);
      return " ";
    });
  }

  // Remove leaked running headers like "111 Escenario comunitario 2." or "139 Escenario comunitario"
  working = working.replace(/\b\d{1,3}\s+Escenario\s+(?:comunitario|escolar|de\s+aula|aula)(?:\s+\d+\.)?/gi, " ");
  // Remove leading narrative tail leaked after credit (e.g. "La semana pasada vinieron...") only if separated by Escenario header
  const scenarioCut = input.match(/\b\d{1,3}\s+Escenario\s+(?:comunitario|escolar|de\s+aula|aula)\b/i);
  if (scenarioCut && typeof scenarioCut.index === "number") {
    const beforeHeader = input.slice(0, scenarioCut.index);
    const tail = input.slice(scenarioCut.index).trim();
    if (tail) removedCredits.push(`HEADER_TAIL:${tail.slice(0, 120)}`);
    working = beforeHeader;
    for (const re of CREDIT_PATTERNS) {
      re.lastIndex = 0;
      working = working.replace(re, " ");
    }
  }

  const cleaned = working
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();

  return { cleaned, removedCredits: [...new Set(removedCredits)] };
}

export function normalizeOcrMaterials(raw) {
  const input = String(raw ?? "").trim();
  if (!input) return { items: [], removedCredits: [], removedFragments: [], warnings: [] };

  const warnings = [];
  const removedCredits = [];
  const removedFragments = [];

  // Strip leaked editorial credits first
  const creditCheck = stripEditorialCredits(input);
  let working = creditCheck.cleaned;
  if (creditCheck.removedCredits.length > 0) {
    removedCredits.push(...creditCheck.removedCredits);
    warnings.push("MATERIALS_AUTHOR_CREDIT");
  }

  if (!working) {
    return { items: [], removedCredits, removedFragments, warnings };
  }

  // Detect OCR bullet "o " prefix markers
  const hasOcrBullets = /(?:^|[;\s])o\s+[A-ZÁÉÍÓÚÑ0-9]/.test(working) || working.includes("•");
  if (hasOcrBullets) {
    warnings.push("MATERIALS_OCR_BULLETS");
    working = working
      .replace(/•\s*/g, "; ")
      .replace(/(^|[;\n])\s*o\s+(?=[A-ZÁÉÍÓÚÑ0-9])/g, "$1")
      .replace(/\s+o\s+(?=[A-ZÁÉÍÓÚÑ])/g, "; ");
  }

  // Repair specific broken parenthetical/phrase semicolon splits like "en los; centímetros y milímetros"
  const hasBrokenSemi =
    /\b(?:en los|de los|de la|del|con|una|un);\s+[a-záéíóúñ]/i.test(working) ||
    /\([^)]*;[^)]*\)/.test(working);
  if (hasBrokenSemi) {
    warnings.push("MATERIALS_BROKEN_PHRASE_SEMI");
    working = working
      .replace(/(\b(?:en los|de los|de la|del|con|una|un));\s+([a-záéíóúñ])/gi, "$1 $2")
      .replace(/\(([^)]*);([^)]*)\)/g, "($1,$2)");
  }

  const rawParts = working
    .split(/\s*;\s*/)
    .map((p) => p.replace(/^\s*o\s+(?=[A-ZÁÉÍÓÚÑ])/, "").trim())
    .filter(Boolean);

  const items = [];
  for (const part of rawParts) {
    if (
      INSTRUCTION_IN_MATERIALS_RE.test(part) ||
      /\b\d+\.\s+[A-ZÁÉÍÓÚÑ].*?(?:realicen|hagan|expliquen|escriban|anoten|elabo)/i.test(part) ||
      /\b[a-z]\)\s+[A-ZÁÉÍÓÚÑ].*?(?:expliquen|escriban|anoten|dibujen)/i.test(part)
    ) {
      removedFragments.push(part);
      warnings.push("MATERIALS_INSTRUCTION_FRAGMENT");
      continue;
    }
    if (/^[a-z]/.test(part) && items.length > 0 && part.length < 30 && /^re[uú]so\b|^l[aá]pices?\b|^color/i.test(part)) {
      items.push(part);
      continue;
    }
    items.push(part);
  }

  // Detect obvious mid-word truncation at the end of raw materials
  if (items.length > 0) {
    const last = items[items.length - 1];
    if (/\b(?:re[uú]s|Procedimient|di[aá]metr|alumin|tijera|cartul|etiquet|plasti)$/i.test(last) || /(?:\bde|\bla|\bun|\by|\bo|\bcon)$/i.test(last)) {
      warnings.push("MATERIALS_LIKELY_TRUNCATED");
    }
  }

  return {
    items,
    removedCredits: [...new Set(removedCredits)],
    removedFragments,
    warnings: [...new Set(warnings)],
  };
}

export function cleanProjectPurposeAndProduct(project) {
  const rawPurpose = String(project?.purpose ?? "").trim();
  const rawProduct = String(project?.central_product ?? "").trim();
  const projectName = String(project?.name ?? "").trim();

  const purposeRes = stripEditorialCredits(rawPurpose);
  let cleanedPurpose = purposeRes.cleaned;

  // Strip trailing repeated project title inside purpose
  if (projectName && cleanedPurpose.endsWith(projectName)) {
    cleanedPurpose = cleanedPurpose.slice(0, cleanedPurpose.length - projectName.length).trim();
  }

  const productRes = stripEditorialCredits(rawProduct);
  const cleanedProductRaw = productRes.cleaned;

  const np = normForCompare(cleanedPurpose);
  const npr = normForCompare(cleanedProductRaw);

  const purposeTruncated =
    rawPurpose.length > 0 &&
    !rawPurpose.endsWith(".") &&
    !rawPurpose.endsWith("?") &&
    !rawPurpose.endsWith("!") &&
    (rawPurpose.length >= 250 || DANGLING_END_WORDS.test(rawPurpose));

  const productDuplicatesPurpose =
    npr.length >= 20 &&
    np.length >= 20 &&
    (np === npr || np.startsWith(npr.slice(0, Math.min(80, npr.length))) || npr.startsWith(np.slice(0, Math.min(80, np.length))));

  const productTruncated =
    rawProduct.length > 0 &&
    (rawProduct.length >= 280 ||
      DANGLING_END_WORDS.test(rawProduct) ||
      (productDuplicatesPurpose && rawProduct.length < cleanedPurpose.length && !rawProduct.endsWith(".")));

  const defects = [];
  if (purposeRes.removedCredits.length > 0) defects.push("PURPOSE_CREDIT");
  if (purposeTruncated) defects.push("PURPOSE_TRUNCATED");
  if (productRes.removedCredits.length > 0) defects.push("PRODUCT_CREDIT");
  if (productDuplicatesPurpose) defects.push("CENTRAL_PRODUCT_DUP_PURPOSE");
  if (productTruncated) defects.push("CENTRAL_PRODUCT_TRUNCATED");

  return {
    cleanedPurpose,
    removedPurposeCredits: purposeRes.removedCredits,
    cleanedProductRaw: productDuplicatesPurpose ? "" : cleanedProductRaw,
    productDuplicatesPurpose,
    purposeTruncated,
    productTruncated,
    needsPdfReextraction: purposeTruncated || productTruncated || productDuplicatesPurpose,
    defects,
  };
}

export function detectActivityDefects(activity, project = null) {
  const defects = [];
  const summary = String(activity?.activity_summary ?? "").trim();
  const questions = String(activity?.guiding_questions ?? "").trim();
  const evidence = String(activity?.evidence_or_record ?? "").trim();
  const materials = String(activity?.materials ?? "").trim();
  const contrib = String(activity?.product_contribution ?? "").trim();

  let isBoilerplate = false;
  if (BOILERPLATE_DELIMITADO_RE.test(summary)) {
    defects.push("SUMMARY_BOILERPLATE_DELIMITADO");
    isBoilerplate = true;
  } else if (BOILERPLATE_PAGINAS_RE.test(summary)) {
    defects.push("SUMMARY_BOILERPLATE_PAGINAS");
    isBoilerplate = true;
  }

  if (questions) {
    const qParts = questions.split("|").map((q) => q.trim()).filter(Boolean);
    if (qParts.some((q) => q.startsWith("¿") && !q.includes("?"))) {
      defects.push("QUESTIONS_UNCLOSED_TRUNCATED");
    }
    if (qParts.some((q) => (q.match(/¿/g) || []).length > (q.match(/\?/g) || []).length + 0)) {
      if (!defects.includes("QUESTIONS_UNCLOSED_TRUNCATED")) {
        defects.push("QUESTIONS_UNCLOSED_TRUNCATED");
      }
    }
    if (qParts.some((q) => /¿[^?]*¿/.test(q))) {
      defects.push("QUESTIONS_OCR_NESTED");
    }
    if (qParts.some((q) => /^[,;:]/.test(q))) {
      defects.push("QUESTIONS_FRAGMENT_PREFIX");
    }
  }

  const evidenceTruncated =
    evidence.length > 0 &&
    (evidence.endsWith(":") ||
      DANGLING_END_WORDS.test(evidence) ||
      (evidence.length >= 140 && !/[.!?]$/.test(evidence)) ||
      (evidence.length >= 25 &&
        !/[.!?]$/.test(evidence) &&
        /\b(?:realiza|señala|escribe|escriban|anoten|dibuja|dibujen|completa|completen)\b/i.test(evidence)));

  if (evidence) {
    if (evidence.endsWith(":")) defects.push("EVIDENCE_DANGLING_COLON");
    if (evidenceTruncated && !evidence.endsWith(":")) {
      defects.push("EVIDENCE_TRUNCATED");
    }
    if (/\b(?:siguiente\s+tabla|tabla\s+anterior|siguiente\s+esquema|imagen\s+de\s+arriba)\b/i.test(evidence)) {
      defects.push("EVIDENCE_REFERENCES_MISSING_VISUAL");
    }
    const creditInEv = stripEditorialCredits(evidence);
    if (creditInEv.removedCredits.length > 0) defects.push("EVIDENCE_AUTHOR_CREDIT");
    if (/^\s*del\s+\d+/i.test(evidence)) defects.push("EVIDENCE_FRAGMENT_PREFIX");
  }

  if (materials) {
    const matCheck = normalizeOcrMaterials(materials);
    for (const w of matCheck.warnings) defects.push(w);
  }

  if (contrib && project?.purpose) {
    const nc = normForCompare(contrib);
    const np = normForCompare(project.purpose);
    if (nc.length >= 30 && np.length >= 30 && (np.includes(nc.slice(0, 60)) || nc.includes(np.slice(0, 60)))) {
      defects.push("PROD_CONTRIB_DUPLICATED_IN_PROJECT");
    }
  }
  if (contrib && (contrib.length >= 240 && !/[.!?]$/.test(contrib))) {
    defects.push("PROD_CONTRIB_TRUNCATED");
  }

  const hasUsefulContent =
    (!isBoilerplate && summary.length > 0) ||
    questions.length > 0 ||
    materials.length > 0 ||
    (evidence.length > 0 && !GENERIC_CUADERNO_RE.test(evidence));

  if (!hasUsefulContent) {
    defects.push(evidence ? "LOW_SUBSTANCE_GENERIC_CUADERNO" : "ORPHAN_NO_SUBSTANCE");
  }

  return [...new Set(defects)];
}

export function validateCuratedSample(sample, v5Index) {
  const errors = [];
  const { pdasById, projectsById, activitiesById, linksByPdaId } = v5Index;

  if (!sample || !Array.isArray(sample.items)) {
    return { ok: false, errors: ["SAMPLE_ITEMS_MISSING"] };
  }

  for (const item of sample.items) {
    const pdaId = item?.pda_id;
    const v5Pda = pdasById.get(pdaId);
    if (!v5Pda) {
      errors.push(`UNKNOWN_PDA_ID:${pdaId}`);
      continue;
    }

    const v5Links = linksByPdaId.get(pdaId) || [];
    if (item.before_v5?.existing_links !== v5Links.length) {
      errors.push(`EXISTING_LINKS_MISMATCH:${pdaId}`);
    }
    if (Number(item.grade) !== Number(v5Pda.grade)) {
      errors.push(`GRADE_MISMATCH:${pdaId}`);
    }

    const allowedDispositions = new Set([
      "PROJECT_LINK_PROPOSED",
      "NO_DIRECT_PROJECT_FOUND",
    ]);
    if (!allowedDispositions.has(item.disposition)) {
      errors.push(`INVALID_DISPOSITION:${pdaId}:${item.disposition}`);
    }

    // Must never force a DIRECT link when NO_DIRECT_PROJECT_FOUND
    const proposedLinks = Array.isArray(item.proposed_project_pda_links)
      ? item.proposed_project_pda_links
      : [];
    if (item.disposition === "NO_DIRECT_PROJECT_FOUND" && proposedLinks.some((l) => l.link_strength === "DIRECT")) {
      errors.push(`FORCED_DIRECT_LINK_ON_NO_PROJECT:${pdaId}`);
    }
    if (item.disposition === "NO_DIRECT_PROJECT_FOUND" && proposedLinks.length > 0) {
      errors.push(`UNEXPECTED_PROPOSED_LINK_ON_NO_PROJECT:${pdaId}`);
    }

    // Validate proposed links
    for (const link of proposedLinks) {
      const proj = projectsById.get(link.project_id);
      if (!proj) {
        errors.push(`UNKNOWN_PROJECT_IN_LINK:${pdaId}:${link.project_id}`);
        continue;
      }
      if (Number(proj.grade) !== Number(v5Pda.grade)) {
        errors.push(`CROSS_GRADE_LINK:${pdaId}:${link.project_id}`);
      }
      if (!["DIRECT", "PARTIAL_COMPLEMENTARY"].includes(link.link_strength)) {
        errors.push(`INVALID_LINK_STRENGTH:${pdaId}:${link.project_id}:${link.link_strength}`);
      }
      if (!Array.isArray(link.covered_pda_components) || link.covered_pda_components.length === 0) {
        errors.push(`MISSING_COVERED_COMPONENTS:${pdaId}:${link.project_id}`);
      }
      if (!Array.isArray(link.uncovered_pda_components)) {
        errors.push(`MISSING_UNCOVERED_COMPONENTS:${pdaId}:${link.project_id}`);
      }
      if (!Array.isArray(link.supporting_activity_ids) || link.supporting_activity_ids.length === 0) {
        errors.push(`MISSING_SUPPORTING_ACTIVITIES:${pdaId}:${link.project_id}`);
      } else {
        for (const actId of link.supporting_activity_ids) {
          const act = activitiesById.get(Number(actId));
          if (!act || act.project_id !== link.project_id) {
            errors.push(`INVALID_SUPPORTING_ACTIVITY:${pdaId}:${link.project_id}:${actId}`);
          }
        }
      }
      if (!link.source_evidence || !link.curated_rationale) {
        errors.push(`MISSING_SOURCE_OR_RATIONALE:${pdaId}:${link.project_id}`);
      }
    }

    // Validate before/after project samples
    for (const ps of item.project_samples || []) {
      const v5Proj = projectsById.get(ps.project_id);
      if (!v5Proj) {
        errors.push(`UNKNOWN_SAMPLE_PROJECT:${pdaId}:${ps.project_id}`);
        continue;
      }
      if (ps.before_v5?.purpose !== v5Proj.purpose || ps.before_v5?.central_product !== v5Proj.central_product) {
        errors.push(`BEFORE_V5_PROJECT_MISMATCH:${pdaId}:${ps.project_id}`);
      }
      if (ps.before_v5?.start_page !== v5Proj.start_page || ps.before_v5?.end_page !== v5Proj.end_page) {
        errors.push(`BEFORE_V5_PROJECT_PAGES_MISMATCH:${pdaId}:${ps.project_id}`);
      }
      if (!ps.after_curated?.verified_from_source || !ps.after_curated?.curated_pedagogical_enrichment) {
        errors.push(`MISSING_PROVENANCE_SEPARATION_PROJECT:${pdaId}:${ps.project_id}`);
      }
      const creditLeak = stripEditorialCredits(ps.after_curated?.verified_from_source?.purpose_cleaned ?? "");
      if (creditLeak.removedCredits.length > 0) {
        errors.push(`CREDIT_LEAK_IN_CLEANED_PURPOSE:${pdaId}:${ps.project_id}`);
      }

      for (const as of ps.activity_samples || []) {
        const v5Act = activitiesById.get(Number(as.activity_id));
        if (!v5Act || v5Act.project_id !== ps.project_id) {
          errors.push(`INVALID_SAMPLE_ACTIVITY:${pdaId}:${ps.project_id}:${as.activity_id}`);
          continue;
        }
        if (as.before_v5?.page_start !== v5Act.page_start || as.before_v5?.page_end !== v5Act.page_end) {
          errors.push(`ACTIVITY_PAGE_MISMATCH:${as.activity_id}`);
        }
        if (as.before_v5?.materials !== v5Act.materials || as.before_v5?.evidence_or_record !== v5Act.evidence_or_record) {
          errors.push(`BEFORE_V5_ACTIVITY_MISMATCH:${as.activity_id}`);
        }
        if (!as.after_curated?.verified_from_source || !as.after_curated?.curated_pedagogical_enrichment) {
          errors.push(`MISSING_PROVENANCE_SEPARATION_ACTIVITY:${as.activity_id}`);
        }
        if (!as.after_curated?.source_citation || !as.after_curated?.verification_status) {
          errors.push(`MISSING_CITATION_OR_STATUS:${as.activity_id}`);
        }
        const cleanedMats = as.after_curated?.verified_from_source?.materials_cleaned;
        if (Array.isArray(cleanedMats)) {
          for (const m of cleanedMats) {
            if (/^o\s+[A-ZÁÉÍÓÚÑ0-9]/.test(m)) {
              errors.push(`OCR_BULLET_LEAK_IN_MATERIALS:${as.activity_id}`);
            }
            if (stripEditorialCredits(m).removedCredits.length > 0) {
              errors.push(`CREDIT_LEAK_IN_MATERIALS:${as.activity_id}`);
            }
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
