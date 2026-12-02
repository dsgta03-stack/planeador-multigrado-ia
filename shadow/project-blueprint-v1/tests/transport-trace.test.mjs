import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createTransportTrace} from '../transport-trace.mjs';

const providerUrl=new URL('../provider.mjs',import.meta.url);
const current=readFileSync(providerUrl,'utf8');
const previous=execFileSync('git',['show','HEAD:shadow/project-blueprint-v1/provider.mjs'],{encoding:'utf8'});
const data=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
// Both versions use the same deterministic limiter, clock and UUID factory.
// Real provider code, schemas and request construction are otherwise unchanged.
async function load(source){
 source=source.replace(/from '([^']+)'/g,(match,path)=>{
  if(path==='./local-evidence.mjs')return `from '${data("export function saveLocalEvidence(directory,id,part,value){if(directory)globalThis.__savedEvidence.push({directory,id,part,value:part==='request'?{...value,timestamp:new Date(Date.now()).toISOString()}:value});}")}'`;
  if(path==='./request-limiter.mjs')return `from '${data('export const limitShadowRequest=operation=>operation(Date.now());')}'`;
  if(path==='node:crypto')return `from '${data("export const randomUUID=()=> '00000000-0000-4000-8000-'+String(++globalThis.__transportTraceTestUuid).padStart(12,'0');")}'`;
  return path.startsWith('.')?`from '${new URL(path,providerUrl).href}'`:match;
 });
 return (await import(data(source))).callProvider;
}
const before=await load(previous),after=await load(current);
test('all fetch argument expressions and timeout values remain textually identical',()=>{
 const calls=source=>source.match(/fetchImpl\(endpoint,\{[^\n]+\}\);/g);
 assert.equal(calls(previous).length,3);
 assert.deepEqual(calls(current),calls(previous));
});
const fixture=JSON.parse(readFileSync(new URL('../fixtures/PB-010.json',import.meta.url))).input;
const correlation='11111111-1111-4111-8111-111111111111';
const composition='22222222-2222-4222-8222-222222222222';
const token='PRIVATE_TOKEN_DO_NOT_LOG';
function network(name='TypeError',code='UND_ERR_CONNECT_TIMEOUT'){
 const error=new Error('PRIVATE_MESSAGE https://private.invalid/?token='+token);
 error.name=name;
 error.cause={name:'ConnectTimeoutError',code,errno:-60,message:token,stack:token};
 return error;
}
async function run(callProvider,scenario,throwLogger=false,evidenceDirectory='test-evidence'){
 const original={error:console.error,now:Date.now,timeout:AbortSignal.timeout,run:process.env.MULTIPLAN_SHADOW_RUN,mode:process.env.NODE_ENV};
 const logs=[],requests=[],waits=[],timeouts=[];let clock=1700000000000,initials=0,polls=0,lastId;
 globalThis.__transportTraceTestUuid=0;globalThis.__savedEvidence=[];
 try{
  Date.now=()=>clock;
  AbortSignal.timeout=ms=>{timeouts.push(ms);return new AbortController().signal;};
  process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
  console.error=(marker,row)=>{if(throwLogger)throw Error('broken logger');logs.push({marker,...JSON.parse(row)});};
  const response=(status,body,badJson=false)=>({status,ok:status>=200&&status<300,json:async()=>{
   if(badJson)throw new SyntaxError('PRIVATE_JSON '+token);return body;
  }});
  const options={evidenceDirectory,endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token,identity:'PRIVATE_IDENTITY',
   durableEvidence:scenario!=='direct_ok'&&scenario!=='http401',traceContext:{correlation_id:correlation,revision:1},
   projectComposition:{composition_id:composition,final_outcome:{name:'Fixture',purpose:'Fixture',description:'Fixture'}},
   sleep:async ms=>{waits.push(ms);clock+=ms;},fetchImpl:async(url,init)=>{
    const b=JSON.parse(init.body);requests.push({url,method:init.method,headers:init.headers,body:b,signal_is_abort:init.signal instanceof AbortSignal});
    if(b.task!=='EVIDENCE_READ'){
     initials++;lastId=b.request_id;
     if(scenario==='initial_connection')throw network();
     if(scenario==='initial_tls')throw network('TypeError','UNABLE_TO_VERIFY_LEAF_SIGNATURE');
     if(scenario==='initial_timeout')throw network('TimeoutError');
     if(scenario==='initial_json')return response(200,null,true);
     if(scenario==='direct_ok')return response(200,{output:{ok:true},usage:{totalTokenCount:1}});
     if(scenario==='http401')return response(401,{code:'SHADOW_AUTH_REQUIRED'});
     return response(202,{status:'ACCEPTED',request_id:lastId});
    }
    if(b.part==='result'){
     polls++;
     if(scenario==='poll_connection')throw network();
     if(scenario==='poll_timeout')throw network('TimeoutError');
     if(scenario==='poll_json')return response(200,null,true);
     if(scenario==='poll_http')return response(503,{});
     if(scenario==='pending_then_ok'&&polls===1)return response(202,{status:'PENDING'});
     const failure=scenario==='durable400'||(scenario==='durable503_then_ok'&&initials===1);
     return response(200,failure?{http_status:502,body:{code:'PROVIDER_ERROR',provider_status:scenario==='durable400'?400:503}}:{http_status:200,body:{output:{ok:true},usage:{totalTokenCount:1}}});
    }
    if(scenario===b.part+'_connection')throw network();
    return response(200,{},scenario===b.part+'_json');
   }};
  let value,error;
  try{value=await callProvider('GENERATE',structuredClone(fixture),options);}
  catch(e){error={name:e.name,message:e.message,code:e.code,cause:e.cause,telemetry:e.telemetry};}
  return {value,error,requests,waits,timeouts,logs,uuid_count:globalThis.__transportTraceTestUuid,savedEvidence:structuredClone(globalThis.__savedEvidence)};
 }finally{
  console.error=original.error;Date.now=original.now;AbortSignal.timeout=original.timeout;
  for(const [key,value] of [['MULTIPLAN_SHADOW_RUN',original.run],['NODE_ENV',original.mode]])if(value===undefined)delete process.env[key];else process.env[key]=value;
  delete globalThis.__transportTraceTestUuid;delete globalThis.__savedEvidence;
 }
}
for(const scenario of ['initial_connection','initial_tls','initial_timeout','initial_json','poll_json','poll_http','received_connection','parsed_connection','received_json','parsed_json','direct_ok','http401','durable400','durable503_then_ok','pending_then_ok']){
 test(`transport trace preserves pre-change behavior: ${scenario}`,async()=>{
  const baseline=await run(before,scenario),observed=await run(after,scenario);
  const {logs:baselineLogs,...baselineBehavior}=baseline;
  const {logs,...behavior}=observed;
  assert.deepEqual(behavior,baselineBehavior);
  assert.ok(logs.length>0);
  const text=JSON.stringify(logs);
  for(const forbidden of [token,'PRIVATE_MESSAGE','PRIVATE_JSON','PRIVATE_IDENTITY','https://','headers','body','stack'])assert.equal(text.includes(forbidden),false);
  assert.ok(logs.every(row=>row.marker==='[BLUEPRINT_TRANSPORT_TRACE]'&&row.correlation_id===correlation&&row.composition_id===composition&&row.revision===1));
  const error=logs.find(row=>row.event==='ERROR');
  if(scenario.startsWith('initial_'))assert.equal(error.phase,'INITIAL_REQUEST');
  if(scenario.startsWith('poll_')){assert.equal(error.phase,'EVIDENCE_READ');assert.equal(error.evidence_part,'result');assert.equal(error.poll_index,0);}
  if(scenario.endsWith('_connection')||scenario.endsWith('_timeout'))assert.equal(error.http_status,null);
  if(scenario.endsWith('_json')){assert.equal(error.step,'RESPONSE_JSON');assert.equal(error.http_status,200);}
  if(scenario.endsWith('_timeout'))assert.equal(error.error_name,'TimeoutError');
  if(scenario==='initial_connection'){assert.equal(error.cause_code,'UND_ERR_CONNECT_TIMEOUT');assert.equal(error.cause_name,'ConnectTimeoutError');assert.equal(error.cause_errno,-60);assert.equal(observed.requests.length,1);}
  for(const part of ['received','parsed'])if(scenario.startsWith(part+'_')){
   assert.equal(error.evidence_part,part);
   const finalIndex=logs.findIndex(row=>row.event==='FINAL_RESULT'&&row.durable_http_status===200);
   const auxIndex=logs.findIndex(row=>row.event==='START'&&row.evidence_part===part);
   assert.ok(finalIndex>=0&&finalIndex<auxIndex);
   assert.equal(observed.error.code,'PROVIDER_UNAVAILABLE');
  }
  if(scenario==='durable400')assert.ok(logs.some(row=>row.event==='FINAL_RESULT'&&row.http_status===200&&row.durable_http_status===502&&row.provider_status===400));
  if(scenario==='durable503_then_ok')assert.equal(observed.value.telemetry.attempts.length,2);
 });
}
test('logger failures preserve success, transport errors and HTTP retries',async()=>{
 for(const scenario of ['direct_ok','initial_connection','received_connection','durable503_then_ok']){
  const baseline=await run(before,scenario),observed=await run(after,scenario,true);
  delete baseline.logs;delete observed.logs;assert.deepEqual(observed,baseline);
 }
});
test('unsafe exception fields and correlation values are redacted',()=>{
 const logs=[],original=console.error;
 try{
  console.error=(marker,text)=>logs.push(JSON.parse(text));
  const trace=createTransportTrace({task:token,request_id:token,correlation_id:token,composition_id:token,revision:token});
  trace.start();trace.error({name:token,cause:{name:token,code:token,errno:token}});
  assert.equal(JSON.stringify(logs).includes(token),false);
  assert.equal(logs[1].cause_code,'REDACTED');
 }finally{console.error=original;}
});

// In-memory persistence sink verifies unchanged saveLocalEvidence calls and values.
for(const directory of [null,''])test('disabled persistence skips auxiliary reads: '+String(directory),async()=>{
 const r=await run(after,'pending_then_ok',false,directory);
 assert.equal(r.error,undefined);assert.deepEqual(r.value.output,{ok:true});
 assert.deepEqual(r.requests.map(x=>x.body.part||x.body.task),['GENERATE','result','result']);
 assert.deepEqual(r.savedEvidence,[]);
});
test('enabled persistence retains all evidence parts and contents',async()=>{
 const r=await run(after,'pending_then_ok');assert.equal(r.error,undefined);
 assert.deepEqual(r.requests.map(x=>x.body.part||x.body.task),['GENERATE','result','result','received','parsed']);
 assert.deepEqual(r.savedEvidence.map(x=>x.part),['request','result','received','parsed']);
 assert.ok(r.savedEvidence.every(x=>x.directory==='test-evidence'&&x.id===r.requests[0].body.request_id));
 assert.equal(r.savedEvidence[1].value.http_status,200);
 assert.deepEqual(r.savedEvidence.slice(2).map(x=>x.value),[{},{}]);
});
test('disabled persistence preserves failed durable result error',async()=>{
 const a=await run(before,'durable400'),b=await run(after,'durable400',false,null);
 assert.deepEqual(b.error,a.error);assert.equal(b.value,undefined);
 assert.deepEqual(b.requests.map(x=>x.body.part||x.body.task),['GENERATE','result']);
});
