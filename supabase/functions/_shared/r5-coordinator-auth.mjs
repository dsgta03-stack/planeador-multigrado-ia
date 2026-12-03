// Server-to-server authentication for the private R5 bundle handoff.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FUNCTION_PATH = '/functions/v1/multiplan-stage7-worker-canonical-r5-lab';
const CHECKPOINT_PATH = '/functions/v1/multiplan-stage7-checkpoint-harness-r5-lab';
const SHADOW_PATH = '/functions/v1/plan-project-blueprint-v1-shadow';
const SHADOW_ORIGIN = 'https://uttzuegoegquowakyfoh.supabase.co';
const SHADOW_AUDIENCE = `${SHADOW_ORIGIN}${SHADOW_PATH}`;
const PATH_OPERATIONS = new Map([
  [FUNCTION_PATH, new Set(['put_canonical_context','read_canonical_context','read_bundle'])],
  [CHECKPOINT_PATH, new Set(['initialize_stage_attempt','continue_dynamic_attempt'])],
]);
function allowedSignedRequest(pathname, rawBody) {
  const allowed = PATH_OPERATIONS.get(pathname);
  if (!allowed || typeof rawBody !== 'string') return false;
  try {
    const body = JSON.parse(rawBody);
    return !!body && !Array.isArray(body) && body.delivery === 'coordinator' && allowed.has(body.operation);
  } catch { return false; }
}
function decodeKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw Error('R5_COORDINATOR_KEY_INVALID');
  const text = value.replace(/-/g, '+').replace(/_/g, '/') + '=';
  let raw;
  try { raw = Uint8Array.from(atob(text), c => c.charCodeAt(0)); } catch { throw Error('R5_COORDINATOR_KEY_INVALID'); }
  if (raw.length !== 32) throw Error('R5_COORDINATOR_KEY_INVALID');
  return raw;
}
export function isR5CoordinatorKey(value) {
  try { decodeKey(value); return true; } catch { return false; }
}
export function sameR5CoordinatorKey(left,right) {
  try {
    const a=decodeKey(left),b=decodeKey(right);
    let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
    return difference===0;
  } catch { return false; }
}
function signedText({method,pathname,timestamp,nonce,digest}) {
  return `MULTIPLAN_R5_COORDINATOR_V1\n${method.toUpperCase()}\n${pathname}\n${timestamp}\n${nonce}\n${digest}`;
}
function shadowSignedText({method,pathname,audience,timestamp,nonce,digest}) {
  return `MULTIPLAN_R5_SHADOW_COORDINATOR_V1\n${audience}\n${method.toUpperCase()}\n${pathname}\n${timestamp}\n${nonce}\n${digest}`;
}
const SHADOW_TASKS = new Set(['PROJECT_COMPOSITION','GENERATE','REPAIR','REVIEW','EVIDENCE_READ','BLUEPRINT_TRACE_READ','BLUEPRINT_TRACE_WRITE']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function allowedShadowRequest(pathname,rawBody){
  if(pathname!==SHADOW_PATH||typeof rawBody!=='string')return false;
  try{
    const body=JSON.parse(rawBody);
    if(!body||Array.isArray(body)||body.delivery!=='coordinator'||!SHADOW_TASKS.has(body.task)||!UUID.test(body.owner_id??'')||!UUID.test(body.run_id??''))return false;
    if(['PROJECT_COMPOSITION','GENERATE','REPAIR','REVIEW','EVIDENCE_READ'].includes(body.task)&&!UUID.test(body.request_id??''))return false;
    if(body.task==='EVIDENCE_READ'&&!['request','received','parsed','result'].includes(body.part))return false;
    if(body.task==='BLUEPRINT_TRACE_WRITE'&&body.trace?.run_id!==body.run_id)return false;
    return true;
  }catch{return false;}
}
async function shadowKey(value,cryptoImpl){
  const raw=decodeKey(value);
  const base=await cryptoImpl.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
  return cryptoImpl.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('MULTIPLAN_R5_DOMAIN_SEPARATION_V1'),info:new TextEncoder().encode('MULTIPLAN_STAGE7_SHADOW_COORDINATOR_AUD_V1')},base,{name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
}
async function digest(rawBody,cryptoImpl) {
  const bytes = new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(rawBody)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
export async function createR5CoordinatorHeaders({key,method='POST',pathname=FUNCTION_PATH,timestamp=Math.floor(Date.now()/1000),nonce,rawBody,cryptoImpl=globalThis.crypto}) {
  if(method!=='POST'||!allowedSignedRequest(pathname,rawBody)||!UUID_V4.test(nonce??'')||!Number.isSafeInteger(timestamp))throw Error('R5_COORDINATOR_BINDING_INVALID');
  const k=await cryptoImpl.subtle.importKey('raw',decodeKey(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=new Uint8Array(await cryptoImpl.subtle.sign('HMAC',k,new TextEncoder().encode(signedText({method,pathname,timestamp,nonce:nonce.toLowerCase(),digest:await digest(rawBody,cryptoImpl)}))));
  return Object.freeze({'x-multiplan-r5-timestamp':String(timestamp),'x-multiplan-r5-nonce':nonce.toLowerCase(),'x-multiplan-r5-signature':btoa(String.fromCharCode(...sig)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')});
}
export async function verifyR5CoordinatorRequest({request,rawBody,key,nowSeconds=Math.floor(Date.now()/1000),cryptoImpl=globalThis.crypto}) {
  try {
    const u=new URL(request.url),t=request.headers.get('x-multiplan-r5-timestamp')??'',nonce=request.headers.get('x-multiplan-r5-nonce')??'',signature=request.headers.get('x-multiplan-r5-signature')??'';
    if(request.method!=='POST'||u.search||u.hash||!allowedSignedRequest(u.pathname,rawBody)||!/^\d{10}$/.test(t)||Math.abs(nowSeconds-Number(t))>30||!UUID_V4.test(nonce)||!/^[A-Za-z0-9_-]{43}$/.test(signature))return null;
    const keyObject=await cryptoImpl.subtle.importKey('raw',decodeKey(key),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    const sig=Uint8Array.from(atob(signature.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
    const valid=await cryptoImpl.subtle.verify('HMAC',keyObject,sig,new TextEncoder().encode(signedText({method:request.method,pathname:u.pathname,timestamp:Number(t),nonce,digest:await digest(rawBody,cryptoImpl)})));
    return valid?Object.freeze({nonce:nonce.toLowerCase(),timestamp:Number(t)}):null;
  } catch { return null; }
}
// Shadow uses a distinct HKDF-derived HMAC key and audience. Its signatures
// cannot be replayed as worker RPC or PostgreSQL identity assertions. A caller
// must consume the returned nonce durably before executing the operation.
export async function createR5ShadowCoordinatorHeaders({key,method='POST',pathname=SHADOW_PATH,timestamp=Math.floor(Date.now()/1000),nonce,rawBody,cryptoImpl=globalThis.crypto}){
  if(method!=='POST'||!allowedShadowRequest(pathname,rawBody)||!UUID_V4.test(nonce??'')||!Number.isSafeInteger(timestamp))throw Error('R5_SHADOW_COORDINATOR_BINDING_INVALID');
  const k=await shadowKey(key,cryptoImpl);
  const sig=new Uint8Array(await cryptoImpl.subtle.sign('HMAC',k,new TextEncoder().encode(shadowSignedText({method,pathname,audience:SHADOW_AUDIENCE,timestamp,nonce:nonce.toLowerCase(),digest:await digest(rawBody,cryptoImpl)}))));
  return Object.freeze({'x-multiplan-r5-shadow-timestamp':String(timestamp),'x-multiplan-r5-shadow-nonce':nonce.toLowerCase(),'x-multiplan-r5-shadow-signature':btoa(String.fromCharCode(...sig)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')});
}
export async function verifyR5ShadowCoordinatorRequest({request,rawBody,key,nowSeconds=Math.floor(Date.now()/1000),cryptoImpl=globalThis.crypto}){
  try{
    const u=new URL(request.url),t=request.headers.get('x-multiplan-r5-shadow-timestamp')??'',nonce=request.headers.get('x-multiplan-r5-shadow-nonce')??'',signature=request.headers.get('x-multiplan-r5-shadow-signature')??'';
    if(request.method!=='POST'||u.origin!==SHADOW_ORIGIN||u.pathname!==SHADOW_PATH||u.search||u.hash||!allowedShadowRequest(u.pathname,rawBody)||!/^\d{10}$/.test(t)||Math.abs(nowSeconds-Number(t))>30||!UUID_V4.test(nonce)||!/^[A-Za-z0-9_-]{43}$/.test(signature))return null;
    const k=await shadowKey(key,cryptoImpl),sig=Uint8Array.from(atob(signature.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
    const valid=await cryptoImpl.subtle.verify('HMAC',k,sig,new TextEncoder().encode(shadowSignedText({method:request.method,pathname:u.pathname,audience:SHADOW_AUDIENCE,timestamp:Number(t),nonce,digest:await digest(rawBody,cryptoImpl)})));
    if(!valid)return null;
    const body=JSON.parse(rawBody);
    return Object.freeze({nonce:nonce.toLowerCase(),timestamp:Number(t),owner_id:body.owner_id.toLowerCase(),run_id:body.run_id.toLowerCase(),task:body.task,request_id:body.request_id??null});
  }catch{return null;}
}
export const R5_COORDINATOR_FUNCTION_PATH=FUNCTION_PATH;
export const R5_COORDINATOR_CHECKPOINT_PATH=CHECKPOINT_PATH;
export const R5_COORDINATOR_SHADOW_PATH=SHADOW_PATH;
export const R5_COORDINATOR_SHADOW_AUDIENCE=SHADOW_AUDIENCE;
