import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {executableSource} from '../../session-graph-v1/tests/pedagogical-fixture.mjs';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {SESSION_DEPENDENCY_POLICY} from '../../session-graph-v1/session-dependencies.mjs';
import {createSessionTransportTrace} from '../session-transport-trace.mjs';
import {PLANNED_WORKED_EVIDENCE_INSTRUCTION,PLANNED_SEQUENCE_INSTRUCTION} from '../../session-graph-v1/authoring.mjs';

// Intentional authoring-prompt edits are accounted for here, then
// excluded from the older HEAD transport baseline. No other arguments, calls,
// signals, waits, outputs or exceptions are excluded from equivalence checks.
function transportWithApprovedPromptDelta(behavior){
 const copy=structuredClone(behavior);
 for(const call of copy.calls){
  if(!['GENERATE','REPAIR'].includes(call.body.task))continue;
  assert.equal(call.body.prompt.planned_worked_evidence_instruction,PLANNED_WORKED_EVIDENCE_INSTRUCTION);
  assert.equal(call.body.prompt.planned_sequence_instruction,PLANNED_SEQUENCE_INSTRUCTION);
  delete call.body.prompt.planned_worked_evidence_instruction;
  delete call.body.prompt.planned_sequence_instruction;
  for(const row of call.body.prompt.worked_pda_policy)row.rule=row.rule.replace('Procura como máximo un WORKED auténtico por PDA. ','');
  const policy=call.body.prompt.dependency_policy;
  if(policy.rule===SESSION_DEPENDENCY_POLICY){
   for(const row of policy.sessions)assert.ok(Array.isArray(row.allowed_preparation_sessions));
   call.body.system=call.body.system.replace('conserva sólo dependencias verificables del Blueprint',
    'cada input_ref es un input_artifact_id autorizado para esa sesión o un activity_key anterior de esa misma sesión; nunca enlaces activity_key entre sesiones');
  }else assert.match(policy.rule,/esa sesión/i);
  call.body.prompt.dependency_policy=policy.sessions.map(({session_number,allowed_session_input_refs})=>({session_number,allowed_session_input_refs}));
 }
 return copy;
}

const providerUrl=new URL('../session-provider.mjs',import.meta.url);
const current=readFileSync(providerUrl,'utf8');
const previous=execFileSync('git',['show','d525391:shadow/pipeline-v1/session-provider.mjs'],{encoding:'utf8'});
const data=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
async function load(source){
 source=source.replace(/from '([^']+)'/g,(match,path)=>{
  if(path==='node:crypto')return `from '${data("export const randomUUID=()=> '00000000-0000-4000-8000-'+String(++globalThis.__sessionTransportUuid).padStart(12,'0');")}'`;
  return path.startsWith('.')?`from '${new URL(path,providerUrl).href}'`:match;
 });
 return (await import(data(source))).createSessionGraphDrivers;
}
const before=await load(previous),after=await load(current);
const fixture=executableSource();
const blueprintId='cf3cc84d-9d6b-41d7-91a8-660d5ee4d0b7';
fixture.blueprint.blueprint_id=blueprintId;
const bound=hash(fixture.blueprint);
fixture.approval={...fixture.approval,blueprint_hash:bound,evaluated_blueprint_hash:bound,approved_blueprint_hash:bound};
const token='PRIVATE_TRANSPORT_CREDENTIAL_'.repeat(3);
function network(name='TypeError'){
 const error=new Error('PRIVATE_MESSAGE '+token);error.name=name;
 error.cause={name:'ConnectTimeoutError',code:'UND_ERR_CONNECT_TIMEOUT',errno:-60,message:token};
 return error;
}
async function run(factory,scenario,brokenLogger=false){
 const original={error:console.error,now:Date.now,timeout:AbortSignal.timeout};
 const calls=[],waits=[],timeouts=[],traces=[],retryLogs=[];let clock=1700000000000,jobs=0,polls=0;
 globalThis.__sessionTransportUuid=0;
 const f=structuredClone(fixture);
 try{
  Date.now=()=>clock;
  AbortSignal.timeout=ms=>{timeouts.push(ms);return new AbortController().signal;};
  console.error=(marker,value)=>{
   if(marker==='[SESSION_TRANSPORT_TRACE]'){
    if(brokenLogger)throw Error('broken diagnostic sink');
    traces.push({marker,...JSON.parse(value)});
   }else retryLogs.push([marker,value]);
  };
  const response=(status,body,invalidJson=false)=>({status,ok:status>=200&&status<300,json:async()=>{
   if(invalidJson)throw new SyntaxError('PRIVATE_JSON '+token);return body;
  }});
  const drivers=factory({endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token,
   durableEvidence:scenario!=='direct_success',maxPolls:2,sleep:async ms=>{waits.push(ms);clock+=ms;},
   fetchImpl:async(url,init)=>{
    const body=JSON.parse(init.body);
    calls.push({url,method:init.method,headers:init.headers,body,signal_type:init.signal.constructor.name,signal_aborted:init.signal.aborted});
    if(body.task!=='EVIDENCE_READ'){
     jobs++;
     if(scenario==='initial_connection'||(scenario==='retry_initial_connection'&&jobs===2))throw network();
     if(scenario==='initial_timeout')throw network('TimeoutError');
     if(scenario==='initial_json')return response(200,null,true);
     if(scenario==='initial400')return response(400,{code:'PROVIDER_ERROR',provider_status:400});
     if(scenario==='request_mismatch')return response(202,{request_id:'wrong'});
     if(scenario==='direct_success')return response(200,{output:f.proposal});
     return response(202,{request_id:body.request_id});
    }
    polls++;
    if(scenario==='poll_connection'||(scenario==='retry_poll_connection'&&jobs===2))throw network();
    if(scenario==='poll_timeout')throw network('TimeoutError');
    if(scenario==='poll_json')return response(200,null,true);
    if(scenario==='poll_http503')return response(503,{code:'PROVIDER_ERROR',provider_status:503});
    if(scenario==='pending')return response(202,{status:'PENDING'});
    if(scenario==='pending_then_success'&&polls===1)return response(202,{status:'PENDING'});
    if((scenario.startsWith('retry_')&&jobs===1)||scenario==='exhausted503')return response(200,{http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503,provider_message:'high demand'}});
    if(scenario==='durable400')return response(200,{http_status:502,body:{code:'PROVIDER_ERROR',provider_status:400}});
    return response(200,{http_status:200,body:{output:f.proposal}});
   }});
  let value,error;
  try{value=await drivers.sessionAuthor({sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},blueprint:f.blueprint,approval:f.approval});}
  catch(e){error={name:e.name,message:e.message,code:e.code,cause:e.cause,provider_status:e.provider_status,provider_error_status:e.provider_error_status};}
  return {value,error,calls,waits,timeouts,retryLogs,traces,uuid_count:globalThis.__sessionTransportUuid,diagnostics:drivers.diagnostics()};
 }finally{console.error=original.error;Date.now=original.now;AbortSignal.timeout=original.timeout;delete globalThis.__sessionTransportUuid;}
}
test('fetch arguments and timeout expressions are unchanged',()=>{
 const calls=source=>source.match(/fetchImpl\(endpoint,\{[^\n]+\}\);/g);
 assert.equal(calls(previous).length,2);assert.deepEqual(calls(current),calls(previous));
});
const scenarios=['retry_initial_connection','retry_success','exhausted503','initial_connection','initial_timeout','initial_json','poll_json','initial400','poll_http503','durable400','request_mismatch','pending','pending_then_success','direct_success','durable_success'];
for(const scenario of scenarios)test(`Session transport equivalence: ${scenario}`,async()=>{
 const baseline=await run(before,scenario),observed=await run(after,scenario);
 const {traces:oldTraces,...oldBehavior}=baseline,{traces,...behavior}=observed;
 assert.deepEqual(transportWithApprovedPromptDelta(behavior),transportWithApprovedPromptDelta(oldBehavior));
 assert.ok(traces.length>0);
 assert.ok(traces.every(row=>row.correlation_id===blueprintId&&row.logical_call===1));
 const text=JSON.stringify(traces);
 for(const forbidden of [token,'PRIVATE_MESSAGE','PRIVATE_JSON','authorization','headers','example.invalid'])assert.equal(text.includes(forbidden),false);
 if(scenario==='retry_initial_connection'||scenario==='retry_poll_connection'){
  const starts=traces.filter(row=>row.event==='START'&&row.phase==='INITIAL_REQUEST');
  assert.deepEqual(starts.map(row=>row.attempt),[1,2]);
  assert.notEqual(starts[0].request_id,starts[1].request_id);
  assert.ok(starts.every(row=>/^sessiongraph-generate-/.test(row.request_id)));
  assert.ok(traces.some(row=>row.attempt===1&&row.event==='FINAL_RESULT'&&row.provider_status===503&&row.durable_http_status===502&&row.http_status===200));
  const failure=traces.find(row=>row.event==='ERROR');
  assert.equal(failure.attempt,2);assert.equal(failure.request_id,starts[1].request_id);
  assert.equal(failure.phase,scenario==='retry_initial_connection'?'INITIAL_REQUEST':'EVIDENCE_READ');
  assert.equal(failure.http_status,null);assert.equal(failure.cause_code,'UND_ERR_CONNECT_TIMEOUT');
  assert.equal(failure.cause_errno,-60);
 }
 if(scenario.endsWith('_json')){const failure=traces.find(row=>row.event==='ERROR');assert.equal(failure.step,'RESPONSE_JSON');assert.equal(failure.http_status,200);}
 if(scenario.endsWith('_timeout'))assert.equal(traces.find(row=>row.event==='ERROR').error_name,'TimeoutError');
});
test('diagnostic sink failures preserve success, retries and original exceptions',async()=>{
 for(const scenario of ['durable_success','retry_success','retry_initial_connection','durable400']){
  const baseline=await run(before,scenario),observed=await run(after,scenario,true);
  delete baseline.traces;delete observed.traces;assert.deepEqual(transportWithApprovedPromptDelta(observed),transportWithApprovedPromptDelta(baseline));
 }
});
test('unknown error names, codes and identifiers are redacted',()=>{
 const original=console.error,logs=[];
 try{
  console.error=(marker,text)=>logs.push(JSON.parse(text));
  const trace=createSessionTransportTrace({task:token,request_id:token,blueprint_id:token});
  trace.start();trace.error({name:token,cause:{name:token,code:token,errno:token}});
  assert.equal(JSON.stringify(logs).includes(token),false);
  assert.equal(logs[1].cause_code,'REDACTED');
 }finally{console.error=original;}
});

test('diagnostic sink failure does not change bounded polling recovery exhaustion',async()=>{
 const normal=await run(after,'retry_poll_connection'),broken=await run(after,'retry_poll_connection',true);
 delete normal.traces;delete broken.traces;assert.deepEqual(broken,normal);
 assert.equal(normal.uuid_count,2);assert.equal(normal.calls.filter(x=>x.body.task!=='EVIDENCE_READ').length,2);
});
