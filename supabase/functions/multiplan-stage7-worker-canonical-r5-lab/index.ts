import postgres from 'npm:postgres@3.4.3';
import {createV18Primitives} from './v18-primitives.mjs';
import {createV18CanonicalHandler,configuredOriginalSources} from './v18-adapter.mjs';
Deno.serve(async(req)=>{
 // Keep this candidate's kill switch independent from the legacy R4 worker.
 if(Deno.env.get('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED')!=='1')return Response.json({code:'LAB_CANONICAL_WORKER_DISABLED'},{status:404});
 try {const env={get:(key:string)=>Deno.env.get(key)};const fetchImpl=fetch;const v18=createV18Primitives({env,fetchImpl,postgres});
 const handler=createV18CanonicalHandler({v18,env,fetchImpl,enabled:true,versions:JSON.parse(env.get('MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON')??'null'),codeVersion:env.get('MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'),loadOriginalSources:async identity=>configuredOriginalSources(env,identity),onSafeFailure:(code:string)=>console.warn('R5_CANONICAL_WORKER_FAILURE',code)});return await handler(req);
 }catch{return Response.json({code:'LAB_CONFIGURATION_REQUIRED'},{status:503});}
});
