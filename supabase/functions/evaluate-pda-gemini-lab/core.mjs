export const EVALUATOR_MODEL = "gemini-3.5-flash-lite";
export const EVALUATOR_ENGINE_VERSION = "GEMINI-PDA-LAB-V4A-SCORES";
export const EVALUATOR_CACHE_SCHEMA = "PDA_EVAL_CACHE_V1";
export const EVALUATOR_MIN_PERTINENCE_TO_REPORT = 45;
export const EVALUATOR_MAX_OMITTED_TOLERANCE = 5;
export const EVALUATOR_MIN_GRADE_COVERAGE_PCT = 90;
export const EVALUATOR_MAX_OUTPUT_TOKENS = 16384;

export const EVALUATION_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["scores", "details"],
  properties: {
    scores: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["i", "p"],
        properties: {
          i: { type: "integer" },
          p: { type: "integer" },
        },
      },
    },
    details: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["i", "r", "j", "rp", "rc"],
        properties: {
          i: { type: "integer" },
          r: { type: "boolean" },
          j: { type: "string" },
          rp: { type: "string" },
          rc: { type: "string" },
        },
      },
    },
  },
});

export function levelFromPertinence(pertinence) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(pertinence) || 0)));
  if (pct >= 80) return "Alta";
  if (pct >= 60) return "Media";
  if (pct >= EVALUATOR_MIN_PERTINENCE_TO_REPORT) return "Baja";
  return "No pertinente";
}

export function compactCandidatesForPrompt(candidates) {
  const contents = [];
  const contentIndex = new Map();
  const indexToPdaId = new Map();
  const pdaIdToIndex = new Map();
  const items = [];
  const list = Array.isArray(candidates) ? candidates : [];
  for (let pos = 0; pos < list.length; pos++) {
    const c = list[pos];
    const i = pos + 1;
    const officialContent = String(c.content_official ?? "").trim();
    let idx = contentIndex.get(officialContent);
    if (idx === undefined) {
      idx = contents.length;
      contentIndex.set(officialContent, idx);
      contents.push(officialContent);
    }
    const pdaId = String(c.pda_id ?? "").trim();
    indexToPdaId.set(i, pdaId);
    pdaIdToIndex.set(pdaId, i);
    // Compact positional tuple: [i, grade, content_index, pda_official]
    // Omits repeated pda_id, JSON keys, field, semantic_domains and lexical score.
    items.push([i, Number(c.grade), idx, String(c.pda_official ?? "").trim()]);
  }
  return { contents, items, indexToPdaId, pdaIdToIndex };
}

export function buildEvaluatorRequestBody({
  problem,
  context,
  interests,
  sessions,
  minutes,
  candidates,
}) {
  const compact = compactCandidatesForPrompt(candidates);
  const system =
    "Eres evaluador curricular de la Nueva Escuela Mexicana. No crees, reescribas ni corrijas PDA. " +
    "La problemática es el criterio principal y el contexto solo valora aplicabilidad. " +
    "Recibes candidatos oficiales como tuplas [i, grado, c, pda] (c referencia CONTENIDOS). " +
    "En scores devuelve EXACTAMENTE una entrada {i, p} en orden consecutivo para cada índice 1..N sin duplicados ni omisiones (p entero 0..100). " +
    "En details incluye ÚNICAMENTE candidatos con p >= 45 (o el mejor candidato del grado si ninguno alcanza 45). " +
    "No repitas la misma explicación entre campos: j=síntesis curricular breve del aporte del PDA; rp=vínculo concreto con la problemática (distinto de j); rc=aplicabilidad real al contexto escolar/multigrado o cadena vacía si no aporta matiz adicional. " +
    "Responde solo en JSON conforme al esquema.";
  const prompt =
    `PROBLEMÁTICA:\n${problem}\nCONTEXTO:\n${context}\nINTERESES:\n${interests || "No especificados"}\n` +
    `TIEMPO:\n${sessions} sesiones de ${minutes} minutos.\n` +
    `TOTAL_CANDIDATOS: ${compact.items.length}\n` +
    `CONTENIDOS:\n${JSON.stringify(compact.contents)}\n` +
    `CANDIDATOS [i,grado,c,pda]:\n${JSON.stringify(compact.items)}`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      maxOutputTokens: EVALUATOR_MAX_OUTPUT_TOKENS,
      responseFormat: {
        text: {
          mimeType: "APPLICATION_JSON",
          schema: EVALUATION_SCHEMA,
        },
      },
    },
  });
  return body;
}

export function extractEvaluatorUsage(raw, latencyMs) {
  const counts = raw?.usageMetadata ?? {};
  const metric = (k) => (Number.isSafeInteger(counts[k]) ? counts[k] : null);
  const prompt_tokens = metric("promptTokenCount");
  const output_tokens = metric("candidatesTokenCount");
  const thoughts_tokens = metric("thoughtsTokenCount");
  const total_tokens = metric("totalTokenCount");
  const reported = prompt_tokens !== null || output_tokens !== null || thoughts_tokens !== null || total_tokens !== null;
  return {
    prompt_tokens,
    output_tokens,
    thoughts_tokens,
    total_tokens,
    latency_ms: Number.isFinite(latencyMs) ? Math.round(latencyMs) : null,
    usage_status: reported ? "REPORTED" : "UNKNOWN",
  };
}

function buildCoverageByGrade(candidates, byId, notPertinentIds) {
  const byGrade = {};
  if (!Array.isArray(candidates) || !candidates.length) return byGrade;
  for (const c of candidates) {
    const g = String(c.grade);
    byGrade[g] ??= {
      total: 0,
      scored: 0,
      pertinent: 0,
      recommended: 0,
      explicitly_not_pertinent: 0,
      omitted: 0,
      coverage_pct: 0,
    };
    const slot = byGrade[g];
    slot.total++;
    const ev = byId.get(c.pda_id);
    if (ev) {
      slot.scored++;
      slot.pertinent++;
      if (ev.recommended) slot.recommended++;
    } else if (notPertinentIds.has(c.pda_id)) {
      slot.scored++;
      slot.explicitly_not_pertinent++;
    } else {
      slot.omitted++;
    }
  }
  for (const slot of Object.values(byGrade)) {
    slot.coverage_pct = slot.total ? Math.round((slot.scored / slot.total) * 1000) / 10 : 100;
  }
  return byGrade;
}

/**
 * @param {any} raw
 * @param {Set<string>} allowedIds
 * @param {Map<number,string> | null} indexToPdaId
 * @param {Array<{pda_id:string,grade:number}> | null} candidates
 * @returns {{ok:false,code:string,status:number,reason?:string,coverage?:object,finish_reason?:string|null}
 *  | {ok:true,byId:Map<string,any>,notPertinentScores:Map<string,number>,notPertinentIds:Set<string>,omittedIds:Set<string>,coverage:object,finishReason:string|null,compactMode:boolean}}
 */
export function parseEvaluatorResponse(
  raw,
  allowedIds,
  indexToPdaId = null,
  candidates = null,
) {
  const finishReason = raw?.candidates?.[0]?.finishReason ?? null;
  if (finishReason && finishReason !== "STOP") {
    return {
      ok: false,
      code: "GEMINI_INCOMPLETE_EVALUATION",
      reason: "TRUNCATED_OUTPUT",
      status: 502,
      finish_reason: String(finishReason),
    };
  }
  const parts = raw?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts)
    ? parts.filter((p) => !p?.thought).map((p) => p?.text || "").join("")
    : "";
  let parsed;
  try {
    let cleaned = text.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```json\s*/i, "").replace(/^```\s*/, "")
        .replace(/```\s*$/, "").trim();
    }
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    parsed = JSON.parse(
      first >= 0 && last > first ? cleaned.slice(first, last + 1) : cleaned,
    );
  } catch {
    return { ok: false, code: "GEMINI_BAD_JSON", reason: "JSON_PARSE_FAILED", status: 502, finish_reason: finishReason };
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, code: "GEMINI_BAD_SHAPE", reason: "EMPTY_OBJECT", status: 502, finish_reason: finishReason };
  }

  // Option A primary format: consecutive scores[{i,p}] + details[{i,r,j,rp,rc}].
  if (Array.isArray(parsed.scores)) {
    if (!Array.isArray(parsed.details) || !(indexToPdaId instanceof Map)) {
      return { ok: false, code: "GEMINI_BAD_SHAPE", reason: "MISSING_DETAILS_OR_INDEX_MAP", status: 502, finish_reason: finishReason };
    }
    const scoresById = new Map();
    let invalidScoresCount = 0;
    let duplicateIndicesCount = 0;
    for (const entry of parsed.scores) {
      if (!entry || typeof entry !== "object") {
        invalidScoresCount++;
        continue;
      }
      if (!Number.isSafeInteger(entry.i) || !Number.isInteger(entry.p) || entry.p < 0 || entry.p > 100) {
        invalidScoresCount++;
        continue;
      }
      const pdaId = indexToPdaId.get(entry.i);
      if (!pdaId || !allowedIds.has(pdaId)) continue;
      if (scoresById.has(pdaId)) {
        duplicateIndicesCount++;
        continue;
      }
      scoresById.set(pdaId, entry.p);
    }

    const detailsById = new Map();
    let duplicateDetailsCount = 0;
    for (const d of parsed.details) {
      if (!d || typeof d !== "object" || !Number.isSafeInteger(d.i)) continue;
      const pdaId = indexToPdaId.get(d.i);
      if (!pdaId || !allowedIds.has(pdaId)) continue;
      if (detailsById.has(pdaId)) {
        duplicateDetailsCount++;
        continue;
      }
      detailsById.set(pdaId, d);
    }

    const byId = new Map();
    const notPertinentScores = new Map();
    const notPertinentIds = new Set();
    const omittedIds = new Set();

    for (const id of allowedIds) {
      const hasScore = scoresById.has(id);
      const detail = detailsById.get(id);
      if (!hasScore) {
        omittedIds.add(id);
        continue;
      }
      const pct = scoresById.get(id);
      if (pct >= EVALUATOR_MIN_PERTINENCE_TO_REPORT || detail) {
        byId.set(id, {
          pda_id: id,
          pertinence: pct,
          level: levelFromPertinence(pct),
          recommended: detail ? Boolean(detail.r) : pct >= 70,
          relation_problem: String(detail?.rp ?? ""),
          relation_context: String(detail?.rc ?? ""),
          multigrade_viability: "",
          justification: String(detail?.j ?? "Pertinente según evaluación semántica; revisar detalle."),
        });
      } else {
        notPertinentScores.set(id, pct);
        notPertinentIds.add(id);
      }
    }

    const byGrade = buildCoverageByGrade(candidates, byId, notPertinentIds);
    const coverage = {
      mode: "SEQUENTIAL_SCORES_V4A",
      finish_reason: finishReason,
      total_candidates: allowedIds.size,
      scored_count: scoresById.size,
      evaluated_pertinent: byId.size,
      explicitly_not_pertinent: notPertinentIds.size,
      omitted_count: omittedIds.size,
      duplicate_indices_count: duplicateIndicesCount,
      duplicate_details_count: duplicateDetailsCount,
      invalid_scores_count: invalidScoresCount,
      ...(Object.keys(byGrade).length ? { by_grade: byGrade } : {}),
    };

    if (invalidScoresCount > 0) {
      return { ok: false, code: "GEMINI_BAD_SHAPE", reason: "INVALID_SCORE", status: 502, finish_reason: finishReason, coverage };
    }
    if (duplicateIndicesCount > 0) {
      return { ok: false, code: "GEMINI_BAD_SHAPE", reason: "DUPLICATE_INDEX", status: 502, finish_reason: finishReason, coverage };
    }
    if (duplicateDetailsCount > 0) {
      return { ok: false, code: "GEMINI_BAD_SHAPE", reason: "DUPLICATE_DETAIL_INDEX", status: 502, finish_reason: finishReason, coverage };
    }
    const gradeFailed = Object.values(byGrade).some(
      (slot) => slot.total > 0 && (slot.coverage_pct < EVALUATOR_MIN_GRADE_COVERAGE_PCT || slot.scored === 0),
    );
    if (omittedIds.size > EVALUATOR_MAX_OMITTED_TOLERANCE || gradeFailed) {
      return { ok: false, code: "GEMINI_INCOMPLETE_EVALUATION", reason: "PARTIAL_COVERAGE", status: 502, finish_reason: finishReason, coverage };
    }

    return { ok: true, byId, notPertinentScores, notPertinentIds, omittedIds, coverage, finishReason, compactMode: true };
  }

  // Legacy V3 compatibility: evaluations[{pda_id, pertinence, level, ...}].
  if (!Array.isArray(parsed.evaluations)) {
    return { ok: false, code: "GEMINI_BAD_SHAPE", reason: "MISSING_SCORES_OR_EVALUATIONS", status: 502, finish_reason: finishReason };
  }
  const byId = new Map();
  for (const ev of parsed.evaluations) {
    if (!ev || typeof ev !== "object" || typeof ev.pda_id !== "string" || !allowedIds.has(ev.pda_id)) continue;
    const pct = Math.max(0, Math.min(100, Math.round(Number(ev.pertinence) || 0)));
    byId.set(ev.pda_id, {
      pda_id: ev.pda_id,
      pertinence: pct,
      level: ev.level ? String(ev.level) : levelFromPertinence(pct),
      recommended: Boolean(ev.recommended),
      relation_problem: String(ev.relation_problem ?? ""),
      relation_context: String(ev.relation_context ?? ""),
      multigrade_viability: String(ev.multigrade_viability ?? ""),
      justification: String(ev.justification ?? ""),
    });
  }
  const notPertinentIds = new Set();
  const notPertinentScores = new Map();
  const omittedIds = new Set();
  for (const id of allowedIds) {
    if (!byId.has(id)) omittedIds.add(id);
  }
  const byGrade = buildCoverageByGrade(candidates, byId, notPertinentIds);
  const coverage = {
    mode: "LEGACY_V3",
    finish_reason: finishReason,
    total_candidates: allowedIds.size,
    scored_count: byId.size,
    evaluated_pertinent: byId.size,
    explicitly_not_pertinent: 0,
    omitted_count: omittedIds.size,
    duplicate_indices_count: 0,
    duplicate_details_count: 0,
    invalid_scores_count: 0,
    ...(Object.keys(byGrade).length ? { by_grade: byGrade } : {}),
  };
  return { ok: true, byId, notPertinentScores, notPertinentIds, omittedIds, coverage, finishReason, compactMode: false };
}

function normCacheText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function buildCatalogFingerprint(candidates) {
  const rows = (Array.isArray(candidates) ? candidates : [])
    .map((c) => [
      String(c.pda_id ?? "").trim(),
      Number(c.grade) || 0,
      String(c.field ?? "").trim(),
      String(c.content_official ?? "").trim(),
      String(c.pda_official ?? "").trim(),
    ])
    .sort((a, b) => a[0].localeCompare(b[0]));
  return sha256Hex(JSON.stringify(rows));
}

export async function buildEvaluatorCacheKey({
  userId,
  grades,
  problem,
  context,
  interests,
  sessions,
  minutes,
  candidates,
  linkedProjectsFingerprint = "",
  evaluatorVersion = EVALUATOR_ENGINE_VERSION,
  model = EVALUATOR_MODEL,
}) {
  const userScope = String(userId ?? "").trim();
  if (!userScope) throw new Error("CACHE_USER_SCOPE_REQUIRED");
  const normalizedGrades = [...new Set((Array.isArray(grades) ? grades : []).map(Number).filter((g) => g >= 1 && g <= 6))].sort((a, b) => a - b);
  const catalogFingerprint = await buildCatalogFingerprint(candidates);
  const payload = {
    cache_schema: EVALUATOR_CACHE_SCHEMA,
    evaluator_version: String(evaluatorVersion),
    model: String(model),
    rpc: "evaluate_pda_relevance_lab_v5",
    user_scope: await sha256Hex(userScope),
    grades: normalizedGrades,
    problem: normCacheText(problem),
    context: normCacheText(context),
    interests: normCacheText(interests),
    sessions: Number(sessions) || 0,
    minutes: Number(minutes) || 0,
    catalog_fingerprint: catalogFingerprint,
    linked_projects_fingerprint: String(linkedProjectsFingerprint ?? ""),
  };
  return {
    cache_key: await sha256Hex(JSON.stringify(payload)),
    catalog_fingerprint: catalogFingerprint,
    cache_schema: EVALUATOR_CACHE_SCHEMA,
    evaluator_version: payload.evaluator_version,
  };
}
