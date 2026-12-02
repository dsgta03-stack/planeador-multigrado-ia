import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runWorkedV2,literalSpan} from './prototype.mjs';
import {createSplitCriticalReview} from '../pipeline-v1/session-provider-split-critical.mjs';
import {buildCriticalClaimsReviewRequest} from '../pipeline-v1/critical-audit.mjs';

// All positive judgments below are synthetic transport/contract fixtures.
// They do not certify authentic pedagogy or the remote model's reliability.
function scenario(n){
 const pdas=Array.from({length:n},(_,i)=>({pda_id:`SYNTHETIC_${i}`,grade:i%6+1,
  field:['Lenguajes','Saberes y Pensamiento Científico','Ética Naturaleza y Sociedades','De lo Humano y lo Comunitario'][i%4],
  pda_official:`Analiza la relación del caso sintético ${i}.`,verification_status:'Verificado'}));
 const claims=pdas.map((p,i)=>({pda_id:p.pda_id,grade:p.grade,official_pda:p.pda_official,
  session_number:1,activity_id:`synthetic_activity_${i}`,student_action:'Comparan los datos de dos registros y justifican la relación en una tabla.',
  evidence:'Tabla prevista con datos, comparación y justificación.',activity_evidence:'Registro previsto.',assessment_criteria:['Justifica la relación.']}));
 return {claims,input:{constraints:{grades:[1,2,3,4,5,6],selected_pda_ids:pdas.map(p=>p.pda_id)},
  curriculum:{schema_version:'CURRICULUM_SNAPSHOT_V1',corpus_version_or_provenance:'SYNTHETIC CONTRACT ONLY',pdas},
  methodology:{selected_id:'synthetic'},blueprint:{blueprint_id:'synthetic',final_outcome:{functional_requirements:[]}},graph:{sessions:[]}}};
}
function syntheticInvoke(request){
 if(request.phase==='INVENTORY')return request.official_pdas.map(p=>({pda_id:p.pda_id,components:[{
  component_id:'whole',spans:[literalSpan(p.official_pda_text,p.official_pda_text)],relationship:'REQUIRED',relationship_group:'',condition_quote:''}]}));
 return request.claims.map(c=>({...identity(c),inventory_complete:true,relationships_preserved:true,
  checks:request.inventories.find(i=>i.pda_id===c.pda_id).components.map(x=>({component_id:x.component_id,verdict:'SUFFICIENT',
   action_quote:c.student_action,evidence_field:'evidence',evidence_quote:c.evidence,
   planned_operation:c.student_action,learning_evidence:c.evidence,operation_is_concrete:true,evidence_is_evaluable:true,
   scope_satisfied:true,not_generic_declaration:true,reason:'SYNTHETIC semantic verdict; only contract compatibility is tested.'}))}));
}
const identity=c=>({pda_id:c.pda_id,grade:c.grade,activity_id:c.activity_id,session_number:c.session_number});

for(const n of [1,2,7,25])test(`SYNTHETIC dynamic ${n} PDAs, multiple fields and grades: two batched contract calls`,async()=>{
 const s=scenario(n),calls=[],before=structuredClone(s);
 const result=await runWorkedV2({...s,invoke:async r=>{calls.push(r);return syntheticInvoke(r);}});
 assert.equal(result.status,'PASS');assert.equal(result.diagnostics.length,n);assert.equal(calls.length,2);
 assert.equal(calls[0].official_pdas.length,n);assert.deepEqual(s,before);
 assert.equal(calls[1].purpose,'PLANNED_LEARNING');
});
const historical=JSON.parse(readFileSync(new URL('../pipeline-v1/tests/fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8')).records.filter(x=>x.kind==='INPUT');
for(const {record:r} of historical)test(`${r.pda_id}: historical incomplete plan does not gain approval through V1 PASS replay`,async()=>{
 const s=scenario(1);s.claims=[r.reviewer_claim];s.input.constraints.selected_pda_ids=[r.pda_id];
 s.input.curriculum.pdas=[{pda_id:r.pda_id,grade:r.grade,pda_official:r.official_pda_text,verification_status:'Verificado'}];
 // Source envelope is reconstructed for contract testing, not an authentic snapshot.
 const result=await runWorkedV2({...s,invoke:async q=>q.phase==='INVENTORY'?syntheticInvoke(q):[{...identity(r.reviewer_claim),status:'PASS',component_checks:[]} ]});
 assert.notEqual(result.status,'PASS');assert.equal(result.diagnostics[0].pda_id,r.pda_id);
});
for(const {record:r} of historical)test(`${r.pda_id}: an asserted sufficient component with its missing official phrase as witness is rejected locally`,async()=>{
 const s=scenario(1);s.claims=[r.reviewer_claim];s.input.constraints.selected_pda_ids=[r.pda_id];
 s.input.curriculum.pdas=[{pda_id:r.pda_id,grade:r.grade,pda_official:r.official_pda_text,verification_status:'Verificado'}];
 const result=await runWorkedV2({...s,invoke:async q=>{
  const rows=syntheticInvoke(q);
  if(q.phase==='ASSESSMENT')rows[0].checks[0].action_quote=r.grade===5?'en la salud':'en casa y escuela';
  return rows;
 }});
 assert.equal(result.status,'NOT_EVALUABLE');assert.equal(result.diagnostics[0].VALID_QUOTE,false);
});
test('structured omission verdict rejects historical fifth-grade plan with health absent',async()=>{
 const r=historical.find(x=>x.record.grade===5).record,s=scenario(1);s.claims=[r.reviewer_claim];
 s.input.constraints.selected_pda_ids=[r.pda_id];s.input.curriculum.pdas=[{pda_id:r.pda_id,grade:5,pda_official:r.official_pda_text,verification_status:'Verificado'}];
 const result=await runWorkedV2({...s,invoke:async q=>{const rows=syntheticInvoke(q);if(q.phase==='ASSESSMENT')rows[0].checks[0].verdict='INSUFFICIENT';return rows;}});
 assert.equal(result.status,'FAIL');assert.equal(result.diagnostics[0].session_number,5);
});
for(const defect of ['unavailable','contradictory','missing','quote','evidence','generic','scope','coverage','hashsource','alternative'])test(`fail closed for ${defect}`,async()=>{
 const s=scenario(1);
 if(defect==='generic')s.claims[0].student_action=s.claims[0].official_pda;
 if(defect==='hashsource')s.input.curriculum.pdas[0].verification_status='unverified';
 const result=await runWorkedV2({...s,invoke:async q=>{
  if(defect==='unavailable')throw Error('provider unavailable');
  const rows=syntheticInvoke(q);
  if(q.phase==='INVENTORY'&&defect==='coverage')rows[0].components[0].spans=[literalSpan(q.official_pdas[0].official_pda_text,'Analiza')];
  if(q.phase==='ASSESSMENT'){
   const c=rows[0].checks[0];
   if(defect==='contradictory')c.verdict='CONTRADICTORY';if(defect==='missing')rows[0].checks=[];
   if(defect==='quote')c.action_quote='Not in the claim';if(defect==='evidence')c.evidence_quote='';
   if(defect==='scope')c.scope_satisfied=false;if(defect==='alternative')c.verdict='NOT_APPLICABLE';
  }return rows;
 }});
 assert.notEqual(result.status,'PASS');assert.ok(result.diagnostics.length);
});
test('grades 1–4 remain transversal with only grade 5/6 selected PDA and no invented attribution',async()=>{
 const s=scenario(2);s.input.curriculum.pdas.forEach((p,i)=>p.grade=i+5);s.claims.forEach((c,i)=>c.grade=i+5);
 const result=await runWorkedV2({...s,invoke:syntheticInvoke});
 assert.equal(result.status,'PASS');assert.deepEqual([...new Set(result.diagnostics.map(d=>d.grade))],[5,6]);
});
test('missing connection and foreign claim are unavailable, never implicit approval',async()=>{
 const s=scenario(1);assert.equal((await runWorkedV2(s)).status,'NOT_EVALUABLE');
 s.claims[0].pda_id='FOREIGN';assert.equal((await runWorkedV2({...s,invoke:syntheticInvoke})).status,'NOT_EVALUABLE');
});
test('future planned operation and expected evidence need no historical student artifacts (synthetic contract only)',async()=>{
 const s=scenario(1);
 s.claims[0].student_action='El alumnado comparará dos registros y justificará la relación en una tabla durante la actividad.';
 s.claims[0].evidence='Se prevé una tabla con datos, comparación y justificación evaluables.';
 const requests=[];
 const result=await runWorkedV2({...s,invoke:async request=>{requests.push(request);return syntheticInvoke(request);}});
 assert.equal(result.status,'PASS');assert.ok(requests.every(r=>r.purpose==='PLANNED_LEARNING'));
 assert.match(requests[1].instruction,/No exijas clase impartida/);
});
test('real split transport sends versioned V2 requests and validates returned input hashes, using simulated fetch only',async()=>{
 const s=scenario(2);s.input.graph.sessions=[{session_number:1,stage_ids:[],activities:s.claims.map(c=>({activity_id:c.activity_id,
  evidence:c.activity_evidence,assessment_criteria:c.assessment_criteria,grade_participation:[{grade:c.grade,
   student_action:c.student_action,evidence:c.evidence,pda_mobilization:[{pda_id:c.pda_id,status:'WORKED'}]}]}))}];
 const sent=[];const driver=createSplitCriticalReview({endpoint:'https://test.invalid/edge',token:'synthetic'.repeat(8),durableEvidence:false,minIntervalMs:0,
  fetchImpl:async(_url,init)=>{const b=JSON.parse(init.body);sent.push(b);
   return new Response(JSON.stringify({output:{input_hash:b.input_hash,worked_v2_results:syntheticInvoke(b.prompt)}}),{status:200});}});
 const result=await driver.workedV2Review({input:s.input,request:buildCriticalClaimsReviewRequest(s.input)});
 assert.equal(result.status,'PASS');assert.equal(sent.length,2);assert.ok(sent.every(b=>b.task==='REVIEW'));
 assert.ok(sent.every(b=>b.prompt.purpose==='PLANNED_LEARNING'&&b.response_schema));
 assert.notEqual(sent[0].input_hash,sent[1].input_hash);
});
