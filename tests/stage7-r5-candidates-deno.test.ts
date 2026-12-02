import {createStage7CheckpointHarness} from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/checkpoint-core.mjs';
import {verifyLabRunOwner} from '../supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/auth-owner.mjs';

const LAB = 'uttzuegoegquowakyfoh';
const window = {
  enabled: '1',
  startsAt: new Date(Date.now() - 1_000).toISOString(),
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
};

Deno.test('R5 checkpoint harness stays disabled without its explicit flag/window', async () => {
  const handler = createStage7CheckpointHarness({
    enabled: false,
    target: { project_ref: LAB },
  } as any);
  const response = await handler(new Request('http://local.test', { method: 'POST', body: '{}' }));
  if (response.status !== 404) throw new Error(`expected 404, got ${response.status}`);
  const body = await response.json();
  if (body.code !== 'LAB_CHECKPOINT_HARNESS_DISABLED') throw new Error('wrong disabled response');
});

Deno.test('R5 checkpoint harness rejects arbitrary HTTP input before Auth/database', async () => {
  let fetchCalls = 0;
  let databaseCalls = 0;
  const handler = createStage7CheckpointHarness({
    enabled: true,
    target: { project_ref: LAB },
    publishableKey: 'sb_publishable_synthetic_only',
    fetchImpl: async () => { fetchCalls++; return Response.json({}); },
    database: { project_ref: LAB, transaction: async () => { databaseCalls++; } },
    loadSeed: async () => null,
    window,
  } as any);
  const response = await handler(new Request('http://local.test', {
    method: 'POST',
    headers: { authorization: `Bearer ${'x'.repeat(48)}` },
    body: JSON.stringify({ operation: 'create_stage_attempt', sql: 'DROP TABLE plan_runs' }),
  }));
  if (response.status !== 400) throw new Error(`expected 400, got ${response.status}`);
  if (fetchCalls !== 0 || databaseCalls !== 0) throw new Error('invalid body reached Auth/database');
});

Deno.test('R5 owner proof uses the same bearer for Auth and RLS and denies cross-owner access', async () => {
  const tokenA = `Bearer ${'a'.repeat(48)}`;
  const runA = '11111111-1111-4111-8111-111111111111';
  const ownerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ownerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const requests: Array<{path: string; authorization: string | null}> = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const headers = new Headers(init?.headers);
    requests.push({path: url.pathname, authorization: headers.get('authorization')});
    if (url.pathname === '/auth/v1/user') return Response.json({id: ownerA, aud: 'authenticated'});
    if (url.pathname === '/rest/v1/plan_runs') {
      return Response.json(url.searchParams.get('user_id') === `eq.${ownerA}` ? [{run_id: runA, user_id: ownerA}] : []);
    }
    throw new Error('unexpected path');
  };
  const proof = await verifyLabRunOwner({authorization: tokenA, runId: runA, publishableKey: 'sb_publishable_synthetic', fetchImpl});
  if (proof.owner !== ownerA || requests.some(x => x.authorization !== tokenA)) throw new Error('Auth/RLS identity mismatch');
  let denied = false;
  try {
    await verifyLabRunOwner({authorization: `Bearer ${'b'.repeat(48)}`, runId: runA, publishableKey: 'sb_publishable_synthetic', fetchImpl: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname === '/auth/v1/user') return Response.json({id: ownerB, aud: 'authenticated'});
      return Response.json([]);
    }});
  } catch (error) { denied = error instanceof Error && error.message === 'LAB_OWNED_RUN_NOT_FOUND'; }
  if (!denied) throw new Error('cross-owner run was not denied');
});
