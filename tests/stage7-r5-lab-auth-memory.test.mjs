import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STAGE7_R5_LAB_URL,
  createLabMemoryAuthClient,
  verifyLabAuthOnly,
  verifyLabAuthIsolation,
} from '../lib/stage7-r5/lab-auth-memory.mjs';

const key = 'sb_publishable_lab_test_key_only';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RUN_A = '11111111-1111-4111-8111-111111111111';
const tokenA = 'a'.repeat(80);
const tokenB = 'b'.repeat(80);
function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
function authFetch({ failEmail = null, expire = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    calls.push({ url: parsed.origin + parsed.pathname, method: init.method, headers: init.headers, body: init.body });
    assert.equal(parsed.origin, STAGE7_R5_LAB_URL);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.headers.apikey, key);
    if (parsed.pathname === '/auth/v1/token') {
      const body = JSON.parse(init.body);
      if (body.email === failEmail) return response({ message: 'do not surface this detail' }, 400);
      const isA = body.email === 'a@lab.invalid';
      return response({ access_token: isA ? tokenA : tokenB, expires_in: expire ? 0.001 : 3600,
        user: { id: isA ? A : B, aud: 'authenticated' } });
    }
    if (parsed.pathname === '/auth/v1/user') {
      return response({ id: init.headers.authorization === `Bearer ${tokenA}` ? A : B, aud: 'authenticated' });
    }
    if (parsed.pathname === '/rest/v1/plan_runs') {
      const who = init.headers.authorization === `Bearer ${tokenA}` ? A : B;
      const runId = parsed.searchParams.get('run_id')?.slice(3);
      assert.equal(parsed.searchParams.get('select'), 'run_id');
      return response(who === A && runId === RUN_A ? [{ run_id: RUN_A }] : []);
    }
    throw new Error('Unexpected route');
  };
  return { fetchImpl, calls };
}

test('client is pinned to LAB and requires only a publishable key', () => {
  assert.equal(STAGE7_R5_LAB_URL, 'https://uttzuegoegquowakyfoh.supabase.co');
  assert.throws(() => createLabMemoryAuthClient({ publishableKey: 'service_role_secret' }), { code: 'LAB_PUBLISHABLE_KEY_REQUIRED' });
});

test('a supplied production URL cannot redirect the isolated client', async () => {
  const { fetchImpl, calls } = authFetch();
  const client = createLabMemoryAuthClient({ publishableKey: key, baseUrl: 'https://dvcrwzxznuqongutnifn.supabase.co', fetchImpl });
  await client.signInWithPassword({ email: 'a@lab.invalid', password: 'synthetic-password-A' });
  assert.ok(calls.every(c => c.url.startsWith(STAGE7_R5_LAB_URL)));
});

test('A and B authenticate as distinct identities; B cannot read A plan_run through same-JWT RLS', async () => {
  const { fetchImpl, calls } = authFetch();
  const result = await verifyLabAuthIsolation({
    publishableKey: key,
    accountA: { email: 'a@lab.invalid', password: 'synthetic-password-A' },
    accountB: { email: 'b@lab.invalid', password: 'synthetic-password-B' },
    runIdA: RUN_A,
    fetchImpl,
  });
  assert.deepEqual(result, { identitiesDistinct: true, aCanReadOwn: true, bCannotReadA: true });
  const authA = calls.find(c => c.url.endsWith('/auth/v1/user') && c.headers.authorization === `Bearer ${tokenA}`);
  const rlsA = calls.find(c => c.url.includes('/rest/v1/plan_runs') && c.headers.authorization === `Bearer ${tokenA}`);
  const rlsB = calls.find(c => c.url.includes('/rest/v1/plan_runs') && c.headers.authorization === `Bearer ${tokenB}`);
  assert.ok(authA && rlsA && rlsB);
  assert.equal(rlsA.headers.authorization, authA.headers.authorization);
  assert.equal(rlsB.headers.authorization, `Bearer ${tokenB}`);
  assert.ok(calls.every(c => c.url.startsWith(STAGE7_R5_LAB_URL)));
  assert.equal(calls.some(c => c.url.includes('dvcrwzxznuqongutnifn')), false);
});

test('AUTH_ONLY validates two distinct Auth identities and never queries plan_runs', async () => {
  const { fetchImpl, calls } = authFetch();
  const result = await verifyLabAuthOnly({
    publishableKey: key,
    accountA: { email: 'a@lab.invalid', password: 'synthetic-password-A' },
    accountB: { email: 'b@lab.invalid', password: 'synthetic-password-B' },
    fetchImpl,
  });
  assert.deepEqual(result, { aAuth: 'PASS', bAuth: 'PASS', identitiesDistinct: true, errorCodeA: null, errorCodeB: null, identityErrorCode: null });
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.url.includes('/auth/v1/')));
});

test('AUTH_ONLY identifies invalid A and does not attempt B', async () => {
  const { fetchImpl, calls } = authFetch({ failEmail: 'wrong@lab.invalid' });
  const result = await verifyLabAuthOnly({
    publishableKey: key,
    accountA: { email: 'wrong@lab.invalid', password: 'synthetic-invalid' },
    accountB: { email: 'b@lab.invalid', password: 'synthetic-password-B' },
    fetchImpl,
  });
  assert.deepEqual(result, { aAuth: 'FAIL', bAuth: 'PASS', identitiesDistinct: false, errorCodeA: 'LAB_CREDENTIALS_REJECTED', errorCodeB: null, identityErrorCode: null });
  assert.equal(calls.length, 3);
});

test('AUTH_ONLY identifies invalid B after A passes and does not proceed to RLS', async () => {
  const { fetchImpl, calls } = authFetch({ failEmail: 'wrong@lab.invalid' });
  const result = await verifyLabAuthOnly({
    publishableKey: key,
    accountA: { email: 'a@lab.invalid', password: 'synthetic-password-A' },
    accountB: { email: 'wrong@lab.invalid', password: 'synthetic-invalid' },
    fetchImpl,
  });
  assert.deepEqual(result, { aAuth: 'PASS', bAuth: 'FAIL', identitiesDistinct: false, errorCodeA: null, errorCodeB: 'LAB_CREDENTIALS_REJECTED', identityErrorCode: null });
  assert.equal(calls.filter(call => call.url.includes('/rest/v1/')).length, 0);
});

test('AUTH_ONLY authenticates both but rejects identical identities', async () => {
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/auth/v1/token') return response({ access_token: tokenA, expires_in: 3600, user: { id: A, aud: 'authenticated' } });
    if (parsed.pathname === '/auth/v1/user') return response({ id: A, aud: 'authenticated' });
    throw new Error('Unexpected route');
  };
  const result = await verifyLabAuthOnly({
    publishableKey: key,
    accountA: { email: 'a@lab.invalid', password: 'synthetic-password-A' },
    accountB: { email: 'b@lab.invalid', password: 'synthetic-password-B' },
    fetchImpl,
  });
  assert.deepEqual(result, { aAuth: 'PASS', bAuth: 'PASS', identitiesDistinct: false, errorCodeA: null, errorCodeB: null, identityErrorCode: 'LAB_ACCOUNTS_NOT_DISTINCT' });
});

test('AUTH_ONLY reports both credential failures independently', async () => {
  const { fetchImpl, calls } = authFetch({ failEmail: 'wrong@lab.invalid' });
  const result = await verifyLabAuthOnly({
    publishableKey: key,
    accountA: { email: 'wrong@lab.invalid', password: 'synthetic-invalid-A' },
    accountB: { email: 'wrong@lab.invalid', password: 'synthetic-invalid-B' },
    fetchImpl,
  });
  assert.deepEqual(result, { aAuth: 'FAIL', bAuth: 'FAIL', identitiesDistinct: false, errorCodeA: 'LAB_CREDENTIALS_REJECTED', errorCodeB: 'LAB_CREDENTIALS_REJECTED', identityErrorCode: null });
  assert.equal(calls.length, 2);
});

test('tokens are not returned, persisted, or exposed by client methods', async () => {
  const { fetchImpl, calls } = authFetch();
  const client = createLabMemoryAuthClient({ publishableKey: key, fetchImpl });
  const safe = await client.signInWithPassword({ email: 'a@lab.invalid', password: 'synthetic-password-A' });
  assert.deepEqual(Object.keys(safe).sort(), ['expiresAt', 'userId']);
  assert.doesNotMatch(JSON.stringify(safe), /access_token|refresh_token|Bearer/);
  assert.equal(JSON.stringify(safe).includes(tokenA), false);
  assert.deepEqual(Object.keys(client).sort(), ['canReadPlanRun', 'sessionInfo', 'signInWithPassword', 'signOutMemoryOnly']);
  assert.doesNotMatch(readFileSync(new URL('../lib/stage7-r5/lab-auth-memory.mjs', import.meta.url), 'utf8'), /localStorage|sessionStorage|document\.cookie/);
  assert.ok(calls.every(c => !/refresh_token/.test(c.body ?? '')));
  client.signOutMemoryOnly();
  assert.throws(() => client.sessionInfo(), { code: 'LAB_SESSION_REQUIRED' });
});

test('expired session is rejected locally without refresh or RLS request', async () => {
  const { fetchImpl, calls } = authFetch({ expire: true });
  const client = createLabMemoryAuthClient({ publishableKey: key, fetchImpl });
  await client.signInWithPassword({ email: 'a@lab.invalid', password: 'synthetic-password-A' });
  await new Promise(resolve => setTimeout(resolve, 10));
  await assert.rejects(client.canReadPlanRun(RUN_A), { code: 'LAB_SESSION_EXPIRED' });
  assert.equal(calls.filter(c => c.url.includes('/rest/v1/')).length, 0);
  assert.equal(calls.filter(c => c.url.includes('/auth/v1/token')).length, 1);
});

test('incorrect credentials are rejected with a sanitized error and no later requests', async () => {
  const { fetchImpl, calls } = authFetch({ failEmail: 'wrong@lab.invalid' });
  const client = createLabMemoryAuthClient({ publishableKey: key, fetchImpl });
  await assert.rejects(client.signInWithPassword({ email: 'wrong@lab.invalid', password: 'synthetic-invalid' }), error => {
    assert.equal(error.code, 'LAB_CREDENTIALS_REJECTED');
    assert.equal(error.message, 'LAB_CREDENTIALS_REJECTED');
    return true;
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${STAGE7_R5_LAB_URL}/auth/v1/token`);
});

test('RLS absence and inaccessible resources share one non-enumerating result', async () => {
  const { fetchImpl } = authFetch();
  const client = createLabMemoryAuthClient({ publishableKey: key, fetchImpl });
  await client.signInWithPassword({ email: 'b@lab.invalid', password: 'synthetic-password-B' });
  assert.equal(await client.canReadPlanRun(RUN_A), 'NOT_VISIBLE');
  assert.equal(await client.canReadPlanRun('99999999-9999-4999-8999-999999999999'), 'NOT_VISIBLE');
});
