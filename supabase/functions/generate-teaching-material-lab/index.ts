import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  createCurricularLabAuthContext,
  curricularCorsHeaders,
} from "../_shared/curricular-lab-auth.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
const GEMINI_KEY = Deno.env.get("Multiplan") || "",
  MODEL = "gemini-3.5-flash-lite";

const cors = curricularCorsHeaders(Deno.env);
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "content-type": "application/json" },
  });
}
const schema = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    material_type: {
      type: "STRING",
      enum: ["worksheet", "manipulative", "teacher_guide", "assessment"],
    },
    purpose: { type: "STRING" },
    applies_to: { type: "STRING" },
    preparation: { type: "ARRAY", items: { type: "STRING" } },
    student_instructions: { type: "STRING" },
    sections: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          heading: { type: "STRING" },
          content: { type: "STRING" },
          response_space_hint: { type: "STRING" },
        },
        required: ["heading", "content", "response_space_hint"],
      },
    },
    teacher_notes: { type: "ARRAY", items: { type: "STRING" } },
    resources: { type: "ARRAY", items: { type: "STRING" } },
    differentiation_notes: { type: "ARRAY", items: { type: "STRING" } },
    observable_evidence: { type: "STRING" },
    answer_or_reference: { type: "STRING" },
    printing_notes: { type: "STRING" },
    source_suggestion: { type: "STRING" },
  },
  required: [
    "title",
    "material_type",
    "purpose",
    "applies_to",
    "preparation",
    "student_instructions",
    "sections",
    "teacher_notes",
    "resources",
    "differentiation_notes",
    "observable_evidence",
    "answer_or_reference",
    "printing_notes",
    "source_suggestion",
  ],
};
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ code: "METHOD_NOT_ALLOWED" }, 405);
  const authContext = await createCurricularLabAuthContext(req, {
    env: Deno.env,
    createClient,
  });
  if (!authContext.ok) {
    return json({ code: authContext.code }, authContext.status);
  }
  if (!GEMINI_KEY) return json({ code: "MISSING_GEMINI_SECRET" }, 503);
  const db = authContext.client;
  try {
    const body = await req.json(), type = String(body.type || "");
    if (
      !["worksheet", "manipulative", "teacher_guide", "assessment"].includes(
        type,
      )
    ) return json({ code: "INVALID_TYPE" }, 400);
    const ids = Array.isArray(body.pda_ids)
      ? [
        ...new Set(
          body.pda_ids.map((x: any) => String(x).trim()).filter(Boolean),
        ),
      ].slice(0, 16)
      : [];
    const grades: number[] = Array.isArray(body.grades)
      ? [
        ...new Set<number>(
          body.grades.map(Number).filter((g: number) => g >= 1 && g <= 6),
        ),
      ]
      : [];
    const problem = String(body.problem || "").trim().slice(0, 1400),
      context = String(body.context || "").trim().slice(0, 2200),
      reading = String(body.reading || "No especificada").slice(0, 120),
      writing = String(body.writing || "No especificada").slice(0, 120),
      autonomy = String(body.autonomy || "No especificada").slice(0, 120),
      connectivity = String(body.connectivity || "No especificada").slice(
        0,
        120,
      ),
      resources = String(body.resources || "No especificados").slice(0, 1200),
      supports = String(body.supports || "No especificados").slice(0, 1000),
      sessionContext = String(body.session_context || "").slice(0, 8000);
    const suggestion =
      body.requested_suggestion && typeof body.requested_suggestion === "object"
        ? body.requested_suggestion
        : null;
    if (!ids.length || !grades.length || problem.length < 5) {
      return json({ code: "INVALID_INPUT" }, 400);
    }
    const { data: pdaRows, error } = await db.from("pda").select(
      "pda_id,grade,field,content_official,pda_official,active,verification_status",
    ).in("pda_id", ids).eq("active", true).eq(
      "verification_status",
      "Verificado",
    );
    if (error) return json({ code: "CURRICULAR_CATALOG_READ_FAILED" }, 503);
    const official = (pdaRows ?? []).filter((r: any) =>
      ids.includes(r.pda_id) && grades.includes(Number(r.grade))
    );
    if (official.length !== ids.length) {
      return json({ code: "INVALID_PDA_SELECTION" }, 400);
    }
    const system =
      `Eres un diseñador de materiales didácticos para primaria multigrado de la Nueva Escuela Mexicana. Trabajas SOLO con los PDA oficiales, la actividad y la sugerencia concreta recibida. No inventes PDA, contenidos, páginas, libros ni aprendizajes nuevos. Si se recibe requested_suggestion, el material debe corresponder exactamente a esa necesidad. Respeta grados y PDA vinculados. Para grados iniciales prioriza imágenes, dibujo, señalar, clasificar, recortar, palabras clave u oralidad; para grados mayores incrementa registro, comparación, explicación y análisis según PDA. No dependas de internet. Diseña para impresión sencilla y pocos insumos.`;
    const prompt = `TIPO:${type}\nGRADOS:${
      grades.join(", ")
    }\nPROBLEMÁTICA:${problem}\nCONTEXTO:${context}\nLECTURA:${reading}\nESCRITURA:${writing}\nAUTONOMÍA:${autonomy}\nCONECTIVIDAD:${connectivity}\nRECURSOS:${resources}\nAPOYOS:${supports}\nPDA OFICIALES:${
      JSON.stringify(official)
    }\nACTIVIDAD/MOMENTO:${
      sessionContext || "No especificado"
    }\nSUGERENCIA CONCRETA:${
      suggestion
        ? JSON.stringify(suggestion)
        : "No se proporcionó; diseña solo si es claramente pertinente."
    }`;
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": GEMINI_KEY,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: schema,
            },
          }),
        },
      );
    } catch (error) {
      const timedOut = (error as Error)?.name === "AbortError";
      return json({ code: timedOut ? "GEMINI_PROVIDER_TIMEOUT" : "GEMINI_PROVIDER_UNAVAILABLE" }, timedOut ? 504 : 502);
    }
    const raw = await response.json();
    if (!response.ok) return json({ code: "GEMINI_PROVIDER_ERROR" }, 502);
    const text = raw?.candidates?.[0]?.content?.parts?.map((p: any) =>
      p.text || ""
    ).join("") || "";
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      return json({ code: "BAD_JSON" }, 502);
    }
    parsed.material_type = type;
    parsed.source_suggestion = suggestion?.title || parsed.source_suggestion ||
      "Material solicitado";
    return json({
      engineVersion: "TEACHING-MATERIAL-V3-AUTH",
      officialPdaCount: official.length,
      ...parsed,
    });
  } catch (e) {
    return json({ code: "MATERIAL_GENERATOR_ERROR" }, 500);
  }
});
