import {createUnifiedPreviewServerRoute} from '../lib/v0125/unified-preview-server-route.mjs';
import JSZip from 'jszip';
import {createCanonicalHistoryHandlers} from '../lib/consolidation-r1/history-routes.mjs';
import {persistCanonicalSnapshot} from '../lib/v0125/canonical-history.mjs';
import {exportCanonicalPlanDocx} from '../lib/v0125/canonical-plan-services.mjs';
import {createPersistFinalSnapshotHandler} from '../supabase/functions/persist-final-plan-snapshot-v1/handler.mjs';
import {SNAPSHOT_RUN_ENGINE,SNAPSHOT_RUN_RETRIEVAL_VERSION} from '../supabase/functions/persist-final-plan-snapshot-v1/contract.mjs';
import {planRunRequestHash} from '../supabase/functions/_shared/plan-run-binding.mjs';
import {canonicalPlanHash} from '../lib/v0125/blueprint-canonical-adapter.mjs';
import {createSessionGraphDriversSplitCritical} from '../shadow/pipeline-v1/session-provider-split-critical.mjs';
import {readFileSync} from 'node:fs';
import {validateSessionGraphAuthoring} from '../shadow/session-graph-v1/authoring.mjs';
// Offline authored scenario, never a substitute for a live semantic reviewer.
// All production compilers/gates execute; simulated findings are evidence-bound,
// with negative controls below. No injected approval envelopes or PASS gates.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sources,candidate} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {makeConstraints,hash} from '../shadow/project-blueprint-v1/contracts.mjs';
import {constructionPlan} from '../shadow/project-blueprint-v1/construction.mjs';
import {authoringSchema} from '../shadow/project-blueprint-v1/authoring-proposal.mjs';
import {BPS} from '../shadow/project-blueprint-v1/catalog.mjs';
import {SGS} from '../shadow/session-graph-v1/catalog.mjs';
import {workedSemanticMissing} from '../shadow/session-graph-v1/authoring.mjs';
import {createSessionGraphDrivers} from '../shadow/pipeline-v1/session-provider.mjs';
import {createProjectCompositionProvider} from '../shadow/project-composition-v1/provider.mjs';
import {createCertifiedPipelineRunner} from '../lib/v0124/certified-runtime.mjs';
import {runShadowPipeline} from '../shadow/pipeline-v1/pipeline.mjs';
import {WORKED_V2_PLANNING_VERSION} from '../shadow/worked-witness-v2/prototype.mjs';
import {runUnifiedPreview} from '../lib/v0125/unified-preview-orchestrator.mjs';

// Only the wall-clock request limiter is replaced; provider transport remains real.
const providerUrl=new URL('../shadow/project-blueprint-v1/provider.mjs',import.meta.url);
const encode=x=>'data:text/javascript;base64,'+Buffer.from(x).toString('base64');
const providerSource=readFileSync(providerUrl,'utf8').replace(/from '([^']+)'/g,(match,path)=>path==='./request-limiter.mjs'?`from '${encode('export const limitShadowRequest=operation=>operation(Date.now());')}'`:path.startsWith('.')?`from '${new URL(path,providerUrl).href}'`:match);
const {callProvider:blueprintTransport}=await import(encode(providerSource));
const action5='Consulta al docente y dos fichas impresas e indaga cómo y por qué está desapareciendo la biodiversidad, incluyendo los cambios del clima global y sus riesgos para la vida. Contrasta las causas y registra en un cuadro las fuentes, causas y riesgos, con una explicación basada en ambos testimonios.';
const action6='Consulta al docente y dos testimonios impresos e indaga sobre experiencias de estudio y comunidades de práctica, para ampliar sus horizontes de formación. Compara qué se aprende en cada experiencia y registra en una ficha las fuentes, diferencias y dos posibilidades concretas de formación.';
const curricularEvidence={
 5:'Cuadro con las dos fuentes donde indaga cómo y por qué está desapareciendo la biodiversidad, incluyendo los cambios del clima global y sus riesgos para la vida. La conclusión compara las explicaciones y distingue causas y riesgos.',
 6:'Ficha con fuentes donde indaga sobre experiencias de estudio y comunidades de práctica, para ampliar sus horizontes de formación. Incluye dos posibilidades de formación justificadas por la comparación.',
};
const curricularSpans={
 5:[['ACTION','Indaga cómo y por qué está desapareciendo la biodiversidad'],['OBJECT',', incluyendo los cambios del clima global y sus riesgos para la vida.']],
 6:[['ACTION','Indaga sobre experiencias de estudio y comunidades de práctica'],['PURPOSE',', para ampliar sus horizontes de formación.']],
};
const actions=[
 'Presentan el problema de pérdida de biodiversidad y recuperan saberes mediante dibujos y testimonios del grupo. Recolectan las preguntas que necesitan resolver sobre biodiversidad y experiencias de estudio para construir un cuaderno común.',
 'Formulan el problema: cómo comprender la pérdida de biodiversidad y las experiencias de formación para estudiarla. Organizan la experiencia de consulta asignando fuentes y turnos. Consultan al docente y fichas impresas, contrastan causas, riesgos y experiencias de estudio; registran las fuentes y conclusiones en las páginas del cuaderno común.'+[action5,action6].map((action,i)=>' Grado '+(i+5)+': '+action).join(''),
 'Viven la experiencia de integrar y probar el cuaderno común con compañeros del mismo grupo: contrastan las explicaciones de biodiversidad con las experiencias de estudio y solicitan preguntas. Analizan los resultados, comparan las respuestas con las preguntas iniciales y registran conclusiones y límites en el cuaderno común.'
];
const outputs=['Preguntas registradas del cuaderno común','Páginas del cuaderno común con fuentes, causas, riesgos y experiencias de formación','Cuaderno común integrado, probado y valorado con preguntas y conclusiones'];
function fixture(){
 const src=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
 src.constraints=makeConstraints({...src.constraints,original_problem:'Desconocemos las causas de pérdida de biodiversidad y cómo se aprende a estudiarla.',original_context:'Escuela multigrado con docente y fichas impresas de experiencias de estudio y biodiversidad para consulta en el aula.',reading_profile:'Primero y segundo usan imágenes; tercero y cuarto textos breves; quinto y sexto contrastan fichas con apoyo docente.',writing_profile:'Dibujo y dictado en primero y segundo, notas breves en tercero y cuarto, fichas con fuentes en quinto y sexto.'});
 const plan=constructionPlan(src),b=candidate(src);
 const name='Cuaderno común de biodiversidad y experiencias de formación';
 b.final_outcome={...b.final_outcome,name,type:'PROPOSAL',description:'Cuaderno común con investigación de causas y riesgos de pérdida de biodiversidad y experiencias de estudio para ampliar horizontes de formación.',purpose:src.constraints.original_problem,audience_or_beneficiary:'Compañeros del mismo grupo',functional_profiles:[],functional_requirements:[{requirement_id:'justified_proposal',criterion:'Integrar y probar el cuaderno común con fuentes, explicaciones y preguntas del grupo',stage_ids:[plan.stages[2].stage_id],evidence:outputs[2]}]};
 b.guiding_question.question='¿Cómo comprender la pérdida de biodiversidad y las experiencias de formación para estudiarla?';
 b.problem_frame={...b.problem_frame,pedagogical_focus:b.guiding_question.question,scope:['Biodiversidad y experiencias de formación en el aula']};
 b.pda_analysis=b.pda_analysis.map(p=>({...p,central_cognitive_action:'INDAGA',expected_performance:p.grade===5?action5:action6,observable_evidence_conditions:['Registro con fuentes, contraste y conclusiones propias'],possible_project_contribution:p.grade===5?'Páginas sobre causas y riesgos de pérdida de biodiversidad':'Páginas sobre experiencias de estudio y comunidades de práctica'}));
 b.grade_contributions=b.grade_contributions.map(g=>({...g,learning_role:g.grade<5?'Participación transversal sin PDA ajeno':g.grade===5?action5:action6,project_contribution:g.grade<5?'Dibujos y organización de preguntas para las páginas del cuaderno común':g.grade===5?action5:action6,expected_evidence:g.grade<5?'Dibujo explicado y pregunta registrada':curricularEvidence[g.grade],support_need:'Modelado docente y apoyo entre pares'}));
 b.project_stages=b.project_stages.map((s,i)=>({...s,...plan.stages[i],student_operation:actions[i],expected_output:outputs[i],acceptance_criteria:[outputs[i]+' con aportes del grupo y fuentes comprobables'],estimated_minutes:[35,60,50][i]}));
 b.session_progression=b.session_progression.map((s,i)=>({...s,methodology_operations:plan.stages[i].operations,input_artifact_ids:plan.stages[i].required_inputs,expected_output_artifact_ids:[plan.stages[i].output_artifact_id],expected_partial_product:outputs[i],acceptance_criteria:[outputs[i]],session_project_goal:outputs[i],project_state_after:outputs[i]}));
 const project=(v,s)=>s.type==='object'?Object.fromEntries(Object.entries(s.properties).filter(([k])=>k in v).map(([k,t])=>[k,project(v[k],t)])):s.type==='array'?v.map(x=>project(x,s.items)):structuredClone(v);
 const compact=project(b,authoringSchema(src,constructionPlan(src,{flexible:true})));
 compact.coverage=plan.coverage_matrix.map(r=>({operation:r.operation,stage_id:r.stage_id,action_quote:actions[plan.stages.findIndex(s=>s.stage_id===r.stage_id)],evidence_ref:{field:'expected_output',index:null}}));
 const composition={proposal_version:'PROJECT_COMPOSITION_PROPOSAL_V1',base:{origin:'AI_ORIGINAL',project_id:null,original_project:{name,purpose:b.final_outcome.purpose,central_product:name},compatibility:'DIRECT',reason:'Sin LTG disponible; las dos indagaciones alimentan el mismo cuaderno común.'},enrichments:[],references:[],grade_coverage:plan.grade_bindings.map(g=>({...g,mode:g.pda_ids.length?'BASE_PDA':'TRANSVERSAL_PROJECT'})),final_outcome:{name,purpose:b.final_outcome.purpose,description:b.final_outcome.description},cohesion:{one_project_reason:'Las causas de pérdida y las experiencias de formación se contrastan dentro del mismo cuaderno.',enrichment_boundary:'Sin enriquecimientos LTG'},rejected_options:[]};
 const proposal={authoring_version:'SESSION_GRAPH_AUTHORING_V1',sessions:plan.stages.map((s,i)=>({session_number:i+1,activities:[{
  activity_key:`a${i}`,title:['Formulamos preguntas de biodiversidad','Contrastamos fuentes y experiencias de estudio','Integramos y valoramos el cuaderno'][i],contribution_mode:'DIRECT',contribution_rationale:'Produce las páginas autorizadas del cuaderno común.',common_student_action:actions[i],
  grade_participation:plan.grade_bindings.map(g=>({grade:g.grade,student_action:g.grade<5?`Representan con dibujos y preguntas los hallazgos del cuaderno común; grado ${g.grade} aporta una explicación oral con apoyo entre pares.`:i===1?(g.grade===5?action5:action6):`Comparan sus preguntas y conclusiones sobre ${g.grade===5?'biodiversidad y clima':'experiencias de estudio y comunidades de práctica'} para integrarlas al cuaderno común.`,differentiation:g.grade<3?'Dibujo y dictado con modelado docente':g.grade<5?'Lectura breve y notas con apoyo entre pares':'Comparación de dos fuentes y registro de conclusiones con apoyo docente',pda_mobilization:g.pda_ids.map(pda_id=>({pda_id,status:i===1?'WORKED':'DEVELOPING'})),evidence:g.grade<5?'Dibujo explicado y pregunta del cuaderno común':i===1?curricularEvidence[g.grade]:'Ficha con fuentes y conclusión del cuaderno común'})),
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
  const components=c.obligations??[...c.applicability.engine_requirements,...c.applicability.official_components].map(component=>({official_span:component}));
  const ok=missing.length===0&&scope&&c.evidence.includes('fuentes');
  return {activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:ok?'PASS':'FAIL',component_checks:components.map(({official_span,component_id})=>({component:official_span,component_id,satisfied:ok,exact_quote:ok?c.student_action:'',evidence_quote:ok?c.evidence:''})),reason:ok?'Fuente concreta, contraste, registro y alcance oficial completos en esta misma acción.':'Falta componente auténtico o evidencia local.'};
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
const labUrl='https://uttzuegoegquowakyfoh.supabase.co';
const teacherA='eea58537-5300-4319-90bd-42226b36a455';
const teacherB='01883da4-8b54-4c80-a855-ff6903546a6c';
const runId='962c87cb-8972-45c8-9991-a0dc9e4c4b1d';
const authA='Bearer SYNTHETIC-TEACHER-A';
const authB='Bearer SYNTHETIC-TEACHER-B';

async function snapshotFixture(input){
 const row={
  run_id:runId,user_id:teacherA,status:'GENERATING',input_json:input,
  request_hash:await planRunRequestHash(input),engine_version:SNAPSHOT_RUN_ENGINE,
  retrieval_version:SNAPSHOT_RUN_RETRIEVAL_VERSION,validator_json:{checkpoint_fixture:{revision:2}},
 };
 const ids=new Map([[authA,teacherA],[authB,teacherB]]);
 let writes=0;
 const handler=createPersistFinalSnapshotHandler({
  createRuntime:async()=>({
   projectUrl:labUrl,expectedProjectUrl:labUrl,
   authClient:{auth:{getUser:async token=>({data:{user:{id:ids.get('Bearer '+token)}}})}},
   store:{
    async readOwned({runId:requestedRun,userId}){
     return requestedRun===runId&&userId===teacherA?structuredClone(row):null;
    },
    async compareAndSet({runId:requestedRun,userId,expectedValidator,nextValidator}){
     assert.equal(requestedRun,runId);
     assert.equal(userId,teacherA);
     assert.deepEqual(row.validator_json,expectedValidator);
     assert.equal(writes,0,'the confirmed snapshot must not be written a second time');
     row.validator_json=structuredClone(nextValidator);
     writes++;
     throw new Error('synthetic lost acknowledgement after snapshot commit');
    },
   },
  }),logger:()=>{},
 });
 const fetchImpl=async(url,options)=>{
  const target=new URL(url);
  assert.equal(target.origin,labUrl);
  if(target.pathname==='/functions/v1/persist-final-plan-snapshot-v1')return handler(new Request(target,options));
  assert.equal(target.pathname,'/rest/v1/plan_runs');
  assert.equal(options.method??'GET','GET');
  assert.ok([null,'eq.'+runId].includes(target.searchParams.get('run_id')));
  return Response.json(ids.get(options.headers.authorization)===teacherA?[row]:[]);
 };
 const history=createCanonicalHistoryHandlers({
  env:{MULTIPLAN_AUTH_LAB_ENABLED:'1',SUPABASE_URL:labUrl,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_SYNTHETIC'},
  bearer:req=>req.headers.authorization,json:(res,status,body)=>Object.assign(res,{status,body}),fetchImpl,
 });
 return {
  persist:options=>persistCanonicalSnapshot({...options,authorization:authA,supabaseUrl:labUrl,fetchImpl}),
  writes:()=>writes,history,row,
 };
}
async function simulate(mutate=()=>{},fault=null,httpBoundary=false,workedV2Experimental=false){
 const f=fixture();mutate(f);const calls=[],logs=[];const original=console.error;console.error=(...args)=>logs.push(args);
 const envKeys=['MULTIPLAN_CERTIFIED_R2_ENABLED','MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED'];const priorEnv=envKeys.map(k=>process.env[k]);for(const k of envKeys)process.env[k]='1';const failedIds=new Set();
 const failRead=(job,id)=>{if(fault&&(job===fault||(job==='worked'&&fault==='worked_exhausted'))&&(!failedIds.has(id)||fault==='worked_exhausted')){failedIds.add(id);const e=new TypeError('offline transport fault');e.cause={code:'ECONNRESET'};throw e;}};
 const fetchImpl=async(_url,init)=>{
  const b=JSON.parse(init.body);calls.push(b);if(b.task!=='EVIDENCE_READ')return Response.json({status:'ACCEPTED',request_id:b.request_id},{status:202});
  const job=calls.find(j=>j.request_id===b.request_id&&j.task!=='EVIDENCE_READ');
  failRead(job.task==='PROJECT_COMPOSITION'?'composition':job.prompt?.review_focus==='WORKED'?'worked':job.prompt?.review_focus?'critical':'session',b.request_id);
  if(job.prompt?.review_focus==='WORKED'&&fault==='worked_json')return new Response('not json');
  if(job.prompt?.review_focus==='WORKED'&&fault==='worked_503')return Response.json({http_status:502,body:{code:'PROVIDER_ERROR',provider_status:503}});
  let output=job.task==='PROJECT_COMPOSITION'?f.composition:f.proposal;
  if(job.task==='REVIEW'){
   if(job.prompt.version===WORKED_V2_PLANNING_VERSION){
    const q=job.prompt;
    const worked_v2_results=q.phase==='INVENTORY'?q.official_pdas.map(p=>({pda_id:p.pda_id,components:[{
     component_id:'synthetic_full_span',spans:[{start:0,end:p.official_pda_text.length,quote:p.official_pda_text}],
     relationship:'REQUIRED',relationship_group:'',condition_quote:''}]})):
     q.claims.map(c=>({pda_id:c.pda_id,grade:c.grade,session_number:c.session_number,activity_id:c.activity_id,
      inventory_complete:true,relationships_preserved:true,checks:[{component_id:'synthetic_full_span',
       verdict:topicSatisfied(c.grade,c.student_action)&&workedSemanticMissing(c.official_pda,c.student_action).length===0&&c.evidence.includes('fuentes')?'SUFFICIENT':'INSUFFICIENT',
       action_quote:c.student_action,evidence_field:'evidence',evidence_quote:c.evidence,planned_operation:c.student_action,
       learning_evidence:c.evidence,operation_is_concrete:true,evidence_is_evaluable:true,scope_satisfied:topicSatisfied(c.grade,c.student_action),
       not_generic_declaration:c.student_action!==c.official_pda,reason:'Synthetic integration evidence predicates only; not authentic pedagogical validation.'}]}));
    output={input_hash:job.input_hash,worked_v2_results};
   }else if(job.prompt.review_focus){
    const audit=criticalReview({request:{...job.prompt,claims:{worked:[],methodology_links:[],functional_links:[],...job.prompt.claims}}});
    const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[job.prompt.review_focus];
    output={input_hash:job.prompt.input_hash,[key]:audit[key]};
   }else output=sessionReview({input:job.input,request:job.prompt});
  }
  return Response.json({http_status:200,body:{output}});
 };
 let pipelineResult;
 const runner=createCertifiedPipelineRunner({endpoint:'https://example.invalid/functions/v1/plan-project-blueprint-v1-shadow',token:'OFFLINE_SECRET_'.repeat(5),identity:'offline',fetchImpl,sleep:async()=>{},workedV2Experimental,factories:{constructionPlan,createProjectCompositionProvider,
  createSessionGraphDriversSplitCritical,
  runShadowPipeline:async args=>{pipelineResult=await runShadowPipeline({...args,options:{...args.options,blueprintProvider:async(task,input,options)=>{
   const audit=task==='REVIEW'?blueprintReview(input):null;
   const status=id=>audit.findings.find(x=>x.rule_id===id).status;
   const output=task!=='REVIEW'?structuredClone(f.compact):{...audit,audit_version:'LOCAL_EVIDENCE_V1',
    pda_checks:input.curriculum.pdas.map(p=>{
     const contribution=input.blueprint.grade_contributions.find(g=>g.grade===p.grade&&g.pda_ids.includes(p.pda_id));
     const stage=input.blueprint.project_stages[1];
     const bps004=status('BPS-004'),bps005=status('BPS-005');
     assert.equal(curricularSpans[p.grade].map(([,span])=>span).join(''),p.pda_official);
     return {pda_id:p.pda_id,grade:p.grade,contribution_ids:[contribution.contribution_id],stage_ids:[stage.stage_id],
      artifact_ids:[stage.output_artifact_id],operation_quote:stage.student_operation,
      evidence_reason:'Identifica la operación y el registro evaluable del grado.',bps004,bps005,
      component_checks:curricularSpans[p.grade].map(([component_type,official_span])=>({
       component_type,official_span,anchor_quote:official_span.replace(/^, /,'').replace(/\.$/,''),
       contribution_id:contribution.contribution_id,contribution_quote:contribution.project_contribution,
       stage_id:stage.stage_id,operation_quote:stage.student_operation,evidence_quote:contribution.expected_evidence,
       bps004,bps005,reason:'La acción de ese grado y el registro llevan el alcance del componente.',
      })),
     };
    }),
    stage_checks:input.blueprint.project_stages.map(stage=>({stage_id:stage.stage_id,operation_quote:stage.student_operation,artifact_id:stage.output_artifact_id,criteria_quote:stage.acceptance_criteria[0],consumed_by:stage.consumed_by,outcome_link:'Las p?ginas con fuentes y preguntas construyen el cuaderno que el propio grupo prueba y valora.',bps007:status('BPS-007')})),
    methodology_checks:input.blueprint.project_stages.flatMap(stage=>stage.methodology_operations.map(operation_id=>({operation_id,stage_ids:[stage.stage_id],operation_quote:stage.student_operation,artifact_ids:[stage.output_artifact_id],evidence_reason:'Acci?n y evidencia local de esta operaci?n ABP.',bps008:status('BPS-008')})))
   };
   return blueprintTransport(task,input,{...options,fetchImpl:async(_url,init)=>{
    const b=JSON.parse(init.body);calls.push(b);if(b.task!=='EVIDENCE_READ')return Response.json({status:'ACCEPTED',request_id:b.request_id},{status:202});
    assert.equal(b.part,'result');failRead('blueprint',b.request_id);return Response.json({http_status:200,body:{output}});
   }});
  }}});return pipelineResult;}
 }});
 try{
 if(httpBoundary){
  const c=f.src.constraints;
  const payload={run_id:runId,grados:c.grades,pdas:f.src.curriculum.pdas.map(p=>({pda_id:p.pda_id,grade:p.grade})),situacion_problema:c.original_problem,contexto:c.original_context,sesiones:c.requested_sessions,minutos:c.minutes_per_session,methodology_selection:'abp',teacher_constraints:c};
  const capture={};const storage=await snapshotFixture(payload);
  const handler=createUnifiedPreviewServerRoute({env:{MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',...(workedV2Experimental?{MULTIPLAN_WORKED_V2_EXPERIMENTAL:'1'}:{})},readBody:async()=>JSON.stringify(payload),bearer:()=> 'Bearer OFFLINE_USER',json:(res,status,body)=>Object.assign(res,{status,body}),runtimeFactory:config=>{assert.equal(config.workedV2Experimental,workedV2Experimental);return runner;},curriculumLookupFactory:()=>async query=>{
   assert.deepEqual(query.grades,[1,2,3,4,5,6]);assert.deepEqual(query.pda_ids,f.src.constraints.selected_pda_ids);
   return {provenance:f.src.curriculum.corpus_version_or_provenance,pdas:f.src.curriculum.pdas,ltg:[]};
  },snapshotPersister:storage.persist});
  await handler({method:'POST'},capture);return {http:capture,pipelineResult,calls,logs,f,storage};
 }
 const result=await runUnifiedPreview({sources:f.src,pipelineRunner:({sources})=>runner(sources)});return {result,pipelineResult,calls,logs,f};}finally{console.error=original;envKeys.forEach((k,i)=>{if(priorEnv[i]===undefined)delete process.env[k];else process.env[k]=priorEnv[i];});}
}
test('six grades / PDA only fifth and sixth traverse real compilers, gates and canonical lifecycle',async()=>{
 const {result,pipelineResult:p,calls,f}=await simulate();
 assert.equal(result.status,'CANONICAL_LIFECYCLE_READY',JSON.stringify({status:p.status,errors:p.errors,gates:[p.blueprint_gate,p.session_gate,p.session_critical_gate].flatMap(g=>[...(g?.findings??[]),...(g?.deterministic_findings??[]),...(g?.semantic_findings??[])].filter(f=>f.status!=='PASS').map(({rule_id,status})=>({rule_id,status})))}));assert.equal(p.status,'READY_FOR_TEACHER');
 assert.equal(p.blueprint_gate.status,'PASS');assert.equal(p.session_gate.status,'PASS');assert.equal(p.session_critical_gate.status,'PASS');
 assert.equal(p.repair_count,0);assert.equal(result.canonical_plan_hash.length,64);
 assert.equal(p.blueprint_approval.approved_blueprint_hash,hash(p.blueprint));assert.equal(p.session_approval.approved_graph_hash,hash(p.session_graph));
 assert.deepEqual(p.blueprint.grade_contributions.map(g=>g.grade),[1,2,3,4,5,6]);
 for(const s of p.session_graph.sessions)for(const a of s.activities)for(const g of a.grade_participation){if(g.grade<5)assert.deepEqual(g.pda_mobilization,[]);for(const m of g.pda_mobilization)assert.ok(f.src.curriculum.pdas.some(p=>p.pda_id===m.pda_id&&p.grade===g.grade));}
 const jobs=calls.filter(c=>c.task!=='EVIDENCE_READ');assert.deepEqual(jobs.map(j=>j.task),['PROJECT_COMPOSITION','GENERATE','REVIEW','GENERATE','REVIEW','REVIEW','REVIEW','REVIEW']);
 for(const job of jobs)assert.ok(calls.some(c=>c.task==='EVIDENCE_READ'&&c.request_id===job.request_id));
});

test('experimental WORKED V2 traverses HTTP, certified runtime, durable transport and real local gates (synthetic semantic judgments)',async()=>{
 const {pipelineResult:p,calls,http}=await simulate(()=>{},null,true,true);
 assert.equal(http.status,200,JSON.stringify({errors:p.errors,v2:p.worked_v2_comparison}));assert.equal(p.status,'READY_FOR_TEACHER',JSON.stringify(p.errors));
 assert.equal(p.worked_v2_comparison.v2.status,'PASS');
 assert.equal(p.worked_v2_comparison.graph_hash,hash(p.session_graph));
 const jobs=calls.filter(c=>c.prompt?.version===WORKED_V2_PLANNING_VERSION);
 assert.equal(jobs.length,2);assert.ok(jobs.every(c=>c.task==='REVIEW'));
 for(const job of jobs)assert.ok(calls.some(c=>c.task==='EVIDENCE_READ'&&c.request_id===job.request_id));
 for(const session of p.session_graph.sessions)for(const a of session.activities)for(const g of a.grade_participation)
  if(g.grade<5)assert.deepEqual(g.pda_mobilization,[]);
 assert.equal(p.session_gate.status,'PASS');assert.equal(p.session_critical_gate.status,'PASS');
});
test('real BPD-002 rejects omitted transversal grade without fictitious PDA',async()=>{
 const {pipelineResult:p}=await simulate(f=>{f.compact.grade_contributions=f.compact.grade_contributions.filter(g=>g.grade!==2);});
 assert.notEqual(p.status,'READY_FOR_TEACHER');assert.ok(JSON.stringify(p).includes('BPD-002'));
});
test('raw validator rejects borrowed PDA and normalizer removes it before approval',async()=>{
 const {pipelineResult:p,f}=await simulate(f=>{f.proposal.sessions[1].activities[0].grade_participation[0].pda_mobilization=[{pda_id:f.src.constraints.selected_pda_ids[0],status:'WORKED'}];});
 assert.throws(()=>validateSessionGraphAuthoring(f.proposal,{...f.src,blueprint:p.blueprint,approval:p.blueprint_approval}));
 assert.equal(p.status,'READY_FOR_TEACHER');for(const session of p.session_graph.sessions)for(const a of session.activities)for(const g of a.grade_participation)if(g.grade<5)assert.deepEqual(g.pda_mobilization,[]);
});
test('missing authentic climate component is rejected rather than auto-approved by simulated reviewers',async()=>{
 const {pipelineResult:p}=await simulate(f=>{f.proposal.sessions[1].activities[0].grade_participation.find(g=>g.grade===5).student_action=action5.replaceAll('clima global','temperatura');});
 assert.notEqual(p.status,'READY_FOR_TEACHER');assert.ok(p.session_gate?.status==='FAIL'||p.session_critical_gate?.status==='FAIL'||p.errors.length>0);
});

for(const phase of ['composition','blueprint','session'])test('full offline pipeline recovers '+phase+' polling without duplicate GENERATE',async()=>{
 const {result,pipelineResult:p,calls}=await simulate(()=>{},phase);
 assert.equal(result.status,'CANONICAL_LIFECYCLE_READY',JSON.stringify(p.errors));
 const jobs=calls.filter(c=>c.task!=='EVIDENCE_READ');assert.deepEqual(jobs.map(j=>j.task),['PROJECT_COMPOSITION','GENERATE','REVIEW','GENERATE','REVIEW','REVIEW','REVIEW','REVIEW']);
 assert.equal(new Set(jobs.map(j=>j.request_id)).size,8);
 for(const job of jobs)assert.ok(calls.some(c=>c.task==='EVIDENCE_READ'&&c.request_id===job.request_id));
});

for(const fault of ['composition','blueprint','session'])test('complete pipeline recovers '+fault+' read without new authoring jobs',async()=>{
 const {pipelineResult:p,calls}=await simulate(()=>{},fault);assert.equal(p.status,'READY_FOR_TEACHER');
 const jobs=calls.filter(c=>c.task!=='EVIDENCE_READ');assert.equal(jobs.filter(j=>j.task==='PROJECT_COMPOSITION').length,1);assert.equal(jobs.filter(j=>j.task==='GENERATE').length,2);
 for(const read of calls.filter(c=>c.task==='EVIDENCE_READ'))assert.ok(jobs.some(j=>j.request_id===read.request_id));
});
test('split WORKED review recovers result without replay and preserves claim trace IDs',async()=>{
 const {pipelineResult:p,calls,logs}=await simulate(()=>{},'worked');assert.equal(p.status,'READY_FOR_TEACHER');
 const job=calls.find(c=>c.prompt?.review_focus==='WORKED');const reads=calls.filter(c=>c.task==='EVIDENCE_READ'&&c.request_id===job.request_id);assert.equal(reads.length,2);
 const input=logs.filter(row=>row[0]==='[WORKED_CRITICAL_CLAIM_INPUT]'),result=logs.filter(row=>row[0]==='[WORKED_CRITICAL_CLAIM_RESULT]');assert.equal(input.length,2);assert.equal(result.length,2);
 assert.ok(JSON.stringify(input).includes(job.request_id));assert.ok(!JSON.stringify(logs).includes('OFFLINE_SECRET_'));
});

for(const fault of ['worked_exhausted','worked_json','worked_503'])test('critical durable read remains fail-closed: '+fault,async()=>{
 const {pipelineResult:p,calls}=await simulate(()=>{},fault);assert.notEqual(p.status,'READY_FOR_TEACHER');
 const jobs=calls.filter(c=>c.task!=='EVIDENCE_READ');const job=jobs.find(c=>c.prompt?.review_focus==='WORKED');
 assert.equal(jobs.filter(c=>c.prompt?.review_focus==='WORKED').length,1);
 assert.equal(calls.filter(c=>c.task==='EVIDENCE_READ'&&c.request_id===job.request_id).length,fault==='worked_exhausted'?3:1);
 assert.equal(jobs.filter(c=>c.task==='GENERATE').length,2);
});

test('real HTTP boundary and source adapter execute complete local provider simulation',async()=>{
 const {http,pipelineResult:p,storage,logs,calls}=await simulate(()=>{},'worked',true);
 assert.equal(http.status,200,JSON.stringify(http.body));assert.equal(http.body.status,'READY_FOR_TEACHER');
 assert.equal(http.body.renderable,true);assert.equal(http.body.canonical_plan_hash,canonicalPlanHash(http.body.plan));assert.equal(storage.writes(),1);
 const {run_id,canonical_plan_hash,plan}=http.body;
 assert.equal(run_id??plan.run_id,runId);
 const saveAgain=await storage.persist({plan,canonical_plan_hash});
 assert.equal(saveAgain.status,'PERSISTED');
 assert.equal(storage.writes(),1);
 assert.deepEqual(storage.row.validator_json.checkpoint_fixture,{revision:2});

 const owner={headers:{authorization:authA}};
 const other={headers:{authorization:authB}};
 const list={},reopened={},denied={};
 await storage.history.list(owner,list);
 assert.equal(list.status,200);
 assert.equal(list.body.items[0].status,'READY_FOR_TEACHER');
 await storage.history.detail(owner,reopened,runId);
 await storage.history.detail(other,denied,runId);
 assert.equal(reopened.status,200);
 assert.equal(denied.status,404);
 assert.equal(reopened.body.canonical_plan_hash,canonical_plan_hash);
 assert.deepEqual(reopened.body.model_output_json,plan);
 const word=await exportCanonicalPlanDocx({
  plan:reopened.body.model_output_json,canonical_plan_hash:reopened.body.canonical_plan_hash,
 });
 assert.equal(word.http_status,200);
 const zip=await JSZip.loadAsync(word.buffer);
 const document=await zip.file('word/document.xml').async('string');
 assert.ok(document.includes('Cuaderno común de biodiversidad'));
 assert.ok(document.includes('cambios del clima global'));
 assert.ok(document.includes('comunidades de práctica'));

 const worked=calls.find(call=>call.prompt?.review_focus==='WORKED');
 assert.equal(calls.filter(call=>call.prompt?.review_focus==='WORKED').length,1);
 assert.equal(calls.filter(call=>call.task==='EVIDENCE_READ'&&call.request_id===worked.request_id).length,2);
 assert.equal(p.session_critical_gate.status,'PASS');
 const blueprintRows=logs.filter(row=>row[0]==='[BLUEPRINT_TRANSPORT_TRACE]').map(row=>JSON.parse(row[1]));
 assert.ok(blueprintRows.length>0);assert.ok(blueprintRows.every(row=>row.composition_id===p.project_composition.composition_id&&row.correlation_id===p.blueprint.blueprint_id));
 const sessionRows=logs.filter(row=>row[0]==='[SESSION_TRANSPORT_TRACE]').map(row=>JSON.parse(row[1]));
 assert.ok(sessionRows.every(row=>row.blueprint_id===p.blueprint.blueprint_id));
 for(const row of blueprintRows.filter(row=>row.event==='FINAL_RESULT'&&row.durable_http_status===200))assert.ok(calls.some(call=>call.request_id===row.request_id));
 assert.ok(logs.some(row=>row[0]==='[BLUEPRINT_GRADE_COVERAGE_INPUT]'));assert.ok(logs.some(row=>row[0]==='[WORKED_CRITICAL_CLAIM_INPUT]'));
});
