import {createAuthenticatedCanonicalLabWorker} from './stage7-authenticated-canonical-worker.mjs';
import {hash} from '../shadow/project-blueprint-v1/contracts.mjs';
const REF='uttzuegoegquowakyfoh';
export function createV18CanonicalHandler({v18,env,fetchImpl,enabled=false,versions,codeVersion,loadOriginalSources}){
 if(!enabled)return createAuthenticatedCanonicalLabWorker();
 const keys=JSON.parse(env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}');
 return createAuthenticatedCanonicalLabWorker({enabled:true,
  target:{project_ref:REF,url:`https://${REF}.supabase.co`,database_host:`db.${REF}.supabase.co`,sslmode:'verify-full',authorized_isolated:true},
  publishableKey:keys.default,versions,codeVersion,expectedLoginRole:'multiplan_stage7_lab_login',loadOriginalSources,
  fetchImpl:async(url,options)=>{
   if(new URL(url).pathname==='/auth/v1/user'){
    const actor=await v18.verifyTeacher(new Request(url,{headers:options.headers}));
    return actor?Response.json({id:actor}):Response.json({},{status:401});
   }
   return fetchImpl(url,options); // existing same-JWT owned plan_runs/RLS read
  },
  database:{project_ref:REF,transaction:(fn,identity)=>v18.asWorker(identity.owner,tx=>fn({query:(sql,parameters)=>tx.unsafe(sql,parameters)}))}
 });
}
// Fixed original source envelope supplied by trusted server configuration only.
// No request sources, fake snapshot, fallback or checkpoint reconstruction.
export function configuredOriginalSources(env,identity){
 const raw=env.get('MULTIPLAN_STAGE7_CANONICAL_ORIGINAL_CONTEXT_JSON');if(!raw)return null;
 const c=JSON.parse(raw);if(c.owner!==identity.owner||c.run_id!==identity.run_id||c.attempt_id!==identity.attempt_id||c.sources_hash!==hash(c.sources))throw Error('ORIGINAL_SOURCES_UNAVAILABLE');return c.sources;
}
