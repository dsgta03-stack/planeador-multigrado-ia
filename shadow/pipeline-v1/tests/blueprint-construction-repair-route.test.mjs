import test from 'node:test';
import assert from 'node:assert/strict';
import {sources,candidate} from '../../project-blueprint-v1/fixtures/build.mjs';
import {FUNCTIONAL_PROFILES} from '../../project-blueprint-v1/catalog.mjs';
import {authoringSchema} from '../../project-blueprint-v1/authoring-proposal.mjs';
import {constructionPlan} from '../../project-blueprint-v1/construction.mjs';
import {sourceBinding} from '../../project-blueprint-v1/contracts.mjs';
import {generateShadow} from '../../project-blueprint-v1/shadow.mjs';

const src=sources(),plan=constructionPlan(src);
const ids={frame:'planning',investigate:'production',apply:'intervention',questions:'artifact_planning',shared_explanations:'artifact_production',completion:'artifact_intervention'};
const remap=x=>typeof x==='string'?(ids[x]||x):Array.isArray(x)?x.map(remap):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,remap(v)])):x;
const baseline=remap(candidate(src));
baseline.construction_evidence=plan.coverage_matrix.map(r=>{const s=baseline.project_stages.find(s=>s.stage_id===r.stage_id);return {operation:r.operation,stage_id:r.stage_id,student_operation_quote:s.student_operation,evidence_quote:s.expected_output}});
const schema=authoringSchema(src,plan);
const project=(x,s)=>s.type==='object'?Object.fromEntries(Object.entries(s.properties).filter(([k])=>k in x).map(([k,v])=>[k,project(x[k],v)])):s.type==='array'?x.map(v=>project(v,s.items)):structuredClone(x);
function validProposal(){const p=project(baseline,schema);p.coverage=baseline.construction_evidence.map(r=>({operation:r.operation,stage_id:r.stage_id,action_quote:r.student_operation_quote,evidence_ref:{field:'expected_output',index:null}}));return p;}
function invalidBpd019(){const p=validProposal(),row=p.coverage.find(x=>x.operation==='INTEGRACION')||p.coverage[0];row.action_quote='CITA NO LITERAL';return p;}

test('repairing PLANIFICACION preserves every other valid coverage row',async()=>{
 const bad=validProposal();bad.coverage.find(x=>x.operation==='PLANIFICACION').action_quote='CITA NO LITERAL';
 const retained=structuredClone(bad.coverage.filter(x=>x.operation!=='PLANIFICACION'));
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true},async(task,input,options)=>{
  if(task==='GENERATE')return {output:bad,telemetry:{task}};
  if(task==='REPAIR'){
   assert.deepEqual(options.repair.previous_authoring_proposal,bad);
   const repaired=structuredClone(options.repair.previous_authoring_proposal);
   repaired.coverage.find(x=>x.operation==='PLANIFICACION').action_quote=validProposal().coverage.find(x=>x.operation==='PLANIFICACION').action_quote;
   assert.deepEqual(repaired.coverage.filter(x=>x.operation!=='PLANIFICACION'),retained);
   return {output:repaired,telemetry:{task}};
  }
  const e=Error('synthetic stop after construction');e.code='PROVIDER_UNAVAILABLE';throw e;
 });
 assert.equal(result.construction_attempts[1].status,'CONSTRUCTED');
 assert.deepEqual(result.construction_attempts[1].raw_proposal.coverage.filter(x=>x.operation!=='PLANIFICACION'),retained);
 assert.equal(bad.coverage.find(x=>x.operation==='PLANIFICACION').action_quote,'CITA NO LITERAL');
});

test('ProjectBlueprint construction rejection spends its single repair before giving up',async()=>{
 const bad=invalidBpd019(),good=validProposal(),tasks=[];
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true},async(task,input,options)=>{
  tasks.push(task);
  if(task==='GENERATE')return {output:bad,telemetry:{task}};
  if(task==='REPAIR'){
   assert.equal(options.repair?.triggering_rules?.[0]?.rule_id,'BPD-019');
   assert.deepEqual(options.repair?.previous_authoring_proposal,bad);
   assert.ok(options.repair?.instruction.includes('coverage.action_quote'));
   assert.ok(options.repair?.instruction.includes('se considera inmutable'));
   assert.ok(options.repair?.instruction.includes('carácter por carácter'));
   assert.ok(options.repair?.instruction.includes('subcadena literal contigua'));
   return {output:good,telemetry:{task}};
  }
  const e=Error('stop after repaired construction');e.code='PROVIDER_UNAVAILABLE';throw e;
 });
 assert.deepEqual(tasks.slice(0,3),['GENERATE','REPAIR','REVIEW']);
 assert.equal(result.construction_attempts.length,2);
 assert.equal(result.construction_attempts[0].status,'CONSTRUCTION_REJECTED');
 assert.equal(result.construction_attempts[0].rule,'BPD-019');
 assert.equal(result.construction_attempts[1].status,'CONSTRUCTED');
 assert.equal(result.repair_count,1);
 assert.equal(result.status,'PROVIDER_UNAVAILABLE');
});

test('ProjectBlueprint construction repair is bounded to one attempt',async()=>{
 const bad=invalidBpd019(),tasks=[];
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true},async task=>{
  tasks.push(task);
  if(task==='GENERATE'||task==='REPAIR')return {output:bad,telemetry:{task}};
  throw Error('review must not run');
 });
 assert.deepEqual(tasks,['GENERATE','REPAIR']);
 assert.equal(result.construction_attempts.length,2);
 assert(result.construction_attempts.every(x=>x.status==='CONSTRUCTION_REJECTED'&&x.rule==='BPD-019'));
 assert.equal(result.repair_count,1);
 assert.equal(result.status,'CONSTRUCTION_REJECTED');
 assert.equal(result.errors.length,1);
 assert.equal(result.errors[0].revision,2);
 assert.equal(result.errors[0].task,'CONSTRUCT');
});

for(const resolution of ['remove_overdeclared','complete_genuine','still_missing'])test('profile preflight repair: '+resolution,async()=>{
 const bad=validProposal();bad.final_outcome.type='EXHIBITION';
 bad.final_outcome.functional_profiles.push('CAMPAIGN');
 const tasks=[];
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true},async(task,input,options)=>{
  tasks.push(task);
  if(task==='GENERATE')return {output:bad,telemetry:{task}};
  if(task==='REPAIR'){
   const targets=options.repair.functional_profile_targets;
   assert.equal(targets.length,1);assert.equal(targets[0].profile,'CAMPAIGN');
   assert.deepEqual(targets[0].missing_requirement_ids,FUNCTIONAL_PROFILES.CAMPAIGN);
   assert.deepEqual(targets[0].outcome,{name:bad.final_outcome.name,type:'EXHIBITION',purpose:bad.final_outcome.purpose});
   assert.match(targets[0].instruction,/sobredeclarado/);
   const good=structuredClone(bad);
   if(resolution==='remove_overdeclared')good.final_outcome.functional_profiles=good.final_outcome.functional_profiles.filter(x=>x!=='CAMPAIGN');
   if(resolution==='complete_genuine')good.final_outcome.functional_requirements.push(...FUNCTIONAL_PROFILES.CAMPAIGN.map(requirement_id=>({...good.final_outcome.functional_requirements[0],requirement_id})));
   return {output:good,telemetry:{task}};
  }
  const e=Error('synthetic stop after preflight');e.code='PROVIDER_UNAVAILABLE';throw e;
 });
 assert.equal(result.construction_attempts[1].status,resolution==='still_missing'?'CONSTRUCTION_REJECTED':'CONSTRUCTED');
 assert.equal(tasks.includes('REVIEW'),resolution!=='still_missing');
});

test('composition drift is rejected before binding and repair receives exact authority',async()=>{
 const p=validProposal(),composition={schema_version:'PROJECT_COMPOSITION_V1',source:sourceBinding(src),methodology:src.methodology,base:{origin:'AI_ORIGINAL',project_id:null},enrichments:[],references:[],grade_coverage:[],final_outcome:{name:p.final_outcome.name,purpose:p.final_outcome.purpose,description:p.final_outcome.description}};
 const bad=structuredClone(p);bad.final_outcome.name+=' ';
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true,projectComposition:composition},async(task,input,options)=>{
  if(task==='GENERATE')return {output:bad,telemetry:{task}};
  if(task==='REPAIR'){
   assert.deepEqual(options.repair.binding_final_outcome,composition.final_outcome);
   assert.deepEqual(options.repair.outcome_binding_diagnostics,[{field:'name',revision:1,phase:'GENERATE'}]);
   const repaired=structuredClone(p);repaired.final_outcome.description+='!';
   return {output:repaired,telemetry:{task}};
  }throw Error('review must not run');
 });
 assert.deepEqual(result.construction_attempts.map(x=>x.status),['CONSTRUCTION_REJECTED','CONSTRUCTION_REJECTED']);
 assert.deepEqual(result.errors[0].outcome_binding_diagnostics,[{field:'description',revision:2,phase:'REPAIR'}]);
 assert.equal(bad.final_outcome.name,p.final_outcome.name+' ');
});

test('construction preflight preserves exact operations, time, and curricular ownership for all six grade counts',async()=>{
 const {CATALOG}=await import('../../project-blueprint-v1/catalog.mjs');
 for(const [selected_id,required_operations] of Object.entries(CATALOG)){
  for(let count=1;count<=6;count++){
   const grades=Array.from({length:count},(_,i)=>i+1);
   const pdas=grades.map(grade=>({pda_id:'PDA-SYNTHETIC-'+grade,grade,pda_official:'Texto de prueba '+grade}));
   const constraints={...src.constraints,grades,selected_pda_ids:pdas.map(pda=>pda.pda_id)};
   const plan=constructionPlan({constraints,curriculum:{pdas},methodology:{selected_id,required_operations}});
   assert.deepEqual(plan.coverage_matrix.map(row=>row.operation),required_operations);
   assert.deepEqual(plan.grade_bindings.map(row=>row.pda_ids),pdas.map(row=>[row.pda_id]));
   assert.equal(plan.budget.total_minutes,constraints.requested_sessions*constraints.minutes_per_session);
   assert.throws(()=>constructionPlan({constraints,curriculum:{pdas:pdas.slice(1)},methodology:{selected_id,required_operations}}),/BPD-002/);
  }
 }
});

test('a PDA without an eligible session is repaired before semantic review',async()=>{
 const valid=validProposal(),bad=structuredClone(valid),tasks=[];
 const missing=src.constraints.selected_pda_ids[0];
 for(const session of bad.session_progression)session.pda_focus=session.pda_focus.filter(id=>id!==missing);
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true},async(task,_input,options)=>{
  tasks.push(task);
  if(task==='GENERATE')return {output:bad,telemetry:{task}};
  if(task==='REPAIR'){
   assert.ok(options.repair.triggering_rules.some(row=>row.rule_id==='BPD-PDA-OPPORTUNITY'));
   return {output:valid,telemetry:{task}};
  }
  throw Object.assign(Error('Synthetic stop after preflight'),{code:'PROVIDER_UNAVAILABLE'});
 });
 assert.deepEqual(tasks,['GENERATE','REPAIR','REVIEW']);
 assert.equal(result.revisions[0].gate.deterministic_findings.find(row=>row.rule_id==='BPD-PDA-OPPORTUNITY').status,'FAIL');
});

test('V2 allocates the catalog in evidence-bearing sessions and accepts non-adjacent inputs',async()=>{
 const {compileAuthoring}=await import('../../project-blueprint-v1/authoring-proposal.mjs');
 const flexible=constructionPlan(src,{flexible:true}),proposal=validProposal();
 const stages={'planning':'session_1','production':'session_2','intervention':'session_3'};
 for(const stage of proposal.project_stages){
  stage.stage_id=stages[stage.stage_id];
  stage.required_inputs=stage.stage_id==='session_3'?['artifact_session_1']:['input_context'];
 }
 const final=proposal.project_stages[2];
 final.estimated_minutes=src.constraints.minutes_per_session;
 for(const row of proposal.coverage){
  row.stage_id=stages[row.stage_id];
  if(row.operation==='PLANIFICACION'){
   row.stage_id='session_2';row.action_quote=proposal.project_stages[1].student_operation;
  }
 }
 const compile=value=>compileAuthoring(value,src,flexible,{blueprint_id:'fixture-flexible-blueprint'}).blueprint;
 const built=compile(proposal);
 assert.deepEqual(built.session_progression[2].input_artifact_ids,['artifact_session_1']);
 assert.equal(built.session_progression[0].next_session_dependency,3);
 assert.equal(built.session_progression[1].next_session_dependency,null);
 assert.ok(built.session_progression[1].methodology_operations.includes('PLANIFICACION'));
 assert.deepEqual(built.project_stages.flatMap(stage=>stage.methodology_operations),src.methodology.required_operations);
 assert.deepEqual(built.project_stages[0].consumed_by,['session_3']);
 const faulty=structuredClone(proposal);faulty.project_stages[0].required_inputs=['artifact_session_3'];
 assert.throws(()=>compile(faulty),/BPD-015/);
 const overflow=structuredClone(proposal);overflow.project_stages[2].estimated_minutes++;
 assert.throws(()=>compile(overflow),/estimated_minutes|BPD-TIME/);
 const reverse=structuredClone(proposal),row=reverse.coverage.find(row=>row.operation==='IDENTIFICACION');
 row.stage_id='session_3';row.action_quote=final.student_operation;
 assert.throws(()=>compile(reverse),/methodology|operations must follow/);
});

test('a local return to construction spends one REPAIR and rejects a second invalid design',async()=>{
 const tasks=[];
 const previous_blueprint={blueprint_id:'previous-fixture'};
 const result=await generateShadow(src,{constructionPlan:plan,authoringCompact:true,downstreamRepair:{
  previous_blueprint,triggering_rules:[{rule_id:'SESSION_BLUEPRINT_FEASIBILITY'}],instruction:'Ajustar la secuencia.'
 }},async(task,_sources,options)=>{
  tasks.push(task);assert.deepEqual(options.repair.previous_blueprint,previous_blueprint);
  return {output:invalidBpd019(),telemetry:{task}};
 });
 assert.deepEqual(tasks,['REPAIR']);
 assert.equal(result.repair_count,1);assert.equal(result.status,'CONSTRUCTION_REJECTED');
});
