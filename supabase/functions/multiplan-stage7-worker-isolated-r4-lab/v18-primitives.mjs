// Generated from exact downloaded v18; env/fetch injection and explicit TLS certificate validation.
// Isolated namespace profile: isolated-r4.
export function createV18Primitives({env,fetchImpl,postgres}){
const REF='uttzuegoegquowakyfoh',EXPECTED_API=`https://${REF}.supabase.co`,DB_ENV='MULTIPLAN_STAGE7_LAB_DB_URL',DB_LOGIN='multiplan_stage7_isolated_login';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;const isUuid=v=>typeof v==='string'&&uuid.test(v);
function dbUrl() {
  const secret = env.get(DB_ENV)
  if (!secret) return null
  const u = new URL(secret)
  if (!['postgres:', 'postgresql:'].includes(u.protocol) || !u.password || u.pathname !== '/postgres') {
    throw new Error('WORKER_DB_CONFIG_INVALID')
  }
  const username = decodeURIComponent(u.username)
  if (u.hostname === `db.${REF}.supabase.co`) {
    if (username !== DB_LOGIN || u.port && u.port !== '5432') throw new Error('WORKER_DB_CONFIG_INVALID')
  } else if (u.hostname.endsWith('.pooler.supabase.com')) {
    if (username !== `${DB_LOGIN}.${REF}` || !['5432', '6543'].includes(u.port)) {
      throw new Error('WORKER_DB_CONFIG_INVALID')
    }
  } else throw new Error('WORKER_DB_CONFIG_INVALID')
  if (u.searchParams.get('sslmode') === 'disable') throw new Error('WORKER_DB_CONFIG_INVALID')
  return secret
}

async function verifyTeacher(request) {
  const auth = request.headers.get('authorization') ?? ''
  const matches = /^Bearer ([A-Za-z0-9_.-]{40,4096})$/.exec(auth)
  if (!matches) return null
  if (env.get('SUPABASE_URL') !== EXPECTED_API) throw new Error('WRONG_SUPABASE_PROJECT')
  const keys = JSON.parse(env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}')
  const key = keys.default
  if (!key) throw new Error('SUPABASE_PUBLISHABLE_KEY_MISSING')
  // GoTrue verifies JWT signature, expiry, session and identity on its own service.
  const res = await fetchImpl(`${EXPECTED_API}/auth/v1/user`, {
    method: 'GET',
    headers: { apikey: key, authorization: `Bearer ${matches[1]}` },
    signal: AbortSignal.timeout(7000),
  })
  if (!res.ok) return null
  const user = await res.json()
  return isUuid(user?.id) && user?.aud === 'authenticated' ? user.id : null
}

async function asWorker(actor, operation) {
  const connectionString = dbUrl()
  if (!connectionString) throw new Error('WORKER_DB_NOT_CONFIGURED')
  const client = postgres(connectionString, {
    max: 1, prepare: false, ssl: {rejectUnauthorized:true}, connect_timeout: 8,
    idle_timeout: 5, max_lifetime: 30,
  })
  try {
    return await client.begin(async (tx) => {
      // The login may SET this role but has no inherited access to private tables.
      await tx.unsafe('SET LOCAL ROLE multiplan_recovery_isolated_executor')
      await tx`select set_config('request.jwt.claim.sub', ${actor}, true),
                      set_config('request.jwt.claims', ${JSON.stringify({ sub: actor, role: 'authenticated' })}, true)`
      const state = await tx`select current_user as effective_role,
          current_setting('request.jwt.claim.sub', true) as actor,
          obj_description('multiplan_recovery_isolated'::regnamespace, 'pg_namespace') as installation`
      if (state[0]?.effective_role !== 'multiplan_recovery_isolated_executor' ||
          state[0]?.actor !== actor ||
          state[0]?.installation !== `MULTIPLAN_STAGE7_ISOLATED:${REF}:6e9f447abbefa0dc34d9fabe85fe2036a732c8b5a2bf4c51776d048cf58f2f02`) {
        throw new Error('WORKER_DB_ISOLATION_FAILED')
      }
      return await operation(tx)
    })
  } finally {
    await client.end({ timeout: 5 })
  }
}

return {dbUrl,verifyTeacher,asIsolatedWorker:asWorker};
}
