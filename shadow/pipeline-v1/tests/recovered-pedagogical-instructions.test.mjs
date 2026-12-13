import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {PLANNED_WORKED_EVIDENCE_INSTRUCTION,PLANNED_SEQUENCE_INSTRUCTION} from '../../session-graph-v1/authoring.mjs';
import {SESSION_GRAPH_REVIEW_INSTRUCTION} from '../../session-graph-v1/reviewer.mjs';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate} from '../critical-audit.mjs';
import {createSplitCriticalReview} from '../session-provider-split-critical.mjs';

const path=process.env.MULTIPLAN_RECOVERED_PLAN_FIXTURE||new URL('../../../artifacts/recovered-plan-2108f54d/proposal-recovered.original.json',import.meta.url);
const available=existsSync(path);
const recovered=available?JSON.parse(readFileSync(path,'utf8')):null;
const testRecovered=(name,body)=>test(name,{skip:available?false:'Historical local artifact is unavailable'},body);
const evidence=JSON.parse(readFileSync(new URL('./fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8'));
function display(v){
 if(typeof v==='string'&&/[\u00c3\u00c2]/.test(v)&&[...v].every(c=>c.codePointAt(0)<=255)){
  const s=Buffer.from(v,'latin1').toString('utf8');
  if(!s.includes('\ufffd')&&Buffer.from(s,'utf8').toString('latin1')===v)return s;
 }
 if(Array.isArray(v))return v.map(display);
 if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,display(x)]));
 return v;
}
// Read-only decoded view, not the original compiled SessionGraph or a new plan.
const view=display(recovered);
const inputs=evidence.records.filter(x=>x.kind==='INPUT').map(x=>x.record);
function reviewInput(){
 return {constraints:{},methodology:{},blueprint:{methodology:{required_operations:[]},final_outcome:{functional_requirements:[]}},
  curriculum:{pdas:inputs.map(r=>({pda_id:r.pda_id,grade:r.grade,pda_official:r.official_pda_text}))},
  graph:{sessions:view.sessions.map(s=>({...s,stage_ids:[],activities:s.activities.map((a,i)=>({...a,
   activity_id:`session_${s.session_number}_activity_${i+1}`,methodology_operations:[],functional_requirement_ids:[]}))}))}};
}
testRecovered('historical source remains exact and the decoded claims match the recorded review inputs',()=>{
 assert.equal(hash(recovered),'2befcb7e108458eeaecbd47d155ad2afa59f1449a2d64a61cea56446cd84a5bf');
 const claims=buildCriticalClaimsReviewRequest(reviewInput()).claims.worked;
 for(const r of inputs){
  const c=claims.find(c=>c.pda_id===r.pda_id);
  assert.equal(c.student_action,r.repaired_student_action);assert.equal(c.evidence,r.evidence_text);
 }
});
testRecovered('real partial actions lack the documented health and home/school witnesses; directives forbid compensating them',()=>{
 const claims=buildCriticalClaimsReviewRequest(reviewInput()).claims.worked;
 const fifth=claims.find(c=>c.grade===5),sixth=claims.find(c=>c.grade===6);
 assert.doesNotMatch(fifth.student_action,/salud/);assert.match(fifth.official_pda,/salud/);
 assert.doesNotMatch(sixth.student_action,/\bcasa\b|\bescuela\b/);assert.match(sixth.official_pda,/casa y escuela/);
 assert.match(PLANNED_WORKED_EVIDENCE_INSTRUCTION,/sólo exige salud, ambiente, casa, escuela.*cuando los nombre el PDA/);
 assert.match(PLANNED_WORKED_EVIDENCE_INSTRUCTION,/redactar acuerdos, presentar un prototipo o declarar cumplimiento no la sustituye/);
});
testRecovered('recovered 90-minute workload reaches existing executability/time review, without a blanket duration rejection',()=>{
 assert.deepEqual(view.sessions.map(s=>s.activities.reduce((n,a)=>n+a.minutes,0)),[90,90,90,90,90]);
 const fourth=view.sessions[3].activities[0];assert.ok(fourth.execution.student_steps.length>0);
 assert.match(fourth.execution.student_steps.join(' '),/constru|Prototipos|prototipos|exposici/);
 assert.match(SESSION_GRAPH_REVIEW_INSTRUCTION,/SGS-010\/011 no apruebes por sumar minutos o contar pasos/);
 assert.match(SESSION_GRAPH_REVIEW_INSTRUCTION,/Tampoco rechaces una actividad larga o conjunta sólo por su duración/);
 assert.match(PLANNED_SEQUENCE_INSTRUCTION,/simultáneamente/);
 assert.match(PLANNED_SEQUENCE_INSTRUCTION,/No fuerces rotaciones/);
});
testRecovered('product links require described operations, not extra products, phases or retrospective evidence',()=>{
 assert.match(PLANNED_SEQUENCE_INSTRUCTION,/nombrar el producto, su ID o su destino no describe cómo/);
 assert.match(PLANNED_SEQUENCE_INSTRUCTION,/sin inventar materiales ni soluciones técnicas/);
 assert.match(PLANNED_SEQUENCE_INSTRUCTION,/No impongas un número fijo de actividades/);
 assert.match(PLANNED_WORKED_EVIDENCE_INSTRUCTION,/no presupongas que ocurrió/);
 assert.match(SESSION_GRAPH_REVIEW_INSTRUCTION,/no exigen pruebas de realización histórica/);
});
testRecovered('actual split reviewer transports exact historical actions plus the clarified planned-evidence policy',async()=>{
 const input=reviewInput(),request=buildCriticalClaimsReviewRequest(input),sent=[];
 const original=console.error;console.error=()=>{};
 try{
  const driver=createSplitCriticalReview({endpoint:'https://example.invalid/offline',token:'offline'.repeat(12),durableEvidence:false,minIntervalMs:0,
   fetchImpl:async(_url,init)=>{const b=JSON.parse(init.body);sent.push(b);
    const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[b.prompt.review_focus];
    // Injected omission judgments verify transport/gate propagation only.
    const rows=key==='worked_audits'?request.claims.worked.map(c=>({pda_id:c.pda_id,grade:c.grade,activity_id:c.activity_id,
     status:'FAIL',reason:'Explicit negative audit fixture, not a live semantic review',
     component_checks:[{component:c.official_pda,satisfied:false,exact_quote:''}]})):[];
    return Response.json({output:{input_hash:b.input_hash,[key]:rows}});
   }});
  const result=await driver.sessionCriticalReview({input,request});
  assert.equal(criticalClaimsGate(input,result.audit).status,'FAIL');
  assert.ok(sent[0].prompt.instruction.includes(PLANNED_WORKED_EVIDENCE_INSTRUCTION));
  assert.match(sent[0].prompt.instruction,/separa cláusulas sustantivas/);
  assert.deepEqual(sent[0].prompt.claims.worked,request.claims.worked);
  assert.match(sent[0].system,/evidencia prevista/);
  assert.ok(SESSION_GRAPH_REVIEW_INSTRUCTION.includes(PLANNED_WORKED_EVIDENCE_INSTRUCTION));
 }finally{console.error=original;}
});
