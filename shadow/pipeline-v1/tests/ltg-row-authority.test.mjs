import test from 'node:test';
import {sessionRejection} from '../experimental-private-resume.mjs';
import assert from 'node:assert/strict';
import {ltgFixture,useLtg} from '../../session-graph-v1/tests/pedagogical-fixture.mjs';
import {providerAuthoringShapeSchema,normalizeSessionGraphAuthoring,ltgExecutionErrors} from '../../session-graph-v1/authoring.mjs';
import {ltgSessionEligibility,ltgDecisionAuthority,assembleLtgDecisions,providerLtgRowSchema,assembleAuthoredLtg} from '../ltg-session-eligibility.mjs';
import {createSessionGraphDrivers} from '../session-provider.mjs';

function fixture(){
 const f=ltgFixture('CORE');useLtg(f);
 const s=f.proposal.sessions[0],b=f.blueprint.session_progression[0];
 f.proposal.sessions=[1,2,3,4,5].map(session_number=>({...structuredClone(s),session_number}));
 f.blueprint.session_progression=[1,2,3,4,5].map(session_number=>({...structuredClone(b),session_number,pda_focus:[1,4].includes(session_number)?['p1']:['p3']}));
 const matrix=ltgSessionEligibility(f),authority=ltgDecisionAuthority(matrix),raw=structuredClone(f.proposal);
 for(const session of raw.sessions){
  const row=authority.provider_rows.find(r=>r.session===session.session_number);
  if(row){session.ltg_decisions[0].row_id=row.row_id;delete session.ltg_decisions[0].project_id;session.ltg_decisions[0].decision=session.session_number===4?'USE':'NOT_RECOMMENDED';}
  else session.ltg_decisions=[];
  for(const a of session.activities){
   if(session.session_number!==4){a.ltg_use=[];a.ltg_activity_ids=[];}
   else for(const use of a.ltg_use){use.row_id=row.row_id;delete use.project_id;}
  }
 }
 return {f,matrix,authority,raw};
}
test('opaque rows are deterministic, selected and eligible only; engine resolves valid USE and local NOT_RECOMMENDED',()=>{
 const {f,matrix,authority,raw}=fixture(),before=structuredClone(raw);
 assert.deepEqual(authority,ltgDecisionAuthority(matrix));assert.deepEqual(authority.provider_rows.map(r=>r.session),[1,4]);
 assert.ok(authority.provider_rows.every(r=>r.project_id==='ltg1'&&r.role==='CORE'&&!r.row_id.includes('ltg1')));
 const out=assembleLtgDecisions(raw,matrix);assert.deepEqual(raw,before);
 assert.deepEqual(out.sessions.map(s=>s.ltg_decisions[0].decision),['NOT_RECOMMENDED','NOT_RECOMMENDED','NOT_RECOMMENDED','USE','NOT_RECOMMENDED']);
 assert.equal(out.sessions[3].activities[0].ltg_use[0].project_id,'ltg1');assert.ok(!JSON.stringify(out).includes('row_id'));
 assert.deepEqual(ltgExecutionErrors(normalizeSessionGraphAuthoring(out,f).sessions,f),[]);
 out.sessions[3].activities[0].ltg_use=[];out.sessions[3].activities[0].ltg_activity_ids=[];out.sessions[3].ltg_decisions[0].decision='NOT_RECOMMENDED';
 assert.ok(ltgExecutionErrors(out.sessions,f).includes('SGD-013 CORE disappeared'));
});
for(const mode of ['unknown','other-session','project-in-decision','project-in-use','foreign-project','fixed-row'])test('reject before normalization: '+mode,()=>{
 const {matrix,authority,raw}=fixture();
 if(mode==='unknown')raw.sessions[3].ltg_decisions[0].row_id='does-not-exist';
 if(mode==='other-session')raw.sessions[3].activities[0].ltg_use[0].row_id=authority.provider_rows[0].row_id;
 if(mode==='project-in-decision')raw.sessions[3].ltg_decisions[0].project_id='ltg1';
 if(mode==='project-in-use')raw.sessions[3].activities[0].ltg_use[0].project_id='ltg1';
 if(mode==='foreign-project')raw.sessions[3].ltg_decisions[0].project_id='not-selected';
 if(mode==='fixed-row')raw.sessions[1].ltg_decisions=[{row_id:authority.provider_rows[0].row_id,decision:'USE',reason:'Attempt'}];
 assert.throws(()=>assembleLtgDecisions(raw,matrix),/SESSION_PROVIDER_LTG_AUTHORITY/);
});
test('transport schema removes project_id from both decisions and uses without changing persisted schema',()=>{
 const {f}=fixture(),original=providerAuthoringShapeSchema(f),before=structuredClone(original),sent=providerLtgRowSchema(original),session=sent.properties.sessions.items;
 for(const item of [session.properties.ltg_decisions.items,session.properties.activities.items.properties.ltg_use.items]){
  assert.ok(!('project_id' in item.properties));assert.ok(!item.required.includes('project_id'));assert.ok(item.required.includes('row_id'));assert.equal(item.additionalProperties,false);
 }
 assert.deepEqual(original,before);
});
test('GENERATE and REPAIR actually send row-only schemas and resolve provider rows',async()=>{
 const {f,matrix,raw}=fixture(),ctx={sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},blueprint:f.blueprint,approval:f.approval,previous_proposal:f.proposal};let sent,output=transportDraft(raw);
 const drivers=createSessionGraphDrivers({endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'x'.repeat(64),durableEvidence:false,fetchImpl:async(_u,r)=>{sent=JSON.parse(r.body);return new Response(JSON.stringify({output}));}});
 const official='Compara acuerdos de organización del aula.';
 f.curriculum.pdas.find(row=>row.pda_id==='p1').pda_official=official;
 const approved=[{component_id:'c0-'+official.length,official_span:official}];
 ctx.pdaObligations={p1:{components:approved}};
 const result=await drivers.sessionAuthor(ctx);assert.equal(result.proposal.sessions[3].ltg_decisions[0].project_id,'ltg1');
 assert.deepEqual(sent.prompt.worked_coverage_policy.selected_pdas.find(row=>row.pda_id==='p1').approved_obligations,approved);
 assert.deepEqual(sent.prompt.ltg_decision_authority.forbidden_sessions,[2,3,5]);
 assert.deepEqual(sent.response_schema.properties.ltg_rows.items.properties.row_id.enum,['S1L1','S4L1']);
 const session=sent.response_schema.properties.sessions.items.properties;
 assert.ok(!session.ltg_decisions&&!session.activities.items.properties.ltg_use&&!session.activities.items.properties.ltg_activity_ids);
 assert.doesNotMatch(JSON.stringify(sent.prompt),/LTG_ROW_|Cada ltg_use indica project_id/);
 // Boundary rejection precedes normalization and any unrelated full-graph checks.
 ctx.compile_error={code:'SESSION_GRAPH_AUTHORING_INVALID',message:'SESSION_GRAPH_AUTHORING_CONTRACT: SGD-013 LTG decision/use mismatch session=4 project_id=ltg1 decision=USE concrete_use=absent'};
 output={status:'PROPOSAL',proposal:structuredClone(raw)};output.proposal.sessions[3].ltg_decisions[0].row_id='unknown';
 await assert.rejects(drivers.sessionRepair(ctx),/UNKNOWN_OR_NONLOCAL_ROW_ID/);
 assert.deepEqual(sent.prompt.worked_coverage_policy.selected_pdas.find(row=>row.pda_id==='p1').approved_obligations,approved);
 assert.match(sent.prompt.repair_completion_contract.rule,/si otra actividad válida conserva la cobertura integral/);
 assert.deepEqual(sent.response_schema.properties.proposal.properties.sessions.items.properties.ltg_decisions.items.properties.row_id.enum,['S1L1','S4L1']);
 assert.doesNotMatch(JSON.stringify(sent.prompt),/LTG_ROW_|Cada ltg_use indica project_id/);
 assert.ok(!('project_id' in sent.response_schema.properties.proposal.properties.sessions.items.properties.activities.items.properties.ltg_use.items.properties));
});

// A single eligible project in sessions 1 and 4. Session 5 has no PDA intersection.
function transportDraft(raw){
 const copy=structuredClone(raw);
 copy.ltg_rows=[];
 for(const s of copy.sessions){
  const uses=[];
  for(const [i,a] of s.activities.entries()){
   a.activity_key='activity_'+s.session_number+'_'+i;
   for(const {row_id,...use} of a.ltg_use)uses.push({...use,activity_key:a.activity_key});
   delete a.ltg_use;delete a.ltg_activity_ids;
  }
  for(const d of s.ltg_decisions)copy.ltg_rows.push({...d,row_id:'S'+s.session_number+'L1',uses});
  delete s.ltg_decisions;
 }
 return copy;
}
test('checkpoint 35 pattern: valid session 4 reference copied twice to an ineligible session cannot be reassigned',()=>{
 const {raw,matrix}=fixture(),s4=raw.sessions[3],s5=raw.sessions[4];
 const wrong=structuredClone(s4.activities[0].ltg_use[0]);
 s5.ltg_decisions=structuredClone(s4.ltg_decisions);
 s5.activities[0].ltg_use=[wrong,structuredClone(wrong)];
 const original=structuredClone(raw);
 assert.throws(()=>assembleLtgDecisions(raw,matrix),e=>e.code==='SESSION_GRAPH_AUTHORING_INVALID'&&e.rule==='SGD-013'&&/session=5 UNKNOWN_OR_NONLOCAL_ROW_ID/.test(e.message));
 const cp={stages:{a:{stage:'SESSION_AUTHORING',sequence:3,operation:'PENDING'}},provider_operations:{a:{family:'SESSION_AUTHORING',state:'COMPLETED'}}};
 const result={status:'SESSION_AUTHORING_FAILED',errors:[]};
 try{assembleLtgDecisions(raw,matrix);}catch(error){result.errors.push(error);}
 assert.equal(sessionRejection(result,cp,35).diagnosticCode,'R5_SESSION_SGD_013_REJECTED');
 cp.provider_operations.a.state='UNKNOWN';
 assert.equal(sessionRejection(result,cp,35),null);
 assert.deepEqual(raw,original);
});
test('compact decision binds only explicit local activities and derives the canonical verified IDs without mutating the draft',()=>{
 const {raw,matrix,f}=fixture(),draft=transportDraft(raw);
 draft.ltg_rows[1].row_id=' s4l1 ';
 const before=structuredClone(draft),assembled=assembleAuthoredLtg(draft,matrix);
 assert.deepEqual(draft,before);
 assert.equal(assembled.sessions.length,5);
 assert.deepEqual(assembled.sessions[3].activities[0].ltg_activity_ids,raw.sessions[3].activities[0].ltg_activity_ids);
 assert.equal(assembled.sessions[4].ltg_decisions[0].decision,'NOT_RECOMMENDED');
 assert.deepEqual(ltgExecutionErrors(assembled.sessions,f),[]);
});
test('refuse out-of-scope, unknown, ambiguous, omitted and conflicting references before normalization',()=>{
 const {raw,matrix}=fixture();
 for(const change of [
  (r,u)=>u.activity_key='activity_5_0',
  (r,u)=>u.activity_key='missing',
  (r,u)=>u.activity_id='not-selected',
  (r,u)=>u.project_id='ltg1',
  (r,u)=>r.row_id='S5L1',
  (r,u)=>r.decision='NOT_RECOMMENDED',
  (r,u,d)=>d.ltg_rows.pop(),
  (r,u,d)=>d.ltg_rows.push(r),
  (r,u,d)=>d.sessions[4].activities[0].activity_key=u.activity_key,
  (r,u,d)=>d.sessions[4].activities[0].ltg_use=[u],
  (r,u,d)=>d.sessions[3].activities[0].grade_participation=[]
 ]){
  const draft=transportDraft(raw),row=draft.ltg_rows[1];
  change(row,row.uses[0],draft);
  assert.throws(()=>assembleAuthoredLtg(draft,matrix),e=>e.rule==='SGD-013');
 }
});
