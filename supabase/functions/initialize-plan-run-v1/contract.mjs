// Local preparation only. No provider, checkpoint or recovery operations here.
export const PLAN_RUN_PREFLIGHT_VERSION='PLAN_RUN_PREFLIGHT_V1';
export const PLAN_RUN_ENGINE='MULTIPLAN_SHADOW_PIPELINE_V1';
// Two independent server-side gates. The LAB release gate must be absent until
// a separately authorized test window; client input cannot affect either gate.
export function planRunInitializationEnabled(env){
 return env?.get?.('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED')==='1'&&
  env?.get?.('MULTIPLAN_R5_LAB_INITIALIZER_RELEASE')==='1';
}
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const ownerId=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const reply=(http_status,code,extra={})=>({http_status,body:{code,...extra}});
const canonical=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
const forbidden=/^(authorization|password|access_token|refresh_token|token|jwt|apikey|api_key|secret|credentials|owner|user_id)$/i;
export function planRunInput(body){
 const clean=x=>Array.isArray(x)?x.map(clean):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).filter(([k])=>!forbidden.test(k)).map(([k,v])=>[k,clean(v)])):x;
 const input=clean(body);
 for(const key of ['run_id','plan_run_mode','initialization_id'])delete input[key];
 return input;
}
async function digest(input){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical({version:PLAN_RUN_PREFLIGHT_VERSION,engine:PLAN_RUN_ENGINE,input})));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');}
// Local recovery uses the exact same sanitization/versioned canonical digest.
export const planRunRequestHash=input=>digest(planRunInput(input));
// Admission is server configuration, never client input. Expiry is checked again after Auth.
const explicitUtc=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===(x.includes('.')?x:x.replace('Z','.000Z'));
export function initializationTestWindow({owner,runId,starts,expires},now=Date.now()){
 const start=Date.parse(starts),end=Date.parse(expires);
 return ownerId(owner)&&uuid(runId)&&explicitUtc(starts)&&explicitUtc(expires)&&end>start&&end-start<=600000&&now>=start&&now<end;
}
/** @param {{db?:any,authorization?:string,body?:any,admission?:{owner:string,runId:string,starts:string,expires:string}|null,now?:()=>number}} options */
export async function initializePlanRun({db,authorization,body,admission=null,now=Date.now}={}){
 if(typeof authorization!=='string'||!/^Bearer \S+$/.test(authorization))return reply(401,'PLAN_RUN_AUTH_REQUIRED');
 // Same Supabase Auth verification as beta9/beta10 and snapshot persistence.
 let auth;
 try{auth=await db.auth.getUser(authorization.slice(7));}catch{return reply(503,'PLAN_RUN_AUTH_UNAVAILABLE');}
 const owner=auth?.data?.user?.id;
 if(auth?.error||!ownerId(owner))return reply(401,'PLAN_RUN_AUTH_REQUIRED');
 if(admission&&(!initializationTestWindow(admission,now())||owner.toLowerCase()!==admission.owner.toLowerCase()||!uuid(body?.initialization_id)||body.initialization_id.toLowerCase()!==admission.runId.toLowerCase()))return reply(403,'PLAN_RUN_TEST_ACCESS_DENIED');
 if(!body||typeof body!=='object'||Array.isArray(body)||body.mode!=='NEW'||!uuid(body.initialization_id)||!body.input_json||typeof body.input_json!=='object'||Array.isArray(body.input_json))return reply(400,'PLAN_RUN_INITIALIZATION_INVALID');
 const run=body.initialization_id.toLowerCase(),input=planRunInput(body.input_json);
 if(new TextEncoder().encode(JSON.stringify(input)).length>450000)return reply(413,'PLAN_RUN_INPUT_TOO_LARGE');
 const requestHash=await digest(input);
 const find=()=>db.from('plan_runs').select('run_id,user_id,request_hash,engine_version,retrieval_version').eq('run_id',run).eq('user_id',owner).limit(1).maybeSingle();
 const verify=row=>row&&ownerId(row.user_id)&&row.user_id.toLowerCase()===owner.toLowerCase()&&typeof row.run_id==='string'&&row.run_id.toLowerCase()===run;
 const existing=row=>!verify(row)?reply(404,'PLAN_RUN_NOT_FOUND'):row.request_hash!==requestHash||row.engine_version!==PLAN_RUN_ENGINE||row.retrieval_version!==PLAN_RUN_PREFLIGHT_VERSION?reply(409,'PLAN_RUN_INITIALIZATION_CONFLICT'):reply(200,'PLAN_RUN_ALREADY_INITIALIZED',{run_id:run,initialization_status:'EXISTING'});
 let prior;
 try{prior=await find();}catch{return reply(503,'PLAN_RUN_LOOKUP_UNAVAILABLE');}
 if(prior.error)return reply(503,'PLAN_RUN_LOOKUP_UNAVAILABLE');
 if(prior.data)return existing(prior.data);
 const row={run_id:run,user_id:owner,input_json:input,request_hash:requestHash,engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION,retrieval_json:{initialization_contract:PLAN_RUN_PREFLIGHT_VERSION},model_provider:'google',model_name:'gemini-3.5-flash-lite',status:'GENERATING'};
 if(admission&&!initializationTestWindow(admission,now()))return reply(403,'PLAN_RUN_TEST_ACCESS_DENIED');
 let inserted;
 try{inserted=await db.from('plan_runs').insert(row).select('run_id,user_id,request_hash,engine_version,retrieval_version').single();}
 catch{return reply(503,'PLAN_RUN_INITIALIZATION_UNCONFIRMED',{run_id:run});}
 if(inserted.error){
  if(inserted.error.code!=='23505')return reply(503,'PLAN_RUN_INITIALIZATION_UNCONFIRMED',{run_id:run});
  // Concurrent initialization of the SAME UUID: read, never upsert/overwrite.
  let saved;try{saved=await find();}catch{return reply(503,'PLAN_RUN_INITIALIZATION_UNCONFIRMED',{run_id:run});}
  if(saved.error)return reply(503,'PLAN_RUN_INITIALIZATION_UNCONFIRMED',{run_id:run});
  return existing(saved.data);
 }
 if(!verify(inserted.data)||inserted.data.request_hash!==requestHash||inserted.data.engine_version!==PLAN_RUN_ENGINE||inserted.data.retrieval_version!==PLAN_RUN_PREFLIGHT_VERSION)return reply(503,'PLAN_RUN_INITIALIZATION_UNCONFIRMED',{run_id:run});
 return reply(201,'PLAN_RUN_INITIALIZED',{run_id:run,initialization_status:'CREATED'});
}
