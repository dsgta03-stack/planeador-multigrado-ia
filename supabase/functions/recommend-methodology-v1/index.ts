import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {directPilotBudget, DirectPilotError} from "../_shared/direct-pilot-budget.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { deterministic, METHODS } from "./methodology-core.mjs";
import {
  extractRecommendationUsage,
  METHODOLOGY_RESPONSE_SCHEMA,
  parseModelRecommendation,
} from "./model-response.mjs";
import {
  createCurricularLabAuthContext,
  curricularCorsHeaders,
} from "../_shared/curricular-lab-auth.mjs";

const GEMINI = Deno.env.get("Multiplan") || "";
const PRIMARY = "gemini-3.5-flash-lite";
const CORS = curricularCorsHeaders(Deno.env);
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { ...CORS, "content-type": "application/json" },
  });
async function modelCall(model: string, body: any, timeout: number, providerFetch: typeof fetch) {
  const prompt = {
    instruction:
      "Recomienda UNA metodología para una planeación de primaria. Evalúa las cuatro opciones; no elijas por costumbre. La recomendación no sustituye la decisión docente. Usa únicamente los datos proporcionados. Da puntajes 0-100 comparables y una razón pedagógica breve.",
    methods: METHODS,
    contexto: String(body.contexto || ""),
    situacion_problema: String(body.situacion_problema || ""),
    grados: Array.isArray(body.grados) ? body.grados : [],
    sesiones: Number(body.sesiones || 0),
    minutos: Number(body.minutos || 0),
    recursos: String(body.recursos || ""),
    pdas: Array.isArray(body.pdas) ? body.pdas.slice(0, 20) : [],
  };
  const startedAt = Date.now();
  let r: Response;
  try {
    r = await providerFetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": GEMINI },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text:
                "Eres especialista en metodologías de la Nueva Escuela Mexicana y planeación multigrado. Distingue con precisión ABP, indagación STEAM, Aprendizaje Servicio y Proyectos Comunitarios.",
            }],
          },
          contents: [{ role: "user", parts: [{ text: JSON.stringify(prompt) }] }],
          generationConfig: {
            temperature: 0.15,
            maxOutputTokens: 2048,
            responseFormat: {
              text: {
                mimeType: "APPLICATION_JSON",
                schema: METHODOLOGY_RESPONSE_SCHEMA,
              },
            },
          },
        }),
        signal: AbortSignal.timeout(timeout),
      },
    );
  } catch (e) {
    const elapsedMs = Date.now() - startedAt;
    const err = e instanceof Error ? e : new Error("PROVIDER_OR_RESPONSE_FAILURE");
    (err as any).latencyMs = elapsedMs;
    (err as any).usage = {
      prompt_tokens: null,
      output_tokens: null,
      total_tokens: null,
      latency_ms: elapsedMs,
      usage_status: "UNKNOWN",
    };
    throw err;
  }
  const elapsedMs = Date.now() - startedAt;
  if (!r.ok) {
    const err = new Error(`GEMINI_${r.status}`);
    (err as any).latencyMs = elapsedMs;
    (err as any).usage = {
      prompt_tokens: null,
      output_tokens: null,
      total_tokens: null,
      latency_ms: elapsedMs,
      usage_status: "UNKNOWN",
    };
    throw err;
  }
  let raw: unknown;
  try { raw = await r.json(); } catch {
    const err = new Error("GEMINI_BAD_JSON");
    (err as any).latencyMs = elapsedMs;
    (err as any).usage = {
      prompt_tokens: null,
      output_tokens: null,
      total_tokens: null,
      latency_ms: elapsedMs,
      usage_status: "UNKNOWN",
    };
    throw err;
  }
  const usage = extractRecommendationUsage(raw, elapsedMs);
  let out: unknown;
  try {
    out = parseModelRecommendation(raw, METHODS.map((m) => m.id));
  } catch (e) {
    const err = e instanceof Error ? e : new Error("GEMINI_BAD_SHAPE");
    (err as any).latencyMs = elapsedMs;
    (err as any).usage = usage;
    throw err;
  }
  return { out, usage };
}
function clean(
  out: any,
  model: string,
  degraded = false,
  usage: any = null,
  degradedReason: string | null = null,
) {
  const ids = new Set(METHODS.map((m) => m.id));
  const ranking = (Array.isArray(out.ranking) ? out.ranking : []).filter((
    x: any,
  ) => ids.has(x.id)).map((x: any) => ({
    id: x.id,
    label: METHODS.find((m) => m.id === x.id)?.label,
    score: Math.max(0, Math.min(100, Number(x.score) || 0)),
    reason: String(x.reason || METHODS.find((m) => m.id === x.id)?.fit || ""),
  })).sort((a: any, b: any) => b.score - a.score);
  const recommended = ids.has(out.recommended_id)
    ? out.recommended_id
    : (ranking[0]?.id || "abp");
  const normalizedUsage = usage ?? {
    prompt_tokens: null,
    output_tokens: null,
    total_tokens: null,
    latency_ms: null,
    usage_status: "UNKNOWN",
  };
  return {
    recommended_id: recommended,
    recommended_label: METHODS.find((m) => m.id === recommended)?.label,
    reason: String(out.reason || ""),
    evidence: (Array.isArray(out.evidence) ? out.evidence : []).map(String)
      .slice(0, 5),
    ranking,
    teacher_choice_required: true,
    model,
    degraded,
    ...(degradedReason ? { degraded_reason: degradedReason } : {}),
    usage: normalizedUsage,
  };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ code: "METHOD_NOT_ALLOWED" }, 405);
  const authContext = await createCurricularLabAuthContext(req, {
    env: Deno.env,
    createClient,
  });
  if (!authContext.ok) {
    return json({ code: authContext.code }, authContext.status);
  }
  if (!GEMINI) return json({ code: "MISSING_GEMINI_SECRET" }, 503);
  try {
    const body = await req.json();
    if (!String(body.situacion_problema || "").trim()) {
      return json({ code: "PROBLEM_REQUIRED" }, 400);
    }
    if (!Array.isArray(body.pdas) || !body.pdas.length) {
      return json({ code: "PDA_SELECTION_REQUIRED" }, 400);
    }
    let degradedReason = "PROVIDER_OR_RESPONSE_FAILURE";
    let degradedUsage: any = {
      prompt_tokens: null,
      output_tokens: null,
      total_tokens: null,
      latency_ms: null,
      usage_status: "UNKNOWN",
    };
    try {
      const budget = directPilotBudget({ env: Deno.env });
      const providerFetch: typeof fetch = budget.enabled
        ? (url, init = {}) => budget.fetch({ owner: authContext.userId, stage: "methodology" }, fetch, url, init)
        : fetch;
      const result = await modelCall(PRIMARY, body, 30000, providerFetch);
      return json(clean(result.out, PRIMARY, false, result.usage));
    } catch (e) {
      if (e instanceof DirectPilotError) return json({ code: e.code }, e.status);
      // Never log provider response bodies, prompt contents or credentials.
      const message = e instanceof Error ? e.message : "";
      degradedReason = /^GEMINI_(?:[1-5][0-9]{2}|BAD_JSON|BAD_SHAPE|EMPTY)$/.test(message)
        ? message
        : e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
        ? "PROVIDER_TIMEOUT"
        : "PROVIDER_OR_RESPONSE_FAILURE";
      if ((e as any)?.usage && typeof (e as any).usage === "object") {
        degradedUsage = (e as any).usage;
      }
      console.warn(JSON.stringify({
        event: "methodology_degraded",
        model: PRIMARY,
        category: degradedReason,
        usage_status: degradedUsage.usage_status,
      }));
    }
    const d = deterministic(body);
    return json(clean(d, d.model, true, degradedUsage, degradedReason));
  } catch (e) {
    const error = e as Error;
    const message = String(error?.message || "");
    if (/^GEMINI_/.test(message)) return json({ code: "GEMINI_PROVIDER_ERROR" }, 502);
    if (error?.name === "AbortError" || /timed out/i.test(message)) return json({ code: "GEMINI_PROVIDER_TIMEOUT" }, 504);
    if (e instanceof TypeError) return json({ code: "GEMINI_PROVIDER_UNAVAILABLE" }, 502);
    return json({ code: "METHODOLOGY_RECOMMENDER_ERROR" }, 500);
  }
});
