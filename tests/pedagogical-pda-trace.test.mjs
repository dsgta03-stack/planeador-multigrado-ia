import test from "node:test";
import assert from "node:assert/strict";
import { mergePdaTraceResults, pdaTraceReview, planPdaIds } from "../supabase/functions/plan-review-pedagogical-context-v1/pda-trace.mjs";

const activity = (pda_id, status = "WORKED") => ({
  grade_participation: [{ student_action: "Registra observaciones.", evidence: "Tabla de observaciones.", pda_mobilization: [{ pda_id, status }] }],
});
const planOf = (row) => ({ sessions: [{ session_number: 1, ...row }] });

test("canonical focus is eligibility, and actual activities establish mobilization", () => {
  const plan = planOf({ pda_focus: ["PDA-A", "PDA-B"], activities: [activity("PDA-A", "DEVELOPING")] });
  assert.equal(pdaTraceReview(plan, ["PDA-A", "PDA-B"]).status, "PASS");
  assert.deepEqual(planPdaIds(plan), ["PDA-A", "PDA-B"]);
  const invalid = planOf({ pda_focus: ["PDA-A"], activities: [activity("PDA-B")] });
  assert.equal(pdaTraceReview(invalid, ["PDA-A", "PDA-B"]).results["PDA-03"].status, "FAIL");
});

test("no session evidence cannot be converted to a deterministic pass", () => {
  for (const plan of [
    planOf({ pda_focus: ["PDA-A"], activities: [] }),
    planOf({ pda_ids: ["PDA-A"], work_moments: [] }),
    planOf({ pda_focus: ["PDA-A"], activities: [{ grade_participation: [{ pda_mobilization: [{ pda_id: "PDA-A", status: "WORKED" }] }] }] }),
    planOf({ pda_focus: ["PDA-A"], activities: [activity("PDA-A", "UNRECOGNIZED")] }),
  ]) {
    const result = pdaTraceReview(plan, ["PDA-A"]);
    assert.equal(result.status, "NOT_EVALUABLE");
    assert.equal(result.results["PDA-03"].status, "NOT_EVALUABLE");
    assert.equal(result.results["PDA-04"].status, "NOT_EVALUABLE");
  }
});

test("historical evidence remains readable and overdeclaration is rejected", () => {
  const plan = planOf({ pda_ids: ["PDA-A"], activities: [{ title: "Actividad histórica" }], work_moments: [{ direct_teacher_pda_ids: ["PDA-A"] }] });
  assert.equal(pdaTraceReview(plan, ["PDA-A", "PDA-B"]).status, "PASS");
  plan.sessions[0].pda_ids.push("PDA-B");
  assert.equal(pdaTraceReview(plan, ["PDA-A", "PDA-B"]).results["PDA-04"].status, "FAIL");
});

test('structural trace does not overwrite a semantic rejection', () => {
  const trace = pdaTraceReview(planOf({pda_focus:['PDA-A'],activities:[activity('PDA-A')]}), ['PDA-A']);
  const before = {'PDA-03': {status:'FAIL',detail:'Core rejection'}};
  const result = mergePdaTraceResults(trace,before,[{rule_id:'PDA-04',status:'FAIL'}]);
  assert.equal(result['PDA-03'].status,'FAIL');
  assert.equal(result['PDA-04'].status,'FAIL');
  assert.equal(trace.results['PDA-03'].status,'PASS');
});
