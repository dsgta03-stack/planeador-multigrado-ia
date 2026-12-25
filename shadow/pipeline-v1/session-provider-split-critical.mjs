import {WORKED_APPLICABILITY_INSTRUCTION} from './worked-applicability.mjs';
import {createDurableReadRecovery} from '../project-blueprint-v1/durable-read-recovery.mjs';
import {traceWorkedInputs,traceWorkedResults} from './worked-critical-trace.mjs';
import {randomUUID} from 'node:crypto';
import {reserveProviderOperation,durableOperationFetch} from './provider-operations.mjs';
import {hash as hashResult} from '../project-blueprint-v1/contracts.mjs';
import {createSessionGraphDrivers,SESSION_PROVIDER_MODEL,SESSION_PROVIDER_VERSION,SHADOW_PROMPT_VERSION} from './session-provider.mjs';
import {criticalAuditResponseShape} from './critical-audit.mjs';
import {runWorkedV2} from '../worked-witness-v2/prototype.mjs';
import {PLANNED_WORKED_EVIDENCE_INSTRUCTION} from '../session-graph-v1/authoring.mjs';

export const SESSION_CRITICAL_REVIEW_MODE='SPLIT_LITERAL_V1';

const GROUPS=Object.freeze([
 {focus:'WORKED',claim_key:'worked',result_key:'worked_audits'},
 {focus:'METHODOLOGY',claim_key:'methodology_links',result_key:'methodology_link_audits'},
 {focus:'FUNCTIONAL',claim_key:'functional_links',result_key:'functional_link_audits'}
]);

const FOCUS_INSTRUCTIONS=Object.freeze({
 WORKED: `Audita SOLO los claims WORKED recibidos. ${WORKED_APPLICABILITY_INSTRUCTION} ${PLANNED_WORKED_EVIDENCE_INSTRUCTION} En component_checks separa cláusulas sustantivas que pueden incumplirse independientemente. No uses una cita parcial para dar por cumplido todo el PDA. Sólo si lo exige el PDA, comprueba salud además de ambiente y la práctica planificada en cada ámbito además de acuerdos o prototipos. Marca FAIL por el componente ausente; no inventes componentes ni heredes acciones de otra actividad. No evalúes operaciones metodológicas ni requisitos funcionales.`,
 METHODOLOGY:'Audita SOLO los claims METHODOLOGY recibidos. IGNORA por completo PDA, estados WORKED/DEVELOPING y requisitos funcionales. Evalúa exclusivamente claim.semantics.required contra claim.semantics.not_enough usando la acción local de la actividad. COMPRENSION_Y_PRODUCCION es PASS cuando la misma actividad procesa o comprende información Y produce, construye o transforma un componente concreto; no exijas explicar+proponer ni ningún otro componente de un PDA salvo que aparezca literalmente en claim.semantics.required. DIFUSION requiere comunicación real a audiencia; RECONOCIMIENTO requiere reconocimiento o revisión observable; cada operación se juzga sólo por su propio contrato semántico. Para una fila PASS, exact_quote DEBE ser una subcadena literal y contigua tomada exclusivamente de claim.common_student_action o claim.grade_actions[].student_action. Nunca uses claim.output, claim.evidence, título, producto o evidencia como exact_quote metodológico.',
 FUNCTIONAL:'Audita SOLO los claims FUNCTIONAL recibidos. IGNORA PDA, estados WORKED/DEVELOPING y etiquetas metodológicas. Evalúa únicamente si la misma actividad ejecuta el requirement_id y produce evidencia local pertinente en una etapa autorizada. at_least_two_viable_spaces_or_audiences exige uso real de dos espacios o audiencias; circulation_evidence exige circulación ya realizada y registrada; movement exige desplazamiento; relocation_or_reinstallation reinstalación; mediation interacción explicativa; mounting montaje físico; piece_explanation explicación real de piezas. Para una fila PASS, action_quote DEBE ser una subcadena literal y contigua tomada exclusivamente de claim.common_student_action o claim.grade_actions[].student_action. evidence_quote DEBE ser una subcadena literal y contigua tomada de claim.output, claim.evidence o claim.grade_actions[].evidence. Nunca copies output o evidence dentro de action_quote.'
});

const sleepDefault=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const providerError=(payload,status)=>{
 const e=Error(payload?.provider_message||payload?.message||payload?.code||`SESSION_PROVIDER_HTTP_${status}`);
 e.code=payload?.code||'SESSION_PROVIDER_ERROR';
 e.provider_status=payload?.provider_status||status;
 e.provider_error_status=payload?.provider_error_status||null;
 return e;
};
const outputFromPayload=payload=>{
 if(!payload||typeof payload!=='object'||!payload.output||typeof payload.output!=='object')throw providerError(payload,200);
 return payload.output;
};
const literalValues=values=>[...new Set(values.filter(value=>typeof value==='string'&&value.trim().length>0))];

// References are local to this exact owner row. The model still decides
// whether the performance is sufficient; an address never implies a PASS.
export function workedReferenceTable(claims){
 const table=new Map();
 const key=c=>JSON.stringify([c.activity_id,c.grade,c.pda_id]);
 const rows=claims.map((claim,i)=>{
  const refs={};
  for(const [prefix,field] of [['A','student_action'],['E','evidence']]){
   const text=claim[field];
   if(typeof text!=='string')continue;
   // Separate contiguous sentences, keeping accents and original punctuation.
   for(const [j,part] of text.split(/(?<=[.;!?])(?=\s)/u).entries()){
    if(part.trim())refs[prefix+(i+1)+'.'+(j+1)]=part;
   }
  }
  const k=key(claim);
  if(table.has(k))throw Error('SESSION_WORKED_OWNER_DUPLICATE');
  table.set(k,refs);
  const {student_action,evidence,...rest}=claim;
  return {...rest,literal_sources:refs};
 });
 return {rows,resolve(audits){
  return audits.map(row=>{
   if(!row||!Array.isArray(row.component_checks))return row;
   const refs=table.get(key(row));
   const literal=(value,prefix)=>{
    if(typeof value!=='string'||!/^\s*[AE]\d+\.\d+\s*$/u.test(value))return value;
    if(!value.startsWith(prefix)||!refs||!Object.hasOwn(refs,value))return null;
    return refs[value];
   };
   return {...row,component_checks:row.component_checks.map(c=>{
    if(!c)return c;
    const action=literal(c.exact_quote,'A'),evidence=literal(c.evidence_quote,'E');
    return {...c,exact_quote:evidence===null?null:action,...(Object.hasOwn(c,'evidence_quote')?{evidence_quote:evidence}:{})};
   })};
  });
 }};
}
const MAX_FUNCTIONAL_QUOTE_ENUM_CHARS=400;
const functionalAuditShape=claims=>{
 const shape=structuredClone(criticalAuditResponseShape.properties.functional_link_audits);
 const items=shape.items;
 const actionQuotes=literalValues(claims.flatMap(claim=>[
  claim.common_student_action,
  ...(claim.grade_actions||[]).map(row=>row.student_action)
 ]));
 const evidenceQuotes=literalValues(claims.flatMap(claim=>[
  claim.output,
  claim.evidence,
  ...(claim.grade_actions||[]).map(row=>row.evidence)
 ]));
 items.properties.requirement_id.enum=literalValues(claims.map(claim=>claim.requirement_id));
 items.properties.activity_id.enum=literalValues(claims.map(claim=>claim.activity_id));
 items.properties.status.enum=['PASS','FAIL'];
 const totalChars=[...actionQuotes,...evidenceQuotes].reduce((sum,value)=>sum+value.length,0);
 if(totalChars<=MAX_FUNCTIONAL_QUOTE_ENUM_CHARS){
  items.properties.action_quote.enum=['',...actionQuotes];
  items.properties.evidence_quote.enum=['',...evidenceQuotes];
 }
 return shape;
};

const partialShape=(resultKey,claims)=>({
 type:'object',
 properties:{
  input_hash:{type:'string'},
  [resultKey]:resultKey==='functional_link_audits'
   ?functionalAuditShape(claims)
   :structuredClone(criticalAuditResponseShape.properties[resultKey])
 },
 required:['input_hash',resultKey]
});
function assertSplitConfig({endpoint,token,identity,model}){
 if(typeof endpoint!=='string'||!endpoint.startsWith('https://'))throw Error('SESSION_PROVIDER_SHADOW_ENDPOINT_REQUIRED');
 if(typeof token!=='string'||token.length<40)throw Error('SESSION_PROVIDER_SHADOW_TOKEN_REQUIRED');
 if(typeof identity!=='string'||!identity)throw Error('SESSION_PROVIDER_SHADOW_IDENTITY_REQUIRED');
 if(model!==SESSION_PROVIDER_MODEL)throw Error('SESSION_PROVIDER_MODEL_LOCKED');
}

export function createSplitCriticalReview({endpoint,token,identity='multiplan-blueprint-shadow-test-v1',model=SESSION_PROVIDER_MODEL,durableEvidence=true,pollIntervalMs=3000,maxPolls=90,minIntervalMs=8200,combineOperationalReview=false,fetchImpl=fetch,sleep=sleepDefault}={}){
 assertSplitConfig({endpoint,token,identity,model});
 fetchImpl=durableOperationFetch(fetchImpl);
 let logicalCalls=0,lastStart=0;

 async function callGroup(group,{input,request,v2=null,recovery=null}){
  if(recovery&&!durableEvidence)throw Error('LOCAL_RECOVERY_DURABLE_IDS_REQUIRED');
  const previous=recovery?.getFamily(group.focus,request.input_hash);
  if(previous?.status==='COMPLETED')return previous.result;
  const recoverOnly=previous&&['PENDING','ACCEPTED'].includes(previous.status);
  const delay=lastStart+minIntervalMs-Date.now();
  if(delay>0)await sleep(delay);
  lastStart=Date.now();
  logicalCalls++;
  let request_id=recoverOnly?previous.request_id:durableEvidence?`sessiongraph-review-${group.focus.toLowerCase()}-${randomUUID()}`:null;
  const record=(status,extra={})=>recovery?.record(group.focus,{input_hash:request.input_hash,request_id,status,...extra});
  const claims=request?.claims?.[group.claim_key];
  if(!Array.isArray(claims))throw Error(`SESSION_CRITICAL_${group.focus}_CLAIMS_REQUIRED`);
  const responseSchema=v2?v2.output_schema:partialShape(group.result_key,claims);
  if(group.paired){
   responseSchema.properties[group.paired.result_key]=functionalAuditShape(request.claims[group.paired.claim_key]);
   responseSchema.required.push(group.paired.result_key);
  }
  if(!v2&&group.focus==='WORKED'&&claims.some(claim=>claim.obligations)){
   const components=responseSchema.properties.worked_audits.items.properties.component_checks.items;
   components.required.push('component_id','evidence_quote');
  }
  const body={
   task:'REVIEW',
   prompt_version:SHADOW_PROMPT_VERSION,
   model,
   system:'Eres un auditor semántico literal y adversarial de una PLANEACIÓN didáctica. Evalúa las operaciones futuras descritas y su evidencia prevista, no certifiques clases ya impartidas ni exijas trabajos históricos de alumnos. Ejecución real significa que la operación queda concretamente planificada, no sólo anunciada como intención. Evalúa cada familia indicada con sus propios criterios. No repares, no infieras acciones ausentes, no compenses un vínculo falso con otra actividad y no parafrasees evidencia.',
   prompt:{
    provider_version:SESSION_PROVIDER_VERSION,
    audit_version:request.audit_version,
    input_hash:request.input_hash,
    instruction:group.focus==='WORKED'&&claims.some(claim=>claim.obligations)
     ?FOCUS_INSTRUCTIONS.WORKED+' Para cada obligación usa su component_id exacto. Devuelve exactamente una fila por obligación y cita en exact_quote la acción y en evidence_quote el registro del mismo grado. Un componente sin evidencia debe ser FAIL.'
     :FOCUS_INSTRUCTIONS[group.focus],
    ...(group.paired?{instruction:FOCUS_INSTRUCTIONS.METHODOLOGY.replace(/Audita SOLO.*?Evalúa exclusivamente/u,'Para METHODOLOGY evalúa exclusivamente')+' '+FOCUS_INSTRUCTIONS.FUNCTIONAL.replace(/Audita SOLO.*?Evalúa únicamente/u,'Para FUNCTIONAL evalúa únicamente')}:{}),
    review_focus:group.focus,
    quote_policy:'Para cada PASS copia una cita CORTA, CONTIGUA y EXACTA de los campos del claim recibido. No resumas, no normalices, no unas fragmentos y no uses puntos suspensivos. Si no existe una cita literal que demuestre el claim, marca FAIL; nunca fabriques una cita aproximada.',
    claims:{[group.claim_key]:claims,...(group.paired?{[group.paired.claim_key]:request.claims[group.paired.claim_key]}:{})},
    output_contract:{input_hash:'repeat exact input_hash',...(group.paired?{functional_link_audits:request.output_contract?.functional_link_audits||'exactly one row per FUNCTIONAL claim'}:{}),[group.result_key]:request.output_contract?.[group.result_key]||`exactly one row per ${group.focus} claim`}
   },
   input:{constraints:input.constraints,curriculum:input.curriculum,methodology:input.methodology,blueprint:input.blueprint,graph:input.graph},
   response_schema:responseSchema,
   input_hash:request.input_hash,
   ...(request_id?{request_id}:{})
  };
  const addresses=!v2&&group.focus==='WORKED'&&claims.some(c=>c.obligations)?workedReferenceTable(claims):null;
  if(addresses){
   body.prompt.claims={worked:addresses.rows};
   body.prompt.quote_policy='En literal_sources, A identifica el texto exacto de student_action y E el de evidence. Para cada componente usa en exact_quote y evidence_quote el ID de una oración que lo demuestre dentro de ESA fila. Si no basta, devuelve FAIL. No cites otros grados ni afirmes lo que no dice la oración.';
  }
  if(v2){const {output_schema,...prompt}=v2;body.prompt=prompt;}
  request_id=await reserveProviderOperation(request_id,body,group.focus,SESSION_PROVIDER_VERSION);
  if(request_id)body.request_id=request_id;
  if(group.focus==='WORKED')traceWorkedInputs({claims,input,request_id,input_hash:request.input_hash,token});
  if(!recoverOnly)await record('PENDING'); // Persist identity BEFORE any remote execution.
  if(recovery)await recovery.guard();
  const response=recoverOnly?{status:202}:await fetchImpl(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,'x-shadow-identity':identity},body:JSON.stringify(body),signal:AbortSignal.timeout(210000)});
  let payload=recoverOnly?{request_id}:await response.json();
  if(response.status===202&&request_id){
   if(payload?.request_id!==request_id)throw Error('SESSION_PROVIDER_DURABLE_REQUEST_ID_MISMATCH');
   if(!recoverOnly)await record('ACCEPTED');
   let saved=null;
   const recoverRead=createDurableReadRecovery({maxPolls,intervalMs:pollIntervalMs,timeoutMs:20000});
   for(let i=0;i<maxPolls;i++){
    await sleep(pollIntervalMs);
    let pollHttpStatus=null;
    try{
    if(recovery)await recovery.guard();
    const poll=await fetchImpl(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,'x-shadow-identity':identity},body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'}),signal:AbortSignal.timeout(20000)});
    pollHttpStatus=poll.status;
    if(poll.status===202)continue;
    if(!poll.ok)throw providerError(await poll.json().catch(()=>({code:'SESSION_PROVIDER_POLL_FAILED'})),poll.status);
    saved=await poll.json();
    break;
    }catch(error){if((pollHttpStatus===null||(pollHttpStatus>=200&&pollHttpStatus<300))&&recoverRead(error,i))continue;throw error;}
   }
   if(!saved)throw Error('SESSION_PROVIDER_DURABLE_RESULT_PENDING');
   if(!(saved.http_status>=200&&saved.http_status<300)){
    await record('FAILED',{durable_http_status:saved.http_status,provider_status:Number.isInteger(saved.body?.provider_status)?saved.body.provider_status:null});
    throw providerError(saved.body,saved.http_status);
   }
   payload=saved.body;
  }else if(!response.ok){await record('FAILED',{http_status:response.status,provider_status:Number.isInteger(payload?.provider_status)?payload.provider_status:response.status});throw providerError(payload,response.status);}
  const output=outputFromPayload(payload);
  if(output.input_hash!==request.input_hash)throw Error(`SESSION_CRITICAL_${group.focus}_INPUT_HASH_MISMATCH`);
  if(!Array.isArray(output[group.result_key]))throw Error(`SESSION_CRITICAL_${group.focus}_ROWS_REQUIRED`);
  if(group.paired&&!Array.isArray(output[group.paired.result_key]))throw Error('SESSION_CRITICAL_FUNCTIONAL_ROWS_REQUIRED');
  if(group.focus==='WORKED')traceWorkedResults({claims,rows:output[group.result_key],request_id,input_hash:request.input_hash,token});
  const result={
   rows:addresses?addresses.resolve(output[group.result_key]):output[group.result_key],
   ...(group.paired?{functionalRows:output[group.paired.result_key]}:{}),
   provider:{focus:group.focus,request_id,model,finish_reason:payload.finish_reason||null,usage:payload.usage||payload.usageMetadata||null}
  };
  await record('COMPLETED',{result,result_hash:hashResult(result)});
  return result;
 }

 const sessionCriticalReview=async({input,request,recovery=null})=>{
  if(!request||typeof request.input_hash!=='string'||!request.input_hash)throw Error('SESSION_CRITICAL_REQUEST_HASH_REQUIRED');
  const combined=combineOperationalReview===true&&!durableEvidence&&!recovery&&
   Array.isArray(request.claims?.methodology_links)&&Array.isArray(request.claims?.functional_links)&&
   request.claims.methodology_links.length+request.claims.functional_links.length<=24;
  const groups=combined?[GROUPS[0],{...GROUPS[1],focus:'METHODOLOGY_FUNCTIONAL',paired:GROUPS[2]}]:GROUPS;
  const parts=[];
  for(const group of groups)parts.push(await callGroup(group,{input,request,recovery}));
  const audit={
   input_hash:request.input_hash,
   worked_audits:parts[0].rows,
   methodology_link_audits:parts[1].rows,
   functional_link_audits:combined?parts[1].functionalRows:parts[2].rows
  };
  return {audit,provider:{mode:SESSION_CRITICAL_REVIEW_MODE,model,requests:parts.map(x=>x.provider)}};
 };
 const workedV2Review=async({input,request})=>{
  const calls=[];
  const result=await runWorkedV2({input,claims:request.claims.worked,invoke:async envelope=>{
   const group={focus:`WORKED-V2-${envelope.phase}`,claim_key:'worked',result_key:'worked_v2_results'};
   const result=await callGroup(group,{input,request:{...request,input_hash:envelope.input_hash},v2:envelope});
   calls.push(result.provider);return result.rows;
  }});
  return {...result,provider_requests:calls};
 };
 Object.defineProperty(sessionCriticalReview,'localRecoveryVersion',{value:'LOCAL_REVIEW_RECOVERY_V1'});
 return Object.freeze({sessionCriticalReview,workedV2Review,diagnostics:()=>({mode:SESSION_CRITICAL_REVIEW_MODE,model,logical_calls:logicalCalls,durable_evidence:durableEvidence,min_interval_ms:minIntervalMs})});
}

export function createSessionGraphDriversSplitCritical(options={}){
 const base=createSessionGraphDrivers(options);
 const critical=createSplitCriticalReview(options);
 return Object.freeze({
  sessionAuthor:base.sessionAuthor,
  sessionRepair:base.sessionRepair,
  sessionReview:base.sessionReview,
  sessionCriticalReview:critical.sessionCriticalReview,
  workedV2Review:critical.workedV2Review,
  diagnostics:()=>({
   ...base.diagnostics(),
   critical_review:critical.diagnostics(),
   logical_calls_total:base.diagnostics().logical_calls+critical.diagnostics().logical_calls
  })
 });
}
