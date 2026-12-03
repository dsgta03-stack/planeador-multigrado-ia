import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  createCurricularLabAuthContext,
  curricularCorsHeaders,
} from "../_shared/curricular-lab-auth.mjs";

const GEMINI = Deno.env.get("Multiplan") || "";
const PRIMARY = "gemini-3.1-flash-lite", FALLBACK = "gemini-3.6-flash";
const METHODS = [
  {
    id: "abp",
    label: "Aprendizaje Basado en Problemas",
    fit:
      "Problema concreto que requiere comprender causas, formular preguntas, investigar y construir una respuesta o solución fundamentada.",
  },
  {
    id: "steam",
    label: "Aprendizaje Basado en Indagación con enfoque STEAM",
    fit:
      "Situación que se beneficia de observar, formular preguntas, experimentar, medir, diseñar, construir, comparar evidencias o explicar fenómenos.",
  },
  {
    id: "aprendizaje_servicio",
    label: "Aprendizaje Servicio",
    fit:
      "Necesidad real y cercana que permite aprender mientras se realiza un servicio útil para otras personas o para la comunidad escolar.",
  },
  {
    id: "proyectos_comunitarios",
    label: "Aprendizaje Basado en Proyectos Comunitarios",
    fit:
      "Situación colectiva del entorno que requiere participación, acuerdos, acción e intervención comunitaria con un producto o mejora común.",
  },
];
const CORS = curricularCorsHeaders(Deno.env);
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { ...CORS, "content-type": "application/json" },
  });
const norm = (x: unknown) =>
  String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function deterministic(body: any) {
  const text = norm(
    [
      body.contexto,
      body.situacion_problema,
      body.recursos,
      (body.pdas || []).map((p: any) => [p.field, p.content, p.pda]).flat()
        .join(" "),
    ].join(" "),
  );
  const score: any = {
    abp: 48,
    steam: 42,
    aprendizaje_servicio: 38,
    proyectos_comunitarios: 40,
  };
  const add = (id: string, terms: string[], pts = 8) => {
    for (const t of terms) if (text.includes(norm(t))) score[id] += pts;
  };
  add("steam", [
    "experimento",
    "indagar",
    "investigar",
    "medir",
    "medicion",
    "diseñar",
    "disenar",
    "construir",
    "prototipo",
    "fenomeno",
    "ciencia",
    "energia",
    "agua",
    "suelo",
    "ambiente",
  ], 7);
  add("aprendizaje_servicio", [
    "servicio",
    "ayudar",
    "apoyar",
    "beneficiar",
    "campaña",
    "campana",
    "acompañar",
    "cuidar",
    "mejorar la escuela",
  ], 8);
  add("proyectos_comunitarios", [
    "comunidad",
    "comunitario",
    "barrio",
    "localidad",
    "participacion",
    "intervencion",
    "acuerdos",
    "familias",
    "entorno comunitario",
  ], 7);
  add("abp", [
    "problema",
    "causa",
    "solucion",
    "resolver",
    "por que",
    "conflicto",
    "dificultad",
    "desperdicio",
    "escasez",
  ], 6);
  const ranking = Object.keys(score).map((id) => ({
    id,
    score: Math.max(0, Math.min(100, score[id])),
  })).sort((a, b) => b.score - a.score);
  const top = ranking[0];
  return {
    recommended_id: top.id,
    reason: `La situación descrita se ajusta mejor a ${
      METHODS.find((m) => m.id === top.id)?.label
    } porque permite organizar el aprendizaje desde la naturaleza del problema, los PDA seleccionados y el tipo de acción esperada.`,
    evidence: [
      "Se consideró la situación problemática y el contexto.",
      "Se consideraron los PDA seleccionados y el tipo de experiencia posible.",
      "La recomendación orienta, pero la decisión final corresponde al docente.",
    ],
    ranking: ranking.map((r) => ({
      ...r,
      label: METHODS.find((m) => m.id === r.id)?.label,
      reason: METHODS.find((m) => m.id === r.id)?.fit,
    })),
    model: "deterministic-methodology-recommender-v1",
    degraded: true,
  };
}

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
  const raw = await r.json();
  if (!r.ok) throw new Error(`GEMINI_${r.status}`);
  const txt =
    raw?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join(
      "",
    ) || "";
  if (!txt) throw new Error("GEMINI_EMPTY");
  return JSON.parse(txt);
}
function clean(out: any, model: string, degraded = false) {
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
  try {
    const body = await req.json();
    if (!String(body.situacion_problema || "").trim()) {
      return json({ code: "PROBLEM_REQUIRED" }, 400);
    }
    if (!Array.isArray(body.pdas) || !body.pdas.length) {
      return json({ code: "PDA_SELECTION_REQUIRED" }, 400);
    }
    for (
      const [m, t] of [[PRIMARY, 30000], [FALLBACK, 45000]] as [
        string,
        number,
      ][]
    ) {
      try {
        return json(clean(await modelCall(m, body, t), m, false));
      } catch (e) {
        if (!/GEMINI_(429|503)|EMPTY|timed out/i.test(String(e))) throw e;
      }
    }
    const d = deterministic(body);
    return json(clean(d, d.model, true));
  } catch (e) {
    return json({ code: "METHODOLOGY_RECOMMENDER_ERROR" }, 500);
  }
});
