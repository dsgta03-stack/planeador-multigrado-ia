import test from "node:test";
import assert from "node:assert/strict";
import { createCurricularLabAuthContext, CURRICULAR_LAB_URL } from "../supabase/functions/_shared/curricular-lab-auth.mjs";

function request(authorization = "Bearer synthetic-jwt", origin = null) {
  return { headers: { get(name) { return name === "authorization" ? authorization : name === "origin" ? origin : null; } } };
}

function env(overrides = {}) {
  const values = { SUPABASE_URL: CURRICULAR_LAB_URL, SUPABASE_ANON_KEY: "sb_publishable_synthetic", R5_LAB_WEB_ORIGIN: "http://127.0.0.1:62047", ...overrides };
  return { get(name) { return values[name] || null; } };
}

function mockClient(userId = "teacher-a") {
  return (url, key, options) => ({
    observed: { url, key, options },
    auth: { async getUser(token) { return token === "synthetic-jwt" ? { data: { user: { id: userId } }, error: null } : { data: { user: null }, error: new Error("invalid") }; } },
  });
}

test("curricular edge auth rejects non-LAB targets and privileged client keys", async () => {
  assert.equal((await createCurricularLabAuthContext(request(), { env: env({ SUPABASE_URL: "https://dvcrwzxznuqongutnifn.supabase.co" }), createClient: mockClient() })).code, "LAB_AUTH_CONFIGURATION_UNAVAILABLE");
  assert.equal((await createCurricularLabAuthContext(request(), { env: env({ SUPABASE_ANON_KEY: "sb_secret_never-valid-here" }), createClient: mockClient() })).code, "LAB_AUTH_CONFIGURATION_UNAVAILABLE");
});

test("curricular edge auth requires a verified bearer identity and returns an RLS-bound client", async () => {
  const noToken = await createCurricularLabAuthContext(request(""), { env: env(), createClient: mockClient() });
  assert.deepEqual([noToken.code, noToken.status], ["AUTH_REQUIRED", 401]);
  const invalid = await createCurricularLabAuthContext(request("Bearer bad"), { env: env(), createClient: mockClient() });
  assert.deepEqual([invalid.code, invalid.status], ["AUTHENTICATED_USER_REQUIRED", 401]);
  const ok = await createCurricularLabAuthContext(request(), { env: env(), createClient: mockClient() });
  assert.equal(ok.ok, true);
  assert.equal(ok.userId, "teacher-a");
  assert.equal(ok.client.observed.options.global.headers.Authorization, "Bearer synthetic-jwt");
});

test("cross-origin requests are rejected and errors contain no supplied token", async () => {
  const token = "private-synthetic-token";
  const result = await createCurricularLabAuthContext(request(`Bearer ${token}`, "https://attacker.example"), { env: env(), createClient: mockClient() });
  assert.equal(result.code, "ORIGIN_NOT_ALLOWED");
  assert.equal(JSON.stringify(result).includes(token), false);
});
