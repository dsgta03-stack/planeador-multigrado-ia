import test from 'node:test';
import assert from 'node:assert/strict';
import {createSplitCriticalReview} from '../session-provider-split-critical.mjs';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate} from '../critical-audit.mjs';
import {traceWorkedResults} from '../worked-critical-trace.mjs';

const token='test-provider-secret-'.repeat(4);
const official='Explica por qué el agua cambia de estado y propone formas de cuidarla. '+ 'Texto oficial íntegro. '.repeat(120);
const action='Explica con el registro de observación por qué el agua se evapora y propone tapar el recipiente. '+ 'Acción completa. '.repeat(120);
function fixture(){
 const activity={activity_id:'session_4_activity_1',grade_participation:[
  {grade:6,student_action:action,evidence:'Registro con dibujos y razones.',pda_mobilization:[{pda_id:'p1',status:'WORKED'},{pda_id:'p2',status:'DEVELOPING'}]}
 ],evidence:'Cuaderno de observaciones.',assessment_criteria:['Explica con razones.'],contributes_to_artifact_ids:['artifact_session_4']};
 return {constraints:{},methodology:{},blueprint:{},curriculum:{pdas:[{pda_id:'p1',grade:6,pda_official:official},{pda_id:'p2',grade:6,pda_official:'Describe.'}]},graph:{sessions:[{session_number:4,activities:[activity]}]}};
}
async function review(input,request,status){
 const driver=createSplitCriticalReview({endpoint:'https://example.test/functions/review',token,durableEvidence:false,minIntervalMs:0,
  fetchImpl:async(_url,init)=>{
   const b=JSON.parse(init.body),focus=b.prompt.review_focus;
   const key=focus==='WORKED'?'worked_audits':focus==='METHODOLOGY'?'methodology_link_audits':'functional_link_audits';
   const rows=focus==='WORKED'?request.claims.worked.map(c=>({
    pda_id:c.pda_id,activity_id:c.activity_id,grade:c.grade,status,
    reason:status==='PASS'?'Acción demostrada.':'Falta la propuesta.',
    component_checks:[{component:'propuesta',satisfied:status==='PASS',exact_quote:status==='PASS'?'propone tapar el recipiente':''}],
    authorization:token,cookies:'private-cookie'
   })):[];
   return new Response(JSON.stringify({output:{input_hash:request.input_hash,[key]:rows}}));
  }});
 return (await driver.sessionCriticalReview({input,request})).audit;
}
for(const status of ['PASS','FAIL'])test(`WORKED diagnostics preserve exact texts and ${status} gate result`,async()=>{
 const input=fixture(),request=structuredClone(buildCriticalClaimsReviewRequest(input));
 request.claims.worked[0].headers={authorization:token,cookie:'private-cookie'};
 const original=console.error,logs=[];
 try{
  console.error=(marker,row)=>logs.push([marker,JSON.parse(row)]);
  const audit=await review(input,request,status);
  assert.equal(criticalClaimsGate(input,audit).status,status);
  assert.equal(logs.length,2);
  const [sent,result]=logs;
  assert.equal(sent[0],'[WORKED_CRITICAL_CLAIM_INPUT]');
  assert.equal(sent[1].official_pda_text,official);
  assert.equal(sent[1].repaired_student_action,action);
  assert.equal(sent[1].reviewer_claim.student_action,action);
  assert.equal(sent[1].evidence_text,'Registro con dibujos y razones.');
  assert.deepEqual(sent[1].artifact_ids,['artifact_session_4']);
  assert.deepEqual(sent[1].worked_applicability,request.claims.worked[0].applicability);
  assert.equal(result[0],'[WORKED_CRITICAL_CLAIM_RESULT]');
  assert.equal(result[1].status,status);
  assert.equal(result[1].session_number,4);
  assert.deepEqual(result[1].missing_components,status==='PASS'?[]:['propuesta']);
  assert.equal(result[1].extra_requirements_if_detectable,null);
  const text=JSON.stringify(logs);
  for(const forbidden of [token,'private-cookie','authorization','headers','cookies','"p2"'])assert.equal(text.includes(forbidden),false);
  console.error=()=>{throw Error('Log sink unavailable');};
  const withoutLogs=await review(input,request,status);
  assert.deepEqual(withoutLogs,audit);
  assert.equal(criticalClaimsGate(input,withoutLogs).status,status);
 }finally{console.error=original;}
});

test('no WORKED claims produce no diagnostic markers',async()=>{
 const input=fixture();
 input.graph.sessions[0].activities[0].grade_participation[0].pda_mobilization[0].status='DEVELOPING';
 const request=buildCriticalClaimsReviewRequest(input),original=console.error,logs=[];
 try{
  console.error=(...args)=>logs.push(args);
  await review(input,request,'PASS');
  assert.deepEqual(logs,[]);
 }finally{console.error=original;}
});

test('diagnostics redact credentials echoed inside provider text',()=>{
 const original=console.error,logs=[];
 try{
  console.error=(marker,row)=>logs.push(row);
  const claim={pda_id:'p1',activity_id:'a1',grade:6,session_number:4};
  traceWorkedResults({claims:[claim],rows:[{...claim,status:'FAIL',
   reason:`${token} Bearer hidden-value sb_secret_hiddenkey eyJabc.def.ghi`,component_checks:[]}],token});
  assert.equal(logs.length,1);
  for(const secret of [token,'hidden-value','sb_secret_hiddenkey','eyJabc.def.ghi'])assert.equal(logs[0].includes(secret),false);
 }finally{console.error=original;}
});
