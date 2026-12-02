// Offline characterization tests. No production behavior is changed by this audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCertifiedPipelineRunner} from '../lib/v0124/certified-runtime.mjs';
import {runShadowPipeline} from '../shadow/pipeline-v1/pipeline.mjs';
import {createSessionGraphDrivers} from '../shadow/pipeline-v1/session-provider.mjs';
import {createSplitCriticalReview} from '../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {sources} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {executableSource} from '../shadow/session-graph-v1/tests/pedagogical-fixture.mjs';
import {hash} from '../shadow/project-blueprint-v1/contracts.mjs';
import {callProvider} from '../shadow/project-blueprint-v1/provider.mjs';
import {buildBlueprintEvidenceTrace,createBlueprintEvidenceTransport} from '../shadow/project-blueprint-v1/evidence-trace.mjs';

const endpoint='https://example.invalid/functions/v1/plan-project-blueprint-v1-shadow';
const token='SYNTHETIC_OFFLINE_CREDENTIAL_'.repeat(3);
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
const temporary={http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503,provider_error_status:'UNAVAILABLE',provider_message:'synthetic high demand'}};
const composition={schema_version:'PROJECT_COMPOSITION_V1',composition_id:'11111111-1111-4111-8111-111111111111',base:{origin:'AI_ORIGINAL',project_id:null},enrichments:[]};
const noDrivers=()=>({diagnostics:()=>({})});
const compositionRequest={system:'synthetic',prompt:{},input:{},response_schema:{type:'object'},input_hash:'a'.repeat(64)};
async function quiet(fn){const old=console.error;console.error=()=>{};try{return await fn();}finally{console.error=old;}}

function compositionHarness(fetchImpl){
 const input=sources(),calls=[],sleeps=[];let blueprintCalls=0;
 const runner=createCertifiedPipelineRunner({endpoint,token,identity:'offline-audit',fetchImpl:async(url,init)=>{
  const body=JSON.parse(init.body);calls.push(body);return fetchImpl(body,calls);
 },sleep:async ms=>sleeps.push(ms),factories:{
  constructionPlan:()=>({}),createSessionGraphDriversSplitCritical:noDrivers,
  // Isolate the real runtime transport from domain proposal decoding.
  createProjectCompositionProvider:({invoke})=>async()=>{
   const raw=await invoke(compositionRequest);return {composition,provider:{request_id:raw.request_id}};
  },
  runShadowPipeline:args=>runShadowPipeline({...args,drivers:{...args.drivers,blueprintRunner:async()=>{
   blueprintCalls++;throw Error('OFFLINE_BLUEPRINT_SENTINEL');
  }}})
 }});
 return {run:()=>runner(input),calls,sleeps,get blueprintCalls(){return blueprintCalls;}};
}
test('composition durable provider 503 preserves classification and durable request ID',async()=>{
 const h=compositionHarness(body=>body.task==='PROJECT_COMPOSITION'?json({status:'ACCEPTED',request_id:body.request_id},202):json(temporary));
 const result=await h.run();
 assert.equal(result.status,'PROJECT_COMPOSITION_STAGE_FAILED');
 assert.equal(h.calls.filter(body=>body.task==='PROJECT_COMPOSITION').length,1);
 assert.equal(h.blueprintCalls,0);
 assert.equal(result.errors[0].code,'PROVIDER_ERROR');assert.equal(result.errors[0].provider_status,503);
 assert.equal(result.errors[0].http_status,200);assert.equal(result.errors[0].durable_http_status,502);assert.equal(result.errors[0].error_kind,'DURABLE_PROVIDER');
 assert.equal(result.errors[0].request_id,h.calls[0].request_id);
 assert.equal(JSON.stringify(result).includes('synthetic high demand'),false);
});
test('composition provider 400 and 503 remain distinguishable pipeline errors',async()=>{
 const errors=[];
 for(const provider_status of [400,503]){
  const h=compositionHarness(body=>body.task==='PROJECT_COMPOSITION'?json({status:'ACCEPTED',request_id:body.request_id},202):json({...temporary,body:{...temporary.body,provider_status}}));
  errors.push((await h.run()).errors);
 }
 assert.equal(errors[0][0].provider_status,400);assert.equal(errors[1][0].provider_status,503);
});
test('initial composition fetch failure does not advance stages or replay',async()=>{
 const h=compositionHarness(()=>{throw new TypeError('fetch failed');});
 const result=await h.run();
 assert.equal(result.status,'PROJECT_COMPOSITION_STAGE_FAILED');assert.equal(h.calls.length,1);assert.equal(h.blueprintCalls,0);
});
test('composition parsing error preserves fail-closed and HTTP status',async()=>{
 const h=compositionHarness(()=>new Response('not JSON',{status:503}));
 const result=await h.run();
 assert.equal(result.errors[0].message,'PROJECT_COMPOSITION_PROVIDER_INVALID_RESPONSE');
 assert.equal(result.errors[0].http_status,503);assert.equal(result.errors[0].error_kind,'PARSING');
 assert.equal(h.calls.length,1);assert.equal(h.blueprintCalls,0);
});
test('poll failure can leave recoverable composition result without a second generation',async()=>{
 let lost=true;const stored=new Map();
 const remote=body=>{
  if(body.task==='PROJECT_COMPOSITION'){stored.set(body.request_id,{http_status:200,body:{output:{synthetic:true}}});return json({status:'ACCEPTED',request_id:body.request_id},202);}
  if(lost){lost=false;throw new TypeError('fetch failed');}
  return json(stored.get(body.request_id));
 };
 const h=compositionHarness(remote),result=await h.run();
 assert.equal(result.status,'PROJECT_COMPOSITION_STAGE_FAILED');
 const recovered=await remote({task:'EVIDENCE_READ',request_id:h.calls[0].request_id,part:'result'}).json();
 assert.equal(recovered.http_status,200);
 assert.equal(h.calls.filter(body=>body.task==='PROJECT_COMPOSITION').length,1);
 assert.equal(h.blueprintCalls,0);
});
test('two identical invocations submit two composition jobs with different durable IDs',async()=>{
 const h=compositionHarness(body=>body.task==='PROJECT_COMPOSITION'?json({status:'ACCEPTED',request_id:body.request_id},202):json(temporary));
 await h.run();await h.run();
 const jobs=h.calls.filter(body=>body.task==='PROJECT_COMPOSITION');
 assert.equal(jobs.length,2);assert.notEqual(jobs[0].request_id,jobs[1].request_id);
});
test('concurrent certified invocations are not globally serialized at composition', {timeout:2000},async()=>{
 let starts=0,active=0,maxActive=0,release;const barrier=new Promise(resolve=>{release=resolve;});
 const h=compositionHarness(async body=>{
  if(body.task!=='PROJECT_COMPOSITION')return json(temporary);
  starts++;active++;maxActive=Math.max(maxActive,active);if(starts===2)release();await barrier;active--;
  return json({status:'ACCEPTED',request_id:body.request_id},202);
 });
 const result=await Promise.all([h.run(),h.run()]);
 assert.equal(maxActive,2);assert.ok(result.every(row=>row.status==='PROJECT_COMPOSITION_STAGE_FAILED'));
});

function sessionFixture(){
 const f=executableSource(),h=hash(f.blueprint);
 return {f,sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},
  envelope:{status:'APPROVED',blueprint:f.blueprint,approved_blueprint_hash:h,gate:{gate_version:'BLUEPRINT_GATE_V1',status:'PASS',evaluated_blueprint_hash:h}}};
}
async function sessionRun(mode,{brokenRetryLog=false}={}){
 const {f,sources:input,envelope}=sessionFixture(),jobs=[],reads=[],waits=[];let readCount=0;
 const driver=createSessionGraphDrivers({endpoint,token,maxPolls:2,sleep:async ms=>waits.push(ms),fetchImpl:async(_url,init)=>{
  const body=JSON.parse(init.body);
  if(body.task!=='EVIDENCE_READ'){
   jobs.push(body);
   if(mode==='second_initial_failure'&&jobs.length===2)throw new TypeError('fetch failed');
   return json({request_id:body.request_id},202);
  }
  reads.push(body);readCount++;
  if(mode==='second_poll_failure'&&jobs.length===2)throw new TypeError('fetch failed');
  if(mode==='poll_json')return new Response('not JSON');
  if(mode==='poll_503')return json({code:'PROVIDER_ERROR',provider_status:503},503);
  if(readCount===1&&mode!=='success')return json(temporary);
  return json({http_status:200,body:{output:f.proposal}});
 }});
 const original=console.error;
 try{
  console.error=marker=>{if(brokenRetryLog&&marker==='[SESSION_PROVIDER_RETRY]')throw Error('RETRY_LOG_SINK_UNAVAILABLE');};
  const result=await runShadowPipeline({sources:input,drivers:{blueprintRunner:async()=>envelope,sessionAuthor:driver.sessionAuthor}});
  return {result,jobs,reads,waits};
 }finally{console.error=original;}
}
for(const mode of ['second_initial_failure','second_poll_failure'])test(`approved Blueprint then durable Session 503 then ${mode}`,async()=>{
 const {result,jobs,waits}=await sessionRun(mode);
 assert.equal(result.status,'SESSION_AUTHORING_FAILED');
 assert.ok(result.stages.some(row=>row.stage==='PROJECT_BLUEPRINT'&&row.status==='APPROVED'));
 assert.equal(jobs.length,2);assert.notEqual(jobs[0].request_id,jobs[1].request_id);
 assert.ok(waits.includes(8200));assert.equal(result.errors.at(-1).message,'fetch failed');
 assert.ok(!result.stages.some(row=>row.stage==='SESSION_CRITICAL_GATE'));
});
test('successful Session retry advances to compilation without reauthoring Blueprint',async()=>{
 const {result,jobs}=await sessionRun('retry_success');
 assert.equal(jobs.length,2);
 assert.ok(result.stages.some(row=>row.stage==='SESSION_AUTHORING'&&row.status==='PROPOSED'));
 assert.ok(result.stages.some(row=>row.stage==='SESSION_COMPILE'&&row.status==='PASS'));
 assert.equal(result.status,'SESSION_REVIEW_UNAVAILABLE'); // No reviewer supplied in this isolated fixture.
});
for(const mode of ['poll_json','poll_503'])test(`Session ${mode} aborts without treating it as a durable retry signal`,async()=>{
 const {result,jobs}=await sessionRun(mode);
 assert.equal(result.status,'SESSION_AUTHORING_FAILED');assert.equal(jobs.length,1);
});
test('retry marker logger failure preserves the authorized second Session attempt',async()=>{
 const {result,jobs}=await sessionRun('retry_success',{brokenRetryLog:true});
 assert.equal(jobs.length,2);assert.equal(result.status,'SESSION_REVIEW_UNAVAILABLE');
 assert.ok(result.stages.some(row=>row.stage==='SESSION_COMPILE'&&row.status==='PASS'));
});

test('empty critical claim families still cause three provider calls and can fail before any claim',async()=>{
 const calls=[];const driver=createSplitCriticalReview({endpoint,token,durableEvidence:false,minIntervalMs:0,fetchImpl:async(_url,init)=>{
  const b=JSON.parse(init.body);calls.push(b.prompt.review_focus);
  const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[b.prompt.review_focus];
  return json({output:{input_hash:'offline', [key]:[]}});
 }});
 const request={audit_version:'fixture',input_hash:'offline',claims:{worked:[],methodology_links:[],functional_links:[]},output_contract:{}};
 await quiet(()=>driver.sessionCriticalReview({input:{},request}));
 assert.deepEqual(calls,['WORKED','METHODOLOGY','FUNCTIONAL']);
 const failure=createSplitCriticalReview({endpoint,token,durableEvidence:false,minIntervalMs:0,fetchImpl:async()=>json({code:'PROVIDER_ERROR',provider_status:503},502)});
 await quiet(()=>assert.rejects(()=>failure.sessionCriticalReview({input:{},request}),error=>error.code==='PROVIDER_ERROR'));
});

test('existing Blueprint recovery is read-only and rejects a tampered recovered artifact',async()=>{
 const f=sessionFixture(),requests=[];
 const trace=buildBlueprintEvidenceTrace({blueprint:f.f.blueprint,semantic:null,sources:f.sources,composition:null,authorTelemetry:{attempts:[]}});
 let tampered=false;
 const client=createBlueprintEvidenceTransport({endpoint,token,fetchImpl:async(_url,init)=>{
  requests.push(JSON.parse(init.body));
  const saved=structuredClone(trace);if(tampered)saved.blueprint.revision=999;
  return json({traces:[saved]});
 }});
 assert.equal((await client.recover({blueprint_id:trace.blueprint_id})).length,1);
 tampered=true;await assert.rejects(()=>client.recover({blueprint_id:trace.blueprint_id}),/HASH_MISMATCH/);
 assert.ok(requests.every(body=>body.task==='BLUEPRINT_TRACE_READ'));
});

test('a lost Session poll can leave a complete durable result readable by the same ID',async()=>{
 const {f,sources:input,envelope}=sessionFixture(),stored=new Map(),jobs=[];let failRead=true;
 const remote=body=>{
  if(body.task!=='EVIDENCE_READ'){
   jobs.push(body);stored.set(body.request_id,{http_status:200,body:{output:f.proposal}});
   return json({request_id:body.request_id},202);
  }
  if(failRead){failRead=false;throw new TypeError('fetch failed');}
  return json(stored.get(body.request_id));
 };
 const driver=createSessionGraphDrivers({endpoint,token,sleep:async()=>{},fetchImpl:async(_url,init)=>remote(JSON.parse(init.body))});
 const result=await quiet(()=>runShadowPipeline({sources:input,drivers:{blueprintRunner:async()=>envelope,sessionAuthor:driver.sessionAuthor}}));
 assert.equal(result.status,'SESSION_AUTHORING_FAILED');assert.equal(jobs.length,1);
 const recovered=await remote({task:'EVIDENCE_READ',request_id:jobs[0].request_id,part:'result'}).json();
 assert.equal(recovered.http_status,200);assert.deepEqual(recovered.body.output,f.proposal);assert.equal(jobs.length,1);
});

test('Blueprint without local persistence retains successful durable result',async()=>{
 const input=JSON.parse(readFileSync(new URL('../shadow/project-blueprint-v1/fixtures/PB-010.json',import.meta.url))).input;
 const originalRun=process.env.MULTIPLAN_SHADOW_RUN;
 process.env.MULTIPLAN_SHADOW_RUN='1';
 try{
  let savedKnown=false;const calls=[];
  const attempt=()=>callProvider('GENERATE',input,{endpoint,token,durableEvidence:true,
   sleep:async()=>{},fetchImpl:async(_url,init)=>{
    const b=JSON.parse(init.body);calls.push(b);
    if(b.task!=='EVIDENCE_READ')return json({request_id:b.request_id},202);
    if(b.part==='result'){savedKnown=true;return json({http_status:200,body:{output:{synthetic:'already complete'}}});}
    throw new TypeError('auxiliary fetch failed');
   }});
  const src={constraints:input.constraints,curriculum:input.curriculum,methodology:input.methodology};
  const result=await quiet(()=>runShadowPipeline({sources:src,drivers:{blueprintRunner:async()=>{
   const recovered=await attempt();assert.deepEqual(recovered.output,{synthetic:'already complete'});throw Error('TEST_STOP_AFTER_PROVIDER_SUCCESS');
  }}}));
  assert.equal(result.status,'BLUEPRINT_STAGE_FAILED');
  assert.ok(!result.stages.some(row=>row.stage==='SESSION_AUTHORING'));
  assert.equal(savedKnown,true);assert.deepEqual(calls.map(row=>row.part||row.task),['GENERATE','result']);
  assert.equal(result.errors.at(-1).message,'TEST_STOP_AFTER_PROVIDER_SUCCESS');
 }finally{if(originalRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=originalRun;}
});

for(const status of [400,429,500,502,503,504])test('composition durable status '+status+' preserves code and IDs without replay',async()=>{
 const h=compositionHarness(body=>body.task==='PROJECT_COMPOSITION'?json({status:'ACCEPTED',request_id:body.request_id},202):json({http_status:502,body:{code:'PROVIDER_ERROR',provider_status:status,message:'PRIVATE_PROMPT',provider_message:token}}));
 const r=await h.run(),e=r.errors[0];assert.equal(r.status,'PROJECT_COMPOSITION_STAGE_FAILED');
 assert.equal(e.provider_status,status);assert.equal(e.durable_http_status,502);assert.equal(e.http_status,200);
 assert.equal(e.request_id,h.calls[0].request_id);assert.equal(e.original_code,'PROVIDER_ERROR');
 assert.equal(e.phase,'EVIDENCE_READ');assert.equal(e.error_kind,'DURABLE_PROVIDER');
 assert.equal(h.calls.length,2);assert.equal(h.blueprintCalls,0);
 assert.ok(!JSON.stringify(r).includes('PRIVATE_PROMPT'));assert.ok(!JSON.stringify(r).includes(token));
});
for(const mode of ['initial','poll','poll_http','poll_parse','invalid_result','acceptance','timeout'])test('composition classifies '+mode+' without retry',async()=>{
 const h=compositionHarness(body=>{
  if(body.task==='PROJECT_COMPOSITION'){
   if(mode==='initial')throw new TypeError('PRIVATE_PROMPT '+token);
   return json({status:'ACCEPTED',request_id:mode==='acceptance'?'wrong':body.request_id},202);
  }
  if(mode==='poll')throw new TypeError('PRIVATE_PROMPT');
  if(mode==='poll_http')return json({code:'SHADOW_PROVIDER_ERROR',message:token},503);
  if(mode==='poll_parse')return new Response('PRIVATE_PROMPT',{status:200});
  if(mode==='timeout')return json({status:'PENDING'},202);
  return json({});
 });
 const r=await h.run(),e=r.errors[0];assert.equal(r.status,'PROJECT_COMPOSITION_STAGE_FAILED');
 const expected={initial:'TRANSPORT',poll:'TRANSPORT',poll_http:'POLLING',poll_parse:'PARSING',invalid_result:'PROTOCOL',acceptance:'PROTOCOL',timeout:'POLLING'};
 assert.equal(e.error_kind,expected[mode]);assert.equal(e.request_id,h.calls[0].request_id);
 assert.equal(h.calls.filter(x=>x.task==='PROJECT_COMPOSITION').length,1);assert.equal(h.blueprintCalls,0);
 assert.ok(!JSON.stringify(r).includes('PRIVATE_PROMPT'));assert.ok(!JSON.stringify(r).includes(token));
});
test('composition rejects unsafe remote metadata rather than exposing arbitrary codes or IDs',async()=>{
 const h=compositionHarness(()=>json({code:'SECRET_SENTINEL',provider_status:'503',request_id:'SECRET_SENTINEL',message:'SECRET_SENTINEL'},400));
 const r=await h.run(),e=r.errors[0];assert.equal(e.code,'PROJECT_COMPOSITION_PROVIDER_ERROR');
 assert.equal(e.provider_status,undefined);assert.equal(e.http_status,400);assert.equal(e.error_kind,'HTTP_UPSTREAM');
 assert.equal(e.request_id,h.calls[0].request_id);assert.ok(!JSON.stringify(r).includes('SECRET_SENTINEL'));
});

for(const phase of ['INITIAL_REQUEST','EVIDENCE_READ'])test('composition preserves safe nested transport cause in '+phase,async()=>{
 const h=compositionHarness(body=>{
  if(phase==='EVIDENCE_READ'&&body.task==='PROJECT_COMPOSITION')return json({status:'ACCEPTED',request_id:body.request_id},202);
  const e=new TypeError('PRIVATE_SECRET');e.cause={code:'UND_ERR_CONNECT_TIMEOUT',message:'PRIVATE_SECRET'};throw e;
 });
 const r=await h.run(),e=r.errors[0];assert.equal(e.phase,phase);assert.equal(e.cause_code,'UND_ERR_CONNECT_TIMEOUT');
 assert.equal(e.error_name,'TypeError');assert.equal(e.http_status,undefined);assert.equal(e.code,'PROJECT_COMPOSITION_TRANSPORT_ERROR');
 assert.ok(!JSON.stringify(r).includes('PRIVATE_SECRET'));
});
