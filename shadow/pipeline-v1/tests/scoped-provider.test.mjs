import test from 'node:test';
import assert from 'node:assert/strict';
import {providerContext} from '../../project-blueprint-v1/provider-context.mjs';
import {hash} from '../../project-blueprint-v1/contracts.mjs';
import {workedReferenceTable} from '../session-provider-split-critical.mjs';
import {sessionRejection} from '../experimental-private-resume.mjs';
import {createSessionGraphDrivers} from '../session-provider.mjs';
import {executableSource} from '../../session-graph-v1/tests/pedagogical-fixture.mjs';

test('provider context preserves explicit projects, selected activity IDs and immutable sources',()=>{
 const input={constraints:{explicit_ltg_selections:['p2']},curriculum:{ltg:['p1','p2','p3'].map(project_id=>({project_id,verified_activities:[{activity_id:'a'},{activity_id:'b'}]}))}};
 const before=hash(input);
 assert.equal(providerContext(input),input);
 const reduced=providerContext({...input,blueprint:{ltg_strategy:{selections:[{project_id:'p1',activity_ids:['b']}]}}});
 assert.deepEqual(reduced.curriculum.ltg.map(p=>[p.project_id,p.verified_activities.map(a=>a.activity_id)]),[['p1',['b']],['p2',['a','b']]]);
 assert.equal(hash(input),before);
});

test('WORKED literal addresses cannot borrow an action or evidence across grade or claim',()=>{
 const claims=[1,2].map(grade=>({activity_id:'a',grade,pda_id:'p'+grade,student_action:'Reúne. Compara '+grade+'.',evidence:'Registro '+grade}));
 const table=workedReferenceTable(claims);
 const check=(a,e)=>table.resolve([{...claims[0],component_checks:[{exact_quote:a,evidence_quote:e}]}])[0].component_checks[0];
 assert.deepEqual(check('A1.2','E1.1'),{exact_quote:' Compara 1.',evidence_quote:'Registro 1'});
 for(const pair of [['A2.2','E1.1'],['A1.2','E2.1'],['E1.1','E1.1'],['A1.9','E1.1']])assert.equal(check(...pair).exact_quote,null);
 assert.throws(()=>workedReferenceTable([claims[0],claims[0]]),/DUPLICATE/);
});

test('only sealed unverifiable reviews with three bound receipts can become terminal',()=>{
 const graph={id:'synthetic'},input_hash=hash(graph);
 const result={status:'SESSION_REVIEW_UNAVAILABLE',session_graph:graph,session_critical_gate:{input_hash,findings:[{status:'NOT_EVALUABLE',claim_type:'WORKED'}]}};
 const review={code_version:'local',final_status:result.status,snapshot:{graph,graph_hash:hash(graph)},families:{}};
 for(const focus of ['WORKED','FUNCTIONAL','METHODOLOGY']){
  const reply={provider:{focus,request_id:focus},rows:[]};
  review.families[focus]={...reply.provider,status:'COMPLETED',input_hash,code_version:review.code_version,result:reply,result_hash:hash(reply)};
 }
 const sealed=(data=review,provider_operations={})=>sessionRejection(result,{review_state:{data,digest:hash(data)},provider_operations},64);
 assert.equal(sealed().diagnosticCode,'R5_REVIEW_WORKED_UNVERIFIABLE');
 assert.equal(sealed(review,{op:{state:'PENDING'}}),null);
 for(const patch of [{status:'PENDING'},{input_hash:'unrelated'},{result_hash:'corrupt'},{request_id:'foreign'},{code_version:'other'}]){
  const bad=structuredClone(review);Object.assign(bad.families.WORKED,patch);assert.equal(sealed(bad),null);
 }
 assert.equal(sealed({...review,snapshot:{...review.snapshot,graph:{id:'other'}}}),null);
});

test('single authorized DIRECT binding uses zero provider calls and leaves source immutable',async()=>{
 const f=executableSource(),a=f.proposal.sessions[0].activities[1];
 a.contributes_to_artifact_ids=[];
 let calls=0;
 const driver=createSessionGraphDrivers({endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'x'.repeat(64),durableEvidence:false,fetchImpl:async()=>{calls++;throw Error('unexpected network')}});
 const output=await driver.sessionRepair({sources:{constraints:f.constraints,curriculum:f.curriculum,methodology:f.methodology},blueprint:f.blueprint,approval:f.approval,previous_proposal:f.proposal,surgical_repair:true,compile_error:{code:'SESSION_GRAPH_AUTHORING_INVALID',message:'SESSION_GRAPH_AUTHORING_CONTRACT: $.sessions[1].'+a.activity_key+': DIRECT requires artifact'}});
 assert.equal(calls,0);assert.equal(output.provider,null);
 assert.deepEqual(output.proposal.sessions[0].activities[1].contributes_to_artifact_ids,['artifact_1']);
 assert.deepEqual(a.contributes_to_artifact_ids,[]);
});

import {surgicalWire,computeSurgicalRepairScope,assertApprovedContentPreserved} from '../surgical-session-repair.mjs';
import {providerAuthoringShapeSchema} from '../../session-graph-v1/authoring.mjs';
import {deriveSessionObligations} from '../../session-graph-v1/session-obligations.mjs';

test('separate common and grade defects cannot authorize adjacent fields or a different grade',()=>{
 const f=executableSource(),prev=f.proposal,act=prev.sessions[0].activities[0];
 const targets=[{session:1,activity_key:act.activity_key,rule_id:'SGD-017',field:'execution.grouping'},
  {session:1,activity_key:act.activity_key,rule_id:'SGD-014',grade:1}];
 const scope=computeSurgicalRepairScope(prev,targets,f);
 const wire=surgicalWire({previous_proposal:prev},f,targets,scope,{
  session_obligation_matrix:deriveSessionObligations(f),
  worked_coverage_policy:{selected_pdas:f.curriculum.pdas},worked_pda_policy:[],
  dependency_policy:{sessions:[]},methodology_operation_policy:{}
 },{properties:{status:{type:'string'},proposal:providerAuthoringShapeSchema(f)}});
 const [common,grade]=wire.prompt.slots;
 assert.deepEqual(common.editable_execution_fields,['grouping']);
 assert.equal(grade.grade,1);
 const apply=(a,b)=>wire.apply({status:'PROPOSAL',reason:'',changes:{[common.id]:a,[grade.id]:b}});
 assert.throws(()=>apply({execution:{resource_use:[]}},{student_action:'unexpected'}),/EXECUTION_OUT_OF_SCOPE/);
 assert.throws(()=>apply({execution:{grouping:'pares'}},{grade:3}),/PATCH_OUT_OF_SCOPE/);
 const merged=apply({execution:{grouping:'pares'}},{student_action:'Acción local'});
 const next=merged.sessions[0].activities[0];
 assert.deepEqual(next.execution,{...act.execution,grouping:'pares'});
 assert.deepEqual(next.grade_participation[1],act.grade_participation[1]);
 assertApprovedContentPreserved(prev,merged,scope,f);
 next.grade_participation[1].evidence='not allowed';
 assert.throws(()=>assertApprovedContentPreserved(prev,merged,scope,f));
});
