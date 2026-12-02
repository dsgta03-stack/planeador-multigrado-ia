// MULTIPLAN Stage 7 — authenticated smoke test for Supabase-LAB ONLY.
// No external dependencies. No tokens/passwords are logged or persisted.
// Review this source before running it. Requires an existing authorized LAB test account.
import { createInterface } from 'node:readline';
import process from 'node:process';

const PROJECT_REF = 'uttzuegoegquowakyfoh';
const BASE = `https://${PROJECT_REF}.supabase.co`;
const PUBLIC_KEY = 'sb_publishable_hPRMdKRcDs4WuO4yZrdS6g_BoksBHHm';
const SMOKE_URL = `${BASE}/functions/v1/multiplan-stage7-worker-lab`;
const EXPECTED = { db_probe_ok: true };

function passwordPrompt(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('RUN_FROM_INTERACTIVE_TERMINAL');
  }
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let password = '';
    const finish = (error) => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error); else resolve(password);
    };
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') { finish(); return; }
        if (ch === '\u0003') { finish(new Error('CANCELLED')); return; }
        if (ch === '\b' || ch === '\u007f') {
          if (password.length > 0) { password = password.slice(0, -1); process.stdout.write('\b \b'); }
        } else if (ch >= ' ' && ch !== '\u007f') {
          password += ch;
          process.stdout.write('*');
        }
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

async function run() {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('NODE_20_OR_LATER_REQUIRED');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let email = '';
  try { email = (await new Promise(resolve => rl.question('Correo del usuario de prueba de LAB: ', resolve))).trim(); }
  finally { rl.close(); }
  if (!email || !email.includes('@')) throw new Error('TEST_EMAIL_REQUIRED');
  let password = await passwordPrompt('Contraseña del usuario de prueba (oculta): ');
  let authResponse;
  try {
    authResponse = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'apikey': PUBLIC_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } finally { password = ''; email = ''; }
  console.log(`AUTH_HTTP=${authResponse.status}`);
  if (!authResponse.ok) {
    console.log('RESULT=NOT_RUN_AUTHENTICATED_SMOKE (no valid test session)');
    return;
  }
  const auth = await authResponse.json();
  let token = auth?.access_token;
  if (typeof token !== 'string' || token.length < 40) throw new Error('AUTH_TOKEN_NOT_RETURNED');
  try {
    const response = await fetch(SMOKE_URL, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: {
        'apikey': PUBLIC_KEY,
        'authorization': `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'probe' }),
    });
    console.log(`PROBE_HTTP=${response.status}`);
    if (!response.ok) { console.log('RESULT=FAIL_OR_BLOCKED (inspect sanitized HTTP status)'); return; }
    const body = await response.json();
    const checks = Object.entries(EXPECTED).map(([key, expected]) => ({key, ok: body?.[key] === expected}));
    for (const check of checks) console.log(`${check.key}=${check.ok ? 'PASS' : 'FAIL'}`);
    console.log(`RESULT=${body?.ok === true && checks.every(c => c.ok) ? 'PASS' : 'FAIL'}`);
  } finally { token = null; }
}

run().catch(e => { console.error(`TEST_NOT_COMPLETED=${e.name || 'Error'}:${['RUN_FROM_INTERACTIVE_TERMINAL','NODE_20_OR_LATER_REQUIRED','CANCELLED','TEST_EMAIL_REQUIRED','AUTH_TOKEN_NOT_RETURNED'].includes(e.message) ? e.message : 'NETWORK_OR_CLIENT_ERROR'}`); process.exitCode = 1; });
