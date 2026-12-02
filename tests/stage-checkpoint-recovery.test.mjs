// Protocol/crash tests only. Semantic responses are simulated; real gates execute.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fixture,blueprintReview,criticalReview,sessionReview} from './fixtures/stage-recovery-synthetic.mjs';
import {generateShadow} from '../shadow/project-blueprint-v1/shadow.mjs';
import {buildProjectCandidatePool} from '../shadow/project-composition-v1/candidate-pool.mjs';
import {compileProjectCompositionProposal} from '../shadow/project-composition-v1/proposal.mjs';
import {createSplitCriticalReview} from '../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {createSessionGraphDrivers} from '../shadow/pipeline-v1/session-provider.mjs';
import {createLocalReviewCheckpoint,openCanonicalRecoveryContext} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {stageCheckpointState} from '../shadow/pipeline-v1/stage-recovery.mjs';
import {createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {runShadowPipeline} from '../shadow/pipeline-v1/pipeline.mjs';
import {hash,snapshotHash} from '../shadow/project-blueprint-v1/contracts.mjs';
const latest=path=>{const name=readdirSync(path).filter(x=>/^state-\d{8}\.json$/.test(x)).sort().at(-1);return {name,stored:JSON.parse(readFileSync(join(path,name),'utf8'))};};
function scenario(){
 const f=fixture(),path=mkdtempSync(join(tmpdir(),'multiplan-stage-checkpoint-')),remote=new Map(),calls={PROJECT_COMPOSITION:0,PROJECT_BLUEPRINT:0,SESSION_AUTHORING:0,SESSION_REVIEW:0,WORKED:0,METHODOLOGY:0,FUNCTIONAL:0};let serial=0,fail=null,hook=null;
 const critical=createSplitCriticalReview({endpoint:'https://offline.invalid/test',token:'synthetic-'.repeat(8),minIntervalMs:0,pollIntervalMs:0,maxPolls:1,sleep:async()=>{},fetchImpl:async(_url,init)=>{
  const body=JSON.parse(init.body);
  if(body.task==='EVIDENCE_READ')return Response.json(remote.get(body.request_id)||{},{status:remote.has(body.request_id)?200:202});
  const focus=body.prompt.review_focus;calls[focus]++;if(fail===focus)throw Error('synthetic interruption');
  const request={input_hash:body.input_hash,claims:{worked:[],methodology_links:[],functional_links:[],...body.prompt.claims}},audit=criticalReview({request});
  const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[focus];remote.set(body.request_id,{http_status:200,body:{output:{input_hash:body.input_hash,[key]:audit[key]}}});return Response.json({request_id:body.request_id},{status:202});
 }}).sessionCriticalReview;
 const drivers={projectCompositionProvider:async()=>({composition:compileProjectCompositionProposal(f.composition,f.src,buildProjectCandidatePool(f.src))}),blueprintRunner:async(sources,{blueprintOptions})=>generateShadow(sources,{...blueprintOptions,constructionPlan:f.plan,authoringCompact:true},async(task,input)=>({output:task==='REVIEW'?blueprintReview(input):f.compact,telemetry:{}})),sessionAuthor:async()=>({proposal:f.proposal}),sessionReview:async ctx=>({semantic:sessionReview(ctx),provider:{request_id:'sessiongraph-review-sgs-synthetic'}}),sessionCriticalReview:critical};
 const protocol={prepare:async({stage,invoke})=>{const request_id='stage-operation-'+(++serial);return {request_id,invoke:async()=>{const record=Object.values(latest(path).stored.data.stages).find(r=>r.request_id===request_id);assert.equal(record.operation,'PENDING');calls[stage]++;const artifact=await invoke();remote.set(request_id,artifact);return artifact;}};},recover:async({stage,request_id,input_hash})=>remote.has(request_id)?{status:'COMPLETED',request_id,input_hash,stage,versions_hash:hash({driver_contract:'SYNTHETIC_STAGE_OPERATION_V1'}),artifact:remote.get(request_id)}:{status:'PENDING'}};
 const run=extra=>runShadowPipeline({sources:f.src,drivers,options:{maxSessionRepairs:0,stageRecovery:{labOnly:true,store:createLocalReviewCheckpoint(path),owner:'synthetic-owner',run_id:'synthetic-run',attempt_id:'synthetic-attempt',versions:{driver_contract:'SYNTHETIC_STAGE_OPERATION_V1'},protocol,testHooks:hook,...extra}}});
 return {f,path,calls,remote,run,drivers,setHook:x=>{hook=x;},setFail:x=>{fail=x;}};
}
test('full existing pipeline produces validated checkpoints and reuses completed result without providers',async()=>{const s=scenario();const first=await s.run();assert.equal(first.status,'READY_FOR_TEACHER',JSON.stringify(first.errors));const before={...s.calls};assert.equal((await s.run()).status,'READY_FOR_TEACHER');assert.deepEqual(s.calls,before);const state=latest(s.path).stored.data;assert.ok(Object.values(state.stages).every(r=>stageCheckpointState(r)==='VALID'));assert.ok(state.final.artifact.teacher_plan);});
test('opt-in stage recovery connects actual provider IDs; crash before SGS checkpoint recovers cached response',async()=>{
 const s=scenario(),remote=new Map();let sends=0;
 s.drivers.sessionReview=createSessionGraphDrivers({endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'synthetic-token-'.repeat(4),sleep:async()=>{},fetchImpl:async(u,o)=>{const b=JSON.parse(o.body);if(b.task==='EVIDENCE_READ')return Response.json(remote.get(b.request_id));sends++;remote.set(b.request_id,{http_status:200,body:{output:sessionReview({input:b.input,request:{input_hash:b.input_hash}})}});return Response.json({request_id:b.request_id},{status:202});}}).sessionReview;
 s.setHook({afterResponse:r=>{if(r.stage==='SESSION_REVIEW')throw Error('synthetic pre-checkpoint crash');}});
 const first=await s.run({providerOperations:true});assert.notEqual(first.status,'READY_FOR_TEACHER');assert.equal(sends,1);
 const before={...s.calls};s.setHook(null);const result=await s.run({providerOperations:true});assert.equal(result.status,'READY_FOR_TEACHER',JSON.stringify(result.errors));assert.equal(sends,1);
 for(const stage of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING'])assert.equal(s.calls[stage],before[stage]);
 const ops=Object.values(latest(s.path).stored.data.provider_operations);assert.ok(ops.some(r=>r.family==='SESSION_REVIEW'&&r.state==='COMPLETED'));assert.ok(ops.every(r=>r.state==='COMPLETED'));
});
test('unconfirmed initial response cannot publish a VALID stage even if its semantic payload looks valid',async()=>{const s=scenario();s.drivers.sessionReview=createSessionGraphDrivers({endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'synthetic-token-'.repeat(4),sleep:async()=>{},fetchImpl:async(u,o)=>{const b=JSON.parse(o.body);return Response.json({output:sessionReview({input:b.input,request:{input_hash:b.input_hash}})});}}).sessionReview;const result=await s.run({providerOperations:true});assert.notEqual(result.status,'READY_FOR_TEACHER');const state=latest(s.path).stored.data;assert.equal(Object.values(state.provider_operations).find(r=>r.family==='SESSION_REVIEW').state,'UNKNOWN');assert.equal(Object.values(state.stages).find(r=>r.stage==='SESSION_REVIEW').operation,'PENDING');});
for(const stage of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW'])for(const boundary of ['afterReservation','afterResponse','afterCheckpoint'])test(`${stage} crash ${boundary}: no repeat of validated or ambiguous provider operation`,async()=>{
 const s=scenario();let failed=false;s.setHook({[boundary]:record=>{if(!failed&&record.stage===stage){failed=true;throw Error('synthetic crash');}}});await s.run();assert.equal(failed,true);
 s.setHook(null);const before=s.calls[stage],result=await s.run();
 if(boundary==='afterReservation'){assert.notEqual(result.status,'READY_FOR_TEACHER');assert.equal(s.calls[stage],0);}else{assert.equal(result.status,'READY_FOR_TEACHER',JSON.stringify(result.errors));assert.equal(s.calls[stage],before);}
});
test('WORKED complete / METHODOLOGY ambiguous resumes by original ID without rerunning approved stages',async()=>{const s=scenario();s.setFail('METHODOLOGY');assert.equal((await s.run()).status,'SESSION_REVIEW_UNAVAILABLE');const state=latest(s.path).stored.data,family=state.review_state.data.families.METHODOLOGY;assert.equal(family.status,'PENDING');const graph=state.review_state.data.snapshot.graph;const input={...s.f.src,blueprint:state.review_state.data.snapshot.blueprintEnvelope.blueprint,approval:state.review_state.data.snapshot.blueprintApproval,graph};const {buildCriticalClaimsReviewRequest}=await import('../shadow/pipeline-v1/critical-audit.mjs');const request=buildCriticalClaimsReviewRequest(input);s.remote.set(family.request_id,{http_status:200,body:{output:{input_hash:request.input_hash,methodology_link_audits:criticalReview({request}).methodology_link_audits}}});s.setFail(null);const before={...s.calls};assert.equal((await s.run()).status,'READY_FOR_TEACHER');for(const key of ['PROJECT_COMPOSITION','PROJECT_BLUEPRINT','SESSION_AUTHORING','SESSION_REVIEW','WORKED','METHODOLOGY'])assert.equal(s.calls[key],before[key]);});
test('tampered checkpoint, changed input/owner/version reject before any provider',async()=>{const s=scenario();await s.run();const before={...s.calls};await assert.rejects(s.run({owner:'other'}),/INCOMPATIBLE/);await assert.rejects(s.run({versions:{driver_contract:'OTHER'}}),/INCOMPATIBLE/);const originalSources=s.f.src;s.f.src=structuredClone(originalSources);s.f.src.constraints.original_context+=' changed';await assert.rejects(s.run(),/INCOMPATIBLE/);s.f.src=originalSources;const current=latest(s.path);current.stored.data.graph_id='tampered';writeFileSync(join(s.path,current.name),JSON.stringify(current.stored));await assert.rejects(s.run(),/CORRUPT/);assert.deepEqual(s.calls,before);});
test('local exclusive store rejects simultaneous resume; new store instance can read persisted states',async()=>{const s=scenario();let release,entered;const enteredPromise=new Promise(r=>entered=r),wait=new Promise(r=>release=r);s.setHook({afterReservation:async()=>{entered();await wait;}});const running=s.run();await enteredPromise;await assert.rejects(s.run(),/LOCAL_RECOVERY_BUSY/);release();await running;s.setHook(null);assert.equal((await s.run()).status,'READY_FOR_TEACHER');});
test('checkpoint classification never infers artifacts from GENERATING',()=>{assert.equal(stageCheckpointState(null),'ABSENT');assert.equal(stageCheckpointState({operation:'PENDING'}),'IN_PROGRESS');assert.equal(stageCheckpointState({operation:'FAILED',recoverable:true}),'FAILED_RECOVERABLE');assert.equal(stageCheckpointState({status:'GENERATING'}),'INCOMPLETE');assert.equal(stageCheckpointState({operation:'COMPLETED',artifact:{x:1},output_hash:hash({x:1}),validation:'VALID'}),'VALID');});
test('restart in independent Node process revalidates persisted final checkpoint with zero providers',async()=>{
 const s=scenario();assert.equal((await s.run()).status,'READY_FOR_TEACHER');
 const code=`import {createLocalReviewCheckpoint} from './shadow/pipeline-v1/local-review-checkpoint.mjs';import {runShadowPipeline} from './shadow/pipeline-v1/pipeline.mjs';import{readdirSync,readFileSync}from'node:fs';import{join}from'node:path';const path=process.argv[1],name=readdirSync(path).filter(x=>/^state-\\d{8}\\.json$/.test(x)).sort().at(-1),state=JSON.parse(readFileSync(join(path,name))).data;let calls=0;const critical=()=>{calls++;throw Error('unexpected');};Object.defineProperty(critical,'localRecoveryVersion',{value:'LOCAL_REVIEW_RECOVERY_V1'});const result=await runShadowPipeline({sources:state.sources,drivers:{sessionCriticalReview:critical},options:{maxSessionRepairs:0,stageRecovery:{labOnly:true,owner:state.bindings.owner,run_id:state.bindings.run_id,attempt_id:state.bindings.attempt_id,versions:state.bindings.versions,store:createLocalReviewCheckpoint(path),protocol:{prepare:()=>{calls++;throw Error('unexpected');},recover:()=>{calls++;throw Error('unexpected');}}}}});console.log(JSON.stringify({status:result.status,calls}));`;
 const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',code,s.path],{windowsHide:true});assert.deepEqual(JSON.parse(stdout.trim()),{status:'READY_FOR_TEACHER',calls:0});
});
test('file exclusion is real across two OS processes',async()=>{
 const s=scenario();await createLocalReviewCheckpoint(s.path).exclusive(async()=>{
  const code=`import{createLocalReviewCheckpoint}from'./shadow/pipeline-v1/local-review-checkpoint.mjs';try{await createLocalReviewCheckpoint(process.argv[1]).exclusive(async()=>{});console.log('UNEXPECTED');}catch(e){console.log(e.message);}`;
  const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',code,s.path],{windowsHide:true});assert.equal(stdout.trim(),'LOCAL_RECOVERY_BUSY');
 });
});
test('fencing guard failure prevents publication and provider send',async()=>{
 const s=scenario();let writes=0;const base=createLocalReviewCheckpoint(s.path),store={exclusive:fn=>base.exclusive(io=>fn({...io,guard:()=>{throw Error('STALE_RECOVERY_LEASE');},write:data=>{writes++;return io.write(data);}}))};
 await assert.rejects(s.run({store}),/STALE_RECOVERY_LEASE/);assert.equal(Object.values(s.calls).reduce((a,b)=>a+b,0),0);assert.equal(writes,0);
});
test('lost lease after provider response cannot publish; next holder recovers same ID',async()=>{
 const s=scenario();let stale=false;const base=createLocalReviewCheckpoint(s.path),store={exclusive:fn=>base.exclusive(io=>fn({...io,guard:()=>{if(stale)throw Error('STALE_RECOVERY_LEASE');}}))};
 s.setHook({afterResponse:()=>{stale=true;}});await assert.rejects(s.run({store}),/STALE_RECOVERY_LEASE/);assert.equal(s.calls.PROJECT_COMPOSITION,1);
 const pending=Object.values(latest(s.path).stored.data.stages)[0];assert.equal(pending.operation,'PENDING');s.setHook(null);assert.equal((await s.run()).status,'READY_FOR_TEACHER');assert.equal(s.calls.PROJECT_COMPOSITION,1);
});
test('write failure prevents all provider dispatches',async()=>{const s=scenario(),store={exclusive:fn=>fn({read:async()=>null,write:async()=>{throw Error('SYNTHETIC_DISK_FAILURE');}})};await assert.rejects(s.run({store}),/SYNTHETIC_DISK_FAILURE/);assert.equal(Object.values(s.calls).reduce((a,b)=>a+b,0),0);});
test('stage mode cannot fall through to default remote providers',async()=>{const s=scenario();await assert.rejects(runShadowPipeline({sources:s.f.src,drivers:{sessionCriticalReview:s.drivers.sessionCriticalReview},options:{stageRecovery:{labOnly:true,owner:'synthetic-owner',run_id:'synthetic-run',attempt_id:'synthetic-attempt',versions:{driver_contract:'SYNTHETIC_STAGE_OPERATION_V1'},store:createLocalReviewCheckpoint(s.path),protocol:{prepare:()=>{throw Error('must not prepare');},recover:()=>{throw Error('must not recover');}}}}}),/STAGE_EXPLICIT_DRIVERS_REQUIRED/);assert.equal(Object.values(s.calls).reduce((a,b)=>a+b,0),0);});
test('crash after all reviews completed but before final checkpoint reconstructs with zero provider calls',async()=>{const s=scenario();s.setHook({beforeFinalCheckpoint:()=>{throw Error('synthetic final publication crash');}});await assert.rejects(s.run(),/final publication crash/);assert.equal(latest(s.path).stored.data.review_state.data.finished,true);assert.equal(latest(s.path).stored.data.final,null);const before={...s.calls};s.setHook(null);assert.equal((await s.run()).status,'READY_FOR_TEACHER');assert.deepEqual(s.calls,before);});
test('changed Blueprint invalidates descendant bindings even if outer digests are recomputed',async()=>{const s=scenario();await s.run();const current=latest(s.path),state=current.stored.data,record=Object.values(state.stages).find(r=>r.stage==='PROJECT_BLUEPRINT');record.artifact.blueprint.guiding_question.question+=' changed';record.output_hash=hash(record.artifact);current.stored.digest=hash(state);writeFileSync(join(s.path,current.name),JSON.stringify(current.stored));const before={...s.calls};await assert.rejects(s.run(),/STAGE_DEPENDENCY_INCOMPATIBLE/);assert.deepEqual(s.calls,before);});
test('durable result from different request/input/version is never reused',async()=>{const s=scenario();s.setHook({afterResponse:()=>{throw Error('synthetic crash');}});await s.run();s.setHook(null);const pending=Object.values(latest(s.path).stored.data.stages)[0];const result=await s.run({protocol:{prepare:()=>{throw Error('must not resend');},recover:async()=>({status:'COMPLETED',request_id:'different',input_hash:pending.input_hash,stage:pending.stage,versions_hash:hash({driver_contract:'SYNTHETIC_STAGE_OPERATION_V1'}),artifact:s.remote.get(pending.request_id)})}});assert.equal(result.status,'PROJECT_COMPOSITION_STAGE_FAILED');assert.match(result.errors[0].message,/STAGE_DURABLE_RESULT_BINDING/);assert.equal(s.calls.PROJECT_COMPOSITION,1);});
test('extended PostgreSQL adapter uses transactional stage operations; failure prevents dispatch (mock transport only)',async()=>{
 for(const fail of [false,true]){
  let revision=0,sends=0,acknowledged=false;const sqlCalls=[];
  const runId='10000000-0000-4000-8000-000000000001',attemptId='30000000-0000-4000-8000-000000000001';
  const store=createLabPostgresReviewCheckpoint({labOnly:true,stageMode:true,runId,attemptId,transport:async sql=>{sqlCalls.push(sql);if(sql.includes('append_stage_state')){if(fail)throw Error('SYNTHETIC_COMMIT_FAILURE');acknowledged=true;return ++revision;}return 'synthetic-lease';}});
  const send=()=>{assert.equal(acknowledged,true);sends++;};
  const operation=store.exclusive(async io=>{await io.write({version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings:{run_id:runId,attempt_id:attemptId,code_version:'a'.repeat(64)},sources:{},graph_id:'synthetic-graph',stages:{},review_state:null,final:null});send();});
  if(fail)await assert.rejects(operation,/SYNTHETIC_COMMIT_FAILURE/);else await operation;
  assert.equal(sends,fail?0:1);assert.ok(sqlCalls[0].includes('create_stage_attempt'));assert.ok(sqlCalls[0].includes('multiplan_recovery.acquire'));assert.ok(sqlCalls[0].includes('append_stage_state'));
 }
});

// Synthetic source fixtures and semantic replies; existing curricular gates run.
function contextStore(){
 let state=null,writes=0,fault=null;
 return {get state(){return state;},get writes(){return writes;},setFault:x=>{fault=x;},
  exclusive:async fn=>fn({read:async()=>structuredClone(state),write:async data=>{
   if(fault==='BEFORE_COMMIT')throw Error('SYNTHETIC_CONTEXT_PERSISTENCE_FAILURE');
   state={data:structuredClone(data),digest:hash(data)};writes++;
   if(fault==='AFTER_COMMIT')throw Error('SYNTHETIC_CONTEXT_RESPONSE_LOST');
  }})};
}
const scope={owner:'synthetic-owner',run_id:'synthetic-run',versions:{driver_contract:'SYNTHETIC_STAGE_OPERATION_V1'}};
test('canonical context: one immutable write, identical reread and idempotent reordered JSON',async()=>{
 const sources=fixture().src,store=contextStore(),before=hash(sources);
 const record=await openCanonicalRecoveryContext({...scope,store,sources,initialize:true});
 assert.equal(record.sources_hash,before);assert.equal(store.writes,1);
 const reordered=Object.fromEntries(Object.entries(sources).reverse());
 assert.deepEqual(await openCanonicalRecoveryContext({...scope,store,sources:reordered,initialize:true}),record);
 assert.deepEqual(await openCanonicalRecoveryContext({...scope,store}),record);
 assert.equal(store.writes,1);assert.equal(hash(sources),before);
 assert.throws(()=>{record.sources.constraints.original_context='changed';},TypeError);
});
test('canonical context rejects another owner/run/version, changed curriculum and corrupted hash',async()=>{
 const sources=fixture().src,store=contextStore();await openCanonicalRecoveryContext({...scope,store,sources,initialize:true});
 for(const patch of [{owner:'other'},{run_id:'other'},{versions:{driver_contract:'OTHER'}}])await assert.rejects(openCanonicalRecoveryContext({...scope,store,...patch}),/MISMATCH/);
 const changed=structuredClone(sources);changed.methodology.methodology_decision_id+='-changed';
 await assert.rejects(openCanonicalRecoveryContext({...scope,store,sources:changed}),/IMMUTABLE/);
 const curriculumChanged=structuredClone(sources);curriculumChanged.curriculum.pdas[0].pda_official+=' changed';
 curriculumChanged.curriculum.snapshot_hash=snapshotHash(curriculumChanged.curriculum);
 await assert.rejects(openCanonicalRecoveryContext({...scope,store,sources:curriculumChanged}),/IMMUTABLE/);
 store.state.data.sources_hash='0'.repeat(64);store.state.digest=hash(store.state.data);
 await assert.rejects(openCanonicalRecoveryContext({...scope,store}),/CORRUPT/);assert.equal(store.writes,1);
});
test('canonical context never invents missing sources or trusts a broken source hash',async()=>{
 const store=contextStore();await assert.rejects(openCanonicalRecoveryContext({...scope,store}),/NOT_PERSISTED/);
 const sources=structuredClone(fixture().src);sources.curriculum.snapshot_hash='0'.repeat(64);
 await assert.rejects(openCanonicalRecoveryContext({...scope,store,sources,initialize:true}),/SOURCE_HASH/);
 assert.equal(store.writes,0);
});
test('shadow restores full original sources from independent atomic context, not attempt sources',async()=>{
 const s=scenario(),contextPath=mkdtempSync(join(tmpdir(),'multiplan-canonical-context-'));
 const canonicalContext={store:createLocalReviewCheckpoint(contextPath),initialize:true};
 assert.equal((await s.run({canonicalContext})).status,'READY_FOR_TEACHER');
 assert.equal(readdirSync(contextPath).filter(x=>/^state-\d+\.json$/.test(x)).length,1);
 const before={...s.calls},expectedSources=structuredClone(s.f.src);s.f.src=undefined;
 const restored=await s.run({canonicalContext:{store:createLocalReviewCheckpoint(contextPath)}});
 assert.equal(restored.status,'READY_FOR_TEACHER');assert.deepEqual(s.calls,before);
 assert.deepEqual(latest(contextPath).stored.data.sources,expectedSources);
 assert.equal(latest(s.path).stored.data.bindings.canonical_context_hash,hash(latest(contextPath).stored.data));
});
test('shadow canonical persistence failure prevents all provider calls; lost COMMIT reply reuses record',async()=>{
 for(const fault of ['BEFORE_COMMIT','AFTER_COMMIT']){
  const s=scenario(),store=contextStore();store.setFault(fault);
  const canonicalContext={store,initialize:true};await assert.rejects(s.run({canonicalContext}),/SYNTHETIC_CONTEXT/);
  assert.equal(Object.values(s.calls).reduce((a,b)=>a+b,0),0);
  const writes=store.writes;store.setFault(null);
  assert.equal((await s.run({canonicalContext})).status,'READY_FOR_TEACHER');
  assert.equal(store.writes,fault==='AFTER_COMMIT'?writes:1);
 }
});
test('canonical context plus PENDING stage resumes only by original ID, never resends',async()=>{
 const s=scenario(),store=contextStore(),canonicalContext={store,initialize:true};
 s.setHook({afterReservation:()=>{throw Error('synthetic interruption');}});await s.run({canonicalContext});
 const pending=Object.values(latest(s.path).stored.data.stages)[0];s.setHook(null);
 const result=await s.run({canonicalContext});assert.notEqual(result.status,'READY_FOR_TEACHER');
 assert.equal(s.calls.PROJECT_COMPOSITION,0);
 assert.equal(Object.values(latest(s.path).stored.data.stages)[0].request_id,pending.request_id);
 assert.equal(store.writes,1);
});
test('independent context cannot be backfilled from an existing attempt; gate revalidation still rejects',async()=>{
 const s=scenario(),store=contextStore(),canonicalContext={store,initialize:true};
 await s.run({canonicalContext});const before={...s.calls};
 await assert.rejects(s.run({canonicalContext:{store:contextStore()}}),/NOT_PERSISTED/);
 const current=latest(s.path),review=current.stored.data.review_state;
 review.data.snapshot.semantic.findings[0].status='FAIL';
 review.data.snapshot.semantic_hash=hash(review.data.snapshot.semantic);review.digest=hash(review.data);
 current.stored.digest=hash(current.stored.data);writeFileSync(join(s.path,current.name),JSON.stringify(current.stored));
 await assert.rejects(s.run({canonicalContext}),/GATE_REJECTED/);assert.deepEqual(s.calls,before);
});
test('canonical context forbids aliasing the attempt directory through another store instance',async()=>{
 const s=scenario();await assert.rejects(s.run({canonicalContext:{store:createLocalReviewCheckpoint(s.path),initialize:true}}),/INDEPENDENT_STORE_REQUIRED/);
 assert.equal(Object.values(s.calls).reduce((a,b)=>a+b,0),0);
});
test('canonical context with UNKNOWN provider operation reads same request_id and never resends',async()=>{
 const s=scenario(),store=contextStore(),canonicalContext={store,initialize:true};let sends=0,reads=0,originalId;
 s.drivers.sessionReview=createSessionGraphDrivers({endpoint:'https://offline.invalid/plan-project-blueprint-v1-shadow',token:'synthetic-'.repeat(8),maxPolls:1,sleep:async()=>{},fetchImpl:async(_u,o)=>{
  const b=JSON.parse(o.body);
  if(b.task==='EVIDENCE_READ'){reads++;assert.equal(b.request_id,originalId);return Response.json({status:'PENDING'},{status:202});}
  sends++;originalId=b.request_id;throw TypeError('synthetic response loss');
 }}).sessionReview;
 assert.notEqual((await s.run({canonicalContext,providerOperations:true})).status,'READY_FOR_TEACHER');
 const before={...s.calls};assert.equal(latest(s.path).stored.data.provider_operations[originalId].state,'UNKNOWN');
 assert.notEqual((await s.run({canonicalContext,providerOperations:true})).status,'READY_FOR_TEACHER');
 assert.equal(sends,1);assert.ok(reads>0);assert.deepEqual(s.calls,before);assert.equal(store.writes,1);
});
