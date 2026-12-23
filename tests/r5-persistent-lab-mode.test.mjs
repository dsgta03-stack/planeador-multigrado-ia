import test from 'node:test';
import assert from 'node:assert/strict';
import { assertR5WindowScope, persistentLabR5Mode, allowedLabR5Owners } from '../supabase/functions/_shared/r5-window-scope.mjs';
import { initializePlanRun } from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import { createStage7CheckpointHarness } from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/checkpoint-core.mjs';
import { createR5WindowAuthorizationProbe } from '../lib/consolidation-r1/r5-window-authorization-probe.mjs';
import { createConsolidatedServer } from '../lib/consolidation-r1/server.mjs';

const LAB_URL = 'https://uttzuegoegquowakyfoh.supabase.co';
const PROD_URL = 'https://dvcrwzxznuqongutnifn.supabase.co';
const ownerA = '80772b10-e460-4632-90e3-a4f183fcc2c4';
const ownerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const runA = '11111111-1111-4111-8111-111111111111';

const mapEnv = obj => ({ get: k => obj[k] });

test('persistentLabR5Mode only activates for LAB project URL and never production', () => {
  assert.equal(persistentLabR5Mode(mapEnv({ MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1', SUPABASE_URL: LAB_URL })), true);
  assert.equal(persistentLabR5Mode(mapEnv({ MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1', SUPABASE_URL: PROD_URL })), false);
  assert.equal(persistentLabR5Mode(mapEnv({ MULTIPLAN_R5_PERSISTENT_LAB_MODE: '0', SUPABASE_URL: LAB_URL })), false);
});

test('assertR5WindowScope requires explicit authenticated LAB owner in persistent mode, enforces allowlist, and fails closed on production', () => {
  const labEnv = mapEnv({ MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1', SUPABASE_URL: LAB_URL });
  assert.throws(() => assertR5WindowScope(labEnv, { owner: ownerA, run_id: runA }), /RECOVERY_FORBIDDEN/);
  assert.throws(() => assertR5WindowScope(labEnv, { owner: 'bad', run_id: runA }), /RECOVERY_FORBIDDEN/);

  const allowEnv = mapEnv({ MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1', SUPABASE_URL: LAB_URL, MULTIPLAN_R5_LAB_ALLOWED_USERS: ownerA });
  assert.doesNotThrow(() => assertR5WindowScope(allowEnv, { owner: ownerA, run_id: runA }));
  assert.throws(() => assertR5WindowScope(allowEnv, { owner: ownerB, run_id: runA }), /RECOVERY_FORBIDDEN/);

  const prodEnv = mapEnv({ MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1', SUPABASE_URL: PROD_URL });
  assert.throws(() => assertR5WindowScope(prodEnv, { owner: ownerA, run_id: runA }), /RECOVERY_FORBIDDEN/);
  for(const raw of [undefined, '', ' ', ',', ownerA+',', ownerA+',bad']) {
    assert.throws(()=>allowedLabR5Owners(mapEnv({MULTIPLAN_R5_LAB_ALLOWED_USERS:raw})), /RECOVERY_FORBIDDEN/);
  }
});

test('initializePlanRun in persistent mode requires JWT and enforces explicit allowedOwners without ephemeral window', async () => {
  const db = {
    auth: {
      getUser: async token => token === 'tok-a'
        ? { data: { user: { id: ownerA } }, error: null }
        : { data: { user: { id: ownerB } }, error: null },
    },
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }),
      insert: row => ({ select: () => ({ single: async () => ({ data: row, error: null }) }) }),
    }),
  };
  const body = { mode: 'NEW', initialization_id: runA, input_json: { grades: [1, 2], problem: 'Residuos' } };
  const ok = await initializePlanRun({ db, authorization: 'Bearer tok-a', body, admission: null, allowedOwners: new Set([ownerA]) });
  assert.equal(ok.http_status, 201);
  assert.equal(ok.body.run_id, runA);

  const denied = await initializePlanRun({ db, authorization: 'Bearer tok-b', body, admission: null, allowedOwners: new Set([ownerA]) });
  assert.equal(denied.http_status, 403);
  assert.equal(denied.body.code, 'PLAN_RUN_TEST_ACCESS_DENIED');

  const unauth = await initializePlanRun({ db, authorization: '', body, admission: null });
  assert.equal(unauth.http_status, 401);
});

test('checkpoint harness accepts persistent LAB window when enabled and closes immediately when disabled', async () => {
  const base = {
    target: { project_ref: 'uttzuegoegquowakyfoh' },
    publishableKey: 'sb_publishable_test',
    database: { project_ref: 'uttzuegoegquowakyfoh', transaction: async () => ({}) },
    loadSeed: async () => null,
  };
  const enabledHandler = createStage7CheckpointHarness({ ...base, enabled: true, window: { enabled: '1', persistent: true } });
  const badReq = await enabledHandler(new Request('https://uttzuegoegquowakyfoh.supabase.co/functions/v1/multiplan-stage7-checkpoint-harness-r5-lab', { method: 'POST', body: '{}' }));
  assert.equal(badReq.status, 400);
  assert.equal((await badReq.json()).code, 'LAB_REQUEST_INVALID');

  const closedHandler = createStage7CheckpointHarness({ ...base, enabled: true, window: { enabled: '0', persistent: true } });
  const closedRes = await closedHandler(new Request('https://uttzuegoegquowakyfoh.supabase.co/functions/v1/multiplan-stage7-checkpoint-harness-r5-lab', { method: 'POST', body: '{}' }));
  assert.equal(closedRes.status, 404);
  assert.equal((await closedRes.json()).code, 'LAB_CHECKPOINT_HARNESS_DISABLED');
});

test('window probe verifies teacher JWT in persistent LAB mode without active-window.json', async () => {
  const env = {
    MULTIPLAN_AUTH_LAB_ENABLED: '1',
    SUPABASE_URL: LAB_URL,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_test',
    MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED: '1',
    MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1',
    MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE: '0',
  };
  const makeProbe = (authStatus,allowed=ownerA) => {
    const out = {};
    const handler = createR5WindowAuthorizationProbe({
      env,
      fetchImpl: async (url,opts) => {
        if(url===LAB_URL+'/auth/v1/user')return Response.json(authStatus===200?{id:ownerA}:{code:'invalid'},{status:authStatus});
        assert.equal(url,LAB_URL+'/functions/v1/initialize-plan-run-v1');
        assert.deepEqual(JSON.parse(opts.body),{mode:'R5_AUTHORIZATION_PROBE'});
        if(!allowed)return Response.json({code:'PLAN_RUN_INITIALIZATION_INVALID'},{status:400});
        const res=await initializePlanRun({db:{auth:{getUser:async()=>({data:{user:{id:ownerA}}})},
          from:()=>assert.fail('probe touched plan_runs')},authorization:opts.headers.authorization,
          body:JSON.parse(opts.body),allowedOwners:new Set([allowed])});
        return Response.json(res.body,{status:res.http_status});
      },
      readWindow: async () => { throw Error('SHOULD_NOT_READ_WINDOW_FILE'); },
      bearer: req => req.headers.authorization || '',
      readBody: async () => '{}',
      json: (_res, status, body) => Object.assign(out, { status, body }),
    });
    return { handler, out };
  };
  const ok = makeProbe(200);
  await ok.handler({ method: 'POST', headers: { authorization: 'Bearer valid-jwt' } }, {});
  assert.equal(ok.out.status, 200);
  assert.equal(ok.out.body.code, 'R5_PERSISTENT_LAB_ACTIVE');
  assert.equal(ok.out.body.persistent, true);

  for(const [allowed,status] of [[ownerB,403],[null,503]]){
    const blocked=makeProbe(200,allowed);
    await blocked.handler({method:'POST',headers:{authorization:'Bearer valid-jwt'}},{});
    assert.equal(blocked.out.status,status);
  }
  const rejected = makeProbe(401);
  await rejected.handler({ method: 'POST', headers: { authorization: 'Bearer expired-jwt' } }, {});
  assert.equal(rejected.out.status, 401);
  assert.equal(rejected.out.body.code, 'R5_WINDOW_TEACHER_AUTH_REJECTED');
});

test('consolidated server exposes persistent LAB mode health and clean UI bridge flag', async t => {
  const server = createConsolidatedServer({
    env: {
      MULTIPLAN_AUTH_LAB_ENABLED: '1',
      SUPABASE_URL: LAB_URL,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_test',
      MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL: '1',
      MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED: '1',
      MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED: '1',
      MULTIPLAN_R5_PERSISTENT_LAB_MODE: '1',
      MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE: '0',
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.equal(health.r5PersistentLabMode, true);
  assert.equal(health.r5WindowScoped, false);
  assert.match(health.r5CodeVersion, /^[0-9a-f]{64}$/);
  const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  assert.ok(html.includes('data-plan-run-preflight="1"'));
  assert.ok(html.includes('data-r5-persistent-lab="1"'));
});
