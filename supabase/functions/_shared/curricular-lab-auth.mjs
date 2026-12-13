export const CURRICULAR_LAB_PROJECT_REF = "uttzuegoegquowakyfoh";
export const CURRICULAR_LAB_URL =
  `https://${CURRICULAR_LAB_PROJECT_REF}.supabase.co`;

/** @typedef {{ ok: false, code: string, status: number } | { ok: true, client: any, userId: string }} AuthContext */

/** @param {string} code @param {number} status @returns {{ok:false,code:string,status:number}} */
const denied = (code, status) => ({ ok: false, code, status });

function isPrivilegedKey(value) {
  if (value.startsWith("sb_secret_")) return true;
  const payload = value.split(".")[1];
  if (!payload) return false;
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(
      atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")),
    );
    return claims?.role === "service_role";
  } catch {
    return false;
  }
}

/**
 * Construct a request-scoped, RLS-bound client only after validating the exact
 * LAB destination and the caller's bearer token with Supabase Auth.
 * `createClient` is injected to keep this boundary testable without network IO.
 */
/** @param {Request} request @param {{env: {get(name:string): string|undefined}, createClient: (...args:any[])=>any}} options @returns {Promise<AuthContext>} */
export async function createCurricularLabAuthContext(
  request,
  { env, createClient },
) {
  if (
    !request || typeof request.headers?.get !== "function" ||
    typeof env?.get !== "function" || typeof createClient !== "function"
  ) {
    return denied("LAB_AUTH_CONFIGURATION_UNAVAILABLE", 503);
  }

  const url = env.get("SUPABASE_URL") || "";
  const apiKey = env.get("SUPABASE_ANON_KEY") ||
    env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (url !== CURRICULAR_LAB_URL || !apiKey || isPrivilegedKey(apiKey)) {
    return denied("LAB_AUTH_CONFIGURATION_UNAVAILABLE", 503);
  }

  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match) return denied("AUTH_REQUIRED", 401);

  const origin = request.headers.get("origin");
  const allowedOrigin = env.get("R5_LAB_WEB_ORIGIN") || "";
  if (
    origin &&
    (!allowedOrigin || allowedOrigin === "*" || origin !== allowedOrigin)
  ) {
    return denied("ORIGIN_NOT_ALLOWED", 403);
  }

  let client;
  try {
    client = createClient(url, apiKey, {
      global: { headers: { Authorization: authorization } },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { data, error } = await client.auth.getUser(match[1]);
    if (error || !data?.user?.id) {
      return denied("AUTHENTICATED_USER_REQUIRED", 401);
    }
    return { ok: true, client, userId: data.user.id };
  } catch {
    return denied("AUTHENTICATED_USER_REQUIRED", 401);
  }
}

export function curricularCorsHeaders(env) {
  const origin = env?.get?.("R5_LAB_WEB_ORIGIN") || "";
  return {
    ...(origin && origin !== "*"
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
      : {}),
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
}
