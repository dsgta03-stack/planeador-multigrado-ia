export const METHODOLOGY_RESPONSE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["recommended_id", "reason", "evidence", "ranking"],
  properties: {
    recommended_id: {
      type: "string",
      enum: ["abp", "steam", "aprendizaje_servicio", "proyectos_comunitarios"],
    },
    reason: { type: "string" },
    evidence: { type: "array", items: { type: "string" } },
    ranking: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "score", "reason"],
        properties: {
          id: {
            type: "string",
            enum: ["abp", "steam", "aprendizaje_servicio", "proyectos_comunitarios"],
          },
          score: { type: "integer" },
          reason: { type: "string" },
        },
      },
    },
  },
});

export function validateRecommendation(out, methodIds) {
  if(!out||typeof out!=="object"||!methodIds.includes(out.recommended_id)||typeof out.reason!=="string"||!out.reason.trim()||!Array.isArray(out.evidence)||!out.evidence.every(x=>typeof x==="string")||!Array.isArray(out.ranking)||out.ranking.length!==methodIds.length) throw new Error("GEMINI_BAD_SHAPE");
  const seen=new Set();
  for(const item of out.ranking) {
    if(!item||!methodIds.includes(item.id)||seen.has(item.id)||!Number.isInteger(item.score)||item.score<0||item.score>100||typeof item.reason!=="string"||!item.reason.trim())throw new Error("GEMINI_BAD_SHAPE");
    seen.add(item.id);
  }
  return out;
}

export function extractRecommendationUsage(raw, latencyMs) {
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

export function parseModelRecommendation(raw, methodIds) {
  const parts=raw?.candidates?.[0]?.content?.parts;
  if(!Array.isArray(parts))throw new Error("GEMINI_EMPTY");
  let txt=parts.filter(p=>p&&p.thought!==true&&typeof p.text==="string").map(p=>p.text).join("").trim();
  if(!txt)throw new Error("GEMINI_EMPTY");
  if(txt.startsWith("```")) {
    txt=txt.replace(/^```json\s*/i,"").replace(/^```\s*/,"").replace(/```\s*$/,"").trim();
  }
  const first=txt.indexOf("{"),last=txt.lastIndexOf("}");
  const jsonSlice=first>=0&&last>first?txt.slice(first,last+1):txt;
  let parsed;
  try {parsed=JSON.parse(jsonSlice)} catch {throw new Error("GEMINI_BAD_JSON")}
  return validateRecommendation(parsed,methodIds);
}
