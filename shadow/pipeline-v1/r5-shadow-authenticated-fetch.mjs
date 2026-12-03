import {createR5ShadowCoordinatorHeaders,isR5CoordinatorKey,R5_COORDINATOR_SHADOW_PATH} from '../../supabase/functions/_shared/r5-coordinator-auth.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const PATH='/functions/v1/plan-project-blueprint-v1-shadow';
const R5_SHADOW_FETCH_BRAND=Symbol('MULTIPLAN_R5_AUTHENTICATED_SHADOW_FETCH');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BEARER=/^Bearer [A-Za-z0-9._~-]{40,8192}$/;

/** Bind every Shadow operation to a verified server scope and sign its exact body. */
export function createR5ShadowAuthenticatedFetch({endpoint,authorization,owner_id,run_id,publishableKey,shadowCoordinatorKey,fetchImpl=fetch,cryptoImpl=globalThis.crypto}={}){
 let target;
 try{target=new URL(endpoint);}catch{throw Error('R5_SHADOW_AUTH_CONFIGURATION_INVALID');}
 if(target.origin!==LAB||target.pathname!==PATH||target.search||target.hash||target.username||target.password||
    !BEARER.test(authorization??'')||!UUID.test(owner_id??'')||!UUID.test(run_id??'')||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey??'')||!isR5CoordinatorKey(shadowCoordinatorKey)||typeof fetchImpl!=='function')
  throw Error('R5_SHADOW_AUTH_CONFIGURATION_INVALID');
 const authenticatedFetch=async(input,init={})=>{
  let requested;
  try{requested=new URL(input instanceof Request?input.url:String(input),target);}catch{throw Error('R5_SHADOW_EGRESS_BLOCKED');}
  if(requested.href!==target.href||init.method?.toUpperCase()!=='POST'||typeof init.body!=='string')throw Error('R5_SHADOW_EGRESS_BLOCKED');
  let body;
  try{body=JSON.parse(init.body);}catch{throw Error('R5_SHADOW_BODY_INVALID');}
  if(!body||typeof body!=='object'||Array.isArray(body)||(body.owner_id!=null&&(typeof body.owner_id!=='string'||body.owner_id.toLowerCase()!==owner_id.toLowerCase()))||(body.run_id!=null&&(typeof body.run_id!=='string'||body.run_id.toLowerCase()!==run_id.toLowerCase()))||(body.delivery!=null&&body.delivery!=='coordinator'))throw Error('R5_SHADOW_SCOPE_CONFLICT');
  const scoped={...body,delivery:'coordinator',owner_id:owner_id.toLowerCase(),run_id:run_id.toLowerCase()};
  const rawBody=JSON.stringify(scoped);
  const signed=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,method:'POST',pathname:R5_COORDINATOR_SHADOW_PATH,nonce:cryptoImpl.randomUUID(),rawBody,cryptoImpl});
  const headers=new Headers();
  headers.set('content-type','application/json');
  headers.set('cache-control','no-store');
  headers.set('authorization',authorization);
  headers.set('apikey',publishableKey);
  for(const [name,value] of Object.entries(signed))headers.set(name,value);
  const response=await fetchImpl(target.href,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',headers,body:rawBody,...(init.signal?{signal:init.signal}:{})});
  if(response?.url){let final;try{final=new URL(response.url);}catch{throw Error('R5_SHADOW_RESPONSE_TARGET_INVALID');}if(final.origin!==LAB||final.pathname!==PATH||final.search||final.hash)throw Error('R5_SHADOW_REDIRECT_BLOCKED');}
  return response;
 };
 Object.defineProperty(authenticatedFetch,R5_SHADOW_FETCH_BRAND,{value:true});
 return authenticatedFetch;
}

export const R5_SHADOW_LAB_ENDPOINT=LAB+PATH;
export function isR5ShadowAuthenticatedFetch(value){return typeof value==='function'&&value[R5_SHADOW_FETCH_BRAND]===true;}
