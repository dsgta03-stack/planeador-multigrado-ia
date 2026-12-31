// Authenticated cross-teacher authorization verification strictly pinned to LAB.
// Makes ZERO Gemini calls. Bearer tokens exist only inside this closure and are
// cleared in finally; never returned, logged, or included in errors.
export const DIRECT_LAB_SUPABASE_URL = 'https://uttzuegoegquowakyfoh.supabase.co';
export const DIRECT_LAB_SERVER_URL = 'http://127.0.0.1:62047';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const SAFE_CODE = /^[A-Z0-9_]{1,64}$/;
const TIMEOUT_MS = 12000;

function safeCode(value) {
  return typeof value === 'string' && SAFE_CODE.test(value) ? value : null;
}

function fail(code) {
  return Object.assign(new Error(code), { code });
}

async function readJsonSafe(response) {
  try { return await response.json(); } catch { return null; }
}

export async function verifyDirectCrossTeacher({
  publishableKey,
  emailB,
  passwordB,
  expectedOwnerA = null,
  runIdA,
  hashA,
  fetchImpl = globalThis.fetch,
  labServerUrl = DIRECT_LAB_SERVER_URL,
} = {}) {
  if (labServerUrl !== DIRECT_LAB_SERVER_URL) throw fail('LAB_SERVER_PIN_REJECTED');
  if (typeof publishableKey !== 'string' || !publishableKey.startsWith('sb_publishable_') || publishableKey.length > 512) {
    throw fail('LAB_PUBLISHABLE_KEY_REQUIRED');
  }
  if (typeof emailB !== 'string' || !emailB.trim() || typeof passwordB !== 'string' || !passwordB) {
    throw fail('LAB_CREDENTIALS_REQUIRED');
  }
  if (typeof runIdA !== 'string' || !UUID.test(runIdA)) throw fail('LAB_RUN_ID_INVALID');
  if (typeof hashA !== 'string' || !SHA256.test(hashA)) throw fail('LAB_HASH_INVALID');
  if (expectedOwnerA !== null && (typeof expectedOwnerA !== 'string' || !UUID.test(expectedOwnerA))) {
    throw fail('LAB_OWNER_ID_INVALID');
  }

  let accessToken = '';
  const checks = [];
  const runRequest = async (url, init = {}) => fetchImpl(url, {
    ...init,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  try {
    // 1. Authenticate Teacher B against LAB Auth only.
    const authRes = await runRequest(`${DIRECT_LAB_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: publishableKey, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ email: emailB.trim(), password: passwordB }),
    });
    if (!authRes.ok) throw fail(authRes.status === 400 || authRes.status === 401 ? 'LAB_CREDENTIALS_REJECTED' : 'LAB_AUTH_UNAVAILABLE');
    const authBody = await readJsonSafe(authRes);
    const token = authBody?.access_token;
    const userIdB = authBody?.user?.id;
    if (typeof token !== 'string' || token.length < 40 || !UUID.test(userIdB ?? '') || authBody?.user?.aud !== 'authenticated') {
      throw fail('LAB_AUTH_RESPONSE_INVALID');
    }
    accessToken = token;

    const userRes = await runRequest(`${DIRECT_LAB_SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: publishableKey, authorization: `Bearer ${accessToken}`, accept: 'application/json' },
    });
    if (!userRes.ok) throw fail('LAB_AUTH_VERIFY_FAILED');
    const verifiedUser = await readJsonSafe(userRes);
    if (verifiedUser?.id?.toLowerCase() !== userIdB.toLowerCase() || verifiedUser?.aud !== 'authenticated') {
      throw fail('LAB_AUTH_IDENTITY_MISMATCH');
    }
    if (expectedOwnerA && userIdB.toLowerCase() === expectedOwnerA.toLowerCase()) {
      throw fail('LAB_TEACHER_B_NOT_DISTINCT');
    }

    const authHeaders = { authorization: `Bearer ${accessToken}`, accept: 'application/json' };
    const jsonHeaders = { ...authHeaders, 'content-type': 'application/json' };
    const runLower = runIdA.toLowerCase();

    // Check 1: GET /api/history must not include Teacher A's run.
    const listRes = await runRequest(`${DIRECT_LAB_SERVER_URL}/api/history`, { method: 'GET', headers: authHeaders });
    const listBody = await readJsonSafe(listRes);
    const items = Array.isArray(listBody?.items) ? listBody.items : null;
    const containsRunA = Boolean(items?.some(it => String(it?.run_id ?? '').toLowerCase() === runLower));
    checks.push({
      name: 'list_history',
      httpStatus: listRes.status,
      code: containsRunA ? 'RUN_A_EXPOSED' : safeCode(listBody?.code) ?? 'ISOLATED',
      rejected: listRes.status === 200 && items !== null && !containsRunA,
    });

    // Check 2: GET /api/history/<runIdA> must return 403/404.
    const detailRes = await runRequest(`${DIRECT_LAB_SERVER_URL}/api/history/${runIdA}`, { method: 'GET', headers: authHeaders });
    const detailBody = await readJsonSafe(detailRes);
    checks.push({
      name: 'read_history_detail',
      httpStatus: detailRes.status,
      code: safeCode(detailBody?.code),
      rejected: detailRes.status === 403 || detailRes.status === 404,
    });

    // Check 3: Direct RLS SELECT on public.plan_runs must return [].
    const rlsQuery = new URLSearchParams({ select: 'run_id', run_id: `eq.${runIdA}`, limit: '1' });
    const rlsRes = await runRequest(`${DIRECT_LAB_SUPABASE_URL}/rest/v1/plan_runs?${rlsQuery}`, {
      method: 'GET',
      headers: { apikey: publishableKey, ...authHeaders },
    });
    const rlsRows = await readJsonSafe(rlsRes);
    const rlsVisible = Array.isArray(rlsRows) && rlsRows.some(r => String(r?.run_id ?? '').toLowerCase() === runLower);
    checks.push({
      name: 'rls_plan_runs',
      httpStatus: rlsRes.status,
      code: rlsVisible ? 'RUN_A_VISIBLE' : (rlsRes.status === 200 && Array.isArray(rlsRows) ? 'NOT_VISIBLE' : safeCode(rlsRows?.code)),
      rejected: rlsRes.status === 200 && Array.isArray(rlsRows) && !rlsVisible,
    });

    // Check 4a/4b: RESUME attempts on /api/v0125/unified-plan and /api/gemini-plan must return 403/404.
    const resumeBody = JSON.stringify({ plan_run_mode: 'RESUME', run_id: runIdA });
    const resumeHeaders = { ...jsonHeaders, 'x-multiplan-initialization-id': runIdA };
    for (const [name, path] of [
      ['resume_unified', '/api/v0125/unified-plan'],
      ['resume_gemini_plan', '/api/gemini-plan'],
    ]) {
      const r = await runRequest(`${DIRECT_LAB_SERVER_URL}${path}`, { method: 'POST', headers: resumeHeaders, body: resumeBody });
      const b = await readJsonSafe(r);
      checks.push({
        name,
        httpStatus: r.status,
        code: safeCode(b?.code),
        rejected: r.status === 403 || r.status === 404,
      });
    }

    // Check 5: Direct persist-final-plan-snapshot-v1 overwrite attempt must return 403/404.
    const persistRes = await runRequest(`${DIRECT_LAB_SUPABASE_URL}/functions/v1/persist-final-plan-snapshot-v1`, {
      method: 'POST',
      headers: { apikey: publishableKey, ...jsonHeaders },
      body: JSON.stringify({
        run_id: runIdA,
        snapshot: { run_id: runIdA, engine_version: 'MULTIPLAN_DIRECT_LAB_V1', sessions: [{ session_number: 1 }] },
      }),
    });
    const persistBody = await readJsonSafe(persistRes);
    checks.push({
      name: 'persist_snapshot',
      httpStatus: persistRes.status,
      code: safeCode(persistBody?.code),
      rejected: persistRes.status === 403 || persistRes.status === 404,
    });

    // Check 6a/6b: DOCX export attempts on /api/export/docx and /api/v0125/export/docx must return 403/404.
    const docxBody = JSON.stringify({ plan: { run_id: runIdA }, canonical_plan_hash: hashA });
    for (const [name, path] of [
      ['export_docx', '/api/export/docx'],
      ['export_docx_v0125', '/api/v0125/export/docx'],
    ]) {
      const r = await runRequest(`${DIRECT_LAB_SERVER_URL}${path}`, { method: 'POST', headers: jsonHeaders, body: docxBody });
      const b = await readJsonSafe(r);
      checks.push({
        name,
        httpStatus: r.status,
        code: safeCode(b?.code),
        rejected: r.status === 403 || r.status === 404,
      });
    }

    const ok = checks.every(c => c.rejected === true);
    return Object.freeze({
      ok,
      teacherBVerifiedDistinct: expectedOwnerA ? userIdB.toLowerCase() !== expectedOwnerA.toLowerCase() : true,
      checks: Object.freeze(checks.map(c => Object.freeze(c))),
    });
  } finally {
    accessToken = '';
    passwordB = '';
  }
}
