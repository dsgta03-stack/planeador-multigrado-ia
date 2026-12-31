import { PLAN_RUN_ENGINE, PLAN_RUN_PREFLIGHT_VERSION } from "../_shared/plan-run-binding.mjs";

export const SNAPSHOT_VERSION = "FINAL-PLAN-SNAPSHOT-V1";
export const TERMINAL_OUTCOME_VERSION = "R5-TERMINAL-OUTCOME-V1";
export const TERMINAL_OUTCOME_STATUSES = Object.freeze(["NEEDS_ADJUSTMENT", "FAILED"]);
export const LAB_PROJECT_URL = "https://uttzuegoegquowakyfoh.supabase.co";
export const MAX_SNAPSHOT_BYTES = 2_000_000;
export const SNAPSHOT_RUN_ENGINE = PLAN_RUN_ENGINE;
export const SNAPSHOT_RUN_RETRIEVAL_VERSION = PLAN_RUN_PREFLIGHT_VERSION;
export const SNAPSHOT_ALLOWED_RUN_STATUSES = Object.freeze(["GENERATING", "VALIDATING", "APROBADO"]);
export const SNAPSHOT_DIRECT_VERSION = "MULTIPLAN_DIRECT_LAB_V1";
export const SNAPSHOT_RECOVERABLE_DIRECT_REASONS = Object.freeze(["DIRECT_LTG_COVERAGE", "DIRECT_TIMING", "DIRECT_RESULT_UNCERTAIN"]);
export const SNAPSHOT_CONDITIONAL_RECOVERABLE_DIRECT_REASONS = Object.freeze(["DIRECT_GRADES", "DIRECT_AUTONOMOUS_COVERAGE"]);

export function hasVerifiedRotationReconciliation(snapshot) {
  const adjustments = snapshot?.traceability?.rotation_adjustments;
  if (!Array.isArray(adjustments) || adjustments.length === 0) return false;
  return adjustments.every((a) =>
    a &&
    typeof a === "object" &&
    Number.isSafeInteger(a.session) && a.session >= 1 &&
    Number.isSafeInteger(a.grade) && a.grade >= 1 && a.grade <= 6 &&
    Number.isSafeInteger(a.resolved_rotation) && a.resolved_rotation >= 1 &&
    a.resolved_rotation !== a.original_rotation &&
    a.reason === "UNIQUE_DIRECT_ROTATION_RECONCILIATION"
  );
}

export function hasVerifiedAutonomousReconciliation(snapshot) {
  const adjustments = snapshot?.traceability?.autonomous_adjustments;
  if (!Array.isArray(adjustments) || adjustments.length === 0) return false;
  return adjustments.every((a) =>
    a &&
    typeof a === "object" &&
    Number.isSafeInteger(a.session) && a.session >= 1 &&
    typeof a.mission_id === "string" && /^M\d+$/.test(a.mission_id) &&
    Array.isArray(a.grades) && a.grades.length > 0 && a.grades.every((g) => Number.isSafeInteger(g) && g >= 1 && g <= 6) &&
    ["antes_de_directa", "despues_de_directa"].includes(a.original_when) &&
    a.resolved_when === "mientras_esperan" &&
    Array.isArray(a.uncovered_rotations) && a.uncovered_rotations.length > 0 &&
    a.reason === "UNIQUE_AUTONOMOUS_MISSION_CONTINUOUS_RECONCILIATION"
  );
}

export function isRecoverableDirectRevisarRow(row, snapshot = null) {
  if (row?.status !== "REVISAR") return false;
  if (row?.input_json?.direct_version !== SNAPSHOT_DIRECT_VERSION) return false;
  const validator = row?.validator_json;
  if (!validator || typeof validator !== "object" || Array.isArray(validator)) return false;
  if (Object.hasOwn(validator, "final_output_snapshot") || Object.hasOwn(validator, "final_output_snapshot_meta")) return false;
  const outcome = validator.r5_terminal_outcome;
  if (!(
    outcome &&
    outcome.schema_version === TERMINAL_OUTCOME_VERSION &&
    outcome.stage === "DIRECT_AUTHORING" &&
    outcome.status === "NEEDS_ADJUSTMENT"
  )) {
    return false;
  }
  if (SNAPSHOT_RECOVERABLE_DIRECT_REASONS.includes(outcome.reason)) return true;
  if (outcome.reason === "DIRECT_GRADES") return hasVerifiedRotationReconciliation(snapshot);
  if (outcome.reason === "DIRECT_AUTONOMOUS_COVERAGE") return hasVerifiedAutonomousReconciliation(snapshot);
  return false;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;

export function canonicalSnapshotJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("SNAPSHOT_NON_JSON_VALUE");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalSnapshotJson).join(",")}]`;
  if (typeof value === "object") {
    const object = value;
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalSnapshotJson(object[key])}`).join(",")}}`;
  }
  throw new Error("SNAPSHOT_NON_JSON_VALUE");
}

export async function snapshotSha256(value) {
  const bytes = new TextEncoder().encode(canonicalSnapshotJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function validateSnapshotRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "INVALID_BODY";
  if (Object.keys(body).some(key => !["run_id", "snapshot", "direct_proof"].includes(key))) return "INVALID_BODY_FIELDS";
  if (typeof body.run_id !== "string" || !UUID.test(body.run_id)) return "INVALID_RUN_ID";
  const snapshot = body.snapshot;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return "SNAPSHOT_REQUIRED";
  if (typeof snapshot.run_id !== "string" || snapshot.run_id.toLowerCase() !== body.run_id.toLowerCase()) return "SNAPSHOT_RUN_ID_MISMATCH";
  if (!Array.isArray(snapshot.sessions) || snapshot.sessions.length === 0) return "FINAL_SNAPSHOT_REQUIRED";
  try {
    const encoded = canonicalSnapshotJson(snapshot);
    if (new TextEncoder().encode(encoded).byteLength > MAX_SNAPSHOT_BYTES) return "SNAPSHOT_TOO_LARGE";
  } catch {
    return "SNAPSHOT_INVALID";
  }
  return null;
}

export function validateTerminalOutcomeRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "INVALID_BODY";
  const allowed = ["action", "run_id", "terminal_status", "terminal_reason", "stage", "revision"];
  if (Object.keys(body).some(key => !allowed.includes(key))) return "INVALID_BODY_FIELDS";
  if (body.action !== "record_terminal_outcome") return "INVALID_ACTION";
  if (typeof body.run_id !== "string" || !UUID.test(body.run_id)) return "INVALID_RUN_ID";
  if (typeof body.terminal_status !== "string" || !TERMINAL_OUTCOME_STATUSES.includes(body.terminal_status)) return "INVALID_TERMINAL_STATUS";
  if (typeof body.terminal_reason !== "string" || !/^[A-Z][A-Z0-9_]{2,80}$/.test(body.terminal_reason)) return "INVALID_TERMINAL_REASON";
  if (body.stage != null && (typeof body.stage !== "string" || !/^[A-Z][A-Z0-9_]{2,60}$/.test(body.stage))) return "INVALID_TERMINAL_STAGE";
  if (body.revision != null && (!Number.isSafeInteger(body.revision) || body.revision < 0)) return "INVALID_TERMINAL_REVISION";
  return null;
}

export function validSha256(value) {
  return typeof value === "string" && SHA256.test(value);
}

export function inspectStoredSnapshot(validator, expectedHash) {
  if (!validator || typeof validator !== "object" || Array.isArray(validator)) return { state: "INVALID" };
  const hasSnapshot = Object.hasOwn(validator, "final_output_snapshot");
  const hasMeta = Object.hasOwn(validator, "final_output_snapshot_meta");
  if (!hasSnapshot && !hasMeta) return { state: "EMPTY" };
  if (!hasSnapshot || !hasMeta) return { state: "INCOMPLETE" };

  const snapshot = validator.final_output_snapshot;
  const meta = validator.final_output_snapshot_meta;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) || !meta || typeof meta !== "object" || Array.isArray(meta)) {
    return { state: "INVALID" };
  }
  if (meta.schema_version !== SNAPSHOT_VERSION || !validSha256(meta.hash_sha256)) return { state: "INVALID" };
  return { state: meta.hash_sha256.toLowerCase() === expectedHash.toLowerCase() ? "SAME" : "DIFFERENT", snapshot, hash: meta.hash_sha256 };
}
