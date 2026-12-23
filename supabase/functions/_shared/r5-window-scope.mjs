// Identity is established by Supabase Auth and RLS before applying this scope.
const LAB_URL = 'https://uttzuegoegquowakyfoh.supabase.co';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function utc(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return NaN;
  const epoch = Date.parse(value);
  const normalized = value.includes('.') ? value : value.replace('Z', '.000Z');
  return Number.isFinite(epoch) && new Date(epoch).toISOString() === normalized ? epoch : NaN;
}

export function persistentLabR5Mode(env) {
  return env?.get?.('MULTIPLAN_R5_PERSISTENT_LAB_MODE') === '1' &&
    env?.get?.('SUPABASE_URL') === LAB_URL;
}

export function allowedLabR5Owners(env) {
  const raw = env?.get?.('MULTIPLAN_R5_LAB_ALLOWED_USERS');
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const list = raw.split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!list.length || list.some(v => !UUID.test(v))) throw new Error('RECOVERY_FORBIDDEN');
  return new Set(list);
}

export function assertR5WindowScope(env, identity, now = Date.now()) {
  if (persistentLabR5Mode(env)) {
    if (!UUID.test(identity?.owner ?? '') || !UUID.test(identity?.run_id ?? '')) {
      throw new Error('RECOVERY_FORBIDDEN');
    }
    const allowed = allowedLabR5Owners(env);
    if (allowed && !allowed.has(identity.owner.toLowerCase())) {
      throw new Error('RECOVERY_FORBIDDEN');
    }
    return;
  }
  const owner = env.get('MULTIPLAN_PLAN_RUN_TEST_USER_ID');
  const run = env.get('MULTIPLAN_PLAN_RUN_TEST_RUN_ID');
  const start = utc(env.get('MULTIPLAN_PLAN_RUN_TEST_STARTS_AT'));
  const end = utc(env.get('MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'));
  if (!UUID.test(owner ?? '') || !UUID.test(run ?? '') ||
      identity?.owner?.toLowerCase() !== owner.toLowerCase() ||
      identity?.run_id?.toLowerCase() !== run.toLowerCase() ||
      !(start <= now && now < end && end - start <= 600_000)) {
    throw new Error('RECOVERY_FORBIDDEN');
  }
}
