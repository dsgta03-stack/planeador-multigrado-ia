import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {callProvider,buildPdaReviewSchemas} from '../provider.mjs';
import {AUTHORING_INSTRUCTION} from '../authoring-proposal.mjs';
import {applyEvidenceAudit,stageCheckDiagnostics,stageReviewTelemetry,REVIEW_SCHEMA} from '../semantic-evidence.mjs';
import {generateShadow,reviewBlueprint} from '../shadow.mjs';
import {BPS} from '../catalog.mjs';
const input=JSON.parse(readFileSync(new URL('../fixtures/PB-010.json',import.meta.url))).input;
const rows=()=>input.blueprint.project_stages.map(s=>({stage_id:s.stage_id,operation_quote:s.student_operation,artifact_id:s.output_artifact_id,criteria_quote:s.acceptance_criteria[0],consumed_by:[...s.consumed_by],outcome_link:'Synthetic local evidence explanation',bps007:'PASS'}));
const finding=(checks,findings=[])=>applyEvidenceAudit(input,{stage_checks:checks,findings}).find(x=>x.rule_id==='BPS-007');
function pdaEvidenceCase({complete=true}={}){
 const official='El alumnado lee cantidades, escribe su representación, las ordena e interpreta para comparar magnitudes.';
 const completeContribution='El alumnado lee cantidades, escribe su representación, las ordena e interpreta para comparar magnitudes con registros del grupo.';
 const completeEvidence='El alumnado lee cantidades, escribe su representación, las ordena e interpreta para comparar magnitudes.';
 const completeOperation='El alumnado lee cantidades recolectadas, escribe su representación, las ordena e interpreta y usa las representaciones para comparar magnitudes.';
 const contribution=complete?completeContribution:'El alumnado cuenta colecciones con marcas.';
 const evidence=complete?completeEvidence:'Registro del conteo con marcas.';
 const operation=complete?completeOperation:'El grupo cuenta las cantidades recolectadas con marcas.';
 const spans=['El alumnado lee cantidades, ','escribe su representación, ','las ordena ','e interpreta ','para comparar magnitudes.'];
 const anchors=['alumnado lee cantidades','escribe su representación','ordena','interpreta','comparar magnitudes'];
 const component_checks=spans.map((official_span,i)=>({official_span,component_type:['ACTION','ACTION','ACTION','ACTION','PURPOSE'][i],anchor_quote:anchors[i],contribution_id:'grade_1_pda',contribution_quote:contribution,stage_id:'session_2',operation_quote:operation,evidence_quote:evidence,bps004:'PASS',bps005:'PASS',reason:'Componente del mismo grado, con acción y evidencia identificables.'}));
 const testInput={constraints:{selected_pda_ids:['PDA-SYNTHETIC-1']},curriculum:{pdas:[{pda_id:'PDA-SYNTHETIC-1',grade:1,pda_official:official}]},methodology:{required_operations:[]},blueprint:{pda_analysis:[{pda_id:'PDA-SYNTHETIC-1',grade:1}],grade_contributions:[{contribution_id:'grade_1_pda',grade:1,pda_ids:['PDA-SYNTHETIC-1'],project_contribution:contribution,expected_evidence:evidence}],project_stages:[{stage_id:'session_2',student_operation:operation,output_artifact_id:'artifact_1',acceptance_criteria:[],consumed_by:[]}],final_outcome:{functional_requirements:[]}}};
 const pda_check={pda_id:'PDA-SYNTHETIC-1',grade:1,contribution_ids:['grade_1_pda'],stage_ids:['session_2'],operation_quote:operation,artifact_ids:['artifact_1'],evidence_reason:'La operación muestra el desempeño de este PDA.',component_checks,bps004:'PASS',bps005:'PASS'};
 return {testInput,pda_check};
}
function legacyPdaAccepts(testInput,row){
 const p=testInput.curriculum.pdas[0],stage=testInput.blueprint.project_stages[0],owner=testInput.blueprint.grade_contributions[0];
 return row.grade===p.grade&&row.contribution_ids.includes(owner.contribution_id)&&row.stage_ids.every(id=>testInput.blueprint.project_stages.some(s=>s.stage_id===id))&&row.operation_quote&&stage.student_operation.includes(row.operation_quote)&&row.artifact_ids.includes(stage.output_artifact_id)&&row.evidence_reason.trim().length>0;
}
// Preserve the pre-change BPS-007 evaluator, including its short-circuit exceptions.
function previous(checks){
 const results=input.blueprint.project_stages.map(s=>{
  const matches=checks.filter(c=>c.stage_id===s.stage_id);if(matches.length!==1)return 'NOT_EVALUABLE';
  const c=matches[0];if(!['PASS','FAIL','NOT_EVALUABLE'].includes(c.bps007))return 'NOT_EVALUABLE';
  const valid=()=>typeof c.operation_quote==='string'&&c.operation_quote.trim().length>0&&s.student_operation.includes(c.operation_quote)&&c.artifact_id===s.output_artifact_id&&c.criteria_quote.trim().length>0&&s.acceptance_criteria.some(a=>a.includes(c.criteria_quote))&&c.consumed_by.length>0&&c.consumed_by.every(id=>s.consumed_by.includes(id))&&c.outcome_link.trim().length>0;
  return c.bps007==='PASS'&&!valid()?'NOT_EVALUABLE':c.bps007;
 });
 return results.includes('FAIL')?'FAIL':results.includes('NOT_EVALUABLE')||!results.length?'NOT_EVALUABLE':'PASS';
}
for(const [name,mutate,reason] of [
 ['missing',r=>r.shift(),'STAGE_CHECK_MISSING'],
 ['duplicate',r=>r.push(structuredClone(r[0])),'STAGE_CHECK_DUPLICATE'],
 ['invalid status',r=>r[0].bps007='INVALID','BPS007_STATUS_INVALID'],
 ['empty action',r=>r[0].operation_quote=' ','OPERATION_QUOTE_EMPTY'],
 ['nonliteral action',r=>r[0].operation_quote='PARAPHRASE','OPERATION_QUOTE_NOT_LITERAL'],
 ['artifact',r=>r[0].artifact_id='WRONG','ARTIFACT_ID_MISMATCH'],
 ['empty criterion',r=>r[0].criteria_quote=' ','CRITERIA_QUOTE_EMPTY'],
 ['nonliteral criterion',r=>r[0].criteria_quote='PARAPHRASE','CRITERIA_QUOTE_NOT_LITERAL'],
 ['empty consumer',r=>r[0].consumed_by=[],'CONSUMED_BY_EMPTY'],
 ['invalid consumer',r=>r[0].consumed_by=['WRONG'],'CONSUMED_BY_INVALID'],
 ['empty outcome',r=>r[0].outcome_link=' ','OUTCOME_LINK_EMPTY'],
 ['reviewer incomplete',r=>r[0].bps007='NOT_EVALUABLE','REVIEWER_NOT_EVALUABLE'],
 ['reviewer fail',r=>r[0].bps007='FAIL','REVIEWER_FAIL']
])test(`BPS-007 diagnostic: ${name}; status unchanged`,()=>{
 const checks=rows();mutate(checks);const before=structuredClone(checks),f=finding(checks);
 assert.equal(f.status,previous(checks));
 const diagnostic=stageCheckDiagnostics(input,checks)[0];assert.ok(diagnostic.reasons.includes(reason));
 assert.deepEqual(JSON.parse(f.observed).stage_diagnostics[0],diagnostic);
 assert.deepEqual(checks,before);
});
test('BPS-004/005 rejects the former partial-operation plus affirmative-rationale false PASS',()=>{
 const {testInput,pda_check}=pdaEvidenceCase({complete:false});delete pda_check.component_checks;
 assert.equal(legacyPdaAccepts(testInput,pda_check),true,'the previous contract accepted a partial operation quote and affirmative rationale');
 const findings=applyEvidenceAudit(testInput,{pda_checks:[pda_check],stage_checks:[],methodology_checks:[],findings:[{rule_id:'BPS-004',status:'PASS'},{rule_id:'BPS-005',status:'PASS'}]});
 assert.equal(findings.find(f=>f.rule_id==='BPS-004').status,'NOT_EVALUABLE');assert.equal(findings.find(f=>f.rule_id==='BPS-005').status,'NOT_EVALUABLE');
});
test('BPS-004/005 PASS requires complete literal component trace through owner contribution, operation and grade evidence',()=>{
 const {testInput,pda_check}=pdaEvidenceCase();
 const findings=applyEvidenceAudit(testInput,{pda_checks:[pda_check],stage_checks:[],methodology_checks:[],findings:[]});
 assert.equal(findings.find(f=>f.rule_id==='BPS-004').status,'PASS');assert.equal(findings.find(f=>f.rule_id==='BPS-005').status,'PASS');
 assert.ok(REVIEW_SCHEMA.properties.pda_checks.items.required.includes('component_checks'));
});
test('BPS-004/005 rejects component anchors absent from the owned operation and evidence',()=>{
 const {testInput,pda_check}=pdaEvidenceCase({complete:false});
 const findings=applyEvidenceAudit(testInput,{pda_checks:[pda_check],stage_checks:[],methodology_checks:[],findings:[]});
 assert.equal(findings.find(f=>f.rule_id==='BPS-004').status,'NOT_EVALUABLE');assert.equal(findings.find(f=>f.rule_id==='BPS-005').status,'NOT_EVALUABLE');
});
test('PDA reviewer keeps exhaustive local evidence checks and sends a low-state decoder shape',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;let sent;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 try{
  await callProvider('REVIEW',input,{endpoint:'https://example.test/plan-project-blueprint-v1-shadow',token:'synthetic-unit-test-token',reviewFocus:'PDA',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({output:{audit_version:'LOCAL_EVIDENCE_V1',pda_checks:[]}}),{status:200,headers:{'content-type':'application/json'}});}});
 }finally{if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;}
 const componentArray=sent.response_schema.properties.pda_checks.items.properties.component_checks;
 const strict=buildPdaReviewSchemas(input).strictSchema,strictComponents=strict.properties.pda_checks.items.properties.component_checks;
 assert.equal(componentArray.minItems,undefined,'unbounded nested component lists stay out of the provider decoder');
 assert.equal(componentArray.items.properties.contribution_quote.type,'string');
 assert.equal(componentArray.items.properties.contribution_quote.enum,undefined);
 assert.equal(componentArray.items.properties.evidence_quote.type,'string');
 assert.equal(componentArray.items.properties.evidence_quote.enum,undefined);
 assert.equal(sent.response_schema.properties.pda_reference_format.enum[0],'PDA_COMPONENT_QUOTES_V1');
 assert.equal(strictComponents.minItems,1,'the strict local projection still requires component evidence');
 assert.deepEqual(strictComponents.items.properties.contribution_quote.enum,[...new Set(input.blueprint.grade_contributions.filter(row=>input.constraints.selected_pda_ids.some(id=>row.pda_ids.includes(id))).map(row=>row.project_contribution))]);
 assert.deepEqual(strictComponents.items.properties.evidence_quote.enum,[...new Set(input.blueprint.grade_contributions.filter(row=>input.constraints.selected_pda_ids.some(id=>row.pda_ids.includes(id))).map(row=>row.expected_evidence))]);
 assert.match(sent.system,/component_checks ordenados que cubran el texto COMPLETO/);
 assert.match(sent.prompt.review_focus==='PDA'?sent.prompt.instruction:'',/no uses una cita parcial de operación ni una razón afirmativa/);
 assert.match(AUTHORING_INSTRUCTION,/cada acción, objeto, cantidad, límite, regularidad, condición, relación y finalidad/);
 assert.match(readFileSync(new URL('../provider.mjs',import.meta.url),'utf8'),/Para cada PDA aterriza en project_contribution, expected_evidence y las student_operation pertinentes/);
 assert.match(sent.prompt.instruction,/grado propietario/);
});
test('valid local stages PASS without GLOBAL finding; explicit FAIL prevails',()=>{
 const checks=rows();assert.equal(finding(checks).status,'PASS');
 assert.equal(finding(checks,[{rule_id:'BPS-007',status:'NOT_EVALUABLE'}]).status,'PASS');
 assert.equal(finding(checks,[{rule_id:'BPS-007',status:'FAIL'}]).status,'FAIL');
 checks[0].bps007='FAIL';checks.pop();assert.equal(finding(checks).status,'FAIL');
});
test('diagnostics preserve malformed-response exception behavior',()=>{
 const checks=rows();delete checks[0].criteria_quote;
 assert.throws(()=>previous(checks),TypeError);assert.throws(()=>finding(checks),TypeError);
});
test('summary has bounded diagnostics and no long pedagogical text',()=>{
 const checks=rows();checks[0].outcome_link='PRIVATE_LONG_TEXT'.repeat(1000);checks[0].artifact_id='WRONG';
 const f=finding(checks),summary=JSON.parse(f.observed);
 assert.equal(summary.not_evaluable_count,1);assert.equal(summary.fail_count,0);
 assert.equal(summary.pass_count,checks.length-1);assert.ok(f.observed.length<1500);
 assert.ok(!f.observed.includes('PRIVATE_LONG_TEXT'));assert.ok(!f.observed.includes(checks[0].operation_quote));
});
test('STAGES telemetry retains parsed count, IDs, output tokens and finish reason only',()=>{
 const t=stageReviewTelemetry({stage_checks:rows()},{finish_reason:'STOP',text_length:123,usage:{candidatesTokenCount:42},candidate_text:'SECRET'});
 assert.deepEqual(t,{finish_reason:'STOP',output_token_count:42,text_length:123,parse_status:'JSON_PARSED',stage_checks_count:rows().length,stage_ids:rows().map(x=>x.stage_id)});
 assert.ok(!JSON.stringify(t).includes('SECRET'));
});
test('review and terminal log expose compact stage diagnostics without candidate text or secrets',async()=>{
 const audit={audit_version:'LOCAL_EVIDENCE_V1',stage_checks:rows(),findings:Object.entries(BPS).map(([rule_id,expected])=>({rule_id,expected,severity:'CRITICAL',status:'PASS',scope:'synthetic',observed:'Synthetic'}))};
 audit.stage_checks[0].criteria_quote='WRONG';
 // Reviewer FAIL rows bypass evidence validation for these unrelated synthetic units.
 audit.pda_checks=input.curriculum.pdas.map(p=>({pda_id:p.pda_id,bps004:'NOT_EVALUABLE',bps005:'NOT_EVALUABLE'}));
 audit.methodology_checks=input.methodology.required_operations.map(operation_id=>({operation_id,bps008:'NOT_EVALUABLE'}));
 const telemetry={finish_reason:'STOP',text_length:123,usage:{candidatesTokenCount:42},candidate_text:'SECRET_CANDIDATE',authorization:'SECRET_BEARER'};
 const semantic=await reviewBlueprint(input,{},async()=>({output:audit,telemetry}));
 assert.equal(semantic.telemetry.stages_review.stage_checks_count,rows().length);
 const {blueprint,...src}=input,logs=[],old=console.error;
 try{
  console.error=(...args)=>logs.push(args.join(' '));
  const result=await generateShadow(src,{},async task=>({output:task==='REVIEW'?audit:blueprint,telemetry}));
  assert.equal(result.gate.status,'NOT_EVALUABLE');assert.equal(result.status,'NEEDS_REPAIR');
 }finally{console.error=old;}
 const log=logs.find(x=>x.startsWith('[BLUEPRINT_BPS007_DIAGNOSTIC]'));
 assert.ok(log);assert.ok(log.includes('CRITERIA_QUOTE_NOT_LITERAL'));assert.ok(log.includes('STOP'));
 assert.ok(log.length<1500);assert.ok(!log.includes('SECRET'));assert.ok(!log.includes(rows()[0].operation_quote));
});

test('STAGES reviewer omits long operation_quote enum to avoid Gemini schema state overflow while local gate stays strict',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;let sent;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 try{
  await callProvider('REVIEW',input,{endpoint:'https://example.test/plan-project-blueprint-v1-shadow',token:'synthetic-unit-test-token',reviewFocus:'STAGES',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({output:{audit_version:'LOCAL_EVIDENCE_V1',stage_checks:rows()}}),{status:200,headers:{'content-type':'application/json'}});}});
 }finally{if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;}
 assert.equal(sent.response_schema.properties.stage_checks.items.properties.operation_quote.type,'string');
 assert.equal(sent.response_schema.properties.stage_checks.items.properties.operation_quote.enum,undefined);
});

test('BPS-004/005 accepts Spanish verb inflection in literal operation quote while rejecting paraphrases',()=>{
 const official='Indaga en fuentes bibliográficas cómo era la educación de niñas y niños.';
 const contribution='Indaga en fuentes bibliográficas cómo era la educación de niñas y niños del México independiente.';
 const evidence='Registros de cómo indagar en fuentes bibliográficas acerca de la educación de niñas y niños.';
 const operation='Los estudiantes acuden al acervo para indagar en fuentes bibliográficas sobre la educación de niñas y niños.';
 const makeInput=op=>({constraints:{selected_pda_ids:['PDA-VERB-1']},curriculum:{pdas:[{pda_id:'PDA-VERB-1',grade:5,pda_official:official}]},methodology:{required_operations:[]},blueprint:{pda_analysis:[{pda_id:'PDA-VERB-1',grade:5}],grade_contributions:[{contribution_id:'grade_5',grade:5,pda_ids:['PDA-VERB-1'],project_contribution:contribution,expected_evidence:evidence}],project_stages:[{stage_id:'session_2',student_operation:op,output_artifact_id:'artifact_2',acceptance_criteria:[],consumed_by:[]}],final_outcome:{functional_requirements:[]}}});
 const makeCheck=opQuote=>({pda_id:'PDA-VERB-1',grade:5,contribution_ids:['grade_5'],stage_ids:['session_2'],operation_quote:opQuote,artifact_ids:['artifact_2'],evidence_reason:'Cobertura literal.',bps004:'PASS',bps005:'PASS',component_checks:[
  {official_span:'Indaga en fuentes bibliográficas ',component_type:'ACTION',anchor_quote:'Indaga en fuentes bibliográficas',contribution_id:'grade_5',contribution_quote:contribution,stage_id:'session_2',operation_quote:opQuote,evidence_quote:evidence,bps004:'PASS',bps005:'PASS',reason:'ok'},
  {official_span:'cómo era la educación de niñas y niños.',component_type:'OBJECT',anchor_quote:'educación de niñas y niños',contribution_id:'grade_5',contribution_quote:contribution,stage_id:'session_2',operation_quote:opQuote,evidence_quote:evidence,bps004:'PASS',bps005:'PASS',reason:'ok'}
 ]});
 const okFindings=applyEvidenceAudit(makeInput(operation),{pda_checks:[makeCheck(operation)],stage_checks:[],methodology_checks:[],findings:[]});
 assert.equal(okFindings.find(f=>f.rule_id==='BPS-004').status,'PASS');
 assert.equal(okFindings.find(f=>f.rule_id==='BPS-005').status,'PASS');
 const paraphrased='Los estudiantes revisan libros escolares sobre la educación de niñas y niños.';
 const badFindings=applyEvidenceAudit(makeInput(paraphrased),{pda_checks:[makeCheck(paraphrased)],stage_checks:[],methodology_checks:[],findings:[]});
 assert.equal(badFindings.find(f=>f.rule_id==='BPS-004').status,'NOT_EVALUABLE');
});
