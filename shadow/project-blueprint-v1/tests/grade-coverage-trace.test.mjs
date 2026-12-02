import test from 'node:test';
import assert from 'node:assert/strict';
import {traceGradeCoverage} from '../grade-coverage-trace.mjs';
import {sources,candidate} from '../fixtures/build.mjs';
import {constructionPlan,compileConstruction} from '../construction.mjs';
import {generateShadow} from '../shadow.mjs';

const correlation='11111111-1111-4111-8111-111111111111';
function capture(args){
 const logs=[],original=console.error;
 try{console.error=(marker,text)=>logs.push({marker,...JSON.parse(text)});traceGradeCoverage(args);}
 finally{console.error=original;}
 return logs[0];
}
const diagnostic=proposal=>capture({phase:'input',revision:2,correlation_id:correlation,proposal,
 plan:{grade_bindings:[1,2,3,4,5,6].map(grade=>({grade}))}});
for(const [name,rows,missing,extra,duplicates,exact] of [
 ['exact reordered',[6,2,4,1,5,3],[],[],[],true],
 ['missing',[5,6],[1,2,3,4],[],[],false],
 ['extra',[1,2,3,4,5,6,7],[],[7],[],false],
 ['duplicate',[1,2,3,4,5,6,6],[],[],[6],false],
 ['string grade',[1,2,3,4,'5',6],[5],['5'],[],false],
 ['null grade',[1,2,3,4,null,6],[5],[null],[],false],
 ['boolean grade',[1,2,3,4,true,6],[5],[true],[],false]
])test(`coverage trace preserves original values: ${name}`,()=>{
 const proposal={grade_contributions:rows.map(grade=>({grade}))},before=structuredClone(proposal);
 const log=diagnostic(proposal);
 assert.deepEqual(log.received_grades,rows);
 assert.deepEqual(log.missing_grades,missing);
 assert.deepEqual(log.extra_grades,extra);
 assert.deepEqual(log.duplicated_grades,duplicates);
 assert.equal(log.exact_grade_coverage,exact);
 assert.deepEqual(proposal,before);
 assert.deepEqual(log.grade_types.map(row=>row.grade_type),rows.map(grade=>grade===null?'null':typeof grade));
});
test('absent, null, invalid arrays and absent grade remain distinct',()=>{
 for(const [proposal,state] of [[{},'missing'],[{grade_contributions:null},'null'],[{grade_contributions:{}},'object'],[{grade_contributions:'secret-cookie'},'string']]){
  const log=diagnostic(proposal);
  assert.equal(log.grade_contributions_state,state);
  assert.equal(log.received_grades,null);
  assert.equal(log.exact_grade_coverage,false);
  assert.deepEqual(log.missing_grades,[1,2,3,4,5,6]);
 }
 const log=diagnostic({grade_contributions:[{},null,{grade:null},{grade:undefined}]});
 assert.deepEqual(log.grade_types.map(row=>row.grade_state),['missing','missing','null','undefined']);
});
test('only technical coverage is logged, arbitrary invalid payloads are redacted',()=>{
 const secret='Bearer private-token';
 const log=diagnostic({headers:{authorization:secret},prompt:'private prompt',
  grade_contributions:[{grade:secret},{grade:{cookie:'private cookie'}}]});
 const text=JSON.stringify(log);
 for(const forbidden of [secret,'private cookie','private prompt','authorization','headers'])assert.equal(text.includes(forbidden),false);
 assert.equal(log.grade_types[0].grade_type,'string');
 assert.equal(log.grade_types[1].grade_type,'object');
});

function validConstruction(){
 const src=sources({grades:[1,2,3,4,5,6],selectedGrades:[1,3]});
 const plan=constructionPlan(src);
 const ids={frame:'planning',investigate:'production',apply:'intervention',questions:'artifact_planning',shared_explanations:'artifact_production',completion:'artifact_intervention'};
 const remap=x=>typeof x==='string'?(ids[x]||x):Array.isArray(x)?x.map(remap):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,remap(v)])):x;
 const proposal=remap(candidate(src));
 proposal.construction_evidence=plan.coverage_matrix.map(row=>{
  const stage=proposal.project_stages.find(stage=>stage.stage_id===row.stage_id);
  return {operation:row.operation,stage_id:row.stage_id,student_operation_quote:stage.student_operation,evidence_quote:stage.expected_output};
 });
 return {src,plan,proposal};
}
test('valid transversal grades and functional construction output remain identical',()=>{
 const {plan,proposal}=validConstruction(),baseline=compileConstruction(proposal,plan);
 const log=capture({phase:'input',revision:1,proposal,plan,correlation_id:correlation});
 assert.equal(log.exact_grade_coverage,true);
 assert.deepEqual(compileConstruction(proposal,plan),baseline);
 assert.ok(baseline.blueprint.grade_contributions.filter(row=>[2,4,5,6].includes(row.grade)).every(row=>row.curriculum_mode==='TRANSVERSAL_PROJECT'&&row.pda_ids.length===0));
 const original=console.error;
 try{
  console.error=()=>{throw Error('unavailable sink');};
  traceGradeCoverage({phase:'input',revision:1,proposal,plan});
  assert.deepEqual(compileConstruction(proposal,plan),baseline);
 }finally{console.error=original;}
});
test('all invalid coverage shapes retain the exact construction rejection with telemetry',()=>{
 for(const grades of [[1,3],[1,2,3,4,5,6,7],[1,2,3,4,5,5],[1,2,3,4,'5',6],[1,2,3,4,null,6],null,undefined,{}]){
  const {plan,proposal}=validConstruction();
  if(grades===undefined)delete proposal.grade_contributions;
  else proposal.grade_contributions=Array.isArray(grades)?grades.map(grade=>({grade})):grades;
  const reject=()=>assert.throws(()=>compileConstruction(proposal,plan),error=>error.code==='CONSTRUCTION_REJECTED'&&error.rule==='BPD-002'&&error.message==='BPD-002: exact grade coverage required');
  reject();
  capture({phase:'input',revision:2,proposal,plan,correlation_id:correlation});
  reject();
 }
});
test('traces correlate both rejected revisions without changing repair or BPD-002',async()=>{
 const src=sources(),plan=constructionPlan(src),logs=[],calls=[],original=console.error;
 const provider=async(task)=>{
  calls.push(task);
  const proposal=candidate(src);proposal.grade_contributions=proposal.grade_contributions.filter(row=>row.grade===3);
  return {output:proposal,telemetry:{attempts:[{request_id:correlation}]}};
 };
 let result;
 try{
  console.error=(marker,text)=>logs.push({marker,...JSON.parse(text)});
  result=await generateShadow(src,{constructionPlan:plan},provider);
 }finally{console.error=original;}
 assert.deepEqual(calls,['GENERATE','REPAIR']);
 assert.equal(result.status,'CONSTRUCTION_REJECTED');
 assert.equal(result.errors[0].error,'Error: BPD-002: exact grade coverage required');
 assert.deepEqual(logs.map(row=>row.revision),[1,1,2,2]);
 assert.equal(new Set(logs.map(row=>row.correlation_id)).size,1);
 assert.ok(logs.every(row=>row.correlation_id&&row.request_ids[0]===correlation));
 assert.deepEqual(logs.filter(row=>row.marker==='[BPD002_GRADE_COVERAGE_REJECTED]').map(row=>row.missing_grades),[[1],[1]]);
 try{
  console.error=()=>{throw Error('unavailable sink');};
  const failedSink=await generateShadow(src,{constructionPlan:plan},provider);
  assert.equal(failedSink.status,result.status);
  assert.deepEqual(failedSink.errors,result.errors);
  assert.deepEqual(failedSink.construction_attempts,result.construction_attempts);
 }finally{console.error=original;}
});
