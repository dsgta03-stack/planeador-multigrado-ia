import {normalizeSessionGraphAuthoring} from '../session-graph-v1/authoring.mjs';
import {hash} from '../project-blueprint-v1/contracts.mjs';

export const LTG_SESSION_ELIGIBILITY_INSTRUCTION='CORE is a graph-level obligation, not a per-session obligation. CORE exige al menos un uso valido en todo el grafo, NO USE en todas las sesiones. Para CADA fila de ltg_session_eligibility: eligible=false => ltg_decision MUST be NOT_RECOMMENDED and no ltg_use may be authored. NO declares USE ni intentes crear ltg_use en esa sesion. eligible=true => USE is allowed only when a concrete authorized use is authored. Usa compatible_grade, compatible_pda_ids y authorized_activity_ids; null solo si null_activity_allowed. Never emit USE solely because role=CORE. If CORE has at least one eligible session, it is valid for other sessions to be NOT_RECOMMENDED; el CORE debe conservar al menos un uso concreto valido en alguna sesion elegible. No infieras vinculos por tema o grado, no uses PDA de otra sesion ni IDs de otro proyecto. Una decision local NOT_RECOMMENDED no cambia el rol global CORE. SUPPORT y OPTIONAL mantienen su semantica existente. Aplica estas reglas tanto en GENERATE como en REPAIR y audita TODAS las decisiones finales contra la matriz. Cero sesiones elegibles para CORE es incompatibilidad global: no inventes usos, no cambies focos, vinculos ni Blueprint.';

export function ltgSessionEligibility(source){
 const {blueprint,curriculum,constraints}=source;
 return (blueprint.ltg_strategy?.selections||[]).flatMap(selection=>(blueprint.session_progression||[]).map(session=>{
  const project=(curriculum.ltg||[]).find(p=>p.project_id===selection.project_id);
  const selected_activity_ids=[...(selection.activity_ids||[])];
  const verified_activity_ids=selected_activity_ids.filter(id=>project?.verified_activities?.some(a=>a.activity_id===id&&a.verification_status==='verified'));
  const intersection=(selection.pda_ids||[]).filter(id=>session.pda_focus?.includes(id)&&project?.verified_pda_links?.includes(id));
  const compatible_pda_ids=intersection.filter(id=>curriculum.pdas?.some(p=>p.pda_id===id&&p.grade===project.grade));
  const null_activity_allowed=!!project&&selected_activity_ids.length===0;
  const reasons=[];
  if(!project)reasons.push('PROJECT_NOT_IN_CURRICULUM');
  if(!intersection.length)reasons.push('NO_SESSION_PDA_INTERSECTION');
  else if(!compatible_pda_ids.length)reasons.push('PDA_GRADE_INCOMPATIBLE');
  // All active grades must participate in every session. This is potential eligibility,
  // not a claim that any particular authored activity already includes the grade.
  if(project&&!constraints.grades.includes(project.grade))reasons.push('GRADE_NOT_PARTICIPATING');
  if(project&&!null_activity_allowed&&!verified_activity_ids.length)reasons.push('NO_VERIFIED_ACTIVITY');
  let eligible=false;
  if(!reasons.length){
   // Reference-only probe delegates actual retention to the unchanged normalizer.
   // Never emit this probe as authoring or pedagogical evidence.
   const probe={sessions:[{session_number:session.session_number,activities:[{activity_key:'eligibility_probe',grade_participation:[{grade:project.grade,pda_mobilization:[]}],ltg_use:[{project_id:selection.project_id,activity_id:null_activity_allowed?null:verified_activity_ids[0]}]}]}]};
   eligible=normalizeSessionGraphAuthoring(probe,source).sessions[0].activities[0].ltg_use.length===1;
   if(!eligible)reasons.push('NO_AUTHORIZED_COMBINATION');
  }
  return {project_id:selection.project_id,role:selection.role,session:session.session_number,eligible,compatible_grade:project?.grade??null,compatible_pda_ids,selected_activity_ids,verified_activity_ids,authorized_activity_ids:[...verified_activity_ids],null_activity_allowed,reasons};
 }));
}

export function coreEligibilitySummary(source,matrix){
 return (source.blueprint.ltg_strategy?.selections||[]).filter(s=>s.role==='CORE').map(s=>({project_id:s.project_id,eligible_sessions:matrix.filter(row=>row.project_id===s.project_id&&row.eligible).map(row=>row.session)}));
}

export function ltgDecisionAuthority(matrix){
 return {
  fixed_decisions:matrix.filter(r=>!r.eligible).map(r=>({session:r.session,project_id:r.project_id,decision:'NOT_RECOMMENDED',reason:'No existe una combinacion curricular LTG autorizada para esta sesion.'})),
  provider_rows:matrix.filter(r=>r.eligible).map(r=>({row_id:'LTG_ROW_'+hash({session:r.session,project_id:r.project_id}),session:r.session,project_id:r.project_id,role:r.role})),
  instruction:'En la respuesta, ltg_decisions y ltg_use identifican el LTG exclusivamente mediante row_id de provider_rows cuya propiedad session sea EXACTAMENTE igual a session_number; NO contienen project_id, role ni otra identidad del proyecto. NUNCA reutilices un row_id de otra sesión. Si una sesión no tiene ninguna fila en provider_rows (todas sus filas pertenecen a fixed_decisions), DEBES devolver ltg_decisions: [] y ltg_use: [] en todas sus actividades. El motor resuelve row_id a la sesion y proyecto autorizados y ensamblara todas las fixed_decisions sin pedirte que las copies. Una fila desconocida, fija o de otra sesion sera rechazada, nunca corregida. Conserva la obligacion CORE global de uso valido en alguna fila elegible.'
 };
}

// Explicit ownership boundary, before normalization; never rewrite or discard provider decisions/uses.
export function assembleLtgDecisions(proposal,matrix,{repair=false}={}){
 const authority=ltgDecisionAuthority(matrix),assembled=structuredClone(proposal);
 const aliases=repair?new Map(wireRows(matrix).map(r=>[r.ref,r.row_id])):null;
 for(const session of assembled.sessions||[]){
  const allowed=new Map(authority.provider_rows.filter(r=>r.session===session.session_number).map(r=>[r.row_id,r]));
  const authored=session.ltg_decisions;
  if(!Array.isArray(authored)&&matrix.length)throw authorityError('decisions array required');
  for(const item of [...(Array.isArray(authored)?authored:[]),...(session.activities||[]).flatMap(a=>a.ltg_use||[])]){
   if(Object.hasOwn(item,'project_id')||Object.hasOwn(item,'role'))throw authorityError(`session=${session.session_number} PROJECT_ID_NOT_PROVIDER_OWNED`);
   const row=allowed.get(aliases?.get(item.row_id)??item.row_id);
   if(!row)throw authorityError(`session=${session.session_number} UNKNOWN_OR_NONLOCAL_ROW_ID NOT_PROVIDER_OWNED`);
   delete item.row_id;
   item.project_id=row.project_id;
  }
  if(Array.isArray(authored))session.ltg_decisions=[...authored,...authority.fixed_decisions.filter(r=>r.session===session.session_number).map(({session:_,...d})=>d)];
 }
 return assembled;
}

// Transport-only schema; the persisted authoring contract and validators are unchanged.
export function providerLtgRowSchema(schema,refs=[]){
 const copy=structuredClone(schema),session=copy.properties.sessions.items;
 for(const item of [session.properties.ltg_decisions.items,session.properties.activities.items.properties.ltg_use.items]){
  delete item.properties.project_id;
  item.properties.row_id={type:'string',...(refs.length?{enum:refs}:{})};
  item.required=item.required.map(field=>field==='project_id'?'row_id':field);
  item.additionalProperties=false;
 }
 return copy;
}

export function assertCoreLtgEligibility(source,matrix){
 const failures=coreEligibilitySummary(source,matrix).filter(row=>row.eligible_sessions.length===0).map(row=>{
  const selection=source.blueprint.ltg_strategy.selections.find(s=>s.project_id===row.project_id);
  const project=source.curriculum.ltg?.find(p=>p.project_id===row.project_id);
  return {...row,role:'CORE',selected_pda_ids:[...(selection.pda_ids||[])],verified_pda_links:[...(project?.verified_pda_links||[])]};
 });
 if(failures.length){const e=Error('CORE_LTG_NO_ELIGIBLE_SESSION: '+failures.map(f=>f.project_id).join(','));e.code='CORE_LTG_NO_ELIGIBLE_SESSION';e.ltg_eligibility_diagnostics={core_projects:failures,local_decisions:[]};throw e;}
}

export function ltgEligibilityDiagnostics(proposal,source,matrix){
 return {core_projects:coreEligibilitySummary(source,matrix),local_decisions:(proposal.sessions||[]).flatMap(s=>(s.ltg_decisions||[]).filter(d=>d.decision==='USE').flatMap(d=>{
  const row=matrix.find(r=>r.session===s.session_number&&r.project_id===d.project_id);
  if(row?.eligible)return [];
  return [{session:s.session_number,project_id:d.project_id,role:row?.role??null,authored_decision:d.decision,eligible:false,compatible_pda_ids_count:row?.compatible_pda_ids.length??0,authorized_activity_ids_count:row?.authorized_activity_ids.length??0,reasons:row?.reasons||['PROJECT_NOT_SELECTED']}];
 }))};
}

// Only transport changes. The opaque session/project identities remain local.
function authorityError(reason){
 return Object.assign(Error('SESSION_PROVIDER_LTG_AUTHORITY: '+reason),{code:'SESSION_GRAPH_AUTHORING_INVALID',rule:'SGD-013'});
}
function wireRows(matrix){
 const projects=[...new Set(matrix.map(r=>r.project_id))];
 return ltgDecisionAuthority(matrix).provider_rows.map(row=>({
  ...row,ref:'S'+row.session+'L'+(projects.indexOf(row.project_id)+1)
 }));
}

export function ltgRepairAuthority(matrix){
 const authority=ltgDecisionAuthority(matrix);
 return {...authority,provider_rows:wireRows(matrix).map(({ref,row_id,...row})=>({...row,row_id:ref}))};
}

// Bind uses to a single eligible row once, rather than asking the model to
// repeat a digest in each decision and activity (including ineligible sessions).
export function ltgAuthoringWire(schema,matrix){
 if(!matrix.length)return {schema:providerLtgRowSchema(schema)};
 const rows=wireRows(matrix);
 const copy=structuredClone(schema),session=copy.properties.sessions.items,activity=session.properties.activities.items;
 const decision=session.properties.ltg_decisions.items.properties,use=activity.properties.ltg_use.items.properties;
 const omit=(o,keys)=>{for(const key of keys)delete o.properties[key];o.required=o.required.filter(k=>!keys.includes(k));};
 session.additionalProperties=false;activity.additionalProperties=false;
 omit(session,['ltg_decisions']);omit(activity,['ltg_use','ltg_activity_ids']);
 const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
 if(rows.length){
  copy.properties.ltg_rows={type:'array',items:object({
   row_id:{type:'string',enum:rows.map(r=>r.ref)},decision:{...decision.decision,enum:['USE','NOT_RECOMMENDED']},reason:decision.reason,
   uses:{type:'array',items:object({activity_key:{type:'string'},activity_id:use.activity_id,student_action:use.student_action,moment:use.moment,purpose:use.purpose})}
  })};
  copy.required.push('ltg_rows');
 }
 const provider_rows=rows.map(({ref,project_id,session,role})=>{
  const {compatible_grade,compatible_pda_ids,authorized_activity_ids,null_activity_allowed}=matrix.find(r=>r.project_id===project_id&&r.session===session);
  return {row_id:ref,session,project_id,role,compatible_grade,compatible_pda_ids,authorized_activity_ids,null_activity_allowed};
 });
 const forbidden_sessions=[...new Set(matrix.map(r=>r.session))].filter(n=>!rows.some(r=>r.session===n));
 return {schema:copy,authority:{provider_rows,forbidden_sessions,
  instruction:'Solo usa libros en filas de provider_rows. En forbidden_sessions NO declares USE ni diseñes actividades que dependan del LTG. El motor fija los descartes. Usa activity_key única en todo el grafo. '+
   (rows.length?'Devuelve ltg_rows en la raíz, una decisión por fila elegible (row_id exacto). USE requiere usos concretos en uses con activity_key de ESA sesión y grado participante, activity_id autorizado (null solo si null_activity_allowed), student_action, moment y purpose. NOT_RECOMMENDED requiere motivo y uses vacío. CORE requiere al menos un uso global válido.':'Sin filas, omite ltg_rows.')}};
}

export function assembleAuthoredLtg(proposal,matrix){
 if(!matrix.length)return assembleLtgDecisions(proposal,matrix);
 const copy=structuredClone(proposal),rows=wireRows(matrix),pending=new Map(rows.map(r=>[r.ref,r]));
 const sessions=new Map(),activities=new Map();
 const fail=reason=>{throw authorityError(reason);};
 if(!Array.isArray(copy?.sessions)||pending.size!==rows.length)fail('INVALID_SESSION_OR_MATRIX');
 for(const s of copy.sessions){
  if(!Number.isInteger(s?.session_number)||sessions.has(s.session_number)||!matrix.some(r=>r.session===s.session_number)||!Array.isArray(s.activities)||Object.hasOwn(s,'ltg_decisions'))fail('INVALID_OR_INLINE_SESSION');
  sessions.set(s.session_number,s);s.ltg_decisions=[];
  for(const a of s.activities){
   if(typeof a?.activity_key!=='string'||!a.activity_key.trim()||activities.has(a.activity_key)||Object.hasOwn(a,'ltg_use')||Object.hasOwn(a,'ltg_activity_ids'))fail('AMBIGUOUS_OR_INLINE_ACTIVITY');
   activities.set(a.activity_key,{a,s});a.ltg_use=[];a.ltg_activity_ids=[];
  }
 }
 if(sessions.size!==new Set(matrix.map(r=>r.session)).size)fail('SESSION_MISSING');
 if(rows.length ? !Array.isArray(copy.ltg_rows) : Object.hasOwn(copy,'ltg_rows'))fail('ROW_SET_INVALID');
 for(const item of copy.ltg_rows||[]){
  // Only outer whitespace and ASCII case on the local alias are mechanical.
  const ref=typeof item?.row_id==='string'?item.row_id.trim():'';
  const row=/^[Ss][0-9]+[Ll][0-9]+$/.test(ref)&&pending.get(ref.toUpperCase());
  if(!row||Object.keys(item).some(k=>!['row_id','decision','reason','uses'].includes(k)))fail('UNKNOWN_OR_DUPLICATE_ROW_ID');
  pending.delete(row.ref);
  const {row_id,project_id,session}=row,s=sessions.get(session);
  const bound=matrix.find(r=>r.project_id===project_id&&r.session===session);
  if(typeof item.reason!=='string'||!item.reason.trim())fail('DECISION_REASON_REQUIRED');
  if(!Array.isArray(item.uses)||!['USE','NOT_RECOMMENDED'].includes(item.decision)||(item.decision==='USE')!==!!item.uses.length)fail('DECISION_USE_MISMATCH');
  s.ltg_decisions.push({row_id,decision:item.decision,reason:item.reason});
  for(const entry of item.uses){
   const link=activities.get(entry?.activity_key);
   if(!link||link.s!==s||!link.a.grade_participation?.some(g=>g.grade===bound.compatible_grade))fail('NONLOCAL_OR_WRONG_GRADE');
   if(Object.keys(entry).some(k=>!['activity_key','activity_id','student_action','moment','purpose'].includes(k)))fail('USE_FIELDS_INVALID');
   const {activity_key,...use}=entry;
   if(!(use.activity_id===null?bound.null_activity_allowed:bound.authorized_activity_ids.includes(use.activity_id)))fail('UNAUTHORIZED_ACTIVITY');
   if(link.a.ltg_use.some(u=>u.row_id===row_id&&u.activity_id===use.activity_id))fail('DUPLICATE_ACTIVITY_USE');
   link.a.ltg_use.push({...use,row_id});
   if(use.activity_id!==null)link.a.ltg_activity_ids.push(use.activity_id);
  }
 }
 if(pending.size)fail('ROW_MISSING');
 delete copy.ltg_rows;
 return assembleLtgDecisions(copy,matrix);
}
