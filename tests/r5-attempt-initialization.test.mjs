import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonical,hash} from '../shadow/project-blueprint-v1/contracts.mjs';
import {planRunRequestHash,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {createR5InitialAttemptInitializer,deriveR5AttemptId,R5_INITIAL_ATTEMPT_VERSION,R5_LAB_SUPABASE_URL} from '../shadow/pipeline-v1/r5-attempt-initialization.mjs';
import {makeConstraints,makeSnapshot} from '../shadow/project-blueprint-v1/contracts.mjs';
import {localReviewCodeVersion} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';

const ownerA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',ownerB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',run='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const tokenA='Bearer synthetic-user-A',tokenB='Bearer synthetic-user-B';
const versions={canonical_store:'POSTGRES_CANONICAL_V1',source_contracts:'CURRICULUM_SNAPSHOT_V1'};
function teacherRequest(){return {grados:[1,3],pdas:[{pda_id:'p1',grade:1,field:'not-authoritative',pda:'not-authoritative'},{pda_id:'p3',grade:3}],contexto:'Aula multigrado con recursos descritos por el docente.',situacion_problema:'El grupo requiere comprender una situación cercana.',sesiones:3,minutos:90,methodology_selection:'proyectos_comunitarios',teacher_constraints:{students_by_grade:{1:8,3:6},reading_profile:'Lectura diferenciada.',writing_profile:'Escritura diferenciada.',autonomy_profile:'Autonomía diferenciada.',connectivity:'Sin internet estable.',available_resources:['cuadernos'],supports:['modelado docente'],teacher_explicit_constraints:['No usar dispositivos.']}};}
function officialRows(){return {provenance:'SUPABASE_LAB_VERIFIED_FIXTURE_ONLY',pdas:[{pda_id:'p1',grade:1,field:'DHC',content_official:'Contenido oficial sintético de prueba.',pda_official:'PDA oficial sintético de prueba uno.',verification_status:'Verificado'},{pda_id:'p3',grade:3,field:'DHC',content_official:'Contenido oficial sintético de prueba.',pda_official:'PDA oficial sintético de prueba tres.',verification_status:'Verificado'}],ltg:[]};}
function fixture(){
 const request=teacherRequest(),curriculum=officialRows();
 const sources={constraints:makeConstraints({grades:[1,3],selected_pda_ids:['p1','p3'],explicit_ltg_selections:[],requested_sessions:3,minutes_per_session:90,original_problem:request.situacion_problema,original_context:request.contexto,students_by_grade:request.teacher_constraints.students_by_grade,reading_profile:request.teacher_constraints.reading_profile,writing_profile:request.teacher_constraints.writing_profile,autonomy_profile:request.teacher_constraints.autonomy_profile,connectivity:request.teacher_constraints.connectivity,available_resources:request.teacher_constraints.available_resources,supports:request.teacher_constraints.supports,teacher_explicit_constraints:request.teacher_constraints.teacher_explicit_constraints}),curriculum:makeSnapshot({corpus_version_or_provenance:curriculum.provenance,pdas:curriculum.pdas,ltg:[]}),methodology:{}};
 return {request,curriculum,sources};
}
function buildStores(){
 let canonicalRecord=null,checkpoint=null,canonicalWrites=0,checkpointWrites=0,providerCalls=0;
 const canonicalStore={exclusive:fn=>fn({read:async()=>canonicalRecord?{data:structuredClone(canonicalRecord),digest:hash(canonicalRecord)}:null,write:async data=>{if(canonicalRecord&&hash(canonicalRecord)!==hash(data))throw Error('CANONICAL_CONTEXT_IMMUTABLE');if(!canonicalRecord){canonicalRecord=structuredClone(data);canonicalWrites++;}}})};
 const checkpointStoreFactory=async()=>({exclusive:fn=>fn({read:async()=>null,guard:async()=>{},write:async data=>{if(checkpoint)throw Error('ATTEMPT_ALREADY_EXISTS');checkpoint=structuredClone(data);checkpointWrites++;}})});
 const readExistingBundle=async({run_id,attempt_id})=>{
  if(!checkpoint)return null;
  if(run_id!==checkpoint.bindings.run_id||attempt_id!==checkpoint.bindings.attempt_id)throw Object.assign(Error('R5_ATTEMPT_NOT_FOUND'),{code:'R5_ATTEMPT_NOT_FOUND'});
  const rawContext=canonical(canonicalRecord),rawCheckpoint=JSON.stringify({data:checkpoint,digest:hash(checkpoint)}),rawSha=x=>createHash('sha256').update(x).digest('hex');
  return {bundle_version:'RECOVERY_BUNDLE_V1',owner_id:canonicalRecord.owner,run_id,attempt_id,operations:[],canonical:{payload:rawContext,payload_sha256:rawSha(rawContext)},checkpoint:{payload:rawCheckpoint,payload_sha256:rawSha(rawCheckpoint),digest:hash(checkpoint),bindings:checkpoint.bindings,versions:{checkpoint_version:checkpoint.version,code_version:checkpoint.bindings.code_version,canonical_versions:versions},revision:1}};
 };
 return {canonicalStore,checkpointStoreFactory,readExistingBundle,counts:()=>({canonicalWrites,checkpointWrites,providerCalls}),persisted:()=>({canonicalRecord,checkpoint})};
}
function makeInitializer({fixtureData=fixture(),owner=ownerA,store=buildStores(),enabled=true,failAck=false}={}){
 const requestHashPromise=planRunRequestHash(fixtureData.request);
 const proof={owner,run_id:run};
 const boundary={verify:async({authorization,run_id})=>{if(run_id!==run||authorization!==(owner===ownerA?tokenA:tokenB))throw Error('OWNER_DENIED');return proof;},transaction:async(p,fn)=>{assert.equal(p,proof);return fn(proof);}};
 const loadOwnedPlanRun=async({authorization,identity})=>{if(identity.owner!==owner||authorization!==(owner===ownerA?tokenA:tokenB))throw Error('RLS_DENIED');return {input_json:structuredClone(fixtureData.request),request_hash:await requestHashPromise,engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION};};
 const canonicalStoreFactory=async()=>store.canonicalStore;
 let firstStore=true;
 const checkpointStoreFactory=async()=>{
  const base=await store.checkpointStoreFactory();
  if(firstStore&&failAck){firstStore=false;return {exclusive:fn=>base.exclusive(async io=>{const wrapped={...io,write:async data=>{await io.write(data);throw Error('SYNTHETIC_ACK_LOST_AFTER_COMMIT');}};return fn(wrapped);})};}
  firstStore=false;return base;
 };
 return {store,init:createR5InitialAttemptInitializer({enabled,ownershipBoundary:boundary,publishableKey:'sb_publishable_test_only',supabaseUrl:R5_LAB_SUPABASE_URL,fetchImpl:async()=>{throw Error('network should be injected via lookup fixture');},loadOwnedRun:loadOwnedPlanRun, curriculumLookupFactory:()=>async()=>fixtureData.curriculum,canonicalStoreFactory,checkpointStoreFactory,readExistingBundle:store.readExistingBundle,versions,pipelineOptions:{providerOperations:true,maxSessionRepairs:1}}),boundary,loadOwnedPlanRun};
}

test('server-owned request → authoritative source builder → canonical context → initial Stage7 checkpoint → private recovery bundle',async()=>{
 const f=fixture(),store=buildStores(),h=makeInitializer({fixtureData:f,store});
 // The initializer reads the owned persisted request through its configured
 // loader in the integration boundary; arbitrary source objects are rejected.
 const result=await h.init({authorization:tokenA,run_id:run,request_id:requestId});
 assert.equal(result.status,'CREATED');assert.equal(result.request_id,requestId);assert.equal(result.attempt_id,deriveR5AttemptId({owner:ownerA,run_id:run,request_id:requestId}));
 assert.equal(result.provider_operation_count,0);assert.equal(result.revision,1);
 const saved=store.persisted();assert.equal(saved.canonicalRecord.sources_hash,result.sources_hash);assert.equal(saved.checkpoint.bindings.sources_hash,result.sources_hash);
 assert.deepEqual(Object.keys(saved.canonicalRecord.sources).sort(),['constraints','curriculum','methodology']);
 assert.equal(saved.canonicalRecord.sources.curriculum.pdas[0].pda_official,'PDA oficial sintético de prueba uno.');
 assert.equal(saved.checkpoint.initialization.version,R5_INITIAL_ATTEMPT_VERSION);assert.equal(saved.checkpoint.initialization.request_id,requestId);
 assert.deepEqual(store.counts(),{canonicalWrites:1,checkpointWrites:1,providerCalls:0});
 assert.ok(!('sources' in result)&&!('bundle' in result)&&!('canonical' in result),'private curricular bundle must not be returned to a caller');
});

test('same request_id retry after lost acknowledgement reads the committed bundle and creates no duplicate attempt',async()=>{
 const f=fixture(),store=buildStores(),h=makeInitializer({fixtureData:f,store,failAck:true});
 const first=await h.init({authorization:tokenA,run_id:run,request_id:requestId});
 const second=await h.init({authorization:tokenA,run_id:run,request_id:requestId});
 assert.equal(first.status,'EXISTING');assert.equal(second.status,'EXISTING');assert.equal(first.attempt_id,second.attempt_id);
 assert.deepEqual(store.counts(),{canonicalWrites:1,checkpointWrites:1,providerCalls:0});
});

test('default LAB REST adapters use the same teacher JWT for owned run input and active verified curriculum lookup',async()=>{
 const f=fixture(),store=buildStores(),requestHash=await planRunRequestHash(f.request),calls=[];
 const boundary={verify:async({authorization,run_id})=>{assert.equal(authorization,tokenA);assert.equal(run_id,run);return {owner:ownerA,run_id};},transaction:async(identity,fn)=>fn(identity)};
 const fetchImpl=async(url,init)=>{
  const u=new URL(String(url));calls.push({url:u,authorization:init.headers.authorization,apikey:init.headers.apikey});
  assert.equal(init.method??'GET','GET');assert.equal(init.headers.authorization,tokenA);
  if(u.pathname.endsWith('/rest/v1/plan_runs'))return Response.json([{run_id:run,user_id:ownerA,input_json:f.request,request_hash:requestHash,engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION}]);
  if(u.pathname.endsWith('/rest/v1/pda'))return Response.json(f.curriculum.pdas.map(p=>({...p,active:true})));
  if(u.pathname.endsWith('/rest/v1/project_pda'))return Response.json([]);
  throw Error('unexpected test URL');
 };
 const init=createR5InitialAttemptInitializer({enabled:true,ownershipBoundary:boundary,publishableKey:'sb_publishable_test_only',supabaseUrl:R5_LAB_SUPABASE_URL,fetchImpl,canonicalStoreFactory:async()=>store.canonicalStore,checkpointStoreFactory:store.checkpointStoreFactory,readExistingBundle:store.readExistingBundle,versions});
 const result=await init({authorization:tokenA,run_id:run,request_id:requestId});
 assert.equal(result.status,'CREATED');assert.equal(calls.length,3);assert.ok(calls.every(c=>c.apikey==='sb_publishable_test_only'&&c.authorization===tokenA));
 assert.equal(calls.find(c=>c.url.pathname.endsWith('/rest/v1/plan_runs')).url.searchParams.get('user_id'),`eq.${ownerA}`);
 assert.equal(calls.find(c=>c.url.pathname.endsWith('/rest/v1/pda')).url.searchParams.get('active'),'eq.true');
 assert.equal(store.counts().canonicalWrites,1);assert.equal(store.counts().checkpointWrites,1);
});

test('cross-owner access is denied before source lookup or private bundle read',async()=>{
 const f=fixture(),h=makeInitializer({fixtureData:f,owner:ownerA});let called=0;
 const init=createR5InitialAttemptInitializer({enabled:true,ownershipBoundary:{verify:async()=>{throw Error('OWNER_DENIED');},transaction:async()=>{called++;}},publishableKey:'sb_publishable_test_only',curriculumLookupFactory:()=>async()=>{called++;return f.curriculum;},canonicalStoreFactory:async()=>{called++;},checkpointStoreFactory:async()=>{called++;},readExistingBundle:async()=>{called++;},versions});
 await assert.rejects(init({authorization:tokenB,run_id:run,request_id:requestId}),/OWNER_DENIED/);assert.equal(called,0);assert.equal(h.store.counts().checkpointWrites,0);
});

test('browser cannot supply source, owner, input_json, attempt_id or private bundle fields',async()=>{
 const h=makeInitializer();
 for(const extra of [{sources:{}},{owner:ownerA},{input_json:{}},{attempt_id:run},{bundle:{}}])await assert.rejects(h.init({authorization:tokenA,run_id:run,request_id:requestId,...extra}),/R5_INITIALIZATION_REQUEST_INVALID/);
 assert.equal(h.store.counts().checkpointWrites,0);
});

test('missing teacher constraints stop before curriculum query or any persistence',async()=>{
 const f=fixture();delete f.request.teacher_constraints.reading_profile;const store=buildStores();let lookups=0;
 const h=makeInitializer({fixtureData:f,store});
 const noLookup= createR5InitialAttemptInitializer({enabled:true,ownershipBoundary:h.boundary,publishableKey:'sb_publishable_test_only',supabaseUrl:R5_LAB_SUPABASE_URL,loadOwnedRun:async()=>({input_json:f.request,request_hash:await planRunRequestHash(f.request),engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION}),curriculumLookupFactory:()=>async()=>{lookups++;return f.curriculum;},canonicalStoreFactory:async()=>store.canonicalStore,checkpointStoreFactory:store.checkpointStoreFactory,readExistingBundle:store.readExistingBundle,versions});
 const result=await noLookup({authorization:tokenA,run_id:run,request_id:requestId});assert.equal(result.status,'NEEDS_TEACHER_INPUT');assert.ok(result.missing_teacher_fields.includes('reading_profile'));assert.equal(lookups,0);assert.deepEqual(store.counts(),{canonicalWrites:0,checkpointWrites:0,providerCalls:0});
});

test('only exact LAB target and versioned authenticated plan_run inputs are accepted',async()=>{
 assert.throws(()=>createR5InitialAttemptInitializer({enabled:true,supabaseUrl:'https://dvcrwzxznuqongutnifn.supabase.co',ownershipBoundary:{verify(){},transaction(){}},publishableKey:'sb_publishable_x',canonicalStoreFactory(){},checkpointStoreFactory(){},readExistingBundle(){},versions}),/R5_INITIALIZATION_LAB_TARGET_REQUIRED/);
 assert.equal(deriveR5AttemptId({owner:ownerA,run_id:run,request_id:requestId}),deriveR5AttemptId({owner:ownerA,run_id:run,request_id:requestId}));assert.notEqual(deriveR5AttemptId({owner:ownerA,run_id:run,request_id:requestId}),deriveR5AttemptId({owner:ownerB,run_id:run,request_id:requestId}));
 assert.equal(typeof localReviewCodeVersion(),'string');
});
