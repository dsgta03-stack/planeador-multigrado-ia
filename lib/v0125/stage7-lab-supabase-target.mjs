// Strict destination boundary for the experimental Stage 7 LAB producer.
// Production callers do not use this helper and retain their existing target.
export const STAGE7_LAB_PROJECT_REF='uttzuegoegquowakyfoh';
export const STAGE7_LAB_SUPABASE_URL=`https://${STAGE7_LAB_PROJECT_REF}.supabase.co`;

export function resolveStage7LabTarget({projectRef,url,publishableKey}={}){
 if(projectRef!==STAGE7_LAB_PROJECT_REF)throw Error('STAGE7_LAB_PROJECT_REF_INVALID');
 let parsed;
 try{parsed=new URL(url);}catch{throw Error('STAGE7_LAB_SUPABASE_URL_INVALID');}
 if(parsed.protocol!=='https:'||parsed.hostname!==`${STAGE7_LAB_PROJECT_REF}.supabase.co`||parsed.port||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash)
  throw Error('STAGE7_LAB_SUPABASE_URL_INVALID');
 if(typeof publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey))
  throw Error('STAGE7_LAB_PUBLISHABLE_KEY_REQUIRED');
 return Object.freeze({projectRef:STAGE7_LAB_PROJECT_REF,url:STAGE7_LAB_SUPABASE_URL,publishableKey});
}

export function resolveStage7LabShadowTarget({endpoint,token,identity}={}){
 let parsed;
 try{parsed=new URL(endpoint);}catch{throw Error('STAGE7_LAB_SHADOW_ENDPOINT_INVALID');}
 if(parsed.origin!==STAGE7_LAB_SUPABASE_URL||parsed.pathname!=='/functions/v1/plan-project-blueprint-v1-shadow'||parsed.search||parsed.hash||parsed.username||parsed.password)
  throw Error('STAGE7_LAB_SHADOW_ENDPOINT_INVALID');
 if(typeof token!=='string'||token.length<40||typeof identity!=='string'||!identity.trim())
  throw Error('STAGE7_LAB_SHADOW_CREDENTIALS_REQUIRED');
 return Object.freeze({endpoint:parsed.origin+parsed.pathname,token,identity:identity.trim()});
}

export function createStage7LabFetch({fetchImpl=fetch,url=STAGE7_LAB_SUPABASE_URL}={}){
 const target=new URL(url);
 if(target.origin!==STAGE7_LAB_SUPABASE_URL||target.pathname!=='/')throw Error('STAGE7_LAB_SUPABASE_URL_INVALID');
 return async(input,init={})=>{
  let requested;
  try{requested=new URL(input instanceof Request?input.url:String(input),target);}catch{throw Error('STAGE7_LAB_EGRESS_BLOCKED');}
  if(requested.origin!==target.origin)throw Error('STAGE7_LAB_EGRESS_BLOCKED');
  // Never allow fetch's default redirect-following to cross the project boundary.
  const response=await fetchImpl(requested,{...init,redirect:'error'});
  if(response?.url){
   let finalUrl;
   try{finalUrl=new URL(response.url);}catch{throw Error('STAGE7_LAB_RESPONSE_TARGET_INVALID');}
   if(finalUrl.origin!==target.origin)throw Error('STAGE7_LAB_REDIRECT_BLOCKED');
  }
  return response;
 };
}
