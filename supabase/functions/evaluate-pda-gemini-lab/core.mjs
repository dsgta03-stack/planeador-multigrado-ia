export const EVALUATOR_MODEL = "gemini-3.5-flash-lite";
export const EVALUATOR_MAX_OUTPUT_TOKENS = 16384;

export const EVALUATION_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["evaluations"],
  properties: {
    evaluations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "pda_id",
          "pertinence",
          "level",
          "recommended",
          "relation_problem",
          "relation_context",
          "multigrade_viability",
          "justification",
        ],
        properties: {
          pda_id: { type: "string" },
          pertinence: { type: "integer" },
          level: {
            type: "string",
            enum: ["Alta", "Media", "Baja", "No pertinente"],
          },
          recommended: { type: "boolean" },
          relation_problem: { type: "string" },
          relation_context: { type: "string" },
          multigrade_viability: { type: "string" },
          justification: { type: "string" },
        },
      },
    },
  },
});

export function compactCandidatesForPrompt(candidates) {
  const contents = [];
  const contentIndex = new Map();
  const items = (Array.isArray(candidates) ? candidates : []).map((c) => {
    const officialContent = String(c.content_official ?? "").trim();
    let idx = contentIndex.get(officialContent);
    if (idx === undefined) {
      idx = contents.length;
      contentIndex.set(officialContent, idx);
      contents.push(officialContent);
    }
    const item = {
      pda_id: c.pda_id,
      g: c.grade,
      f: c.field,
      c: idx,
      pda: c.pda_official,
    };
    if (c.semantic_domains != null && String(c.semantic_domains).trim() !== "") {
      item.dom = c.semantic_domains;
    }
    const lex = Number(c.lexical_absolute_relevance || 0);
    if (Number.isFinite(lex) && lex > 0) {
      item.lex = Math.round(lex * 100) / 100;
    }
    return item;
  });
  return { contents, items };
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
    "Eres un evaluador curricular de la Nueva Escuela Mexicana. No crees, reescribas ni corrijas PDA. " +
    "Evalúa únicamente candidatos oficiales recibidos. La problemática es el criterio principal y el contexto solo valora aplicabilidad. " +
    "Conserva literalmente cada pda_id. Responde exclusivamente en JSON conforme al esquema indicado. " +
    "Sé conciso: una frase breve por campo explicativo y descripciones muy breves para candidatos 'No pertinente'.";
  const prompt =
    `PROBLEMÁTICA:\n${problem}\nCONTEXTO:\n${context}\nINTERESES:\n${interests || "No especificados"}\n` +
    `TIEMPO:\n${sessions} sesiones de ${minutes} minutos.\n` +
    `CONTENIDOS_OFICIALES (referenciados por índice c):\n${JSON.stringify(compact.contents)}\n` +
    `CANDIDATOS_OFICIALES:\n${JSON.stringify(compact.items)}\n` +
    "Devuelve exactamente una evaluación por cada candidato recibido.";
  return JSON.stringify({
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
}

export function extractEvaluatorUsage(raw, latencyMs) {
  const counts = raw?.usageMetadata ?? {};
  const metric = (k) => (Number.isSafeInteger(counts[k]) ? counts[k] : null);
  return {
    prompt_tokens: metric("promptTokenCount"),
    output_tokens: metric("candidatesTokenCount"),
    total_tokens: metric("totalTokenCount"),
    latency_ms: Number.isFinite(latencyMs) ? Math.round(latencyMs) : null,
  };
}

export function parseEvaluatorResponse(raw, allowedIds) {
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
  for (const ev of parsed.evaluations) {
    if (!ev || typeof ev !== "object" || !allowedIds.has(ev.pda_id)) continue;
    const pct = Math.max(0, Math.min(100, Number(ev.pertinence) || 0));
    byId.set(ev.pda_id, { ...ev, pertinence: pct });
  }
  return { ok: true, byId };
}
