// Test-package boundary only; never imported by MULTIPLAN HTTP routes.
import {verifyExistingRecoveryOwner} from './recovery-ownership.mjs';
const expectedProject='uttzuegoegquowakyfoh';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
export function assertIsolatedTarget(t){
 let u;try{u=new URL(t.url);}catch{throw Error('ISOLATED_TARGET_REQUIRED');}
 if(t.project_ref!==expectedProject||u.origin!==`https://${expectedProject}.supabase.co`||u.pathname!=='/'||u.search||u.hash||u.username||u.password
 ||typeof t.database_host!=='string'||!/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(t.database_host)||t.sslmode!=='verify-full'||t.pooler_mode!=='session-ipv4'||t.authorized_isolated!==true)throw Error('ISOLATED_TARGET_REQUIRED');
 return Object.freeze({project_ref:t.project_ref,url:u.origin,database_host:t.database_host,sslmode:t.sslmode});
}
export function createIsolatedOwnershipBoundary({target,publishableKey,fetchImpl=fetch,executorRole='multiplan_recovery_canonical_executor'}){
 if(executorRole!=='multiplan_recovery_canonical_executor')throw Error('ISOLATED_EXECUTOR_ROLE_REQUIRED');
 const t=assertIsolatedTarget(target),proofs=new WeakMap();
 return Object.freeze({
  async verify({authorization,run_id}){
   if(!uuid(run_id)||run_id==='b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7')throw Error('ISOLATED_FIXTURE_RUN_REQUIRED');
   // R5 passes the exact LAB origin; the verifier never has a production fallback.
   const identity=await verifyExistingRecoveryOwner({authorization,run_id,publishableKey,supabaseUrl:t.url,fetchImpl});
   const proof=Object.freeze({...identity,project_ref:t.project_ref,role:executorRole});proofs.set(proof,Date.now());return proof;
  },
  async transaction(proof,fn){
   if(!proofs.has(proof)||Date.now()-proofs.get(proof)>5000)throw Error('VERIFIED_SERVER_IDENTITY_REQUIRED');
   proofs.delete(proof); // Single transaction only; renewal requires fresh Auth.
   // Actual DB transport must use the Auth-derived identity in one transaction
   // and SET LOCAL ROLE executor; SQL authorization uses a signed, transaction-
   // bound assertion, never a caller-set request.jwt.claim.* GUC.
   return fn(Object.freeze({owner:proof.owner,run_id:proof.run_id,project_ref:t.project_ref,role:proof.role}));
  }
 });
}
export const ACCEPTANCE_CASES=Object.freeze([
 'AUTH_A_OWN_RUN','AUTH_B_OWN_RUN','AUTH_A_CANNOT_READ_B','AUTH_B_CANNOT_READ_A',
 'INVALID_JWT','EXPIRED_JWT','NO_JWT','NULL_OWNER','UNTRUSTED_OWNER_FIELD',
 'DIRECT_PRIVATE_SCHEMA_DENIED','DIRECT_DML_DENIED','REQUEST_ID_FROM_OTHER_OWNER_DENIED',
 'RESERVATION_COMMIT_OBSERVED','FAILED_COMMIT_ZERO_SENDS','TWO_WORKERS_ONE_LEASE',
 'STALE_FENCE_DENIED','LEASE_RECOVERY','ATOMIC_PUBLICATION','RESTART_RECOVERY',
 'UNKNOWN_NO_RESEND','VERSION_MISMATCH_DENIED','COMPLETED_STAGES_ZERO_REGENERATION',
 'LIVE_DATABASE_FUNCTION_DIGEST_MATCH','DEPLOYED_FUNCTION_DIGEST_MATCH'
]);
export function acceptanceDecision(results,{usesDeployedFunctions=true}={}){
 return ACCEPTANCE_CASES.every(k=>results[k]==='PASS'||k==='DEPLOYED_FUNCTION_DIGEST_MATCH'&&usesDeployedFunctions===false&&results[k]==='NOT_APPLICABLE_NO_DEPLOYMENT')?'GO_ISOLATED_ACCEPTANCE':'NO_GO';
}
export function compareDatabaseCatalog(expected,observed){
 for(const field of ['source_digest','functions','policies','constraints']){
  if(expected[field]==null||JSON.stringify(expected[field])!==JSON.stringify(observed[field]))throw Error('DATABASE_CATALOG_MISMATCH');
 }
 return true;
}
