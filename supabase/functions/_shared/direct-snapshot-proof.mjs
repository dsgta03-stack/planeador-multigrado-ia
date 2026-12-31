// Dedicated HMAC message domain for DIRECT finalization. The key never reaches the browser.
const DOMAIN = 'MULTIPLAN/DIRECT/FINAL-SNAPSHOT/V1';
const SHA256 = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();

async function keyFor(secret, usage) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret ?? '')) throw Error('DIRECT_PROOF_KEY_REQUIRED');
  const bytes = Uint8Array.from(atob(secret.replace(/-/g, '+').replace(/_/g, '/') + '='), c => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

function message(p) {
  return encoder.encode(JSON.stringify([DOMAIN, p.owner, p.run, p.input, p.context, p.contract, p.receipt, p.snapshot, p.expires]));
}

export async function signDirectSnapshot(secret, scope, now = Date.now()) {
  const proof = { ...scope, expires: now + 120000 };
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', await keyFor(secret, 'sign'), message(proof)));
  return { ...proof, signature: Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') };
}

export async function verifyDirectSnapshot(secret, proof, expected, now = Date.now()) {
  if (!proof || typeof proof !== 'object' || !SHA256.test(proof.signature ?? '') ||
      !['input','context','receipt','snapshot'].every(k => SHA256.test(proof[k] ?? '')) ||
      !/^DIRECT_SCHEMA_V[0-9_]+$/.test(proof.contract ?? '') ||
      !Number.isSafeInteger(proof.expires) || proof.expires < now || proof.expires > now + 120000 ||
      Object.entries(expected).some(([k, value]) => proof[k] !== value)) return false;
  try {
    const bytes = Uint8Array.from(proof.signature.match(/../g), byte => parseInt(byte, 16));
    return await crypto.subtle.verify('HMAC', await keyFor(secret, 'verify'), bytes, message(proof));
  } catch { return false; }
}
