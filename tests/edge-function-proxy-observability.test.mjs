import test from "node:test";
import assert from "node:assert/strict";
import { createEdgeFunctionProxy } from "../lib/consolidation-r1/edge-function-proxy.mjs";
import { DOCX_EXPORT_UI } from "../lib/v0124/docx-export-ui.mjs";
import { authInjection } from "../lib/consolidation-r1/ui/auth-ui.mjs";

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

test("proxy propagates degraded_reason and UNKNOWN usage_status without turning null tokens into zero", async () => {
  const { result } = await invoke(new Response(JSON.stringify({
    recommended_id: "abp",
    model: "deterministic-methodology-recommender-v1",
    degraded: true,
    degraded_reason: "GEMINI_BAD_JSON",
    usage: { prompt_tokens: null, output_tokens: null, total_tokens: null, latency_ms: 1840, usage_status: "UNKNOWN" },
  }), { status: 200 }), "/api/methodology-recommendation");
  assert.equal(result.status, 200);
  assert.equal(result.headers["x-multiplan-degraded-reason"], "GEMINI_BAD_JSON");
  assert.equal(result.headers["x-multiplan-usage-status"], "UNKNOWN");
  assert.equal(result.headers["x-multiplan-usage-latency-ms"], "1840");
  assert.equal(result.headers["x-multiplan-usage-prompt-tokens"], undefined);
  assert.equal(result.headers["x-multiplan-usage-total-tokens"], undefined);
});

test("floating DOCX button sits cleanly above #mpUserBadge with no vertical overlap", () => {
  const authHtml = authInjection();
  const badgeMatch = authHtml.match(/#mpUserBadge\{[^}]*bottom:(\d+)px[^}]*z-index:(\d+)/);
  const fabMatch = DOCX_EXPORT_UI.match(/#mpDocxFab\{[^}]*bottom:(\d+)px[^}]*z-index:(\d+)/);
  const mediaStart = DOCX_EXPORT_UI.indexOf("@media(max-width:760px){");
  const mediaSlice = mediaStart >= 0 ? DOCX_EXPORT_UI.slice(mediaStart) : "";
  const fabMobileMatch = mediaSlice.match(/#mpDocxFab\{[^}]*bottom:(\d+)px/);
  assert.ok(badgeMatch && fabMatch && fabMobileMatch);
  const badgeBottom = Number(badgeMatch[1]);
  const fabBottom = Number(fabMatch[1]);
  const fabMobileBottom = Number(fabMobileMatch[1]);
  assert.ok(fabBottom - badgeBottom >= 56, `Expected >=56px vertical clearance, got ${fabBottom - badgeBottom}px`);
  assert.ok(fabMobileBottom - badgeBottom >= 52, `Expected >=52px mobile clearance, got ${fabMobileBottom - badgeBottom}px`);
  assert.ok(Number(fabMatch[2]) < Number(badgeMatch[2]));
});

test("proxy preserves safe usage, thoughts_tokens, finish_reason and evaluation_coverage on 502 error responses without leaking raw text", async () => {
  const { result } = await invoke(new Response(JSON.stringify({
    code: "GEMINI_INCOMPLETE_EVALUATION",
    reason: "TRUNCATED_OUTPUT",
    finish_reason: "MAX_TOKENS",
    message: "SECRET_RAW_PROVIDER_BODY",
    usage: { prompt_tokens: 9100, output_tokens: 8192, thoughts_tokens: 250, total_tokens: 17542, latency_ms: 38100, usage_status: "REPORTED" },
    evaluationCoverage: { mode: "SEQUENTIAL_SCORES_V4A", finish_reason: "STOP", total_candidates: 120, scored_count: 112, omitted_count: 8, by_grade: { "6": { total: 20, scored: 12, coverage_pct: 60 } } },
  }), { status: 502 }), "/api/retrieve");
  const body = JSON.parse(result.body);
  assert.equal(result.status, 502);
  assert.equal(body.code, "GEMINI_INCOMPLETE_EVALUATION");
  assert.equal(body.reason, "TRUNCATED_OUTPUT");
  assert.equal(body.finish_reason, "MAX_TOKENS");
  assert.equal(body.usage.thoughts_tokens, 250);
  assert.equal(body.usage.total_tokens, 17542);
  assert.equal(body.usage.usage_status, "REPORTED");
  assert.equal(body.evaluation_coverage.omitted_count, 8);
  assert.equal(body.evaluation_coverage.by_grade["6"].coverage_pct, 60);
  assert.equal(result.headers["x-multiplan-finish-reason"], "MAX_TOKENS");
  assert.equal(result.headers["x-multiplan-usage-thoughts-tokens"], "250");
  assert.equal(result.headers["x-multiplan-usage-status"], "REPORTED");
  assert.equal(result.headers["x-multiplan-error-reason"], "TRUNCATED_OUTPUT");
  assert.equal(result.body.includes("SECRET_RAW_PROVIDER_BODY"), false);
});
