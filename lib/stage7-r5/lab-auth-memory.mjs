// Isolated Supabase-LAB Auth client for controlled acceptance preparation.
// Uses only the LAB publishable key and keeps bearer tokens in this closure.
// It intentionally has no persistence, refresh, cookie, or logging behavior.
export const STAGE7_R5_LAB_URL = 'https://uttzuegoegquowakyfoh.supabase.co';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const LAB_KEY_PREFIX = 'sb_publishable_';
const timeoutMs = 7000;

function fail(code) {
  return Object.assign(new Error(code), { code });
}

function validPublishableKey(value) {
  return typeof value === 'string' && value.startsWith(LAB_KEY_PREFIX) && value.length <= 512;
}

function parseJsonSafely(response) {
  return response.json().catch(() => { throw fail('LAB_AUTH_RESPONSE_INVALID'); });
}

function normalizeCredentialError(status) {
  if (status === 400 || status === 401) return 'LAB_CREDENTIALS_REJECTED';
  if (status === 403) return 'LAB_AUTH_FORBIDDEN';
  return 'LAB_AUTH_UNAVAILABLE';
}

/**
 * Create a single-account, memory-only LAB auth client.
 * The URL is pinned and cannot be overridden to production or another project.
 */
export function createLabMemoryAuthClient({ publishableKey, fetchImpl = globalThis.fetch } = {}) {
  if (!validPublishableKey(publishableKey)) throw fail('LAB_PUBLISHABLE_KEY_REQUIRED');
  if (typeof fetchImpl !== 'function') throw fail('LAB_FETCH_UNAVAILABLE');

  let session = null;
  const baseHeaders = Object.freeze({ apikey: publishableKey, accept: 'application/json' });

  async function request(path, { method = 'GET', body, accessToken } = {}) {
    const pathname = path.split('?', 1)[0];
    if (!['/auth/v1/token', '/auth/v1/user', '/rest/v1/plan_runs'].includes(pathname)) {
      throw fail('LAB_AUTH_PATH_DENIED');
    }
    if (pathname === '/auth/v1/token' && path !== '/auth/v1/token?grant_type=password') throw fail('LAB_AUTH_PATH_DENIED');
    if (pathname === '/rest/v1/plan_runs') {
      const query = new URL(`${STAGE7_R5_LAB_URL}${path}`).searchParams;
      const keys = [...query.keys()].sort();
      if (keys.join(',') !== 'limit,run_id,select' || query.get('select') !== 'run_id' ||
          query.get('limit') !== '1' || !/^eq\.[a-f0-9-]{36}$/i.test(query.get('run_id') ?? '')) {
        throw fail('LAB_AUTH_PATH_DENIED');
      }
    }
    const headers = { ...baseHeaders };
    if (accessToken) headers.authorization = `Bearer ${accessToken}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response;
    try {
      response = await fetchImpl(`${STAGE7_R5_LAB_URL}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
        credentials: 'omit',
        cache: 'no-store',
      });
    } catch {
      throw fail('LAB_AUTH_NETWORK_ERROR');
    }
    if (!response.ok) throw fail(path.startsWith('/auth/')
      ? normalizeCredentialError(response.status)
      : response.status === 401 ? 'LAB_SESSION_INVALID'
        : response.status === 403 ? 'LAB_RLS_DENIED' : 'LAB_RLS_LOOKUP_FAILED');
    return parseJsonSafely(response);
  }

  function requireActiveSession() {
    if (!session) throw fail('LAB_SESSION_REQUIRED');
    if (Date.now() >= session.expiresAtMs) {
      session = null;
      throw fail('LAB_SESSION_EXPIRED');
    }
    return session;
  }

  return Object.freeze({
    /** Credentials exist only for this call; bearer is retained only in memory. */
    async signInWithPassword({ email, password } = {}) {
      if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
        throw fail('LAB_CREDENTIALS_REQUIRED');
      }
      session = null;
      const result = await request('/auth/v1/token?grant_type=password', {
        method: 'POST', body: { email: email.trim(), password },
      });
      const accessToken = result?.access_token;
      const expiresIn = Number(result?.expires_in);
      const userId = result?.user?.id;
      if (typeof accessToken !== 'string' || accessToken.length < 40 || accessToken.length > 4096 ||
          !UUID.test(userId ?? '') || result?.user?.aud !== 'authenticated' ||
          !Number.isFinite(expiresIn) || expiresIn <= 0) {
        throw fail('LAB_AUTH_RESPONSE_INVALID');
      }
      const expiresAtMs = Date.now() + expiresIn * 1000;
      session = { accessToken, expiresAtMs, userId: userId.toLowerCase() };

      // Verify the issued session with Supabase Auth rather than trusting the token response alone.
      let verified;
      try {
        verified = await request('/auth/v1/user', { accessToken });
      } catch (error) {
        session = null;
        throw error;
      }
      if (verified?.id?.toLowerCase() !== session.userId || verified?.aud !== 'authenticated') {
        session = null;
        throw fail('LAB_AUTH_IDENTITY_MISMATCH');
      }
      return Object.freeze({ userId: session.userId, expiresAt: new Date(expiresAtMs).toISOString() });
    },

    /** RLS check uses this exact session bearer and does not select owner or payload fields. */
    async canReadPlanRun(runId) {
      const current = requireActiveSession();
      if (typeof runId !== 'string' || !UUID.test(runId)) throw fail('LAB_RUN_ID_INVALID');
      const query = new URLSearchParams({ select: 'run_id', run_id: `eq.${runId}`, limit: '1' });
      const rows = await request(`/rest/v1/plan_runs?${query}`, { accessToken: current.accessToken });
      if (!Array.isArray(rows)) throw fail('LAB_RLS_RESPONSE_INVALID');
      // Same result for an absent row and another owner's row; this avoids an existence oracle.
      return rows.some(row => row?.run_id?.toLowerCase() === runId.toLowerCase())
        ? 'VISIBLE' : 'NOT_VISIBLE';
    },

    /** Safe metadata only. No API returns the token or raw Auth session. */
    sessionInfo() {
      const current = requireActiveSession();
      return Object.freeze({ userId: current.userId, expiresAt: new Date(current.expiresAtMs).toISOString() });
    },

    signOutMemoryOnly() { session = null; },
  });
}

/** Authenticate A and B independently without any plan_runs lookup. */
export async function verifyLabAuthOnly({ publishableKey, accountA, accountB, fetchImpl } = {}) {
  const clientA = createLabMemoryAuthClient({ publishableKey, fetchImpl });
  const clientB = createLabMemoryAuthClient({ publishableKey, fetchImpl });
  try {
    let identityA = null;
    let identityB = null;
    let errorCodeA = null;
    let errorCodeB = null;
    try {
      identityA = await clientA.signInWithPassword(accountA);
    } catch (error) {
      errorCodeA = safeErrorCode(error);
    }
    try {
      identityB = await clientB.signInWithPassword(accountB);
    } catch (error) {
      errorCodeB = safeErrorCode(error);
    }
    const aAuth = identityA ? 'PASS' : 'FAIL';
    const bAuth = identityB ? 'PASS' : 'FAIL';
    const identitiesDistinct = Boolean(identityA && identityB && identityA.userId !== identityB.userId);
    return Object.freeze({
      aAuth,
      bAuth,
      identitiesDistinct,
      errorCodeA,
      errorCodeB,
      identityErrorCode: identityA && identityB && !identitiesDistinct ? 'LAB_ACCOUNTS_NOT_DISTINCT' : null,
    });
  } finally {
    clientA.signOutMemoryOnly();
    clientB.signOutMemoryOnly();
  }
}

function safeErrorCode(error) {
  return /^[A-Z0-9_]{1,64}$/.test(error?.code ?? '') ? error.code : 'LAB_AUTH_CHECK_FAILED';
}

/** Sign in A and B, then check ownership isolation through RLS; always clear both sessions. */
export async function verifyLabAuthIsolation({ publishableKey, accountA, accountB, runIdA, fetchImpl } = {}) {
  const clientA = createLabMemoryAuthClient({ publishableKey, fetchImpl });
  const clientB = createLabMemoryAuthClient({ publishableKey, fetchImpl });
  try {
    const identityA = await clientA.signInWithPassword(accountA);
    const identityB = await clientB.signInWithPassword(accountB);
    if (identityA.userId === identityB.userId) throw fail('LAB_ACCOUNTS_NOT_DISTINCT');
    const [aCanReadOwn, bCanReadA] = await Promise.all([
      clientA.canReadPlanRun(runIdA),
      clientB.canReadPlanRun(runIdA),
    ]);
    return Object.freeze({
      identitiesDistinct: true,
      aCanReadOwn: aCanReadOwn === 'VISIBLE',
      bCannotReadA: bCanReadA === 'NOT_VISIBLE',
    });
  } finally {
    clientA.signOutMemoryOnly();
    clientB.signOutMemoryOnly();
  }
}
