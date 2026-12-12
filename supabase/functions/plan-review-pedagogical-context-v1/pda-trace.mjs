const array = value => Array.isArray(value) ? value : [];
const present = value => typeof value === "string" && value.trim().length > 0;
const ids = values => [...new Set(array(values).filter(value => typeof value === "string" && value.trim()).map(value => value.trim()))];
const sameSet = (left, right) => left.length === right.length && left.every(value => right.includes(value));

function sessionTrace(session) {
  if (Array.isArray(session?.activities) && (Array.isArray(session.pda_focus) ||
    session.activities.some(activity => Array.isArray(activity?.grade_participation)))) {
    const grades = session.activities.flatMap(activity => array(activity?.grade_participation));
    const claims = grades.flatMap(grade => array(grade?.pda_mobilization));
    const malformed = session.activities.some(activity => !Array.isArray(activity?.grade_participation)) ||
      grades.some(grade => !Array.isArray(grade?.pda_mobilization) ||
        grade.pda_mobilization.some(claim => !present(claim?.pda_id) ||
          !["WORKED", "DEVELOPING"].includes(claim?.status) ||
          (claim.status === "WORKED" && (!present(grade.student_action) || !present(grade.evidence)))));
    return {
      known: claims.length > 0 && !malformed,
      malformed,
      actual: ids(claims.map(claim => claim?.pda_id)),
      focus: Array.isArray(session.pda_focus) ? ids(session.pda_focus) : null,
      declared: Array.isArray(session.pda_ids) ? ids(session.pda_ids) : null,
    };
  }

  const actual = ids(array(session?.work_moments).flatMap(moment => [
    ...array(moment?.direct_teacher_pda_ids),
    ...array(moment?.other_blocks).flatMap(block => array(block?.pda_ids)),
    ...array(moment?.grade_tasks).flatMap(task => array(task?.pda_ids)),
  ]));
  return {
    known: actual.length > 0,
    actual,
    focus: null,
    declared: Array.isArray(session?.pda_ids) ? ids(session.pda_ids) : null,
  };
}

export function planPdaIds(plan) {
  const selected = ids(array(plan?.selected_pdas).map(row => row?.pda_id || row?.id));
  if (selected.length) return selected;

  return ids([
    ...array(plan?.pda_justifications).map(row => row?.pda_id),
    ...array(plan?.evaluation).map(row => row?.pda_id),
    ...array(plan?.sessions).flatMap(session => {
      const trace = sessionTrace(session);
      return [...(trace.declared || []), ...(trace.focus || []), ...trace.actual];
    }),
  ]);
}

export function pdaTraceReview(plan, authoritativeIds = []) {
  const selected = ids(authoritativeIds);
  const findings = [];
  const sessions = array(plan?.sessions);
  let evaluated = 0;
  let incomplete = 0;

  for (const session of sessions) {
    const { known, malformed, actual, focus, declared } = sessionTrace(session);
    const references = [...(declared || []), ...(focus || []), ...actual];
    const foreign = selected.length && references.some(id => !selected.includes(id));
    if (!known || (!focus && !declared)) {
      if (foreign) findings.push(finding("PDA-03", session, "Hay referencias a PDA fuera de la selección."));
      // A session confirmed to be transversal has empty mobilizations and no PDA claims.
      if (malformed || !focus || focus.length || declared?.length || actual.length) incomplete++;
      continue;
    }

    evaluated++;
    const overdeclared = declared && selected.length > 1 &&
      sameSet(declared, selected) && !sameSet(actual, selected);
    if (overdeclared) findings.push(finding("PDA-04", session, "Se declaran todos los PDA, pero las actividades respaldan sólo una parte."));
    const outsideFocus = focus && actual.some(id => !focus.includes(id));
    if (foreign || outsideFocus || (!overdeclared && declared && !sameSet(declared, actual))) {
      findings.push(finding("PDA-03", session, "La selección, el foco o la declaración no coincide con la movilización trazable."));
    }
  }

  const verified = evaluated > 0 && incomplete === 0;
  const results = Object.fromEntries(["PDA-03", "PDA-04"].map(ruleId => {
    const failed = findings.some(row => row.rule_id === ruleId);
    return [ruleId, {
      status: failed ? "FAIL" : verified ? "PASS" : "NOT_EVALUABLE",
      detail: failed ? "La trazabilidad contiene referencias inconsistentes." :
        verified ? "Se comprobó la trazabilidad disponible por sesión." : "Falta trazabilidad para comprobar la regla.",
    }];
  }));
  return { findings, results, status: findings.length ? "FAIL" : verified ? "PASS" : "NOT_EVALUABLE" };
}

function finding(ruleId, session, failure) {
  return {
    rule_id: ruleId,
    severity: "CRITICAL",
    status: "FAIL",
    scope: { session_number: Number(session?.session_number) || null },
    failure,
    pedagogical_reason: "La trazabilidad distingue lo previsto de lo realmente movilizado.",
    expected_behavior: "Conservar los PDA seleccionados y declarar sólo la movilización que se puede comprobar.",
    source: "DETERMINISTIC-CONTEXT-POSTCHECK",
  };
}

export function mergePdaTraceResults(trace, priorResults, findings) {
  return Object.fromEntries(Object.entries(trace.results).map(([id, result]) => {
    const prior = priorResults?.[id];
    if (prior?.status === 'FAIL') return [id, prior];
    if (array(findings).some(row => row?.rule_id === id && row.status === 'FAIL')) {
      return [id, { status: 'FAIL', detail: 'La revisión encontró una inconsistencia de trazabilidad.' }];
    }
    return [id, result];
  }));
}
