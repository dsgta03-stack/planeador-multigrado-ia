import {redactSecrets} from './provider-output.mjs';

export const EVIDENCE_BUCKET='multiplan-blueprint-shadow-evidence-v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PART=/^[a-zA-Z0-9-]{1,120}$/;

function scopePath({owner_id,run_id}={}){
 if(!UUID.test(owner_id??'')||!UUID.test(run_id??''))throw Error('SHADOW_EVIDENCE_SCOPE_REQUIRED');
 return `${owner_id.toLowerCase()}/${run_id.toLowerCase()}`;
}
function stableJson(value){
 if(Array.isArray(value))return `[${value.map(stableJson).join(',')}]`;
 if(value&&typeof value==='object')return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
 return JSON.stringify(value);
}

export function evidenceStore({url,serviceKey,secrets=[],fetchImpl=fetch}={}){
 if(!url||!serviceKey||typeof fetchImpl!=='function')throw Error('SHADOW_EVIDENCE_STORAGE_UNAVAILABLE');
 const headers={apikey:serviceKey,'content-type':'application/json'};
 const request=(path,options={})=>fetchImpl(`${url}/storage/v1/${path}`,{...options,redirect:'error',headers:{...headers,...options.headers},signal:AbortSignal.timeout(20000)});
 async function readPath(path){
  const r=await request(`object/authenticated/${EVIDENCE_BUCKET}/${path}`);
  if(!r.ok){if([400,404].includes(r.status))return null;throw Error('EVIDENCE_READ_FAILED');}
  try{return await r.json();}catch{throw Error('EVIDENCE_READ_INVALID');}
 }
 async function createPath(path,data,{allowExisting=false}={}){
  const raw=redactSecrets(JSON.stringify(data),[serviceKey,...secrets]);
  const r=await request(`object/${EVIDENCE_BUCKET}/${path}`,{method:'POST',headers:{'x-upsert':'false'},body:raw});
  if(r.ok)return Object.freeze({created:true,existing:false});
  // Storage's create-only upload is the atomic uniqueness boundary. A lookup
  // distinguishes a duplicate path from unrelated storage/network failures.
  if([400,409].includes(r.status)){
   const existing=await readPath(path);
   if(existing!==null){
    if(!allowExisting&&stableJson(existing)!==stableJson(JSON.parse(raw)))throw Error('EVIDENCE_IDEMPOTENCY_CONFLICT');
    return Object.freeze({created:false,existing:true});
   }
  }
  throw Error('EVIDENCE_PERSISTENCE_FAILED');
 }
 return Object.freeze({
  async assertPrivateBucket(){
   const r=await request(`bucket/${EVIDENCE_BUCKET}`);
   if(!r.ok)throw Error('SHADOW_EVIDENCE_BUCKET_UNAVAILABLE');
   let bucket;try{bucket=await r.json();}catch{throw Error('SHADOW_EVIDENCE_BUCKET_INVALID');}
   if(bucket?.id!==EVIDENCE_BUCKET||bucket.public!==false)throw Error('SHADOW_EVIDENCE_BUCKET_NOT_PRIVATE');
   return true;
  },
  async put({owner_id,run_id,id,part,data}={}){
   const prefix=scopePath({owner_id,run_id});
   if(typeof id!=='string'||!PART.test(id)||typeof part!=='string'||!PART.test(part))throw Error('INVALID_EVIDENCE_ID');
  return createPath(`${prefix}/${id}/${part}.json`,data,{allowExisting:part==='request'});
  },
  async createNonce(nonce){
   if(!UUID.test(nonce??''))throw Error('SHADOW_NONCE_INVALID');
  return createPath(`__r5_nonces/${nonce.toLowerCase()}.json`,{nonce:nonce.toLowerCase(),created_at:new Date().toISOString()},{allowExisting:true});
  },
  async list({owner_id,run_id,id}={}){
   const prefix=scopePath({owner_id,run_id});
   if(typeof id!=='string'||!PART.test(id))throw Error('INVALID_EVIDENCE_ID');
   const files=[];
   for(let offset=0;;offset+=100){
    const r=await request(`object/list/${EVIDENCE_BUCKET}`,{method:'POST',body:JSON.stringify({prefix:`${prefix}/${id}/`,limit:100,offset,sortBy:{column:'name',order:'asc'}})});
    if(!r.ok)throw Error('EVIDENCE_LIST_FAILED');
    let rows;try{rows=await r.json();}catch{throw Error('EVIDENCE_LIST_INVALID');}
    if(!Array.isArray(rows))throw Error('EVIDENCE_LIST_INVALID');
    files.push(...rows);if(rows.length<100)return files;
   }
  },
  async get({owner_id,run_id,id,part='result'}={}){
   const prefix=scopePath({owner_id,run_id});
   if(typeof id!=='string'||!PART.test(id)||typeof part!=='string'||!PART.test(part))throw Error('INVALID_EVIDENCE_ID');
   return readPath(`${prefix}/${id}/${part}.json`);
  }
 });
}
