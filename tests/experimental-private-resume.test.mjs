import test from 'node:test';
import assert from 'node:assert/strict';
import {createExperimentalPrivateResumer,sessionRejection} from '../shadow/pipeline-v1/experimental-private-resume.mjs';
import {fixture} from './fixtures/stage-recovery-synthetic.mjs';
import {canonical,hash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';
import {localReviewCodeVersion} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {createHash} from 'node:crypto';
const ids={run_id:'30000000-0000-4000-8000-000000000001',attempt_id:'40000000-0000-4000-8000-000000000001'};
test('disabled coordinator performs no Auth, SQL or provider calls',async()=>{let calls=0;const resume=createExperimentalPrivateResumer({openPrivateScope:()=>calls++});assert.equal((await resume(ids)).status,'BLOCKED');assert.equal(calls,0);});
test('HTTP 200 public blocked marker is never a success or private dispatch',async()=>{let calls=0;const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary:{verify:()=>calls++}});assert.equal((await resume({...ids,publicResult:{http_status:200,code:'LAB_EVIDENCE_BLOCKED'}})).reason,'LAB_EVIDENCE_BLOCKED');assert.equal(calls,0);});
test('unverified ownership cannot open private transport',async()=>{let calls=0;const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary:{verify:async()=>{throw Error('NO_AUTH');}},openPrivateScope:()=>calls++});assert.equal((await resume(ids)).reason,'AUTHORIZATION_FAILED');assert.equal(calls,0);});
for(const payload of [null,{code:'LAB_EVIDENCE_VERIFIED',context_hash:'a'.repeat(64)},{}])test('metadata or missing private artifacts are blocked '+JSON.stringify(payload),async()=>{let sent=0;const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary:{verify:async()=>({}),transaction:async(p,fn)=>fn({owner:'teacher',run_id:ids.run_id})},openPrivateScope:async()=>({transport:async()=>payload,store:{exclusive:async()=>sent++}})});assert.equal((await resume(ids)).status,'BLOCKED');assert.equal(sent,0);});
test('missing SQL fails closed without sending any operation',async()=>{const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary:{verify:async()=>({}),transaction:async(p,fn)=>fn({owner:'teacher',run_id:ids.run_id})},openPrivateScope:async()=>({transport:async()=>{throw Error('42883');},store:{exclusive:()=>{throw Error('MUST_NOT_RUN');}}})});assert.equal((await resume(ids)).status,'BLOCKED');});
function scopeFixture(){
 const owner='20000000-0000-4000-8000-000000000001',versions={canonical_store:'POSTGRES_CANONICAL_V1',driver_contract:'SYNTHETIC_COORDINATOR'},code_version=localReviewCodeVersion(),sources=fixture().src;
 const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:ids.run_id}),owner,run_id:ids.run_id,versions,code_version,sources,sources_hash:hash(sources),source_bindings:sourceBinding(sources)};
 const c={payload:canonical(context),payload_sha256:hash(context)};
 const op={request_id:'sessiongraph-review-methodology-synthetic',family:'METHODOLOGY',version:'TEST_V1',input_hash:'b'.repeat(64),state:'UNKNOWN'};
 const bindings={owner,...ids,canonical_context_hash:hash(context),sources_hash:hash(sources),versions,code_version};
 const data={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings,sources,graph_id:'50000000-0000-4000-8000-000000000001',stages:{},review_state:null,provider_operations:{[op.request_id]:op},final:null};
 const payload=JSON.stringify({data,digest:hash(data)}),checkpoint={payload,payload_sha256:createHash('sha256').update(payload).digest('hex'),revision:1,bindings,versions:{checkpoint_version:data.version,code_version,canonical_versions:versions}};
 const bundle={bundle_version:'RECOVERY_BUNDLE_V1',owner_id:owner,...ids,canonical:c,checkpoint,operations:[{attempt_id:ids.attempt_id,request_id:op.request_id,input_hash:op.input_hash,family:op.family,code_version,registered_revision:1}]};
 let writes=0,guards=0,revision=1,actor=owner,receipt=null,failGuard=false;
 const scope={transport:async sql=>sql.includes('.read_bundle(')?bundle:c,store:{exclusive:async fn=>fn({get revision(){return revision;},read:async()=>({data,digest:hash(data)}),guard:async()=>{guards++;if(failGuard)throw Error('STALE_RECOVERY_LEASE');},write:async()=>writes++})},readDurableResult:async()=>receipt};
 const critical=()=>{throw Error('NO_PROVIDER');};critical.localRecoveryVersion='LOCAL_REVIEW_RECOVERY_V1';scope.drivers={sessionCriticalReview:critical};scope.protocol={prepare:()=>{throw Error('NO_PROVIDER');},recover:()=>{throw Error('NO_PROVIDER');}};
 const opts={enabled:true,versions,ownershipBoundary:{verify:async()=>({}),transaction:async(p,fn)=>fn({owner:actor,run_id:ids.run_id})},openPrivateScope:async()=>scope};
 const good=()=>({...op,committed:true,result:{http_status:200,body:{output:{input_hash:op.input_hash}}}});
 return {bundle,data,op,opts,good,setReceipt:r=>receipt=r,setActor:a=>actor=a,setRevision:r=>revision=r,failGuard:()=>failGuard=true,counts:()=>({writes,guards})};
}
for(const state of ['PENDING','UNKNOWN','SENT'])test(state+' without committed result cannot acquire or send',async()=>{const f=scopeFixture();f.op.state=state;const r=await createExperimentalPrivateResumer(f.opts)(ids);assert.equal(r.reason,'DURABLE_RESULT_UNAVAILABLE');assert.deepEqual(f.counts(),{writes:0,guards:0});});
for(const fault of ['hash','versions','owner','revision','fencing','receipt-id','receipt-version'])test('private evidence rejects '+fault,async()=>{const f=scopeFixture();f.setReceipt(f.good());if(fault==='hash')f.bundle.canonical.payload+=' ';if(fault==='versions')f.opts.versions={...f.opts.versions,driver_contract:'OTHER'};if(fault==='owner')f.setActor('20000000-0000-4000-8000-000000000002');if(fault==='revision')f.setRevision(2);if(fault==='fencing')f.failGuard();if(fault==='receipt-id')f.setReceipt({...f.good(),request_id:'other'});if(fault==='receipt-version')f.setReceipt({...f.good(),version:'OTHER'});const r=await createExperimentalPrivateResumer(f.opts)(ids);assert.equal(r.status,'BLOCKED');assert.equal(f.counts().writes,0);});
test('persisted UNKNOWN result uses its verified digest instead of consulting provider',async()=>{const f=scopeFixture();f.op.result=f.good().result;f.op.result_hash=hash(f.op.result);const payload=JSON.stringify({data:f.data,digest:hash(f.data)});f.bundle.checkpoint.payload=payload;f.bundle.checkpoint.payload_sha256=createHash('sha256').update(payload).digest('hex');f.failGuard();const open=f.opts.openPrivateScope;f.opts.openPrivateScope=async()=>({...await open(),readDurableResult:()=>{throw Error('MUST_NOT_READ_PROVIDER');}});assert.equal((await createExperimentalPrivateResumer(f.opts)(ids)).status,'BLOCKED');assert.equal(f.counts().guards,1);assert.equal(f.counts().writes,0);});

for(const fault of ['result','input','review','final','malformed'])test('pre-lease integrity rejects '+fault+' even under a consistent outer checkpoint hash',async()=>{
 const f=scopeFixture();
 f.op.state='COMPLETED';
 f.op.result=f.good().result;
 if(fault==='input')f.op.result.body.output.input_hash='d'.repeat(64);
 if(fault==='malformed')delete f.op.result.body.output;
 f.op.result_hash=fault==='result'?'a'.repeat(64):hash(f.op.result);
 if(fault==='review')f.data.review_state={data:{finished:true},digest:'b'.repeat(64)};
 if(fault==='final')f.data.final={validation:'VALID',artifact:{},output_hash:'d'.repeat(64)};
 const payload=JSON.stringify({data:f.data,digest:hash(f.data)});
 Object.assign(f.bundle.checkpoint,{payload,payload_sha256:createHash('sha256').update(payload).digest('hex')});
 const res=await createExperimentalPrivateResumer(f.opts)(ids);
 assert.equal(res.reason,'INTEGRITY_BLOCKED');
 assert.deepEqual(f.counts(),{writes:0,guards:0});
});

test('only a definitive rejection can seal a repair; pending operations, transport faults and prior finals cannot',()=>{
 const result={status:'SESSION_REPAIR_FAILED',errors:[{rule:'SGD-014',repair_local_validation:{provider_responded:true}}]};
 const repair={stage:'SESSION_REPAIR',sequence:3,operation:'PENDING'};
 const op={family:repair.stage,state:'UNKNOWN'};
 const cp={stages:{repair},provider_operations:{op}};
 for(const state of ['PENDING','SENT','ACCEPTED','UNKNOWN','RESERVED']){
  op.state=state;
  assert.equal(sessionRejection(result,cp,57),null);
 }
 op.state='COMPLETED';
 assert.equal(sessionRejection({status:result.status,errors:[{code:'TIMEOUT'}]},cp,57),null);
 assert.equal(sessionRejection(result,cp,57).diagnosticCode,'R5_SESSION_SGD_014_REJECTED');
 const artifact={proposal:{}};
 Object.assign(repair,{operation:'COMPLETED',artifact,output_hash:hash(artifact),validation:'REJECTED'});
 assert.equal(sessionRejection({status:'SESSION_GRAPH_CONTRACT_REJECTED'},cp,58).revision,58);
 assert.equal(sessionRejection(result,{...cp,final:{}},58),null);
 repair.output_hash='0'.repeat(64);
 assert.equal(sessionRejection(result,cp,58),null);
});
