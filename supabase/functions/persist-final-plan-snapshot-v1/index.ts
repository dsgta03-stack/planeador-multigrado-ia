import { createPersistFinalSnapshotHandler } from "./handler.mjs";
import { LAB_PROJECT_URL } from "./contract.mjs";
import { createPostgrestSnapshotStore } from "./postgrest-store.mjs";

const createRuntime = () => {
  const projectUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  if (projectUrl !== LAB_PROJECT_URL) return null;

  const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!publishableKey || !serviceRoleKey) return { projectUrl, expectedProjectUrl: LAB_PROJECT_URL };

  const authClient = {
    auth: {
      async getUser(accessToken: string) {
        let response: Response;
        try {
          response = await fetch(`${projectUrl}/auth/v1/user`, {
            method: "GET",
            redirect: "error",
            headers: { apikey: publishableKey, authorization: `Bearer ${accessToken}`, accept: "application/json" },
          });
        } catch {
          return { data: { user: null }, error: { code: "AUTH_LOOKUP_UNAVAILABLE" } };
        }
        if (response.status === 401 || response.status === 403) return { data: { user: null }, error: { code: "AUTHENTICATED_USER_REQUIRED" } };
        if (!response.ok) return { data: { user: null }, error: { code: "AUTH_LOOKUP_UNAVAILABLE" } };
        try { return { data: { user: await response.json() }, error: null }; }
        catch { return { data: { user: null }, error: { code: "AUTH_LOOKUP_UNAVAILABLE" } }; }
      },
    },
  };
  const store = createPostgrestSnapshotStore({ supabaseUrl: projectUrl, serviceRoleKey });
  return { projectUrl, expectedProjectUrl: LAB_PROJECT_URL, authClient, store, directProofKey:Deno.env.get("MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64") };
};

const handler = createPersistFinalSnapshotHandler({
  createRuntime,
  logger: event => console.warn(JSON.stringify(event)),
});

const configuredOrigin = (Deno.env.get("ALLOWED_ORIGIN") || "").trim();
Deno.serve(async request => {
  const origin = request.headers.get("origin") || "";
  if (origin && (!configuredOrigin || origin !== configuredOrigin)) {
    return new Response(JSON.stringify({ code: "ORIGIN_NOT_ALLOWED" }), {
      status: 403,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (request.method === "OPTIONS") {
    if (!origin || !configuredOrigin) return new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
    return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": configuredOrigin,
      "access-control-allow-headers": "authorization,x-client-info,apikey,content-type",
      "access-control-allow-methods": "POST,OPTIONS",
      "cache-control": "no-store",
      vary: "Origin",
    } });
  }
  const result = await handler(request);
  const headers = new Headers(result.headers);
  if (origin && configuredOrigin) {
    headers.set("access-control-allow-origin", configuredOrigin);
    headers.set("access-control-allow-headers", "authorization,x-client-info,apikey,content-type");
    headers.set("access-control-allow-methods", "POST,OPTIONS");
    headers.set("vary", "Origin");
  }
  return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
});
