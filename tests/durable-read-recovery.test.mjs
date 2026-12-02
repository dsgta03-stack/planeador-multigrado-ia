import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCertifiedPipelineRunner} from '../lib/v0124/certified-runtime.mjs';
import {createSessionGraphDrivers} from '../shadow/pipeline-v1/session-provider.mjs';
import {executableSource} from '../shadow/session-graph-v1/tests/pedagogical-fixture.mjs';
import {createDurableReadRecovery} from '../shadow/project-blueprint-v1/durable-read-recovery.mjs';

// Disable only Blueprint's real scheduling delay; every request is simulated.
const url=new URL('../shadow/project-blueprint-v1/provider.mjs',import.meta.url);
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const source=readFileSync(url,'utf8').replace(/from '([^']+)'/g,(m,p)=>p==='./request-limiter.mjs'?`from '${data('export const limitShadowRequest=fn=>fn(Date.now());')}'`:p.startsWith('.')?`from '${new URL(p,url).href}'`:m);
const {callProvider}=await import(data(source));
const input=JSON.parse(readFileSync(new URL('../shadow/project-blueprint-v1/fixtures/PB-010.json',import.meta.url))).input;
const endpoint='https://example.invalid/functions/v1/plan-project-blueprint-v1-shadow',token='OFFLINE_SECRET_'.repeat(5);
const json=(b,status=200)=>new Response(JSON.stringify(b),{status});
const f=executableSource();
async function run(kind,mode){
 const calls=[],waits=[],logs=[];let polls=0;
 const old=console.error,env=process.env.MULTIPLAN_SHADOW_RUN;
 console.error=(...args)=>logs.push(args);process.env.MULTIPLAN_SHADOW_RUN='1';
 const fetchImpl=async(_url,init)=>{
  const b=JSON.parse(init.body);calls.push(b);
  if(b.task!=='EVIDENCE_READ'){
   if(mode==='initial'){const e=new TypeError('secret');e.cause={code:'ECONNRESET'};throw e;}
   return json({status:'ACCEPTED',request_id:mode==='bad_acceptance'?'wrong':b.request_id},202);
  }
  assert.equal(b.part,'result');polls++;
  if(['pending','pending_recover'].includes(mode)&&polls===1)return json({status:'PENDING'},202);
  if((['recover','timeout','exhausted','unknown','tls'].includes(mode)&&(polls===1||mode==='exhausted'))||(mode==='pending_recover'&&polls===2)){
   const e=new Error('PRIVATE_NETWORK_MESSAGE');e.name=mode==='timeout'?'TimeoutError':'TypeError';
   e.cause={code:mode==='unknown'?'PRIVATE_UNKNOWN':mode==='tls'?'UNABLE_TO_VERIFY_LEAF_SIGNATURE':'ECONNRESET'};throw e;
  }
  if(mode==='readtimeout'&&polls===1)return {status:200,ok:true,json:async()=>{const e=new Error('PRIVATE_NETWORK_MESSAGE');e.name='TimeoutError';throw e;}};
  if(mode==='poll400')return json({code:'ECONNRESET',message:'PRIVATE_NETWORK_MESSAGE'},400);
  if(mode==='json')return new Response('PRIVATE_INVALID_JSON');
  if(mode==='durable400'||mode==='durable503')return json({http_status:502,body:{code:'PROVIDER_ERROR',provider_status:mode==='durable400'?400:503}});
  return json({http_status:200,body:{output:kind==='session'?f.proposal:{ok:true}}});
 };
 let value,error;
 try{
  const sleep=async ms=>waits.push(ms);
  if(kind==='blueprint')value=await callProvider('GENERATE',input,{endpoint,token,durableEvidence:true,fetchImpl,sleep});
  else if(kind==='session')value=await createSessionGraphDrivers({endpoint,token,maxPolls:5,fetchImpl,sleep}).sessionAuthor({sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},blueprint:f.blueprint,approval:f.approval});
  else value=await createCertifiedPipelineRunner({endpoint,token,identity:'offline',fetchImpl,sleep,factories:{
   constructionPlan:()=>({}),createSessionGraphDriversSplitCritical:()=>({diagnostics:()=>({})}),
   createProjectCompositionProvider:({invoke})=>()=>invoke({}),
   runShadowPipeline:async({drivers})=>drivers.projectCompositionProvider()
  }})({constraints:input.constraints,curriculum:input.curriculum,methodology:input.methodology});
 }catch(e){error=e;}finally{console.error=old;if(env===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=env;}
 return {value,error,calls,waits,logs,polls};
}
for(const kind of ['composition','blueprint','session']){
 for(const mode of ['recover','timeout','readtimeout','pending','pending_recover'])test(`${kind}: ${mode} reads same ID without reauthoring`,async()=>{
  const r=await run(kind,mode);assert.equal(r.error,undefined);assert.ok(r.value);
  assert.equal(r.calls.filter(b=>b.task!=='EVIDENCE_READ').length,1);
  assert.equal(r.polls,mode==='pending_recover'?3:2);assert.ok(r.calls.every(b=>b.request_id===r.calls[0].request_id));
  assert.ok(!JSON.stringify(r.logs).includes('PRIVATE_NETWORK_MESSAGE'));assert.ok(!JSON.stringify(r.logs).includes(token));
 });
 for(const mode of ['exhausted','json','unknown','tls','initial','bad_acceptance','durable400','poll400'])test(`${kind}: ${mode} remains fail-closed`,async()=>{
  const r=await run(kind,mode);assert.ok(r.error);assert.equal(r.value,undefined);
  assert.equal(r.calls.filter(b=>b.task!=='EVIDENCE_READ').length,1);
  assert.equal(r.polls,mode==='exhausted'?3:['initial','bad_acceptance'].includes(mode)?0:1);
  assert.ok(r.calls.every(b=>b.request_id===r.calls[0].request_id));
 });
 test(`${kind}: durable 503 follows existing provider policy, not read recovery`,async()=>{
  const r=await run(kind,'durable503');assert.ok(r.error);
  const jobs=r.calls.filter(b=>b.task!=='EVIDENCE_READ');assert.equal(jobs.length,{composition:1,blueprint:3,session:2}[kind]);
  assert.equal(r.polls,jobs.length);assert.equal(new Set(jobs.map(b=>b.request_id)).size,jobs.length);
 });
}
test('recovery budget consumes existing poll slots and respects deadline',()=>{
 let clock=0;const e=Object.assign(new Error(),{cause:{code:'ECONNRESET'}});
 const recovery=createDurableReadRecovery({maxPolls:4,intervalMs:3,timeoutMs:20,now:()=>clock});
 assert.equal(recovery(e,0),true);assert.equal(recovery(e,1),true);assert.equal(recovery(e,2),false);
 const last=createDurableReadRecovery({maxPolls:1,intervalMs:3,timeoutMs:20,now:()=>clock});assert.equal(last(e,0),false);
 const expired=createDurableReadRecovery({maxPolls:4,intervalMs:3,timeoutMs:20,now:()=>clock});clock=90;assert.equal(expired(e,0),false);
});

test('syntax errors and permanent/ambiguous failures never consume recovery budget',()=>{
 const recover=createDurableReadRecovery({maxPolls:5,intervalMs:3,timeoutMs:20});
 for(const e of [new TypeError('fetch failed'),Object.assign(new SyntaxError('invalid'),{cause:{code:'ECONNRESET'}}),Object.assign(new Error(),{cause:{code:'ENOTFOUND'}}),Object.assign(new Error(),{cause:{code:'UNABLE_TO_VERIFY_LEAF_SIGNATURE'}})])assert.equal(recover(e,0),false);
 assert.equal(recover(Object.assign(new Error(),{cause:{code:'ECONNRESET'}}),0),true);
});
