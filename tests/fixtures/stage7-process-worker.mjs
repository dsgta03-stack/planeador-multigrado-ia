// Disposable LOCAL proof only. Never imported by an HTTP route.
import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fixture,blueprintReview,criticalReview,sessionReview} from './stage-recovery-synthetic.mjs';
import {hash} from '../../shadow/project-blueprint-v1/contracts.mjs';
import {generateShadow} from '../../shadow/project-blueprint-v1/shadow.mjs';
import {buildProjectCandidatePool} from '../../shadow/project-composition-v1/candidate-pool.mjs';
import {compileProjectCompositionProposal} from '../../shadow/project-composition-v1/proposal.mjs';
import {runShadowPipeline} from '../../shadow/pipeline-v1/pipeline.mjs';
import {createSplitCriticalReview} from '../../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {createLocalReviewCheckpoint} from '../../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {createLabPostgresTransport,createLabPostgresReviewCheckpoint} from '../../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createLabPostgresCanonicalContext} from '../../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';
import {verifyExistingRecoveryOwner} from '../../lib/v0125/recovery-ownership.mjs';
import {createExperimentalPrivateResumer} from '../../shadow/pipeline-v1/experimental-private-resume.mjs';
import {createIsolatedOwnershipBoundary} from '../../scripts/stage7-validation-contract.mjs';
import {createV18PrivateScopeFactory} from '../../scripts/stage7-private-transport.mjs';
import {createV18Primitives} from '../../artifacts/recovery-stage7-v18-canonical-worker/v18-primitives.mjs';
import postgres from '../../artifacts/preflight-tools/deno-cache/npm/registry.npmjs.org/postgres/3.4.3/src/index.js';
const cfg=JSON.parse(readFileSync(process.argv[2],'utf8')),mode=process.argv[3],initial=mode.startsWith('initial');
const remoteDirectory=cfg.remoteDirectory??cfg.directory;
console.error=()=>{}; // Do not copy synthetic curricular payloads into the proof log.
globalThis.fetch=()=>{throw Error('REAL_NETWORK_FORBIDDEN');};
const event=x=>appendFileSync(join(cfg.directory,'events.jsonl'),JSON.stringify({pid:process.pid,...x})+'\n');
if(cfg.sharedCanonical){
 // Existing server Auth boundary, with LOCAL simulated Auth/RLS responses.
 // cfg.actor is a private fixture principal, never a browser-supplied owner.
 const identity=await verifyExistingRecoveryOwner({authorization:'Bearer synthetic-test-only',publishableKey:'sb_publishable_synthetic-test-only',run_id:cfg.runId,fetchImpl:async url=>url.includes('/auth/')?Response.json({id:cfg.actor}):Response.json([{run_id:cfg.runId,user_id:cfg.actor}])});
 cfg.actor=identity.owner;event({boundary:'SIMULATED_AUTH_OWNERSHIP_VERIFIED'});
}
const base=createLabPostgresTransport({...cfg,labOnly:true});
const transport=async(...args)=>{const r=await base(...args);if(mode==='resume-corrupt'&&r?.payload)r.payload+='corrupt';return r;};
const head=()=>base(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${cfg.attemptId}'));`);
let injected=false;
const hooks={
 disableHeartbeat:false,
 beforeCommit(data){if(!injected&&mode==='initial-write-failure'&&data.review_state?.data?.families.METHODOLOGY?.status==='PENDING'){injected=true;return 'ROLLBACK_ERROR';}},
 afterCommit(data){
  const family=data.review_state?.data?.families.METHODOLOGY;
  if(family&&mode==='initial-result-commit-crash'&&data.provider_operations?.[family.request_id]?.state==='COMPLETED'){event({boundary:'RESULT_COMMITTED_PROCESS_EXIT',request_id:family.request_id});process.exit(75);}
  if(family?.status==='PENDING'&&mode==='initial-pending-crash'){event({boundary:'PENDING_COMMITTED',request_id:family.request_id});process.exit(73);}
  if(!injected&&mode==='initial-result-commit-loss'&&family&&data.provider_operations?.[family.request_id]?.state==='COMPLETED'){
   injected=true;event({boundary:'RESULT_COMMITTED_REPLY_LOST',request_id:family.request_id});throw Error('SYNTHETIC_COMMIT_REPLY_LOST');
  }
 }
};
const store=createLabPostgresReviewCheckpoint({transport,attemptId:cfg.attemptId,runId:cfg.runId,resume:!initial,leaseSeconds:6,labOnly:true,stageMode:true,testHooks:hooks});
const versions={driver_contract:'STAGE7_PROCESS_PROOF_V1',...(cfg.sharedCanonical?{canonical_store:'POSTGRES_CANONICAL_V1'}:{}),...(mode==='resume-version'?{driver_contract:'INCOMPATIBLE'}:{})};
// A resumed worker MUST NOT call fixture() or reconstruct sources/proposals.
const f=initial?fixture():null;
const split=createSplitCriticalReview({endpoint:'https://offline.invalid/test',token:'synthetic-only-'.repeat(5),minIntervalMs:0,pollIntervalMs:0,maxPolls:1,sleep:async()=>{},fetchImpl:async(_url,o)=>{
 const b=JSON.parse(o.body),file=join(remoteDirectory,b.request_id+'.result.json');
 if(b.task==='EVIDENCE_READ'){
  event({kind:'read',request_id:b.request_id});
  return existsSync(file)?Response.json(JSON.parse(readFileSync(file,'utf8'))):Response.json({status:'PENDING'},{status:202});
 }
 const stage=b.prompt.review_focus,saved=await head(),state=JSON.parse(saved.payload).data;
 const family=state.review_state?.data?.families[stage],operation=state.provider_operations?.[b.request_id];
 if(family?.status!=='PENDING'||family.request_id!==b.request_id||operation?.state!=='SENT')throw Error('DISPATCH_WITHOUT_COMMITTED_ID');
 // A stable request ID may be submitted exactly once in the simulated provider.
 writeFileSync(join(remoteDirectory,b.request_id+'.sent'),stage,{flag:'wx'});
 event({kind:'send',stage,request_id:b.request_id,commit_observed:true,revision:saved.revision});
 if(stage==='FUNCTIONAL'&&['resume-blocked','resume-private-blocked'].includes(mode)){
  event({boundary:'FUNCTIONAL_BLOCKED'});
  while(!existsSync(join(cfg.directory,'unblock')))await new Promise(r=>setTimeout(r,50));
 }
 if(stage==='METHODOLOGY'&&mode==='initial-fetch-unknown')throw TypeError('synthetic fetch failed');
 const request={input_hash:b.input_hash,claims:{worked:[],methodology_links:[],functional_links:[],...b.prompt.claims}};
 const audit=criticalReview({request}),key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[stage];
 const result=stage==='METHODOLOGY'&&mode==='initial-503'?{http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503}}:{http_status:200,body:{output:{input_hash:b.input_hash,[key]:audit[key]}}};
 writeFileSync(file,JSON.stringify(result),{flag:'wx'});
 if(stage==='METHODOLOGY'&&mode==='initial-response-crash'){event({boundary:'REMOTE_RESULT_SAVED',request_id:b.request_id});process.exit(74);}
 if(stage==='METHODOLOGY'&&mode==='initial-fetch-loss')throw TypeError('synthetic response lost');
 return Response.json({request_id:b.request_id},{status:202});
}}).sessionCriticalReview;
const drivers={
 projectCompositionProvider:async()=>{if(!f)throw Error('UNEXPECTED_REGENERATION');return {composition:compileProjectCompositionProposal(f.composition,f.src,buildProjectCandidatePool(f.src))};},
 blueprintRunner:async(sources,{blueprintOptions})=>{if(!f)throw Error('UNEXPECTED_REGENERATION');return generateShadow(sources,{...blueprintOptions,constructionPlan:f.plan,authoringCompact:true},async(task,input)=>{event({inner_blueprint_task:task});return {output:task==='REVIEW'?blueprintReview(input):f.compact,telemetry:{}};});},
 sessionAuthor:async()=>{if(!f)throw Error('UNEXPECTED_REGENERATION');return {proposal:f.proposal};},
 sessionReview:async ctx=>({semantic:sessionReview(ctx),provider:{request_id:'synthetic-sgs'}}),
 sessionCriticalReview:split
};
const protocol={
 prepare:async({stage,input_hash,invoke})=>{
  const request_id='stage7-'+randomUUID();
  return {request_id,invoke:async()=>{
   const saved=await head(),r=Object.values(JSON.parse(saved.payload).data.stages).find(r=>r.request_id===request_id);
   if(r?.operation!=='PENDING')throw Error('STAGE_DISPATCH_WITHOUT_COMMIT');
   event({kind:'send',stage,request_id,commit_observed:true,revision:saved.revision});
   const artifact=await invoke();writeFileSync(join(remoteDirectory,request_id+'.stage.json'),JSON.stringify({status:'COMPLETED',stage,request_id,input_hash,versions_hash:hash(versions),artifact}),{flag:'wx'});return artifact;
  }};
 },
 recover:async({request_id})=>{event({kind:'read',request_id});const path=join(remoteDirectory,request_id+'.stage.json');return existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{status:'PENDING'};}
};
try{
 const contextTransport=mode==='initial-canonical-write-failure'?(sql=>base(sql,{beforeCommitSql:sql.includes('put_canonical_context')?'SELECT 1/0;':''})):mode==='resume-canonical-absent'?(async()=>null):mode==='resume-canonical-corrupt'?(async sql=>{const row=await base(sql);return row?{...row,payload:row.payload+' '}:row;}):base;
 const canonicalStore=cfg.sharedCanonical?createLabPostgresCanonicalContext({transport:contextTransport,runId:cfg.runId,attemptId:cfg.attemptId,labOnly:true}):createLocalReviewCheckpoint(join(cfg.directory,'canonical'));
 let result;
 if(mode.startsWith('resume-private')){
  const boundary=createIsolatedOwnershipBoundary({target:{project_ref:'uttzuegoegquowakyfoh',url:'https://uttzuegoegquowakyfoh.supabase.co',database_host:'db.uttzuegoegquowakyfoh.supabase.co',sslmode:'verify-full',authorized_isolated:true},publishableKey:'sb_publishable_synthetic',fetchImpl:async url=>url.includes('/auth/')?Response.json({id:cfg.actor}):Response.json([{run_id:cfg.runId,user_id:cfg.actor}])});
  const readEvidence=async op=>{
   const file=join(remoteDirectory,op.request_id+'.result.json');if(!existsSync(file))return null;
   return {...op,committed:true,result:JSON.parse(readFileSync(file,'utf8'))};
  };
  let openPrivateScope=async()=>({transport:contextTransport,store,drivers,protocol,readDurableResult:readEvidence});
  if(cfg.privateTransport){
   const primitives=createV18Primitives({env:{get:()=> 'postgres://multiplan_stage7_lab_login:SYNTHETIC@db.uttzuegoegquowakyfoh.supabase.co/postgres'},fetchImpl:()=>{throw Error('REAL_AUTH_NETWORK_FORBIDDEN');},postgres:(_url,opts)=>{
    if(opts.ssl?.rejectUnauthorized!==true)throw Error('TLS_POLICY_REQUIRED');
    const client=postgres({...opts,host:'127.0.0.1',port:cfg.port,database:cfg.database,username:'stage7_lab_context_worker',password:'synthetic-local-only',ssl:{...opts.ssl,ca:readFileSync(cfg.tlsCertPath,'utf8')}});
    const begin=client.begin;client.begin=fn=>begin(async tx=>{const [secure]=await tx.unsafe('SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()');if(secure?.ssl!==true)throw Error('TLS_REQUIRED');event({boundary:'REAL_POSTGRES_TLS_VERIFIED',driver:'postgres@3.4.3',restricted_login:true});return fn(tx);});return client;
   }});
   const v18={asWorker:(actor,fn)=>primitives.asWorker(actor,fn)};
   openPrivateScope=createV18PrivateScopeFactory({v18,drivers,protocol,readEvidence,expectedLoginRole:'stage7_lab_context_worker',leaseSeconds:6});
  }
  const resume=createExperimentalPrivateResumer({enabled:true,ownershipBoundary:boundary,versions,executionOptions:{graphId:cfg.graphId,maxSessionRepairs:0},openPrivateScope});
  const resumed=await resume({authorization:'Bearer synthetic-test-only',run_id:cfg.runId,attempt_id:cfg.attemptId});
  event({coordinator:resumed.status,reason:resumed.reason??null});result=resumed.result??{status:resumed.status};
 }else result=await runShadowPipeline({sources:f?.src,drivers,options:{graphId:cfg.graphId,maxSessionRepairs:0,stageRecovery:{labOnly:true,owner:cfg.actor,run_id:cfg.runId,attempt_id:cfg.attemptId,versions,store,protocol,providerOperations:true,canonicalContext:{store:canonicalStore,initialize:initial}}}});
 event({result:result.status,gate:result.session_gate?.status??null,critical:result.session_critical_gate?.status??null,graph_hash:result.session_graph?hash(result.session_graph):null,errors:result.errors?.map(x=>({stage:x.stage,code:x.code,message:x.message}))});
}catch(e){event({error:e.message});process.exitCode=2;}
