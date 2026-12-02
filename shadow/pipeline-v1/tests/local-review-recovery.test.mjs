import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture,passCriticalReview} from './fixtures/local-recovery-synthetic.mjs';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {makeProjectComposition} from '../../project-composition-v1/composition.mjs';
import {SGS} from '../../session-graph-v1/catalog.mjs';
import {runShadowPipeline} from '../pipeline.mjs';
import {createSplitCriticalReview} from '../session-provider-split-critical.mjs';
import {createLocalReviewCheckpoint,localReviewCodeVersion} from '../local-review-checkpoint.mjs';
beforeEach(t=>t.mock.method(console,'error',()=>{}));

// Only protocol/transition evidence. Semantic responses are synthetic, not a
// demonstration of sufficient pedagogy. Real compilers and gates execute.
function latest(path){const name=readdirSync(path).filter(n=>/^state-\d{8}\.json$/.test(n)).sort().at(-1);return {name,data:JSON.parse(readFileSync(join(path,name),'utf8'))};}
function scenario(mode='failed'){
 const f=fixture();f.sources.constraints.selected_pda_ids=['p1','p3'];f.sources.curriculum.ltg=[];
 const composition=makeProjectComposition({composition_id:'composition-local-recovery',methodology:{selected_id:f.sources.methodology.selected_id,catalog_version:f.sources.methodology.catalog_version},base:{origin:'AI_ORIGINAL',project_id:null,name:'Synthetic recovery fixture',purpose:'Protocol verification',central_product:'Muestra',compatibility:'DIRECT',reason:'Synthetic contract'},enrichments:[],references:[],grade_coverage:[{grade:1,mode:'BASE_PDA',pda_ids:['p1']},{grade:3,mode:'BASE_PDA',pda_ids:['p3']}],final_outcome:{name:'Muestra',purpose:'Protocol test',description:'Synthetic integrated output'},cohesion:{one_project_reason:'Single synthetic product',enrichment_boundary:'No enrichment'},rejected_options:[],ai_original_required:true},f.sources);
 const path=mkdtempSync(join(tmpdir(),'multiplan-local-recovery-')),store=createLocalReviewCheckpoint(path);
 const counts={composition:0,blueprint:0,author:0,sgs:0,WORKED:0,METHODOLOGY:0,FUNCTIONAL:0,reads:0};
 const remote=new Map(),calls=[];let fail=true,block=null,checkLedger=true;
 const fetchImpl=async(_url,init)=>{
  const b=JSON.parse(init.body);calls.push(b);
  if(b.task==='EVIDENCE_READ'){
   counts.reads++;const saved=remote.get(b.request_id);
   if(!saved)return new Response('{}',{status:202});
   if(block)await block;
   return new Response(JSON.stringify(saved),{status:200});
  }
  assert.equal(b.task,'REVIEW');const focus=b.prompt.review_focus;counts[focus]++;
  if(checkLedger){const onDisk=latest(path).data.data.families[focus];
   assert.equal(onDisk.status,'PENDING');assert.equal(onDisk.request_id,b.request_id);}
  const req={input_hash:b.input_hash,claims:{worked:[],methodology_links:[],functional_links:[],...b.prompt.claims}};
  const output=await passCriticalReview({request:req});
  const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[focus];
  if(focus==='METHODOLOGY'&&fail){
   if(mode==='failed')remote.set(b.request_id,{http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503}});
   else if(mode==='pending'){} // Ambiguous: no durable result, never resend REVIEW.
   else remote.set(b.request_id,{http_status:200,body:{output:{input_hash:b.input_hash,[key]:output[key]}}});
  }else remote.set(b.request_id,{http_status:200,body:{output:{input_hash:b.input_hash,[key]:output[key]}}});
  return new Response(JSON.stringify({request_id:b.request_id}),{status:202});
 };
 const driver=()=>createSplitCriticalReview({endpoint:'https://offline.invalid/test',token:'synthetic-token-not-for-logging-'.repeat(3),fetchImpl,sleep:async()=>{},minIntervalMs:0,maxPolls:1,pollIntervalMs:0});
 const options={graphId:'graph-local-recovery',maxSessionRepairs:0};
 const drivers=()=>({
  projectCompositionProvider:async()=>{counts.composition++;return {composition};},
  blueprintRunner:async()=>{counts.blueprint++;return f.blueprintEnvelope;},
  sessionAuthor:async()=>{counts.author++;return f.proposal;},
  sessionReview:async({request})=>{counts.sgs++;return {semantic:{input_hash:request.input_hash,findings:Object.keys(SGS).map(rule_id=>({rule_id,status:'PASS',scope:'synthetic protocol',observed:'synthetic response',expected:SGS[rule_id]}))},provider:{request_id:'sessiongraph-review-sgs-synthetic'}};},
  sessionCriticalReview:driver().sessionCriticalReview
 });
 const initial=extraStore=>runShadowPipeline({sources:f.sources,drivers:drivers(),options:{...options,localReviewRecovery:{owner:'local-test-owner',project_id:'local-test-project',store:extraStore||store}}});
 const resume=(extra={})=>{
  const s=latest(path).data.data.snapshot;
  return runShadowPipeline({sources:f.sources,drivers:drivers(),options:{...options,localReviewRecovery:{owner:'local-test-owner',project_id:'local-test-project',store,resume:true,retryFailedFamilies:true,expected:{graph_hash:s.graph_hash,blueprint_hash:s.blueprint_hash,composition_id:s.projectComposition.composition_id},...extra}}});
 };
 const withoutRecovery=()=>{checkLedger=false;return runShadowPipeline({sources:f.sources,drivers:drivers(),options});};
 return {f,path,store,remote,counts,calls,initial,resume,withoutRecovery,setSuccess:()=>{fail=false;},setBlock:p=>{block=p;}};
}

test('WORKED completed, METHODOLOGY durable 503: resume only missing families, real gates decide',async()=>{
 const s=scenario();const first=await s.initial();assert.equal(first.status,'SESSION_REVIEW_UNAVAILABLE');
 const before=latest(s.path).data.data;assert.equal(before.families.WORKED.status,'COMPLETED');assert.equal(before.families.METHODOLOGY.status,'FAILED');
 assert.equal(before.snapshot.semanticProvider.request_id,'sessiongraph-review-sgs-synthetic');assert.ok(before.families.WORKED.code_version);
 const denied=await s.resume({retryFailedFamilies:false});assert.equal(denied.status,'SESSION_REVIEW_UNAVAILABLE');assert.match(denied.errors.at(-1).message,/LOCAL_RECOVERY_DEFINITIVE_FAILURE/);
 s.setSuccess();const final=await s.resume({store:createLocalReviewCheckpoint(s.path)});
 assert.equal(final.status,'READY_FOR_TEACHER');assert.equal(final.session_gate.status,'PASS');assert.equal(final.session_critical_gate.status,'PASS');
 assert.equal(hash(first.session_graph),hash(final.session_graph));
 assert.deepEqual({...s.counts,reads:0},{composition:1,blueprint:1,author:1,sgs:1,WORKED:1,METHODOLOGY:2,FUNCTIONAL:1,reads:0});
 const ids=s.calls.filter(c=>c.task==='REVIEW'&&c.prompt.review_focus==='METHODOLOGY').map(c=>c.request_id);assert.notEqual(ids[0],ids[1]);
 assert.ok(latest(s.path).data.data.families.METHODOLOGY.history.some(h=>h.request_id===ids[0]&&h.status==='FAILED'));
 assert.equal(JSON.stringify(latest(s.path)).includes('synthetic-token'),false);
 await assert.rejects(s.resume(),/ALREADY_FINISHED/);
});

test('valid remote response followed by local persistence failure: recover same ID, no repeat REVIEW',async()=>{
 const s=scenario('success');let diskFailed=false;
 const failing={exclusive:fn=>s.store.exclusive(io=>fn({...io,write:data=>{
  if(data.families.METHODOLOGY?.status==='COMPLETED')diskFailed=true;
  if(diskFailed)throw Error('SIMULATED_DISK_FAILURE');io.write(data);
 }}))};
 await assert.rejects(s.initial(failing),/SIMULATED_DISK_FAILURE/);
 assert.equal(latest(s.path).data.data.families.METHODOLOGY.status,'ACCEPTED');
 const prior=latest(s.path).data.data.families.METHODOLOGY.request_id;
 assert.equal((await s.resume()).status,'READY_FOR_TEACHER');
 assert.equal(s.counts.METHODOLOGY,1);assert.equal(latest(s.path).data.data.families.METHODOLOGY.request_id,prior);
});

test('pending request remains unavailable, never resubmitted; later same durable ID completes',async()=>{
 const s=scenario('pending');assert.equal((await s.initial()).status,'SESSION_REVIEW_UNAVAILABLE');
 const id=latest(s.path).data.data.families.METHODOLOGY.request_id;
 assert.equal((await s.resume()).status,'SESSION_REVIEW_UNAVAILABLE');assert.equal(s.counts.METHODOLOGY,1);
 const body=s.calls.find(c=>c.request_id===id&&c.task==='REVIEW');const out=await passCriticalReview({request:{input_hash:body.input_hash,claims:{worked:[],functional_links:[],...body.prompt.claims}}});
 s.remote.set(id,{http_status:200,body:{output:out}});
 assert.equal((await s.resume()).status,'READY_FOR_TEACHER');assert.equal(s.counts.METHODOLOGY,1);
});

for(const mutation of ['tampered','blueprint','prompt','owner','project','sources','approval','graph','result','foreign-family'])test(`reject checkpoint mismatch: ${mutation}`,async()=>{
 const s=scenario();await s.initial();const {name,data}=latest(s.path),state=data.data;
 const extra={};
 if(mutation==='tampered')state.snapshot.graph.sessions[0].session_number=99;
 if(mutation==='blueprint')state.snapshot.blueprintEnvelope.blueprint.guiding_question.question+=' altered';
 if(mutation==='prompt')state.code_version='changed-instruction-digest';
 if(mutation==='owner')extra.owner='another-owner';
 if(mutation==='project')extra.project_id='another-project';
 if(mutation==='sources')s.f.sources.methodology.selected_id='different-methodology';
 if(mutation==='approval')state.snapshot.blueprintApproval.approved_blueprint_hash='0'.repeat(64);
 if(mutation==='graph'){state.snapshot.graph.graph_id='foreign';state.snapshot.graph_hash=hash(state.snapshot.graph);}
 if(mutation==='result')state.families.WORKED.result.rows=[];
 if(mutation==='foreign-family')state.families.WORKED.input_hash='0'.repeat(64);
 if(mutation!=='tampered')data.digest=hash(state);
 // Intentional corruption of a test-only checkpoint; historical files untouched.
 writeFileSync(join(s.path,name),JSON.stringify(data));
 if(mutation==='graph')extra.expected={graph_hash:'original-independent-hash',blueprint_hash:state.snapshot.blueprint_hash,composition_id:state.snapshot.projectComposition.composition_id};
 const count=s.calls.length;let error;
 try{const r=await s.resume(extra);assert.notEqual(r.status,'READY_FOR_TEACHER');}catch(e){error=e;}
 assert.equal(s.calls.length,count);assert.ok(error||mutation==='result'||mutation==='foreign-family');
});

test('two resumptions: exclusive lock prevents second remote operation and immutable states survive',async()=>{
 const s=scenario();await s.initial();s.setSuccess();let release;
 const blocked=new Promise(r=>{release=r;});s.setBlock(blocked);
 const oldFiles=new Map(readdirSync(s.path).filter(x=>x.endsWith('.json')).map(n=>[n,readFileSync(join(s.path,n),'utf8')]));
 const active=s.resume();await new Promise(r=>setImmediate(r));
 await assert.rejects(s.resume(),/LOCAL_RECOVERY_BUSY/);release();
 assert.equal((await active).status,'READY_FOR_TEACHER');assert.equal(s.counts.METHODOLOGY,2);
 for(const [name,content] of oldFiles)assert.equal(readFileSync(join(s.path,name),'utf8'),content);
 assert.equal(readdirSync(s.path).some(n=>n.endsWith('.tmp')||n.endsWith('.lock')),false);
});

test('code manifest is deterministic and includes actual instructions',()=>{
 assert.equal(localReviewCodeVersion(),localReviewCodeVersion());assert.match(localReviewCodeVersion(),/^[a-f0-9]{64}$/);
});

for(const bad of ['critical-FAIL','critical-incomplete','SGS-FAIL','SGS-incomplete','durable-400'])test(`recovery cannot manufacture approval: ${bad}`,async()=>{
 const s=scenario();await s.initial();s.setSuccess();const {name,data}=latest(s.path),state=data.data;
 if(bad==='durable-400')state.families.METHODOLOGY.provider_status=400;
 else if(bad.startsWith('critical')){
  const row=state.families.WORKED.result.rows[0];
  if(bad==='critical-FAIL'){row.status='FAIL';row.component_checks=[{component:'synthetic failure',satisfied:false,exact_quote:''}];}
  else state.families.WORKED.result.rows=[];
  state.families.WORKED.result_hash=hash(state.families.WORKED.result);
 }else if(bad==='SGS-FAIL')state.snapshot.semantic.findings[0].status='FAIL';
 else state.snapshot.semantic.findings=[];
 state.snapshot.semantic_hash=hash(state.snapshot.semantic);
 data.digest=hash(state);writeFileSync(join(s.path,name),JSON.stringify(data));
 const result=await s.resume();assert.notEqual(result.status,'READY_FOR_TEACHER');
 if(bad.endsWith('FAIL'))assert.equal(result.status,'SESSION_GRAPH_REJECTED');
 else assert.equal(result.status,'SESSION_REVIEW_UNAVAILABLE');
 if(bad==='durable-400')assert.equal(s.counts.METHODOLOGY,1);
 assert.equal(s.counts.author,1);assert.equal(s.counts.sgs,1);
});

test('unsupported monolithic reviewer cannot silently rerun completed families',async()=>{
 const s=scenario();await assert.rejects(runShadowPipeline({sources:s.f.sources,drivers:{sessionCriticalReview:async()=>{}},options:{localReviewRecovery:{store:s.store,owner:'o',project_id:'p'}}}),/LOCAL_RECOVERY_SPLIT_DRIVER_REQUIRED/);
 assert.equal(s.calls.length,0);
});

test('option absent preserves normal outputs and call counts without checkpoint writes',async()=>{
 const normal=scenario('success'),enabled=scenario('success');
 const a=await normal.withoutRecovery(),b=await enabled.initial();
 assert.deepEqual(a,b);assert.deepEqual(normal.counts,enabled.counts);
 assert.deepEqual(readdirSync(normal.path),[]);
 assert.equal(normal.calls.length,enabled.calls.length);
});

test('incomplete unpublished write never replaces the last complete state',async()=>{
 const s=scenario();await s.initial();const before=latest(s.path),count=s.calls.length;
 const next=String(Number(before.name.slice(6,14))+1).padStart(8,'0');
 writeFileSync(join(s.path,`state-${next}.json.tmp`),'{incomplete');
 assert.deepEqual(latest(s.path),before);
 await assert.rejects(s.resume(),/EEXIST/);assert.equal(s.calls.length,count);
 assert.deepEqual(latest(s.path),before);
});

test('stale lock is never stolen automatically',async()=>{
 const s=scenario();await s.initial();writeFileSync(join(s.path,'resume.lock'),JSON.stringify({pid:-1}));
 await assert.rejects(s.resume(),/LOCAL_RECOVERY_BUSY/);assert.equal(s.counts.METHODOLOGY,1);
});
