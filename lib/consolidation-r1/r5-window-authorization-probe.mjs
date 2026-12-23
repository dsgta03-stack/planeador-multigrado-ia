import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createR5CoordinatorHeaders,R5_COORDINATOR_FUNCTION_PATH} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {deriveR5AttemptId} from '../../shadow/pipeline-v1/r5-attempt-initialization.mjs';

export const R5_WINDOW_PROBE_PATH = '/api/r5/window-probe';
export const R5_WINDOW_INITIALIZER_URL = 'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/initialize-plan-run-v1';
export const R5_WINDOW_CANONICAL_URL = 'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/multiplan-stage7-worker-canonical-r5-lab';
export const R5_WINDOW_CHECKPOINT_URL = 'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/multiplan-stage7-checkpoint-harness-r5-lab';

const LAB_URL = 'https://uttzuegoegquowakyfoh.supabase.co';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const UUID_V4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const jsonHeaders = { 'content-type': 'application/json', 'cache-control': 'no-store' };

export function r5WindowStatePaths({ env = process.env, home = os.homedir() } = {}) {
  const root = path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'MULTIPLAN-LAB-R5-Profile');
  return { statePath: path.join(root, 'active-window.json'), verifiedPath: path.join(root, 'active-window-verified.json') };
}

export async function readR5WindowState(paths = r5WindowStatePaths()) {
  try { return JSON.parse(await readFile(paths.statePath, 'utf8')); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw Error('R5_WINDOW_STATE_UNAVAILABLE'); }
}

export async function markR5WindowProbeVerified(paths, { initialization_id, starts_at, expires_at, verified_at }) {
  const state = await readR5WindowState(paths);
  if (!state || state.initialization_id !== initialization_id || state.starts_at !== starts_at || state.expires_at !== expires_at) throw Error('R5_WINDOW_STATE_CHANGED');
  await mkdir(path.dirname(paths.verifiedPath), { recursive: true });
  const payload = JSON.stringify({ initialization_id, starts_at, expires_at, verified_at });
  try { await writeFile(paths.verifiedPath, payload, { encoding: 'utf8', flag: 'wx' }); }
  catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    let existing;
    try { existing = JSON.parse(await readFile(paths.verifiedPath, 'utf8')); } catch { throw Error('R5_WINDOW_VERIFICATION_RECORD_CONFLICT'); }
    if (existing?.initialization_id !== initialization_id || existing.starts_at !== starts_at || existing.expires_at !== expires_at ||
        !(Date.parse(existing.verified_at) >= Date.parse(starts_at) && Date.parse(existing.verified_at) < Date.parse(expires_at))) {
      throw Error('R5_WINDOW_VERIFICATION_RECORD_CONFLICT');
    }
  }
}

function reply(json, res, status, body, headers = {}) {
  return json(res, status, body, { ...headers, 'cache-control': 'no-store' });
}

function classifyRemoteFailure(stage, status, code) {
  if (stage === 'initializer') {
    if (status === 401 || code === 'PLAN_RUN_AUTH_REQUIRED') return 'R5_WINDOW_TEACHER_AUTH_REJECTED';
    if (status === 403 || code === 'PLAN_RUN_TEST_ACCESS_DENIED') return 'R5_WINDOW_AUTHORIZED_IDENTITY_OR_UUID_NOT_PROPAGATED';
    if (status === 404 && code === 'PLAN_RUN_PREFLIGHT_DISABLED') return 'R5_WINDOW_INITIALIZER_GATES_NOT_EFFECTIVE';
    if (status === 503 && code === 'PLAN_RUN_CONFIGURATION_REQUIRED') return 'R5_WINDOW_SECRET_CONFIGURATION_NOT_PROPAGATED';
    if (status === 400 && code === 'PLAN_RUN_INITIALIZATION_INVALID') return null;
    if (status === 404) return 'R5_WINDOW_INITIALIZER_NOT_FOUND';
  } else {
    if (status === 401 || status === 403) return 'R5_WINDOW_TEACHER_AUTH_REJECTED';
    if (status === 404 && code === 'LAB_CANONICAL_WORKER_DISABLED') return 'R5_WINDOW_CANONICAL_GATE_NOT_EFFECTIVE';
    if (status === 404 && code === 'LAB_CHECKPOINT_HARNESS_DISABLED') return 'R5_WINDOW_CHECKPOINT_GATE_OR_WINDOW_NOT_EFFECTIVE';
    if (status === 503 && ['LAB_CONFIGURATION_REQUIRED', 'LAB_SEED_UNAVAILABLE'].includes(code)) return 'R5_WINDOW_SECRET_CONFIGURATION_NOT_PROPAGATED';
    if (status === 400 && code === 'LAB_REQUEST_INVALID') return null;
    if (status === 404) return 'R5_WINDOW_WORKER_NOT_FOUND';
  }
  if (status === 429 || status >= 500) return 'R5_WINDOW_REMOTE_AVAILABILITY_FAILED';
  return 'R5_WINDOW_REMOTE_CONTRACT_MISMATCH';
}

async function readJson(response) {
  try { return await response.json(); } catch { return null; }
}

/**
 * Authenticated, non-mutating status probe. Each request deliberately fails
 * contract validation only after the deployed function's gates and (for the
 * initializer) Supabase Auth/admission checks have run. No plan_runs RPC is
 * reached and no generation request is retried here.
 */
export function createR5WindowAuthorizationProbe({
  env = process.env, json, bearer, readBody, fetchImpl = fetch,
  readWindow = () => readR5WindowState(r5WindowStatePaths({ env })),
  markVerified = payload => markR5WindowProbeVerified(r5WindowStatePaths({ env }), payload),
  now = () => Date.now(), timeoutMs = 8000, retries = 3,
  delay = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  if (typeof json !== 'function' || typeof bearer !== 'function' || typeof readBody !== 'function') throw Error('R5_WINDOW_PROBE_CONFIGURATION_REQUIRED');
  return async function r5WindowAuthorizationProbe(req, res) {
    if (req.method !== 'POST') return reply(json, res, 405, { code: 'METHOD_NOT_ALLOWED', route: R5_WINDOW_PROBE_PATH }, { allow: 'POST' });
    if (env.MULTIPLAN_AUTH_LAB_ENABLED !== '1' || env.SUPABASE_URL !== LAB_URL || env.MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED !== '1') {
      return reply(json, res, 404, { code: 'R5_WINDOW_PROBE_DISABLED' });
    }
    const authorization = bearer(req);
    if (!/^Bearer \S+$/.test(authorization || '')) return reply(json, res, 401, { code: 'R5_WINDOW_TEACHER_AUTH_REQUIRED' });
    let body;
    try { body = JSON.parse(await readBody(req, 256) || '{}'); }
    catch { return reply(json, res, 400, { code: 'R5_WINDOW_PROBE_REQUEST_INVALID' }); }
    if (!body || Array.isArray(body) || Object.keys(body).length !== 0) return reply(json, res, 400, { code: 'R5_WINDOW_PROBE_REQUEST_INVALID' });

    const persistentLabMode = env.MULTIPLAN_R5_PERSISTENT_LAB_MODE === '1' && env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE !== '1';
    if (persistentLabMode) {
      const publishable = env.SUPABASE_PUBLISHABLE_KEY;
      if (typeof publishable !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishable)) {
        return reply(json, res, 503, { code: 'R5_WINDOW_LAB_PUBLISHABLE_KEY_UNAVAILABLE' });
      }
      let authResponse, authUser;
      try {
        authResponse = await fetchImpl(`${LAB_URL}/auth/v1/user`, {
          method: 'GET', headers: { apikey: publishable, authorization },
          signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
        });
        authUser = await readJson(authResponse);
      } catch { return reply(json, res, 503, { code: 'R5_WINDOW_AUTH_SERVICE_UNAVAILABLE' }); }
      if (authResponse.status === 401 || authResponse.status === 403) return reply(json, res, 401, { code: 'R5_WINDOW_TEACHER_AUTH_REJECTED' });
      if (authResponse.status !== 200 || !UUID.test(authUser?.id || '')) return reply(json, res, 503, { code: 'R5_WINDOW_AUTH_RESPONSE_INVALID' });
      // An authenticated session alone does not prove admission. Only the
      // initializer knows the current Edge allowlist. This body cannot insert.
      try {
        const probe = await fetchImpl(R5_WINDOW_INITIALIZER_URL, {
          method: 'POST', headers: { apikey: publishable, authorization, ...jsonHeaders },
          body: JSON.stringify({ mode: 'R5_AUTHORIZATION_PROBE' }),
          signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
        });
        const proof = await readJson(probe);
        if (probe.status === 400 && proof?.code === 'PLAN_RUN_INITIALIZATION_INVALID' && proof.persistent_admitted === true)
          return reply(json, res, 200, { code: 'R5_PERSISTENT_LAB_ACTIVE', active: true, persistent: true });
        if (probe.status === 403) return reply(json, res, 403, { code: 'R5_WINDOW_TEACHER_IDENTITY_MISMATCH' });
        if (probe.status === 401) return reply(json, res, 401, { code: 'R5_WINDOW_TEACHER_AUTH_REJECTED' });
      } catch { /* No remote proof. Never disclose a provider error or header. */ }
      return reply(json, res, 503, { code: 'R5_PERSISTENT_ADMISSION_UNCONFIRMED' });
    }

    let state;
    try { state = await readWindow(); } catch { return reply(json, res, 503, { code: 'R5_WINDOW_STATE_UNAVAILABLE' }); }
    if (!state) return reply(json, res, 200, { code: 'R5_WINDOW_NOT_ACTIVE', active: false });
    const starts = Date.parse(state.starts_at), expires = Date.parse(state.expires_at);
    if (!UUID.test(state.owner_id || '') || !UUID_V4.test(state.initialization_id || '') ||
        !Number.isFinite(starts) || !Number.isFinite(expires) || expires <= starts || expires - starts > 600000) {
      return reply(json, res, 503, { code: 'R5_WINDOW_STATE_INVALID' });
    }
    if (now() < starts) return reply(json, res, 409, { code: 'R5_WINDOW_NOT_STARTED' });
    if (now() >= expires) return reply(json, res, 410, { code: 'R5_WINDOW_EXPIRED' });

    const publishable = env.SUPABASE_PUBLISHABLE_KEY;
    if (typeof publishable !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishable)) {
      return reply(json, res, 503, { code: 'R5_WINDOW_LAB_PUBLISHABLE_KEY_UNAVAILABLE' });
    }
    let authResponse, authUser;
    try {
      authResponse = await fetchImpl(`${LAB_URL}/auth/v1/user`, {
        method: 'GET', headers: { apikey: publishable, authorization },
        signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      });
      authUser = await readJson(authResponse);
    } catch { return reply(json, res, 503, { code: 'R5_WINDOW_AUTH_SERVICE_UNAVAILABLE' }); }
    if (authResponse.status === 401 || authResponse.status === 403) return reply(json, res, 401, { code: 'R5_WINDOW_TEACHER_AUTH_REJECTED' });
    if (authResponse.status !== 200 || !UUID.test(authUser?.id || '')) return reply(json, res, 503, { code: 'R5_WINDOW_AUTH_RESPONSE_INVALID' });
    if (authUser.id.toLowerCase() !== state.owner_id.toLowerCase()) return reply(json, res, 403, { code: 'R5_WINDOW_TEACHER_IDENTITY_MISMATCH' });
    const checks = [
      { stage: 'initializer', url: R5_WINDOW_INITIALIZER_URL, body: { mode: 'R5_AUTHORIZATION_PROBE', initialization_id: state.initialization_id }, expected: 'PLAN_RUN_INITIALIZATION_INVALID' },
      { stage: 'canonical', url: R5_WINDOW_CANONICAL_URL, body: {}, expected: 'LAB_REQUEST_INVALID' },
      { stage: 'checkpoint', url: R5_WINDOW_CHECKPOINT_URL, body: {}, expected: 'LAB_REQUEST_INVALID' },
    ];
    for (const check of checks) {
      let response, result;
      const attempts = Math.min(3, Math.max(1, retries));
      for (let attempt = 0; attempt < attempts; attempt++) {
        if (now() >= expires) return reply(json, res, 410, { code: 'R5_WINDOW_EXPIRED', component: check.stage });
        try {
          response = await fetchImpl(check.url, {
            method: 'POST', headers: { apikey: publishable, authorization, ...jsonHeaders },
            body: JSON.stringify(check.body), signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
          });
          result = await readJson(response);
        } catch {
          if (attempt + 1 >= attempts) return reply(json, res, 503, { code: 'R5_WINDOW_REMOTE_AVAILABILITY_FAILED', component: check.stage });
          await delay(250 * (attempt + 1));
          continue;
        }
        const code = typeof result?.code === 'string' ? result.code : '';
        if (response.status === 400 && code === check.expected) break;
        const failure = classifyRemoteFailure(check.stage, response.status, code);
        if (!failure) break;
        const gatePropagating = failure.endsWith('_NOT_EFFECTIVE');
        if ((gatePropagating || failure === 'R5_WINDOW_REMOTE_AVAILABILITY_FAILED') && attempt + 1 < attempts) {
          await delay((gatePropagating ? 1000 : 250) * (attempt + 1));
          continue;
        }
        const failureStatus = failure === 'R5_WINDOW_EXPIRED' ? 410
          : failure.includes('AUTH_REJECTED') ? 401
          : failure.includes('IDENTITY_MISMATCH') || failure === 'R5_WINDOW_AUTHORIZED_IDENTITY_OR_UUID_NOT_PROPAGATED' ? 403
          : gatePropagating ? 409
          : failure.includes('NOT_FOUND') ? 404
          : failure.includes('CONTRACT_MISMATCH') ? 502
          : 503;
        return reply(json, res, failureStatus,
          { code: failure, component: check.stage, upstream_status: response.status });
      }
      if (response?.status !== 400 || result?.code !== check.expected) return reply(json, res, 503, { code: 'R5_WINDOW_REMOTE_CONTRACT_MISMATCH', component: check.stage });
    }
    if (env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE === '1') {
      if (now() >= expires) return reply(json, res, 410, { code: 'R5_WINDOW_EXPIRED' });
      // Same legitimate JWT; deliberately invalid mode cannot insert.
      let wrongRun = randomUUID();
      while (wrongRun === state.initialization_id) wrongRun = randomUUID();
      try {
        const denied = await fetchImpl(R5_WINDOW_INITIALIZER_URL, {
          method: 'POST', headers: { apikey: publishable, authorization, ...jsonHeaders },
          body: JSON.stringify({ mode: 'R5_AUTHORIZATION_PROBE', initialization_id: wrongRun }),
          signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
        });
        if (denied.status !== 403 || (await readJson(denied))?.code !== 'PLAN_RUN_TEST_ACCESS_DENIED') {
          return reply(json, res, 502, { code: 'R5_WINDOW_OTHER_UUID_REJECTION_UNCONFIRMED' });
        }
      } catch {
        return reply(json, res, 503, { code: 'R5_WINDOW_OTHER_UUID_PROBE_UNAVAILABLE' });
      }
    }
    if (state.existing_run === true) {
      // A deliberately malformed probe stops before HMAC, ownership or SQL.
      // For an existing owned run, exercise the actual signed read as well.
      const runId = state.initialization_id;
      const attemptId = deriveR5AttemptId({owner:authUser.id,run_id:runId,request_id:runId});
      const rawBody = JSON.stringify({operation:'read_canonical_context',run_id:runId,attempt_id:attemptId,delivery:'coordinator'});
      let response;
      try {
        const headers = await createR5CoordinatorHeaders({key:env.MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64,pathname:R5_COORDINATOR_FUNCTION_PATH,nonce:globalThis.crypto.randomUUID(),rawBody});
        response = await fetchImpl(R5_WINDOW_CANONICAL_URL,{method:'POST',headers:{apikey:publishable,authorization,...jsonHeaders,...headers},body:rawBody,signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
      } catch { return reply(json,res,503,{code:'R5_WINDOW_SIGNED_CANONICAL_UNAVAILABLE',component:'canonical'}); }
      const result = await readJson(response);
      if (!(response.status===404&&result?.code==='CANONICAL_CONTEXT_NOT_PERSISTED') &&
          !(response.status===200&&result?.code==='LAB_PRIVATE_BUNDLE'&&result.run_id===runId&&result.attempt_id===attemptId&&result.owner_id===authUser.id)) {
        const safe = new Set(['LAB_COORDINATOR_AUTH_REQUIRED','RECOVERY_ACCESS_DENIED','RECOVERY_FORBIDDEN','RECOVERY_OWNED_RUN_NOT_FOUND','LAB_CANONICAL_WORKER_DISABLED','LAB_CONFIGURATION_REQUIRED','LAB_RESTRICTED_ROLE_REQUIRED','CANONICAL_CONTEXT_BINDING_MISMATCH','CANONICAL_CONTEXT_CORRUPT']);
        return reply(json,res,response.status>=400&&response.status<=599?response.status:502,
          {code:safe.has(result?.code)?result.code:'R5_WINDOW_SIGNED_CANONICAL_REJECTED',component:'canonical',upstream_status:response.status});
      }
    }
    let finalState;
    try { finalState = await readWindow(); } catch { return reply(json, res, 503, { code: 'R5_WINDOW_STATE_UNAVAILABLE' }); }
    if (!finalState || finalState.initialization_id !== state.initialization_id || finalState.owner_id !== state.owner_id ||
        finalState.starts_at !== state.starts_at || finalState.expires_at !== state.expires_at || finalState.existing_run !== state.existing_run) {
      return reply(json, res, 409, { code: 'R5_WINDOW_STATE_CHANGED' });
    }
    if (now() >= expires) return reply(json, res, 410, { code: 'R5_WINDOW_EXPIRED' });
    try {
      await markVerified({ initialization_id: state.initialization_id, starts_at: state.starts_at, expires_at: state.expires_at, verified_at: new Date(now()).toISOString() });
    } catch { return reply(json, res, 503, { code: 'R5_WINDOW_VERIFICATION_RECORD_FAILED' }); }
    return reply(json, res, 200, { code: 'R5_WINDOW_AUTHORIZED', active:true, initialization_id:state.initialization_id, expires_at:state.expires_at, existing_run:state.existing_run===true });
  };
}
