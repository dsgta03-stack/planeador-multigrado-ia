import test from 'node:test';
import assert from 'node:assert/strict';
import {executableSource} from '../../session-graph-v1/tests/pedagogical-fixture.mjs';
import {workedSemanticMissing} from '../../session-graph-v1/authoring.mjs';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate} from '../critical-audit.mjs';
import {repairTargetsFromContext,validateRepairTargets,createSessionGraphDrivers} from '../session-provider.mjs';
import {validateWorkedCriticalTarget} from '../worked-critical-repair.mjs';
import {runShadowPipeline} from '../pipeline.mjs';
import {SGS} from '../../session-graph-v1/catalog.mjs';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
const partial='Describe la piel y explica que permite sentir texturas.';
const addition=' Dibuja una situacion de ruido fuerte y explica a su pareja que puede afectar los oidos. Representa como se aleja del ruido para prevenir el dano y explica como cuida sus oidos.';
const completeP1Action='Reconoce la piel y describe que permite sentir texturas. Explica un riesgo del ruido para los oidos y lo representa con un dibujo; registra una medida de prevencion y explica como cuidarlos.';
const completeP1Witnesses=['Reconoce la piel y describe que permite sentir texturas.','Explica un riesgo del ruido para los oidos y lo representa con un dibujo; registra una medida de prevencion y explica como cuidarlos.'];
function retainP1Worked(f){
 const activity=f.proposal.sessions[1].activities[0],p1=activity.grade_participation.find(g=>g.grade===1),p3=activity.grade_participation.find(g=>g.grade===3);
 p1.student_action=completeP1Action;p1.evidence='Registro del riesgo representado, la medida de prevencion y la explicacion de cuidado.';
 p3.pda_mobilization.find(m=>m.pda_id==='p3').status='DEVELOPING';
 return activity;
}
function appendRetainedActivity(graph,activity){graph.sessions.push({session_number:2,stage_ids:[],activities:[{...structuredClone(activity),activity_id:'retained_p1_activity',order:1,methodology_operations:[],functional_requirement_ids:[]}]});}
async function runSyntheticCriticalRepairPipeline(f){
 const blueprint=f.blueprint,bh=hash(blueprint);let criticalCalls=0,repairCalls=0;
 const envelope={status:'APPROVED',blueprint,approved_blueprint_hash:bh,gate:{gate_version:'BLUEPRINT_GATE_V1',status:'PASS',evaluated_blueprint_hash:bh}};
 const review=async({request})=>({input_hash:request.input_hash,findings:Object.entries(SGS).map(([rule_id,expected])=>({rule_id,status:'PASS',scope:'synthetic-local-review',observed:'Fixture contract check',expected}))});
 const critical=async({request})=>{
  criticalCalls++;
  const worked_audits=request.claims.worked.map(c=>{
   const failedTarget=criticalCalls===1&&c.session_number===1&&c.grade===1&&c.pda_id==='p1';
   const retainedP1=c.session_number===2&&c.grade===1&&c.pda_id==='p1';
   const component_checks=failedTarget?[{component:'required local action',satisfied:false,exact_quote:''}]:retainedP1?completeP1Witnesses.map((exact_quote,i)=>({component:`retained complete PDA component ${i+1}`,satisfied:true,exact_quote})):[{component:'synthetic remaining claim',satisfied:true,exact_quote:c.student_action}];
   return {activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:failedTarget?'FAIL':'PASS',component_checks,reason:'Synthetic reviewer bound to this graph'};
  });
  return {input_hash:request.input_hash,worked_audits,methodology_link_audits:request.claims.methodology_links.map(c=>({operation:c.operation,activity_id:c.activity_id,status:'PASS',exact_quote:c.common_student_action,reason:'Synthetic test'})),functional_link_audits:request.claims.functional_links.map(c=>({requirement_id:c.requirement_id,activity_id:c.activity_id,status:'PASS',action_quote:c.common_student_action,evidence_quote:c.evidence,reason:'Synthetic test'}))};
 };
 const result=await runShadowPipeline({sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},drivers:{blueprintRunner:async()=>envelope,sessionAuthor:async()=>f.proposal,sessionReview:review,sessionCriticalReview:critical,sessionRepair:async ctx=>{
  repairCalls++;const targets=repairTargetsFromContext(ctx);assert.equal(targets.length,1);assert.equal(targets[0].rule_id,'WORKED');
  const repaired=structuredClone(ctx.previous_proposal),activity=repaired.sessions.find(s=>s.session_number===targets[0].session).activities.find(a=>a.activity_key===targets[0].activity_key),grade=activity.grade_participation.find(g=>g.grade===targets[0].grade);
  grade.pda_mobilization.find(m=>m.pda_id===targets[0].pda_id).status='DEVELOPING';
  validateRepairTargets(repaired,{blueprint:ctx.blueprint,curriculum:ctx.sources.curriculum},targets);return repaired;
 }},options:{graphId:'synthetic-normal-generation-repair'}});
 return {result,criticalCalls,repairCalls};
}
function setup(){
 const f=executableSource();f.curriculum.pdas.find(p=>p.pda_id==='p1').pda_official='Reconoce y describe organos y su funcion; explica y representa riesgos, prevencion y cuidado.';
 const a=f.proposal.sessions[0].activities[1];a.grade_participation[0].student_action=partial;
 const graph={sessions:[{session_number:1,stage_ids:[],activities:[{...structuredClone(a),activity_id:'compiled_activity',order:2,methodology_operations:[],functional_requirement_ids:[]}]}]};
 const input={blueprint:f.blueprint,curriculum:f.curriculum,graph},request=buildCriticalClaimsReviewRequest(input);
 const audit={input_hash:request.input_hash,worked_audits:request.claims.worked.map(c=>({activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:c.pda_id==='p1'?'FAIL':'PASS',component_checks:c.pda_id==='p1'?[{component:'organs_function',satisfied:true,exact_quote:partial},{component:'risks',satisfied:false,exact_quote:''},{component:'representation',satisfied:false,exact_quote:''},{component:'prevention_care',satisfied:false,exact_quote:''}]:[{component:'all',satisfied:true,exact_quote:c.student_action}],reason:'Missing substantive components.'})),methodology_link_audits:[],functional_link_audits:[]};
 const gate=criticalClaimsGate(input,audit),ctx={blueprint:f.blueprint,sources:{curriculum:f.curriculum,constraints:f.constraints,methodology:f.methodology},graph,critical_audit:audit,previous_proposal:f.proposal,approval:f.approval,triggering_rules:gate.findings.filter(x=>x.status!=='PASS')};
 return {f,a,input,request,audit,gate,ctx};
}
test('partial WORKED passes general signals but critical conjunction fails; target retains all missing components',()=>{
 const {f,a,gate,ctx}=setup();assert.deepEqual(workedSemanticMissing(f.curriculum.pdas[0].pda_official,partial),[]);assert.equal(gate.status,'FAIL');
 const t=repairTargetsFromContext(ctx)[0];assert.equal(t.session,1);assert.equal(t.activity_key,a.activity_key);assert.equal(t.grade,1);assert.equal(t.pda_id,'p1');assert.equal(t.claim_key,'compiled_activity|1|p1');assert.equal(t.source,'SESSION_CRITICAL_GATE');assert.equal(t.rule_id,'WORKED');assert.deepEqual(t.missing_components,['risks','representation','prevention_care']);assert.deepEqual(t.satisfied_components,['organs_function']);assert.equal(t.official_pda,f.curriculum.pdas[0].pda_official);
 assert.equal(JSON.stringify(gate.findings).includes(partial),false);
});
for(const mode of ['unchanged','other-activity','other-grade','removed-pda','moved-pda','empty','removed-witness'])test('critical repair rejects '+mode,()=>{
 const {f,a,ctx}=setup(),targets=repairTargetsFromContext(ctx);if(mode==='other-activity')f.proposal.sessions[1].activities[0].grade_participation[0].student_action+=addition;
 if(mode==='other-grade')a.grade_participation[1].student_action+=addition;
 if(mode==='removed-pda')a.grade_participation[0].pda_mobilization=[];
 if(mode==='moved-pda'){a.grade_participation[1].pda_mobilization.push(a.grade_participation[0].pda_mobilization[0]);a.grade_participation[0].pda_mobilization=[];}
 if(mode==='empty')a.grade_participation[0].student_action='';
 if(mode==='removed-witness')a.grade_participation[0].student_action=addition;
 assert.throws(()=>validateRepairTargets(f.proposal,f,targets),/SESSION_GRAPH_REPAIR_TARGET/);
 const d=validateWorkedCriticalTarget(f.proposal,f,targets[0]);assert.equal(d.repair_applied_to_expected_claim,false);assert.equal(d.missing_components_count,3);assert.equal(JSON.stringify(d).includes('official_pda'),false);assert.equal(JSON.stringify(d).includes('student_action'),false);
});
test('incomplete WORKED is downgraded conservatively without changing action or evidence',()=>{
 const {f,a,ctx}=setup(),retained=retainP1Worked(f),targets=repairTargetsFromContext(ctx),g=a.grade_participation[0],before={action:g.student_action,evidence:g.evidence,activityEvidence:a.evidence,criteria:[...a.assessment_criteria],pda:structuredClone(g.pda_mobilization[0])};
 assert.equal(targets[0].other_worked_candidates,1);
 g.pda_mobilization[0].status='DEVELOPING';
 assert.equal(validateRepairTargets(f.proposal,f,targets),true);
 const diagnostic=validateWorkedCriticalTarget(f.proposal,f,targets[0]);assert.equal(diagnostic.repair_applied_to_expected_claim,true);assert.equal(diagnostic.resolution,'HONEST_DEVELOPING');
 assert.deepEqual({action:g.student_action,evidence:g.evidence,activityEvidence:a.evidence,criteria:[...a.assessment_criteria],pda:{...g.pda_mobilization[0]}},{...before,pda:{...before.pda,status:'DEVELOPING'}});
 const graph=structuredClone(ctx.graph);graph.sessions[0].activities[0].grade_participation[0].pda_mobilization[0].status='DEVELOPING';appendRetainedActivity(graph,retained);
 const input={blueprint:ctx.blueprint,graph,curriculum:ctx.sources.curriculum},request=buildCriticalClaimsReviewRequest(input);
 const retainedClaim=request.claims.worked.find(c=>c.pda_id==='p1');assert.equal(retainedClaim.session_number,2);assert.equal(retainedClaim.student_action,completeP1Action);
 const audit={input_hash:request.input_hash,worked_audits:request.claims.worked.map(c=>({activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:'PASS',component_checks:c.pda_id==='p1'?completeP1Witnesses.map((exact_quote,i)=>({component:`synthetic complete same-row component ${i+1}`,satisfied:true,exact_quote})):[{component:'synthetic remaining claim',satisfied:true,exact_quote:c.student_action}],reason:'Synthetic test reviewer'})),methodology_link_audits:request.claims.methodology_links.map(c=>({operation:c.operation,activity_id:c.activity_id,status:'PASS',exact_quote:c.common_student_action,reason:'Synthetic test reviewer'})),functional_link_audits:request.claims.functional_links.map(c=>({requirement_id:c.requirement_id,activity_id:c.activity_id,status:'PASS',action_quote:c.common_student_action,evidence_quote:c.evidence,reason:'Synthetic test reviewer'}))};
 assert.equal(criticalClaimsGate(input,audit).status,'PASS');
});
test('last incomplete WORKED cannot be downgraded when no same-PDA grade claim remains',()=>{
 const {f,a,ctx}=setup(),second=f.proposal.sessions[1].activities[0];second.grade_participation.find(g=>g.grade===1).pda_mobilization.find(m=>m.pda_id==='p1').status='DEVELOPING';
 const targets=repairTargetsFromContext(ctx),target=targets[0],g=a.grade_participation[0];assert.equal(target.other_worked_candidates,0);assert.match(target.required,/ruta B esta prohibida/);
 g.pda_mobilization[0].status='DEVELOPING';const result=validateWorkedCriticalTarget(f.proposal,f,target);
 assert.equal(result.repair_applied_to_expected_claim,false);assert.equal(result.reason,'NO_REMAINING_WORKED_COVERAGE');
 assert.throws(()=>validateRepairTargets(f.proposal,f,targets),/NO_REMAINING_WORKED_COVERAGE/);
});
for(const mode of ['altered-action','altered-evidence'])test('honest WORKED downgrade rejects '+mode,()=>{
 const {f,a,ctx}=setup(),targets=repairTargetsFromContext(ctx),g=a.grade_participation[0];g.pda_mobilization[0].status='DEVELOPING';
 if(mode==='altered-action')g.student_action+=' cambia la actividad';else g.evidence+=' elimina evidencia';
 const diagnostic=validateWorkedCriticalTarget(f.proposal,f,targets[0]);assert.equal(diagnostic.repair_applied_to_expected_claim,false);assert.equal(diagnostic.reason,mode==='altered-action'?'HONEST_DOWNGRADE_ACTION_CHANGED':'OWNED_EVIDENCE_CHANGED');
 assert.throws(()=>validateRepairTargets(f.proposal,f,targets),/SESSION_GRAPH_REPAIR_TARGET/);
});
test('owned complete action preserves witnesses and advances to literal critical audit',()=>{
 const {f,a,ctx}=setup(),targets=repairTargetsFromContext(ctx);a.grade_participation[0].student_action+=addition;assert.equal(validateRepairTargets(f.proposal,f,targets),true);
 const input={blueprint:f.blueprint,curriculum:f.curriculum,graph:{sessions:[{session_number:1,stage_ids:[],activities:[{...a,activity_id:'compiled_activity',methodology_operations:[],functional_requirement_ids:[]}]}]}};
 const request=buildCriticalClaimsReviewRequest(input),audit=structuredClone(ctx.critical_audit);audit.input_hash=request.input_hash;const row=audit.worked_audits[0];row.status='PASS';row.component_checks=row.component_checks.map(c=>({...c,satisfied:true,exact_quote:c.component==='organs_function'?partial:addition.trim()}));assert.equal(criticalClaimsGate(input,audit).status,'PASS');row.component_checks[1].exact_quote='Paraphrase not in the owned action';assert.equal(criticalClaimsGate(input,audit).status,'NOT_EVALUABLE');
});
for(const location of ['evidence','common','other-activity'])test('external '+location+' cannot complete WORKED',()=>{
 const {input,audit}=setup(),a=input.graph.sessions[0].activities[0];if(location==='evidence')a.grade_participation[0].evidence+=addition;if(location==='common')a.common_student_action+=addition;if(location==='other-activity')input.graph.sessions[0].activities.push({...structuredClone(a),activity_id:'other',grade_participation:[{...a.grade_participation[0],student_action:addition,pda_mobilization:[]}]});
 audit.input_hash=buildCriticalClaimsReviewRequest(input).input_hash;assert.equal(criticalClaimsGate(input,audit).status,'FAIL');audit.worked_audits[0].status='PASS';audit.worked_audits[0].component_checks=audit.worked_audits[0].component_checks.map(c=>({...c,satisfied:true,exact_quote:c.component==='organs_function'?partial:addition.trim()}));assert.equal(criticalClaimsGate(input,audit).status,'NOT_EVALUABLE');
});
test('critical claim for session 3 does not inherit a developing action or evidence from an earlier session',()=>{
 const {input}=setup(),current=input.graph.sessions[0].activities[0];input.graph.sessions[0].session_number=3;
 current.grade_participation[0].pda_mobilization[0].status='WORKED';current.grade_participation[1].pda_mobilization[0].status='DEVELOPING';
 const prior=structuredClone(input.graph.sessions[0]);prior.session_number=2;prior.activities[0].activity_id='prior_activity';prior.activities[0].grade_participation[0].pda_mobilization[0].status='DEVELOPING';prior.activities[0].grade_participation[0].student_action+=addition;prior.activities[0].grade_participation[0].evidence+=addition;
 input.graph.sessions.unshift(prior);const request=buildCriticalClaimsReviewRequest(input),claim=request.claims.worked.find(c=>c.pda_id==='p1');
 assert.equal(claim.session_number,3);assert.equal(claim.student_action,partial);assert.equal(claim.evidence,current.grade_participation[0].evidence);assert.equal(claim.student_action.includes(addition.trim()),false);
 const result=criticalClaimsGate(input,{input_hash:request.input_hash,worked_audits:[{activity_id:claim.activity_id,grade:claim.grade,pda_id:claim.pda_id,status:'PASS',component_checks:[{component:'borrowed prior-session action',satisfied:true,exact_quote:addition.trim()}],reason:'Synthetic invalid attempted inheritance'}],methodology_link_audits:[],functional_link_audits:[]});
 assert.equal(result.status,'NOT_EVALUABLE');
});
test('repair adapter sends owned target and complete GENERATE policy; compact rejection excludes action text',async()=>{
 const {f,ctx}=setup();let sent;const raw=structuredClone(f.proposal);
 const drivers=createSessionGraphDrivers({endpoint:'https://example.supabase.co/functions/v1/plan-project-blueprint-v1-shadow',token:'x'.repeat(64),durableEvidence:false,fetchImpl:async(_u,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({output:{status:'PROPOSAL',proposal:raw}}),{status:200});}});
 await assert.rejects(drivers.sessionRepair(ctx),e=>{assert.equal(e.worked_critical_repair_diagnostics[0].repair_applied_to_expected_claim,false);assert.equal(e.repair_local_validation.rejected_at,'validateRepairTargets');assert.equal(JSON.stringify(e.worked_critical_repair_diagnostics).includes(partial),false);return true;});
 assert.match(sent.prompt.worked_complete_action_policy,/cada componente/);assert.match(sent.prompt.repair_targets[0].required,/solo student_action/);assert.equal(sent.prompt.repair_targets[0].missing_components.length,3);
 raw.sessions[0].activities[1].grade_participation[0].student_action+=addition;
 const repaired=await drivers.sessionRepair(ctx);assert.equal(repaired.worked_critical_repair_diagnostics[0].repair_applied_to_expected_claim,true);
 const expected=structuredClone(f.proposal);expected.sessions[0].activities[1].grade_participation[0].student_action+=addition;assert.deepEqual(repaired.proposal,expected);
});
test('repair adapter accepts only an evidence-preserving downgrade when full WORKED is not authentic',async()=>{
 const {f,a,ctx}=setup();let sent;const raw=structuredClone(f.proposal);raw.sessions[0].activities[1].grade_participation[0].pda_mobilization[0].status='DEVELOPING';
 const drivers=createSessionGraphDrivers({endpoint:'https://example.supabase.co/functions/v1/plan-project-blueprint-v1-shadow',token:'x'.repeat(64),durableEvidence:false,fetchImpl:async(_u,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({output:{status:'PROPOSAL',proposal:raw}}),{status:200});}});
 const repaired=await drivers.sessionRepair(ctx);assert.equal(repaired.worked_critical_repair_diagnostics[0].resolution,'HONEST_DEVELOPING');assert.equal(repaired.worked_critical_repair_diagnostics[0].repair_applied_to_expected_claim,true);
 assert.match(sent.prompt.repair_targets[0].required,/cambia unicamente esa movilizacion de WORKED a DEVELOPING/);
 assert.equal(repaired.proposal.sessions[0].activities[1].grade_participation[0].student_action,a.grade_participation[0].student_action);
 assert.equal(repaired.proposal.sessions[0].activities[1].grade_participation[0].evidence,a.grade_participation[0].evidence);
});

test('normal pipeline downgrade keeps another same-PDA claim and reaudits its complete evidence',async()=>{
 const {f}=setup();retainP1Worked(f);const {result,criticalCalls,repairCalls}=await runSyntheticCriticalRepairPipeline(f);
 assert.equal(result.status,'READY_FOR_TEACHER',JSON.stringify(result.errors));assert.equal(result.repair_count,1);assert.equal(repairCalls,1);assert.equal(criticalCalls,2);
 assert.equal(result.session_gate.status,'PASS');assert.equal(result.session_critical_gate.status,'PASS');
 const row=result.session_graph.sessions[0].activities[1].grade_participation.find(g=>g.grade===1),m=row.pda_mobilization.find(x=>x.pda_id==='p1');
 assert.equal(m.status,'DEVELOPING');assert.equal(row.student_action,f.proposal.sessions[0].activities[1].grade_participation.find(g=>g.grade===1).student_action);assert.equal(row.evidence,f.proposal.sessions[0].activities[1].grade_participation.find(g=>g.grade===1).evidence);
 const p1Audits=result.session_critical_gate.findings.filter(f=>f.claim_type==='WORKED'&&f.key.endsWith('|1|p1'));
 assert.equal(p1Audits.length,1);assert.equal(p1Audits[0].key,'session_2_activity_1|1|p1');assert.equal(p1Audits[0].status,'PASS');
});
test('normal pipeline cannot reach READY by downgrading the last same-PDA claim',async()=>{
 const {f}=setup();f.proposal.sessions[1].activities[0].grade_participation.find(g=>g.grade===1).pda_mobilization.find(m=>m.pda_id==='p1').status='DEVELOPING';
 const {result,criticalCalls,repairCalls}=await runSyntheticCriticalRepairPipeline(f);
 assert.notEqual(result.status,'READY_FOR_TEACHER');assert.equal(result.status,'SESSION_REPAIR_FAILED');assert.equal(repairCalls,1);assert.equal(criticalCalls,1);
 assert.ok(result.errors.some(e=>String(e.message).includes('NO_REMAINING_WORKED_COVERAGE')));
});

test('component witnesses preserve validated association and additive instruction',()=>{
 const {ctx}=setup(),t=repairTargetsFromContext(ctx)[0];assert.equal(t.original_student_action,partial);assert.deepEqual(t.satisfied_component_witnesses,[{component:'organs_function',exact_quote:partial}]);assert.match(t.required,/ADITIVA/);assert.match(t.required,/caracter por caracter/);
});
for(const kind of ['replacement','paraphrase','punctuation','additive'])test('literal additive repair '+kind,()=>{
 const {f,a,ctx}=setup(),t=repairTargetsFromContext(ctx)[0];
 a.grade_participation[0].student_action=kind==='additive'?partial+addition:kind==='punctuation'?partial.replace('.',';')+addition:kind==='paraphrase'?'Describe como la piel permite percibir texturas.'+addition:addition;
 const d=validateWorkedCriticalTarget(f.proposal,f,t);
 if(kind==='additive')assert.equal(d.repair_applied_to_expected_claim,true);
 else {assert.equal(d.reason,'SATISFIED_COMPONENT_WITNESS_REMOVED');assert.equal(d.lost_component,'organs_function');assert.equal(JSON.stringify(d).includes(partial),false);assert.equal(JSON.stringify(d).includes('exact_quote'),false);assert.throws(()=>validateRepairTargets(f.proposal,f,[t]),/SATISFIED_COMPONENT_WITNESS_REMOVED/);}
});
for(const kind of ['same','compiled-id','other-activity','other-grade','other-pda','ambiguous','contradictory'])test('SGS-002 grouping '+kind,()=>{
 const {ctx}=setup();const item={rule_id:'SGS-002',status:'FAIL',session:1,activity_key:'a2',grade:1,pda_id:'p1',scope:'owned row',observed:'Also demonstrate risks, representation and prevention.',expected:'Complete owned WORKED action.'};
 if(kind==='compiled-id'){delete item.activity_key;delete item.session;delete item.grade;delete item.pda_id;item.scope='session=1 activity_id=compiled_activity grade=1 pda_id=p1';}
 if(kind==='other-activity')item.activity_key='a1';if(kind==='other-grade')item.grade=3;if(kind==='other-pda')item.pda_id='p3';
 if(kind==='ambiguous'){delete item.pda_id;item.scope='All WORKED rows';}
 if(kind==='contradictory')item.scope='session=2 activity_key=a2 grade=1 pda_id=p1';
 ctx.triggering_rules.unshift(item);const targets=repairTargetsFromContext(ctx),t=targets.find(t=>t.rule_id==='WORKED');
 if(['same','compiled-id'].includes(kind)){assert.equal(targets.length,1);assert.deepEqual(t.related_findings.map(f=>[f.source,f.rule_id]),[['SESSION_CRITICAL_GATE','WORKED'],['SESSION_GATE','SGS-002']]);assert.equal(t.related_findings[1].observed_summary,item.observed);assert.equal(t.related_findings[1].expected_summary,item.expected);assert.deepEqual(t.missing_components,['risks','representation','prevention_care']);}
 else {assert.equal(targets.length,2);assert.equal(t.related_findings.length,1);assert.equal(targets[0].rule_id,'SGS-002');}
});
