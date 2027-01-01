import { directCatalogVersion, withV6BookOptions } from './direct-catalog-v6.mjs';
import { resolveConsolidatedSupabaseTarget } from './supabase-runtime-target.mjs';
import { randomUUID } from 'node:crypto';
const ROUTES = Object.freeze({
  "/api/retrieve": "evaluate-pda-gemini-lab",
  "/api/material": "generate-teaching-material-lab",
  "/api/methodology-recommendation": "recommend-methodology-v1",
});

const SAFE_CODES = new Set([
  "DIRECT_LIMIT_REACHED", "DIRECT_BUDGET_UNAVAILABLE",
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

function sanitizeEvaluationCoverage(cov) {
  if (!cov || typeof cov !== 'object') return null;
  const out = {};
  if (typeof cov.mode === 'string' && /^[A-Z0-9_]{1,40}$/.test(cov.mode)) out.mode = cov.mode;
  if (typeof cov.finish_reason === 'string' && /^[A-Z0-9_]{1,40}$/.test(cov.finish_reason)) out.finish_reason = cov.finish_reason;
  for (const k of [
    'total_candidates', 'scored_count', 'reported_evaluated_count',
    'evaluated_pertinent', 'explicitly_not_pertinent', 'omitted_count',
    'overlap_count', 'duplicate_indices_count', 'invalid_scores_count',
    'duplicate_details_count',
  ]) {
    if (Number.isSafeInteger(cov[k])) out[k] = cov[k];
  }
  if (cov.by_grade && typeof cov.by_grade === 'object') {
    const byGrade = {};
    for (const [g, slot] of Object.entries(cov.by_grade)) {
      if (!/^[1-6]$/.test(g) || !slot || typeof slot !== 'object') continue;
      const cleanSlot = {};
      for (const k of ['total', 'scored', 'pertinent', 'recommended', 'explicitly_not_pertinent', 'omitted']) {
        if (Number.isSafeInteger(slot[k])) cleanSlot[k] = slot[k];
      }
      if (Number.isFinite(slot.coverage_pct)) cleanSlot.coverage_pct = Math.round(slot.coverage_pct * 10) / 10;
      byGrade[g] = cleanSlot;
    }
    if (Object.keys(byGrade).length) out.by_grade = byGrade;
  }
  return Object.keys(out).length ? out : null;
}

function extractSafeTelemetry(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const u = parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : null;
  const numOrNull = (v) => (Number.isFinite(v) ? Math.round(v) : null);
  const usageStatus = u && typeof u.usage_status === 'string' && /^(?:REPORTED|UNKNOWN)$/.test(u.usage_status)
    ? u.usage_status : null;
  const usage = u ? {
    prompt_tokens: numOrNull(u.prompt_tokens),
    output_tokens: numOrNull(u.output_tokens),
    thoughts_tokens: numOrNull(u.thoughts_tokens),
    total_tokens: numOrNull(u.total_tokens),
    latency_ms: numOrNull(u.latency_ms),
    ...(usageStatus ? { usage_status: usageStatus } : {}),
  } : null;
  const finishRaw = parsed.finish_reason ?? parsed.finishReason ?? parsed.evaluationCoverage?.finish_reason ?? null;
  const finish_reason = typeof finishRaw === 'string' && /^[A-Z0-9_]{1,40}$/.test(finishRaw) ? finishRaw : null;
  const degraded_reason = typeof parsed.degraded_reason === 'string' && /^[A-Z0-9_]{1,64}$/.test(parsed.degraded_reason)
    ? parsed.degraded_reason : null;
  const reason = typeof parsed.reason === 'string' && /^[A-Z0-9_]{1,40}$/.test(parsed.reason)
    ? parsed.reason : null;
  const evaluation_coverage = sanitizeEvaluationCoverage(parsed.evaluationCoverage);
  const model = typeof parsed.model === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(parsed.model) ? parsed.model : null;
  return {
    usage,
    usage_status: usageStatus,
    finish_reason,
    degraded_reason,
    reason,
    evaluation_coverage,
    model,
    degraded: parsed.degraded === true,
  };
}

function applyUsageHeaders(headers, tel) {
  if (!tel) return;
  if (tel.degraded_reason) headers['x-multiplan-degraded-reason'] = tel.degraded_reason;
  if (tel.finish_reason) headers['x-multiplan-finish-reason'] = tel.finish_reason;
  if (tel.reason) headers['x-multiplan-error-reason'] = tel.reason;
  if (tel.usage_status) headers['x-multiplan-usage-status'] = tel.usage_status;
  if (tel.usage) {
    for (const [field, hdr] of [
      ['prompt_tokens', 'x-multiplan-usage-prompt-tokens'],
      ['output_tokens', 'x-multiplan-usage-output-tokens'],
      ['thoughts_tokens', 'x-multiplan-usage-thoughts-tokens'],
      ['total_tokens', 'x-multiplan-usage-total-tokens'],
      ['latency_ms', 'x-multiplan-usage-latency-ms'],
    ]) {
      if (Number.isFinite(tel.usage[field])) headers[hdr] = String(tel.usage[field]);
    }
  }
}

function sanitizedErrorBody(status, fn, requestId, raw) {
  let parsed = null;
  try { parsed = JSON.parse(raw.toString('utf8')); } catch {}
  const candidate = typeof parsed?.code === 'string' ? parsed.code : '';
  const code = SAFE_CODES.has(candidate) ? candidate :
    status === 404 ? 'EDGE_FUNCTION_NOT_FOUND' :
    status === 401 || status === 403 ? 'UPSTREAM_AUTH_REJECTED' : 'UPSTREAM_REQUEST_FAILED';
  const tel = extractSafeTelemetry(parsed);
  const body = { code, stage: errorStage(status, code), function_name: fn, request_id: requestId };
  if (tel?.reason) body.reason = tel.reason;
  if (tel?.finish_reason) body.finish_reason = tel.finish_reason;
  if (tel?.usage) body.usage = tel.usage;
  if (tel?.evaluation_coverage) body.evaluation_coverage = tel.evaluation_coverage;
  return { body, tel };
}

export function createEdgeFunctionProxy({ readBody, bearer, json, fetchImpl=fetch, env=process.env } = {}) {
  if (typeof readBody !== "function" || typeof bearer !== "function" || typeof json !== "function" || typeof fetchImpl !== "function") {
    throw Error("CONSOLIDATED_EDGE_PROXY_HELPERS_REQUIRED");
  }
  const target = resolveConsolidatedSupabaseTarget({ env, fetchImpl });
  const catalogV6 = directCatalogVersion(env)==='v6';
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
      let data = Buffer.from(await response.arrayBuffer());
      if(response.ok && catalogV6 && pathname==='/api/retrieve'){
        const parsed=JSON.parse(data.toString('utf8'));
        data=Buffer.from(JSON.stringify(await withV6BookOptions(parsed,target,authorization)));
      }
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
          const tel = extractSafeTelemetry(parsed);
          applyUsageHeaders(headers, tel);
          if (tel?.usage) {
            console.info(JSON.stringify({
              event: 'gemini_usage_telemetry',
              route: pathname,
              function_name: fn,
              request_id: requestId,
              http_status: response.status,
              model: tel.model,
              degraded: tel.degraded,
              ...(tel.degraded_reason ? { degraded_reason: tel.degraded_reason } : {}),
              ...(tel.finish_reason ? { finish_reason: tel.finish_reason } : {}),
              ...(tel.evaluation_coverage ? { evaluation_coverage: tel.evaluation_coverage } : {}),
              usage: tel.usage,
            }));
          }
        } catch {}
        res.writeHead(response.status, headers);
        res.end(data);
      } else {
        const { body, tel } = sanitizedErrorBody(response.status, fn, requestId, data);
        applyUsageHeaders(headers, tel);
        console.info(JSON.stringify({
          event: 'gemini_usage_telemetry',
          route: pathname,
          function_name: fn,
          request_id: requestId,
          http_status: response.status,
          error_code: body.code,
          error_stage: body.stage,
          ...(tel?.reason ? { reason: tel.reason } : {}),
          ...(tel?.finish_reason ? { finish_reason: tel.finish_reason } : {}),
          ...(tel?.evaluation_coverage ? { evaluation_coverage: tel.evaluation_coverage } : {}),
          usage: tel?.usage ?? { prompt_tokens: null, output_tokens: null, thoughts_tokens: null, total_tokens: null, latency_ms: null, usage_status: 'UNKNOWN' },
        }));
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
