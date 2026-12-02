// Restricted LAB owner proof: Auth and plan_runs RLS use the exact same bearer.
const URL='https://uttzuegoegquowakyfoh.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const error=code=>Object.assign(Error(code),{code});
export async function verifyLabRunOwner({authorization,runId,publishableKey,fetchImpl=fetch}){
 if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9_.-]{40,4096}$/.test(authorization))throw error('LAB_AUTH_REQUIRED');
 if(typeof runId!=='string'||!UUID.test(runId))throw error('LAB_RUN_ID_INVALID');
 if(typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_'))throw error('LAB_AUTH_CONFIGURATION_INVALID');
 const headers={apikey:publishableKey,authorization,accept:'application/json'};
 const get=async path=>{
  if(!['/auth/v1/user','/rest/v1/plan_runs'].includes(path.split('?')[0]))throw error('LAB_AUTH_PATH_DENIED');
  let response;try{response=await fetchImpl(URL+path,{method:'GET',headers,signal:AbortSignal.timeout(7000)});}catch{throw error('LAB_AUTH_LOOKUP_UNAVAILABLE');}
  if(!response.ok)throw error(response.status===401?'LAB_AUTH_INVALID':response.status===403?'LAB_RLS_DENIED':'LAB_AUTH_LOOKUP_UNAVAILABLE');
  try{return await response.json();}catch{throw error('LAB_AUTH_RESPONSE_INVALID');}
 };
 const user=await get('/auth/v1/user');if(!UUID.test(user?.id??'')||user.aud!=='authenticated')throw error('LAB_AUTH_INVALID');
 const qs=new URLSearchParams({select:'run_id,user_id',run_id:`eq.${runId}`,user_id:`eq.${user.id}`,limit:'1'});
 const rows=await get('/rest/v1/plan_runs?'+qs);
 if(!Array.isArray(rows)||rows.length!==1||rows[0].run_id?.toLowerCase()!==runId.toLowerCase()||rows[0].user_id?.toLowerCase()!==user.id.toLowerCase())throw error('LAB_OWNED_RUN_NOT_FOUND');
 return Object.freeze({owner:user.id.toLowerCase(),run_id:runId.toLowerCase()});
}
