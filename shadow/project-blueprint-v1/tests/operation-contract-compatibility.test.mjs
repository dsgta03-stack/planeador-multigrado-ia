import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {callProvider,buildPdaReviewSchemas,PROMPT_VERSION,REVIEWER_VERSION,SHADOW_OPERATION_CONTRACT_VERSION} from '../provider.mjs';
import {classifyShadowOperation,BLUEPRINT_PROMPT_VERSION} from '../../../supabase/functions/plan-project-blueprint-v1-shadow/operation-contract.mjs';

const input=JSON.parse(readFileSync(new URL('../fixtures/PB-010.json',import.meta.url))).input;

test('captured GENERATE, REVIEW and REPAIR requests use the deployed operation contract while keeping R3 internal versions',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';
 process.env.NODE_ENV='test';
 const captured=[];
 try{
  for(const task of ['GENERATE','REVIEW','REPAIR']){
   const taskInput=task==='REVIEW'?{...input,blueprint:input.blueprint}:input;
   await callProvider(task,taskInput,{
    endpoint:'https://example.test/plan-project-blueprint-v1-shadow',
    token:'synthetic-unit-test-token',
    ...(task==='REPAIR'?{repair:{instruction:'Repair only the reported local diagnostics'}}:{}),
    ...(task==='REVIEW'?{reviewFocus:'PDA'}:{}),
    fetchImpl:async(_url,init)=>{
     captured.push(JSON.parse(init.body));
     return new Response(JSON.stringify({output:{audit_version:'LOCAL_EVIDENCE_V1',pda_checks:[]}}),{status:200,headers:{'content-type':'application/json'}});
    },
   });
  }
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }

 assert.equal(BLUEPRINT_PROMPT_VERSION,'PROJECT_BLUEPRINT_SHADOW_V1_R2');
 assert.equal(SHADOW_OPERATION_CONTRACT_VERSION,BLUEPRINT_PROMPT_VERSION);
 assert.equal(PROMPT_VERSION,'PROJECT_BLUEPRINT_SHADOW_V1_R3');
 assert.equal(REVIEWER_VERSION,'LOCAL_EVIDENCE_V1_INDEXED_REFERENCES_R4');
 assert.deepEqual(captured.map(({task})=>task),['GENERATE','REVIEW','REPAIR']);
 for(const body of captured){
  assert.equal(body.prompt_version,BLUEPRINT_PROMPT_VERSION);
  assert.equal(classifyShadowOperation(body).valid,true,`${body.task} must pass the checked-in Edge classifier`);
  assert.equal(classifyShadowOperation({...body,prompt_version:PROMPT_VERSION}).valid,false,'R3 is an internal prompt revision, not an accepted transport contract');
 }

 const review=captured[1];
 const components=review.response_schema.properties.pda_checks.items.properties.component_checks;
 assert.equal(components.minItems,undefined,'nested array limits stay out of the high-state PDA decoder projection');
 assert.equal(components.items.properties.contribution_ref.type,'array');
 assert.equal(components.items.properties.contribution_ref.enum,undefined);
 assert.equal(components.items.properties.evidence_ref.type,'array');
 assert.equal(components.items.properties.evidence_ref.enum,undefined);
 assert.equal(review.response_schema.properties.pda_reference_format.enum[0],'PDA_COMPONENT_REFS_V2');
 const strict=buildPdaReviewSchemas({...input,blueprint:input.blueprint}).strictSchema.properties.pda_checks.items.properties.component_checks;
 assert.equal(strict.minItems,1,'the strict local component evidence contract remains');
 assert.ok(Array.isArray(strict.items.properties.contribution_quote.enum));
 assert.ok(Array.isArray(strict.items.properties.evidence_quote.enum));
});

test('non-durable Blueprint pilot preserves both evidence families on the R2 wire',async()=>{
 const previous={run:process.env.MULTIPLAN_SHADOW_RUN,node:process.env.NODE_ENV};
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 try{
  const {reviewBlueprint}=await import('../shadow.mjs');
  const sent=[];
  const options={endpoint:'https://example.test/plan-project-blueprint-v1-shadow',token:'synthetic-unit-test-token',
   fetchImpl:async(_url,init)=>{
    const body=JSON.parse(init.body);sent.push(body);
    assert.equal(classifyShadowOperation(body).valid,true);
    const result=Object.fromEntries(body.response_schema.required.filter(key=>key!=='audit_version').map(key=>[key,[]]));
    return new Response(JSON.stringify({output:{audit_version:'LOCAL_EVIDENCE_V1',...result}}),{status:200});
   },
  };
  const pilot=await reviewBlueprint(input,{...options,combineBlueprintReview:true});
  assert.deepEqual(sent.map(body=>body.prompt.review_focus),['GLOBAL','PDA','STAGES_METHOD']);
  assert.deepEqual(sent.at(-1).response_schema.required,['audit_version','stage_checks','methodology_checks']);
  const baseline=await reviewBlueprint(input,options);
  assert.deepEqual(sent.slice(3).map(body=>body.prompt.review_focus),['GLOBAL','PDA','STAGES','METHOD']);
  assert.deepEqual(pilot.findings,baseline.findings);
  assert.equal(pilot.findings.find(row=>row.rule_id==='BPS-007').status,'NOT_EVALUABLE');
 }finally{
  if(previous.run===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=previous.run;
  if(previous.node===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous.node;
 }
});
