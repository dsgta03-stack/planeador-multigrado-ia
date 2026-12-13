// Generated from exact downloaded v18; env/fetch injection and explicit TLS certificate validation.
// Isolated namespace profile: isolated-r4.
import {signR5IdentityAssertion} from '../_shared/r5-identity-assertion.mjs';
import {SUPABASE_ROOT_2021_CA_PEM} from '../_shared/supabase-root-ca-2021.mjs';
export function createV18Primitives({env,fetchImpl,postgres}){
const REF='uttzuegoegquowakyfoh',EXPECTED_API=`https://${REF}.supabase.co`,DB_ENV='MULTIPLAN_STAGE7_CHECKPOINT_DB_URL',DB_LOGIN='multiplan_stage7_checkpoint_login',EXECUTOR='multiplan_recovery_checkpoint_executor';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;const isUuid=v=>typeof v==='string'&&uuid.test(v);
function dbUrl() {
  const secret = env.get(DB_ENV)
  if (!secret) return null
  const u = new URL(secret)
  if (!['postgres:', 'postgresql:'].includes(u.protocol) || !u.password || u.pathname !== '/postgres') {
    throw new Error('WORKER_DB_CONFIG_INVALID')
  }
  const username = decodeURIComponent(u.username)
  const poolerHost=env.get('MULTIPLAN_STAGE7_R5_DB_POOLER_HOST')
  if (u.hostname !== poolerHost || !/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(u.hostname) || username !== `${DB_LOGIN}.${REF}` || u.port !== '5432') throw new Error('WORKER_DB_CONFIG_INVALID')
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

async function asWorker(actor, runId, attemptId, scopes, operation, assertionNonce) {
  const connectionString = dbUrl()
  if (!connectionString) throw new Error('WORKER_DB_NOT_CONFIGURED')
  const poolerHost = new URL(connectionString).hostname
  const client = postgres(connectionString, {
    max: 1, prepare: false,
    ssl: {rejectUnauthorized:true, ca:SUPABASE_ROOT_2021_CA_PEM, servername:poolerHost, minVersion:'TLSv1.2'},
    connect_timeout: 8, idle_timeout: 5, max_lifetime: 30,
  })
  try {
    return await client.begin(async (tx) => {
      // The login may SET this role but has no inherited access to private tables.
      await tx.unsafe(`SET LOCAL ROLE ${EXECUTOR}`)
      const txidRow = await tx`select pg_current_xact_id()::text as txid`
      const txid = txidRow[0]?.txid
      const assertion = await signR5IdentityAssertion({env,subject:actor,runId,attemptId,transactionId:txid,scopes,nonce:assertionNonce})
      await tx`select set_config('multiplan.r5.identity_assertion', ${assertion}, true)`
      const state = await tx`select current_user as effective_role,session_user as login,
          current_setting('multiplan.r5.identity_assertion', true) is not null as identity_assertion_present,
          obj_description('multiplan_recovery_isolated'::regnamespace, 'pg_namespace') as installation,
          (select rolsuper from pg_roles where rolname=current_user) as executor_super,
          (select rolbypassrls from pg_roles where rolname=current_user) as executor_bypass,
          (select rolcreatedb from pg_roles where rolname=current_user) as executor_createdb,
          (select rolcreaterole from pg_roles where rolname=current_user) as executor_createrole,
          (select rolreplication from pg_roles where rolname=current_user) as executor_replication,
          (select rolinherit from pg_roles where rolname=current_user) as executor_inherit,
          (select rolcanlogin from pg_roles where rolname=current_user) as executor_canlogin,
          (select rolsuper from pg_roles where rolname=session_user) as login_super,
          (select rolcanlogin from pg_roles where rolname=session_user) as login_canlogin,
          (select rolbypassrls from pg_roles where rolname=session_user) as login_bypass,
          (select rolcreatedb from pg_roles where rolname=session_user) as login_createdb,
          (select rolcreaterole from pg_roles where rolname=session_user) as login_createrole,
          (select rolreplication from pg_roles where rolname=session_user) as login_replication,
          (select rolinherit from pg_roles where rolname=session_user) as login_inherit,
          pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') as can_set_owner,
          pg_has_role(session_user,'multiplan_recovery_isolated_executor','SET') as can_set_broad_executor,
          pg_has_role(session_user,'multiplan_recovery_canonical_executor','SET') as can_set_canonical_executor,
          pg_has_role(current_user,'multiplan_recovery_isolated_owner','SET') as executor_can_set_owner,
          pg_has_role(current_user,'multiplan_recovery_isolated_executor','SET') as executor_can_set_broad_executor,
          pg_has_role(current_user,'multiplan_recovery_canonical_executor','SET') as executor_can_set_canonical_executor,
          has_function_privilege(current_user,'multiplan_recovery_isolated.put_canonical_context(uuid,uuid,text,text,text)','EXECUTE') as can_put,
          has_function_privilege(current_user,'multiplan_recovery_isolated.read_canonical_context(uuid,uuid)','EXECUTE') as can_read_context,
          has_function_privilege(current_user,'multiplan_recovery_isolated.read_bundle(uuid,uuid)','EXECUTE') as can_read_bundle,
          has_function_privilege(current_user,'multiplan_recovery_isolated.create_stage_attempt(uuid,uuid,jsonb,jsonb,jsonb)','EXECUTE') as can_create_stage,
          has_function_privilege(current_user,'multiplan_recovery_isolated.acquire(uuid,uuid,bigint,jsonb,jsonb,integer)','EXECUTE') as can_acquire,
          has_function_privilege(current_user,'multiplan_recovery_isolated.append_stage_state(uuid,uuid,bigint,bigint,text,text)','EXECUTE') as can_append_stage,
          has_function_privilege(current_user,'multiplan_recovery_isolated.read_state(uuid)','EXECUTE') as can_read_state,
          has_function_privilege(current_user,'multiplan_recovery_isolated.read_stage_attempt(uuid,uuid)','EXECUTE') as can_read_attempt,
          has_table_privilege(current_user,'multiplan_recovery_isolated.attempts','SELECT') as direct_table_read,
          has_table_privilege(current_user,'multiplan_recovery_isolated.attempts','INSERT') as direct_table_insert,
          has_table_privilege(current_user,'multiplan_recovery_isolated.checkpoints','UPDATE') as direct_checkpoint_update,
          (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
             where n.nspname='multiplan_recovery_isolated' and c.relkind in ('r','p')
             and (has_table_privilege(current_user,c.oid,'SELECT') or has_table_privilege(current_user,c.oid,'INSERT')
               or has_table_privilege(current_user,c.oid,'UPDATE') or has_table_privilege(current_user,c.oid,'DELETE')))::integer as direct_table_privilege_count,
          (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
             where n.nspname='multiplan_recovery_isolated' and has_function_privilege(current_user,p.oid,'EXECUTE'))::integer as callable_isolated_function_count`
      if (state[0]?.effective_role !== EXECUTOR ||
          state[0]?.login !== DB_LOGIN ||
          state[0]?.identity_assertion_present !== true ||
          ['executor_super','executor_bypass','executor_createdb','executor_createrole','executor_replication','executor_inherit','executor_canlogin','login_super','login_bypass','login_createdb','login_createrole','login_replication','login_inherit','can_set_owner','can_set_broad_executor','can_set_canonical_executor','executor_can_set_owner','executor_can_set_broad_executor','executor_can_set_canonical_executor','can_put','can_read_context','can_read_bundle','direct_table_read','direct_table_insert','direct_checkpoint_update'].some(k=>state[0]?.[k]!==false) ||
          state[0]?.login_canlogin!==true || state[0]?.direct_table_privilege_count!==0 || state[0]?.callable_isolated_function_count!==5 ||
          ['can_create_stage','can_acquire','can_append_stage','can_read_state','can_read_attempt'].some(k=>state[0]?.[k]!==true) ||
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
