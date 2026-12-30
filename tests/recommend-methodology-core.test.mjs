import test from "node:test";
import assert from "node:assert/strict";
import { deterministic, METHODS } from "../supabase/functions/recommend-methodology-v1/methodology-core.mjs";
import { extractRecommendationUsage } from "../supabase/functions/recommend-methodology-v1/model-response.mjs";

test("extractRecommendationUsage extracts token counts and latency safely", () => {
  assert.deepEqual(
    extractRecommendationUsage({ usageMetadata: { promptTokenCount: 250, candidatesTokenCount: 120, totalTokenCount: 370 } }, 1420.4),
    { prompt_tokens: 250, output_tokens: 120, total_tokens: 370, latency_ms: 1420 },
  );
  assert.deepEqual(
    extractRecommendationUsage({}, null),
    { prompt_tokens: null, output_tokens: null, total_tokens: null, latency_ms: null },
  );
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
