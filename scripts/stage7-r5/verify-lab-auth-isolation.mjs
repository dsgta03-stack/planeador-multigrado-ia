// Explicit, read-only LAB Auth/RLS check. This script is never run automatically.
// Credentials are accepted only through hidden TTY input and are not persisted.
import { verifyLabAuthIsolation, verifyLabAuthOnly } from '../../lib/stage7-r5/lab-auth-memory.mjs';

function readHidden(label) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw Object.assign(new Error('INTERACTIVE_TTY_REQUIRED'), { code: 'INTERACTIVE_TTY_REQUIRED' });
  }
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    const wasRaw = input.isRaw;
    let value = '';
    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(Boolean(wasRaw));
      input.pause();
      process.stdout.write('\n');
    };
    const onData = chunk => {
      for (const char of String(chunk)) {
        if (char === '\u0003') {
          cleanup();
          value = '';
          reject(Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' }));
          return;
        }
        if (char === '\r' || char === '\n') {
          cleanup();
          resolve(value);
          value = '';
          return;
        }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    process.stdout.write(label);
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

let emailA = '', passwordA = '', emailB = '', passwordB = '';
try {
  const publishableKey = process.env.MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY;
  const runIdA = process.env.MULTIPLAN_STAGE7_R5_LAB_RUN_ID_A;
  const mode = process.argv[2] ?? 'RLS';
  if (!['AUTH_ONLY', 'RLS'].includes(mode)) throw Object.assign(new Error('MODE_INVALID'), { code: 'MODE_INVALID' });
  if (!publishableKey || (mode === 'RLS' && !runIdA)) throw Object.assign(new Error('LAB_CONFIG_REQUIRED'), { code: 'LAB_CONFIG_REQUIRED' });

  emailA = await readHidden('Cuenta Auth A (entrada oculta): ');
  passwordA = await readHidden('Contraseña A (entrada oculta): ');
  emailB = await readHidden('Cuenta Auth B (entrada oculta): ');
  passwordB = await readHidden('Contraseña B (entrada oculta): ');

  const verify = mode === 'AUTH_ONLY' ? verifyLabAuthOnly : verifyLabAuthIsolation;
  const result = await verify({
    publishableKey,
    accountA: { email: emailA, password: passwordA },
    accountB: { email: emailB, password: passwordB },
    ...(mode === 'RLS' ? { runIdA } : {}),
  });
  if (mode === 'AUTH_ONLY') {
    process.stdout.write(`A_AUTH=${result.aAuth}\nB_AUTH=${result.bAuth}\n`);
    if (result.errorCodeA) process.stdout.write(`A_ERROR_CODE=${result.errorCodeA}\n`);
    if (result.errorCodeB) process.stdout.write(`B_ERROR_CODE=${result.errorCodeB}\n`);
    if (result.identitiesDistinct) {
      process.stdout.write('DISTINCT_USERS=PASS\nSESSIONS_CLEARED=PASS\nLAB_AUTH_ONLY=PASS\n');
    } else {
      process.stdout.write(`DISTINCT_USERS=FAIL\nSESSIONS_CLEARED=PASS\nLAB_AUTH_ONLY=FAIL\nERROR_CODE=${result.identityErrorCode ?? result.errorCodeA ?? result.errorCodeB ?? 'LAB_AUTH_CHECK_FAILED'}\n`);
      process.exitCode = 1;
    }
  } else if (!result.identitiesDistinct || !result.aCanReadOwn || !result.bCannotReadA) {
    process.stdout.write('LAB_AUTH_RLS_CHECK=FAIL\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('A_AUTH=PASS\nB_AUTH=PASS\nA_OWN_RUN_RLS=PASS\nB_CROSS_RUN_RLS=DENIED\nLAB_AUTH_RLS_CHECK=PASS\n');
  }
} catch (error) {
  const code = /^[A-Z0-9_]{1,64}$/.test(error?.code ?? '') ? error.code : 'LAB_AUTH_CHECK_FAILED';
  process.stdout.write(`LAB_AUTH_RLS_CHECK=FAIL\nERROR_CODE=${code}\n`);
  process.exitCode = 1;
} finally {
  emailA = passwordA = emailB = passwordB = '';
}
