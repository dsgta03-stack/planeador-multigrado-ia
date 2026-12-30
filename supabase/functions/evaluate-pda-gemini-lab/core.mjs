export const EVALUATOR_MODEL = "gemini-3.5-flash-lite";
export const EVALUATOR_ENGINE_VERSION = "GEMINI-PDA-LAB-V4-COMPACT";
export const EVALUATOR_CACHE_SCHEMA = "PDA_EVAL_CACHE_V1";
export const EVALUATOR_MIN_PERTINENCE_TO_REPORT = 45;
export const EVALUATOR_MAX_OMITTED_TOLERANCE = 5;
export const EVALUATOR_MIN_GRADE_COVERAGE_PCT = 90;
export const EVALUATOR_MAX_OUTPUT_TOKENS = 8192;

export const EVALUATION_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["evaluations", "not_pertinent_indices", "evaluated_count"],
  properties: {
    evaluations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["i", "p", "r", "j", "rp", "rc"],
        properties: {
          i: { type: "integer" },
          p: { type: "integer" },
          r: { type: "boolean" },
          j: { type: "string" },
          rp: { type: "string" },
          rc: { type: "string" },
        },
      },
    },
    not_pertinent_indices: {
      type: "array",
      items: { type: "integer" },
    },
    evaluated_count: { type: "integer" },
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
    "Evalúa todos los candidatos oficiales recibidos como tuplas [i, grado, c, pda] (c referencia CONTENIDOS). " +
    "Todo índice 1..N debe aparecer exactamente una vez: en evaluations si p >= 45 (o si es el mejor del grado), " +
    "o en not_pertinent_indices si fue evaluado como No pertinente (p < 45). " +
    "Reporta evaluated_count igual al total de candidatos recibidos. " +
    "Usa el entero i exacto. Campos breves (máx. 1 frase): j=justificación, rp=relación con problemática, rc=uso del contexto (o vacío). " +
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
  const total_tokens = metric("totalTokenCount");
  const reported = prompt_tokens !== null || output_tokens !== null || total_tokens !== null;
  return {
    prompt_tokens,
    output_tokens,
    total_tokens,
    latency_ms: Number.isFinite(latencyMs) ? Math.round(latencyMs) : null,
    usage_status: reported ? "REPORTED" : "UNKNOWN",
  };
}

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
    return { ok: false, code: "GEMINI_BAD_JSON", status: 502 };
  }
  if (!parsed || !Array.isArray(parsed.evaluations)) {
    return { ok: false, code: "GEMINI_BAD_SHAPE", status: 502 };
  }
  const byId = new Map();
  let usedCompactIndex = false;
  for (const ev of parsed.evaluations) {
    if (!ev || typeof ev !== "object") continue;
    // Support compact V4 shape {i,p,r,j,rp,rc} and legacy V3 shape {pda_id,pertinence,...}.
    let pdaId = null;
    if (Number.isSafeInteger(ev.i) && indexToPdaId instanceof Map) {
      usedCompactIndex = true;
      pdaId = indexToPdaId.get(ev.i) ?? null;
    } else if (typeof ev.pda_id === "string") {
      pdaId = ev.pda_id;
    }
    if (!pdaId || !allowedIds.has(pdaId)) continue;
    const rawPct = ev.p !== undefined ? ev.p : ev.pertinence;
    const pct = Math.max(0, Math.min(100, Math.round(Number(rawPct) || 0)));
    const recommended = ev.r !== undefined ? Boolean(ev.r) : Boolean(ev.recommended);
    const justification = String(ev.j !== undefined ? ev.j : (ev.justification ?? ""));
    const relation_problem = String(ev.rp !== undefined ? ev.rp : (ev.relation_problem ?? ""));
    const relation_context = String(ev.rc !== undefined ? ev.rc : (ev.relation_context ?? ""));
    const level = ev.level ? String(ev.level) : levelFromPertinence(pct);
    const multigrade_viability = String(ev.multigrade_viability ?? "");
    byId.set(pdaId, {
      pda_id: pdaId,
      pertinence: pct,
      level,
      recommended,
      relation_problem,
      relation_context,
      multigrade_viability,
      justification,
    });
  }

  const hasNotPertinentArray = Array.isArray(parsed.not_pertinent_indices);
  const compactMode = hasNotPertinentArray || usedCompactIndex;
  const notPertinentIds = new Set();
  let overlapCount = 0;
  if (hasNotPertinentArray && indexToPdaId instanceof Map) {
    for (const idx of parsed.not_pertinent_indices) {
      if (!Number.isSafeInteger(idx)) continue;
      const pdaId = indexToPdaId.get(idx);
      if (!pdaId || !allowedIds.has(pdaId)) continue;
      if (byId.has(pdaId)) {
        overlapCount++;
        continue;
      }
      notPertinentIds.add(pdaId);
    }
  }

  const omittedIds = new Set();
  for (const id of allowedIds) {
    if (!byId.has(id) && !notPertinentIds.has(id)) omittedIds.add(id);
  }

  const byGrade = {};
  if (Array.isArray(candidates) && candidates.length) {
    for (const c of candidates) {
      const g = String(c.grade);
      byGrade[g] ??= {
        total: 0,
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
        slot.pertinent++;
        if (ev.recommended) slot.recommended++;
      } else if (notPertinentIds.has(c.pda_id)) {
        slot.explicitly_not_pertinent++;
      } else {
        slot.omitted++;
      }
    }
    for (const slot of Object.values(byGrade)) {
      const accounted = slot.pertinent + slot.explicitly_not_pertinent;
      slot.coverage_pct = slot.total ? Math.round((accounted / slot.total) * 1000) / 10 : 100;
    }
  }

  const coverage = {
    mode: compactMode ? "COMPACT_PARTITION_V4" : "LEGACY_V3",
    finish_reason: finishReason,
    total_candidates: allowedIds.size,
    reported_evaluated_count: Number.isSafeInteger(parsed.evaluated_count) ? parsed.evaluated_count : null,
    evaluated_pertinent: byId.size,
    explicitly_not_pertinent: notPertinentIds.size,
    omitted_count: omittedIds.size,
    overlap_count: overlapCount,
    ...(Object.keys(byGrade).length ? { by_grade: byGrade } : {}),
  };

  if (compactMode) {
    const gradeFailed = Object.values(byGrade).some(
      (slot) => slot.total > 0 && (slot.coverage_pct < EVALUATOR_MIN_GRADE_COVERAGE_PCT || slot.pertinent + slot.explicitly_not_pertinent === 0),
    );
    if (omittedIds.size > EVALUATOR_MAX_OMITTED_TOLERANCE || gradeFailed) {
      return {
        ok: false,
        code: "GEMINI_INCOMPLETE_EVALUATION",
        status: 502,
        coverage,
      };
    }
  }

  return { ok: true, byId, notPertinentIds, omittedIds, coverage, compactMode };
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
