// Copied offline fixture only; synthetic semantic judgments, not pedagogical validation.
import {createUnifiedPreviewServerRoute} from '../../lib/v0125/unified-preview-server-route.mjs';
import {canonicalPlanHash} from '../../lib/v0125/blueprint-canonical-adapter.mjs';
import {createSessionGraphDriversSplitCritical} from '../../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {readFileSync} from 'node:fs';
import {validateSessionGraphAuthoring} from '../../shadow/session-graph-v1/authoring.mjs';
// Offline authored scenario, never a substitute for a live semantic reviewer.
// All production compilers/gates execute; simulated findings are evidence-bound,
// with negative controls below. No injected approval envelopes or PASS gates.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sources,candidate} from '../../shadow/project-blueprint-v1/fixtures/build.mjs';
import {makeConstraints,hash} from '../../shadow/project-blueprint-v1/contracts.mjs';
import {constructionPlan} from '../../shadow/project-blueprint-v1/construction.mjs';
import {authoringSchema} from '../../shadow/project-blueprint-v1/authoring-proposal.mjs';
import {BPS} from '../../shadow/project-blueprint-v1/catalog.mjs';
import {SGS} from '../../shadow/session-graph-v1/catalog.mjs';
import {workedSemanticMissing} from '../../shadow/session-graph-v1/authoring.mjs';
import {createSessionGraphDrivers} from '../../shadow/pipeline-v1/session-provider.mjs';
import {createProjectCompositionProvider} from '../../shadow/project-composition-v1/provider.mjs';
import {createCertifiedPipelineRunner} from '../../lib/v0124/certified-runtime.mjs';
import {runShadowPipeline} from '../../shadow/pipeline-v1/pipeline.mjs';
import {WORKED_V2_PLANNING_VERSION} from '../../shadow/worked-witness-v2/prototype.mjs';
import {runUnifiedPreview} from '../../lib/v0125/unified-preview-orchestrator.mjs';

// Only the wall-clock request limiter is replaced; provider transport remains real.
const providerUrl=new URL('../../shadow/project-blueprint-v1/provider.mjs',import.meta.url);
const encode=x=>'data:text/javascript;base64,'+Buffer.from(x).toString('base64');
const providerSource=readFileSync(providerUrl,'utf8').replace(/from '([^']+)'/g,(match,path)=>path==='./request-limiter.mjs'?`from '${encode('export const limitShadowRequest=operation=>operation(Date.now());')}'`:path.startsWith('.')?`from '${new URL(path,providerUrl).href}'`:match);
const {callProvider:blueprintTransport}=await import(encode(providerSource));
const action5='Consulta al docente y dos fichas impresas sobre cómo y por qué está desapareciendo la biodiversidad, incluyendo cambios del clima global y riesgos para la vida. Contrasta las causas de pérdida de biodiversidad y los cambios del clima global; registra en un cuadro las fuentes, causas y riesgos para la vida, con una explicación basada en ambos testimonios.';
const action6='Consulta al docente y dos testimonios impresos sobre experiencias de estudio y comunidades de práctica en conservación de biodiversidad. Compara las experiencias de estudio y los aprendizajes en comunidades de práctica; registra en una ficha las fuentes, diferencias y posibilidades de formación que amplían sus horizontes de formación.';
const actions=[
 'Presentan el problema de pérdida de biodiversidad y recuperan saberes mediante dibujos y testimonios del grupo. Recolectan las preguntas que necesitan resolver sobre biodiversidad y experiencias de estudio para construir un cuaderno común.',
 'Formulan el problema: cómo comprender la pérdida de biodiversidad y las experiencias de formación para estudiarla. Organizan la experiencia de consulta asignando fuentes y turnos. Consultan al docente y fichas impresas, contrastan causas, riesgos y experiencias de estudio; registran las fuentes y conclusiones en las páginas del cuaderno común.',
 'Viven la experiencia de integrar y probar el cuaderno común con compañeros del mismo grupo: contrastan las explicaciones de biodiversidad con las experiencias de estudio y solicitan preguntas. Analizan los resultados, comparan las respuestas con las preguntas iniciales y registran conclusiones y límites en el cuaderno común.'
];
const outputs=['Preguntas registradas del cuaderno común','Páginas del cuaderno común con fuentes, causas, riesgos y experiencias de formación','Cuaderno común integrado, probado y valorado con preguntas y conclusiones'];
function fixture(sourceOverride=null){
 const src=sourceOverride??sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
 if(!sourceOverride)src.constraints=makeConstraints({...src.constraints,original_problem:'Desconocemos las causas de pérdida de biodiversidad y cómo se aprende a estudiarla.',original_context:'Escuela multigrado con docente y fichas impresas de experiencias de estudio y biodiversidad para consulta en el aula.',reading_profile:'Primero y segundo usan imágenes; tercero y cuarto textos breves; quinto y sexto contrastan fichas con apoyo docente.',writing_profile:'Dibujo y dictado en primero y segundo, notas breves en tercero y cuarto, fichas con fuentes en quinto y sexto.'});
 const plan=constructionPlan(src),b=candidate(src);
 const name='Cuaderno común de biodiversidad y experiencias de formación';
 b.final_outcome={...b.final_outcome,name,type:'PROPOSAL',description:'Cuaderno común con investigación de causas y riesgos de pérdida de biodiversidad y experiencias de estudio para ampliar horizontes de formación.',purpose:src.constraints.original_problem,audience_or_beneficiary:'Compañeros del mismo grupo',functional_profiles:[],functional_requirements:[{requirement_id:'justified_proposal',criterion:'Integrar y probar el cuaderno común con fuentes, explicaciones y preguntas del grupo',stage_ids:[plan.stages[2].stage_id],evidence:outputs[2]}]};
 b.guiding_question.question='¿Cómo comprender la pérdida de biodiversidad y las experiencias de formación para estudiarla?';
 b.problem_frame={...b.problem_frame,pedagogical_focus:b.guiding_question.question,scope:['Biodiversidad y experiencias de formación en el aula']};
 b.pda_analysis=b.pda_analysis.map(p=>({...p,central_cognitive_action:'INDAGA',expected_performance:p.grade===5?action5:action6,observable_evidence_conditions:['Registro con fuentes, contraste y conclusiones propias'],possible_project_contribution:p.grade===5?'Páginas sobre causas y riesgos de pérdida de biodiversidad':'Páginas sobre experiencias de estudio y comunidades de práctica'}));
 b.grade_contributions=b.grade_contributions.map(g=>({...g,learning_role:g.grade<5?'Participación transversal sin PDA ajeno':g.grade===5?action5:action6,project_contribution:g.grade<5?'Dibujos y organización de preguntas para las páginas del cuaderno común':g.grade===5?action5:action6,expected_evidence:g.grade<5?'Dibujo explicado y pregunta registrada':'Ficha con fuentes, contraste y conclusiones',support_need:'Modelado docente y apoyo entre pares'}));
 b.project_stages=b.project_stages.map((s,i)=>({...s,...plan.stages[i],student_operation:actions[i],expected_output:outputs[i],acceptance_criteria:[outputs[i]+' con aportes del grupo y fuentes comprobables'],estimated_minutes:[35,60,50][i]}));
 b.session_progression=b.session_progression.map((s,i)=>({...s,methodology_operations:plan.stages[i].operations,input_artifact_ids:plan.stages[i].required_inputs,expected_output_artifact_ids:[plan.stages[i].output_artifact_id],expected_partial_product:outputs[i],acceptance_criteria:[outputs[i]],session_project_goal:outputs[i],project_state_after:outputs[i]}));
 const project=(v,s)=>s.type==='object'?Object.fromEntries(Object.entries(s.properties).filter(([k])=>k in v).map(([k,t])=>[k,project(v[k],t)])):s.type==='array'?v.map(x=>project(x,s.items)):structuredClone(v);
 const compact=project(b,authoringSchema(src,plan));
 compact.coverage=plan.coverage_matrix.map(r=>({operation:r.operation,stage_id:r.stage_id,action_quote:actions[plan.stages.findIndex(s=>s.stage_id===r.stage_id)],evidence_ref:{field:'expected_output',index:null}}));
 const composition={proposal_version:'PROJECT_COMPOSITION_PROPOSAL_V1',base:{origin:'AI_ORIGINAL',project_id:null,original_project:{name,purpose:b.final_outcome.purpose,central_product:name},compatibility:'DIRECT',reason:'Sin LTG disponible; las dos indagaciones alimentan el mismo cuaderno común.'},enrichments:[],references:[],grade_coverage:plan.grade_bindings.map(g=>({...g,mode:g.pda_ids.length?'BASE_PDA':'TRANSVERSAL_PROJECT'})),final_outcome:{name,purpose:b.final_outcome.purpose,description:b.final_outcome.description},cohesion:{one_project_reason:'Las causas de pérdida y las experiencias de formación se contrastan dentro del mismo cuaderno.',enrichment_boundary:'Sin enriquecimientos LTG'},rejected_options:[]};
 const proposal={authoring_version:'SESSION_GRAPH_AUTHORING_V1',sessions:plan.stages.map((s,i)=>({session_number:i+1,activities:[{
  activity_key:`a${i}`,title:['Formulamos preguntas de biodiversidad','Contrastamos fuentes y experiencias de estudio','Integramos y valoramos el cuaderno'][i],contribution_mode:'DIRECT',contribution_rationale:'Produce las páginas autorizadas del cuaderno común.',common_student_action:actions[i],
  grade_participation:plan.grade_bindings.map(g=>({grade:g.grade,student_action:g.grade<5?`Representan con dibujos y preguntas los hallazgos del cuaderno común; grado ${g.grade} aporta una explicación oral con apoyo entre pares.`:i===1?(g.grade===5?action5:action6):`Comparan sus preguntas y conclusiones sobre ${g.grade===5?'biodiversidad y clima':'experiencias de estudio y comunidades de práctica'} para integrarlas al cuaderno común.`,differentiation:g.grade<3?'Dibujo y dictado con modelado docente':g.grade<5?'Lectura breve y notas con apoyo entre pares':'Comparación de dos fuentes y registro de conclusiones con apoyo docente',pda_mobilization:g.pda_ids.map(pda_id=>({pda_id,status:i===1?'WORKED':'DEVELOPING'})),evidence:g.grade<5?'Dibujo explicado y pregunta del cuaderno común':'Ficha con fuentes, comparación y conclusión del cuaderno común'})),
  teacher_role:'El docente modela cómo citar una ficha, pide contrastar las dos fuentes y revisa el registro sin sustituir la explicación del alumnado.',resources:['papel reutilizado','lápices'],supports:['modelado docente','apoyo entre pares'],minutes:[35,60,50][i],input_refs:s.required_inputs,output:outputs[i],contributes_to_artifact_ids:[s.output_artifact_id],methodology_operations:s.operations,functional_requirement_ids:i===2?['justified_proposal']:[],ltg_activity_ids:[],ltg_use:[],evidence:outputs[i],assessment_criteria:['El registro identifica la fuente, la explicación propia y la pregunta que responde'],
  execution:{preparation:'Dispone las fichas impresas, el papel reutilizado y las preguntas anteriores frente al grupo.',instruction:actions[i],student_steps:[actions[i],'Cada pareja coloca su dibujo o ficha en las páginas del cuaderno común y explica qué pregunta responde.'],grouping:'Parejas de grados distintos: primero y segundo dibujan con apoyo; tercero y cuarto organizan preguntas; quinto y sexto contrastan fuentes. Todos avanzan simultáneamente en el mismo cuaderno.',guidance:['¿Qué fuente respalda tu explicación y qué diferencia encuentras con la segunda ficha?'],resource_use:[{resource:'papel reutilizado',use:'Registran fuentes, dibujos y conclusiones en páginas del cuaderno común.'},{resource:'lápices',use:'Escriben las preguntas y explicaciones junto a los dibujos de cada página.'}],contingency:'Si no pueden leer la ficha, el docente la lee y modela una comparación antes de pedir una explicación oral propia.',connection:i<2?'Conservan las páginas y preguntas como insumo explícito de la siguiente sesión.':'Revisan las preguntas respondidas, registran límites y cierran el cuaderno terminado, sin preparar otra sesión.'}
 }]}))};
 return {src,plan,compact,composition,proposal};
}
const operationChecks={PRESENTEMOS:/Presentan el problema/,RECOLECTEMOS:/Recolectan las preguntas/,FORMULEMOS_PROBLEMA:/Formulan el problema/,ORGANICEMOS_EXPERIENCIA:/Organizan la experiencia/,VIVAMOS_EXPERIENCIA:/Viven la experiencia/,RESULTADOS_ANALISIS:/Analizan los resultados/};
const topicSatisfied=(grade,text)=>grade===5?['biodiversidad','clima global','riesgos para la vida'].every(x=>text.includes(x)):['experiencias de estudio','comunidades de práctica','horizontes de formación'].every(x=>text.includes(x));
const findings=(rules,checks)=>Object.entries(rules).map(([rule_id,expected])=>{assert.ok(rule_id in checks,`Missing offline evidence check ${rule_id}`);return {rule_id,severity:'CRITICAL',status:checks[rule_id]?'PASS':'FAIL',scope:'offline-authored-scenario',observed:`Evidence predicate ${rule_id}: ${checks[rule_id]}`,expected};});
function blueprintReview(input){
 const b=input.blueprint,cs=b.grade_contributions,ss=b.project_stages;
 const curriculumOK=input.curriculum.pdas.every(p=>cs.some(g=>g.grade===p.grade&&topicSatisfied(p.grade,g.project_contribution)&&workedSemanticMissing(p.pda_official,g.project_contribution).length===0));
 return {findings:findings(BPS,{
  'BPS-001':b.final_outcome.purpose===input.constraints.original_problem&&b.final_outcome.name.includes('biodiversidad'),
  'BPS-002':b.guiding_question.question.includes('biodiversidad')&&cs.length===6,
  'BPS-003':ss[2].student_operation.includes('integrar y probar el cuaderno común')&&ss[2].expected_output.includes('valorado'),
  'BPS-004':curriculumOK,'BPS-005':curriculumOK&&cs.filter(g=>g.grade>=5).every(g=>g.expected_evidence.includes('fuentes')),
  'BPS-006':cs.every(g=>g.integration_destination===b.final_outcome.outcome_id)&&ss.every(s=>s.student_operation.includes('cuaderno común')),
  'BPS-007':ss.every(s=>s.expected_output&&s.acceptance_criteria.length&&s.consumed_by.length),
  'BPS-008':ss.every(s=>s.methodology_operations.every(op=>operationChecks[op]?.test(s.student_operation))),
  'BPS-009':cs.every(g=>g.support_need.includes('docente')),
  'BPS-010':ss.every(s=>s.estimated_minutes<=input.constraints.minutes_per_session),
  'BPS-011':cs.filter(g=>g.grade<5).every(g=>g.pda_ids.length===0&&g.curriculum_mode==='TRANSVERSAL_PROJECT'),
  'BPS-012':b.ltg_strategy.mode==='NONE'&&b.ltg_strategy.selections.length===0
 })};
}
function criticalReview({request}){
 const worked_audits=request.claims.worked.map(c=>{
  const missing=workedSemanticMissing(c.official_pda,c.student_action),scope=topicSatisfied(c.grade,c.student_action);
  const components=[...c.applicability.engine_requirements,...c.applicability.official_components];
  const ok=missing.length===0&&scope&&c.evidence.includes('fuentes');
  return {activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:ok?'PASS':'FAIL',component_checks:components.map(component=>({component,satisfied:ok,exact_quote:ok?c.student_action:''})),reason:ok?'Fuente concreta, contraste, registro y alcance oficial completos en esta misma acción.':'Falta componente auténtico o evidencia local.'};
 });
 return {input_hash:request.input_hash,worked_audits,methodology_link_audits:request.claims.methodology_links.map(c=>({operation:c.operation,activity_id:c.activity_id,status:operationChecks[c.operation]?.test(c.common_student_action)?'PASS':'FAIL',exact_quote:c.common_student_action,reason:'Comprobación de la acción local correspondiente a la operación ABP del caso.'})),functional_link_audits:request.claims.functional_links.map(c=>({requirement_id:c.requirement_id,activity_id:c.activity_id,status:c.common_student_action.includes('integrar y probar el cuaderno común')&&c.evidence.includes('Cuaderno común integrado')?'PASS':'FAIL',action_quote:c.common_student_action,evidence_quote:c.evidence,reason:'Integración y prueba ejecutadas con registro de preguntas y conclusiones.'}))};
}
function sessionReview({input,request}){
 const ss=input.graph.sessions,aa=ss.flatMap(s=>s.activities),rows=aa.flatMap(a=>a.grade_participation);
 const worked=rows.filter(g=>g.pda_mobilization.some(p=>p.status==='WORKED'));
 return {input_hash:request.input_hash,findings:findings(SGS,{
  'SGS-001':ss.every(s=>s.activities.some(a=>a.output===s.expected_partial_product)),
  'SGS-002':worked.length===2&&worked.every(g=>topicSatisfied(g.grade,g.student_action)&&workedSemanticMissing(input.curriculum.pdas.find(p=>p.grade===g.grade).pda_official,g.student_action).length===0),
  'SGS-003':aa.every(a=>a.assessment_criteria.some(c=>c.includes('fuente'))&&a.evidence===a.output),
  'SGS-004':aa.every(a=>a.methodology_operations.every(op=>operationChecks[op]?.test(a.common_student_action))),
  'SGS-005':aa.every(a=>a.contribution_mode==='DIRECT'&&a.output.includes('cuaderno común')||a.output.includes('Cuaderno común')),
  'SGS-006':aa.every(a=>a.common_student_action.includes('cuaderno común')&&a.input_refs.length),
  'SGS-007':aa.every(a=>a.grade_participation.length===6&&a.execution.grouping.includes('simultáneamente')),
  'SGS-008':aa.filter(a=>a.functional_requirement_ids.length).every(a=>a.common_student_action.includes('integrar y probar el cuaderno común')),
  'SGS-009':rows.every(g=>g.differentiation.length>20),
  'SGS-010':ss.every(s=>s.activities.reduce((sum,a)=>sum+a.minutes,0)<=input.constraints.minutes_per_session),
  'SGS-011':aa.every(a=>a.execution.student_steps.length>=2&&a.execution.resource_use.length===a.resources.length&&a.execution.contingency.includes('docente')),
  'SGS-012':aa.at(-1).execution.connection.includes('sin preparar otra sesión')
 })};
}

export {fixture,blueprintReview,criticalReview,sessionReview};
