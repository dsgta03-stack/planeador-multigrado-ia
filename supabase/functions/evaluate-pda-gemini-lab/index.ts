import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {directPilotBudget, DirectPilotError} from "../_shared/direct-pilot-budget.mjs";
import {
  createCurricularLabAuthContext,
  curricularCorsHeaders,
} from "../_shared/curricular-lab-auth.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  EVALUATOR_ENGINE_VERSION,
  EVALUATOR_MODEL,
  buildEvaluatorRequestBody,
  compactCandidatesForPrompt,
  extractEvaluatorUsage,
  levelFromPertinence,
  parseEvaluatorResponse,
} from "./core.mjs";
const GEMINI_KEY = Deno.env.get("Multiplan") || "",
  MODEL = EVALUATOR_MODEL;

const cors = curricularCorsHeaders(Deno.env);
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "content-type": "application/json" },
  });
}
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
    const allowedIds = new Set<string>(candidates.map((c: any) => c.pda_id));
    const { indexToPdaId } = compactCandidatesForPrompt(candidates);
    const requestBody = buildEvaluatorRequestBody({
      problem,
      context,
      interests,
      sessions,
      minutes,
      candidates,
    });
    const startedAt = Date.now();
    const budget = directPilotBudget({ env: Deno.env });
    const providerFetch: typeof fetch = budget.enabled
      ? (url, init = {}) => budget.fetch({ owner: authContext.userId, stage: "curriculum" }, fetch, url, init)
      : fetch;
    async function callModel() {
      const response = await providerFetch(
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
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return json({ code: "GEMINI_API_ERROR", model: MODEL }, 502);
    }
    const parsedResult = parseEvaluatorResponse(raw, allowedIds, indexToPdaId, candidates);
    if (!parsedResult.ok) {
      return json({
        code: parsedResult.code,
        usage: extractEvaluatorUsage(raw, latencyMs),
        ...(parsedResult.reason ? { reason: parsedResult.reason } : {}),
        ...(parsedResult.coverage ? { evaluationCoverage: parsedResult.coverage } : {}),
        ...(parsedResult.finish_reason ? { finish_reason: parsedResult.finish_reason } : {}),
      }, parsedResult.status);
    }
    const byId = parsedResult.byId;
    const notPertinentScores = parsedResult.notPertinentScores;
    const notPertinentIds = parsedResult.notPertinentIds;
    const omittedIds = parsedResult.omittedIds;
    const evaluationCoverage = parsedResult.coverage;
    const finishReason = parsedResult.finishReason ?? null;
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
      const evaluated = byId.get(c.pda_id);
      if (evaluated) {
        const pct = Number(evaluated.pertinence || 0);
        return {
          ...c,
          absolute_relevance: pct,
          combined_rank: pct,
          relevance_label: String(evaluated.level || levelFromPertinence(pct)),
          recommendation_status: evaluated.recommended
            ? "RECOMENDADO"
            : (pct >= 45
              ? "REVISAR"
              : "SIN_VINCULACION_DIRECTA_SUFICIENTE"),
          evaluation_state: "EVALUATED_PERTINENT",
          evidence_basis: "IA:Gemini + corpus oficial",
          gemini_justification: String(evaluated.justification || ""),
          relation_problem: String(evaluated.relation_problem || ""),
          relation_context: String(evaluated.relation_context || ""),
          multigrade_viability: String(evaluated.multigrade_viability || ""),
          linked_projects: projectsByPda[c.pda_id] ?? [],
          gemini: evaluated,
        };
      }
      if (notPertinentIds.has(c.pda_id)) {
        const score = notPertinentScores.get(c.pda_id) ?? 0;
        const np = {
          pda_id: c.pda_id,
          pertinence: score,
          level: "No pertinente",
          recommended: false,
          relation_problem: "",
          relation_context: "",
          multigrade_viability: "",
          justification: "Evaluado como sin vinculación directa suficiente con la problemática planteada.",
        };
        return {
          ...c,
          absolute_relevance: score,
          combined_rank: score,
          relevance_label: "No pertinente",
          recommendation_status: "SIN_VINCULACION_DIRECTA_SUFICIENTE",
          evaluation_state: "EVALUATED_NOT_PERTINENT",
          evidence_basis: "IA:Gemini + corpus oficial",
          gemini_justification: np.justification,
          relation_problem: "",
          relation_context: "",
          multigrade_viability: "",
          linked_projects: projectsByPda[c.pda_id] ?? [],
          gemini: np,
        };
      }
      const omitted = {
        pda_id: c.pda_id,
        pertinence: 0,
        level: "Sin evaluar",
        recommended: false,
        relation_problem: "",
        relation_context: "",
        multigrade_viability: "",
        justification: "Candidato omitido en la respuesta del modelo; requiere revisión docente.",
      };
      return {
        ...c,
        absolute_relevance: 0,
        combined_rank: 0,
        relevance_label: "Sin evaluar",
        recommendation_status: "REVISAR",
        evaluation_state: "OMITTED_BY_MODEL",
        evidence_basis: "Pendiente de evaluación IA; revisar",
        gemini_justification: omitted.justification,
        relation_problem: "",
        relation_context: "",
        multigrade_viability: "",
        linked_projects: projectsByPda[c.pda_id] ?? [],
        gemini: omitted,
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
    if (omittedIds.size > 0) {
      warnings.push(
        `${omittedIds.size} candidato(s) fueron omitidos por el modelo y se marcaron como "Sin evaluar" para revisión docente (no como no pertinentes).`,
      );
    }
    return json({
      engineVersion: EVALUATOR_ENGINE_VERSION,
      model: MODEL,
      source: "Supabase official PDA + Gemini semantic evaluation",
      problematicPrimary: true,
      contextSecondary: true,
      candidatesByGrade: byGrade,
      warnings,
      ...(finishReason ? { finish_reason: finishReason } : {}),
      evaluationCoverage,
      usage: extractEvaluatorUsage(raw, latencyMs),
    });
  } catch (e) {
    if (e instanceof DirectPilotError) return json({ code: e.code }, e.status);
    if ((e as Error)?.name === "AbortError") return json({ code: "GEMINI_PROVIDER_TIMEOUT" }, 504);
    if (e instanceof TypeError) return json({ code: "GEMINI_PROVIDER_UNAVAILABLE" }, 502);
    return json({ code: "GEMINI_LAB_ERROR" }, 500);
  }
});
