// Pedagogical rules recovered from original plan-review-pedagogical-v1 v17.
// This module consumes trusted curricular context through the authenticated LAB handler.
export const REVIEW_VERSION = "PEDAGOGICAL-REVIEW-V1-SHADOW";
const PRIMARY_MODEL = "gemini-3.1-flash-lite";
const FALLBACK_MODEL = "gemini-3.6-flash";
const RULES = {
  "PRJ-01": ["CRITICAL", "El problema y propósito deben conducir directamente al producto final."],
  "PRJ-02": ["CRITICAL", "La lógica del proyecto debe preceder a la selección de actividades."],
  "PRJ-03": ["CRITICAL", "Debe existir un único proyecto común multigrado, no planes paralelos."],
  "PRJ-04": ["CRITICAL", "Cada grado participante debe tener una aportación identificable al proyecto común."],
  "PRJ-05": ["CRITICAL", "El producto final debe tener trayectoria de construcción previa."],
  "PRJ-06": ["CRITICAL", "Los productos parciales deben alimentar etapas posteriores o el producto final."],
  "PRJ-07": ["WARNING", "Las actividades centrales deben aportar al proyecto o habilitar un aprendizaje necesario."],
  "PDA-01": ["CRITICAL", "Actividad y evidencia deben respetar el verbo cognitivo central del PDA."],
  "PDA-02": ["CRITICAL", "Todo PDA declarado como trabajado necesita una evidencia observable suficiente."],
  "PDA-03": ["CRITICAL", "La trazabilidad por sesión debe distinguir trabajado, en desarrollo y no movilizado."],
  "PDA-04": ["CRITICAL", "No deben marcarse automáticamente todos los PDA como trabajados en todas las sesiones."],
  "PDA-05": ["WARNING", "Un PDA forzado debe advertirse y no justificarse artificialmente."],
  "PDA-06": ["CRITICAL", "La selección curricular del docente debe permanecer inmutable sin confirmación explícita."],
  "PDA-07": ["WARNING", "La evidencia del PDA debe aportar al proyecto o justificarse como aprendizaje habilitador."],
  "PDA-08": ["CRITICAL", "La evaluación debe observar el mismo desempeño exigido por el PDA."],
  "SES-01": ["CRITICAL", "Cada sesión debe producir un avance concreto del proyecto."],
  "SES-02": ["WARNING", "Cada sesión debe poder explicar estado inicial, avance, evidencia y estado final."],
  "SES-03": ["CRITICAL", "La salida de una sesión debe alimentar la siguiente y preparar continuidad."],
  "SES-04": ["WARNING", "Actividades o producciones aisladas deben señalarse."],
  "SES-05": ["CRITICAL", "La secuencia completa debe mostrar progresión pedagógica auténtica."],
  "SES-06": ["WARNING", "El cierre final debe completar el ciclo del proyecto según la metodología."],
  "MET-01": ["CRITICAL", "La metodología debe observarse en acciones reales del alumnado, no sólo en encabezados."],
  "MET-02": ["CRITICAL", "Las fases metodológicas deben conservar un orden pedagógico y preparar la siguiente."],
  "MET-03": ["CRITICAL", "ABP debe sostener un problema real y una respuesta razonada."],
  "MET-04": ["CRITICAL", "STEAM debe incluir indagación, evidencias, explicación y aplicación/comunicación."],
  "MET-05": ["CRITICAL", "Aprendizaje Servicio debe incluir una acción de servicio real o realizable."],
  "MET-06": ["CRITICAL", "Proyectos Comunitarios debe llegar a acción/intervención verificable cuando se declara."],
  "MET-07": ["CRITICAL", "No se deben inventar contexto, beneficiarios o recursos no disponibles."],
  "EVD-01": ["CRITICAL", "La evidencia debe describir un resultado observable y no sólo la actividad realizada."],
  "EVD-02": ["WARNING", "Las evidencias deben conservarse y acumularse cuando el proyecto las necesita después."],
  "EVD-03": ["CRITICAL", "El producto final debe integrar aportes de los grados."],
  "EVD-04": ["WARNING", "Debe existir oportunidad de revisión o retroalimentación antes del cierre cuando sea viable."],
  "EVD-05": ["CRITICAL", "Una tarea transversal no debe atribuirse a un PDA no seleccionado."],
  "MG-01": ["CRITICAL", "Debe existir experiencia común con diferenciación auténtica por grado."],
  "MG-02": ["WARNING", "La diferenciación debe cambiar complejidad, apoyo, autonomía, producto o responsabilidad."],
  "MG-03": ["CRITICAL", "La simultaneidad debe ser viable para un solo docente."],
  "MG-04": ["WARNING", "Las tareas autónomas deben tener instrucciones, recursos y criterio de verificación suficientes."],
  "MG-05": ["WARNING", "Las transiciones entre atención directa y trabajo autónomo deben ser viables."],
  "MG-06": ["WARNING", "La tutoría entre pares debe tener finalidad pedagógica y no sustituir permanentemente al docente."],
  "MG-07": ["CRITICAL", "Debe existir al menos un punto de integración de aportes diferenciados."],
  "LTG-01": ["WARNING", "La pertinencia de LTG debe considerar etapa, propósito, producto, metodología, grado y contexto."],
  "LTG-02": ["WARNING", "Un LTG pertinente que rompa la progresión debe pasar a recurso opcional."],
  "LTG-03": ["CRITICAL", "No se debe depender de recursos no declarados sin alternativa equivalente."],
  "LTG-04": ["WARNING", "Cada recurso debe cumplir una función de aprendizaje o avance del proyecto."],
  "TIME-01": ["CRITICAL", "La suma de tiempos no puede exceder ni contradecir los minutos de la sesión."],
  "TIME-02": ["CRITICAL", "La carga cognitiva y productiva debe ser realizable en el tiempo disponible."],
  "TIME-03": ["WARNING", "La mayor parte del tiempo debe dedicarse a aprendizaje y avance del proyecto."],
  "TIME-04": ["CRITICAL", "Debe existir tiempo suficiente de construcción antes de presentar o evaluar el producto."],
  "COH-01": ["WARNING", "El contexto debe modificar decisiones reales de la planeación y no ser decorativo."],
  "COH-02": ["WARNING", "La problemática debe orientar el proyecto más allá de la introducción."],
  "COH-03": ["CRITICAL", "Debe existir coherencia global entre problema, PDA, producto, sesiones, evidencias y evaluación."],
};
const ALLOWED_RULES = new Set(Object.keys(RULES));

const norm = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const text = (value, max = 1200) => String(value ?? "").trim().slice(0, max);
const uniqNums = values => [...new Set((Array.isArray(values) ? values : []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b);
const uniqStrings = values => [...new Set((Array.isArray(values) ? values : []).map(v => String(v).trim()).filter(Boolean))].sort();

function ruleResult(status, detail = "") { return { status, detail }; }
function finding(ruleId, failure, observedEvidence, recommendation, scope = {}) {
  const rule = RULES[ruleId];
  return {
    rule_id: ruleId,
    severity: rule?.[0] || "WARNING",
    status: "FAIL",
    scope,
    failure: text(failure, 800),
    pedagogical_reason: text(rule?.[1] || "Hallazgo pedagógico.", 900),
    expected_behavior: text(rule?.[1] || "Corregir la coherencia pedagógica.", 900),
    observed_evidence: text(observedEvidence, 1000),
    recommendation: text(recommendation, 900),
    source: "DETERMINISTIC",
  };
}

function planGrades(plan) {
  const fromProducts = (plan?.products || []).map(x => x?.grade);
  const fromContrib = plan?.methodology_engine?.integrated_project?.grade_contributions?.map(x => x?.grade) || [];
  const fromSessions = (plan?.sessions || []).flatMap(s => (s?.work_moments || []).flatMap(m => [
    ...(m?.direct_teacher_grades || []),
    ...(m?.other_blocks || []).flatMap(b => b?.grades || []),
    ...(m?.grade_tasks || []).map(t => t?.grade),
  ]));
  return uniqNums([...fromProducts, ...fromContrib, ...fromSessions]);
}

function scanTransversalTasks(plan) {
  const rows = [];
  for (const s of plan?.sessions || []) {
    for (const m of s?.work_moments || []) {
      for (const t of m?.grade_tasks || []) {
        if (String(t?.curriculum_mode || "") === "TRANSVERSAL_PROJECT") {
          rows.push({ session_number: Number(s?.session_number), moment: Number(m?.moment), grade: Number(t?.grade), pda_ids: uniqStrings(t?.pda_ids) });
        }
      }
    }
  }
  return rows;
}

function structuralReview(input) {
  const plan = input?.plan || {};
  const findings = [];
  const rule_results = {};
  const sessions = Array.isArray(plan?.sessions) ? plan.sessions : [];
  const grades = planGrades(plan);

  if (!sessions.length) {
    findings.push(finding("COH-03", "La planeación no contiene una secuencia de sesiones verificable.", "sessions está vacío o ausente.", "Generar una secuencia de sesiones antes de considerar validada la planeación."));
    rule_results["COH-03"] = ruleResult("FAIL", "Sin sesiones verificables");
  }

  let timeEvaluable = false;
  let timeFail = false;
  for (const s of sessions) {
    const total = Number(s?.total_minutes);
    if (!Number.isFinite(total) || total <= 0) continue;
    const opening = Number(s?.opening_minutes || 0);
    const closure = Number(s?.closure_minutes || 0);
    const moments = (s?.work_moments || []).reduce((sum, m) => sum + Math.max(0, Number(m?.minutes || 0)), 0);
    const used = opening + closure + moments;
    if (opening || closure || moments) {
      timeEvaluable = true;
      if (Math.abs(used - total) > 1) {
        timeFail = true;
        findings.push(finding(
          "TIME-01",
          `La sesión ${Number(s?.session_number) || "?"} distribuye ${used} minutos frente a ${total} disponibles.`,
          `Apertura ${opening} + momentos ${moments} + cierre ${closure} = ${used}; total declarado = ${total}.`,
          "Ajustar la distribución para que coincida con el tiempo real de la sesión.",
          { session_number: Number(s?.session_number) || null },
        ));
      }
    }
  }
  rule_results["TIME-01"] = timeEvaluable ? ruleResult(timeFail ? "FAIL" : "PASS") : ruleResult("NOT_EVALUABLE", "No hay desglose de tiempos suficiente");

  const continuityEvaluable = sessions.length > 1;
  let continuityFail = false;
  if (continuityEvaluable) {
    sessions.forEach((s, i) => {
      const n = Number(s?.session_number) || i + 1;
      if (i > 0 && !text(s?.continuity_from_previous, 200)) {
        continuityFail = true;
        findings.push(finding("SES-03", `La sesión ${n} no explicita qué retoma de la sesión anterior.`, "continuity_from_previous vacío.", "Indicar el insumo, evidencia, acuerdo o producto previo que se reutiliza.", { session_number: n }));
      }
      if (i < sessions.length - 1 && !text(s?.prepares_next, 200)) {
        continuityFail = true;
        findings.push(finding("SES-03", `La sesión ${n} no explicita qué prepara para la siguiente.`, "prepares_next vacío.", "Definir el avance que funcionará como punto de partida de la siguiente sesión.", { session_number: n }));
      }
    });
  }
  rule_results["SES-03"] = continuityEvaluable ? ruleResult(continuityFail ? "FAIL" : "PASS") : ruleResult("NOT_EVALUABLE", "Se requiere más de una sesión para revisar continuidad");

  const integrated = plan?.methodology_engine?.integrated_project;
  const contributions = Array.isArray(integrated?.grade_contributions) ? integrated.grade_contributions : [];
  if (grades.length && integrated) {
    const covered = new Set(uniqNums(contributions.map(x => x?.grade)));
    const missing = grades.filter(g => !covered.has(g));
    if (missing.length) findings.push(finding("PRJ-04", `Faltan aportaciones explícitas de los grados ${missing.join(", ")}.`, `Grados del plan: ${grades.join(", ")}; grados con contribución: ${[...covered].join(", ") || "ninguno"}.`, "Definir qué aporta cada grado al proyecto común y qué aprendizaje desarrolla.", { grades: missing }));
    rule_results["PRJ-04"] = ruleResult(missing.length ? "FAIL" : "PASS");
  } else {
    rule_results["PRJ-04"] = ruleResult("NOT_EVALUABLE", "No hay proyecto integrado o cobertura de grados suficiente");
  }

  const trans = scanTransversalTasks(plan);
  const badTrans = trans.filter(x => x.pda_ids.length > 0);
  if (trans.length) {
    for (const row of badTrans) findings.push(finding("EVD-05", "Una tarea transversal contiene PDA atribuidos aunque su modo curricular es TRANSVERSAL_PROJECT.", `Sesión ${row.session_number}, momento ${row.moment}, grado ${row.grade}, PDA: ${row.pda_ids.join(", ")}.`, "Mantener la tarea como aporte transversal sin atribuirle PDA no seleccionados.", { session_number: row.session_number, grade: row.grade }));
    rule_results["EVD-05"] = ruleResult(badTrans.length ? "FAIL" : "PASS");
  } else {
    rule_results["EVD-05"] = ruleResult("NOT_EVALUABLE", "No hay tareas transversales explícitas en la estructura revisada");
  }

  if (typeof plan?.teacher_selection_preserved === "boolean") {
    if (!plan.teacher_selection_preserved) findings.push(finding("PDA-06", "La salida indica que la selección curricular del docente no fue preservada.", "teacher_selection_preserved=false", "Restaurar exactamente la selección docente antes de validar el plan."));
    rule_results["PDA-06"] = ruleResult(plan.teacher_selection_preserved ? "PASS" : "FAIL");
  } else if (plan?.methodology_engine?.promotion_gate?.gates && "teacher_selection_preserved" in plan.methodology_engine.promotion_gate.gates) {
    const ok = !!plan.methodology_engine.promotion_gate.gates.teacher_selection_preserved;
    if (!ok) findings.push(finding("PDA-06", "La compuerta de selección docente reporta alteración curricular.", "methodology_engine.promotion_gate.gates.teacher_selection_preserved=false", "No promover la salida hasta preservar exactamente la selección docente."));
    rule_results["PDA-06"] = ruleResult(ok ? "PASS" : "FAIL");
  } else {
    rule_results["PDA-06"] = ruleResult("NOT_EVALUABLE", "No existe huella explícita de preservación curricular");
  }

  return { findings, rule_results, grades };
}

function compactPlan(input) {
  const plan = input?.plan || {};
  return {
    context: text(input?.context, 1800),
    problem: text(input?.problem, 1800),
    methodology: text(input?.methodology || plan?.methodology_engine?.methodology_primary?.id || plan?.methodology_engine?.methodology_primary?.label, 300),
    selected_pdas: (Array.isArray(input?.selected_pdas) ? input.selected_pdas : []).slice(0, 30).map(p => ({
      id: text(p?.id || p?.pda_id, 160),
      grade: Number(p?.grade) || null,
      text: text(p?.text || p?.pda_official, 900),
      content: text(p?.content || p?.content_official, 500),
    })),
    requested_sessions: Number(input?.requested_sessions || plan?.requestedSessions || 0) || null,
    minutes_per_session: Number(input?.minutes_per_session || plan?.minutesPerSession || 0) || null,
    guiding_question: text(plan?.guiding_question, 900),
    products: (plan?.products || []).slice(0, 12).map(p => ({ grade: Number(p?.grade) || null, final_evidence: text(p?.final_evidence, 900), partial_products: (p?.partial_products || []).map(x => text(x, 500)).slice(0, 12) })),
    integrated_project: plan?.methodology_engine?.integrated_project || null,
    methodology_sessions: plan?.methodology_engine?.sessions || null,
    pda_justifications: (plan?.pda_justifications || []).slice(0, 40),
    organization_multigrade: plan?.organization_multigrade || null,
    differentiation: plan?.differentiation || null,
    ltg_use: plan?.ltg_use || null,
    evaluation: plan?.evaluation || null,
    context_application: plan?.context_application || null,
    sessions: (plan?.sessions || []).slice(0, 24).map(s => ({
      session_number: Number(s?.session_number) || null,
      purpose: text(s?.purpose, 1000),
      pda_ids: uniqStrings(s?.pda_ids),
      continuity_from_previous: text(s?.continuity_from_previous, 700),
      prepares_next: text(s?.prepares_next, 700),
      common_opening: text(s?.common_opening, 700),
      common_closure: text(s?.common_closure, 700),
      total_minutes: Number(s?.total_minutes) || null,
      opening_minutes: Number(s?.opening_minutes) || null,
      closure_minutes: Number(s?.closure_minutes) || null,
      work_moments: (s?.work_moments || []).slice(0, 12).map(m => ({
        moment: Number(m?.moment) || null,
        minutes: Number(m?.minutes) || null,
        direct_teacher_grades: uniqNums(m?.direct_teacher_grades),
        direct_teacher_pda_ids: uniqStrings(m?.direct_teacher_pda_ids),
        direct_teacher_action: text(m?.direct_teacher_action, 900),
        direct_teacher_block: text(m?.direct_teacher_block, 600),
        other_blocks: (m?.other_blocks || []).slice(0, 12).map(b => ({ grades: uniqNums(b?.grades), pda_ids: uniqStrings(b?.pda_ids), action: text(b?.action || b?.task || b?.activity, 700), evidence: text(b?.evidence, 700) })),
        grade_tasks: (m?.grade_tasks || []).slice(0, 12).map(t => ({ grade: Number(t?.grade) || null, mode: text(t?.mode, 80), curriculum_mode: text(t?.curriculum_mode, 100), pda_ids: uniqStrings(t?.pda_ids), action: text(t?.action, 800), evidence: text(t?.evidence, 800), assessment: text(t?.assessment, 600), product_contribution: text(t?.product_contribution, 700), methodology_phase: text(t?.methodology_phase, 250), methodology_link: text(t?.methodology_link, 600) })),
      })),
    })),
  };
}

const SYSTEM = `Eres revisor pedagógico conservador de planeaciones de primaria multigrado de la Nueva Escuela Mexicana. Tu única función es detectar incoherencias usando las reglas entregadas. No reescribas la planeación, no cambies PDA, no inventes currículo, contexto, recursos, beneficiarios ni evidencias. Una coincidencia temática NO demuestra alineación pedagógica. Sólo marca FAIL cuando exista evidencia suficiente en la planeación. Si no puedes comprobar una regla, inclúyela en not_evaluable_rules. Debes respetar el verbo cognitivo de cada PDA y revisar la cadena PDA→actividad→evidencia→producto→evaluación. Evalúa progresión entre sesiones, trayectoria del producto, autenticidad de la metodología, integración multigrado, LTG y viabilidad temporal. Devuelve JSON estricto.`;

function semanticRuleCatalog() {
  return Object.entries(RULES).map(([id, [severity, criterion]]) => ({ id, severity, criterion }));
}

async function callModel(model, payload, timeout, GEMINI_KEY, fetchImpl) {
  if (!GEMINI_KEY) throw new Error("GEMINI_KEY_MISSING");
  const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: JSON.stringify(payload) }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 5000, responseMimeType: "application/json" },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`GEMINI_${response.status}`);
  const raw = await response.json();
  const out = raw?.candidates?.[0]?.content?.parts?.map(p => p?.text || "").join("") || "";
  if (!out) throw new Error("GEMINI_EMPTY");
  return JSON.parse(out);
}

const retryable = error => /GEMINI_(429|500|503)|RESOURCE_EXHAUSTED|UNAVAILABLE|timed out|fetch failed/i.test(String(error));

async function semanticReview(compact, key, fetchImpl) {
  const prompt = {
    instruction: "Revisa únicamente la planeación proporcionada. Devuelve como máximo 24 hallazgos realmente sustentados. No inventes fallos para llenar categorías.",
    rule_catalog: semanticRuleCatalog(),
    output_contract: {
      findings: [{ rule_id: "PDA-02", status: "FAIL", scope: { session_number: 1, grade: 3, pda_id: "" }, failure: "", observed_evidence: "", recommendation: "" }],
      not_evaluable_rules: ["RULE-ID"],
      summary: { project: "", pda_alignment: "", methodology: "", multigrade: "", time: "" },
    },
    plan: compact,
  };
  const failures = [];
  for (const [model, timeout] of [[PRIMARY_MODEL, 50000], [FALLBACK_MODEL, 65000]]) {
    try {
      return { data: await callModel(model, prompt, timeout, key, fetchImpl), model, degraded: false, failures };
    } catch (error) {
      failures.push(model);
      if (!retryable(error) && !String(error).includes("GEMINI_KEY_MISSING")) break;
    }
  }
  return { data: { findings: [], not_evaluable_rules: Object.keys(RULES), summary: {} }, model: null, degraded: true, failures };
}

function sanitizeSemantic(data) {
  const findings = [];
  for (const raw of Array.isArray(data?.findings) ? data.findings.slice(0, 24) : []) {
    const ruleId = String(raw?.rule_id || "").trim().toUpperCase();
    if (!ALLOWED_RULES.has(ruleId)) continue;
    if (String(raw?.status || "FAIL").toUpperCase() !== "FAIL") continue;
    const scope = {};
    if (Number.isInteger(Number(raw?.scope?.session_number))) scope.session_number = Number(raw.scope.session_number);
    if (Number.isInteger(Number(raw?.scope?.grade))) scope.grade = Number(raw.scope.grade);
    if (text(raw?.scope?.pda_id, 160)) scope.pda_id = text(raw.scope.pda_id, 160);
    findings.push({
      rule_id: ruleId,
      severity: RULES[ruleId][0],
      status: "FAIL",
      scope,
      failure: text(raw?.failure, 900),
      pedagogical_reason: RULES[ruleId][1],
      expected_behavior: RULES[ruleId][1],
      observed_evidence: text(raw?.observed_evidence, 1200),
      recommendation: text(raw?.recommendation, 900),
      source: "SEMANTIC",
    });
  }
  const notEvaluable = uniqStrings((data?.not_evaluable_rules || []).filter(id => ALLOWED_RULES.has(String(id).toUpperCase())).map(id => String(id).toUpperCase()));
  return { findings, not_evaluable_rules: notEvaluable, summary: data?.summary && typeof data.summary === "object" ? data.summary : {} };
}

function dedupeFindings(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = `${row.rule_id}|${row.scope?.session_number || ""}|${row.scope?.grade || ""}|${row.scope?.pda_id || ""}|${norm(row.failure).slice(0, 120)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function summarize(findings, semantic, structural) {
  const critical = findings.filter(x => x.severity === "CRITICAL").length;
  const warnings = findings.filter(x => x.severity === "WARNING").length;
  let status = critical ? "BLOCKED" : warnings ? "NEEDS_ADJUSTMENT" : "PEDAGOGICALLY_COHERENT";
  if (semantic.degraded && status === "PEDAGOGICALLY_COHERENT") status = "NEEDS_ADJUSTMENT";
  let score = Math.max(0, 100 - critical * 15 - warnings * 4);
  if (semantic.degraded) score = Math.min(score, 79);
  const notEvaluable = uniqStrings([
    ...semantic.not_evaluable_rules,
    ...Object.entries(structural.rule_results).filter(([, r]) => r.status === "NOT_EVALUABLE").map(([id]) => id),
  ]);
  return { status, score, critical_count: critical, warning_count: warnings, not_evaluable_count: notEvaluable.length, not_evaluable_rules: notEvaluable };
}


export async function reviewPedagogically(input, { key, fetchImpl }) {
  const structural = structuralReview(input);
  const compact = compactPlan(input);
  const semanticRaw = await semanticReview(compact, key, fetchImpl);
  const semantic = { ...sanitizeSemantic(semanticRaw.data), degraded: semanticRaw.degraded, model: semanticRaw.model };
  const findings = dedupeFindings([...structural.findings, ...semantic.findings]);
  return {
    review_version: REVIEW_VERSION,
    mode: "shadow-review-only",
    mutates_plan: false,
    mutates_curriculum: false,
    ...summarize(findings, semantic, structural),
    findings,
    rule_results: structural.rule_results,
    semantic_review: { status: semantic.degraded ? "DEGRADED" : "OK", model: semantic.model, provider_failures: semanticRaw.failures.length },
    summary: semantic.summary,
  };
}
