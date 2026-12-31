// Explicit LAB cross-teacher verification for DIRECT pilot (0 Gemini calls).
// Credentials are accepted ONLY through hidden TTY input and never persisted or printed.
import { verifyDirectCrossTeacher } from '../../lib/stage7-r5/direct-cross-teacher-check.mjs';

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

let emailB = '';
let passwordB = '';
try {
  const publishableKey = process.env.MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY;
  const runIdA = process.env.MULTIPLAN_DIRECT_CROSS_RUN_ID_A || '10218c52-3793-4595-9df8-f2baa1a844b5';
  const hashA = process.env.MULTIPLAN_DIRECT_CROSS_HASH_A || '218f3b3fbc2070fb815cb4a3beb823fe3465a78bf51d8391aa5bd76d5088c0ef';
  const expectedOwnerA = process.env.MULTIPLAN_DIRECT_CROSS_OWNER_A || '80772b10-e460-4632-90e3-a4f183fcc2c4';
  if (!publishableKey) throw Object.assign(new Error('LAB_CONFIG_REQUIRED'), { code: 'LAB_CONFIG_REQUIRED' });

  emailB = process.env.MULTIPLAN_DIRECT_CROSS_EMAIL_B || await readHidden('Cuenta Docente B (entrada oculta): ');
  passwordB = await readHidden('Contraseña Docente B (entrada oculta): ');

  const result = await verifyDirectCrossTeacher({
    publishableKey,
    emailB,
    passwordB,
    expectedOwnerA,
    runIdA,
    hashA,
  });

  process.stdout.write(`TEACHER_B_DISTINCT=${result.teacherBVerifiedDistinct ? 'PASS' : 'FAIL'}\n`);
  for (const check of result.checks) {
    process.stdout.write(`CHECK_${check.name.toUpperCase()}=${check.rejected ? 'PASS' : 'FAIL'} HTTP=${check.httpStatus} CODE=${check.code ?? 'NONE'}\n`);
  }
  process.stdout.write(`DIRECT_CROSS_TEACHER_CHECK=${result.ok ? 'PASS' : 'FAIL'}\n`);
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  const code = /^[A-Z0-9_]{1,64}$/.test(error?.code ?? '') ? error.code : 'LAB_CROSS_CHECK_FAILED';
  process.stdout.write(`DIRECT_CROSS_TEACHER_CHECK=FAIL\nERROR_CODE=${code}\n`);
  process.exitCode = 1;
} finally {
  emailB = '';
  passwordB = '';
}
