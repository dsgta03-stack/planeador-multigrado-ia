import { resolveConsolidatedSupabaseTarget } from './supabase-runtime-target.mjs';
import { randomUUID } from 'node:crypto';
const ROUTES = Object.freeze({
  "/api/retrieve": "evaluate-pda-gemini-lab",
  "/api/material": "generate-teaching-material-lab",
  "/api/methodology-recommendation": "recommend-methodology-v1",
});

const SAFE_CODES = new Set([
  "AUTH_REQUIRED", "AUTHENTICATED_USER_REQUIRED", "ORIGIN_NOT_ALLOWED",
  "METHOD_NOT_ALLOWED", "PROBLEM_REQUIRED", "PDA_SELECTION_REQUIRED",
  "MISSING_GEMINI_SECRET", "GEMINI_API_ERROR", "GEMINI_PROVIDER_ERROR",
  "GEMINI_PROVIDER_TIMEOUT", "GEMINI_PROVIDER_UNAVAILABLE", "GEMINI_BAD_JSON",
  "GEMINI_BAD_SHAPE", "GEMINI_INCOMPLETE_EVALUATION", "GEMINI_LAB_ERROR", "CURRICULAR_SEARCH_RPC_FAILED",
  "CURRICULAR_PROJECTS_RPC_FAILED", "CURRICULAR_CATALOG_READ_FAILED",
  "INVALID_INPUT", "INVALID_TYPE", "INVALID_PDA_SELECTION", "BAD_JSON",
  "MATERIAL_GENERATOR_ERROR", "MISSING_SECRET", "METHODOLOGY_RECOMMENDER_ERROR",
  "UPSTREAM_PROXY_ERROR", "PAYLOAD_TOO_LARGE",
]);
function errorStage(status, code) {
  if (["AUTH_REQUIRED", "AUTHENTICATED_USER_REQUIRED", "ORIGIN_NOT_ALLOWED"].includes(code)) return "auth";
  if (/^(GEMINI|PROVIDER)_/.test(code)) return "provider";
  if (/(^|_)(RPC|DATABASE|CURRICULAR_DATA|CATALOG_READ)(_|$)/.test(code)) return "rpc";
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "gateway";
  return status >= 500 ? "function" : "request";
}

function sanitizedErrorBody(status, fn, requestId, raw) {
  let parsed = null;
  try { parsed = JSON.parse(raw.toString('utf8')); } catch {}
  const candidate = typeof parsed?.code === 'string' ? parsed.code : '';
  const code = SAFE_CODES.has(candidate) ? candidate :
    status === 404 ? 'EDGE_FUNCTION_NOT_FOUND' :
    status === 401 || status === 403 ? 'UPSTREAM_AUTH_REJECTED' : 'UPSTREAM_REQUEST_FAILED';
  return { code, stage: errorStage(status, code), function_name: fn, request_id: requestId };
}

export function createEdgeFunctionProxy({ readBody, bearer, json, fetchImpl=fetch, env=process.env } = {}) {
  if (typeof readBody !== "function" || typeof bearer !== "function" || typeof json !== "function" || typeof fetchImpl !== "function") {
    throw Error("CONSOLIDATED_EDGE_PROXY_HELPERS_REQUIRED");
  }
  const target = resolveConsolidatedSupabaseTarget({ env, fetchImpl });
  return async function edgeFunctionProxy(req, res, pathname) {
    const fn = ROUTES[pathname];
    if (!fn) return false;
    const suppliedRequestId = String(req.headers?.['x-request-id'] || '');
    const requestId = /^[A-Za-z0-9._:-]{1,100}$/.test(suppliedRequestId) ? suppliedRequestId : randomUUID();
    const localError = (status, code, stage) => {
      const body = { code, stage, function_name: fn, request_id: requestId };
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-multiplan-function": fn, "x-multiplan-error-stage": stage, "x-request-id": requestId, "x-multiplan-request-id": requestId });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST") { localError(405, "METHOD_NOT_ALLOWED", "request"); return true; }
    const authorization = bearer(req);
    if (!authorization) { localError(401, "AUTH_REQUIRED", "auth"); return true; }
    try {
      const raw = await readBody(req);
      const response = await target.fetchImpl(target.url + "/functions/v1/" + fn, {
        method: "POST",
        headers: { "content-type": "application/json", authorization, "x-multiplan-request-id": requestId, ...(target.publishableKey ? { apikey: target.publishableKey } : {}) },
        body: raw || "{}",
        signal: AbortSignal.timeout(pathname === "/api/methodology-recommendation" ? 90_000 : 140_000),
      });
      const data = Buffer.from(await response.arrayBuffer());
      const headers = {
        "cache-control": "no-store",
        "x-multiplan-single-app-proxy": fn,
        "x-multiplan-function": fn,
        "x-request-id": response.headers.get('x-request-id') || response.headers.get('sb-request-id') || requestId,
        "x-multiplan-request-id": requestId,
      };
      if (response.ok) {
        headers["content-type"] = response.headers.get("content-type") || "application/json; charset=utf-8";
        try {
          const parsed = JSON.parse(data.toString('utf8'));
          const u = parsed?.usage;
          const degradedReason = typeof parsed?.degraded_reason === 'string' && /^[A-Z0-9_]{1,64}$/.test(parsed.degraded_reason)
            ? parsed.degraded_reason : null;
          if (degradedReason) headers['x-multiplan-degraded-reason'] = degradedReason;
          if (u && typeof u === 'object') {
            for (const [field, hdr] of [
              ['prompt_tokens', 'x-multiplan-usage-prompt-tokens'],
              ['output_tokens', 'x-multiplan-usage-output-tokens'],
              ['total_tokens', 'x-multiplan-usage-total-tokens'],
              ['latency_ms', 'x-multiplan-usage-latency-ms'],
            ]) {
              if (Number.isFinite(u[field])) headers[hdr] = String(Math.round(u[field]));
            }
            const usageStatus = typeof u.usage_status === 'string' && /^(?:REPORTED|UNKNOWN)$/.test(u.usage_status)
              ? u.usage_status : null;
            if (usageStatus) headers['x-multiplan-usage-status'] = usageStatus;
            const evaluationCoverage = parsed?.evaluationCoverage && typeof parsed.evaluationCoverage === 'object'
              ? parsed.evaluationCoverage : null;
            console.info(JSON.stringify({
              event: 'gemini_usage_telemetry',
              route: pathname,
              function_name: fn,
              request_id: requestId,
              model: typeof parsed?.model === 'string' ? parsed.model : null,
              degraded: parsed?.degraded === true,
              ...(degradedReason ? { degraded_reason: degradedReason } : {}),
              ...(evaluationCoverage ? { evaluation_coverage: evaluationCoverage } : {}),
              usage: {
                prompt_tokens: Number.isFinite(u.prompt_tokens) ? Math.round(u.prompt_tokens) : null,
                output_tokens: Number.isFinite(u.output_tokens) ? Math.round(u.output_tokens) : null,
                total_tokens: Number.isFinite(u.total_tokens) ? Math.round(u.total_tokens) : null,
                latency_ms: Number.isFinite(u.latency_ms) ? Math.round(u.latency_ms) : null,
                ...(usageStatus ? { usage_status: usageStatus } : {}),
              },
            }));
          }
        } catch {}
        res.writeHead(response.status, headers);
        res.end(data);
      } else {
        const body = sanitizedErrorBody(response.status, fn, requestId, data);
        headers["content-type"] = "application/json; charset=utf-8";
        headers["x-multiplan-error-stage"] = body.stage;
        res.writeHead(response.status, headers);
        res.end(JSON.stringify(body));
      }
    } catch (error) {
      const tooLarge = String(error?.message || error).includes("PAYLOAD_TOO_LARGE");
      const status = tooLarge ? 413 : 502;
      const body = { code: tooLarge ? "PAYLOAD_TOO_LARGE" : "UPSTREAM_PROXY_ERROR", stage: tooLarge ? "request" : "proxy", function_name: fn, request_id: requestId };
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-multiplan-function": fn, "x-multiplan-error-stage": body.stage, "x-request-id": requestId, "x-multiplan-request-id": requestId });
      res.end(JSON.stringify(body));
    }
    return true;
  };
}
