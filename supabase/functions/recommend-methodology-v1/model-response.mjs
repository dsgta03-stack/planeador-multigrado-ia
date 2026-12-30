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
  return {
    prompt_tokens: metric("promptTokenCount"),
    output_tokens: metric("candidatesTokenCount"),
    total_tokens: metric("totalTokenCount"),
    latency_ms: Number.isFinite(latencyMs) ? Math.round(latencyMs) : null,
  };
}

export function parseModelRecommendation(raw, methodIds) {
  const parts=raw?.candidates?.[0]?.content?.parts;
  if(!Array.isArray(parts))throw new Error("GEMINI_EMPTY");
  const txt=parts.filter(p=>p&&p.thought!==true&&typeof p.text==="string").map(p=>p.text).join("").trim();
  if(!txt)throw new Error("GEMINI_EMPTY");
  let parsed;
  try {parsed=JSON.parse(txt)} catch {throw new Error("GEMINI_BAD_JSON")}
  return validateRecommendation(parsed,methodIds);
}
