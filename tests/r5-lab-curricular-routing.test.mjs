import test from 'node:test';
import assert from 'node:assert/strict';
import {createCertifiedServerRoute} from '../lib/v0124/certified-server-route.mjs';
import {authenticatedPlanRunPreflight} from '../lib/v0125/plan-run-preflight.mjs';
import {PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION,planRunRequestHash} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {createSupabaseCurriculumLookup} from '../shadow/router-integration-v1/supabase-curriculum.mjs';
import {buildPipelineSourcesFromProductionRequest} from '../shadow/router-integration-v1/source-adapter.mjs';
import {STAGE7_LAB_PROJECT_REF,STAGE7_LAB_SUPABASE_URL,createStage7LabFetch} from '../lib/v0125/stage7-lab-supabase-target.mjs';

const auth='Bearer synthetic-user-jwt-for-local-routing-test';
const key='sb_publishable_synthetic_lab_key';
const run='30000000-0000-4000-8000-000000000001';
const body={
 grados:[1],pdas:[{pda_id:'PDA-SYNTHETIC-ONLY',grade:1}],
 contexto:'Fixture sintético, no es evidencia curricular oficial.',
 situacion_problema:'Fixture local de prueba.',sesiones:2,minutos:60,
 methodology_selection:'abp',teacher_constraints:{students_by_grade:{1:8},reading_profile:'perfil sintético',writing_profile:'perfil sintético',autonomy_profile:'perfil sintético',connectivity:'fixture offline',available_resources:['papel fixture'],supports:['apoyo fixture'],teacher_explicit_constraints:['sin ejecución real']}
};
const labEnv={
 MULTIPLAN_CERTIFIED_R2_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',
 MULTIPLAN_STAGE7_R5_LAB_PRODUCER_ENABLED:'1',
 MULTIPLAN_STAGE7_R5_LAB_PROJECT_REF:STAGE7_LAB_PROJECT_REF,
 MULTIPLAN_STAGE7_R5_LAB_SUPABASE_URL:STAGE7_LAB_SUPABASE_URL,
 MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY:key,
 MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:'A'.repeat(43),
 MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:`${STAGE7_LAB_SUPABASE_URL}/functions/v1/plan-project-blueprint-v1-shadow`,
};
const json=(res,status,payload)=>Object.assign(res,{status,body:payload});

function syntheticCurriculumFetch(calls){
 return async(url,init={})=>{
  const u=new URL(String(url));calls.push({url:u.href,init});
  assert.equal(u.origin,STAGE7_LAB_SUPABASE_URL);
  assert.equal(init.redirect,'error');
  if(u.pathname.endsWith('/functions/v1/initialize-plan-run-v1')){
   assert.equal(init.headers.authorization,auth);assert.equal(init.headers.apikey,key);
   assert.equal(init.method,'POST');
   const sent=JSON.parse(init.body);
   assert.equal(sent.initialization_id,run);
   assert.equal(sent.mode,'NEW');
   assert.equal(sent.input_json.pdas[0].pda_id,'PDA-SYNTHETIC-ONLY');
   return Response.json({code:'PLAN_RUN_INITIALIZED',run_id:run,initialization_status:'CREATED'},{status:201});
  }
  if(u.pathname==='/auth/v1/user')return Response.json({id:'20000000-0000-4000-8000-000000000001',aud:'authenticated'});
  if(u.pathname==='/rest/v1/plan_runs')return Response.json([{run_id:run,user_id:'20000000-0000-4000-8000-000000000001'}]);
  if(u.pathname==='/functions/v1/plan-project-blueprint-v1-shadow')return Response.json({ok:true});
  if(u.pathname.endsWith('/rest/v1/pda')){assert.equal(init.headers.authorization,auth);assert.equal(init.headers.apikey,key);return Response.json([{pda_id:'PDA-SYNTHETIC-ONLY',grade:1,field:'fixture',content_official:'texto fixture',pda_official:'PDA fixture',verification_status:'Verificado',active:true}]);}
  if(u.pathname.endsWith('/rest/v1/project_pda')){assert.equal(init.headers.authorization,auth);assert.equal(init.headers.apikey,key);return Response.json([]);}
  assert.fail(`Unexpected LAB request path: ${u.pathname}`);
 };
}

test('explicit LAB route pins initializer, synthetic catalog fixture and provider transport to LAB, then builds existing source contracts',async()=>{
 const calls=[];const fetchImpl=syntheticCurriculumFetch(calls);let built;
 const handler=createCertifiedServerRoute({env:labEnv,fetchImpl,readBody:async()=>JSON.stringify(body),bearer:()=>auth,json,
  runtimeFactory:options=>{
   assert.equal(options.endpoint,labEnv.MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT);
   assert.equal(options.shadowCoordinatorKey,labEnv.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64);
   assert.equal(options.publishableKey,key);
   return async(_sources,scope)=>{assert.deepEqual(scope,{authorization:auth,run_id:run,owner_id:'20000000-0000-4000-8000-000000000001'});return {status:'SYNTHETIC_TRANSPORT_ONLY'};};
  },
  curriculumLookupFactory:createSupabaseCurriculumLookup,
  planRouteFactory:({curriculumLookup,pipelineRunner})=>async({body:requestBody})=>{
   built=await buildPipelineSourcesFromProductionRequest(requestBody,{curriculumLookup});
   await pipelineRunner(built.sources,{authorization:auth});
   return {http_status:422,body:{status:'NEEDS_TEACHER_INPUT',renderable:false,view_model:null}};
  }
 });
 const res={};await handler({method:'POST',headers:{'x-multiplan-initialization-id':run}},res);
 assert.equal(res.status,422);
 assert.equal(built.status,'READY_FOR_PIPELINE');
 assert.equal(built.sources.curriculum.pdas[0].pda_id,'PDA-SYNTHETIC-ONLY');
 assert.equal(calls.length,5);
 assert.ok(calls.every(x=>new URL(x.url).origin===STAGE7_LAB_SUPABASE_URL));
 assert.ok(calls.every(x=>!x.url.includes('dvcrwzxznuqongutnifn')));
});

test('LAB mode fails closed on missing or mismatched project, URL, or public key before any egress',async()=>{
 for(const override of [
  {MULTIPLAN_STAGE7_R5_LAB_PROJECT_REF:'wrong-ref'},
  {MULTIPLAN_STAGE7_R5_LAB_SUPABASE_URL:'https://dvcrwzxznuqongutnifn.supabase.co'},
  {MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY:undefined},
  {MULTIPLAN_STAGE7_R5_LAB_SUPABASE_URL:'https://uttzuegoegquowakyfoh.supabase.co.evil.invalid'}
 ]){
  const env={...labEnv,...override};if(override.MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY===undefined)delete env.MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY;
  let outbound=0,constructed=0;
  const handler=createCertifiedServerRoute({env,fetchImpl:async()=>{outbound++;throw Error('unexpected');},readBody:async()=>JSON.stringify(body),bearer:()=>auth,json,
   runtimeFactory:()=>{constructed++;return async()=>{};},curriculumLookupFactory:()=>{constructed++;return async()=>{};}});
  const res={};await handler({method:'POST',headers:{'x-multiplan-initialization-id':run}},res);
  assert.equal(res.status,503);assert.equal(outbound,0);assert.equal(constructed,0);
 }
});

test('LAB mode never falls back to production runner endpoint or credentials',async()=>{
 for(const patch of [
  {MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:'https://dvcrwzxznuqongutnifn.supabase.co/functions/v1/plan-project-blueprint-v1-shadow'},
  {MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:undefined},
  {MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:undefined}
 ]){
  const env={...labEnv,...patch};for(const [k,v] of Object.entries(patch))if(v===undefined)delete env[k];
  let outbound=0,runtimeCreated=0;
  const handler=createCertifiedServerRoute({env,fetchImpl:async()=>{outbound++;throw Error('unexpected');},readBody:async()=>JSON.stringify(body),bearer:()=>auth,json,
   runtimeFactory:()=>{runtimeCreated++;return async()=>{};}});
  const res={};await handler({method:'POST',headers:{'x-multiplan-initialization-id':run}},res);
  assert.equal(res.status,503);assert.equal(outbound,0);assert.equal(runtimeCreated,0);
 }
});

test('LAB fetch rejects production URLs and cross-origin redirect responses',async()=>{
 const fetchImpl=async(_url,init)=>{assert.equal(init.redirect,'error');return {url:'https://dvcrwzxznuqongutnifn.supabase.co/rest/v1/pda',ok:true,status:200,json:async()=>[]};};
 const pinned=createStage7LabFetch({fetchImpl,url:STAGE7_LAB_SUPABASE_URL});
 await assert.rejects(pinned('https://dvcrwzxznuqongutnifn.supabase.co/rest/v1/pda'),{message:'STAGE7_LAB_EGRESS_BLOCKED'});
 await assert.rejects(pinned(STAGE7_LAB_SUPABASE_URL+'/rest/v1/pda'),{message:'STAGE7_LAB_REDIRECT_BLOCKED'});
});

test('preflight cannot be configured with production while claiming LAB identity',async()=>{
 let outbound=0;
 await assert.rejects(authenticatedPlanRunPreflight({body,initializationId:run,authorization:auth,publishableKey:key,
  supabaseUrl:'https://dvcrwzxznuqongutnifn.supabase.co',labProjectRef:STAGE7_LAB_PROJECT_REF,
  fetchImpl:async()=>{outbound++;throw Error('unexpected');}}),{code:'PLAN_RUN_CONFIGURATION_REQUIRED'});
 assert.equal(outbound,0);
});

test('recovery-first ownership and hash checks also stay on LAB, with no initialization POST',async()=>{
 const calls=[];const expectedHash=await planRunRequestHash(body);
 const fetchImpl=async(url,init)=>{
  const u=new URL(String(url));calls.push({url:u.href,init});
  assert.equal(u.origin,STAGE7_LAB_SUPABASE_URL);assert.equal(init.redirect,'error');
  assert.equal(init.headers.authorization,auth);assert.equal(init.headers.apikey,key);
  if(u.pathname==='/auth/v1/user')return Response.json({id:'20000000-0000-4000-8000-000000000001'});
  if(u.pathname==='/rest/v1/plan_runs')return Response.json([{run_id:run,user_id:'20000000-0000-4000-8000-000000000001',status:'PREPARED',engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION,request_hash:expectedHash}]);
  assert.fail(`Unexpected recovery URL: ${u.pathname}`);
 };
 await assert.rejects(authenticatedPlanRunPreflight({body,initializationId:run,authorization:auth,publishableKey:key,fetchImpl,
  supabaseUrl:STAGE7_LAB_SUPABASE_URL,labProjectRef:STAGE7_LAB_PROJECT_REF,recoveryFirst:true}),{code:'PLAN_RUN_ALREADY_INITIALIZED'});
 assert.deepEqual(calls.map(x=>new URL(x.url).pathname),['/auth/v1/user','/rest/v1/plan_runs']);
 assert.ok(calls.every(x=>!x.url.includes('dvcrwzxznuqongutnifn')));
});

test('production defaults remain the existing production target when LAB mode is absent',async()=>{
 const handlerSource=await import('node:fs/promises').then(fs=>fs.readFile(new URL('../lib/v0124/certified-server-route.mjs',import.meta.url),'utf8'));
 assert.match(handlerSource,/const PROJECT_SUPABASE_URL='https:\/\/dvcrwzxznuqongutnifn\.supabase\.co'/);
 assert.equal(labEnv.MULTIPLAN_STAGE7_R5_LAB_PRODUCER_ENABLED,'1');
});
