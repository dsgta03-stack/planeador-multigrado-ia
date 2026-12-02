// Independent lab worker. Synthetic providers; real compiler/gates and SQL.
import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {fixture,passCriticalReview} from './local-recovery-synthetic.mjs';
import {makeProjectComposition} from '../../../project-composition-v1/composition.mjs';
import {SGS} from '../../../session-graph-v1/catalog.mjs';
import {runShadowPipeline} from '../../pipeline.mjs';
import {createSplitCriticalReview} from '../../session-provider-split-critical.mjs';
import {createLabPostgresTransport,createLabPostgresReviewCheckpoint} from '../../lab-postgres-review-checkpoint.mjs';
const cfg=JSON.parse(readFileSync(process.argv[2],'utf8')),mode=process.argv[3];
console.error=()=>{}; // Synthetic curricular inputs need not be copied to logs.
const event=x=>appendFileSync(join(cfg.directory,'events.jsonl'),JSON.stringify({pid:process.pid,...x})+'\n');
const transport=createLabPostgresTransport({...cfg,labOnly:true});
const f=fixture();f.sources.constraints.selected_pda_ids=['p1','p3'];f.sources.curriculum.ltg=[];
const composition=makeProjectComposition({composition_id:'composition-local-recovery',methodology:{selected_id:f.sources.methodology.selected_id,catalog_version:f.sources.methodology.catalog_version},base:{origin:'AI_ORIGINAL',project_id:null,name:'Synthetic recovery fixture',purpose:'Protocol verification',central_product:'Muestra',compatibility:'DIRECT',reason:'Synthetic contract'},enrichments:[],references:[],grade_coverage:[{grade:1,mode:'BASE_PDA',pda_ids:['p1']},{grade:3,mode:'BASE_PDA',pda_ids:['p3']}],final_outcome:{name:'Muestra',purpose:'Protocol test',description:'Synthetic integrated output'},cohesion:{one_project_reason:'Single synthetic product',enrichment_boundary:'No enrichment'},rejected_options:[],ai_original_required:true},f.sources);
const initial=mode.startsWith('initial'),expected=initial?null:JSON.parse(readFileSync(join(cfg.directory,'expected.json'),'utf8'));
let injected=false;
const hooks={
 async beforeCommit(data){
  if(!injected&&mode==='initial-write-failure'&&data.families.METHODOLOGY?.status==='PENDING'){injected=true;event({boundary:'BEFORE_COMMIT_FAILURE'});return 'ROLLBACK_ERROR';}
 },
 async afterCommit(data){
  const s=data.snapshot;
  writeFileSync(join(cfg.directory,'expected.json'),JSON.stringify({graph_hash:s.graph_hash,blueprint_hash:s.blueprint_hash,composition_id:s.projectComposition.composition_id}));
  if(data.families.METHODOLOGY?.status==='PENDING'&&mode==='initial-crash-after-commit'){event({boundary:'AFTER_COMMIT_BEFORE_SEND'});process.exit(73);}
  if(data.families.METHODOLOGY?.status==='ACCEPTED'&&mode==='initial-crash-after-response'){event({boundary:'AFTER_RESPONSE_COMMIT'});process.exit(74);}
 }
};
const store=createLabPostgresReviewCheckpoint({transport,attemptId:cfg.attemptId,runId:cfg.runId,resume:!initial,leaseSeconds:cfg.leaseSeconds??3,retryFailedFamilies:true,labOnly:true,testHooks:hooks});
const split=createSplitCriticalReview({endpoint:'https://offline.invalid/test',token:'synthetic-not-a-credential-'.repeat(3),minIntervalMs:0,maxPolls:1,pollIntervalMs:0,sleep:async()=>{},fetchImpl:async(_url,init)=>{
 const b=JSON.parse(init.body),file=join(cfg.directory,b.request_id+'.json');
 if(b.task==='EVIDENCE_READ'){
  event({operation:'EVIDENCE_READ',request_id:b.request_id});
  return existsSync(file)?new Response(readFileSync(file,'utf8'),{status:200}):new Response('{}',{status:202});
 }
 const focus=b.prompt.review_focus;
 // Independent connection observes committed PENDING identity before dispatch.
 const id=cfg.attemptId;
 const head=await transport(`SELECT json_build_object('lab_result',multiplan_recovery.read_state('${id}'::uuid));`);
 const ledger=JSON.parse(head.payload).data.families[focus];
 if(ledger.status!=='PENDING'||ledger.request_id!==b.request_id)throw Error('DISPATCH_WITHOUT_COMMIT');
 event({operation:focus,request_id:b.request_id,commit_observed:true,revision:head.revision});
 if(focus==='METHODOLOGY'&&mode==='initial-pending')return new Response(JSON.stringify({request_id:b.request_id}),{status:202});
 if(focus==='METHODOLOGY'&&mode==='resume-blocked'){
  event({boundary:'BLOCKED_PROVIDER'});
  while(!existsSync(join(cfg.directory,'unblock')))await new Promise(r=>setTimeout(r,50));
 }
 const req={input_hash:b.input_hash,claims:{worked:[],methodology_links:[],functional_links:[],...b.prompt.claims}};
 const output=await passCriticalReview({request:req});
 const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[focus];
 const saved=focus==='METHODOLOGY'&&mode==='initial-failed'?{http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503}}:{http_status:200,body:{output:{input_hash:b.input_hash,[key]:output[key]}}};
 writeFileSync(file,JSON.stringify(saved),{flag:'wx'});
 return new Response(JSON.stringify({request_id:b.request_id}),{status:202});
 }});
const count=operation=>event({operation});
try{
 const result=await runShadowPipeline({sources:f.sources,drivers:{
  projectCompositionProvider:async()=>{count('composition');return {composition};},
  blueprintRunner:async()=>{count('blueprint');return f.blueprintEnvelope;},
  sessionAuthor:async()=>{count('author');return f.proposal;},
  sessionReview:async({request})=>{count('sgs');return {semantic:{input_hash:request.input_hash,findings:Object.keys(SGS).map(rule_id=>({rule_id,status:'PASS',scope:'synthetic protocol',observed:'synthetic response',expected:SGS[rule_id]}))},provider:{request_id:'sessiongraph-review-sgs-synthetic'}};},
  sessionCriticalReview:split.sessionCriticalReview
 },options:{graphId:'graph-local-recovery',maxSessionRepairs:0,localReviewRecovery:{owner:cfg.actor,project_id:cfg.runId,store,resume:!initial,retryFailedFamilies:true,expected}}});
 event({result:result.status,gate:result.session_gate?.status,critical:result.session_critical_gate?.status});
}catch(e){event({error:e.message});process.exitCode=2;}
