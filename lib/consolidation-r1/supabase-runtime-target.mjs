import {
  STAGE7_LAB_PROJECT_REF,
  resolveStage7LabTarget,
  createStage7LabFetch,
} from '../v0125/stage7-lab-supabase-target.mjs';

const ORIGINAL_SUPABASE_URL = 'https://dvcrwzxznuqongutnifn.supabase.co';

/** One server-side target for every authenticated Supabase route in the app. */
export function resolveConsolidatedSupabaseTarget({ env = process.env, fetchImpl = fetch } = {}) {
  if (env.MULTIPLAN_AUTH_LAB_ENABLED === '1') {
    const target = resolveStage7LabTarget({
      projectRef: STAGE7_LAB_PROJECT_REF,
      url: env.SUPABASE_URL,
      publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
    });
    return Object.freeze({
      ...target,
      fetchImpl: createStage7LabFetch({ fetchImpl, url: target.url }),
      lab: true,
    });
  }
  return Object.freeze({
    projectRef: 'dvcrwzxznuqongutnifn',
    url: ORIGINAL_SUPABASE_URL,
    publishableKey: String(env.SUPABASE_PUBLISHABLE_KEY || '').trim(),
    fetchImpl,
    lab: false,
  });
}

export { ORIGINAL_SUPABASE_URL, STAGE7_LAB_PROJECT_REF };
