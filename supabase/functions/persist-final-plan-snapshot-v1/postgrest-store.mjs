const LAB_URL = "https://uttzuegoegquowakyfoh.supabase.co";

function safeJson(value) {
  try { return JSON.stringify(value); } catch { return null; }
}

/** @param {{supabaseUrl?: string, serviceRoleKey?: string, fetchImpl?: typeof fetch}} options */
export function createPostgrestSnapshotStore({ supabaseUrl, serviceRoleKey, fetchImpl = fetch } = {}) {
  if (supabaseUrl !== LAB_URL || typeof serviceRoleKey !== "string" || !serviceRoleKey || typeof fetchImpl !== "function") {
    throw new Error("SNAPSHOT_STORE_CONFIGURATION_INVALID");
  }

  const base = `${LAB_URL}/rest/v1/plan_runs`;
  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    accept: "application/json",
    "accept-profile": "public",
  };

  async function request(url, init) {
    let response;
    try {
      response = await fetchImpl(url, { redirect: "error", ...init });
    } catch {
      throw new Error("SNAPSHOT_STORE_TRANSPORT_FAILED");
    }
    if (!response.ok) throw new Error("SNAPSHOT_STORE_REQUEST_FAILED");
    try { return await response.json(); } catch { throw new Error("SNAPSHOT_STORE_RESPONSE_INVALID"); }
  }

  return Object.freeze({
    async readOwned({ runId, userId }) {
      const query = new URLSearchParams({
        select: "run_id,user_id,status,engine_version,retrieval_version,request_hash,input_json,validator_json",
        run_id: `eq.${runId}`,
        user_id: `eq.${userId}`,
        limit: "1",
      });
      const rows = await request(`${base}?${query}`, { method: "GET", headers });
      if (!Array.isArray(rows)) throw new Error("SNAPSHOT_STORE_RESPONSE_INVALID");
      return rows.length === 1 ? rows[0] : null;
    },

    async compareAndSet({ runId, userId, expectedValidator, expectedRun, nextValidator, nextStatus = null, updatedAt }) {
      if (!expectedRun || typeof expectedRun !== "object" ||
        typeof expectedRun.status !== "string" ||
        typeof expectedRun.engineVersion !== "string" ||
        typeof expectedRun.retrievalVersion !== "string" ||
        typeof expectedRun.requestHash !== "string" ||
        !expectedRun.inputJson || typeof expectedRun.inputJson !== "object" || Array.isArray(expectedRun.inputJson)) {
        throw new Error("SNAPSHOT_EXPECTED_RUN_INVALID");
      }
      const query = new URLSearchParams({
        select: "run_id,user_id",
        run_id: `eq.${runId}`,
        user_id: `eq.${userId}`,
        status: `eq.${expectedRun.status}`,
        engine_version: `eq.${expectedRun.engineVersion}`,
        retrieval_version: `eq.${expectedRun.retrievalVersion}`,
        request_hash: `eq.${expectedRun.requestHash}`,
      });
      // Bind the update to the exact input that was hash-verified on read.
      // PostgREST applies this JSONB equality predicate in the UPDATE itself.
      const expectedInput = safeJson(expectedRun.inputJson);
      if (expectedInput === null) throw new Error("SNAPSHOT_EXPECTED_RUN_INVALID");
      query.set("input_json", `eq.${expectedInput}`);
      // Compare the entire previous validator document. The conditional PATCH
      // is atomic in PostgREST/PostgreSQL and preserves the owner predicate.
      // A SQL NULL validator uses IS NULL; all JSON objects use JSONB equality.
      if (expectedValidator === null) query.set("validator_json", "is.null");
      else {
        const encoded = safeJson(expectedValidator);
        if (encoded === null) throw new Error("SNAPSHOT_EXPECTED_STATE_INVALID");
        query.set("validator_json", `eq.${encoded}`);
      }
      query.set("validator_json->final_output_snapshot", "is.null");

      const rows = await request(`${base}?${query}`, {
        method: "PATCH",
        headers: {
          ...headers,
          "content-type": "application/json",
          prefer: "return=representation",
        },
        body: JSON.stringify({ validator_json: nextValidator, ...(typeof nextStatus === "string" && nextStatus ? { status: nextStatus } : {}), updated_at: updatedAt }),
      });
      if (!Array.isArray(rows)) throw new Error("SNAPSHOT_STORE_RESPONSE_INVALID");
      return rows.length === 1 && rows[0]?.run_id?.toLowerCase() === runId.toLowerCase() && rows[0]?.user_id?.toLowerCase() === userId.toLowerCase();
    },
  });
}

export { LAB_URL as SNAPSHOT_STORE_LAB_URL };
