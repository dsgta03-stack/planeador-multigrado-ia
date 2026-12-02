import postgres from 'npm:postgres@3.4.3';
import {hash, assertContract} from '../artifacts/recovery-stage7-isolated-r4-canonical-worker-final3/vendor/contracts.mjs';
import {createAuthenticatedCanonicalLabWorker} from '../artifacts/recovery-stage7-isolated-r4-canonical-worker-final3/vendor/worker-core.mjs';

Deno.test('final3 Deno package resolves the pinned driver without connecting', () => {
  if (typeof postgres !== 'function') throw new Error('DRIVER_IMPORT_FAILED');
});

Deno.test('final3 schemas and canonical hash code execute under Deno', () => {
  if (hash({a: 1}) !== hash({a: 1})) throw new Error('HASH_FAILED');
  let rejected = false;
  try { assertContract('CurriculumSnapshotV1', {}); } catch { rejected = true; }
  if (!rejected) throw new Error('SCHEMA_FAILED_OPEN');
});

Deno.test('final3 worker disabled gate rejects before auth or database access', async () => {
  let fetchCalls = 0;
  let databaseCalls = 0;
  const handler = (createAuthenticatedCanonicalLabWorker as any)({
    enabled: false,
    fetchImpl: () => { fetchCalls++; throw new Error('FETCH_MUST_NOT_RUN'); },
    database: {transaction: () => { databaseCalls++; throw new Error('DATABASE_MUST_NOT_RUN'); }},
  });
  const response = await handler(new Request('https://local.invalid', {method: 'POST', body: '{}'}));
  const body = await response.json();
  if (response.status !== 404 || body.code !== 'LAB_CANONICAL_WORKER_DISABLED' || fetchCalls !== 0 || databaseCalls !== 0) {
    throw new Error('DISABLED_GATE_FAILED');
  }
});

Deno.test('final3 actual entrypoint serves disabled response over loopback only', async () => {
  const envKey = 'MULTIPLAN_STAGE7_CANONICAL_ENABLED';
  const previous = Deno.env.get(envKey);
  Deno.env.delete(envKey);
  const originalServe = Deno.serve as any;
  let server: any;
  Deno.serve = ((handler: any) => {
    server = originalServe({hostname: '127.0.0.1', port: 0, onListen: () => {}}, handler);
    return server;
  }) as typeof Deno.serve;
  try {
    await import('../artifacts/recovery-stage7-isolated-r4-canonical-worker-final3/index.ts');
    if (!server) throw new Error('ENTRYPOINT_NOT_REGISTERED');
    const response = await fetch(`http://127.0.0.1:${server.addr.port}/`, {method: 'POST', body: '{}'});
    const body = await response.json();
    if (response.status !== 404 || body.code !== 'LAB_CANONICAL_WORKER_DISABLED') throw new Error('ENTRYPOINT_GATE_FAILED');
  } finally {
    Deno.serve = originalServe;
    await server?.shutdown();
    if (previous === undefined) Deno.env.delete(envKey); else Deno.env.set(envKey, previous);
  }
});
