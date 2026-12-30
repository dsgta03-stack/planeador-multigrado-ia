import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { deterministic, METHODS } from "./methodology-core.mjs";
import { extractRecommendationUsage, parseModelRecommendation } from "./model-response.mjs";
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
const schema = {
  type: "OBJECT",
  properties: {
    recommended_id: { type: "STRING", enum: METHODS.map((m) => m.id) },
    reason: { type: "STRING" },
    evidence: { type: "ARRAY", items: { type: "STRING" } },
    ranking: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", enum: METHODS.map((m) => m.id) },
          score: { type: "INTEGER" },
          reason: { type: "STRING" },
        },
        required: ["id", "score", "reason"],
      },
    },
  },
  required: ["recommended_id", "reason", "evidence", "ranking"],
};
async function modelCall(model: string, body: any, timeout: number) {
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
  const r = await fetch(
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
          maxOutputTokens: 1200,
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      }),
      signal: AbortSignal.timeout(timeout),
    },
  );
  if (!r.ok) throw new Error(`GEMINI_${r.status}`);
  let raw: unknown;
  try { raw = await r.json(); } catch { throw new Error("GEMINI_BAD_JSON"); }
  const out = parseModelRecommendation(raw, METHODS.map((m) => m.id));
  return { out, usage: extractRecommendationUsage(raw, Date.now() - startedAt) };
}
function clean(out: any, model: string, degraded = false, usage: any = null) {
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
    usage: usage ?? { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, latency_ms: 0 },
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
    try {
      const result = await modelCall(PRIMARY, body, 30000);
      return json(clean(result.out, PRIMARY, false, result.usage));
    } catch (e) {
      // Never log provider response bodies, prompt contents or credentials.
      const message = e instanceof Error ? e.message : "";
      const category = /^GEMINI_(?:[1-5][0-9]{2}|BAD_JSON|BAD_SHAPE|EMPTY)$/.test(message)
        ? message
        : e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
        ? "PROVIDER_TIMEOUT"
        : "PROVIDER_OR_RESPONSE_FAILURE";
      console.warn(JSON.stringify({ event: "methodology_degraded", model: PRIMARY, category }));
    }
    const d = deterministic(body);
    return json(clean(d, d.model, true));
  } catch (e) {
    const error = e as Error;
    const message = String(error?.message || "");
    if (/^GEMINI_/.test(message)) return json({ code: "GEMINI_PROVIDER_ERROR" }, 502);
    if (error?.name === "AbortError" || /timed out/i.test(message)) return json({ code: "GEMINI_PROVIDER_TIMEOUT" }, 504);
    if (e instanceof TypeError) return json({ code: "GEMINI_PROVIDER_UNAVAILABLE" }, 502);
    return json({ code: "METHODOLOGY_RECOMMENDER_ERROR" }, 500);
  }
});
