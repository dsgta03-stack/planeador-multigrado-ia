import { directContext } from './direct-plan.mjs';
import { STAGE7_LAB_SUPABASE_URL } from '../v0125/stage7-lab-supabase-target.mjs';

export const DIRECT_CATALOG_V6 = 'v6-0fcac0b';
export const DIRECT_CATALOG_V6_REVISION = '395e0aa850a8808b859e7b9cd8ccd24b1c551a980c5369d73207b3ae179cf3d8';
const PDA = /^[A-Za-z0-9_-]{1,80}$/;
const APPROVED = new Set(['OFFICIAL_SEP_VERIFIED','CATALOG_V5_VERIFIED_PDF','PEDAGOGICALLY_VERIFIED_OFFLINE']);
const names = { PROJECT:'Proyecto LTG', ACTIVITY:'Actividad complementaria',
 EXERCISE:'Ejercicio complementario', REFERENCE:'Referencia de consulta', READING:'Lectura de apoyo' };

export function directCatalogVersion(env) {
 const catalog = env.MULTIPLAN_DIRECT_CATALOG ?? 'v5';
 if (!['v5','v6'].includes(catalog)) throw Error('DIRECT_CATALOG_CONFIGURATION');
 if (catalog === 'v6' && (env.MULTIPLAN_DIRECT_LAB_ENABLED !== '1' || env.SUPABASE_URL !== STAGE7_LAB_SUPABASE_URL))
  throw Error('DIRECT_CATALOG_LAB_ONLY');
 return catalog;
}

function scopedClient(target, authorization) {
 if (!target.lab || target.url !== STAGE7_LAB_SUPABASE_URL || !/^Bearer \S+$/.test(authorization))
  throw Error('DIRECT_CATALOG_LAB_AUTH_REQUIRED');
 const headers = { authorization, apikey:target.publishableKey, 'content-type':'application/json' };
 return async (path, body) => {
  const response=await target.fetchImpl(target.url+'/rest/v1/'+path,{
   method:body?'POST':'GET', headers, redirect:'error', signal:AbortSignal.timeout(12000),
   ...(body?{body:JSON.stringify(body)}:{})
  });
  if (!response.ok) throw Error('DIRECT_CATALOG_V6_READ_FAILED');
  return response.json();
 };
}

function idsOf(ids, limit) {
 const unique=[...new Set(ids)];
 if (unique.length>limit || unique.some(id=>!PDA.test(id))) throw Error('DIRECT_CATALOG_V6_INVALID_PDA');
 return unique;
}

export async function catalogV6Options(target, authorization, ids, choices=null) {
 const client=scopedClient(target,authorization);
 const result=await client('rpc/direct_catalog_v6_lookup',{
  p_release:DIRECT_CATALOG_V6,p_pda_ids:idsOf(ids,120),p_choices:choices
 });
 if (result?.revision!==DIRECT_CATALOG_V6_REVISION || !Array.isArray(result.options))
  throw Error('DIRECT_CATALOG_V6_RELEASE_MISMATCH');
 return result.options.filter(o=>APPROVED.has(o?.correspondence)&&Object.hasOwn(names,o.kind)&&
  typeof o.title==='string'&&typeof o.book==='string'&&/^\w+:[\w-]+$/.test(o.id)&&
  Number.isSafeInteger(o.printed_start)&&o.printed_end>=o.printed_start);
}

// The curricular evaluator remains unchanged. Only the returned book options are replaced.
export async function withV6BookOptions(result, target, authorization) {
 const candidates=Object.values(result.candidatesByGrade??{}).flat().filter(row=>row?.pda_id);
 let options;
 try {
  options=await catalogV6Options(target,authorization,candidates.map(r=>r.pda_id));
 } catch {
  return {...result, candidatesByGrade:Object.fromEntries(Object.entries(result.candidatesByGrade??{}).map(
   ([grade, rows])=>[grade,rows.map(r=>({...r, linked_projects:[], catalog_ltg_state:'unavailable'}))]
  )), warnings:[...(result.warnings??[]),'El catálogo de libros no está disponible. Puedes continuar sin LTG.']};
 }
 const byPda=Map.groupBy(options,o=>o.pda_id);
 return {...result,catalog_version:DIRECT_CATALOG_V6,
  candidatesByGrade:Object.fromEntries(Object.entries(result.candidatesByGrade??{}).map(([grade,rows])=>[grade,rows.map(r=>({
   ...r, catalog_ltg_state:(byPda.get(r.pda_id)??[]).some(o=>o.grade===Number(r.grade))?'available':'none',
   linked_projects:(byPda.get(r.pda_id)??[]).filter(o=>o.grade===Number(r.grade)).map(o=>({
    project_id:o.id,name:o.title,book:o.book,scenario:names[o.kind],
    start_page:o.printed_start,end_page:o.printed_end,
    catalog_ltg_label:names[o.kind]+' · '+(o.correspondence==='OFFICIAL_SEP_VERIFIED'?'Vinculación SEP':'Apoyo parcial')+
      ' · pp. '+o.printed_start+'–'+o.printed_end,
   }))
  }))]))};
}

export function createV6PdaLookup(target, authorization) {
 const client=scopedClient(target,authorization);
 return async ({pda_ids})=>{
  const ids=idsOf(pda_ids,24);
  const query=new URLSearchParams({select:'pda_id,grade,field,content_official,pda_official,verification_status,active',
   pda_id:'in.('+ids.join(',')+')',active:'eq.true'});
  return {pdas:await client('pda?'+query),ltg:[],provenance:'Catálogo oficial de PDA y '+DIRECT_CATALOG_V6};
 };
}

export async function directV6Context(sources, choices, target, authorization) {
 const context=directContext(sources);
 const pdas=new Set(context.pdas.map(p=>p.pda_id));
 const selected=[...new Map(choices.filter(c=>pdas.has(c.pda_id)&&/^\w+:[\w-]+$/.test(c.id)).map(c=>[c.pda_id,c])).values()];
 const options=selected.length?await catalogV6Options(target,authorization,[...pdas],selected):[];
 const chosen=new Map(selected.map(c=>[c.pda_id,c.id]));
 for (const [id, rows] of Map.groupBy(options.filter(o=>chosen.get(o.pda_id)===o.id),o=>o.id)) {
  const first=rows[0];
  const keys=new Set(rows.filter(o=>context.pdas.some(p=>p.pda_id===o.pda_id&&p.grade===o.grade))
   .map(o=>context.pdaKeys[context.pdas.findIndex(p=>p.pda_id===o.pda_id)]));
  if (!keys.size) continue;
  const ref='L'+(context.links.size+1);
  const project={project_id:id,name:first.title,book:first.book,grade:first.grade,
   pages:{start:first.printed_start,end:first.printed_end},
   source:{kind:first.kind,category:first.category,pdf_sha256:first.pdf_sha256,
    pdf_pages:[first.pdf_start,first.pdf_end],
    links:rows.map(o=>({pda_id:o.pda_id,relation:o.relation_type,correspondence:o.correspondence}))}};
  context.links.set(id,{project,keys,required:false});
  context.refs.set(ref,{project,keys,activity:null});
  context.prompt.libros.push({ref,grado:first.grade,tipo:names[first.kind],titulo:first.title,pda:[...keys],
   uso:'Apoyo opcional para la tarea del PDA. Adapta a la problemática y conserva el producto de la planeación.',
   enfoque:first.summary??''});
 }
 context.catalog={version:DIRECT_CATALOG_V6,revision:DIRECT_CATALOG_V6_REVISION};
 context.catalogOmittedChoices=choices.length>0&&[...context.links.values()].reduce((n,l)=>n+l.keys.size,0)<choices.length;
 // A teacher can deliberately select nothing even where the catalogue has links.
 context.hasCatalogLinks=undefined;
 return context;
}
