import test from "node:test";
import assert from "node:assert/strict";
import { createEdgeFunctionProxy } from "../lib/consolidation-r1/edge-function-proxy.mjs";

const labEnv = { MULTIPLAN_AUTH_LAB_ENABLED: "1", SUPABASE_URL: "https://uttzuegoegquowakyfoh.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic" };

async function invoke(upstreamResponse, pathname = "/api/retrieve") {
  let fetchCall;
  const result = { status: 0, headers: {}, body: "" };
  const handler = createEdgeFunctionProxy({
    readBody: async () => "{}",
    bearer: () => "Bearer synthetic-lab-jwt",
    json: (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); },
    env: labEnv,
    fetchImpl: async (url, init) => { fetchCall = { url, init }; return upstreamResponse; },
  });
  const res = { writeHead(status, headers) { result.status = status; result.headers = headers; }, end(body) { result.body = String(body); } };
  await handler({ method: "POST", headers: { "x-request-id": "test-request-42" } }, res, pathname);
  return { result, fetchCall };
}

test("proxy preserves status and identifiers while removing sensitive upstream error text", async () => {
  const secret = "private provider detail and key-like text";
  const { result, fetchCall } = await invoke(new Response(JSON.stringify({ code: "GEMINI_PROVIDER_ERROR", message: secret }), { status: 502 }));
  const body = JSON.parse(result.body);
  assert.equal(result.status, 502);
  assert.equal(body.code, "GEMINI_PROVIDER_ERROR");
  assert.equal(body.stage, "provider");
  assert.equal(body.function_name, "evaluate-pda-gemini-lab");
  assert.equal(body.request_id, "test-request-42");
  assert.equal(result.headers["x-multiplan-error-stage"], "provider");
  assert.equal(result.headers["x-multiplan-function"], "evaluate-pda-gemini-lab");
  assert.equal(fetchCall.init.headers["x-multiplan-request-id"], "test-request-42");
  assert.equal(result.body.includes(secret), false);
  assert.equal(String(fetchCall.url), "https://uttzuegoegquowakyfoh.supabase.co/functions/v1/evaluate-pda-gemini-lab");
});

test("proxy classifies missing Edge Function as gateway failure without echoing its body", async () => {
  const { result } = await invoke(new Response("Requested function was not found", { status: 404 }), "/api/methodology-recommendation");
  const body = JSON.parse(result.body);
  assert.equal(result.status, 404);
  assert.equal(body.code, "EDGE_FUNCTION_NOT_FOUND");
  assert.equal(body.stage, "gateway");
  assert.equal(body.function_name, "recommend-methodology-v1");
  assert.equal(result.body.includes("Requested function"), false);
});

test("proxy propagates sanitized usage headers on HTTP 200 responses", async () => {
  const { result } = await invoke(new Response(JSON.stringify({
    recommended_id: "aprendizaje_servicio",
    model: "gemini-3.5-flash-lite",
    degraded: false,
    usage: { prompt_tokens: 310, output_tokens: 140, total_tokens: 450, latency_ms: 2150 },
  }), { status: 200 }), "/api/methodology-recommendation");
  assert.equal(result.status, 200);
  assert.equal(result.headers["x-multiplan-usage-prompt-tokens"], "310");
  assert.equal(result.headers["x-multiplan-usage-output-tokens"], "140");
  assert.equal(result.headers["x-multiplan-usage-total-tokens"], "450");
  assert.equal(result.headers["x-multiplan-usage-latency-ms"], "2150");
});
