import {createV18Primitives} from '../artifacts/recovery-stage7-v18-canonical-worker/v18-primitives.mjs';
import {createV18CanonicalHandler} from '../artifacts/recovery-stage7-v18-canonical-worker/v18-adapter.mjs';
import {hash,assertContract} from '../artifacts/recovery-stage7-v18-canonical-worker/vendor/contracts.mjs';
import postgres from 'npm:postgres@3.4.3';
Deno.test('Deno loads actual pinned driver without opening a connection',()=>{if(typeof postgres!=='function')throw Error('DRIVER_IMPORT_FAILED');});
Deno.test('Deno disabled packaged handler never resolves credentials',async()=>{const h=createV18CanonicalHandler({enabled:false,v18:null,fetchImpl:null,versions:null,codeVersion:null,loadOriginalSources:null,env:{get(){throw Error('ENV_ACCESS');}}});if((await h(new Request('https://local.invalid'))).status!==404)throw Error('DISABLED_FAILED');});
Deno.test('Deno packaged schemas execute certified fail-closed validation',()=>{if(hash({a:1})!==hash({a:1}))throw Error('HASH_FAILED');let failed=false;try{assertContract('CurriculumSnapshotV1',{});}catch{failed=true;}if(!failed)throw Error('SCHEMA_FAILED_OPEN');});
Deno.test('Deno v18 verification rejects missing bearer before fetch',async()=>{const v=createV18Primitives({env:{get(){throw Error('ENV_ACCESS');}},fetchImpl(){throw Error('NETWORK_ACCESS');},postgres});if(await v.verifyTeacher(new Request('https://local.invalid'))!==null)throw Error('AUTH_FAILED');});
Deno.test('real packaged entrypoint serves loopback HTTP with flag absent, no external permission',async()=>{
 if(Deno.env.get('MULTIPLAN_STAGE7_CANONICAL_ENABLED')==='1')throw Error('TEST_REQUIRES_DISABLED_FLAG');
 const original=Deno.serve;let server:any;
 Deno.serve=((handler:any)=>{server=original({hostname:'127.0.0.1',port:0,onListen:()=>{}},handler);return server;}) as typeof Deno.serve;
 try{await import('../artifacts/recovery-stage7-v18-canonical-worker/index.ts');if(!server)throw Error('ENTRY_NOT_REGISTERED');const r=await fetch(`http://127.0.0.1:${server.addr.port}`,{method:'POST',body:'{}'});const body=await r.json();if(r.status!==404||body.code!=='LAB_CANONICAL_WORKER_DISABLED')throw Error('UNEXPECTED_RESPONSE');
 // Enable only an in-test environment facade, not real process or remote flags.
 const get=Deno.env.get,realFetch=globalThis.fetch;let authCalls=0;
 const config:Record<string,string>={MULTIPLAN_STAGE7_CANONICAL_ENABLED:'1',SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:'sb_publishable_synthetic'}),SUPABASE_URL:'https://uttzuegoegquowakyfoh.supabase.co',MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON:JSON.stringify({canonical_store:'POSTGRES_CANONICAL_V1'}),MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION:'a'.repeat(64)};
 Deno.env.get=((key:string)=>config[key]) as typeof Deno.env.get;
 globalThis.fetch=(async()=>{authCalls++;return Response.json({},{status:401});}) as typeof fetch;
 try{const denied=await realFetch(`http://127.0.0.1:${server.addr.port}`,{method:'POST',headers:{authorization:'Bearer '+'a'.repeat(48)},body:JSON.stringify({operation:'read_bundle',run_id:'30000000-0000-4000-8000-000000000001',attempt_id:'40000000-0000-4000-8000-000000000001'})});if(denied.status!==401||(await denied.json()).code!=='RECOVERY_AUTH_REQUIRED'||authCalls!==1)throw Error('ENTRY_AUTH_FAILED');}finally{Deno.env.get=get;globalThis.fetch=realFetch;}
 }finally{Deno.serve=original;if(server)await server.shutdown();}
});
