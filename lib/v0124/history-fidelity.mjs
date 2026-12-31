import { canonicalPlanHash } from '../v0125/blueprint-canonical-adapter.mjs';

const SUPABASE_URL = "https://dvcrwzxznuqongutnifn.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_a2rcBHsCpg2Nr1KE1I_o1A_j2lXRDoA";
const SNAPSHOT_URL = `${SUPABASE_URL}/functions/v1/persist-final-plan-snapshot-v1`;
export const SNAPSHOT_VERSION = "FINAL-PLAN-SNAPSHOT-V1";
export const TERMINAL_OUTCOME_VERSION = "R5-TERMINAL-OUTCOME-V1";

export function terminalOutcomeFromValidator(validator) {
  if (!validator || typeof validator !== "object" || finalSnapshotFromValidator(validator)) return null;
  const outcome = validator.r5_terminal_outcome;
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) return null;
  if (outcome.schema_version !== TERMINAL_OUTCOME_VERSION) return null;
  if (!["NEEDS_ADJUSTMENT", "FAILED"].includes(outcome.status)) return null;
  if (typeof outcome.reason !== "string" || !/^[A-Z][A-Z0-9_]{2,80}$/.test(outcome.reason)) return null;
  return Object.freeze({
    schema_version: outcome.schema_version,
    status: outcome.status,
    reason: outcome.reason,
    stage: typeof outcome.stage === "string" ? outcome.stage : null,
    revision: Number.isSafeInteger(outcome.revision) ? outcome.revision : null,
    recorded_at: typeof outcome.recorded_at === "string" ? outcome.recorded_at : null,
  });
}

export async function recordTerminalRunOutcome(authorization, { run_id, terminal_status, terminal_reason, stage = null, revision = null } = {}, { supabaseUrl = SUPABASE_URL, publishableKey = SUPABASE_PUBLISHABLE_KEY, fetchImpl = fetch } = {}) {
  const runId = String(run_id || "").trim();
  if (!authorization || !runId || !["NEEDS_ADJUSTMENT", "FAILED"].includes(terminal_status) || typeof terminal_reason !== "string") {
    return { status: "SKIPPED" };
  }
  try {
    const response = await fetchImpl(String(supabaseUrl).replace(/\/$/, "") + "/functions/v1/persist-final-plan-snapshot-v1", {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization, ...(publishableKey ? { apikey: publishableKey } : {}) },
      body: JSON.stringify({
        action: "record_terminal_outcome",
        run_id: runId,
        terminal_status,
        terminal_reason,
        ...(stage ? { stage } : {}),
        ...(Number.isSafeInteger(revision) ? { revision } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => null);
    const confirmed = response.ok && data?.ok === true && data.run_id === runId &&
      data.status === terminal_status && data.reason === terminal_reason &&
      ["TERMINAL_OUTCOME_RECORDED", "TERMINAL_OUTCOME_ALREADY_RECORDED"].includes(data.code);
    return confirmed ? { status: "RECORDED", code: data.code } : { status: "FAILED", code: data?.code || `HTTP_${response.status}` };
  } catch {
    return { status: "FAILED", code: "TERMINAL_OUTCOME_EXCEPTION" };
  }
}

export function finalSnapshotFromValidator(validator) {
  const snapshot = validator && typeof validator === "object" ? validator.final_output_snapshot : null;
  return snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : null;
}
function finalMetaFromValidator(validator) {
  return validator && typeof validator === "object" && validator.final_output_snapshot_meta && typeof validator.final_output_snapshot_meta === "object"
    ? validator.final_output_snapshot_meta : null;
}
export async function persistSnapshot(authorization, plan, { supabaseUrl = SUPABASE_URL, publishableKey = SUPABASE_PUBLISHABLE_KEY, fetchImpl = fetch, directProof } = {}) {
  const runId = String(plan?.run_id || "").trim();
  if (!authorization || !runId) return { status: "SKIPPED", reason: !authorization ? "NO_AUTH" : "NO_RUN_ID" };
  try {
    const response = await fetchImpl(String(supabaseUrl).replace(/\/$/, '') + "/functions/v1/persist-final-plan-snapshot-v1", {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization, ...(publishableKey ? { apikey: publishableKey } : {}) },
      body: JSON.stringify({ run_id: runId, snapshot: plan, ...(directProof?{direct_proof:directProof}:{}) }),
      signal: AbortSignal.timeout(25_000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof data?.code === "string" && /^[A-Z0-9_]{1,80}$/.test(data.code) ? data.code : null;
      console.error(JSON.stringify({ event: "final_snapshot_persist_failed", run_id: runId, status: response.status, code }));
      return { status: "FAILED", code: code || `HTTP_${response.status}` };
    }
    const expectedHash = canonicalPlanHash(plan);
    if (data?.run_id !== runId || data?.snapshot_version !== SNAPSHOT_VERSION ||
      !/^[0-9a-f]{64}$/i.test(String(data?.hash_sha256 || "")) ||
      String(data.hash_sha256).toLowerCase() !== expectedHash.toLowerCase()) {
      return { status: "FAILED", code: "SNAPSHOT_PERSIST_ACK_INVALID" };
    }

    // Confirm through the same teacher JWT and RLS before treating an ACK as
    // persistence. A service-side 201 alone is not enough to publish success.
    const query = new URLSearchParams({ select: "run_id,validator_json", run_id: `eq.${runId}`, limit: "1" });
    let readback;
    try {
      readback = await fetchImpl(String(supabaseUrl).replace(/\/$/, '') + `/rest/v1/plan_runs?${query}`, {
        method: "GET",
        redirect: "error",
        headers: {
          apikey: publishableKey || "",
          authorization,
          accept: "application/json",
          "accept-profile": "public",
        },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      return { status: "FAILED", code: "SNAPSHOT_READBACK_UNCONFIRMED" };
    }
    if (!readback.ok) return { status: "FAILED", code: "SNAPSHOT_READBACK_UNCONFIRMED" };
    const rows = await readback.json().catch(() => null);
    const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
    const saved = row?.validator_json?.final_output_snapshot;
    const savedMeta = row?.validator_json?.final_output_snapshot_meta;
    if (row?.run_id !== runId || !saved || savedMeta?.schema_version !== SNAPSHOT_VERSION ||
      String(savedMeta?.hash_sha256 || "").toLowerCase() !== expectedHash.toLowerCase() ||
      canonicalPlanHash(saved) !== expectedHash) {
      return { status: "FAILED", code: "SNAPSHOT_READBACK_UNCONFIRMED" };
    }
    return { status: "PERSISTED", hash: data?.hash_sha256 || "", version: data?.snapshot_version || SNAPSHOT_VERSION };
  } catch (error) {
    const name = ["AbortError", "TypeError", "Error"].includes(error?.name) ? error.name : "Error";
    console.error(JSON.stringify({ event: "final_snapshot_persist_exception", run_id: runId, error_name: name }));
    return { status: "FAILED", code: "SNAPSHOT_PERSIST_EXCEPTION" };
  }
}
export function applyFinalSnapshot(row) {
  if (!row || typeof row !== "object") return row;
  const snapshot = finalSnapshotFromValidator(row.validator_json);
  const meta = finalMetaFromValidator(row.validator_json);
  if (!snapshot) return { ...row, snapshot_source: "MODEL_OUTPUT_JSON", snapshot_meta: null };
  return { ...row, model_output_json: snapshot, snapshot_source: "FINAL_OUTPUT_SNAPSHOT", snapshot_meta: meta || { schema_version: SNAPSHOT_VERSION } };
}
async function fetchSnapshotRows(authorization, runIds) {
  if (!authorization || !runIds.length) return [];
  const ids = [...new Set(runIds.filter(id => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!ids.length) return [];
  const url = `${SUPABASE_URL}/rest/v1/plan_runs?select=run_id,validator_json&run_id=in.(${ids.join(",")})`;
  try {
    const response = await fetch(url, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization, accept: "application/json", "accept-profile": "public" },
      signal: AbortSignal.timeout(12_000),
    });
    const data = await response.json().catch(() => []);
    if (!response.ok) return [];
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}
function snapshotGrades(snapshot, fallback) {
  const products = Array.isArray(snapshot?.products) ? snapshot.products.map(x => Number(x?.grade)).filter(Number.isInteger) : [];
  const contributions = Array.isArray(snapshot?.methodology_engine?.integrated_project?.grade_contributions)
    ? snapshot.methodology_engine.integrated_project.grade_contributions.map(x => Number(x?.grade)).filter(Number.isInteger) : [];
  const values = [...new Set([...products, ...contributions])].sort((a, b) => a - b);
  return values.length ? values : fallback;
}
function snapshotTitle(snapshot, fallback) {
  return String(snapshot?.teacher_presentation?.project_title || snapshot?.methodology_engine?.integrated_project?.display_title || snapshot?.methodology_engine?.integrated_project?.title || fallback || "Planeación sin título").trim();
}
function enrichHistoryItem(item, snapshot, meta) {
  if (!snapshot) return { ...item, snapshot_source: "MODEL_OUTPUT_JSON" };
  const method = snapshot?.methodology_engine?.methodology_primary || {};
  return {
    ...item,
    title: snapshotTitle(snapshot, item?.title),
    grades: snapshotGrades(snapshot, item?.grades),
    session_count: Array.isArray(snapshot?.sessions) ? snapshot.sessions.length : item?.session_count,
    methodology_id: method?.id || item?.methodology_id || null,
    methodology_label: method?.label || item?.methodology_label || null,
    has_output: Array.isArray(snapshot?.sessions) ? snapshot.sessions.length > 0 : item?.has_output,
    base_run_id: snapshot?.base_run_id || item?.base_run_id || null,
    snapshot_source: "FINAL_OUTPUT_SNAPSHOT",
    snapshot_meta: meta || { schema_version: SNAPSHOT_VERSION },
  };
}
export async function enrichHistoryList(items, authorization) {
  if (!Array.isArray(items) || !items.length) return Array.isArray(items) ? items : [];
  const rows = await fetchSnapshotRows(authorization, items.map(x => String(x?.run_id || "")));
  const map = new Map(rows.map(row => [String(row?.run_id || ""), row]));
  return items.map(item => {
    const row = map.get(String(item?.run_id || ""));
    return enrichHistoryItem(item, finalSnapshotFromValidator(row?.validator_json), finalMetaFromValidator(row?.validator_json));
  });
}
