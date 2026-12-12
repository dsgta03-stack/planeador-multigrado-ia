import { createLabPedagogicalReviewHandler } from "../supabase/functions/plan-review-pedagogical-context-v1/handler.ts";
import { snapshotSha256, SNAPSHOT_VERSION } from "../supabase/functions/persist-final-plan-snapshot-v1/contract.mjs";

const run = "11111111-1111-4111-8111-111111111111";
const teacherPlan = { run_id: run, pda_justifications: [{ pda_id: "PDA-SYNTHETIC" }], sessions: [{ session_number: 1, pda_ids: [], work_moments: [] }] };
const catalog = { pda_id: "PDA-SYNTHETIC", grade: 5, field: "Synthetic", content_official: "Synthetic content", pda_official: "SYNTHETIC_TRUSTED_PDA" };
const check = (condition: unknown, code: string) => { if (!condition) throw new Error(code); };

async function fixture(opts: { project?: string; catalogMissing?: boolean; corrupt?: boolean; providerFailure?: boolean } = {}) {
  const hash = await snapshotSha256(teacherPlan);
  const trace = { client: 0, lookup: 0, provider: 0, input: "" };
  const request = createLabPedagogicalReviewHandler({
    env: { get: name => ({
      SUPABASE_URL: opts.project ?? "https://uttzuegoegquowakyfoh.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic", Multiplan: "SYNTHETIC_SECRET",
    })[name] },
    createClient: (_url, _key, config) => {
      trace.client++;
      const teacher = config.global.headers.Authorization.slice(7);
      return {
        auth: { getUser: () => ({ data: { user: ["A", "B"].includes(teacher) ? { id: teacher } : null } }) },
        from: (table: string) => {
          const filters: Record<string, unknown> = {};
          const builder = {
            select: () => builder,
            in: (field: string, value: unknown) => { filters[field] = value; return builder; },
            eq: (field: string, value: unknown) => {
              filters[field] = value;
              if (table === "pda" && field === "verification_status") {
                check(filters.active === true && value === "Verificado", "CATALOG_FILTER_MISSING");
                return { data: opts.catalogMissing ? [] : [catalog] };
              }
              return builder;
            },
            maybeSingle: () => {
              trace.lookup++;
              check(filters.run_id === run && filters.user_id === teacher, "OWNER_FILTER_MISSING");
              return { data: teacher === "A" ? {
                input_json: { pda_ids: [catalog.pda_id] },
                validator_json: {
                  final_output_snapshot: opts.corrupt ? { ...teacherPlan, title: "altered" } : teacherPlan,
                  final_output_snapshot_meta: { schema_version: SNAPSHOT_VERSION, hash_sha256: hash },
                },
              } : null };
            },
          };
          return builder;
        },
      };
    },
    fetchImpl: (_url, init) => {
      trace.provider++;
      trace.input = String(init?.body);
      check(String(_url).startsWith("https://generativelanguage.googleapis.com/"), "REVIEW_PROVIDER_TARGET_MISMATCH");
      check(init?.redirect === "error", "REVIEW_REDIRECT_ALLOWED");
      return Promise.resolve(opts.providerFailure
        ? new Response("SYNTHETIC_SECRET", { status: 503 })
        : Response.json({ candidates: [{ content: { parts: [{ text: '{"findings":[],"not_evaluable_rules":[],"summary":{}}' }] } }] }));
    },
  });
  const send = (teacher?: string, plan: unknown = teacherPlan) => request(new Request("https://example.invalid/review", {
    method: "POST",
    headers: teacher ? { authorization: "Bearer " + teacher } : {},
    body: JSON.stringify({ plan, selected_pdas: [{ text: "UNTRUSTED_CLIENT_PDA" }] }),
  }));
  return { send, trace };
}

Deno.test("LAB review derives the owned snapshot and official PDA before contacting the provider", async () => {
  const { send, trace } = await fixture();
  const response = await send("A");
  check(response.status === 200, "OWNER_REVIEW_FAILED");
  check(trace.input.includes("SYNTHETIC_TRUSTED_PDA") && !trace.input.includes("UNTRUSTED_CLIENT_PDA"), "UNTRUSTED_PDA_PASSED");
  const result = await response.json();
  check(result.mutates_plan === false && result.mutates_curriculum === false && trace.provider === 1, "REVIEW_CONTRACT_CHANGED");
});

Deno.test("review rejects absent or rejected JWT and wrong project before querying rows", async () => {
  const { send, trace } = await fixture();
  check((await send()).status === 401 && (await send("invalid")).status === 401, "AUTH_BYPASSED");
  check(trace.lookup === 0 && trace.provider === 0, "UNAUTHORIZED_SIDE_EFFECT");
  const wrong = await fixture({ project: "https://wrong-project.invalid" });
  check((await wrong.send("A")).status === 503 && wrong.trace.client === 0, "PROJECT_FALLBACK");
});

Deno.test("review denies another teacher, tampered plans, corrupt storage and incomplete catalogue", async () => {
  const owned = await fixture();
  check((await owned.send("B")).status === 404, "OTHER_TEACHER_READ");
  check((await owned.send("A", { ...teacherPlan, title: "changed" })).status === 409 && owned.trace.provider === 0, "TAMPERED_PLAN_REVIEWED");
  const corrupt = await fixture({ corrupt: true });
  check((await corrupt.send("A")).status === 409 && corrupt.trace.provider === 0, "CORRUPT_SNAPSHOT_REVIEWED");
  const missing = await fixture({ catalogMissing: true });
  check((await missing.send("A")).status === 409 && missing.trace.provider === 0, "MISSING_PDA_REVIEWED");
});

Deno.test("review keeps degraded semantics and sanitizes provider failures", async () => {
  const { send, trace } = await fixture({ providerFailure: true });
  const response = await send("A");
  const body = await response.text();
  check(response.status === 200 && JSON.parse(body).semantic_review.status === "DEGRADED", "PROVIDER_ERROR_MASQUERADED");
  check(trace.provider === 2 && !body.includes("SYNTHETIC_SECRET"), "PROVIDER_BODY_LEAK_OR_WRONG_RETRY");
});
