// Server-to-server authentication for the private R5 bundle handoff.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FUNCTION_PATH = '/functions/v1/multiplan-stage7-worker-canonical-r5-lab';
const CHECKPOINT_PATH = '/functions/v1/multiplan-stage7-checkpoint-harness-r5-lab';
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
function signedText({method,pathname,timestamp,nonce,digest}) {
  return `MULTIPLAN_R5_COORDINATOR_V1\n${method.toUpperCase()}\n${pathname}\n${timestamp}\n${nonce}\n${digest}`;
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
export const R5_COORDINATOR_FUNCTION_PATH=FUNCTION_PATH;
export const R5_COORDINATOR_CHECKPOINT_PATH=CHECKPOINT_PATH;
