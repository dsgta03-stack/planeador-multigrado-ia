import {verifyDirectSnapshot} from '../_shared/direct-snapshot-proof.mjs';
import {
  MAX_SNAPSHOT_BYTES,
  SNAPSHOT_ALLOWED_RUN_STATUSES,
  SNAPSHOT_DIRECT_VERSION,
  SNAPSHOT_RUN_ENGINE,
  SNAPSHOT_RUN_RETRIEVAL_VERSION,
  SNAPSHOT_VERSION,
  TERMINAL_OUTCOME_VERSION,
  inspectStoredSnapshot,
  isRecoverableDirectRevisarRow,
  snapshotSha256,
  validateSnapshotRequest,
  validateTerminalOutcomeRequest,
} from "./contract.mjs";
import { planRunRequestHash } from "../_shared/plan-run-binding.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PLAN_RUN_TERMINAL_DB_STATUS = Object.freeze({
  NEEDS_ADJUSTMENT: "REVISAR",
  FAILED: "ERROR",
});
const response = (status, body, headers) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
});
const fail = (status, code) => response(status, { code });

async function readBoundedBody(req) {
  const contentLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_SNAPSHOT_BYTES) throw new Error("SNAPSHOT_TOO_LARGE");
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_SNAPSHOT_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error("SNAPSHOT_TOO_LARGE");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function resolveSavedState(row, hash, userId, runId, snapshot = null) {
  if (!row || row.run_id?.toLowerCase() !== runId.toLowerCase() || row.user_id?.toLowerCase() !== userId.toLowerCase()) {
    return { kind: "NOT_FOUND" };
  }
  if (row.engine_version !== SNAPSHOT_RUN_ENGINE || row.retrieval_version !== SNAPSHOT_RUN_RETRIEVAL_VERSION) {
    return { kind: "CONFLICT", code: "PLAN_RUN_VERSION_CONFLICT" };
  }
  if (!/^[0-9a-f]{64}$/i.test(String(row.request_hash || ""))) return { kind: "CONFLICT", code: "PLAN_RUN_BINDING_INVALID" };
  let requestHash;
  try { requestHash = await planRunRequestHash(row.input_json); }
  catch { return { kind: "CONFLICT", code: "PLAN_RUN_BINDING_INVALID" }; }
  if (requestHash !== row.request_hash.toLowerCase()) return { kind: "CONFLICT", code: "PLAN_RUN_BINDING_INVALID" };
  const recoverableDirect = isRecoverableDirectRevisarRow(row, snapshot);
  if (!SNAPSHOT_ALLOWED_RUN_STATUSES.includes(row.status) && !recoverableDirect) return { kind: "CONFLICT", code: "PLAN_RUN_STATUS_NOT_FINALIZABLE" };
  const validator = row.validator_json == null ? {} : row.validator_json;
  if (typeof validator !== "object" || Array.isArray(validator)) return { kind: "CONFLICT", code: "VALIDATOR_STATE_INVALID" };
  const stored = inspectStoredSnapshot(validator, hash);
  if (stored.state === "SAME") {
    const actualHash = await snapshotSha256(stored.snapshot);
    if (actualHash !== stored.hash.toLowerCase()) return { kind: "CONFLICT", code: "FINAL_SNAPSHOT_INTEGRITY_FAILED" };
    return { kind: actualHash === hash.toLowerCase() ? "EXISTING" : "CONFLICT", hash: actualHash, code: "FINAL_SNAPSHOT_ALREADY_CONFIRMED" };
  }
  if (stored.state === "DIFFERENT") {
    const actualHash = await snapshotSha256(stored.snapshot);
    return { kind: "CONFLICT", code: actualHash === stored.hash.toLowerCase() ? "FINAL_SNAPSHOT_ALREADY_CONFIRMED" : "FINAL_SNAPSHOT_INTEGRITY_FAILED" };
  }
  if (stored.state !== "EMPTY") return { kind: "CONFLICT", code: "FINAL_SNAPSHOT_STATE_INVALID" };
  return { kind: "EMPTY", validator, recoveredDirect: recoverableDirect };
}

/** @param {{createRuntime?: () => Promise<any> | any, now?: () => string, logger?: (event: Record<string, string>) => void}} options */
export function createPersistFinalSnapshotHandler({ createRuntime, now = () => new Date().toISOString(), logger = () => {} } = {}) {
  if (typeof createRuntime !== "function") throw new Error("SNAPSHOT_RUNTIME_FACTORY_REQUIRED");

  return async function handle(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    if (req.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED");

    const authorization = req.headers.get("authorization") || "";
    const match = /^Bearer ([^\s]{1,8192})$/i.exec(authorization);
    if (!match) return fail(401, "AUTH_REQUIRED");

    let runtime;
    try {
      runtime = await createRuntime();
    } catch {
      return fail(503, "SNAPSHOT_RUNTIME_UNAVAILABLE");
    }
    if (!runtime || runtime.projectUrl !== runtime.expectedProjectUrl) {
      return fail(404, "SNAPSHOT_FUNCTION_LAB_ONLY");
    }
    if (!runtime.authClient || !runtime.store) return fail(503, "SNAPSHOT_RUNTIME_CONFIGURATION_REQUIRED");

    let userId;
    try {
      const auth = await runtime.authClient.auth.getUser(match[1]);
      userId = auth?.data?.user?.id;
      if (auth?.error?.code === "AUTH_LOOKUP_UNAVAILABLE") return fail(503, "AUTH_LOOKUP_UNAVAILABLE");
      if (auth?.error || typeof userId !== "string" || !UUID.test(userId)) return fail(401, "AUTHENTICATED_USER_REQUIRED");
    } catch {
      return fail(503, "AUTH_LOOKUP_UNAVAILABLE");
    }

    let raw;
    try {
      raw = await readBoundedBody(req);
    } catch (error) {
      if (error?.message === "SNAPSHOT_TOO_LARGE") return fail(413, "SNAPSHOT_TOO_LARGE");
      return fail(400, "INVALID_BODY");
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, "INVALID_BODY");
    }
    if (body?.action === "record_terminal_outcome") {
      const invalidTerminal = validateTerminalOutcomeRequest(body);
      if (invalidTerminal) return fail(400, invalidTerminal);
      const runId = body.run_id;
      const dbTerminalStatus = PLAN_RUN_TERMINAL_DB_STATUS[body.terminal_status];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let row;
        try { row = await runtime.store.readOwned({ runId, userId }); }
        catch { logger({ event: "terminal_outcome_store_error", phase: "READ" }); return fail(502, "SNAPSHOT_LOOKUP_FAILED"); }
        if (!row || row.run_id?.toLowerCase() !== runId.toLowerCase() || row.user_id?.toLowerCase() !== userId.toLowerCase()) {
          return fail(404, "PLAN_NOT_FOUND");
        }
        if (row.engine_version !== SNAPSHOT_RUN_ENGINE || row.retrieval_version !== SNAPSHOT_RUN_RETRIEVAL_VERSION) {
          return fail(409, "PLAN_RUN_VERSION_CONFLICT");
        }
        const validator = row.validator_json == null ? {} : row.validator_json;
        if (typeof validator !== "object" || Array.isArray(validator)) return fail(409, "VALIDATOR_STATE_INVALID");
        if (Object.hasOwn(validator, "final_output_snapshot")) return fail(409, "FINAL_SNAPSHOT_ALREADY_CONFIRMED");
        const existingOutcome = validator.r5_terminal_outcome;
        if (existingOutcome?.schema_version === TERMINAL_OUTCOME_VERSION &&
            existingOutcome.status === body.terminal_status &&
            existingOutcome.reason === body.terminal_reason &&
            row.status === dbTerminalStatus) {
          return response(200, { ok: true, code: "TERMINAL_OUTCOME_ALREADY_RECORDED", run_id: runId, status: body.terminal_status, db_status: row.status, reason: existingOutcome.reason });
        }
        if (row.status !== "GENERATING") return fail(409, "PLAN_RUN_STATUS_NOT_FINALIZABLE");
        const recordedAt = now();
        const nextValidator = {
          ...validator,
          r5_terminal_outcome: {
            schema_version: TERMINAL_OUTCOME_VERSION,
            status: body.terminal_status,
            reason: body.terminal_reason,
            stage: body.stage ?? null,
            revision: body.revision ?? null,
            recorded_at: recordedAt,
          },
        };
        let updated = false;
        try {
          updated = await runtime.store.compareAndSet({
            runId,
            userId,
            expectedValidator: row.validator_json ?? null,
            expectedRun: {
              status: row.status,
              engineVersion: row.engine_version,
              retrievalVersion: row.retrieval_version,
              requestHash: row.request_hash,
              inputJson: row.input_json,
            },
            nextValidator,
            nextStatus: dbTerminalStatus,
            updatedAt: recordedAt,
          });
        } catch {
          logger({ event: "terminal_outcome_store_error", phase: "WRITE" });
          return fail(502, "TERMINAL_OUTCOME_PERSIST_FAILED");
        }
        if (updated) {
          return response(200, { ok: true, code: "TERMINAL_OUTCOME_RECORDED", run_id: runId, status: body.terminal_status, db_status: dbTerminalStatus, reason: body.terminal_reason });
        }
      }
      return fail(409, "TERMINAL_OUTCOME_WRITE_CONFLICT");
    }

    const invalid = validateSnapshotRequest(body);
    if (invalid) return fail(invalid === "SNAPSHOT_TOO_LARGE" ? 413 : 400, invalid);

    const runId = body.run_id;
    const snapshot = body.snapshot;
    const hash = await snapshotSha256(snapshot);

    // Compare-and-set loop preserves concurrent validator_json fields and the
    // owner predicate is re-applied both on every read and on the atomic write.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let row;
      try {
        row = await runtime.store.readOwned({ runId, userId });
      } catch {
        logger({ event: "snapshot_store_error", phase: "READ" });
        return fail(502, "SNAPSHOT_LOOKUP_FAILED");
      }
      if (!row) return fail(404, "PLAN_NOT_FOUND");

      const state = await resolveSavedState(row, hash, userId, runId, snapshot);
      if (state.kind === "NOT_FOUND") return fail(404, "PLAN_NOT_FOUND");
      if (state.kind === "CONFLICT") return fail(409, state.code);
      if (state.kind === "EXISTING") {
        return response(200, { ok: true, code: "SNAPSHOT_ALREADY_CONFIRMED", run_id: runId, snapshot_version: SNAPSHOT_VERSION, hash_sha256: state.hash });
      }

      const capturedAt = now();
      const isDirect = row.input_json?.direct_version === SNAPSHOT_DIRECT_VERSION;
      if(isDirect || snapshot.engine_version === SNAPSHOT_DIRECT_VERSION){
        const proven = isDirect && snapshot.engine_version === SNAPSHOT_DIRECT_VERSION &&
          await verifyDirectSnapshot(runtime.directProofKey, body.direct_proof, {
            owner: userId, run: runId, input: row.request_hash.toLowerCase(), snapshot: hash,
          });
        if(!proven)return fail(403, "DIRECT_SNAPSHOT_PROVENANCE_REQUIRED");
      }
      const priorOutcome = state.validator.r5_terminal_outcome;
      const priorHistory = Array.isArray(state.validator.r5_terminal_outcome_history)
        ? state.validator.r5_terminal_outcome_history
        : [];
      const recoveryMeta = state.recoveredDirect ? {
        r5_terminal_outcome_history: [...priorHistory, priorOutcome],
        direct_recovery: {
          recovered_from_status: "REVISAR",
          recovered_from_reason: priorOutcome.reason,
          original_recorded_at: priorOutcome.recorded_at ?? null,
          recovered_at: capturedAt,
        },
      } : {};
      const completionKind = snapshot?.engine_version === SNAPSHOT_DIRECT_VERSION
        ? "DIRECT_PERSISTED_PENDING_TEACHER_REVIEW"
        : "PIPELINE_SNAPSHOT_PERSISTED";
      const nextValidator = {
        ...state.validator,
        ...recoveryMeta,
        final_output_snapshot: snapshot,
        final_output_snapshot_meta: {
          schema_version: SNAPSHOT_VERSION,
          hash_sha256: hash,
          captured_at: capturedAt,
          source: "VISIBLE_HTTP_RESPONSE",
          completion_kind: completionKind,
          pedagogical_approval: false,
          ...(isDirect?{direct_provenance:{context:body.direct_proof.context,contract:body.direct_proof.contract,receipt:body.direct_proof.receipt}}:{}),
        },
      };
      let updated;
      try {
        updated = await runtime.store.compareAndSet({
          runId,
          userId,
          expectedValidator: row.validator_json ?? null,
          expectedRun: {
            status: row.status,
            engineVersion: row.engine_version,
            retrievalVersion: row.retrieval_version,
            requestHash: row.request_hash,
            inputJson: row.input_json,
          },
          nextValidator,
          ...(row.status !== "APROBADO" ? { nextStatus: "APROBADO" } : {}),
          updatedAt: capturedAt,
        });
      } catch {
        // A failed response can follow a committed write. Read once and report
        // success only when the exact hash is durably present.
        try {
          const after = await runtime.store.readOwned({ runId, userId });
          const reconciled = after && await resolveSavedState(after, hash, userId, runId, snapshot);
          if (reconciled?.kind === "EXISTING") {
            return response(200, { ok: true, code: "SNAPSHOT_ALREADY_CONFIRMED", run_id: runId, snapshot_version: SNAPSHOT_VERSION, hash_sha256: reconciled.hash });
          }
        } catch { /* Keep the result unconfirmed; never infer a commit. */ }
        logger({ event: "snapshot_store_error", phase: "WRITE_UNCONFIRMED" });
        return fail(503, "SNAPSHOT_WRITE_UNCONFIRMED");
      }
      if (updated) {
        return response(201, { ok: true, code: "SNAPSHOT_CREATED", run_id: runId, snapshot_version: SNAPSHOT_VERSION, hash_sha256: hash });
      }
      // A competing write changed validator_json. Re-read and classify it;
      // a finalized different snapshot is never overwritten.
    }

    return fail(409, "SNAPSHOT_CONCURRENT_MODIFICATION");
  };
}
