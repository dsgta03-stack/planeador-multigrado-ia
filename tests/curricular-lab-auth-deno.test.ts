import {
  createCurricularLabAuthContext,
  CURRICULAR_LAB_URL,
} from "../supabase/functions/_shared/curricular-lab-auth.mjs";

function assert(
  condition: unknown,
  message = "ASSERTION_FAILED",
): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(
      `ASSERT_EQUALS_FAILED:${String(actual)}:${String(expected)}`,
    );
  }
}

function fakeRequest(
  authorization: string,
  origin: string | null = null,
): Request {
  const headers = new Headers();
  if (authorization) headers.set("authorization", authorization);
  if (origin) headers.set("origin", origin);
  return new Request("http://local.test", { headers });
}

function fakeEnv(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    SUPABASE_URL: CURRICULAR_LAB_URL,
    SUPABASE_ANON_KEY: "sb_publishable_synthetic",
    R5_LAB_WEB_ORIGIN: "http://127.0.0.1:62047",
    ...overrides,
  };
  return {
    get(name: string) {
      return values[name];
    },
  };
}

function fakeClient(userId = "teacher-a") {
  return (_url: string, _key: string, options: Record<string, any>) => ({
    observedAuthorization: options.global.headers.Authorization,
    auth: {
      async getUser(token: string) {
        return token === "synthetic-valid"
          ? { data: { user: { id: userId } }, error: null }
          : { data: { user: null }, error: new Error("private failure") };
      },
    },
  });
}

Deno.test("LAB Auth helper binds the same verified teacher JWT to its RLS client", async () => {
  const result = await createCurricularLabAuthContext(
    fakeRequest("Bearer synthetic-valid"),
    { env: fakeEnv(), createClient: fakeClient() },
  );
  assert(result.ok);
  assertEquals(result.userId, "teacher-a");
  assertEquals(result.client.observedAuthorization, "Bearer synthetic-valid");
});

Deno.test("LAB Auth helper fails closed for wrong project, invalid identity, and cross-origin requests", async () => {
  const wrongTarget = await createCurricularLabAuthContext(
    fakeRequest("Bearer synthetic-valid"),
    {
      env: fakeEnv({
        SUPABASE_URL: "https://dvcrwzxznuqongutnifn.supabase.co",
      }),
      createClient: fakeClient(),
    },
  );
  if (wrongTarget.ok) throw new Error("WRONG_TARGET_ACCEPTED");
  assertEquals(wrongTarget.code, "LAB_AUTH_CONFIGURATION_UNAVAILABLE");
  const invalid = await createCurricularLabAuthContext(
    fakeRequest("Bearer bad"),
    { env: fakeEnv(), createClient: fakeClient() },
  );
  if (invalid.ok) throw new Error("INVALID_JWT_ACCEPTED");
  assertEquals(invalid.code, "AUTHENTICATED_USER_REQUIRED");
  const crossOrigin = await createCurricularLabAuthContext(
    fakeRequest("Bearer synthetic-valid", "https://attacker.invalid"),
    { env: fakeEnv(), createClient: fakeClient() },
  );
  if (crossOrigin.ok) throw new Error("CROSS_ORIGIN_ACCEPTED");
  assertEquals(crossOrigin.code, "ORIGIN_NOT_ALLOWED");
  assertEquals(JSON.stringify(crossOrigin).includes("synthetic-valid"), false);
});

Deno.test("LAB Auth helper rejects a service-role JWT even though the legacy anon JWT format is allowed", async () => {
  const payload = btoa(JSON.stringify({ role: "service_role" })).replace(
    /=/g,
    "",
  ).replace(/\+/g, "-").replace(/\//g, "_");
  const secret = `x.${payload}.x`;
  const denied = await createCurricularLabAuthContext(
    fakeRequest("Bearer synthetic-valid"),
    { env: fakeEnv({ SUPABASE_ANON_KEY: secret }), createClient: fakeClient() },
  );
  if (denied.ok) throw new Error("SERVICE_ROLE_KEY_ACCEPTED");
  assertEquals(denied.code, "LAB_AUTH_CONFIGURATION_UNAVAILABLE");
  const legacyAnon = await createCurricularLabAuthContext(
    fakeRequest("Bearer synthetic-valid"),
    {
      env: fakeEnv({
        SUPABASE_ANON_KEY: `x.${
          btoa(JSON.stringify({ role: "anon" })).replace(/=/g, "").replace(
            /\+/g,
            "-",
          ).replace(/\//g, "_")
        }.x`,
      }),
      createClient: fakeClient(),
    },
  );
  assert(legacyAnon.ok);
});
