import test from "node:test";
import assert from "node:assert/strict";
import { deterministic, METHODS } from "../supabase/functions/recommend-methodology-v1/methodology-core.mjs";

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
