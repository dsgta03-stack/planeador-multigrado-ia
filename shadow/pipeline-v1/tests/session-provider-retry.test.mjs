import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionGraphDrivers,SESSION_PROVIDER_MODEL} from '../session-provider.mjs';
import {executableSource} from '../../session-graph-v1/tests/pedagogical-fixture.mjs';

const endpoint='https://example.invalid/functions/v1/plan-project-blueprint-v1-shadow';
const token='private-token-'.repeat(5);
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
const temporary=(body={})=>({http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503,provider_message:'high demand',...body}});

function harness(results,{overrideFetch,maxPolls=3,throwRetryLogger=false}={}){
 const f=executableSource(),jobs=[],polls=[],events=[],logs=[];
 const success={http_status:200,body:{provider:'google',output:f.proposal,finish_reason:'STOP'}};
 const ctx={sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},blueprint:f.blueprint,approval:f.approval};
 const fetchImpl=async(_url,init)=>{
  const body=JSON.parse(init.body);
  if(overrideFetch)return overrideFetch(body,{jobs,polls,success,json});
  if(body.task==='EVIDENCE_READ'){
   polls.push(body);events.push({type:'poll',request_id:body.request_id});
   assert.equal(body.request_id,jobs.at(-1).request_id);
   return json(results[jobs.length-1]??success);
  }
  jobs.push(body);events.push({type:'start',request_id:body.request_id});
  return json({status:'ACCEPTED',request_id:body.request_id},202);
 };
 const drivers=createSessionGraphDrivers({endpoint,token,fetchImpl,maxPolls,sleep:async ms=>{events.push({type:'sleep',ms});}});
 const invoke=async(method='sessionAuthor',extra={})=>{
  // Retry assertions remain scoped to the pre-existing retry marker.
  const old=console.error;console.error=(...args)=>{if(throwRetryLogger&&args[0]==='[SESSION_PROVIDER_RETRY]')throw Error('logger failed');if(args[0]!=='[SESSION_TRANSPORT_TRACE]')logs.push(args);};
  try{return await drivers[method]({...ctx,...extra});}finally{console.error=old;}
 };
 return {f,ctx,success,jobs,polls,events,logs,drivers,invoke};
}

test('durable 503 waits 8200 ms then succeeds with same request contents/model and fresh ID',async()=>{
 const h=harness([temporary()]);
 const result=await h.invoke();
 assert.equal(h.jobs.length,2);assert.equal(h.polls.length,2);
 assert.equal(result.provider.request_id,h.jobs[1].request_id);
 assert.notEqual(h.jobs[0].request_id,h.jobs[1].request_id);
 assert.ok(h.jobs.every(job=>job.model==='gemini-3.5-flash-lite'&&job.model===SESSION_PROVIDER_MODEL));
 const withoutId=({request_id,...rest})=>rest;
 assert.deepEqual(withoutId(h.jobs[0]),withoutId(h.jobs[1]));
 assert.deepEqual(h.events.map(e=>e.type),['start','sleep','poll','sleep','start','sleep','poll']);
 assert.deepEqual(h.events.filter(e=>e.type==='sleep').map(e=>e.ms),[3000,8200,3000]);
 assert.deepEqual(h.logs,[['[SESSION_PROVIDER_RETRY]',{task:'GENERATE',attempt:2,reason:'PROVIDER_503',provider_status:503}]]);
 assert.ok(!JSON.stringify(h.logs).includes(token));
 assert.equal(h.drivers.diagnostics().logical_calls,1);
});

test('second durable 503 propagates final provider error with no third attempt',async()=>{
 const h=harness([temporary(),temporary({provider_message:'final temporary failure'})]);
 await assert.rejects(()=>h.invoke(),e=>e.code==='PROVIDER_ERROR'&&e.provider_status===503&&e.message==='final temporary failure');
 assert.equal(h.jobs.length,2);assert.equal(h.logs.length,1);
 assert.equal(h.events.filter(e=>e.type==='sleep'&&e.ms===8200).length,1);
});

for(const [body,reason] of [
 [{provider_status:502,provider_error_status:'UNAVAILABLE',provider_message:'unavailable'},'PROVIDER_UNAVAILABLE'],
 [{provider_status:502,provider_message:'This model is currently experiencing HIGH DEMAND.'},'PROVIDER_HIGH_DEMAND'],
])test(`durable transient signal ${reason} triggers exactly one retry`,async()=>{
 const h=harness([temporary(body)]);await h.invoke();
 assert.equal(h.jobs.length,2);assert.equal(h.logs[0][1].reason,reason);
});

for(const [code,status,message] of [
 ['PROVIDER_ERROR',400,'invalid schema'],
 ['PROVIDER_ERROR',400,'high demand'],
 ['PROVIDER_ERROR',429,'high demand'],
 ['PROVIDER_OUTPUT_INVALID_JSON',503,'high demand'],
 ['PROVIDER_INVALID_JSON',503,'high demand'],
 ['SESSION_PROVIDER_ERROR',503,'high demand'],
 ['PROVIDER_ERROR',500,'internal error'],
])test(`no retry for ${code}/${status}/${message}`,async()=>{
 const h=harness([{http_status:502,body:{code,provider_status:status,provider_message:message}}]);
 await assert.rejects(()=>h.invoke(),e=>e.code===code&&e.provider_status===status);
 assert.equal(h.jobs.length,1);assert.deepEqual(h.logs,[]);
});

test('top-level HTTP 400 and poll HTTP 503 are not final durable provider results',async()=>{
 for(const pollFailure of [false,true]){
  let calls=0;
  const h=harness([],{overrideFetch:body=>{
   calls++;
   if(pollFailure&&body.task!=='EVIDENCE_READ')return json({request_id:body.request_id},202);
   return json({code:'PROVIDER_ERROR',provider_status:pollFailure?503:400,provider_message:'high demand'},pollFailure?503:400);
  }});
  await assert.rejects(()=>h.invoke());assert.equal(calls,pollFailure?2:1);assert.deepEqual(h.logs,[]);
 }
});

test('network exception containing high demand and malformed JSON never replay the job',async()=>{
 for(const malformed of [false,true]){
  let calls=0;
  const h=harness([],{overrideFetch:()=>{calls++;if(malformed)return new Response('invalid JSON',{status:503});throw new TypeError('high demand network error');}});
  await assert.rejects(()=>h.invoke(),malformed?SyntaxError:TypeError);
  assert.equal(calls,1);assert.deepEqual(h.logs,[]);
 }
});

test('durable request ID validation and pending timeout do not trigger retry',async()=>{
 for(const mismatch of [false,true]){
  let starts=0;
  const h=harness([],{maxPolls:1,overrideFetch:body=>{
   if(body.task==='EVIDENCE_READ')return json({status:'PENDING'},202);
   starts++;return json({request_id:mismatch?'wrong-id':body.request_id},202);
  }});
  await assert.rejects(()=>h.invoke(),mismatch?/SESSION_PROVIDER_DURABLE_REQUEST_ID_MISMATCH/:/SESSION_PROVIDER_DURABLE_RESULT_PENDING/);
  assert.equal(starts,1);assert.deepEqual(h.logs,[]);
 }
});

test('invalid successful output and LTG authority failures are outside retry boundary',async()=>{
 for(const ltgFailure of [false,true]){
  const h=harness([]);
  const bad=ltgFailure?structuredClone(h.f.proposal):null;
  if(ltgFailure)bad.sessions[0].ltg_decisions=[{row_id:'unknown'}];
  // Modify only the mock result; production proposal validation remains real.
  h.success.body=ltgFailure?{output:bad}:{provider_message:'high demand'};
  await assert.rejects(()=>h.invoke(),ltgFailure?/SESSION_PROVIDER_LTG_AUTHORITY/:e=>e.code==='SESSION_PROVIDER_ERROR');
  assert.equal(h.jobs.length,1);
  assert.ok(!h.logs.some(([marker])=>marker==='[SESSION_PROVIDER_RETRY]'));
 }
});

test('local REPAIR validator failure is never retried',async()=>{
 const h=harness([]),proposal=structuredClone(h.f.proposal);
 proposal.sessions[0].activities[0].execution.grouping='';
 h.success.body={output:{status:'PROPOSAL',reason:'fixture',proposal}};
 await assert.rejects(()=>h.invoke('sessionRepair',{previous_proposal:h.f.proposal,compile_error:{message:'local diagnostic target'}}));
 assert.equal(h.jobs.length,1);assert.ok(!h.logs.some(([marker])=>marker==='[SESSION_PROVIDER_RETRY]'));
});

test('semantic FAIL in a successful REVIEW response is returned without retry',async()=>{
 const h=harness([]),semantic={input_hash:'review-hash',findings:[{rule_id:'SGS-001',status:'FAIL',observed:'high demand is not provider evidence'}]};
 h.success.body={output:semantic};
 const old=console.error;console.error=(...args)=>{if(args[0]!=='[SESSION_TRANSPORT_TRACE]')h.logs.push(args);};
 let result;
 try{result=await h.drivers.sessionReview({input:{...h.ctx.sources,blueprint:h.ctx.blueprint,graph:{}},request:{input_hash:'review-hash'}});}finally{console.error=old;}
 assert.deepEqual(result.semantic,semantic);assert.equal(h.jobs.length,1);assert.deepEqual(h.logs,[]);
});

test('throwing retry logger preserves successful retry, delay, model and fresh ID',async()=>{
 const h=harness([temporary()],{throwRetryLogger:true});const r=await h.invoke();
 assert.equal(h.jobs.length,2);assert.notEqual(h.jobs[0].request_id,h.jobs[1].request_id);
 assert.equal(r.provider.request_id,h.jobs[1].request_id);
 assert.ok(h.jobs.every(x=>x.model===SESSION_PROVIDER_MODEL));
 assert.deepEqual(h.events.filter(x=>x.type==='sleep').map(x=>x.ms),[3000,8200,3000]);
});
test('throwing retry logger preserves final provider error without third attempt',async()=>{
 const h=harness([temporary(),temporary({provider_message:'final error'})],{throwRetryLogger:true});
 await assert.rejects(()=>h.invoke(),e=>e.code==='PROVIDER_ERROR'&&e.provider_status===503&&e.message==='final error');
 assert.equal(h.jobs.length,2);assert.equal(h.events.filter(x=>x.type==='sleep'&&x.ms===8200).length,1);
});
