export const PLAN_RUN_PREFLIGHT_VERSION = "PLAN_RUN_PREFLIGHT_V1";
export const PLAN_RUN_ENGINE = "MULTIPLAN_SHADOW_PIPELINE_V1";

const forbiddenInputKey = /^(authorization|password|access_token|refresh_token|token|jwt|apikey|api_key|secret|credentials|owner|user_id)$/i;

export function planRunInput(body) {
  const clean = value => Array.isArray(value)
    ? value.map(clean)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).filter(([key]) => !forbiddenInputKey.test(key)).map(([key, item]) => [key, clean(item)]))
      : value;
  const input = clean(body);
  for (const key of ["run_id", "plan_run_mode", "initialization_id"]) delete input[key];
  return input;
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

export async function planRunRequestHash(input) {
  const bytes = new TextEncoder().encode(canonical({
    version: PLAN_RUN_PREFLIGHT_VERSION,
    engine: PLAN_RUN_ENGINE,
    input: planRunInput(input),
  }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
