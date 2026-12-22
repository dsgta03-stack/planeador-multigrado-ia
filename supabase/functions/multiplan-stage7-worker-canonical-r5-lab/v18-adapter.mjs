import {createAuthenticatedCanonicalLabWorker} from './vendor/worker-core.mjs';
import {hash} from './vendor/contracts.mjs';
import {R5_COORDINATOR_FUNCTION_PATH,verifyR5CoordinatorRequest} from '../_shared/r5-coordinator-auth.mjs';
const REF='uttzuegoegquowakyfoh';
export function createV18CanonicalHandler({v18,env,fetchImpl,enabled=false,versions,codeVersion,loadOriginalSources,cryptoImpl=globalThis.crypto,onSafeFailure=(_code)=>{},assertAdmission}){
 if(!enabled)return createAuthenticatedCanonicalLabWorker();
 const keys=JSON.parse(env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}');
 return createAuthenticatedCanonicalLabWorker({enabled:true,
  target:{project_ref:REF,url:`https://${REF}.supabase.co`,database_host:env.get('MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'),pooler_mode:'session-ipv4',sslmode:'verify-full',authorized_isolated:true},
  publishableKey:keys.default,versions,codeVersion,expectedLoginRole:'multiplan_stage7_isolated_login',loadOriginalSources,onSafeFailure,assertAdmission,
  verifyCoordinatorRequest:({request,rawBody})=>verifyR5CoordinatorRequest({request,rawBody,key:env.get('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64'),expectedPath:R5_COORDINATOR_FUNCTION_PATH,cryptoImpl,onSafeFailure:code=>console.warn(code)}),
  fetchImpl:async(url,options)=>{
   if(new URL(url).pathname==='/auth/v1/user'){
    const actor=await v18.verifyTeacher(new Request(url,{headers:options.headers}));
    // verifyTeacher has validated this JWT with Supabase Auth. Preserve the
    // authenticated audience expected by the shared owner/RLS verifier.
    return actor?Response.json({id:actor,aud:'authenticated'}):Response.json({},{status:401});
   }
   return fetchImpl(url,options); // existing same-JWT owned plan_runs/RLS read
  },
  database:{project_ref:REF,transaction:(fn,identity,attemptId,scopes,nonce)=>v18.asIsolatedWorker(identity.owner,identity.run_id,attemptId,scopes,tx=>fn({query:async(sql,parameters)=>Array.from(await tx.unsafe(sql,parameters))}),nonce)}
 });
}
// Fixed original source envelope supplied by trusted server configuration only.
// No request sources, fake snapshot, fallback or checkpoint reconstruction.
export function configuredOriginalSources(env,identity){
 const raw=env.get('MULTIPLAN_STAGE7_CANONICAL_ORIGINAL_CONTEXT_JSON');if(!raw)return null;
 const c=JSON.parse(raw);if(c.owner!==identity.owner||c.run_id!==identity.run_id||c.attempt_id!==identity.attempt_id||c.sources_hash!==hash(c.sources))throw Error('ORIGINAL_SOURCES_UNAVAILABLE');return c.sources;
}
