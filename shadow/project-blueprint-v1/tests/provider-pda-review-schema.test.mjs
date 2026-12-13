import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyEvidenceAudit,resolvePdaReviewReferences} from '../semantic-evidence.mjs';
import {buildPdaReviewSchemas,callProvider} from '../provider.mjs';
import {reviewBlueprint} from '../shadow.mjs';

const blueprintFixture=JSON.parse(readFileSync(new URL('../fixtures/PB-010.json',import.meta.url))).input;
const officialRows=JSON.parse(readFileSync(new URL('../../../recovery/curricular-source/data/pda/part-02.json',import.meta.url))).rows
 .filter(row=>['F3-SPC-1-026','F3-SPC-2-024'].includes(row.pda_id)).sort((a,b)=>a.grade-b.grade);
assert.equal(officialRows.length,2,'fixture uses both official PDA from the reported normal flow');
const makeInput=()=>{
 const input=structuredClone(blueprintFixture),oldByGrade=new Map(input.curriculum.pdas.map(row=>[row.grade,row]));
 input.constraints.grades=officialRows.map(row=>row.grade);
 input.constraints.selected_pda_ids=officialRows.map(row=>row.pda_id);
 input.curriculum.pdas=officialRows.map(({pda_id,grade,pda_official,source_id,verification_status,active})=>({pda_id,grade,pda_official,field:'Saberes y Pensamiento Científico',source_id,verification_status,active}));
 const idMap=new Map(officialRows.map((row,index)=>[oldByGrade.get(index===0?1:3).pda_id,row.pda_id]));
 input.blueprint.pda_analysis=officialRows.map((row,index)=>({...input.blueprint.pda_analysis[index],pda_id:row.pda_id,grade:row.grade,official_text:row.pda_official}));
 input.blueprint.grade_contributions=officialRows.map((row,index)=>({...input.blueprint.grade_contributions[index],contribution_id:`grade_${row.grade}`,grade:row.grade,pda_ids:[row.pda_id]}));
 input.blueprint.session_progression=input.blueprint.session_progression.map(session=>({...session,pda_focus:session.pda_focus.map(id=>idMap.get(id)||id)}));
 input.blueprint.ltg_strategy.selections=input.blueprint.ltg_strategy.selections.map(selection=>({...selection,pda_ids:selection.pda_ids.map(id=>idMap.get(id)||id)}));
 return input;
};
function enumProduct(node){
 if(!node||typeof node!=='object')return 1;
 let count=Array.isArray(node.enum)?node.enum.length:1;
 for(const [key,value]of Object.entries(node))if(key!=='enum'){
  if(Array.isArray(value))for(const child of value)count*=enumProduct(child);
  else if(value&&typeof value==='object')count*=enumProduct(value);
 }
 return count;
}
function pdaSubtree(schema){return schema.properties.pda_checks.items;}
function hasEnum(node){
 if(!node||typeof node!=='object')return false;
 if(Array.isArray(node.enum))return true;
 return Object.entries(node).some(([key,value])=>key!=='enum'&&(Array.isArray(value)?value.some(hasEnum):hasEnum(value)));
}

test('two real PDA review projections reduce Gemini enum state while retaining row shape and local evidence gates',async()=>{
 const input=makeInput(),{strictSchema,providerSchema,removed}=buildPdaReviewSchemas(input);
 const strictRows=strictSchema.properties.pda_checks,providerRows=providerSchema.properties.pda_checks;
 assert.equal(strictRows.minItems,2);assert.equal(strictRows.maxItems,2);
 assert.equal(providerRows.minItems,2);assert.equal(providerRows.maxItems,2);
 assert.ok(enumProduct(pdaSubtree(strictSchema))>1000,'the prior PDA projection has a large nested enum-state product');
 assert.equal(hasEnum(pdaSubtree(providerSchema)),false,'the Gemini PDA decoder gets a structural schema without nested enums');
 assert.ok(removed.some(item=>item.path.includes('component_checks')&&item.keyword==='minItems'));
 assert.equal(providerRows.items.properties.component_checks.minItems,undefined);
 assert.equal(providerRows.items.properties.component_checks.maxItems,undefined);
 const providerComponent=providerRows.items.properties.component_checks.items;
 assert.equal(providerSchema.properties.pda_reference_format.enum[0],'PDA_COMPONENT_QUOTES_V1');
 assert.equal(providerComponent.properties.component_type.type,'integer');
 for(const field of ['official_span','anchor_quote','contribution_quote','operation_quote','evidence_quote']){
  assert.equal(providerComponent.properties[field].type,'string',`${field} is an unconstrained literal quote string`);
  assert.equal(providerComponent.properties[field].enum,undefined,`${field} stays free of nested decoder enums`);
  assert.ok(providerComponent.required.includes(field));
 }
 JSON.parse(JSON.stringify(providerSchema));

 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 let captured;
 try{
  await callProvider('REVIEW',input,{endpoint:'https://example.test/plan-project-blueprint-v1-shadow',token:'synthetic-unit-test-token',reviewFocus:'PDA',fetchImpl:async(_url,init)=>{captured=JSON.parse(init.body);return new Response(JSON.stringify({output:{audit_version:'LOCAL_EVIDENCE_V1',pda_checks:[]}}),{status:200,headers:{'content-type':'application/json'}});}});
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }
 assert.deepEqual(captured.response_schema,providerSchema,'the captured request uses the simplified projection under the existing R2 operation contract');
 assert.equal(captured.prompt_version,'PROJECT_BLUEPRINT_SHADOW_V1_R2');
 assert.match(captured.prompt.instruction,/PDA_COMPONENT_QUOTES_V1/);
 assert.match(captured.prompt.instruction,/calcula y verifica de forma determinista las posiciones UTF-16 desde las fuentes inmutables/i);

 const incompleteAudit={pda_checks:input.curriculum.pdas.map(pda=>{
  const owner=input.blueprint.grade_contributions.find(row=>row.grade===pda.grade&&row.pda_ids.includes(pda.pda_id));
  const session=input.blueprint.session_progression.find(row=>row.pda_focus.includes(pda.pda_id));
  const stage=input.blueprint.project_stages.find(row=>session.expected_output_artifact_ids.includes(row.output_artifact_id));
  const anchor=pda.pda_official.slice(0,32);
  return {pda_id:pda.pda_id,grade:pda.grade,contribution_ids:[owner.contribution_id],stage_ids:[stage.stage_id],operation_quote:stage.student_operation.slice(0,48),artifact_ids:[stage.output_artifact_id],evidence_reason:'Synthetic claim.',component_checks:[{official_span:pda.pda_official,component_type:'ACTION',anchor_quote:anchor,contribution_id:owner.contribution_id,contribution_quote:owner.project_contribution,stage_id:stage.stage_id,operation_quote:stage.student_operation.slice(0,48),evidence_quote:owner.expected_evidence,bps004:'PASS',bps005:'PASS',reason:'Synthetic partial action'}],bps004:'PASS',bps005:'PASS'};
 })};
 const localStatuses=applyEvidenceAudit(input,incompleteAudit).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id));
 assert.deepEqual(localStatuses.map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const invented=structuredClone(incompleteAudit);invented.pda_checks.forEach(row=>row.component_checks[0].anchor_quote='cita no presente en el PDA');
 assert.deepEqual(applyEvidenceAudit(input,invented).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
});

function referenceAudit(input,{omitOperation=false,invalidType=false,malformedRange=false}={}){
 const checks=input.curriculum.pdas.map(pda=>{
  const owner=input.blueprint.grade_contributions.find(row=>row.grade===pda.grade&&row.pda_ids.includes(pda.pda_id));
  const artifactId=`reference_artifact_grade_${pda.grade}`,stageId=`reference_stage_grade_${pda.grade}`;
  const stage={stage_id:stageId,student_operation:pda.pda_official,output_artifact_id:artifactId,acceptance_criteria:[],consumed_by:[]};
  input.blueprint.project_stages.push(stage);
  input.blueprint.session_progression.push({pda_focus:[pda.pda_id],expected_output_artifact_ids:[artifactId]});
  owner.project_contribution=pda.pda_official;owner.expected_evidence=pda.pda_official;
  stage.student_operation=omitOperation?pda.pda_official.slice(0,35):pda.pda_official;
  const length=pda.pda_official.length;
  return {pda_id:pda.pda_id,grade:pda.grade,contribution_ids:[owner.contribution_id],stage_ids:[stage.stage_id],operation_quote:stage.student_operation,artifact_ids:[stage.output_artifact_id],evidence_reason:'Synthetic local reference-resolution case.',bps004:'PASS',bps005:'PASS',component_checks:[{component_type:invalidType?99:8,official_start:0,official_end:length,anchor_start:0,anchor_end:length,contribution_id:owner.contribution_id,contribution_start:0,contribution_end:length,stage_id:stage.stage_id,operation_start:0,operation_end:malformedRange?length+1:stage.student_operation.length,evidence_start:0,evidence_end:length,bps004:'PASS',bps005:'PASS',reason:'Synthetic local evidence reference.'}]};
 });
 return {audit:{audit_version:'LOCAL_EVIDENCE_V1',pda_reference_format:'PDA_COMPONENT_OFFSETS_V1',pda_checks:checks}};
}

test('local offset resolution reconstructs exact substrings from synthetic source evidence for both official PDA',()=>{
 const input=makeInput(),{audit}=referenceAudit(input),resolved=resolvePdaReviewReferences(input,audit);
 assert.equal(resolved.pda_checks.length,2);
 for(const row of resolved.pda_checks){
  const pda=input.curriculum.pdas.find(item=>item.pda_id===row.pda_id),component=row.component_checks[0];
  assert.equal(component.component_type,'OTHER');assert.equal(component.official_span,pda.pda_official);assert.equal(component.anchor_quote,pda.pda_official);
   assert.equal(component.contribution_quote,pda.pda_official,`owner contribution reference for ${pda.pda_id}`);assert.equal(component.operation_quote,pda.pda_official,`stage operation reference for ${pda.pda_id}`);assert.equal(component.evidence_quote,pda.pda_official,`owner evidence reference for ${pda.pda_id}`);
 }
 assert.deepEqual(applyEvidenceAudit(input,resolved).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['PASS','PASS']);
});

test('normal review path resolves references before the unchanged local audit',async()=>{
 const input=makeInput(),{audit}=referenceAudit(input);
 const result=await reviewBlueprint(input,{},async()=>({output:audit,telemetry:{}}));
 assert.deepEqual(result.findings.filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['PASS','PASS']);
 assert.equal(result.audit.pda_checks[0].component_checks[0].official_span,input.curriculum.pdas[0].pda_official);
});

test('valid references cannot convert omitted evidence into coverage or accept invalid type/ranges',()=>{
 const input=makeInput(),omitted=referenceAudit(input,{omitOperation:true}),resolved=resolvePdaReviewReferences(input,omitted.audit);
 assert.ok(resolved.pda_checks.every(row=>row.component_checks[0].operation_quote.length<pdaTextLength(input,row.pda_id)));
 assert.deepEqual(applyEvidenceAudit(input,resolved).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const invalidType=referenceAudit(input,{invalidType:true});
 assert.deepEqual(applyEvidenceAudit(input,resolvePdaReviewReferences(input,invalidType.audit)).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const malformed=referenceAudit(input,{malformedRange:true});
 assert.deepEqual(applyEvidenceAudit(input,resolvePdaReviewReferences(input,malformed.audit)).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
});

test('PDA_COMPONENT_QUOTES_V1 deterministically computes and verifies UTF-16 offsets on extensive 300+ char official PDAs',()=>{
 const longPda1='Indaga acerca de los inicios del México independiente, cuáles eran las condiciones sociales, económicas, políticas y culturales, por qué se designó a Iturbide como emperador, identificar el contexto internacional, qué países querían dominar a México y el impacto en el territorio nacional de las invasiones extranjeras.';
 const longPda2='Analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América: la Guerra de Texas y la apropiación del territorio, así como las implicaciones del Tratado de Guadalupe-Hidalgo en la modificación de los límites territoriales de nuestro país.';
 assert.equal(longPda1.length,319);
 assert.equal(longPda2.length,283);

 const contrib='El alumnado de 5.º grado indaga inicios del México independiente y sus condiciones sociales, económicas, políticas y culturales; explica por qué se designó a Iturbide como emperador, permite identificar el contexto internacional y países querían dominar a México junto con el impacto en el territorio nacional de las invasiones extranjeras. Además analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América, incluyendo la Guerra de Texas, la apropiación del territorio y las implicaciones del Tratado de Guadalupe-Hidalgo en la modificación de los límites territoriales de nuestro país.';
 const op='En equipos, 5.º grado indaga inicios del México independiente y condiciones sociales, económicas, políticas y culturales, contrasta por qué se designó a Iturbide como emperador, trabaja para identificar el contexto internacional y qué países querían dominar a México y registra el impacto en el territorio nacional de las invasiones extranjeras; luego analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América, la Guerra de Texas, la apropiación del territorio y las implicaciones del Tratado de Guadalupe-Hidalgo en la modificación de los límites territoriales de nuestro país.';
 const ev='Cuadro analítico y mapa histórico de 5.º donde el alumnado indaga inicios del México independiente, condiciones sociales, económicas, políticas y culturales, por qué se designó a Iturbide como emperador, identificar el contexto internacional, países querían dominar a México e impacto en el territorio nacional de las invasiones extranjeras; y analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América, la Guerra de Texas, apropiación del territorio e implicaciones del Tratado de Guadalupe-Hidalgo en la modificación de los límites territoriales de nuestro país.';

 const testInput={
  constraints:{selected_pda_ids:['F5-ENS-5-053','F5-ENS-5-054']},
  curriculum:{pdas:[{pda_id:'F5-ENS-5-053',grade:5,pda_official:longPda1},{pda_id:'F5-ENS-5-054',grade:5,pda_official:longPda2}]},
  methodology:{required_operations:[]},
  blueprint:{
   pda_analysis:[{pda_id:'F5-ENS-5-053',grade:5},{pda_id:'F5-ENS-5-054',grade:5}],
   grade_contributions:[{contribution_id:'grade_5',grade:5,pda_ids:['F5-ENS-5-053','F5-ENS-5-054'],project_contribution:contrib,expected_evidence:ev}],
   project_stages:[{stage_id:'stage_2',student_operation:op,output_artifact_id:'art_2',acceptance_criteria:[],consumed_by:[]}],
   session_progression:[{pda_focus:['F5-ENS-5-053','F5-ENS-5-054'],expected_output_artifact_ids:['art_2']}],
   final_outcome:{functional_requirements:[]}
  }
 };

 const spans1=[
  {official_span:'Indaga acerca de los inicios del México independiente,',anchor_quote:'Indaga',q:'indaga inicios del México independiente'},
  {official_span:'cuáles eran las condiciones sociales, económicas, políticas y culturales,',anchor_quote:'condiciones sociales, económicas, políticas y culturales',q:'condiciones sociales, económicas, políticas y culturales'},
  {official_span:'por qué se designó a Iturbide como emperador,',anchor_quote:'por qué se designó a Iturbide como emperador',q:'por qué se designó a Iturbide como emperador'},
  {official_span:'identificar el contexto internacional,',anchor_quote:'identificar el contexto internacional',q:'identificar el contexto internacional'},
  {official_span:'qué países querían dominar a México',anchor_quote:'países querían dominar a México',q:'países querían dominar a México'},
  {official_span:'y el impacto en el territorio nacional de las invasiones extranjeras.',anchor_quote:'impacto en el territorio nacional de las invasiones extranjeras',q:'impacto en el territorio nacional de las invasiones extranjeras'},
 ];
 // Split first span into two so "inicios del México independiente" is also anchored:
 spans1[0]={official_span:'Indaga acerca de los ',anchor_quote:'Indaga',q:'indaga inicios del México independiente'};
 spans1.splice(1,0,{official_span:'inicios del México independiente,',anchor_quote:'inicios del México independiente',q:'inicios del México independiente'});

 const spans2=[
  {official_span:'Analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América:',anchor_quote:'Analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América',q:'analiza causas y consecuencias de las invasiones al territorio mexicano por los Estados Unidos de América'},
  {official_span:'la Guerra de Texas',anchor_quote:'la Guerra de Texas',q:'la Guerra de Texas'},
  {official_span:'y la apropiación del territorio,',anchor_quote:'apropiación del territorio',q:'apropiación del territorio'},
  {official_span:'así como las implicaciones del Tratado de Guadalupe-Hidalgo',anchor_quote:'implicaciones del Tratado de Guadalupe-Hidalgo',q:'implicaciones del Tratado de Guadalupe-Hidalgo'},
  {official_span:'en la modificación de los límites territoriales de nuestro país.',anchor_quote:'modificación de los límites territoriales de nuestro país',q:'modificación de los límites territoriales de nuestro país'},
 ];

 const buildCheck=(pda_id,items)=>({
  pda_id,grade:5,contribution_ids:['grade_5'],stage_ids:['stage_2'],operation_quote:op.slice(0,120),artifact_ids:['art_2'],
  evidence_reason:'Cobertura completa por componente.',bps004:'PASS',bps005:'PASS',
  component_checks:items.map(it=>({
   component_type:0,official_span:it.official_span,anchor_quote:it.anchor_quote,
   contribution_id:'grade_5',contribution_quote:it.q,
   stage_id:'stage_2',operation_quote:it.q,evidence_quote:it.q,
   bps004:'PASS',bps005:'PASS',reason:'Acreditado literalmente.'
  }))
 });

 const audit={audit_version:'LOCAL_EVIDENCE_V1',pda_reference_format:'PDA_COMPONENT_QUOTES_V1',pda_checks:[buildCheck('F5-ENS-5-053',spans1),buildCheck('F5-ENS-5-054',spans2)]};
 const resolved=resolvePdaReviewReferences(testInput,audit);

 // Verify deterministic UTF-16 offsets reconstruct exact immutable substrings and cover full lengths 319 and 283.
 const firstCheck=resolved.pda_checks[0],secondCheck=resolved.pda_checks[1];
 assert.equal(firstCheck.component_checks[0].official_start,0);
 assert.equal(firstCheck.component_checks.at(-1).official_end,319);
 assert.equal(secondCheck.component_checks[0].official_start,0);
 assert.equal(secondCheck.component_checks.at(-1).official_end,283);
 for(const c of firstCheck.component_checks){
  assert.equal(longPda1.slice(c.official_start,c.official_end),c.official_span);
  assert.equal(longPda1.slice(c.anchor_start,c.anchor_end),c.anchor_quote);
  assert.equal(contrib.slice(c.contribution_start,c.contribution_end),c.contribution_quote);
  assert.equal(op.slice(c.operation_start,c.operation_end),c.operation_quote);
  assert.equal(ev.slice(c.evidence_start,c.evidence_end),c.evidence_quote);
 }
 assert.deepEqual(applyEvidenceAudit(testInput,resolved).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['PASS','PASS']);

 // Paraphrase or omitted span must still be rejected as NOT_EVALUABLE.
 const paraphrased=structuredClone(audit);
 paraphrased.pda_checks[0].component_checks[2].operation_quote='explicación parafraseada de condiciones del siglo XIX';
 assert.deepEqual(applyEvidenceAudit(testInput,resolvePdaReviewReferences(testInput,paraphrased)).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);

 const truncated=structuredClone(audit);
 truncated.pda_checks[1].component_checks.pop();
 assert.deepEqual(applyEvidenceAudit(testInput,resolvePdaReviewReferences(testInput,truncated)).filter(row=>['BPS-004','BPS-005'].includes(row.rule_id)).map(row=>row.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
});

function pdaTextLength(input,pdaId){return input.curriculum.pdas.find(row=>row.pda_id===pdaId).pda_official.length;}
