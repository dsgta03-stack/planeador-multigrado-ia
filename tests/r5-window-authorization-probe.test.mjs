import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createR5WindowAuthorizationProbe, markR5WindowProbeVerified, R5_WINDOW_INITIALIZER_URL, R5_WINDOW_CANONICAL_URL, R5_WINDOW_CHECKPOINT_URL } from '../lib/consolidation-r1/r5-window-authorization-probe.mjs';
import { initializePlanRun } from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import { createConsolidatedServer } from '../lib/consolidation-r1/server.mjs';
import {verifyR5CoordinatorRequest} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherOwner = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const run = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const now = Date.parse('2026-12-03T12:00:00.000Z');
const state = { owner_id: owner, initialization_id: run, starts_at: '2026-12-03T11:59:00.000Z', expires_at: '2026-12-03T12:08:00.000Z' };
const env = { MULTIPLAN_AUTH_LAB_ENABLED: '1', SUPABASE_URL: 'https://uttzuegoegquowakyfoh.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_test', MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED: '1' };

function harness({ authStatus = 200, authId = owner, remote, window = state, envOverrides = {}, mark = async () => {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/v1/user')) return Response.json(authStatus === 200 ? { id: authId } : { code: 'invalid_token' }, { status: authStatus });
    const index = calls.filter(x => !x.url.endsWith('/auth/v1/user')).length - 1;
    return remote ? remote(String(url), options, index) : Response.json({ code: url === R5_WINDOW_INITIALIZER_URL ? 'PLAN_RUN_INITIALIZATION_INVALID' : 'LAB_REQUEST_INVALID' }, { status: 400 });
  };
  const output = {};
  const handler = createR5WindowAuthorizationProbe({
    env: { ...env, ...envOverrides }, fetchImpl, now: () => now, delay: async () => {},
    readWindow: async () => window, markVerified: mark,
    bearer: req => req.headers.authorization || '', readBody: async req => req.body || '{}',
    json: (res, status, body, headers = {}) => { Object.assign(output, { status, body, headers }); return output; },
  });
  return { handler, calls, output };
}

async function invoke(h, { method = 'POST', body = '{}', authorization = 'Bearer synthetic-session' } = {}) {
  const req = { method, body, headers: { authorization } };
  const res = {};
  return await h.handler(req, res);
}

test('effective window probe verifies Auth and all three deployed gates without mutating payloads', async () => {
  const marked = [];
  const h = harness({ mark: async proof => marked.push(proof) });
  const result = await invoke(h);
  assert.equal(result.status, 200);
  assert.equal(result.body.code, 'R5_WINDOW_AUTHORIZED');
  assert.equal(result.body.initialization_id, run);
  assert.deepEqual(h.calls.map(x => x.url), [`${env.SUPABASE_URL}/auth/v1/user`, R5_WINDOW_INITIALIZER_URL, R5_WINDOW_CANONICAL_URL, R5_WINDOW_CHECKPOINT_URL]);
  assert.deepEqual(h.calls.slice(1).map(x => JSON.parse(x.options.body)), [
    { mode: 'R5_AUTHORIZATION_PROBE', initialization_id: run }, {}, {},
  ]);
  assert.ok(h.calls.every(x => x.options.headers.authorization === 'Bearer synthetic-session'));
  assert.ok(h.calls.every(x => !JSON.stringify(x.options.body || '').includes('input_json')));
  assert.equal(marked.length, 1);
  assert.equal(marked[0].initialization_id, run);
});

test('wrong teacher, rejected JWT, expired window and ineffective remote gates fail with distinct codes', async t => {
  const wrong = harness({ authId: otherOwner });
  assert.equal((await invoke(wrong)).body.code, 'R5_WINDOW_TEACHER_IDENTITY_MISMATCH');
  assert.equal(wrong.calls.length, 1);
  const rejected = harness({ authStatus: 401 });
  assert.equal((await invoke(rejected)).body.code, 'R5_WINDOW_TEACHER_AUTH_REJECTED');
  const expired = harness({ window: { ...state, expires_at: '2026-12-03T11:59:59.000Z' } });
  assert.equal((await invoke(expired)).body.code, 'R5_WINDOW_EXPIRED');
  assert.equal(expired.calls.length, 0);
  const gate = harness({ remote: async url => Response.json({ code: 'PLAN_RUN_PREFLIGHT_DISABLED' }, { status: 404 }) });
  assert.equal((await invoke(gate)).body.code, 'R5_WINDOW_INITIALIZER_GATES_NOT_EFFECTIVE');
  const secretNotPropagated = harness({ remote: async url => url === R5_WINDOW_INITIALIZER_URL
    ? Response.json({ code: 'PLAN_RUN_INITIALIZATION_INVALID' }, { status: 400 })
    : Response.json({ code: 'LAB_CONFIGURATION_REQUIRED' }, { status: 503 }) });
  assert.equal((await invoke(secretNotPropagated)).body.code, 'R5_WINDOW_SECRET_CONFIGURATION_NOT_PROPAGATED');
  const canonicalGate = harness({ remote: async url => url === R5_WINDOW_INITIALIZER_URL
    ? Response.json({ code: 'PLAN_RUN_INITIALIZATION_INVALID' }, { status: 400 })
    : Response.json({ code: url === R5_WINDOW_CANONICAL_URL ? 'LAB_CANONICAL_WORKER_DISABLED' : 'LAB_REQUEST_INVALID' }, { status: url === R5_WINDOW_CANONICAL_URL ? 404 : 400 }) });
  assert.equal((await invoke(canonicalGate)).body.code, 'R5_WINDOW_CANONICAL_GATE_NOT_EFFECTIVE');
});

test('availability and closed gates receive bounded probe retries; policy failures do not retry', async () => {
  let canonicalCalls = 0;
  const retry = harness({ remote: async url => {
    if (url === R5_WINDOW_CANONICAL_URL && canonicalCalls++ === 0) return Response.json({ code: 'EDGE_TEMPORARILY_UNAVAILABLE' }, { status: 503 });
    return Response.json({ code: url === R5_WINDOW_INITIALIZER_URL ? 'PLAN_RUN_INITIALIZATION_INVALID' : 'LAB_REQUEST_INVALID' }, { status: 400 });
  } });
  assert.equal((await invoke(retry)).body.code, 'R5_WINDOW_AUTHORIZED');
  assert.equal(canonicalCalls, 2);
  let gateCalls = 0;
  const propagating = harness({ remote: async url => {
    if (url === R5_WINDOW_CHECKPOINT_URL && gateCalls++ === 0) return Response.json({ code: 'LAB_CHECKPOINT_HARNESS_DISABLED' }, { status: 404 });
    return Response.json({ code: url === R5_WINDOW_INITIALIZER_URL ? 'PLAN_RUN_INITIALIZATION_INVALID' : 'LAB_REQUEST_INVALID' }, { status: 400 });
  } });
  assert.equal((await invoke(propagating)).body.code, 'R5_WINDOW_AUTHORIZED');
  assert.equal(gateCalls, 2);
  let initCalls = 0;
  const denied = harness({ remote: async () => { initCalls++; return Response.json({ code: 'PLAN_RUN_TEST_ACCESS_DENIED' }, { status: 403 }); } });
  assert.equal((await invoke(denied)).body.code, 'R5_WINDOW_AUTHORIZED_IDENTITY_OR_UUID_NOT_PROPAGATED');
  assert.equal(initCalls, 1);
});

test('a previous window proof for the same UUID cannot authorize a later window', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'r5-window-proof-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const paths = {statePath:path.join(root,'active.json'),verifiedPath:path.join(root,'verified.json')};
  const { initialization_id, starts_at, expires_at } = state;
  const proof = {initialization_id,starts_at,expires_at,verified_at:new Date(now).toISOString()};
  await writeFile(paths.statePath,JSON.stringify(state));
  await markR5WindowProbeVerified(paths,proof);
  assert.deepEqual(JSON.parse(await readFile(paths.verifiedPath,'utf8')),proof);
  const nextStart = '2026-12-03T12:08:00.000Z', nextEnd = '2026-12-03T12:16:00.000Z';
  await writeFile(paths.statePath,JSON.stringify({...state,starts_at:nextStart,expires_at:nextEnd}));
  await assert.rejects(markR5WindowProbeVerified(paths,proof),/R5_WINDOW_STATE_CHANGED/);
  await assert.rejects(markR5WindowProbeVerified(paths,{...proof,starts_at:nextStart,expires_at:nextEnd,verified_at:nextStart}),/R5_WINDOW_VERIFICATION_RECORD_CONFLICT/);
});

test('initializer invalid-mode probe verifies Auth/admission before any plan_runs query or insert', async () => {
  let authCalls = 0, tableCalls = 0;
  const db = {
    auth: { getUser: async token => { authCalls++; assert.equal(token, 'synthetic-session'); return { data: { user: { id: owner } }, error: null }; } },
    from() { tableCalls++; throw new Error('PROBE_MUST_NOT_TOUCH_DATABASE'); },
  };
  const result = await initializePlanRun({
    db, authorization: 'Bearer synthetic-session',
    body: { mode: 'R5_AUTHORIZATION_PROBE', initialization_id: run },
    admission: { owner, runId: run, starts: state.starts_at, expires: state.expires_at }, now: () => now,
  });
  assert.equal(result.http_status, 400);
  assert.equal(result.body.code, 'PLAN_RUN_INITIALIZATION_INVALID');
  assert.equal(authCalls, 1);
  assert.equal(tableCalls, 0);
});

test('probe route rejects method mismatch and malformed client input before calling services', async () => {
  const h = harness();
  assert.equal((await invoke(h, { method: 'GET' })).status, 405);
  assert.equal((await invoke(h, { body: JSON.stringify({ initialization_id: run }) })).body.code, 'R5_WINDOW_PROBE_REQUEST_INVALID');
  assert.equal(h.calls.length, 0);
});

test('existing run probes the exact deployed coordinator authentication boundary without writing a context',async()=>{
  const key=Buffer.alloc(32,23).toString('base64url');
  const base={window:{...state,existing_run:true},envOverrides:{MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:key}};
  let signed=0;
  const h=harness({...base,remote:async(url,options)=>{
    const body=JSON.parse(options.body);
    if(body.operation){
      signed++;
      assert.ok(await verifyR5CoordinatorRequest({request:new Request(url,options),rawBody:options.body,key}));
      assert.equal(body.operation,'read_canonical_context');
      assert.equal(body.run_id,run);assert.ok(!('context' in body));
      return Response.json({code:'CANONICAL_CONTEXT_NOT_PERSISTED'},{status:404});
    }
    return Response.json({code:url===R5_WINDOW_INITIALIZER_URL?'PLAN_RUN_INITIALIZATION_INVALID':'LAB_REQUEST_INVALID'},{status:400});
  }});
  assert.equal((await invoke(h)).body.existing_run,true);assert.equal(signed,1);
  const denied=harness({...base,remote:async(url,options)=>JSON.parse(options.body).operation?
    Response.json({code:'LAB_COORDINATOR_AUTH_REQUIRED'},{status:403}):
    Response.json({code:url===R5_WINDOW_INITIALIZER_URL?'PLAN_RUN_INITIALIZATION_INVALID':'LAB_REQUEST_INVALID'},{status:400})});
  assert.equal((await invoke(denied)).body.code,'LAB_COORDINATOR_AUTH_REQUIRED');
});

test('normal consolidated server reads protected window record, runs authenticated probe and marks it verified', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'r5-window-probe-'));
  const profile = path.join(temp, 'MULTIPLAN-LAB-R5-Profile');
  await mkdir(profile, { recursive: true });
  const statePath = path.join(profile, 'active-window.json');
  const verifiedPath = path.join(profile, 'active-window-verified.json');
  const liveState = { ...state, starts_at: new Date(Date.now() - 60_000).toISOString(), expires_at: new Date(Date.now() + 8 * 60_000).toISOString() };
  await writeFile(statePath, JSON.stringify(liveState));
  const upstream = [];
  let enforceUuidScope = false;
  const server = createConsolidatedServer({
    env: { ...env, LOCALAPPDATA: temp, MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE: '1' },
    fetchImpl: async (url, options) => {
      upstream.push({ url: String(url), options });
      if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: owner }, { status: 200 });
      if (enforceUuidScope && String(url) === R5_WINDOW_INITIALIZER_URL && JSON.parse(options.body).initialization_id !== run) {
        return Response.json({ code: 'PLAN_RUN_TEST_ACCESS_DENIED' }, { status: 403 });
      }
      return Response.json({ code: String(url) === R5_WINDOW_INITIALIZER_URL ? 'PLAN_RUN_INITIALIZATION_INVALID' : 'LAB_REQUEST_INVALID' }, { status: 400 });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(temp, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = await fetch(`${base}/api/r5/window-probe`);
  assert.equal(get.status, 405);
  const probe = () => fetch(`${base}/api/r5/window-probe`, { method: 'POST', headers: { authorization: 'Bearer synthetic-session', 'content-type': 'application/json' }, body: '{}' });
  const denied = await probe();
  assert.equal(denied.status, 502);
  assert.equal((await denied.json()).code, 'R5_WINDOW_OTHER_UUID_REJECTION_UNCONFIRMED');
  await assert.rejects(readFile(verifiedPath, 'utf8'), { code: 'ENOENT' });
  enforceUuidScope = true;
  upstream.length = 0;
  const response = await probe();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).initialization_id, run);
  assert.equal(JSON.parse(await readFile(verifiedPath, 'utf8')).initialization_id, run);
  assert.equal(upstream.length, 5);
  const negative = JSON.parse(upstream.at(-1).options.body);
  assert.equal(negative.mode, 'R5_AUTHORIZATION_PROBE');
  assert.notEqual(negative.initialization_id, run);
  assert.ok(upstream.every(x => x.options.headers.authorization === 'Bearer synthetic-session'));
});
