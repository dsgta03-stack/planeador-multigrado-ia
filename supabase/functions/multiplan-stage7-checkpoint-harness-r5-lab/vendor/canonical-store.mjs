// Lab-only implementation of the EXISTING canonicalContext store contract.
// Identity is supplied by a private verified worker boundary, never HTTP input.
import {canonical,hash} from './contracts.mjs';
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const text=x=>`convert_from(decode('${Buffer.from(x).toString('hex')}','hex'),'UTF8')`;
export function createLabPostgresCanonicalContext({transport,runId,attemptId,labOnly=false}){
 if(!labOnly||!uuid(runId)||!uuid(attemptId)||typeof transport!=='function')throw Error('LOCAL_POSTGRES_LAB_REQUIRED');
 const expression=expr=>`SELECT json_build_object('lab_result',${expr});`;
 const decode=row=>{
  if(row===null)return null;
  const data=JSON.parse(row.payload);
  if(hash(data)!==row.payload_sha256||canonical(data)!==row.payload)throw Error('CANONICAL_CONTEXT_CORRUPT');
  return {data,digest:row.payload_sha256};
 };
 // No local lock: PostgreSQL's unique key + immutable compare serializes initial
 // writes. Attempt acquisition/lease/fencing remains in the existing store.
 return Object.freeze({exclusive:async fn=>fn({
  read:async()=>decode(await transport(expression(`multiplan_recovery_isolated.read_canonical_context('${runId}','${attemptId}')`))),
  write:async data=>{
   const raw=canonical(data);
   const saved=decode(await transport(expression(`multiplan_recovery_isolated.put_canonical_context('${runId}','${attemptId}',${text(raw)},${text(hash(data))},${text(canonical(data.sources))})`)));
   if(hash(saved.data)!==hash(data))throw Error('CANONICAL_CONTEXT_WRITE_UNCONFIRMED');
  }
 })});
}

// Prepared private bundle RPC; read-only, never authorizes a dispatch or a PASS.
export async function readLabPostgresRecoveryBundle({transport,runId,attemptId,labOnly=false}){
 if(!labOnly||!uuid(runId)||!uuid(attemptId)||typeof transport!=='function')throw Error('LOCAL_POSTGRES_LAB_REQUIRED');
 const bundle=await transport(`SELECT json_build_object('lab_result',multiplan_recovery_isolated.read_bundle('${runId}','${attemptId}'));`);
 if(bundle?.bundle_version!=='RECOVERY_BUNDLE_V1'||bundle.run_id!==runId||bundle.attempt_id!==attemptId||!Array.isArray(bundle.operations))throw Error('RECOVERY_BUNDLE_INVALID');
 const c=bundle.canonical,k=bundle.checkpoint;
 for(const r of [c,k])if(typeof r?.payload!=='string'||createHash('sha256').update(r.payload).digest('hex')!==r.payload_sha256)throw Error('CHECKPOINT_DIGEST_MISMATCH');
 const context=JSON.parse(c.payload),checkpoint=JSON.parse(k.payload),s=checkpoint.data;
 if(context.versions?.canonical_store!=='POSTGRES_CANONICAL_V1'||hash(k.versions)!==hash({checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:context.code_version,canonical_versions:context.versions}))throw Error('RECOVERY_VERSION_OR_BINDING_MISMATCH');
 if(hash(context)!==c.payload_sha256||hash(s)!==checkpoint.digest)throw Error('CHECKPOINT_DIGEST_MISMATCH');
 if(bundle.owner_id!==context.owner||context.run_id!==runId||s.bindings.owner!==context.owner||s.bindings.run_id!==runId||s.bindings.attempt_id!==attemptId||s.bindings.canonical_context_hash!==hash(context)||s.bindings.sources_hash!==hash(context.sources)||hash(s.sources)!==hash(context.sources)||hash(s.bindings)!==hash(k.bindings)||hash(s.bindings.versions)!==hash(context.versions)||s.bindings.code_version!==context.code_version)throw Error('RECOVERY_VERSION_OR_BINDING_MISMATCH');
 const ids=new Set();
 for(const o of bundle.operations){if(o.attempt_id!==attemptId||o.code_version!==context.code_version||o.registered_revision>k.revision||ids.has(o.request_id))throw Error('PROVIDER_RESERVATION_CONFLICT');ids.add(o.request_id);}
 const records=[...Object.values(s.stages),...Object.values(s.review_state?.data?.families??{}),...Object.values(s.provider_operations??{})];
 for(const r of records){const o=bundle.operations.find(o=>o.request_id===r.request_id);if(!o||o.input_hash!==r.input_hash||o.family!==(r.stage??r.family??Object.entries(s.review_state?.data?.families??{}).find(([,v])=>v===r)?.[0]))throw Error('PROVIDER_RESERVATION_CONFLICT');}
 return {context:{data:context,digest:hash(context)},checkpoint,operations:bundle.operations,revision:k.revision};
}
