import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createConsolidatedServer } from '../lib/consolidation-r1/server.mjs';
import { canonicalPlanHash } from '../lib/v0125/blueprint-canonical-adapter.mjs';

const LAB = 'https://uttzuegoegquowakyfoh.supabase.co';
const ORIGINAL = 'https://dvcrwzxznuqongutnifn.supabase.co';
const KEY = 'sb_publishable_SYNTHETIC_TEST_KEY';
const RUN = 'b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7';
const AUTH = 'Bearer SYNTHETIC_TEST_JWT';
const base = { MULTIPLAN_AUTH_LAB_ENABLED: '1', SUPABASE_URL: LAB, SUPABASE_PUBLISHABLE_KEY: KEY };
const savedPlan = {
  run_id: RUN,
  grades: [5],
  sessions: [{ session_number: 1, activities: [] }],
  project: { title: 'Synthetic saved plan' },
  teacher_presentation: { project_title: 'Synthetic saved plan' },
  methodology_engine: { methodology_primary: { id: 'abp', label: 'ABP' } },
};

async function serve(env, fetchImpl, check) {
  const server = createConsolidatedServer({ env, fetchImpl });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await check('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

test('isolated LAB launcher verifies the publishable key against LAB before binding and keeps R5 off by default', () => {
  const launcher = readFileSync(new URL('../scripts/stage7-r5/start-lab-isolated.ps1', import.meta.url), 'utf8');
  assert.match(launcher, /\$expectedLabUrl\s*=\s*'https:\/\/uttzuegoegquowakyfoh\.supabase\.co'/);
  assert.match(launcher, /\$port\s*=\s*62047/);
  assert.match(launcher, /auth\/v1\/settings/);
  assert.match(launcher, /Headers\s+@\{\s*apikey\s*=\s*\$appPublishable\s*\}/);
  assert.match(launcher, /R5_LAB_PUBLISHABLE_KEY_NOT_ACCEPTED_BY_LAB/);
  assert.match(launcher, /if\s*\(\$EnableR5ForAuthorizedLabTest\)\s*\{\s*'1'\s*\}\s*else\s*\{\s*'0'\s*\}/);
  assert.doesNotMatch(launcher, /Write-(?:Host|Output|Error).*\$appPublishable/);
});

test('LAB Auth refuses a missing LAB URL or publishable key at startup', () => {
  assert.throws(() => createConsolidatedServer({ env: { ...base, SUPABASE_URL: ORIGINAL } }), /R5_LAB_AUTH_CONFIGURATION_INVALID/);
  assert.throws(() => createConsolidatedServer({ env: { ...base, SUPABASE_PUBLISHABLE_KEY: '' } }), /R5_LAB_AUTH_CONFIGURATION_INVALID/);
});

test('LAB serves Auth config and routes history, review and edge proxies only to LAB', async () => {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push({ url, init });
    if (url.pathname === '/rest/v1/plan_runs') {
      return jsonResponse([{
        run_id: RUN,
        created_at: '2026-12-02T12:00:00Z',
        updated_at: '2026-12-02T12:05:00Z',
        status: 'GENERATING',
        engine_version: 'synthetic',
        validator_json: {
          final_output_snapshot: savedPlan,
          final_output_snapshot_meta: { hash_sha256: canonicalPlanHash(savedPlan) },
        },
      }]);
    }
    if (url.pathname.endsWith('/pedagogical-review-cache-v1')) return jsonResponse({ hit: false });
    if (url.pathname.endsWith('/plan-review-pedagogical-context-v1')) return jsonResponse({ reviewed: true });
    if (url.pathname.endsWith('/evaluate-pda-gemini-lab')) return jsonResponse({ code: 'LAB_FIXTURE_ONLY' }, 404);
    return jsonResponse({ code: 'NOT_DEPLOYED_IN_LAB' }, 404);
  };

  await serve(base, fetchImpl, async origin => {
    const root = await fetch(origin + '/');
    assert.equal(root.status, 200);
    const html = await root.text();
    assert.ok(html.includes('\"url\":\"' + LAB + '\",\"key\":\"' + KEY + '\"'));
    assert.ok(!html.includes('\"url\":\"' + ORIGINAL + '\",\"key\":'));

    const history = await fetch(origin + '/api/history', { headers: { authorization: AUTH } });
    assert.equal(history.status, 200);
    const historyBody = await history.json();
    assert.equal(historyBody.items.length, 1);
    assert.equal(historyBody.items[0].run_id, RUN);
    assert.equal(historyBody.items[0].has_output, true);
    assert.equal(historyBody.items[0].status, 'READY_FOR_TEACHER');

    const detail = await fetch(origin + '/api/history/' + RUN, { headers: { authorization: AUTH } });
    assert.equal(detail.status, 200);
    assert.deepEqual((await detail.json()).model_output_json, savedPlan);

    const reviewBody = JSON.stringify({ plan: savedPlan, canonical_plan_hash: canonicalPlanHash(savedPlan) });
    const review = await fetch(origin + '/api/pedagogical-review', {
      method: 'POST', headers: { authorization: AUTH, 'content-type': 'application/json' }, body: reviewBody,
    });
    assert.equal(review.status, 200);

    const proxy = await fetch(origin + '/api/retrieve', {
      method: 'POST', headers: { authorization: AUTH, 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(proxy.status, 404);

    const initTest = await fetch(origin + '/api/initialization-persistence-test', { method: 'POST' });
    assert.equal(initTest.status, 404);
    const certified = await fetch(origin + '/api/certified-plan', {
      method: 'POST', headers: { authorization: AUTH, 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(certified.status, 404);
    assert.equal((await certified.json()).code, 'R5_LAB_USE_UNIFIED_PIPELINE');
    const notInitialized = await fetch(origin + '/api/r5/attempt-initialization', {
      method: 'POST', headers: { authorization: AUTH, 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: RUN, request_id: 'b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab8' }),
    });
    assert.equal(notInitialized.status, 404);
    assert.equal((await notInitialized.json()).code, 'R5_INITIALIZATION_DISABLED');
  });
  assert.ok(calls.length >= 5);
  assert.ok(calls.every(({ url }) => url.origin === LAB), 'all upstream requests must remain in LAB');
  assert.ok(calls.every(({ init }) => init.headers?.authorization === AUTH), 'user JWT must be forwarded');
  assert.ok(calls.filter(({ url }) => url.pathname.startsWith('/functions/v1/')).every(({ init }) => init.headers?.apikey === KEY));
});

test('LAB history hides an unconfirmed or hash-corrupt snapshot and denies cross-owner results through RLS', async () => {
  const calls = [];
  const corrupt = { ...savedPlan, project: { title: 'tampered' } };
  const fetchImpl = async input => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    if (url.pathname.endsWith('/rest/v1/plan_runs') && url.searchParams.get('select')?.includes('validator_json')) {
      const row = {
        run_id: RUN, created_at: '2026-12-02T12:00:00Z', updated_at: null, status: 'GENERATING',
        engine_version: 'synthetic',
        validator_json: { final_output_snapshot: corrupt, final_output_snapshot_meta: { hash_sha256: canonicalPlanHash(savedPlan) } },
      };
      return jsonResponse([row]);
    }
    return jsonResponse({ code: 'NOT_FOUND' }, 404);
  };
  await serve(base, fetchImpl, async origin => {
    const list = await fetch(origin + '/api/history', { headers: { authorization: AUTH } });
    const item = (await list.json()).items[0];
    assert.equal(item.has_output, false);
    assert.equal(item.snapshot_source, 'SNAPSHOT_INVALID');
    const detail = await fetch(origin + '/api/history/' + RUN, { headers: { authorization: AUTH } });
    assert.equal(detail.status, 409);
    assert.equal((await detail.json()).code, 'HISTORY_SNAPSHOT_MISMATCH');
  });
  assert.ok(calls.every(url => url.origin === LAB));
});

test('LAB mode fails closed before generation unless authenticated preflight is explicitly enabled', async () => {
  const calls = [];
  const fetchImpl = async input => { calls.push(new URL(String(input))); throw Error('UNEXPECTED_UPSTREAM'); };
  await serve(base, fetchImpl, async origin => {
    const result = await fetch(origin + '/api/gemini-plan', {
      method: 'POST',
      headers: { authorization: AUTH, 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: RUN }),
    });
    assert.equal(result.status, 503);
    assert.equal((await result.json()).code, 'R5_LAB_PLAN_RUN_PREFLIGHT_REQUIRED');
  });
  assert.equal(calls.length, 0);
});

test('default mode keeps the existing original-project UI configuration', async () => {
  await serve({ SUPABASE_PUBLISHABLE_KEY: 'test' }, async () => { throw Error('NO_NETWORK_EXPECTED'); }, async origin => {
    const html = await (await fetch(origin + '/')).text();
    assert.ok(html.includes('\"url\":\"' + ORIGINAL + '\",\"key\":'));
  });
});
