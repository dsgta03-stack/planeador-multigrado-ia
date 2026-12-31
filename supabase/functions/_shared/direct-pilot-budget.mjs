const LAB = 'https://uttzuegoegquowakyfoh.supabase.co';

export class DirectPilotError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function positive(value) {
  if (!/^\d{1,7}$/.test(value ?? '') || Number(value) < 1) throw new DirectPilotError('DIRECT_BUDGET_UNAVAILABLE');
  return Number(value);
}

export function directPilotBudget({ env, fetchImpl = fetch }) {
  const secret = env.get('SUPABASE_SERVICE_ROLE_KEY');
  const enabled = env.get('MULTIPLAN_DIRECT_PILOT_ENABLED') === '1';
  async function rpc(name, body) {
    if (!enabled || env.get('SUPABASE_URL') !== LAB || !secret) throw new DirectPilotError('DIRECT_BUDGET_UNAVAILABLE');
    try {
      const response = await fetchImpl(LAB + '/rest/v1/rpc/' + name, {
        method: 'POST', redirect: 'error',
        headers: { apikey: secret, authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error('RPC_FAILED');
      return await response.json();
    } catch { throw new DirectPilotError('DIRECT_BUDGET_UNAVAILABLE'); }
  }
  async function reserve({ owner, stage, run = null, sequence = 0 }) {
      const id = crypto.randomUUID();
      const admitted = await rpc('multiplan_direct_reserve_v1', {
        p_id: id, p_owner: owner, p_stage: stage, p_run: run, p_sequence: sequence,
        p_teacher: positive(env.get('MULTIPLAN_DIRECT_MAX_TEACHER')),
        p_global: positive(env.get('MULTIPLAN_DIRECT_MAX_GLOBAL')),
        p_calls: positive(env.get('MULTIPLAN_DIRECT_PERIOD_CALLS')),
        p_teacher_calls: positive(env.get('MULTIPLAN_DIRECT_PERIOD_TEACHER_CALLS')),
        p_seconds: positive(env.get('MULTIPLAN_DIRECT_PERIOD_SECONDS')),
      });
      if (admitted?.code !== 'ADMITTED') {
        const code = admitted?.code;
        if (code === 'DUPLICATE') throw new DirectPilotError('DIRECT_DISPATCH_EXISTS', 409);
        if (code === 'EQUIVALENT') throw new DirectPilotError('DIRECT_EQUIVALENT_PENDING', 409);
        if (['GLOBAL_LIMIT','TEACHER_LIMIT','PERIOD_LIMIT','TEACHER_PERIOD_LIMIT'].includes(code))
          throw new DirectPilotError('DIRECT_LIMIT_REACHED', 429);
        throw new DirectPilotError('DIRECT_BUDGET_UNAVAILABLE');
      }
      return id;
  }
  async function send(id, providerFetch, url, init, hold = false) {
      let status = 0;
      let tokens = null;
      try {
        const response = await providerFetch(url, { ...init, redirect: 'error',
          signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(175000)]) : AbortSignal.timeout(175000) });
        status = response.status;
        if (response.ok) {
          const output = await response.clone().json().catch(() => null);
          const value = output?.usageMetadata?.totalTokenCount;
          if (Number.isSafeInteger(value) && value >= 0) tokens = value;
        }
        return response;
      } finally {
        // A lost finish ACK leaves the reservation conservative until its expiry.
        await rpc('multiplan_direct_finish_v1', { p_id: id, p_status: status, p_tokens: tokens, p_close: !hold }).catch(() => {});
      }
  }
  return {
    enabled, reserve, send,
    close: id => rpc('multiplan_direct_finish_v1', {p_id:id,p_status:null,p_tokens:null,p_close:true}).catch(()=>{}),
    async fetch(scope, providerFetch, url, init) {
      return send(await reserve(scope), providerFetch, url, init);
    },
    progress: (owner, run) => rpc('multiplan_direct_progress_v1', { p_owner: owner, p_run: run }),
  };
}
