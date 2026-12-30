import test from "node:test";
import assert from "node:assert/strict";
import { deterministic, METHODS } from "../supabase/functions/recommend-methodology-v1/methodology-core.mjs";
import {
  extractRecommendationUsage,
  METHODOLOGY_RESPONSE_SCHEMA,
  parseModelRecommendation,
} from "../supabase/functions/recommend-methodology-v1/model-response.mjs";

test("extractRecommendationUsage extracts token counts, thoughts_tokens, latency and honest REPORTED/UNKNOWN status", () => {
  assert.deepEqual(
    extractRecommendationUsage({ usageMetadata: { promptTokenCount: 250, candidatesTokenCount: 120, thoughtsTokenCount: 15, totalTokenCount: 385 } }, 1420.4),
    { prompt_tokens: 250, output_tokens: 120, thoughts_tokens: 15, total_tokens: 385, latency_ms: 1420, usage_status: "REPORTED" },
  );
  assert.deepEqual(
    extractRecommendationUsage({}, null),
    { prompt_tokens: null, output_tokens: null, thoughts_tokens: null, total_tokens: null, latency_ms: null, usage_status: "UNKNOWN" },
  );
});

test("METHODOLOGY_RESPONSE_SCHEMA uses lowercase JSON Schema and parseModelRecommendation handles clean and fenced JSON", () => {
  const ids = METHODS.map(({ id }) => id);
  assert.equal(METHODOLOGY_RESPONSE_SCHEMA.type, "object");
  assert.equal(METHODOLOGY_RESPONSE_SCHEMA.additionalProperties, false);
  assert.deepEqual(METHODOLOGY_RESPONSE_SCHEMA.properties.recommended_id.enum, ids);

  const payload = {
    recommended_id: "aprendizaje_servicio",
    reason: "Conecta el aprendizaje curricular con un servicio escolar.",
    evidence: ["Residuos en el patio"],
    ranking: ids.map((id, idx) => ({ id, score: 85 - idx * 10, reason: "Ajuste " + id })),
  };
  const fenced = {
    candidates: [{ content: { parts: [{ text: "```json\n" + JSON.stringify(payload) + "\n```" }] } }],
  };
  assert.deepEqual(parseModelRecommendation(fenced, ids), payload);
  assert.throws(() => parseModelRecommendation({ candidates: [{ content: { parts: [{ text: '{"recommended_id":"bad"}' }] } }] }, ids), /GEMINI_BAD_SHAPE/);
  assert.throws(() => parseModelRecommendation({ candidates: [{ content: { parts: [{ text: 'not-json' }] } }] }, ids), /GEMINI_BAD_JSON/);
});

test("methodology candidate preserves the four existing options and ranking contract", () => {
  assert.deepEqual(METHODS.map(({ id }) => id), ["abp", "steam", "aprendizaje_servicio", "proyectos_comunitarios"]);
  const result = deterministic({ situacion_problema: "problema causa resolver" });
  assert.equal(result.recommended_id, "abp");
  assert.equal(result.degraded, true);
  assert.equal(result.model, "deterministic-methodology-recommender-v1");
  assert.equal(result.ranking.length, 4);
  assert.deepEqual(new Set(result.ranking.map((row) => row.id)), new Set(METHODS.map((row) => row.id)));
});

test("the existing deterministic alternative can recommend each of the four methods", () => {
  const cases = [
    ["problema causa resolver", "abp"],
    ["experimento medir diseñar ciencia agua", "steam"],
    ["servicio ayudar beneficiar campaña cuidar", "aprendizaje_servicio"],
    ["comunidad barrio participación familias", "proyectos_comunitarios"],
  ];
  for (const [situacion_problema, expected] of cases) {
    assert.equal(deterministic({ situacion_problema }).recommended_id, expected);
  }
});
