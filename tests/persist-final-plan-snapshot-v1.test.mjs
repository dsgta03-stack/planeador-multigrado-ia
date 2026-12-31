import {randomBytes} from 'node:crypto';
import {signDirectSnapshot} from '../supabase/functions/_shared/direct-snapshot-proof.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createPersistFinalSnapshotHandler } from "../supabase/functions/persist-final-plan-snapshot-v1/handler.mjs";
import { createPostgrestSnapshotStore } from "../supabase/functions/persist-final-plan-snapshot-v1/postgrest-store.mjs";
import { persistSnapshot } from "../lib/v0124/history-fidelity.mjs";
import { canonicalPlanHash } from "../lib/v0125/blueprint-canonical-adapter.mjs";
import { PLAN_RUN_ENGINE, PLAN_RUN_PREFLIGHT_VERSION, planRunRequestHash } from "../supabase/functions/initialize-plan-run-v1/contract.mjs";
import {
  LAB_PROJECT_URL,
  SNAPSHOT_RUN_ENGINE,
  SNAPSHOT_RUN_RETRIEVAL_VERSION,
  SNAPSHOT_VERSION,
  snapshotSha256,
} from "../supabase/functions/persist-final-plan-snapshot-v1/contract.mjs";

const directProofKey=randomBytes(32).toString('base64url');
const runId = "4a9f316e-868c-4c0e-8dd3-582e4c44eb01";
const ownerA = "aec03c58-fc1f-41cc-8d25-e90d9815e480";
const ownerB = "b1a56065-b7f1-4c5c-8efc-92e3ddf992b0";
const runInput = { grades: [5], lab_fixture: "snapshot-test" };
const validRunRequestHash = await planRunRequestHash(runInput);
const snapshot = { run_id: runId, project: { title: "LAB synthetic" }, sessions: [{ session_number: 1, activities: [{ title: "Synthetic" }] }] };
const clone = value => value == null ? value : structuredClone(value);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function setup({
  owner = ownerA,
  validator = { internal_checkpoint: { revision: 3 } },
  status = "GENERATING",
  engineVersion = SNAPSHOT_RUN_ENGINE,
  retrievalVersion = SNAPSHOT_RUN_RETRIEVAL_VERSION,
  requestHash = validRunRequestHash,
  inputJson = runInput,
  afterCommitAckLoss = false,
} = {}) {
  const state = { row: {
    run_id: runId, user_id: owner, status, engine_version: engineVersion,
    retrieval_version: retrievalVersion, request_hash: requestHash,
    input_json: clone(inputJson), validator_json: clone(validator), updated_at: "old",
  }, writes: 0, reads: 0 };
  const tokens = new Map([["token-a", ownerA], ["token-b", ownerB]]);
  const authClient = { auth: { getUser: async token => tokens.has(token)
    ? { data: { user: { id: tokens.get(token) } }, error: null }
    : { data: { user: null }, error: new Error("invalid") } } };
  let loseAck = afterCommitAckLoss;
  const store = {
    async readOwned({ runId: requestedRun, userId }) {
      state.reads += 1;
      if (requestedRun !== state.row.run_id || userId !== state.row.user_id) return null;
      return clone(state.row);
    },
    async compareAndSet({ runId: requestedRun, userId, expectedValidator, expectedRun, nextValidator, nextStatus, updatedAt }) {
      if (requestedRun !== state.row.run_id || userId !== state.row.user_id || !sameJson(state.row.validator_json, expectedValidator)) return false;
      if (state.row.status !== expectedRun.status || state.row.engine_version !== expectedRun.engineVersion ||
        state.row.retrieval_version !== expectedRun.retrievalVersion || state.row.request_hash !== expectedRun.requestHash ||
        !sameJson(state.row.input_json, expectedRun.inputJson)) return false;
      if (Object.hasOwn(state.row.validator_json || {}, "final_output_snapshot")) return false;
      state.row.validator_json = clone(nextValidator);
      if (nextStatus) state.row.status = nextStatus;
      state.row.updated_at = updatedAt;
      state.writes += 1;
      if (loseAck) { loseAck = false; throw new Error("simulated ACK lost after commit"); }
      return true;
    },
  };
  const logs = [];
  const handler = createPersistFinalSnapshotHandler({
    createRuntime: async () => ({ projectUrl: LAB_PROJECT_URL, expectedProjectUrl: LAB_PROJECT_URL, authClient, store, directProofKey }),
    now: () => "2026-12-02T12:00:00.000Z",
    logger: event => logs.push(event),
  });
  return { handler, state, logs };
}

function request({ token = "token-a", body = { run_id: runId, snapshot } } = {}) {
  return new Request("https://uttzuegoegquowakyfoh.supabase.co/functions/v1/persist-final-plan-snapshot-v1", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const result = async response => ({ status: response.status, body: await response.json() });

test("creates immutable snapshot with canonical SHA-256; identical retry is idempotent", async () => {
  const { handler, state } = setup();
  const first = await result(await handler(request()));
  assert.equal(first.status, 201);
  assert.equal(first.body.code, "SNAPSHOT_CREATED");
  assert.equal(first.body.hash_sha256, canonicalPlanHash(snapshot));
  assert.deepEqual(state.row.validator_json.internal_checkpoint, { revision: 3 });
  assert.deepEqual(state.row.validator_json.final_output_snapshot, snapshot);
  assert.equal(state.row.validator_json.final_output_snapshot_meta.schema_version, SNAPSHOT_VERSION);
  assert.equal(state.row.status, "APROBADO");
  assert.equal(state.row.validator_json.final_output_snapshot_meta.pedagogical_approval, false);
  assert.equal(state.row.validator_json.final_output_snapshot_meta.completion_kind, "PIPELINE_SNAPSHOT_PERSISTED");

  const repeated = await result(await handler(request()));
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.code, "SNAPSHOT_ALREADY_CONFIRMED");
  assert.equal(repeated.body.hash_sha256, first.body.hash_sha256);
  assert.equal(state.writes, 1);
});

test("a different final snapshot cannot overwrite the confirmed snapshot", async () => {
  const { handler, state } = setup();
  assert.equal((await handler(request())).status, 201);
  const changed = { ...snapshot, project: { title: "Changed" } };
  const response = await result(await handler(request({ body: { run_id: runId, snapshot: changed } })));
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "FINAL_SNAPSHOT_ALREADY_CONFIRMED");
  assert.deepEqual(state.row.validator_json.final_output_snapshot, snapshot);
  assert.equal(state.writes, 1);
});

test("corrupt stored snapshot hash is rejected and never repaired by overwrite", async () => {
  const corrupt = { ...snapshot, project: { title: "altered after save" } };
  const validator = {
    final_output_snapshot: corrupt,
    final_output_snapshot_meta: { schema_version: SNAPSHOT_VERSION, hash_sha256: canonicalPlanHash(snapshot) },
  };
  const { handler, state } = setup({ validator });
  const response = await result(await handler(request()));
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "FINAL_SNAPSHOT_INTEGRITY_FAILED");
  assert.equal(state.writes, 0);
});

test("a valid JWT for another teacher cannot persist or discover this run", async () => {
  const { handler, state } = setup();
  const response = await result(await handler(request({ token: "token-b" })));
  assert.equal(response.status, 404);
  assert.equal(response.body.code, "PLAN_NOT_FOUND");
  assert.equal(state.writes, 0);
});

test("only an initialized, version-bound and finalizable plan_run accepts a snapshot", async () => {
  for (const options of [
    { status: "PREPARED" },
    { status: "ERROR" },
    { engineVersion: "OTHER_ENGINE" },
    { retrievalVersion: "OTHER_RETRIEVAL" },
    { requestHash: "not-a-sha256" },
  ]) {
    const { handler, state } = setup(options);
    const response = await result(await handler(request()));
    assert.equal(response.status, 409);
    assert.equal(state.writes, 0);
  }
  const alreadyApproved = setup({ status: "APROBADO" });
  assert.equal((await alreadyApproved.handler(request())).status, 201);
  const changedInput = setup({ inputJson: { grades: [4], lab_fixture: "other" } });
  assert.equal((await changedInput.handler(request())).status, 409);
  assert.equal(changedInput.state.writes, 0);
});

test("unauthenticated and invalid JWT requests are rejected before storage", async () => {
  const { handler, state } = setup();
  const noAuth = await handler(new Request("https://lab.invalid", { method: "POST", body: JSON.stringify({ run_id: runId, snapshot }) }));
  assert.equal(noAuth.status, 401);
  const invalid = await result(await handler(request({ token: "bad" })));
  assert.equal(invalid.status, 401);
  assert.equal(state.reads, 0);
  assert.equal(state.writes, 0);
});

test("Auth transport failure is distinguished from an invalid JWT and fails closed", async () => {
  let reads = 0;
  const handler = createPersistFinalSnapshotHandler({ createRuntime: async () => ({
    projectUrl: LAB_PROJECT_URL,
    expectedProjectUrl: LAB_PROJECT_URL,
    authClient: { auth: { getUser: async () => ({ data: { user: null }, error: { code: "AUTH_LOOKUP_UNAVAILABLE" } }) } },
    store: { readOwned: async () => { reads += 1; return null; } },
  }) });
  const response = await result(await handler(request()));
  assert.equal(response.status, 503);
  assert.equal(response.body.code, "AUTH_LOOKUP_UNAVAILABLE");
  assert.equal(reads, 0);
});

test("request cannot replace server-owned identity, run id, hash, or version", async () => {
  const { handler, state } = setup();
  for (const body of [
    { run_id: runId, snapshot, user_id: ownerB },
    { run_id: runId, snapshot: { ...snapshot, run_id: ownerB } },
    { run_id: runId, snapshot: { ...snapshot, sessions: [] } },
  ]) {
    const response = await handler(request({ body }));
    assert.equal(response.status, 400);
  }
  assert.equal(state.writes, 0);
});

test("oversized snapshot is rejected before storage", async () => {
  const { handler, state } = setup();
  const oversized = { run_id: runId, snapshot: { ...snapshot, sessions: [{ content: "x".repeat(2_000_010) }] } };
  const response = await result(await handler(request({ body: oversized })));
  assert.equal(response.status, 413);
  assert.equal(response.body.code, "SNAPSHOT_TOO_LARGE");
  assert.equal(state.reads, 0);
  assert.equal(state.writes, 0);
});

test("ACK lost after COMMIT reconciles the same durable hash without a second write", async () => {
  const { handler, state, logs } = setup({ afterCommitAckLoss: true });
  const response = await result(await handler(request()));
  assert.equal(response.status, 200);
  assert.equal(response.body.code, "SNAPSHOT_ALREADY_CONFIRMED");
  assert.equal(response.body.hash_sha256, canonicalPlanHash(snapshot));
  assert.equal(state.writes, 1);
  assert.equal(logs.length, 0);
});

test("concurrent equivalent requests produce one create and one idempotent result", async () => {
  const { handler, state } = setup();
  const results = await Promise.all([handler(request()), handler(request())]);
  const statuses = results.map(item => item.status).sort();
  assert.deepEqual(statuses, [200, 201]);
  assert.equal(state.writes, 1);
});

test("concurrent incompatible snapshots cannot replace the winner", async () => {
  const { handler, state } = setup();
  const changed = { ...snapshot, project: { title: "Concurrent alternate" } };
  const responses = await Promise.all([
    handler(request()),
    handler(request({ body: { run_id: runId, snapshot: changed } })),
  ]);
  const statuses = responses.map(item => item.status).sort();
  assert.deepEqual(statuses, [201, 409]);
  assert.equal(state.writes, 1);
});

test("compare-and-set is bound to the verified plan_run state and input", async () => {
  const { handler, state } = setup();
  const original = state.row;
  const runtime = {
    projectUrl: LAB_PROJECT_URL,
    expectedProjectUrl: LAB_PROJECT_URL,
    authClient: { auth: { getUser: async () => ({ data: { user: { id: ownerA } }, error: null }) } },
    store: {
      readOwned: async () => clone(state.row),
      compareAndSet: async args => {
        // A concurrent run-status transition happens between the verified
        // read and PATCH. The database-level CAS predicates must reject it.
        state.row.status = "ERROR";
        return false;
      },
    },
  };
  const guarded = createPersistFinalSnapshotHandler({ createRuntime: async () => runtime });
  const response = await result(await guarded(request()));
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "PLAN_RUN_STATUS_NOT_FINALIZABLE");
  assert.equal(state.writes, 0);
  assert.equal(Object.hasOwn(original.validator_json, "final_output_snapshot"), false);
});

test("ambiguous write without durable evidence stays unconfirmed and is not retried", async () => {
  const setupResult = setup();
  const original = setupResult.handler;
  let writes = 0;
  const handler = createPersistFinalSnapshotHandler({
    createRuntime: async () => ({
      projectUrl: LAB_PROJECT_URL,
      expectedProjectUrl: LAB_PROJECT_URL,
      authClient: { auth: { getUser: async () => ({ data: { user: { id: ownerA } }, error: null }) } },
      store: {
        readOwned: async () => ({
          run_id: runId,
          user_id: ownerA,
          status: "GENERATING",
          engine_version: SNAPSHOT_RUN_ENGINE,
          retrieval_version: SNAPSHOT_RUN_RETRIEVAL_VERSION,
          request_hash: validRunRequestHash,
          input_json: clone(runInput),
          validator_json: {},
        }),
        compareAndSet: async () => { writes += 1; throw new Error("transport ambiguous"); },
      },
    }),
  });
  assert.ok(original);
  const response = await result(await handler(request()));
  assert.equal(response.status, 503);
  assert.equal(response.body.code, "SNAPSHOT_WRITE_UNCONFIRMED");
  assert.equal(writes, 1);
});

test("LAB target mismatch fails closed before authentication or storage", async () => {
  let authCalls = 0;
  const handler = createPersistFinalSnapshotHandler({ createRuntime: async () => ({
    projectUrl: "https://dvcrwzxznuqongutnifn.supabase.co",
    expectedProjectUrl: LAB_PROJECT_URL,
    authClient: { auth: { getUser: async () => { authCalls += 1; return { data: { user: { id: ownerA } } }; } } },
    store: {},
  }) });
  const response = await result(await handler(request()));
  assert.equal(response.status, 404);
  assert.equal(response.body.code, "SNAPSHOT_FUNCTION_LAB_ONLY");
  assert.equal(authCalls, 0);
});

test("snapshot canonical hash is compatible with the certified pipeline hash", async () => {
  const reordered = { sessions: snapshot.sessions, project: snapshot.project, run_id: runId };
  assert.equal(await snapshotSha256(reordered), canonicalPlanHash(snapshot));
});

test("PostgREST compare-and-set pins LAB, owner, run, old document and no existing final snapshot", async () => {
  const calls = [];
  const store = createPostgrestSnapshotStore({
    supabaseUrl: LAB_PROJECT_URL,
    serviceRoleKey: "synthetic-server-only-key",
    fetchImpl: async (url, init) => {
      calls.push({ url: new URL(url), init });
      return new Response(JSON.stringify([{ run_id: runId, user_id: ownerA }]), { status: 200 });
    },
  });
  const oldValidator = { internal_checkpoint: { revision: 3 } };
  assert.equal(await store.compareAndSet({
    runId, userId: ownerA, expectedValidator: oldValidator,
    expectedRun: {
      status: "GENERATING",
      engineVersion: SNAPSHOT_RUN_ENGINE,
      retrievalVersion: SNAPSHOT_RUN_RETRIEVAL_VERSION,
      requestHash: validRunRequestHash,
      inputJson: runInput,
    },
    nextValidator: { ...oldValidator, final_output_snapshot: snapshot }, updatedAt: "2026-12-02T12:00:00.000Z",
  }), true);
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls;
  assert.equal(url.origin, LAB_PROJECT_URL);
  assert.equal(url.searchParams.get("run_id"), `eq.${runId}`);
  assert.equal(url.searchParams.get("user_id"), `eq.${ownerA}`);
  assert.equal(url.searchParams.get("status"), "eq.GENERATING");
  assert.equal(url.searchParams.get("engine_version"), `eq.${SNAPSHOT_RUN_ENGINE}`);
  assert.equal(url.searchParams.get("retrieval_version"), `eq.${SNAPSHOT_RUN_RETRIEVAL_VERSION}`);
  assert.equal(url.searchParams.get("request_hash"), `eq.${validRunRequestHash}`);
  assert.equal(url.searchParams.get("input_json"), `eq.${JSON.stringify(runInput)}`);
  assert.equal(url.searchParams.get("validator_json"), `eq.${JSON.stringify(oldValidator)}`);
  assert.equal(url.searchParams.get("validator_json->final_output_snapshot"), "is.null");
  assert.equal(init.method, "PATCH");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers.apikey, "synthetic-server-only-key");
  assert.equal(init.headers.authorization, "Bearer synthetic-server-only-key");
  assert.equal(JSON.parse(init.body).validator_json.final_output_snapshot.run_id, runId);
});

test("PostgREST store refuses a non-LAB destination", () => {
  assert.throws(() => createPostgrestSnapshotStore({
    supabaseUrl: "https://dvcrwzxznuqongutnifn.supabase.co",
    serviceRoleKey: "synthetic-server-only-key",
  }), /SNAPSHOT_STORE_CONFIGURATION_INVALID/);
});

test("function configuration keeps JWT verification enabled", async () => {
  const config = await readFile(new URL("../supabase/config.toml", import.meta.url), "utf8");
  assert.match(config, /\[functions\.persist-final-plan-snapshot-v1\]\s*verify_jwt\s*=\s*true/);
});

test("snapshot engine and retrieval versions stay bound to the initializer contract", () => {
  assert.equal(SNAPSHOT_RUN_ENGINE, PLAN_RUN_ENGINE);
  assert.equal(SNAPSHOT_RUN_RETRIEVAL_VERSION, PLAN_RUN_PREFLIGHT_VERSION);
});

test("application confirms the saved snapshot with the same teacher bearer under RLS", async () => {
  const calls = [];
  const hash = canonicalPlanHash(snapshot);
  const savedRow = { run_id: runId, validator_json: {
    final_output_snapshot: snapshot,
    final_output_snapshot_meta: { schema_version: SNAPSHOT_VERSION, hash_sha256: hash },
  } };
  const persisted = await persistSnapshot("Bearer teacher-a-token", snapshot, {
    supabaseUrl: LAB_PROJECT_URL,
    publishableKey: "sb_publishable_synthetic_lab_key",
    fetchImpl: async (url, init) => {
      calls.push({ url: new URL(url), init });
      if (String(url).includes("/functions/v1/persist-final-plan-snapshot-v1")) {
        return new Response(JSON.stringify({ ok: true, run_id: runId, snapshot_version: SNAPSHOT_VERSION, hash_sha256: hash }), { status: 201 });
      }
      return new Response(JSON.stringify([savedRow]), { status: 200 });
    },
  });
  assert.equal(persisted.status, "PERSISTED");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.method, "GET");
  assert.equal(calls[1].init.headers.authorization, "Bearer teacher-a-token");
  assert.equal(calls[1].init.headers.apikey, "sb_publishable_synthetic_lab_key");
  assert.equal(calls[1].init.redirect, "error");
  assert.equal(calls[1].url.origin, LAB_PROJECT_URL);
});

test("application refuses PERSISTED when the same-JWT RLS readback returns no row", async () => {
  const hash = canonicalPlanHash(snapshot);
  const persisted = await persistSnapshot("Bearer teacher-a-token", snapshot, {
    supabaseUrl: LAB_PROJECT_URL,
    publishableKey: "sb_publishable_synthetic_lab_key",
    fetchImpl: async url => String(url).includes("/functions/v1/persist-final-plan-snapshot-v1")
      ? new Response(JSON.stringify({ run_id: runId, snapshot_version: SNAPSHOT_VERSION, hash_sha256: hash }), { status: 201 })
      : new Response("[]", { status: 200 }),
  });
  assert.deepEqual(persisted, { status: "FAILED", code: "SNAPSHOT_READBACK_UNCONFIRMED" });
});

test("record_terminal_outcome transitions GENERATING run to NEEDS_ADJUSTMENT idempotently and never overwrites a saved snapshot", async () => {
  const { handler, state } = setup();
  const terminalBody = {
    action: "record_terminal_outcome",
    run_id: runId,
    terminal_status: "NEEDS_ADJUSTMENT",
    terminal_reason: "R5_PIPELINE_PEDAGOGICAL_REJECTED",
    stage: "PROJECT_BLUEPRINT",
    revision: 40,
  };
  const first = await result(await handler(request({ body: terminalBody })));
  assert.equal(first.status, 200);
  assert.equal(first.body.code, "TERMINAL_OUTCOME_RECORDED");
  assert.equal(first.body.status, "NEEDS_ADJUSTMENT");
  assert.equal(first.body.db_status, "REVISAR");
  assert.equal(state.row.status, "REVISAR");
  assert.equal(state.row.validator_json.r5_terminal_outcome.reason, "R5_PIPELINE_PEDAGOGICAL_REJECTED");
  assert.equal(state.row.validator_json.r5_terminal_outcome.stage, "PROJECT_BLUEPRINT");
  assert.equal(state.row.validator_json.r5_terminal_outcome.revision, 40);
  assert.deepEqual(state.row.validator_json.internal_checkpoint, { revision: 3 });

  const retry = await result(await handler(request({ body: terminalBody })));
  assert.equal(retry.status, 200);
  assert.equal(retry.body.code, "TERMINAL_OUTCOME_ALREADY_RECORDED");
  assert.equal(state.writes, 1);

  const foreign = await result(await handler(request({ token: "token-b", body: terminalBody })));
  assert.equal(foreign.status, 404);

  const withSnapshot = setup({
    validator: {
      final_output_snapshot: snapshot,
      final_output_snapshot_meta: { schema_version: SNAPSHOT_VERSION, hash_sha256: canonicalPlanHash(snapshot) },
    },
  });
  const blocked = await result(await withSnapshot.handler(request({ body: terminalBody })));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, "FINAL_SNAPSHOT_ALREADY_CONFIRMED");
  assert.equal(withSnapshot.state.writes, 0);
});

test("direct recoverable REVISAR transitions atomically to APROBADO preserving outcome history; R5 REVISAR stays blocked", async () => {
  const directInput = { grades: [1, 2, 3, 4, 5, 6], direct_version: "MULTIPLAN_DIRECT_LAB_V1" };
  const directHash = await planRunRequestHash(directInput);
  const directRecoverable = setup({
    status: "REVISAR",
    inputJson: directInput,
    requestHash: directHash,
    validator: {
      r5_terminal_outcome: {
        schema_version: "R5-TERMINAL-OUTCOME-V1",
        status: "NEEDS_ADJUSTMENT",
        reason: "DIRECT_LTG_COVERAGE",
        stage: "DIRECT_AUTHORING",
        revision: null,
        recorded_at: "2026-12-30T05:12:43.046Z",
      },
    },
  });
  const directSnapshot={...snapshot,engine_version:directInput.direct_version};
  const proof=async plan=>signDirectSnapshot(directProofKey,{owner:ownerA,run:runId,input:directHash,
    context:'1'.repeat(64),receipt:'2'.repeat(64),contract:'DIRECT_SCHEMA_V3_2',snapshot:canonicalPlanHash(plan)});
  const missing=await result(await directRecoverable.handler(request({ body:{run_id:runId,snapshot:directSnapshot} })));
  assert.equal(missing.body.code,'DIRECT_SNAPSHOT_PROVENANCE_REQUIRED');
  const signed=await proof(directSnapshot);
  const changed=await result(await directRecoverable.handler(request({ body:{run_id:runId,snapshot:directSnapshot,direct_proof:{...signed,receipt:'3'.repeat(64)}} })));
  assert.equal(changed.status,403);
  assert.equal(directRecoverable.state.writes,0);
  const okRes = await result(await directRecoverable.handler(request({body:{run_id:runId,snapshot:directSnapshot,direct_proof:signed}})));
  assert.equal(okRes.status, 201);
  assert.equal(directRecoverable.state.row.status, "APROBADO");
  assert.equal(directRecoverable.state.row.validator_json.r5_terminal_outcome.reason, "DIRECT_LTG_COVERAGE");
  assert.equal(directRecoverable.state.row.validator_json.r5_terminal_outcome_history.length, 1);
  assert.equal(directRecoverable.state.row.validator_json.direct_recovery.recovered_from_status, "REVISAR");
  assert.equal(directRecoverable.state.row.validator_json.direct_recovery.recovered_from_reason, "DIRECT_LTG_COVERAGE");

  const r5Revisar = setup({
    status: "REVISAR",
    validator: {
      r5_terminal_outcome: {
        schema_version: "R5-TERMINAL-OUTCOME-V1",
        status: "NEEDS_ADJUSTMENT",
        reason: "R5_PIPELINE_PEDAGOGICAL_REJECTED",
        stage: "PROJECT_BLUEPRINT",
        revision: 40,
        recorded_at: "2026-12-27T04:42:15.000Z",
      },
    },
  });
  const denied = await result(await r5Revisar.handler(request()));
  assert.equal(denied.status, 409);
  assert.equal(denied.body.code, "PLAN_RUN_STATUS_NOT_FINALIZABLE");
  assert.equal(r5Revisar.state.writes, 0);

  const autoOutcome = {
    schema_version: "R5-TERMINAL-OUTCOME-V1",
    status: "NEEDS_ADJUSTMENT",
    reason: "DIRECT_AUTONOMOUS_COVERAGE",
    stage: "DIRECT_AUTHORING",
    revision: null,
    recorded_at: "2026-12-30T08:53:56.750Z",
  };
  const autoBlocked = setup({
    status: "REVISAR",
    inputJson: directInput,
    requestHash: directHash,
    validator: { r5_terminal_outcome: autoOutcome },
  });
  const blockedAuto = await result(await autoBlocked.handler(request()));
  assert.equal(blockedAuto.status, 409);
  assert.equal(blockedAuto.body.code, "PLAN_RUN_STATUS_NOT_FINALIZABLE");
  assert.equal(autoBlocked.state.writes, 0);

  const autoSnapshot = {
    ...directSnapshot,
    traceability: {
      autonomous_adjustments: [{
        session: 1,
        mission_id: "M2",
        grades: [3, 4],
        original_when: "despues_de_directa",
        resolved_when: "mientras_esperan",
        uncovered_rotations: [1],
        reason: "UNIQUE_AUTONOMOUS_MISSION_CONTINUOUS_RECONCILIATION",
      }],
    },
  };
  const autoAllowed = setup({
    status: "REVISAR",
    inputJson: directInput,
    requestHash: directHash,
    validator: { r5_terminal_outcome: autoOutcome },
  });
  const okAuto = await result(await autoAllowed.handler(request({ body: { run_id: runId, snapshot: autoSnapshot, direct_proof:await proof(autoSnapshot) } })));
  assert.equal(okAuto.status, 201);
  assert.equal(autoAllowed.state.row.status, "APROBADO");
  assert.equal(autoAllowed.state.row.validator_json.direct_recovery.recovered_from_reason, "DIRECT_AUTONOMOUS_COVERAGE");
});
