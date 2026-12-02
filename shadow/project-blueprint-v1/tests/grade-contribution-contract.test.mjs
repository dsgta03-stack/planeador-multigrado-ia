import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sources,candidate} from '../fixtures/build.mjs';
import {constructionPlan} from '../construction.mjs';
import {authoringSchema,compileAuthoring} from '../authoring-proposal.mjs';
import {providerAuthoringShapeSchema} from '../provider-schema.mjs';
import {generateShadow} from '../shadow.mjs';
import {hash} from '../contracts.mjs';
import {gradeContributionRepair} from '../grade-contribution-contract.mjs';

const evidence=JSON.parse(readFileSync(new URL('../fixtures/BPD002-observed-coverage.json',import.meta.url)));
const url=new URL('../provider.mjs',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const code=readFileSync(url,'utf8').replace(/from '([^']+)'/g,(m,p)=>p==='./request-limiter.mjs'?`from '${data('export const limitShadowRequest=fn=>fn(Date.now());')}'`:p.startsWith('.')?`from '${new URL(p,url).href}'`:m);
const {callProvider}=await import(data(code));
function fixture(){
 const src=sources({grades:evidence.expected_grades,selectedGrades:[5,6]});
 const plan=constructionPlan(src),ids={frame:'planning',investigate:'production',apply:'intervention',questions:'artifact_planning',shared_explanations:'artifact_production',completion:'artifact_intervention'};
 const remap=v=>typeof v==='string'?(ids[v]||v):Array.isArray(v)?v.map(remap):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,remap(x)])):v;
 const full=remap(candidate(src)),schema=authoringSchema(src,plan);
 const project=(v,s)=>s.type==='object'?Object.fromEntries(Object.entries(s.properties).filter(([k])=>k in v).map(([k,t])=>[k,project(v[k],t)])):s.type==='array'?v.map(x=>project(x,s.items)):structuredClone(v);
 const complete=project(full,schema);complete.coverage=plan.coverage_matrix.map(row=>({operation:row.operation,stage_id:row.stage_id,action_quote:full.project_stages.find(s=>s.stage_id===row.stage_id).student_operation,evidence_ref:{field:'expected_output',index:null}}));
 return {src,plan,schema,complete};
}
async function capture(outputs){
 const f=fixture(),requests=[],old=console.error,prior=process.env.MULTIPLAN_SHADOW_RUN;
 process.env.MULTIPLAN_SHADOW_RUN='1';console.error=()=>{};
 const provider=async(task,input,options)=>{
  assert.notEqual(task,'REVIEW','Incomplete construction must never reach review');
  return callProvider(task,input,{...options,executionMode:'SHADOW',endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'OFFLINE_CREDENTIAL',fetchImpl:async(_url,init)=>{
   const body=JSON.parse(init.body);requests.push(body);return Response.json({output:structuredClone(outputs[requests.length-1]??outputs.at(-1))});
  }});
 };
 try{return {f,requests,result:await generateShadow(f.src,{constructionPlan:f.plan,authoringCompact:true},provider)};}
 finally{console.error=old;if(prior===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=prior;}
}
const incomplete=f=>({...structuredClone(f.complete),grade_contributions:f.complete.grade_contributions.filter(g=>g.grade>=5)});

test('actual GENERATE serializer explicitly requires all six bindings, including transversal rows',async()=>{
 const f=fixture(),{requests}=await capture([incomplete(f),incomplete(f)]);
 const b=requests[0];
 assert.deepEqual(b.prompt.construction_plan.grade_bindings.map(g=>g.grade),[1,2,3,4,5,6]);
 assert.deepEqual(b.prompt.grade_contribution_contract.expected_grades,[1,2,3,4,5,6]);
 assert.equal(b.prompt.grade_contribution_contract.required_row_count,6);
 assert.deepEqual(b.prompt.grade_contribution_contract.authored_fields,f.schema.properties.grade_contributions.items.required);
 assert.deepEqual(b.response_schema,providerAuthoringShapeSchema(f.schema).schema);
 assert.equal(b.response_schema.properties.grade_contributions.items.properties.grade.enum,undefined);
 for(const binding of b.prompt.grade_contribution_contract.bindings.filter(g=>g.grade<5)){
  assert.deepEqual(binding.authorized_pda_ids,[]);assert.equal(binding.curriculum_mode,'TRANSVERSAL_PROJECT');
 }
});
test('observed repeated [5,6] is rejected twice and actual REPAIR receives missing grades and row format',async()=>{
 const f=fixture(),bad=incomplete(f),before=hash(bad),{requests,result}=await capture(evidence.revisions.map(()=>bad));
 assert.deepEqual(requests.map(b=>b.task),['GENERATE','REPAIR']);
 assert.equal(result.construction_attempts.length,2);
 assert.ok(result.construction_attempts.every(r=>r.status==='CONSTRUCTION_REJECTED'&&r.rule==='BPD-002'));
 const repair=requests[1].prompt.repair,rule=repair.triggering_rules.find(r=>r.rule_id==='BPD-002');
 assert.deepEqual(rule.grade_coverage.expected_grades,[1,2,3,4,5,6]);
 assert.deepEqual(rule.grade_coverage.received_grades,[5,6]);
 assert.deepEqual(rule.grade_coverage.missing_grades,[1,2,3,4]);
 assert.deepEqual(rule.grade_coverage.extra_grades,[]);assert.deepEqual(rule.grade_coverage.duplicated_grades,[]);
 assert.match(rule.expected,/grade_contribution_contract/);assert.match(rule.expected,/missing_grades/);
 assert.deepEqual(repair.previous_authoring_proposal,bad);assert.equal(hash(bad),before);
 assert.deepEqual(requests[1].prompt.grade_contribution_contract,requests[0].prompt.grade_contribution_contract);
 assert.ok(result.status!=='APPROVED');
});
test('complete six-grade proposal compiles with no PDA for grades one to four',()=>{
 const f=fixture(),before=hash(f),b=compileAuthoring(f.complete,f.src,f.plan,{blueprint_id:'offline',revision:2}).blueprint;
 assert.deepEqual(b.grade_contributions.map(g=>g.grade),[1,2,3,4,5,6]);
 for(const g of b.grade_contributions){
  assert.deepEqual(g.pda_ids,f.plan.grade_bindings.find(row=>row.grade===g.grade).pda_ids);
  assert.equal(g.curriculum_mode,g.grade<5?'TRANSVERSAL_PROJECT':'PDA_SELECTED');
 }
 assert.equal(hash(f),before);
});
for(const revision of evidence.revisions)test(`observed revision ${revision.revision} remains strict BPD-002`,()=>{
 const f=fixture(),bad=incomplete(f);
 assert.throws(()=>compileAuthoring(bad,f.src,f.plan,{blueprint_id:'offline',revision:revision.revision}),e=>e.rule==='BPD-002'&&e.message.includes('exact grade coverage required'));
});
test('repair diagnostics preserve membership, duplicates and original grade types without coercion',()=>{
 const f=fixture(),error={rule:'BPD-002',message:'BPD-002: exact grade coverage required'};
 const raw={grade_contributions:[{grade:'5'},{grade:6},{grade:6},{grade:7}]},before=hash(raw);
 const d=gradeContributionRepair(raw,f.plan,error);
 assert.deepEqual(d.received_grades,['5',6,6,7]);assert.deepEqual(d.missing_grades,[1,2,3,4,5]);
 assert.deepEqual(d.extra_grades,['5',7]);assert.deepEqual(d.duplicated_grades,[6]);assert.equal(hash(raw),before);
 assert.equal(gradeContributionRepair(raw,f.plan,{rule:'BPD-019',message:'coverage'}),null);
 assert.equal(gradeContributionRepair(raw,f.plan,{rule:'BPD-002',message:'BPD-002: exact pda_id coverage required'}),null);
});
test('unrelated noncompact GENERATE and REVIEW receive no compact grade contract',async()=>{
 const f=fixture(),blueprint=compileAuthoring(f.complete,f.src,f.plan,{blueprint_id:'offline',revision:1}).blueprint;
 const old=console.error,prior=process.env.MULTIPLAN_SHADOW_RUN;console.error=()=>{};process.env.MULTIPLAN_SHADOW_RUN='1';
 try{
  for(const task of ['GENERATE','REVIEW']){
   let sent;
   await callProvider(task,task==='REVIEW'?{...f.src,blueprint}:f.src,{endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'OFFLINE_CREDENTIAL',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return Response.json({output:{findings:[]}});}});
   assert.equal(sent.prompt.grade_contribution_contract,undefined);
  }
 }finally{console.error=old;if(prior===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=prior;}
});
