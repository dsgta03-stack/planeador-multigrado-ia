import test from "node:test";
import assert from "node:assert/strict";
import { createConsolidatedServer } from "../lib/consolidation-r1/server.mjs";

const LAB = "https://uttzuegoegquowakyfoh.supabase.co";
const ORIGINAL = "https://dvcrwzxznuqongutnifn.supabase.co";
const KEY = "sb_publishable_SYNTHETIC_TEST_KEY";
const base = { MULTIPLAN_AUTH_LAB_ENABLED: "1", SUPABASE_URL: LAB, SUPABASE_PUBLISHABLE_KEY: KEY };

async function serve(env, check) {
  let calls = 0;
  const server = createConsolidatedServer({ env, fetchImpl: async () => { calls++; throw Error("UNEXPECTED_UPSTREAM"); } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try { await check(`http://127.0.0.1:${server.address().port}`, () => calls); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test("LAB auth refuses missing LAB URL or publishable key at startup", () => {
  assert.throws(() => createConsolidatedServer({env:{...base,SUPABASE_URL:ORIGINAL}}), /R5_LAB_AUTH_CONFIGURATION_INVALID/);
  assert.throws(() => createConsolidatedServer({env:{...base,SUPABASE_PUBLISHABLE_KEY:""}}), /R5_LAB_AUTH_CONFIGURATION_INVALID/);
});

test("explicit LAB mode injects LAB Auth into HTML and fails closed on original-only APIs", async () => {
  await serve(base, async (origin, calls) => {
    const root=await fetch(origin+"/");
    assert.equal(root.status,200);
    const html=await root.text();
    assert.ok(html.includes(`"url":"${LAB}","key":"${KEY}"`));
    assert.ok(!html.includes(`"url":"${ORIGINAL}","key":`));
    for(const path of ["/api/history","/api/v0125/unified-plan","/api/retrieve","/api/gemini-plan"]){
      const result=await fetch(origin+path,{method:"POST",headers:{authorization:"Bearer SYNTHETIC", "content-type":"application/json"},body:"{}"});
      assert.equal(result.status,503,path);
      assert.equal((await result.json()).code,"R5_LAB_ROUTE_NOT_CONNECTED",path);
    }
    assert.equal(calls(),0);
  });
});

test("default mode keeps original UI unaffected", async () => {
  await serve({SUPABASE_PUBLISHABLE_KEY:"test"},async(origin)=>{
    const html=await (await fetch(origin+"/")).text();
    assert.ok(html.includes(`"url":"${ORIGINAL}","key":`));
  });
});
