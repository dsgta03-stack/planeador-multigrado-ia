// Server-only Stage 7 R5 identity assertion signer.
// The HMAC key is supplied by the Edge Function secret store; never accept it
// from request data and never log or return the assertion.
const ISSUER = 'multiplan-stage7-r5-backend';
const AUDIENCE = 'multiplan-stage7-r5-postgres';
const RPCS = new Set(['put_canonical_context','read_canonical_context','read_bundle','create_stage_attempt','acquire','append_stage_state','read_state','read_stage_attempt']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TXID = /^[1-9][0-9]{0,19}$/;

function decodeKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43,}$/.test(value)) throw Error('R5_ASSERTION_KEY_REQUIRED');
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  let raw;
  try { raw = Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0)); }
  catch { throw Error('R5_ASSERTION_KEY_INVALID'); }
  if (raw.length < 32) throw Error('R5_ASSERTION_KEY_INVALID');
  return raw;
}

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export async function signR5IdentityAssertion({ env, subject, runId, attemptId, transactionId, scopes, nonce = undefined, cryptoImpl = globalThis.crypto, nowSeconds = Math.floor(Date.now() / 1000) }) {
  if (!UUID.test(subject ?? '') || !UUID.test(runId ?? '') || !UUID.test(attemptId ?? '') || !TXID.test(String(transactionId ?? '')) || nonce != null && !UUID.test(nonce) || !Number.isSafeInteger(nowSeconds)) throw Error('R5_ASSERTION_BINDING_INVALID');
  const kid = env?.get?.('MULTIPLAN_STAGE7_R5_ASSERTION_KID');
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(kid ?? '')) throw Error('R5_ASSERTION_KEY_ID_REQUIRED');
  const rawKey = decodeKey(env?.get?.('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'));
  if (!cryptoImpl?.subtle?.importKey || !cryptoImpl?.subtle?.sign) throw Error('R5_ASSERTION_CRYPTO_UNAVAILABLE');
  const claims = createR5IdentityClaims({ subject, runId, attemptId, transactionId, scopes, kid, nonce, nowSeconds, randomUUID: () => cryptoImpl.randomUUID() });
  const payload = new TextEncoder().encode(JSON.stringify(claims));
  const key = await cryptoImpl.subtle.importKey('raw', rawKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await cryptoImpl.subtle.sign('HMAC', key, payload));
  return `${base64url(payload)}.${base64url(signature)}`;
}

export function createR5IdentityClaims({ subject, runId, attemptId, transactionId, scopes, kid, nonce = undefined, nowSeconds, randomUUID }) {
  if (!UUID.test(subject ?? '') || !UUID.test(runId ?? '') || !UUID.test(attemptId ?? '') ||
      !TXID.test(String(transactionId ?? '')) || nonce != null && !UUID.test(nonce) || !/^[A-Za-z0-9._-]{1,64}$/.test(kid ?? '') || !Number.isSafeInteger(nowSeconds) || typeof randomUUID !== 'function') {
    throw Error('R5_ASSERTION_BINDING_INVALID');
  }
  if (!Array.isArray(scopes) || scopes.length < 1 || scopes.length > 5 ||
      scopes.some(s => !RPCS.has(s)) || new Set(scopes).size !== scopes.length) throw Error('R5_ASSERTION_SCOPE_INVALID');
  return {
    v: 'R5_IDENTITY_ASSERTION_V2', iss: ISSUER, aud: AUDIENCE, scope: [...scopes].sort(),
    sub: subject.toLowerCase(), run_id: runId.toLowerCase(), attempt_id: attemptId.toLowerCase(),
    txid: String(transactionId), iat: nowSeconds, exp: nowSeconds + 45, jti: nonce ?? randomUUID(), kid,
  };
}

export const R5_ASSERTION_AUDIENCE = AUDIENCE;
export const R5_ASSERTION_ISSUER = ISSUER;
