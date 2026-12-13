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
    evaluations: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          pda_id: { type: "STRING" },
          pertinence: { type: "INTEGER", minimum: 0, maximum: 100 },
          level: {
            type: "STRING",
            enum: ["Alta", "Media", "Baja", "No pertinente"],
          },
          recommended: { type: "BOOLEAN" },
          relation_problem: { type: "STRING" },
          relation_context: { type: "STRING" },
          multigrade_viability: { type: "STRING" },
          justification: { type: "STRING" },
        },
        required: [
          "pda_id",
          "pertinence",
          "level",
          "recommended",
          "relation_problem",
          "relation_context",
          "multigrade_viability",
          "justification",
        ],
      },
    },
  },
  required: ["evaluations"],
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
    const body = await req.json();
    const grades: number[] = Array.isArray(body.grados)
      ? [
        ...new Set<number>(
          body.grados.map(Number).filter((g: number) => g >= 1 && g <= 6),
        ),
      ]
      : [];
    const problem = String(body.situacion_problema ?? "").trim().slice(0, 1200),
      context = String(body.contexto ?? "").trim().slice(0, 2200);
    const interests = Array.isArray(body.intereses)
      ? body.intereses.map((x: any) => String(x).slice(0, 120)).slice(0, 20)
        .join(" ")
      : String(body.intereses ?? "").slice(0, 1000);
    const sessions = Math.max(1, Math.min(20, Number(body.sesiones ?? 5) || 5)),
      minutes = Math.max(15, Math.min(240, Number(body.minutos ?? 90) || 90));
    if (!grades.length || problem.length < 5 || context.length < 10) {
      return json({ code: "INVALID_INPUT" }, 400);
    }
    const { data: rows, error } = await db.rpc(
      "evaluate_pda_relevance_lab_v5",
      {
        p_grades: grades,
        p_problem: problem,
        p_context: context,
        p_interests: interests,
        p_sessions: sessions,
        p_minutes: minutes,
        p_limit_per_grade: 20,
      },
    );
    if (error) return json({ code: "CURRICULAR_SEARCH_RPC_FAILED" }, 503);
    const candidates = (rows ?? []).map((r: any) => ({
      pda_id: r.pda_id,
      grade: r.grade,
      field: r.field,
      content_official: r.content_official,
      pda_official: r.pda_official,
      semantic_domains: r.semantic_domains,
      multigrade_potential: r.multigrade_potential,
      lexical_absolute_relevance: Number(r.absolute_relevance || 0),
      lexical_status: r.recommendation_status,
      evidence_basis: r.evidence_basis,
    }));
    const allowedIds = new Set(candidates.map((c: any) => c.pda_id));
    const system =
      `Eres un evaluador curricular de la Nueva Escuela Mexicana. No crees, reescribas ni corrijas PDA. Evalúa únicamente candidatos oficiales recibidos. La problemática es el criterio principal y el contexto sólo valora aplicabilidad. Conserva exactamente cada pda_id. Devuelve EXCLUSIVAMENTE un objeto JSON válido, sin markdown, sin cercas de código y sin texto adicional.`;
    const prompt =
      `FORMATO OBLIGATORIO: {"evaluations":[{"pda_id":"ID_EXACTO","pertinence":0,"level":"Alta|Media|Baja|No pertinente","recommended":true,"relation_problem":"...","relation_context":"...","multigrade_viability":"...","justification":"..."}]}. Debes devolver exactamente una evaluación por cada candidato recibido y conservar literalmente su pda_id. PROBLEMÁTICA:\n${problem}\nCONTEXTO:\n${context}\nINTERESES:\n${
        interests || "No especificados"
      }\nTIEMPO:\n${sessions} sesiones de ${minutes} minutos.\nCANDIDATOS OFICIALES:\n${
        JSON.stringify(candidates)
      }\nEvalúa TODOS los candidatos.`;
    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
    });
    async function callModel() {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": GEMINI_KEY,
          },
          body: requestBody,
        },
      );
      const raw = await response.json();
      return { response, raw };
    }
    let attempt = await callModel();
    if (!attempt.response.ok) {
      console.error("GEMINI_PROVIDER_ERROR", {
        model: MODEL,
        status: attempt.response.status,
      });
      if (
        attempt.response.status === 503 &&
        attempt.raw?.error?.status === "UNAVAILABLE"
      ) {
        console.warn("GEMINI_PROVIDER_RETRY", {
          model: MODEL,
          reason: "503_UNAVAILABLE",
          delay_ms: 8000,
        });
        await new Promise((resolve) => setTimeout(resolve, 8000));
        attempt = await callModel();
        if (!attempt.response.ok) {
          console.error("GEMINI_PROVIDER_ERROR", {
            model: MODEL,
            status: attempt.response.status,
          });
        }
      }
    }
    const response = attempt.response, raw = attempt.raw;
    if (!response.ok) {
      return json({ code: "GEMINI_API_ERROR", model: MODEL }, 502);
    }
    const text = raw?.candidates?.[0]?.content?.parts?.map((p: any) =>
      p.text || ""
    ).join("") || "";
    let parsed: any;
    try {
      let cleaned = text.trim();
      if (cleaned.startsWith("```")) {
        cleaned = cleaned.replace(/^```json\s*/i, "").replace(/^```\s*/, "")
          .replace(/```\s*$/, "").trim();
      }
      const first = cleaned.indexOf("{"), last = cleaned.lastIndexOf("}");
      parsed = JSON.parse(
        first >= 0 && last > first ? cleaned.slice(first, last + 1) : cleaned,
      );
    } catch {
      return json({ code: "GEMINI_BAD_JSON" }, 502);
    }
    if (!parsed || !Array.isArray(parsed.evaluations)) {
      return json({ code: "GEMINI_BAD_SHAPE" }, 502);
    }
    const byId = new Map<string, any>();
    for (const ev of parsed?.evaluations ?? []) {
      if (!allowedIds.has(ev.pda_id)) {
        continue;
      }
      const pct = Math.max(0, Math.min(100, Number(ev.pertinence) || 0));
      byId.set(ev.pda_id, { ...ev, pertinence: pct });
    }
    const ids = [...allowedIds];
    let projectRows: any[] = [];
    if (ids.length) {
      const pr = await db.rpc("projects_for_pda", { p_pda_ids: ids });
      if (pr.error) {
        return json({ code: "CURRICULAR_PROJECTS_RPC_FAILED" }, 503);
      }
      projectRows = pr.data ?? [];
    }
    const projectsByPda: Record<string, any[]> = {};
    for (const p of projectRows) {
      (projectsByPda[p.pda_id] ??= []).push(p);
    }
    const merged = candidates.map((c: any) => {
      const ev = byId.get(c.pda_id) ?? {
        pda_id: c.pda_id,
        pertinence: 0,
        level: "No pertinente",
        recommended: false,
        relation_problem: "Sin evaluación válida.",
        relation_context: "",
        multigrade_viability: "",
        justification: "Gemini no devolvió evaluación válida.",
      };
      return {
        ...c,
        absolute_relevance: Number(ev.pertinence || 0),
        combined_rank: Number(ev.pertinence || 0),
        relevance_label: String(ev.level || "No pertinente"),
        recommendation_status: ev.recommended
          ? "RECOMENDADO"
          : (Number(ev.pertinence || 0) >= 45
            ? "REVISAR"
            : "SIN_VINCULACION_DIRECTA_SUFICIENTE"),
        evidence_basis: "IA:Gemini + corpus oficial",
        gemini_justification: String(ev.justification || ""),
        relation_problem: String(ev.relation_problem || ""),
        relation_context: String(ev.relation_context || ""),
        multigrade_viability: String(ev.multigrade_viability || ""),
        linked_projects: projectsByPda[c.pda_id] ?? [],
        gemini: ev,
      };
    });
    const byGrade: Record<string, any[]> = {}, warnings: string[] = [];
    for (const g of grades) {
      byGrade[g] = [];
    }
    for (const row of merged) {
      byGrade[row.grade]?.push(row);
    }
    for (const g of grades) {
      const list = byGrade[g] ?? [];
      list.sort((a: any, b: any) =>
        b.absolute_relevance - a.absolute_relevance ||
        a.pda_id.localeCompare(b.pda_id)
      );
      const has = list.some((r: any) =>
        r.recommendation_status === "RECOMENDADO"
      );
      if (!has && list.length) {
        const best = list[0];
        best.original_recommendation_status = best.recommendation_status;
        best.fallback_visible = true;
        best.recommendation_status = "RECOMENDADO";
        best.evidence_basis = "IA:Gemini · mejor opción disponible; revisar";
        warnings.push(
          `Sin PDA claramente recomendable para ${g}.º; se muestra el mejor candidato sólo para revisión docente.`,
        );
      } else if (!list.length) {
        warnings.push(`Sin candidatos oficiales para ${g}.º; no inventar PDA.`);
      }
    }
    return json({
      engineVersion: "GEMINI-PDA-LAB-V3-AUTH",
      model: MODEL,
      source: "Supabase official PDA + Gemini semantic evaluation",
      problematicPrimary: true,
      contextSecondary: true,
      candidatesByGrade: byGrade,
      warnings,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return json({ code: "GEMINI_PROVIDER_TIMEOUT" }, 504);
    if (e instanceof TypeError) return json({ code: "GEMINI_PROVIDER_UNAVAILABLE" }, 502);
    return json({ code: "GEMINI_LAB_ERROR" }, 500);
  }
});
