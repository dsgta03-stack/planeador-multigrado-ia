// Legacy receipt experiment plus the versioned experimental PLANNED_LEARNING
// engine below. The planning engine is invoked only behind the opt-in flag.
import {hash,deepFreeze} from '../project-blueprint-v1/contracts.mjs';

export const VERSION='WORKED_WITNESS_V2';
const text=x=>typeof x==='string'&&x.trim().length>0;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const unique=xs=>new Set(xs).size===xs.length;
const equalIds=(a,b)=>a.length===b.length&&unique(a)&&unique(b)&&a.every(x=>b.includes(x));
const spanValid=(span,source)=>!!span&&typeof source==='string'&&
 Number.isInteger(span.start)&&Number.isInteger(span.end)&&span.start>=0&&span.end>span.start&&
 span.end<=source.length&&text(span.quote)&&source.slice(span.start,span.end)===span.quote;

export function literalSpan(source,quote){
 if(!text(source)||!text(quote))throw Error('INVALID_LITERAL_SPAN');
 const start=source.indexOf(quote);
 if(start<0||source.indexOf(quote,start+1)>=0)throw Error('MISSING_OR_AMBIGUOUS_LITERAL_SPAN');
 return {start,end:start+quote.length,quote};
}

// Callers choose annotations; this function does NOT discover curricular semantics.
// IDs are internal fragment references, not new curriculum IDs.
export function proposeComponents(official_pda_text,fragments){
 if(!text(official_pda_text)||!Array.isArray(fragments)||!fragments.length)throw Error('INVALID_PROPOSED_COMPONENTS');
 const components=fragments.map((quote,index)=>({component_id:`fragment_${index+1}`,span:literalSpan(official_pda_text,quote)}));
 if(!unique(components.map(c=>`${c.span.start}:${c.span.end}`)))throw Error('DUPLICATED_FRAGMENT');
 return deepFreeze({version:VERSION,authority:'PROPOSED_NOT_CANONICAL',official_pda_text,
  official_text_hash:hash(official_pda_text),components});
}

// Receipts are untrusted data. Only an OUT-OF-BAND verifier supplied by a trusted
// caller may authenticate them. No default verifier, credentials or remote calls.
// Signature/authentication verification is necessary, not proof of infallibility.
function authenticated(report,expectedHash,kind,producer,verifyReceipt){
 if(!report||report.version!==VERSION||report.kind!==kind||report.payload_hash!==expectedHash||
  !text(report.evaluator_id)||report.evaluator_id===producer||!text(report.evaluator_version)||
  !text(report.policy_version)||typeof verifyReceipt!=='function')return false;
 try{return verifyReceipt({report:structuredClone(report),expectedHash,kind})===true;}
 catch{return false;}
}

export function witnessPayloadHash(record){return hash(record);}
export function inventoryPayloadHash(record){return hash({version:VERSION,inventory:record.inventory,binding:record.binding});}

export function evaluateWitnesses(record,{inventoryAssessment=null,semanticAssessment=null,verifyReceipt=null}={}){
 const result={version:VERSION,status:'NOT_EVALUABLE',production_approval:false,
  VALID_QUOTE:false,COMPONENT_COVERED:false,SEMANTICALLY_SUFFICIENT:null,
  inventory_reviewed:false,component_results:[],reasons:[]};
 const finish=reason=>deepFreeze({...result,reasons:[...result.reasons,reason]});
 try{
  if(!record||record.version!==VERSION||!['HISTORICAL_LOG','SYNTHETIC_CONTRACT_ONLY'].includes(record.origin)||
   !text(record.producer_id)||!record.claim||!text(record.claim.official_pda)||
   !text(record.claim.student_action)||!text(record.claim.pda_id))return finish('INVALID_RECORD');
  const {inventory,claim,binding,witnesses}=record;
  if(!inventory||inventory.version!==VERSION||inventory.authority!=='PROPOSED_NOT_CANONICAL'||
   inventory.official_pda_text!==claim.official_pda||inventory.official_text_hash!==hash(claim.official_pda)||
   !Array.isArray(inventory.components)||!inventory.components.length||inventory.components.length>100||
   !inventory.components.every(c=>text(c.component_id)&&spanValid(c.span,claim.official_pda))||
   !unique(inventory.components.map(c=>c.component_id))||
   !unique(inventory.components.map(c=>`${c.span.start}:${c.span.end}`)))return finish('INVALID_INVENTORY');
  if(!binding||!['graph_hash','critical_input_hash','claim_hash','source_hash','blueprint_hash'].every(k=>digest(binding[k]))||
   binding.claim_hash!==hash(claim)||!text(binding.blueprint_id)||!text(binding.curriculum_version)||
   !text(binding.audit_version)||!text(binding.producer_version))return finish('INCOMPLETE_SOURCE_BINDING');
  if(!Array.isArray(witnesses)||witnesses.length>100)return finish('INVALID_WITNESSES');
  const componentIds=inventory.components.map(c=>c.component_id);
  result.COMPONENT_COVERED=equalIds(componentIds,witnesses.map(w=>w?.component_id));
  for(const component of inventory.components){
   const rows=witnesses.filter(w=>w?.component_id===component.component_id),w=rows[0];
   const actionValid=rows.length===1&&w?.action?.field==='student_action'&&
    spanValid(w.action,claim.student_action)&&w.action.source_hash===hash(claim.student_action)&&
    w.concrete_action===w.action.quote;
   const evidenceValid=rows.length===1&&['evidence','activity_evidence'].includes(w?.evidence?.field)&&
    spanValid(w.evidence,claim[w.evidence.field])&&w.evidence.source_hash===hash(claim[w.evidence.field]);
   result.component_results.push({component_id:component.component_id,VALID_QUOTE:!!(actionValid&&evidenceValid),
    COMPONENT_COVERED:rows.length===1,SEMANTICALLY_SUFFICIENT:null});
  }
  result.VALID_QUOTE=result.COMPONENT_COVERED&&result.component_results.every(c=>c.VALID_QUOTE);
  if(!result.COMPONENT_COVERED)return finish('MISSING_DUPLICATE_OR_FOREIGN_COMPONENT');
  if(!result.VALID_QUOTE)return finish('INVALID_ACTION_OR_OBSERVABLE_EVIDENCE_QUOTE');
  // An inventory receipt must adjudicate completeness AND interpretation of
  // mandatory/alternative/conditional relationships in the FULL official text.
  if(!authenticated(inventoryAssessment,inventoryPayloadHash(record),'INVENTORY',record.producer_id,verifyReceipt)||
   inventoryAssessment.complete!==true||inventoryAssessment.relationships_reviewed!==true)return finish('INVENTORY_NOT_INDEPENDENTLY_REVIEWED');
  result.inventory_reviewed=true;
  if(!authenticated(semanticAssessment,witnessPayloadHash(record),'SEMANTIC',record.producer_id,verifyReceipt))return finish('SEMANTIC_EVALUATION_UNAVAILABLE_OR_UNTRUSTED');
  const checks=semanticAssessment.component_checks;
  if(!Array.isArray(checks)||!equalIds(componentIds,checks.map(c=>c?.component_id))||
   !checks.every(c=>['SUFFICIENT','INSUFFICIENT','UNKNOWN','CONTRADICTORY'].includes(c.verdict)))return finish('SEMANTIC_EVALUATION_INCOMPLETE');
  if(checks.some(c=>c.verdict==='CONTRADICTORY'))return finish('CONTRADICTORY_SEMANTIC_EVALUATION');
  if(record.origin==='SYNTHETIC_CONTRACT_ONLY')return finish('SYNTHETIC_CONTRACT_CHECK_ONLY');
  result.component_results=result.component_results.map(c=>({...c,SEMANTICALLY_SUFFICIENT:
   checks.find(x=>x.component_id===c.component_id).verdict==='SUFFICIENT'?true:
   checks.find(x=>x.component_id===c.component_id).verdict==='INSUFFICIENT'?false:null}));
  if(checks.some(c=>c.verdict==='INSUFFICIENT')){
   result.status='FAIL';result.SEMANTICALLY_SUFFICIENT=false;return finish('INDEPENDENT_ASSESSMENT_INSUFFICIENT');
  }
  if(checks.some(c=>c.verdict==='UNKNOWN'))return finish('SEMANTIC_EVALUATION_UNKNOWN');
  result.status='SUFFICIENT_BY_EXTERNAL_ASSESSMENT';result.SEMANTICALLY_SUFFICIENT=true;
  return finish('EXTERNAL_ASSESSMENT_NOT_PROOF_OF_INFALLIBILITY');
 }catch{return finish('INVALID_OR_UNREADABLE_CONTRACT');}
}

// Executable experimental planning engine. The original receipt experiment above
// remains available for offline compatibility; no pilot PDA registry is consulted.
const scalar=type=>({type});
const object=properties=>({type:'object',properties,required:Object.keys(properties)});
const array=items=>({type:'array',items});
const spanShape=object({start:scalar('integer'),end:scalar('integer'),quote:scalar('string')});
const componentShape=object({component_id:scalar('string'),spans:array(spanShape),
 relationship:{type:'string',enum:['REQUIRED','CONDITIONAL','ALTERNATIVE']},relationship_group:scalar('string'),condition_quote:scalar('string')});
const inventoryShape=object({pda_id:scalar('string'),components:array(componentShape)});
const checkShape=object({component_id:scalar('string'),verdict:{type:'string',enum:['SUFFICIENT','INSUFFICIENT','UNKNOWN','CONTRADICTORY','NOT_APPLICABLE']},
 action_quote:scalar('string'),evidence_quote:scalar('string'),evidence_field:{type:'string',enum:['evidence','activity_evidence']},
 planned_operation:scalar('string'),learning_evidence:scalar('string'),
 operation_is_concrete:scalar('boolean'),evidence_is_evaluable:scalar('boolean'),scope_satisfied:scalar('boolean'),not_generic_declaration:scalar('boolean'),reason:scalar('string')});
const assessmentShape=object({pda_id:scalar('string'),activity_id:scalar('string'),session_number:scalar('integer'),grade:scalar('integer'),
 inventory_complete:scalar('boolean'),relationships_preserved:scalar('boolean'),
 checks:array(checkShape)});
const claimKey=c=>`${c.pda_id}|${c.session_number}|${c.activity_id}|${c.grade}`;
const planningInstruction='Evalúa el DISEÑO de actividades futuras, no certifiques aprendizajes realizados. Exige operaciones concretas del alumnado y evidencias PREVISTAS pertinentes y evaluables. No exijas clase impartida, trabajos históricos, fotografías, recibos privados ni ahorro ya medido. No concedas suficiencia por repetir el PDA, mencionar palabras o declarar cumplimiento. Conserva alternativas, condiciones y conjunciones; no añadas exigencias. Distingue procedencia literal, cobertura y suficiencia semántica. UNKNOWN o CONTRADICTORY nunca aprueban.';
export const WORKED_V2_PLANNING_VERSION='WORKED_WITNESS_V2_PLANNING_1';

/** invoke is an injected structured REVIEW transport, NOT an author/generator. */
export async function runWorkedV2({input,claims,invoke}){
 const out={version:WORKED_V2_PLANNING_VERSION,status:'NOT_EVALUABLE',purpose:'PLANNED_LEARNING',
  input_hash:null,inventory_hash:null,diagnostics:[],limitations:['Semantic judgments are fallible; literal coverage is not semantic sufficiency.']};
 const finish=(status,reason)=>deepFreeze({...out,status,reason,diagnostics:out.diagnostics.length?out.diagnostics:
  status!=='PASS'&&Array.isArray(claims)?claims.map(c=>({...claimIdentity(c),component_id:null,status,reason})):[]});
 try{
  const ids=input?.constraints?.selected_pda_ids,grades=input?.constraints?.grades;
  if(!Array.isArray(ids)||!unique(ids)||!Array.isArray(grades)||!Array.isArray(claims))return finish('NOT_EVALUABLE','INVALID_SELECTED_PDA_CONTRACT');
  const pdas=ids.map(id=>{
   const rows=(input.curriculum?.pdas||[]).filter(p=>p.pda_id===id);
   return rows.length===1?rows[0]:null;
  });
  if(pdas.some(p=>!p||!grades.includes(p.grade)||!text(p.pda_official)||String(p.verification_status).toLowerCase()!=='verificado'))return finish('NOT_EVALUABLE','UNVERIFIED_OR_FOREIGN_OFFICIAL_PDA');
  if(!unique(claims.map(claimKey))||claims.some(c=>!pdas.some(p=>p.pda_id===c.pda_id&&p.grade===c.grade&&p.pda_official===c.official_pda)))return finish('NOT_EVALUABLE','CLAIM_SOURCE_MISMATCH');
  // Sources and versions are hashed from the actual immutable pipeline input.
  const binding={constraints:input.constraints,curriculum:input.curriculum,methodology:input.methodology,blueprint:input.blueprint,graph:input.graph,claims};
  out.input_hash=hash({version:WORKED_V2_PLANNING_VERSION,binding});
  if(!claims.length)return finish('PASS','NO_WORKED_CLAIMS');
  if(typeof invoke!=='function')return finish('NOT_EVALUABLE','SEMANTIC_TRANSPORT_UNAVAILABLE');
  const official=pdas.map(p=>({pda_id:p.pda_id,grade:p.grade,official_pda_text:p.pda_official,official_text_hash:hash(p.pda_official)}));
  const makeRequest=(phase,payload,rowShape)=>{
   const request={version:WORKED_V2_PLANNING_VERSION,phase,purpose:'PLANNED_LEARNING',
    instruction:planningInstruction,input_binding:out.input_hash,...payload};
   return {...request,input_hash:hash(request),output_schema:object({input_hash:scalar('string'),worked_v2_results:array(rowShape)})};
  };
  const inventoryRequest=makeRequest('INVENTORY',{official_pdas:official,
   inventory_instruction:'Propón componentes observables NO canónicos, separados por obligación sustantiva para poder detectar omisiones parciales: una cita del PDA completo no sustituye su desglose. No atomices ejemplos ni conviertas alternativas en obligaciones acumulativas. Usa spans exactos cubriendo todo el texto; permite spans compartidos para conservar contexto. Conserva condiciones, grupos y condición literal cuando corresponda. No inventes acciones ni exigencias.'},inventoryShape);
  const inventories=await invoke(inventoryRequest);
  if(!Array.isArray(inventories)||!equalIds(ids,inventories.map(p=>p.pda_id)))return finish('NOT_EVALUABLE','INVENTORY_PDA_COVERAGE');
  for(const p of pdas){
   const inventory=inventories.find(i=>i.pda_id===p.pda_id),components=inventory.components;
   if(!Array.isArray(components)||!components.length||!unique(components.map(c=>c.component_id)))return finish('NOT_EVALUABLE','INVALID_COMPONENT_INVENTORY');
   const covered=new Set();
   for(const c of components){
    if(!text(c.component_id)||!Array.isArray(c.spans)||!c.spans.length||!c.spans.every(s=>spanValid(s,p.pda_official))||
     !['REQUIRED','CONDITIONAL','ALTERNATIVE'].includes(c.relationship)||typeof c.relationship_group!=='string'||typeof c.condition_quote!=='string'||
     (c.relationship==='CONDITIONAL'&&!literalSpanPresent(c.condition_quote,p.pda_official))||
     (c.relationship==='ALTERNATIVE'&&!text(c.relationship_group)))return finish('NOT_EVALUABLE','INVALID_COMPONENT_SOURCE_OR_RELATIONSHIP');
    for(const s of c.spans)for(let i=s.start;i<s.end;i++)covered.add(i);
   }
   for(let i=0;i<p.pda_official.length;i++)if(!(/\s/.test(p.pda_official[i]))&&!covered.has(i))return finish('NOT_EVALUABLE','OFFICIAL_TEXT_NOT_COVERED');
  }
  out.inventory_hash=hash(inventories);
  out.proposed_inventory=inventories;
  const assessmentRequest=makeRequest('ASSESSMENT',{official_pdas:official,inventories,inventory_hash:out.inventory_hash,claims,
   assessment_instruction:'Revisa independientemente la propuesta de componentes contra TODO el PDA oficial antes de juzgar cada claim. Una fila por claim, un check por componente. inventory_complete y relationships_preserved son juicios revisables, no pruebas locales. Copia action_quote de student_action y evidence_quote del campo indicado. planned_operation y learning_evidence deben ser subcitas exactas de esos testigos, con una operación y evidencia previstas concretas, no afirmaciones de cumplimiento. Justifica por qué cada operación desarrolla el componente; señala ausencias como INSUFFICIENT, ambigüedad como UNKNOWN. NOT_APPLICABLE sólo para componentes condicionales o alternativas justificadas, nunca REQUIRED. No compenses con acciones de otra sesión.'},assessmentShape);
  const assessments=await invoke(assessmentRequest);
  if(!Array.isArray(assessments)||!equalIds(claims.map(claimKey),assessments.map(claimKey)))return finish('NOT_EVALUABLE','ASSESSMENT_CLAIM_COVERAGE');
  for(const claim of claims){
   const assessment=assessments.find(a=>claimKey(a)===claimKey(claim));
   const components=inventories.find(i=>i.pda_id===claim.pda_id).components;
   if(assessment.inventory_complete!==true||assessment.relationships_preserved!==true||!Array.isArray(assessment.checks)||
    !equalIds(components.map(c=>c.component_id),assessment.checks.map(c=>c.component_id))){
    out.diagnostics.push({...claimIdentity(claim),component_id:null,status:'NOT_EVALUABLE',reason:'UNREVIEWED_OR_INCOMPLETE_COMPONENT_COVERAGE'});continue;
   }
   for(const component of components){
    const c=assessment.checks.find(c=>c.component_id===component.component_id);
    const actionOK=literalSpanPresent(c.action_quote,claim.student_action);
    const evidenceOK=['evidence','activity_evidence'].includes(c.evidence_field)&&literalSpanPresent(c.evidence_quote,claim[c.evidence_field]);
    const exactOfficialEcho=claim.student_action.trim()===claim.official_pda.trim();
    let status='NOT_EVALUABLE',reason='SEMANTIC_JUDGMENT_UNKNOWN_OR_INVALID';
    if(c.verdict==='INSUFFICIENT'&&text(c.reason)){status='FAIL';reason='PLANNED_COMPONENT_INSUFFICIENT';}
    if(c.verdict==='SUFFICIENT'&&actionOK&&evidenceOK&&!exactOfficialEcho&&
     c.operation_is_concrete===true&&c.evidence_is_evaluable===true&&c.scope_satisfied===true&&c.not_generic_declaration===true&&
     literalSpanPresent(c.planned_operation,c.action_quote)&&literalSpanPresent(c.learning_evidence,c.evidence_quote)&&text(c.reason)){
     status='PASS';reason='STRUCTURED_SEMANTIC_ASSESSMENT_WITH_LOCAL_WITNESSES';
    }
    // Conditional/alternative applicability is semantic; never auto-discharge a
    // mandatory component or an entire alternative group from a model label.
    if(c.verdict==='NOT_APPLICABLE')reason='APPLICABILITY_REQUIRES_ADJUDICATION';
    out.diagnostics.push({...claimIdentity(claim),component_id:component.component_id,official_spans:component.spans,relationship:component.relationship,status,reason,
     VALID_QUOTE:actionOK&&evidenceOK,COMPONENT_COVERED:true,
     SEMANTICALLY_SUFFICIENT:status==='PASS'?true:status==='FAIL'?false:null,
     action_quote:actionOK?c.action_quote:null,evidence_quote:evidenceOK?c.evidence_quote:null});
   }
  }
  return finish(out.diagnostics.some(d=>d.status==='FAIL')?'FAIL':out.diagnostics.some(d=>d.status==='NOT_EVALUABLE')?'NOT_EVALUABLE':'PASS','STRUCTURED_REVIEW_COMPLETED');
 }catch{return finish('NOT_EVALUABLE','WORKED_V2_PROVIDER_OR_CONTRACT_UNAVAILABLE');}
}
const literalSpanPresent=(quote,source)=>text(quote)&&typeof source==='string'&&source.includes(quote);
const claimIdentity=c=>({pda_id:c.pda_id,grade:c.grade,session_number:c.session_number,activity_id:c.activity_id});
