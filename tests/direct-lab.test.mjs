import test from 'node:test';
import assert from 'node:assert/strict';
import {DIRECT_CATALOG_V6,DIRECT_CATALOG_V6_REVISION} from '../lib/consolidation-r1/direct-catalog-v6.mjs';
import {verifyDirectSnapshot} from '../supabase/functions/_shared/direct-snapshot-proof.mjs';
import {randomUUID,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import JSZip from 'jszip';
import vm from 'node:vm';
import {TEACHER_PRESENTATION_UI} from '../lib/consolidation-r1/ui/teacher-presentation-ui.mjs';
import {validateSnapshotRequest} from '../supabase/functions/persist-final-plan-snapshot-v1/contract.mjs';
import {createConsolidatedServer,listenConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
import {createShadowHandler} from '../supabase/functions/plan-project-blueprint-v1-shadow/handler.mjs';
import {planRunRequestHash,PLAN_RUN_ENGINE,PLAN_RUN_PREFLIGHT_VERSION} from '../supabase/functions/_shared/plan-run-binding.mjs';
import {canonicalPlanHash} from '../lib/v0125/blueprint-canonical-adapter.mjs';
import {SNAPSHOT_VERSION,TERMINAL_OUTCOME_VERSION} from '../lib/v0124/history-fidelity.mjs';
import {renderTeacherSessions} from '../lib/consolidation-r1/ui/teacher-presentation-ui.mjs';
import {directContext,assembleDirect,DIRECT_VERSION,DIRECT_CONTRACT_V1,DIRECT_CONTRACT_V2,DIRECT_CONTRACT_V3,DIRECT_CONTRACT_V3_1,DIRECT_CONTRACT_V3_2,DIRECT_VALIDATION_POLICY,directSystem,humanizeMethodologyPhase,buildSessionTimeBudget,reconcileSessionTimings,reconcileTaskRotation} from '../lib/consolidation-r1/direct-plan.mjs';
import {isRecoverableDirectRevisarRow,hasVerifiedRotationReconciliation} from '../supabase/functions/persist-final-plan-snapshot-v1/contract.mjs';
import {buildPipelineSourcesFromProductionRequest} from '../shadow/router-integration-v1/source-adapter.mjs';
import {createSupabaseCurriculumLookup} from '../shadow/router-integration-v1/supabase-curriculum.mjs';

const lab='https://uttzuegoegquowakyfoh.supabase.co',endpoint=lab+'/functions/v1/plan-project-blueprint-v1-shadow';
const key=()=>randomBytes(32).toString('base64url');
const jwt='Bearer synthetic.'+'a'.repeat(45),other='Bearer synthetic.'+'b'.repeat(45);
const pub='sb_publishable_synthetic_direct_only';
const grades=[1,2,3,4,5,6];
const pdas=grades.map(grade=>({grade,pda_id:'p'+grade,pda_official:'Texto literal de prueba '+grade,field:'Lenguajes',content_official:'Contenido '+grade,verification_status:'verificado',active:true}));
const input={grados:grades,sesiones:5,minutos:50,metodologia:'aprendizaje_servicio',situacion_problema:'Residuos en el patio',contexto:'Primaria rural',
 pdas:pdas.map(({pda_id,grade})=>({pda_id,grade,pda:'NO COPIAR EL TEXTO DEL CLIENTE'})),
 ltg:[{project_id:'book1',pda_id:'p1',name:'Incorrecto',start_page:999}],
 teacher_constraints:{students_by_grade:Object.fromEntries(grades.map(g=>[g,5])),available_resources:['Pizarrón','Cuadernos'],
  supports:[],teacher_explicit_constraints:[],connectivity:'Sin internet',reading_profile:'Heterogénea',writing_profile:'Heterogénea',autonomy_profile:'Variable'}};
const catalog={pda:pdas,projects_ltg:[{project_id:'book1',grade:1,book:'Proyectos de aula',scenario:'Aula',name:'Libro de prueba',start_page:10,end_page:19,verification_status:'verificado',purpose:'Reducir residuos',related_contents:'Entorno',central_product:'Guía'}],
 project_pda:[{project_id:'book1',pda_id:'p1',verification_type:'verificado'}],
 ltg_project_activities:[{id:'act1',project_id:'book1',title:'Recorrido',activity_summary:'Observar el patio',activity_order:1,activity_type:'Observación',verification_status:'verified',page_start:12,page_end:13}]};

function responseV1(){
 return {titulo:'Patio limpio',proposito:'Reducir los residuos',producto:'Guía escolar',valoracion:'Comparar observaciones',instrumento:'Registro en blanco',
  sesiones:Array.from({length:5},(_,i)=>({momento:'Momento '+(i+1),meta:'Investigar en equipo',inicio:{min:10,consigna:'Observa el patio'},
   rotaciones:[1,3,5].map(g=>({min:10,directa:[g,g+1],docente:'Modela la tarea',autonomia:'Comparen hallazgos'})),
   tareas:grades.map(grado=>({grado,pda:['P'+grado],accion:'Actividad para '+grado,evidencia:'Registro',criterio:'Identifica cambios',retro:'Explica el cambio'})),
   colaboracion:'Comparan sus registros',apoyos:'Lectura compartida',libros:i?[]:[{ref:'L1A1',adaptacion:'Comparar las zonas del patio'}],
   cierre:{min:10,consigna:'Acuerden la acción'},avance:'Registro '+i}))};
}
function responseV2(){
 const phaseCodes=['PUNTO_DE_PARTIDA','LO_QUE_SE_Y_QUIERO_SABER','ORGANICEMOS_ACTIVIDADES','CREATIVIDAD_EN_MARCHA','COMPARTIMOS_Y_EVALUAMOS'];
 return {
  titulo:'Patio limpio',
  proposito:'Reducir los residuos',
  producto:'Guía escolar',
  destinatarios:'Estudiantes, docentes y familias de la escuela',
  valoracion:'Comparar observaciones antes y después de la intervención prevista y revisar barreras.',
  alcance_curricular:grades.map(g=>({pda:'P'+g,trabajado_en_proyecto:'Aplicación inicial en el entorno escolar para grado '+g,continuidad_posterior:'Consolidar en situaciones comunitarias futuras para grado '+g})),
  sesiones:Array.from({length:5},(_,i)=>({
   momento:phaseCodes[i],
   meta:'Investigar en equipo',
   recursos:['Pizarrón','Cuadernos'],
   inicio:{min:10,consigna:'Observa el patio'},
   rotaciones:[1,3,5].map(g=>({min:10,directa:[g,g+1],docente:'Modela la tarea',autonomia:'Qué hacer: comparen hallazgos. Cómo: en equipo. Recursos: cuaderno. Entregar: notas. Al terminar: revisar ortografía.'})),
   tareas:grades.map(grado=>({grado,rotacion:Math.ceil(grado/2),pda:['P'+grado],accion:'Actividad para '+grado,evidencia:'Registro específico '+grado,criterio:'Identifica cambios '+grado,retro:'Si identifica cambios, orienta a fundamentar; si requiere apoyo, retoma un ejemplo.'})),
   colaboracion:'Comparan sus registros',
   apoyos:'Lectura compartida y supervisión visual en un mismo espacio',
   libros:i?[]:[{ref:'L1A1',modo:'adaptado',adaptacion:'Comparar las zonas del patio'}],
   cierre:{min:10,consigna:'Acuerden la acción prevista'},
   avance:'Avance esperado '+i,
   producto_parcial:'Producto parcial esperado '+i,
   prepara_siguiente:i<4?'Prepara la sesión '+(i+2):'Enlaza con la valoración final prevista',
  })),
  instrumento:{
   titulo:'Rúbrica formativa multigrado',
   tipo:'Rúbrica analítica',
   criterios:[{
    criterio:'Comprensión y acción sobre la problemática',
    grados:[1,2,3,4,5,6],
    pda:['P1','P2','P3','P4','P5','P6'],
    inicial:'Identifica con apoyo un elemento básico.',
    en_desarrollo:'Describe relaciones sencillas con guía.',
    logrado:'Explica causas y propone acciones viables.',
    destacado:'Argumenta con evidencias y orienta acuerdos.',
   }],
  },
 };
}
function response(){
 const phaseNames=['Punto de partida','Lo que sé y lo que quiero saber','Organicemos las actividades','Creatividad en marcha','Compartimos y evaluamos lo aprendido'];
 return {
  titulo:'Patio limpio',
  proposito:'Reducir los residuos',
  producto:'Guía escolar',
  destinatarios:'Estudiantes, docentes y familias de la escuela',
  valoracion:'Comparar observaciones antes y después de la intervención prevista y revisar barreras.',
  alcance_curricular:grades.map(g=>({pda:'P'+g,trabajado_en_proyecto:'Aplicación inicial en el entorno escolar para grado '+g,continuidad_posterior:'Consolidar en situaciones comunitarias futuras para grado '+g})),
  sesiones:Array.from({length:5},(_,i)=>({
   momento:phaseNames[i],
   meta:'Investigar en equipo',
   recursos:['Pizarrón','Cuadernos'],
   inicio:'Observa el patio y acuerda el reto de la sesión.',
   rotaciones:[1,3,5].map(g=>({
    directa:[g,g+1],
    docente:'Modela la tarea y verifica comprensión.',
    tareas:[g,g+1].map(grado=>({grado,pda:['P'+grado],accion:'Actividad para '+grado,evidencia:'Registro específico '+grado,criterio:'Identifica cambios '+grado,retro:'Si identifica cambios, orienta a fundamentar; si requiere apoyo, retoma un ejemplo.'})),
   })),
   trabajo_autonomo:[
    {titulo:'Exploración de hallazgos en equipo',grados:[1,2,3,4,5,6],agrupamiento:'Parejas por ciclo con apoyo entre pares',requiere_directa_previa:false,consigna:'Comparen sus registros y organicen acuerdos con el guion del pizarrón.',materiales:['Cuadernos','Pizarrón'],evidencia:'Notas y esquema comparativo en el cuaderno.',extension:'Redactar una pregunta para el cierre grupal.',apoyo_rezago:'Usar tarjetas visuales, banco de palabras y lectura compartida con pareja tutora.'},
   ],
   colaboracion:'Comparan sus registros',
   apoyos:'Lectura compartida y supervisión visual en un mismo espacio',
   libros:i?[]:[{ref:'L1A1',modo:'adaptado',adaptacion:'Comparar las zonas del patio'}],
   cierre:'Acuerden la acción prevista',
   avance:'Avance esperado '+i,
   producto_parcial:'Producto parcial esperado '+i,
   prepara_siguiente:i<4?'Prepara la sesión '+(i+2):'Enlaza con la valoración final prevista',
  })),
  instrumento:{
   titulo:'Rúbrica formativa multigrado',
   tipo:'Rúbrica analítica',
   criterios:[{
    criterio:'Comprensión y acción sobre la problemática',
    pda:['P1','P2','P3','P4','P5','P6'],
    inicial:'Identifica con apoyo un elemento básico.',
    en_desarrollo:'Describe relaciones sencillas con guía.',
    logrado:'Explica causas y propone acciones viables.',
    destacado:'Argumenta con evidencias y orienta acuerdos.',
   }],
  },
 };
}
const ok=(data,status=200)=>Response.json(data,{status});
const env={MULTIPLAN_AUTH_LAB_ENABLED:'1',MULTIPLAN_DIRECT_LAB_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',MULTIPLAN_R5_PERSISTENT_LAB_MODE:'1',MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED:'1',MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED:'1',
 SUPABASE_URL:lab,SUPABASE_PUBLISHABLE_KEY:pub,MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT:endpoint,MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64:key()};
function fixture(){
 const a=randomUUID(),b=randomUUID(),runs=new Map(),objects=new Map(),calls=[],jobs=[];
 const ledger=new Map();
 const state={runs,objects,calls,jobs,ledger,answer:response()};
 const limits={MULTIPLAN_DIRECT_PILOT_ENABLED:'1',SUPABASE_SERVICE_ROLE_KEY:'synthetic-not-a-secret',
  MULTIPLAN_DIRECT_MAX_TEACHER:'2',MULTIPLAN_DIRECT_MAX_GLOBAL:'4',MULTIPLAN_DIRECT_PERIOD_CALLS:'10',
  MULTIPLAN_DIRECT_PERIOD_TEACHER_CALLS:'8',MULTIPLAN_DIRECT_PERIOD_SECONDS:'60'};
 const edgeEnv={...env,...limits,SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:pub}),SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_secret_synthetic_storage'}),
  MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64:key(),MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64:key(),Multiplan:'synthetic-provider'};
 async function fetchImpl(input,init={}){
  const url=new URL(input),p=url.pathname;
  assert.equal(url.origin,lab);
  const token=new Headers(init.headers).get('authorization'),user=token===jwt?a:token===other?b:null;
  if(p.startsWith('/rest/v1/rpc/multiplan_direct_')){
   const body=JSON.parse(init.body);
   if(p.endsWith('progress_v1')){
    const row=[...ledger.values()].find(x=>x.p_owner===body.p_owner && x.p_run===body.p_run);
    return ok(row?{state:row.closed?'DISPATCH_RECORDED':'DISPATCHING',started_at:row.started}:{state:'NOT_DISPATCHED'});
   }
   if(p.endsWith('finish_v1')){
    const row=ledger.get(body.p_id);
    if(row&&body.p_close)row.closed=true;
    return ok(Boolean(row));
   }
   if(ledger.size>=Number(state.hardLimit??Infinity))return ok({code:'GLOBAL_LIMIT'});
   if([...ledger.values()].some(x=>x.p_run===body.p_run&&x.p_sequence===body.p_sequence))return ok({code:'DUPLICATE'});
   ledger.set(body.p_id,{...body,started:new Date().toISOString()});
   if(state.loseDispatch){state.loseDispatch=false;throw Error('simulated reservation commit ACK loss');}
   return ok({code:'ADMITTED'});
  }
  if(p.startsWith('/storage/v1/bucket/'))return ok({id:'multiplan-blueprint-shadow-evidence-v1',public:false});
  if(p.startsWith('/storage/v1/object/')){
   const path=p.replace(/^\/storage\/v1\/object\/(authenticated\/)?/,'');
   if(init.method==='POST'){
    if(objects.has(path))return ok({error:'Duplicate'},409);
    objects.set(path,JSON.parse(init.body));
    if(state.loseReceipt&&path.endsWith('/request.json')){state.loseReceipt=false;throw Error('receipt commit ACK lost');}
    return ok({Key:path});
   }
   return objects.has(path)?ok(objects.get(path)):ok({},404);
  }
  if(!user)return ok({},401);
  if(p==='/auth/v1/user')return ok({id:user,aud:'authenticated'});
  if(p==='/rest/v1/plan_runs')return ok([...runs.values()].filter(row=>row.user_id===user&&['run_id','status','request_hash','user_id'].every(key=>!url.searchParams.has(key)||'eq.'+row[key]===url.searchParams.get(key))));
  if(p==='/rest/v1/rpc/direct_catalog_v6_lookup'){
   if(state.catalogUnavailable)throw Error('Catalogue unavailable after restart');
   const request=JSON.parse(init.body);
   return ok({revision:DIRECT_CATALOG_V6_REVISION,options:(state.v6Options??[]).filter(option=>
    request.p_pda_ids.includes(option.pda_id)&&(!request.p_choices||request.p_choices.some(c=>c.pda_id===option.pda_id&&c.id===option.id)))});
  }
  if(p.endsWith('/evaluate-pda-gemini-lab')){
   state.curriculumCalls=(state.curriculumCalls??0)+1;
   return ok({candidatesByGrade:Object.fromEntries(pdas.map(row=>[row.grade,[row]]))});
  }
  if(p.startsWith('/rest/v1/'))return ok(state.catalogUnavailable?[]:catalog[p.split('/').at(-1)]||[]);
  const body=JSON.parse(init.body);
  if(p.endsWith('/initialize-plan-run-v1')){
   if(body.mode==='R5_AUTHORIZATION_PROBE')return ok({code:'PLAN_RUN_INITIALIZATION_INVALID',persistent_admitted:true},400);
   const run_id=body.initialization_id,input_json=body.input_json,request_hash=await planRunRequestHash(input_json);
   if(runs.has(run_id))return runs.get(run_id).request_hash===request_hash?ok({code:'PLAN_RUN_ALREADY_INITIALIZED',run_id}):ok({code:'PLAN_RUN_INITIALIZATION_CONFLICT'},409);
   runs.set(run_id,{run_id,user_id:user,input_json,request_hash,status:'GENERATING',engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION,validator_json:{}});
   return ok({code:'PLAN_RUN_INITIALIZED',initialization_status:'CREATED',run_id},201);
  }
  if(url.href===endpoint){
   const reply=await shadow(new Request(url,init));
   if(state.lost&&body.task==='GENERATE'){state.lost=false;await Promise.all(jobs);throw Error('ACK lost');}
   return reply;
  }
  if(p.endsWith('/persist-final-plan-snapshot-v1')){
   const {run_id,snapshot}=body,row=runs.get(run_id);
   assert.equal(row.user_id,user);
   if(body.action==='record_terminal_outcome'){
    row.status='REVISAR';
    row.validator_json.r5_terminal_outcome={schema_version:TERMINAL_OUTCOME_VERSION,status:body.terminal_status,reason:body.terminal_reason};
    return ok({ok:true,status:body.terminal_status,reason:body.terminal_reason,code:'TERMINAL_OUTCOME_RECORDED',run_id});
   }
   assert.equal(validateSnapshotRequest(body),null);
   if(state.writeFails)return ok({},503);
   const recoverableDirect=isRecoverableDirectRevisarRow(row,snapshot);
   if(!['GENERATING','VALIDATING','APROBADO'].includes(row.status)&&!recoverableDirect)return ok({code:'PLAN_RUN_STATUS_NOT_FINALIZABLE'},409);
   const hash_sha256=canonicalPlanHash(snapshot);
   assert.equal(await verifyDirectSnapshot(env.MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64,body.direct_proof,{
    owner:user,run:run_id,input:row.request_hash,snapshot:hash_sha256}),true);
   if(row.validator_json.final_output_snapshot)assert.equal(row.validator_json.final_output_snapshot_meta.hash_sha256,hash_sha256);
   const priorOutcome=row.validator_json.r5_terminal_outcome;
   const recoveryMeta=recoverableDirect?{
    r5_terminal_outcome_history:[...(row.validator_json.r5_terminal_outcome_history||[]),priorOutcome],
    direct_recovery:{recovered_from_status:'REVISAR',recovered_from_reason:priorOutcome.reason,original_recorded_at:priorOutcome.recorded_at??null,recovered_at:'2026-12-30T00:00:00.000Z'},
   }:{};
   row.validator_json={...row.validator_json,...recoveryMeta,final_output_snapshot:snapshot,final_output_snapshot_meta:{hash_sha256,schema_version:SNAPSHOT_VERSION,pedagogical_approval:false}};
   row.status='APROBADO';
   if(state.lostFinal)throw Error('Final ACK lost');
   return ok({ok:true,run_id,hash_sha256,snapshot_version:SNAPSHOT_VERSION});
  }
  throw Error('unexpected transport');
 }
 const shadow=createShadowHandler({env:{get:k=>edgeEnv[k]},fetchImpl,waitUntil:job=>jobs.push(job),sleep:async()=>{},providerFetch:async(_,init)=>{
  calls.push(JSON.parse(init.body));
  if(state.overload){state.overload--;return ok({error:{code:503,status:'UNAVAILABLE'}},503);}
  return ok({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(state.answer)}]}}],usageMetadata:{totalTokenCount:123}});
 }});
 return Object.assign(state,{fetchImpl});
}
async function start(t,fx,catalog='v5'){
 const server=createConsolidatedServer({env:{...env,MULTIPLAN_DIRECT_CATALOG:catalog},fetchImpl:fx.fetchImpl});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const close=()=>{server.closeAllConnections();server.close();};t.after(close);
 const request=(path,body,id,authorization=jwt)=>fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{authorization,'content-type':'application/json',...(id?{'x-multiplan-initialization-id':id}:{})},body:body?JSON.stringify(body):undefined});
 return {request,close};
}
test('offline: signed Shadow, lost ACK, restart, owner history, persisted snapshot, Word, no duplicate generation',async t=>{
 const fx=fixture(),id=randomUUID();
 const first=await start(t,fx);
 const html=await (await first.request('/')).text();
 assert.match(html,/data-direct-lab="1"/);
 for(const [,script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))if(script.trim())new Function(script);
 assert.equal((await first.request('/api/gemini-plan',input,id,'')).status,401);
 fx.lost=true;
 const interrupted=await first.request('/api/gemini-plan',input,id);
 assert.equal((await interrupted.json()).code,'DIRECT_TRANSPORT_UNCERTAIN');
 assert.equal(fx.calls.length,1);
 assert.equal(fx.runs.size,1);
 first.close();
 const {request}=await start(t,fx);
 const list=()=>request('/api/history').then(r=>r.json());
 assert.equal((await list()).items[0].recovery_available,true);
 const resume=token=>request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id,token);
 assert.equal((await resume(other)).status,404);
 fx.writeFails=true;
 assert.equal((await (await resume()).json()).code,'DIRECT_PERSISTENCE_UNCONFIRMED');
 fx.writeFails=false;fx.lostFinal=true;fx.catalogUnavailable=true;
 const replies=await Promise.all([resume(),resume()]);
 for(const r of replies)assert.equal((await r.json()).snapshot_persistence?.status,'PERSISTED');
 assert.equal((await list()).items[0].has_output,true);
 const detail=await (await request('/api/history/'+id)).json();
 const plan=detail.model_output_json;
 assert.equal(plan.engine_version,DIRECT_VERSION);
 assert.equal(plan.traceability.contract_version,DIRECT_CONTRACT_V3_2);
 assert.equal(plan.usage.total_tokens,123);
 assert.equal(plan.evaluation.length,30);
 assert.match(plan.ltg_use[0].usage,/Recorrido/);
 assert.equal(plan.sessions.length,5);
 assert.equal(plan.selected_pdas.length,6);
 assert.equal(plan.source_trace,undefined);
 assert.equal(plan.teacher_presentation.sessions[0].phase,'Punto de partida');
 assert.equal(plan.teacher_presentation.sessions[0].activity_blocks[0].kind,'rotation');
 assert.equal(plan.teacher_presentation.direct.beneficiaries,'Estudiantes, docentes y familias de la escuela');
 assert.equal(plan.teacher_presentation.direct.curriculum_scope.length,6);
 const elements=Object.fromEntries(['plan','sessionsPlan','mpPlanMethodHeader','mpTechnicalTrace','selectedPlan','evaluation','ltgPlan','warnings'].map(k=>[k,{innerHTML:'provisional',querySelector:()=>null}]));
 const ui={document:{readyState:'loading',addEventListener(){},getElementById:id=>elements[id]},window:{},setTimeout(){}};
 vm.runInNewContext(TEACHER_PRESENTATION_UI.match(/<script[^>]*>([\s\S]+?)<\/script>/)[1],ui);
 ui.window.mpRenderTeacherPlan(plan);
 for(const [section,line] of [['selectedPlan','Texto literal de prueba 6'],['evaluation','Rúbrica formativa multigrado'],['ltgPlan','12–13'],['sessionsPlan','Actividad para 6']])
  assert.ok(elements[section].innerHTML.includes(line));
 assert.doesNotMatch(elements.mpPlanMethodHeader.innerHTML,/aprobadas/);
 const view=renderTeacherSessions(plan.teacher_presentation);
 assert.match(view,/Libro de prueba/);assert.match(view,/12–13/);assert.match(view,/Uso adaptado/);assert.doesNotMatch(view,/999|Incorrecto|PUNTO_DE_PARTIDA/);
 const req=fx.calls[0],prompt=JSON.parse(req.contents[0].parts[0].text);
 assert.equal(prompt.libros.length,1);assert.equal(prompt.pda.length,6);
 assert.deepEqual(prompt.presupuesto_tiempo,{minutos_sesion:50,docentes:1,inicio_min:7,rotaciones_min:[12,12,11],bloques_sugeridos:[[1,2],[3,4],[5,6]],cierre_min:8,regla:'Los minutos exactos los calcula MULTIPLAN según las rotaciones que elijas; diseña bloques viables y agrupamientos flexibles para un solo docente según los grados a cargo y niveles de aprendizaje.'});
 assert.match(directSystem,/Jerarquía pedagógica/i);
 assert.match(directSystem,/recursos opcionales de apoyo/i);
 assert.match(directSystem,/seguridad e higiene/i);
 assert.match(directSystem,/alcance_curricular/i);
 assert.match(directSystem,/materiales improvisados/i);
 assert.match(directSystem,/trabajo_autonomo/i);
 assert.doesNotMatch(directSystem,/filtro|bebedero|bioconstrucci/i);
 assert.equal(prompt.libros[0].proposito,undefined);
 assert.doesNotMatch(JSON.stringify(prompt.libros),/delimitado conforme a los encabezados/i);
 assert.doesNotMatch(JSON.stringify(prompt),/NO COPIAR|Incorrecto|999/);
 const payload={plan,canonical_plan_hash:detail.canonical_plan_hash};
 assert.equal((await request('/api/export/docx',payload,undefined,other)).status,404);
 assert.equal((await request('/api/export/docx',payload,undefined,'')).status,401);
 const word=await request('/api/export/docx',payload);
 assert.equal(word.status,200);
 const xml=await (await JSZip.loadAsync(await word.arrayBuffer(),{checkCRC32:true})).file('word/document.xml').async('string');
 for(const line of ['Guía escolar','12–13','Lectura compartida','Actividad para 6','Rúbrica formativa multigrado','Orientación de retroalimentación','Texto literal de prueba 1','Punto de partida','Alcance curricular del proyecto','Destinatarios / beneficiarios','En desarrollo','Destacado','Nivel alcanzado','1.º · Estudiante 1','6.º · Estudiante 5','Vista rápida de la sesión','Misiones de trabajo autónomo','Horario y continuidad (MULTIPLAN)','Apoyo para rezago'])assert.ok(xml.includes(line),'Missing in XML: '+line);
 assert.ok(!xml.includes('PUNTO_DE_PARTIDA'));
 assert.ok(!xml.includes('L1A1'));
 assert.ok(!xml.includes('</w:tbl><w:tbl>'),'Adjacent tables would be merged by Word and repeat wrong headers');
 assert.ok(html.includes('#mpViewPlan{position:fixed;left:12px;bottom:52px;'));
 const headerRows=[...xml.matchAll(/<w:tr[\s\S]*?<\/w:tr>/g)].map(m=>m[0]).filter(r=>r.includes('<w:tblHeader'));
 assert.ok(headerRows.every(r=>!r.includes('Rotación ')),'Rotation title rows must not set w:tblHeader');
 for(const [rot,gs] of [['Rotación 1','1.º, 2.º'],['Rotación 2','3.º, 4.º'],['Rotación 3','5.º, 6.º']]){
  const idx=xml.indexOf(rot);
  assert.ok(idx>=0,'Missing '+rot);
  assert.ok(xml.slice(idx,idx+1500).includes(gs),'Header mismatch for '+rot);
  assert.ok(xml.slice(Math.max(0,idx-250),idx+400).includes('<w:keepNext'),'Missing keepNext on '+rot);
 }
 const same=await request('/api/gemini-plan',input,id);
 assert.equal(same.headers.get('x-multiplan-snapshot-status'),'PERSISTED');
 assert.equal(same.headers.get('x-multiplan-usage-total-tokens'),'123');
 assert.equal(fx.calls.length,1);
 assert.equal((await request('/api/export/docx',{...payload,plan:{...plan,problem:'tampered'}})).status,409);
});
test('missing grades, false references and incorrect duration are rejected, comments never fabricate evidence',async()=>{
 const fx=fixture(),curriculumLookup=createSupabaseCurriculumLookup({url:lab,publishableKey:pub,authorization:jwt,fetchImpl:fx.fetchImpl});
 const {sources}=await buildPipelineSourcesFromProductionRequest(input,{curriculumLookup});
 const context=directContext(sources,input.ltg);
 for(const [mutate,code] of [
  [s=>s.tareas.pop(),'DIRECT_GRADES'],[s=>{s.rotaciones[1].directa=[1,3,4];s.tareas[0].rotacion=3;},'DIRECT_GRADES'],[s=>s.inicio.min=90,'DIRECT_TIMING'],[s=>s.inicio.min=0,'DIRECT_TIMING'],[s=>s.tareas[0].pda=['P3'],'DIRECT_PDA_REFERENCE'],
  [s=>s.libros[0].ref='fake','DIRECT_LTG_REFERENCE'],
  [s=>s.tareas[0].evidencia='','DIRECT_INCOMPLETE'],
  [s=>s.libros[0].adaptacion='Ve a la página 999','DIRECT_LTG_REFERENCE'],
  [s=>s.tareas[1].accion='Resuelve F3-SPC-2-999','DIRECT_LTG_REFERENCE']
 ]){
  const data=responseV2();mutate(data.sesiones[0]);assert.throws(()=>assembleDirect(context,randomUUID(),data),{code});
 }
 // Backward compatibility with unmodified v1 and v2 payloads.
 const v1Plan=assembleDirect(context,randomUUID(),responseV1());
 assert.equal(v1Plan.traceability.contract_version,DIRECT_CONTRACT_V1);
 const v2Plan=assembleDirect(context,randomUUID(),responseV2());
 assert.equal(v2Plan.traceability.contract_version,DIRECT_CONTRACT_V2);
 // Phase humanization across all 4 NEM methodologies.
 assert.equal(humanizeMethodologyPhase('PUNTO_DE_PARTIDA'),'Punto de partida');
 assert.equal(humanizeMethodologyPhase('FORMULEMOS_EL_PROBLEMA'),'Formulemos el problema');
 assert.equal(humanizeMethodologyPhase('REFLEXION_Y_METACOGNICION'),'Reflexión y metacognición');
 assert.equal(humanizeMethodologyPhase('INTERVENCION'),'Intervención');
 // Generalization: 2 grades, 4 sessions x 45 min, STEAM, no LTG.
 const steamCtx=directContext({
  constraints:{...sources.constraints,grades:[3,4],selected_pda_ids:['p3','p4'],requested_sessions:4,minutes_per_session:45},
  curriculum:sources.curriculum,
  methodology:{selected_id:'steam',required_operations:['INTRODUCCION_E_IDENTIFICACION','DISENO_DE_LA_INDAGACION','DESARROLLO_DE_LA_INDAGACION','PRESENTACION_Y_APLICACION']},
 },[]);
 const steamAnswer={
  titulo:'Indagamos el movimiento',
  proposito:'Comprender el movimiento mediante experimentos seguros',
  producto:'Feria de experimentos de aula',
  destinatarios:'Comunidad escolar',
  valoracion:'Observación de explicaciones con datos registrados',
  alcance_curricular:[{pda:'P1',trabajado_en_proyecto:'Observación guiada',continuidad_posterior:'Modelización cuantitativa'},{pda:'P2',trabajado_en_proyecto:'Registro de pruebas',continuidad_posterior:'Comparación entre variables'}],
  sesiones:['INTRODUCCION_E_IDENTIFICACION','DISENO_DE_LA_INDAGACION','DESARROLLO_DE_LA_INDAGACION','PRESENTACION_Y_APLICACION'].map((momento,i)=>({
   momento,meta:'Explorar fenómeno '+(i+1),recursos:['Cuadernos','Pizarrón'],inicio:{min:7,consigna:'Pregunta inicial'},
   rotaciones:[{min:15,directa:[3],docente:'Guía a 3.º',autonomia:'4.º registra predicciones en cuaderno; al terminar compara con su equipo.'},{min:15,directa:[4],docente:'Guía a 4.º',autonomia:'3.º completa tabla de observación; al terminar revisa datos.'}],
   tareas:[{grado:3,rotacion:1,pda:['P1'],accion:'Prueba guiada 3.º',evidencia:'Tabla de observación',criterio:'Registra resultados',retro:'Si falta unidad, sugerir indicarla.'},{grado:4,rotacion:2,pda:['P2'],accion:'Análisis comparativo 4.º',evidencia:'Gráfica sencilla',criterio:'Compara mediciones',retro:'Si hay variación, preguntar qué la explica.'}],
   colaboracion:'Contraste breve entre 3.º y 4.º',apoyos:'Consignas orales',libros:[],cierre:{min:8,consigna:'Síntesis compartida'},avance:'Avance esperado '+(i+1),producto_parcial:'Registro '+(i+1),prepara_siguiente:i<3?'Prepara sesión '+(i+2):'Cierra la indagación'
  })),
  instrumento:{titulo:'Escala STEAM',tipo:'Rúbrica',criterios:[{criterio:'Registro con evidencia',grados:[3,4],pda:['P1','P2'],inicial:'Anota sin orden',en_desarrollo:'Registra con guía',logrado:'Registra con claridad',destacado:'Compara y explica variaciones'}]}
 };
 const steamPlan=assembleDirect(steamCtx,randomUUID(),steamAnswer);
 assert.equal(steamPlan.sessions.length,4);
 assert.equal(steamPlan.teacher_presentation.sessions[0].phase,'Introducción e identificación');
 // Optional LTG omission is non-blocking, transparently recorded and never fabricates justifications.
 const omittedData=response();omittedData.sesiones[0].libros=[];
 const omittedPlan=assembleDirect(context,randomUUID(),omittedData);
 assert.deepEqual(omittedPlan.traceability.ltg_coverage,{selected:['book1'],used:[],omitted:['book1']});
 assert.match(omittedPlan.teacher_presentation.direct.observations.join(' '),/LTG seleccionados no integrados \(recurso opcional\):.*Libro de prueba/);
 // Explicitly required LTG omission remains blocking.
 const requiredContext=directContext(sources,input.ltg.map(item=>({...item,required:true})));
 assert.throws(()=>assembleDirect(requiredContext,randomUUID(),omittedData),{code:'DIRECT_LTG_COVERAGE'});
 assert.ok(DIRECT_VALIDATION_POLICY.blocking.includes('DIRECT_LTG_REQUIRED_COVERAGE'));
 assert.ok(DIRECT_VALIDATION_POLICY.non_blocking.includes('DIRECT_LTG_OPTIONAL_OMITTED'));
 // Moderate deviation (like run 2492a2b0: 10+15+15+10+15=65 for 50 min) reconciles proportionally without mutating original response (V2 compatibility).
 const drifted=responseV2();
 for(const s of drifted.sesiones){s.inicio.min=10;s.rotaciones[0].min=15;s.rotaciones[1].min=15;s.rotaciones[2].min=10;s.cierre.min=15;}
 const beforeHash=JSON.stringify(drifted);
 const reconciled=assembleDirect(context,randomUUID(),drifted);
 assert.equal(JSON.stringify(drifted),beforeHash);
 assert.equal(reconciled.traceability.timing_adjustments.length,5);
 assert.deepEqual(reconciled.traceability.timing_adjustments[0].adjusted,{inicio:8,rotaciones:[12,11,8],cierre:11,total:50});
 assert.match(reconciled.teacher_presentation.sessions[0].teacher_narrative,/^Inicio · 8 min\./);
 assert.match(reconciled.teacher_presentation.sessions[0].closure_narrative,/^Cierre · 11 min\./);
 assert.match(reconciled.teacher_presentation.direct.observations[0],/65 min.*50 min/);
 for(const mins of [30,45,50,60,90]){
  for(const count of [1,2,3,4,5,6]){
   const b=buildSessionTimeBudget(mins,Array.from({length:count},(_,i)=>i+1));
   assert.equal(b.inicio+b.rotaciones.reduce((a,x)=>a+x,0)+b.cierre,mins);
   assert.ok(b.inicio>=3&&b.cierre>=3&&b.rotaciones.every(r=>r>=3));
   assert.equal(b.grupos.flat().length,count);
  }
 }
 assert.throws(()=>reconcileSessionTimings({inicio:{min:40},rotaciones:[{min:40},{min:40}],cierre:{min:20}},50,1),{code:'DIRECT_TIMING'});
 assert.throws(()=>directContext(sources,[{project_id:'book1',pda_id:'p2'}]),{code:'DIRECT_LTG_SELECTION'});
 const data=responseV2();data.sesiones[0].libros=[];
 data.sesiones[0].tareas[0].accion=data.sesiones[0].tareas[1].accion;
 assert.equal(assembleDirect(directContext(sources),randomUUID(),data).teacher_presentation.direct.observations.length,1);
 const partial=directContext({...sources,constraints:{...sources.constraints,selected_pda_ids:['p1']}});
 data.alcance_curricular=data.alcance_curricular.filter(entry=>entry.pda==='P1');
 data.instrumento.criterios[0].pda=['P1'];
 for(const s of data.sesiones)for(const task of s.tareas)if(task.grado!==1)task.pda=[];
 const partialPlan=assembleDirect(partial,randomUUID(),data);
 assert.equal(partialPlan.selected_pdas.length,1);
 assert.equal(partialPlan.grades.length,6);
 assert.match(partialPlan.teacher_presentation.direct.observations.join(' '),/6.º sin PDA/);
 assert.throws(()=>assembleDirect(context,randomUUID(),{...data,sesiones:[]}),{code:'DIRECT_SESSION_COUNT'});
});
test('one billable submission even with concurrent clients, incomplete response recorded and not repeated',async t=>{
 const fx=fixture(),{request}=await start(t,fx),id=randomUUID();
 fx.answer.sesiones.pop();
 const go=()=>request('/api/gemini-plan',input,id);
 const parallel=await Promise.all([go(),go()]);
 assert.ok(parallel.some(r=>r.status===422));
 assert.equal(fx.runs.get(id).validator_json.r5_terminal_outcome.reason,'DIRECT_SESSION_COUNT');
 assert.ok([...fx.objects.keys()].some(p=>p.endsWith('/received.json')));
 assert.ok([...fx.objects.keys()].some(p=>p.endsWith('/result.json')));
 assert.equal((await go()).status,409);
 assert.equal(fx.calls.length,1);assert.equal(fx.runs.size,1);
});
test('resume from durable received only, never repeat authoring or accept changed sources',async t=>{
 const fx=fixture(),id=randomUUID(),{request}=await start(t,fx);
 fx.lost=true;
 assert.equal((await request('/api/gemini-plan',input,id)).status,503);
 const result=[...fx.objects.keys()].find(path=>path.endsWith('/result.json'));
 assert.ok(result);
 fx.objects.delete(result);
 const resume=()=>request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id);
 const receipt=fx.objects.get(result.replace('result.json','request.json'));
 const original=receipt.input_hash;
 receipt.input_hash='0'.repeat(64);
 assert.equal((await (await resume()).json()).code,'DIRECT_SOURCE_CHANGED');
 receipt.input_hash=original;
 assert.equal((await (await resume()).json()).snapshot_persistence?.status,'PERSISTED');
 assert.equal(fx.calls.length,1);
});
test('v6 uses approved options only by chosen pair, records version, and reopens Word after rollback to v5',async t=>{
 const fx=fixture(),id=randomUUID();
 fx.v6Options=[{id:'resource:test-reference',pda_id:'p1',grade:1,kind:'REFERENCE',book:'Nuestros saberes',
  title:'Referencia sintética de prueba',summary:'Consulta específica de prueba',category:'nuestros_saberes',
  printed_start:37,printed_end:38,pdf_start:39,pdf_end:40,pdf_sha256:'a'.repeat(64),
  relation_type:'NUESTROS_SABERES',correspondence:'PEDAGOGICALLY_VERIFIED_OFFLINE'}];
 fx.v6Options.push({...fx.v6Options[0],id:'resource:pending',correspondence:'AUTOMATED_PROPOSAL_PENDING_REVIEW'});
 fx.answer.sesiones[0].libros=[{ref:'L1',modo:'adaptado',adaptacion:'Apoyo a la tarea del primer grado'},
  {ref:'L99',modo:'adaptado',adaptacion:'Una referencia no autorizada'}];
 fx.lost=true;
 const first=await start(t,fx,'v6');
 assert.equal((await (await first.request('/health')).json()).directCatalog,DIRECT_CATALOG_V6);
 const retrieve=await (await first.request('/api/retrieve',input)).json();
 assert.equal(retrieve.candidatesByGrade[1][0].linked_projects.length,1);
 assert.match(retrieve.candidatesByGrade[1][0].linked_projects[0].catalog_ltg_label,/Referencia de consulta/);
 assert.equal(retrieve.candidatesByGrade[2][0].catalog_ltg_state,'none');
 assert.equal(fx.curriculumCalls,1);
 const posted={...input,ltg:[{pda_id:'p1',project_id:'resource:test-reference',name:'Páginas inventadas 999'}]};
 const response=await first.request('/api/gemini-plan',posted,id);
 assert.equal((await response.json()).code,'DIRECT_TRANSPORT_UNCERTAIN');
 first.close();
 fx.catalogUnavailable=true;
 const {request}=await start(t,fx,'v5');
 const resume=await request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id);
 assert.equal(resume.status,200);
 const plan=(await resume.json()).plan;
 assert.equal(plan.curriculum_catalog.version,DIRECT_CATALOG_V6);
 assert.equal(plan.teacher_count,1);
 assert.equal(plan.ltg_use.length,1);
 assert.match(plan.ltg_use[0].usage,/37–38/);
 assert.equal(fx.calls.length,1);
 const bytes=Buffer.byteLength(JSON.stringify(fx.calls[0]));
 assert.doesNotMatch(JSON.stringify(fx.calls[0]),/Páginas inventadas|resource:pending|aaaaaaa/);
 t.diagnostic('provider body v6 one selected unit: '+bytes+' bytes');
 const history=await (await request('/api/history/'+id)).json();
 assert.equal(history.model_output_json.curriculum_catalog.revision,DIRECT_CATALOG_V6_REVISION);
 const word=await request('/api/export/docx',{plan:history.model_output_json,canonical_plan_hash:history.canonical_plan_hash});
 assert.equal(word.status,200);
 const xml=await (await JSZip.loadAsync(await word.arrayBuffer(),{checkCRC32:true})).file('word/document.xml').async('string');
 assert.match(xml,/Referencia sintética de prueba/);
 assert.match(xml,/37–38/);
 assert.doesNotMatch(xml,/L99|Páginas inventadas/);
});
test('receipt ACK loss is safely resumed, but a committed dispatch without delivery is never repeated',async t=>{
 const fx=fixture(),id=randomUUID(),{request}=await start(t,fx);
 const begin=()=>request('/api/gemini-plan',input,id);
 const resume=()=>request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id);
 fx.loseReceipt=true;
 assert.equal((await begin()).status,502);
 assert.equal(fx.calls.length,0);
 fx.hardLimit=0;
 const blocked=await resume();
 assert.equal(blocked.status,429);
 assert.equal((await blocked.json()).code,'DIRECT_LIMIT_REACHED');
 assert.equal(fx.ledger.size,0);
 fx.hardLimit=10;
 fx.loseDispatch=true;
 assert.equal((await resume()).status,503);
 assert.equal(fx.calls.length,0);
 const reservation=[...fx.ledger.values()][0];
 reservation.started=new Date(Date.now()-6*60000).toISOString();
 const stale=await resume();
 assert.equal((await stale.json()).code,'DIRECT_RESULT_UNCERTAIN');
 assert.equal(fx.runs.get(id).status,'REVISAR');
 assert.equal(fx.ledger.size,1);
 assert.equal(fx.calls.length,0);
});
test('DIRECT accounts for a transient retry as a separate reserved provider call', async t=>{
 const fx=fixture(),id=randomUUID(),{request}=await start(t,fx);
 fx.overload=1;
 assert.equal((await request('/api/gemini-plan',input,id)).status,200);
 assert.equal(fx.calls.length,2);
 assert.deepEqual([...fx.ledger.values()].map(entry=>entry.p_sequence),[0,1]);
 assert.ok([...fx.ledger.values()].every(entry=>entry.closed));
});
test('equivalent request in another tab points to the owned pending run', async t=>{
 const fx=fixture(),id=randomUUID(),{request}=await start(t,fx);
 fx.loseReceipt=true;
 await request('/api/gemini-plan',input,id);
 const otherTab=await request('/api/gemini-plan',input,randomUUID());
 assert.equal(otherTab.status,409);
 assert.equal((await otherTab.json()).run_id,id);
 assert.equal(fx.runs.size,1);
 assert.equal(fx.calls.length,0);
});
test('direct generation cannot start outside a pinned and persistent LAB',()=>{
 for(const [host,port] of [['0.0.0.0','62047'],['127.0.0.1','3000']])
  assert.throws(()=>listenConsolidatedServer({env:{...env,PORT:port,MULTIPLAN_BIND_HOST:host}}),/DIRECT_LAB_BIND_REQUIRED/);
 for(const changed of [{MULTIPLAN_AUTH_LAB_ENABLED:'0'},{SUPABASE_URL:'https://example.invalid'},{MULTIPLAN_R5_PERSISTENT_LAB_MODE:'0'}])
  assert.throws(()=>createConsolidatedServer({env:{...env,...changed}}));
});
test('REVISAR run from DIRECT_LTG_COVERAGE recovers from durable evidence with zero provider calls, persists history and exports Word across restart',async t=>{
 const fx=fixture(),id=randomUUID();
 const first=await start(t,fx);
 // Seed a completed durable provider response with omitted optional LTG.
 fx.answer.sesiones[0].libros=[];
 const create=await first.request('/api/gemini-plan',input,id);
 assert.equal(create.status,200);
 const callsAfterCreate=fx.calls.length;
 assert.equal(callsAfterCreate,1);
 // Reset row to REVISAR (simulating historical run created before optional-LTG policy change), preserving durable Storage receipts.
 const row=fx.runs.get(id);
 row.status='REVISAR';
 row.validator_json={r5_terminal_outcome:{schema_version:TERMINAL_OUTCOME_VERSION,status:'NEEDS_ADJUSTMENT',reason:'DIRECT_LTG_COVERAGE',stage:'DIRECT_AUTHORING',revision:null,recorded_at:'2026-12-30T05:12:43.046Z'}};
 const histBefore=await (await first.request('/api/history')).json();
 assert.equal(histBefore.items[0].status,'DIRECT_RECOVERABLE');
 assert.equal(histBefore.items[0].recovery_available,true);
 // Recover via RESUME: must make ZERO new Gemini calls and transition atomically to APROBADO with audit history.
 const resumed=await (await first.request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id)).json();
 assert.equal(resumed.status,'READY_FOR_TEACHER');
 assert.equal(resumed.snapshot_persistence?.status,'PERSISTED');
 assert.equal(fx.calls.length,callsAfterCreate);
 assert.equal(row.status,'APROBADO');
 assert.equal(row.validator_json.r5_terminal_outcome_history.length,1);
 assert.equal(row.validator_json.r5_terminal_outcome_history[0].reason,'DIRECT_LTG_COVERAGE');
 assert.equal(row.validator_json.direct_recovery.recovered_from_status,'REVISAR');
 first.close();
 // Restart server keeping durable store and confirm reopening + Word download with 0 extra provider calls.
 const second=await start(t,fx);
 const detail=await (await second.request('/api/history/'+id)).json();
 assert.equal(detail.model_output_json.traceability.ltg_coverage.omitted.length,1);
 const word=await second.request('/api/export/docx',{plan:detail.model_output_json,canonical_plan_hash:detail.canonical_plan_hash});
 assert.equal(word.status,200);
 const xml=await (await JSZip.loadAsync(await word.arrayBuffer(),{checkCRC32:true})).file('word/document.xml').async('string');
 assert.ok(xml.includes('LTG seleccionados no integrados (recurso opcional)'));
 assert.equal(fx.calls.length,callsAfterCreate);
 // Non-direct or receipt-less REVISAR rows remain blocked with 409.
 const blockedId=randomUUID();
 fx.runs.set(blockedId,{run_id:blockedId,user_id:row.user_id,input_json:{...row.input_json},request_hash:row.request_hash,status:'REVISAR',engine_version:PLAN_RUN_ENGINE,retrieval_version:PLAN_RUN_PREFLIGHT_VERSION,validator_json:{r5_terminal_outcome:{schema_version:TERMINAL_OUTCOME_VERSION,status:'NEEDS_ADJUSTMENT',reason:'DIRECT_LTG_COVERAGE',stage:'DIRECT_AUTHORING',revision:null,recorded_at:'2026-12-30T05:12:43.046Z'}}});
 assert.equal((await second.request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:blockedId},blockedId)).status,409);
 assert.equal(fx.calls.length,callsAfterCreate);
});
test('directContext enriches LTG prompt projection with clean meaning-preserving catalog fields and no boilerplate, credits or page leaks',()=>{
 const noisyCatalog={
  constraints:{
   grades:[1,2,3],selected_pda_ids:['p1','p2','p3'],requested_sessions:5,minutes_per_session:50,
   original_problem:'Residuos en el patio',original_context:'Primaria rural',
   students_by_grade:{1:5,2:5,3:5},available_resources:['Pizarrón','Cuadernos'],
   supports:[],teacher_explicit_constraints:[],connectivity:'Sin internet',
   reading_profile:'Heterogénea',writing_profile:'Heterogénea',autonomy_profile:'Variable',
  },
  curriculum:{
   pdas:pdas.slice(0,3),
   ltg:[
    {
     project_id:'b1',grade:1,book:'Proyectos Escolares',scenario:'Escolar',name:'Proyecto A',pages:{start:10,end:20},
     related_contents:'Entorno natural. | Entorno natural. | Cuidado de la salud.',
     purpose:'En este proyecto por indagación, con integrantes de tu comunidad, explorarás el entorno escolar. También, describirás hábitos de cuidado. Nombre Apellido Ejemplo, estado de méxico',
     central_product:'Además, junto con tu comunidad de aula, realizarás una Guía escolar de cuidado.',
     verified_pda_links:['p1'],
     verified_activities:[
      {
       activity_id:'a1',activity_order:1,title:'Punto de partida',verification_status:'verified',page_start:10,page_end:12,
       summary:'Momento «Punto de partida» del proyecto «Proyecto A», delimitado conforme a los encabezados y páginas impresas del Libro de Texto Gratuito.',
       organization:'Plenaria; Individual; Plenaria',
       materials:'o Hojas de colores o Una cartulina; Un recipiente de 5 litros; aproximadamente (puede ser una; botella reciclada)',
       guiding_questions:'¿Qué observas en el patio? ¿Cómo se cuida el lugar? | ¿Se puede de “¿Cómo se contamina Entrevista ¿Cómo? | ¿Qué actividad has',
       evidence_or_record:'a) Elabora una tabla con los hallazgos y',
       product_contribution:'Propósito/producto del LTG: Guía escolar',
      },
      {
       activity_id:'a2',activity_order:2,title:'Indagamos',verification_status:'verified',page_start:13,page_end:15,
       summary:'Momento «Indagamos» del proyecto «Proyecto A», verificado en las páginas 13–15 del LTG. En este proyecto por indagación, con integrantes de tu comunidad, explorarás el entorno escolar.',
       organization:'Pequeñas comunidades',
       materials:'Nombre Apellido Ejemplo, ciudad de méxico',
       guiding_questions:'¿Por qué es importante cuidar el espacio?',
       evidence_or_record:'a) Escriban una ficha descriptiva que incluya:',
       product_contribution:'Propósito/producto del LTG: Guía escolar',
      },
     ],
    },
    {
     project_id:'b2',grade:2,book:'Proyectos de Aula',scenario:'Aula',name:'Proyecto B',pages:{start:21,end:30},
     related_contents:'Convivencia escolar.',
     purpose:'Organizarás una campaña para reducir residuos.',
     central_product:'Campaña escolar.',
     verified_pda_links:['p2'],
     verified_activities:[
      {
       activity_id:'b2a1',activity_order:1,title:'Presentamos',verification_status:'verified',page_start:21,page_end:25,
       summary:'En el proyecto “Proyecto B”, analizan la situación inicial y la relacionan con el contexto.',
       organization:'Comunidad, Asamblea',
       materials:'',
       guiding_questions:'',
       evidence_or_record:'Registro en el cuaderno; Cartel o mural',
       product_contribution:'Sitúa la situación inicial.',
      },
     ],
    },
   ],
  },
  methodology:{selected_id:'aprendizaje_servicio',required_operations:['PUNTO_DE_PARTIDA']},
 };
 const ctx=directContext(noisyCatalog,[{project_id:'b1',pda_id:'p1'},{project_id:'b2',pda_id:'p2'}]);
 const [l1,l2]=ctx.prompt.libros;
 const serialized=JSON.stringify(ctx.prompt.libros);
 // Boilerplate, page numbers and leaked author credits are completely removed.
 assert.doesNotMatch(serialized,/delimitado conforme|verificado en las p[aá]ginas|p[aá]ginas?\s+\d+|Nombre Apellido|estado de m[eé]xico|ciudad de m[eé]xico|Prop[oó]sito\/producto del LTG/i);
 assert.ok(directSystem.includes('*_ltg_original'));
 // Project-level clean descriptive fields are preserved without article typos or dropped sentences.
 assert.deepEqual(l1.contenidos_relacionados,['Entorno natural.','Cuidado de la salud.']);
 assert.equal(l1.enfoque_ltg_original,'Explorarás el entorno escolar. También, describirás hábitos de cuidado.');
 assert.equal(l1.producto_ltg_original,'Guía escolar de cuidado.');
 // Activity fields preserve complete units of meaning and fix OCR artifacts.
 assert.equal(l1.actividades[0].ref,'L1A1');
 assert.equal(l1.actividades[0].resumen,undefined);
 assert.deepEqual(l1.actividades[0].organizacion,['Plenaria','Individual']);
 assert.deepEqual(l1.actividades[0].materiales,['Hojas de colores','Una cartulina','Un recipiente de 5 litros aproximadamente (puede ser una botella reciclada)']);
 assert.deepEqual(l1.actividades[0].preguntas,['¿Qué observas en el patio?','¿Cómo se cuida el lugar?']);
 assert.equal(l1.actividades[0].actividad_o_evidencia,'Elabora una tabla con los hallazgos.');
 assert.equal(l1.actividades[1].materiales,undefined);
 assert.equal(l1.actividades[1].actividad_o_evidencia,'Escriban una ficha descriptiva.');
 assert.equal(l2.actividades[0].resumen,'Analizan la situación inicial y la relacionan con el contexto.');
 assert.equal(l2.actividades[0].actividad_o_evidencia,'Registro en el cuaderno; Cartel o mural');
 assert.equal(l2.actividades[0].aporte_ltg_original,'Sitúa la situación inicial.');
 // Official pages stay programmatically bound in refs without leaking into prompt.libros.
 assert.deepEqual(ctx.refs.get('L1A1').project.pages,{start:10,end:20});
 assert.equal(ctx.refs.get('L1A1').activity.page_start,10);
});
test('reconcileTaskRotation and conditional DIRECT_GRADES recovery cover exact, permuted, duplicate, missing, ambiguous, contradictory and idempotent cases',async t=>{
 const {sources}=await buildPipelineSourcesFromProductionRequest(input,{curriculumLookup:createSupabaseCurriculumLookup({url:lab,authorization:jwt,publishableKey:pub,fetchImpl:async u=>ok(catalog[new URL(u).pathname.split('/').at(-1)]||[])})});
 const context=directContext(sources,input.ltg);

 // 1. Correctly assigned rotations -> zero adjustments (V2 backward compatibility).
 const exact=responseV2();
 const exactPlan=assembleDirect(context,randomUUID(),exact);
 assert.equal(exactPlan.traceability.rotation_adjustments,undefined);

 // 2. Permuted task.rotacion (matching real run c4a34e2e S1: R1=[1,2], R2=[3,4], R3=[5,6], tasks shifted).
 const permuted=responseV2();
 const s1=permuted.sesiones[0];
 s1.tareas.forEach(task=>{task.rotacion=task.grado<=2?3:task.grado<=4?1:2;});
 const beforeRaw=JSON.stringify(permuted);
 const reconciled=assembleDirect(context,randomUUID(),permuted);
 assert.equal(JSON.stringify(permuted),beforeRaw);
 assert.equal(reconciled.traceability.rotation_adjustments.length,6);
 assert.equal(reconciled.traceability.rotation_adjustments[0].session,1);
 assert.equal(reconciled.traceability.rotation_adjustments[0].grade,1);
 assert.equal(reconciled.traceability.rotation_adjustments[0].original_rotation,3);
 assert.equal(reconciled.traceability.rotation_adjustments[0].resolved_rotation,1);
 assert.equal(reconciled.traceability.rotation_adjustments[0].reason,'UNIQUE_DIRECT_ROTATION_RECONCILIATION');
 assert.equal(reconciled.teacher_presentation.sessions[0].activity_blocks[0].direct_tasks.map(x=>x.grade).join(','),'1,2');
 assert.match(reconciled.teacher_presentation.direct.observations.join(' '),/conciliados determinísticamente/);
 assert.equal(hasVerifiedRotationReconciliation(reconciled),true);
 assert.equal(hasVerifiedRotationReconciliation(exactPlan),false);

 // 3. Duplicate grades in tareas or rotaciones[].directa -> blocked with DIRECT_GRADES.
 const dupTask=responseV2();dupTask.sesiones[0].tareas[5].grado=1;
 assert.throws(()=>assembleDirect(context,randomUUID(),dupTask),{code:'DIRECT_GRADES'});
 const dupDirecta=responseV2();dupDirecta.sesiones[0].rotaciones[0].directa=[1,1];
 assert.throws(()=>assembleDirect(context,randomUUID(),dupDirecta),{code:'DIRECT_GRADES'});

 // 4. Missing grade in tareas or absent from all rotaciones[].directa -> blocked with DIRECT_GRADES.
 const missingTask=responseV2();missingTask.sesiones[0].tareas.pop();
 assert.throws(()=>assembleDirect(context,randomUUID(),missingTask),{code:'DIRECT_GRADES'});
 const missingDirecta=responseV2();missingDirecta.sesiones[0].rotaciones[2].directa=[5];
 assert.throws(()=>assembleDirect(context,randomUUID(),missingDirecta),{code:'DIRECT_GRADES'});

 // 5. Ambiguous grade (present in 2 rotations with invalid task.rotacion) -> blocked with DIRECT_GRADES.
 const ambiguous=responseV2();
 ambiguous.sesiones[0].rotaciones[1].directa=[1,3,4];
 ambiguous.sesiones[0].tareas[0].rotacion=3;
 assert.throws(()=>reconcileTaskRotation(ambiguous.sesiones[0],ambiguous.sesiones[0].tareas[0],1),{code:'DIRECT_GRADES'});

 // 6. Genuine contradiction between docente narrative and directa[] -> blocked with DIRECT_GRADES.
 const contradicted=responseV2();
 contradicted.sesiones[0].rotaciones[2].docente='Trabajar con 1.º grado la clasificación inicial.';
 contradicted.sesiones[0].rotaciones[0].docente='Trabajo en mesa sin mencionar el grado.';
 contradicted.sesiones[0].tareas[0].rotacion=3;
 assert.throws(()=>reconcileTaskRotation(contradicted.sesiones[0],contradicted.sesiones[0].tareas[0],1),{code:'DIRECT_GRADES'});

 // 7. Conditional recovery in contract + idempotent RESUME with 0 new Gemini calls.
 const fx=fixture(),id=randomUUID(),srv=await start(t,fx);
 fx.answer=permuted;
 const first=await srv.request('/api/gemini-plan',input,id);
 assert.equal(first.status,200);
 const callsAfter=fx.calls.length;
 assert.equal(callsAfter,1);
 const row=fx.runs.get(id);
 row.status='REVISAR';
 row.validator_json={r5_terminal_outcome:{schema_version:TERMINAL_OUTCOME_VERSION,status:'NEEDS_ADJUSTMENT',reason:'DIRECT_GRADES',stage:'DIRECT_AUTHORING',revision:null,recorded_at:'2026-12-30T08:02:15.691Z'}};
 // Without verified rotation_adjustments snapshot, DIRECT_GRADES is NOT recoverable at snapshot contract layer.
 assert.equal(isRecoverableDirectRevisarRow(row),false);
 assert.equal(isRecoverableDirectRevisarRow(row,exactPlan),false);
 assert.equal(isRecoverableDirectRevisarRow(row,reconciled),true);
 // Idempotent RESUME succeeds with 0 extra Gemini calls and preserves audit history.
 const resumed1=await (await srv.request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id)).json();
 assert.equal(resumed1.status,'READY_FOR_TEACHER');
 assert.equal(resumed1.snapshot_persistence?.status,'PERSISTED');
 assert.equal(row.status,'APROBADO');
 assert.equal(row.validator_json.final_output_snapshot_meta.pedagogical_approval,false);
 assert.equal(row.validator_json.direct_recovery.recovered_from_reason,'DIRECT_GRADES');
 assert.equal(row.validator_json.r5_terminal_outcome_history[0].reason,'DIRECT_GRADES');
 const resumed2=await (await srv.request('/api/v0125/unified-plan',{plan_run_mode:'RESUME',run_id:id},id)).json();
 assert.equal(resumed2.canonical_plan_hash,resumed1.canonical_plan_hash);
 assert.equal(fx.calls.length,callsAfter);
});
