import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const candidates = [
  "supabase/functions/evaluate-pda-gemini-lab/index.ts",
  "supabase/functions/generate-teaching-material-lab/index.ts",
  "supabase/functions/recommend-methodology-v1/index.ts",
];

test("all curricular Edge candidates require LAB Auth/RLS and have no service-role bypass", async () => {
  for (const file of candidates) {
    const source = await readFile(file,"utf8");
    assert.match(source,/createCurricularLabAuthContext/);
    assert.doesNotMatch(source,/SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|SUPABASE_SECRET_KEYS/);
    assert.doesNotMatch(source,/Access-Control-Allow-Origin.{0,20}\*/);
    assert.match(source,/GEMINI_/);
    assert.doesNotMatch(source,/details:\s*raw|raw:\s*text|message:\s*String\(e\)/);
  }
});

test("all three deployment entries keep gateway JWT verification enabled and dependencies pinned", async () => {
  const config = await readFile("supabase/config.toml","utf8");
  for (const fn of ["evaluate-pda-gemini-lab","generate-teaching-material-lab","recommend-methodology-v1"]) {
    assert.match(config,new RegExp(`\\[functions\\.${fn.replaceAll("-","\\-")}\\]\\s+verify_jwt = true`));
    const deno = JSON.parse(await readFile(`supabase/functions/${fn}/deno.json`,"utf8"));
    assert.equal(deno.lock,"./deno.lock");
    const entry = await readFile(`supabase/functions/${fn}/index.ts`,"utf8");
    if (fn === "evaluate-pda-gemini-lab") assert.match(entry,/evaluate_pda_relevance_lab_v5/);
    if (fn === "generate-teaching-material-lab") assert.match(entry,/from\("pda"\)/);
    assert.match(entry,/npm:@supabase\/supabase-js@2\.57\.4/);
  }
});

test("curricular runtime guards missing Gemini secret after user authentication and keeps RLS-bound reads", async () => {
  const methodology = await readFile("supabase/functions/recommend-methodology-v1/index.ts", "utf8");
  const material = await readFile("supabase/functions/generate-teaching-material-lab/index.ts", "utf8");
  const evaluator = await readFile("supabase/functions/evaluate-pda-gemini-lab/index.ts", "utf8");
  for (const source of [methodology, material, evaluator]) {
    assert.match(source,/createCurricularLabAuthContext/);
    assert.match(source,/MISSING_GEMINI_SECRET/);
    assert.doesNotMatch(source,/service_role|SUPABASE_SERVICE_ROLE_KEY/i);
  }
  assert.ok(methodology.indexOf("if (!authContext.ok)") < methodology.indexOf("if (!GEMINI)"));
  assert.ok(material.indexOf("if (!authContext.ok)") < material.indexOf("if (!GEMINI_KEY)"));
  assert.ok(evaluator.indexOf("if (!authContext.ok)") < evaluator.indexOf("if (!GEMINI_KEY)"));
  assert.match(material,/db\.from\("pda"\)\.select/);
  assert.match(evaluator,/CURRICULAR_SEARCH_RPC_FAILED/);
  assert.match(evaluator,/CURRICULAR_PROJECTS_RPC_FAILED/);
});

test("methodology and material Edge contracts match the existing UI payloads", async () => {
  const methodologyUi = await readFile("lib/consolidation-r1/ui/methodology-recommendation-ui.mjs", "utf8");
  const materialUi = await readFile("lib/consolidation-r1/ui/v084c-ui.mjs", "utf8");
  const methodology = await readFile("supabase/functions/recommend-methodology-v1/index.ts", "utf8");
  const material = await readFile("supabase/functions/generate-teaching-material-lab/index.ts", "utf8");
  assert.match(methodologyUi,/fetch\('\/api\/methodology-recommendation'/);
  for (const field of ["grados", "contexto", "situacion_problema", "sesiones", "minutos", "recursos"]) {
    assert.match(methodologyUi,new RegExp(`\\b${field}\\s*:`));
  }
  // The existing UI uses object shorthand (`pdas`) for this payload field.
  assert.match(methodologyUi,/\bpdas\s*,/);
  assert.match(methodology,/pdas:\s*Array\.isArray\(body\.pdas\)/);
  for (const field of ["recommended_id", "reason", "evidence", "ranking", "teacher_choice_required"]) {
    assert.match(methodology,new RegExp(field));
  }
  assert.match(materialUi,/fetch\('\/api\/material'/);
  for (const field of ["type", "pda_ids", "grades", "problem", "context", "session_context", "requested_suggestion"]) {
    assert.match(materialUi,new RegExp(`(?:\\b${field}\\s*:|\\b${field}\\s*,)`));
    assert.match(material,new RegExp(`body\\.${field}`));
  }
  assert.match(material,/INVALID_PDA_SELECTION/);
});
