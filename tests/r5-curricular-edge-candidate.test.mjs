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
    if (fn !== "recommend-methodology-v1") assert.match(entry,/evaluate_pda_relevance_lab_v4|from\("pda"\)/);
    assert.match(entry,/npm:@supabase\/supabase-js@2\.57\.4/);
  }
});
