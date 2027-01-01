import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = resolve(root, 'curation/catalog-v6');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const release = 'v6-0fcac0b';
// These two source entries exist, but cover volume where the actual PDA requires
// perimeter and area. Preserve the original link/status for audit, hide it in DIRECT.
const held = new Set(['F5-SPC-5-060|resource:V6-NS-G5-P111-4','F5-SPC-6-061|resource:V6-NS-G6-P110-5']);
const kinds = { project_ltg:'project', activity_ltg:'activity', nonproject_resource:'resource' };
const approved = new Set(['OFFICIAL_SEP_VERIFIED','CATALOG_V5_VERIFIED_PDF','PEDAGOGICALLY_VERIFIED_OFFLINE']);
const compact = value => String(value??'').replace(/\s+/gu,' ').trim().slice(0,260);
const raw = file => readFileSync(file);
const read = file => JSON.parse(raw(file));
const mapUnique = (rows, key) => {
 const byId=new Map(rows.map(row=>[key(row),row]));
 assert.equal(byId.size,rows.length,'DUPLICATE_KEY');
 return byId;
};

export function loadCatalog() {
 const manifestBytes=raw(resolve(folder,'catalog-v6-manifest.json'));
 const manifest=JSON.parse(manifestBytes);
 const check = entry => {
  const bytes=raw(resolve(folder,entry.file));
  // The source manifest fingerprints both LF and CRLF files.
  const lf=bytes.toString('utf8').replace(/\r\n/g,'\n');
  assert.ok([bytes,lf,lf.replace(/\n/g,'\r\n')].some(value=>sha(value)===entry.sha256),entry.file);
  return JSON.parse(bytes);
 };
 assert.equal(manifest.shards.length,30);
 check(manifest.schema_file);
 const library=check(manifest.source_ltg_library_manifest);
 const shard=mapUnique(manifest.shards, entry=>entry.file);
 const readKind=kind=>Array.from({length:6},(_,i)=>{
   const entry=shard.get('data/'+kind+'_v6_g'+(i+1)+'.json');
   assert.ok(entry);
   const {rows}=check(entry);
   assert.equal(rows.length,entry.row_count);
   assert.ok(rows.every(row=>row.grade===i+1));
   return rows;
 }).flat();
 const pdasDir=resolve(root,'recovery/curricular-source/data/pda');
 const pdas=mapUnique(readdirSync(pdasDir).filter(p=>p.endsWith('.json')).flatMap(
  p=>read(resolve(pdasDir,p)).rows),p=>p.pda_id);
 const sources=library.books.map(b=>({release,sha256:b.sha256,grade:b.grade,filename:b.filename,
  title:b.title,edition:b.edition??null,isbn:b.isbn??null,page_count:b.page_count}));
 const sourceByPrefix=mapUnique(sources,s=>s.sha256.slice(0,12));
 const unit=(row,id,kind,title,summary)=>{
   const source=sourceByPrefix.get(row.pdf_sha256_prefix);
   assert.ok(source && source.grade===row.grade && source.filename===row.pdf_file,id);
   const print=row.pages_printed,pdf=row.pages_pdf;
   assert.ok([print.start,print.end,pdf.start,pdf.end].every(n=>Number.isSafeInteger(n)&&n>0),id);
   assert.ok(print.start<=print.end && pdf.start<=pdf.end && pdf.end<=source.page_count,id);
   return {release,id,kind,title,grade:row.grade,book:row.book,category:row.book_category??'actividad_de_proyecto',
    pdf_sha256:source.sha256,printed_start:print.start,printed_end:print.end,
    pdf_start:pdf.start,pdf_end:pdf.end,summary:compact(summary)};
 };
 const projects=readKind('projects');
 const projectById=mapUnique(projects,p=>p.project_id);
 const activity=readKind('activities');
 const units=[
  ...projects.map(p=>unit(p,'project:'+p.project_id,'PROJECT',p.name,p.extracted_from_pdf.purpose_extracted)),
  ...activity.map(a=>{
   const project=projectById.get(a.project_id);
   assert.ok(project?.grade===a.grade&&project.pdf_sha256_prefix===a.pdf_sha256_prefix,a.activity_id);
   return unit({...a,book_category:project.book_category},'activity:'+a.activity_id,'ACTIVITY',a.title,a.curated_pedagogical.pedagogical_summary);
  }),
  ...readKind('nonproject_resources').map(r=>unit(r,'resource:'+r.resource_id,
    r.relation_type.startsWith('TRAZOS_')?'EXERCISE':r.relation_type==='MULTIPLES_LENGUAJES'?'READING':'REFERENCE',
    r.title,r.extracted_from_pdf.excerpt))
 ];
 const unitById=mapUnique(units,u=>u.id);
 const links=readKind('pda_resource_links').map(l=>{
  assert.equal(pdas.get(l.pda_id)?.grade,l.grade,l.link_id);
  const noLink=l.correspondence_status==='NO_VERIFIABLE_CORRESPONDENCE';
  const unit_id=l.target_id!=null?kinds[l.target_kind]+':'+l.target_id:null;
  assert.ok(noLink?unit_id===null:unitById.get(unit_id)?.grade===l.grade,l.link_id);
  assert.ok(noLink||approved.has(l.correspondence_status)||l.correspondence_status==='AUTOMATED_PROPOSAL_PENDING_REVIEW',l.link_id);
  const auditHold=held.has(l.pda_id+'|'+unit_id);
  const sep=library.sep_vinculacion_pdfs.find(s=>s.filename.startsWith(l.pda_id.slice(0,2).replace('F','FASE_')));
  const evidence_basis=l.evidence_basis+(l.correspondence_status==='OFFICIAL_SEP_VERIFIED'&&sep
   ?' | SEP SHA256 '+sep.sha256:'')+(auditHold?' | HOLD_LITERAL_PDA':'');
  return {release,id:l.link_id,pda_id:l.pda_id,grade:l.grade,unit_id,
   relation_type:l.relation_type,correspondence:l.correspondence_status,evidence_basis,
   selectable:!auditHold&&approved.has(l.correspondence_status)};
 });
 mapUnique(links,l=>l.id);
 assert.deepEqual([sources.length,units.length,links.length,pdas.size],[36,5100,2184,1333]);
 assert.equal(links.filter(l=>!l.selectable&&l.evidence_basis.includes('HOLD_LITERAL_PDA')).length,held.size);
 const manifest_sha256=sha(manifestBytes.toString('utf8').replace(/\r\n/g,'\n'));
 const revision=sha(JSON.stringify([manifest_sha256,sources,units,links]));
 return {release,manifest_sha256,revision,sources,units,links};
}

const literal = value => "'"+String(value).replaceAll("'","''")+"'";
function importTable(name, rows) {
 const table='public.direct_catalog_v6_'+name;
 return rows.reduce((sql,_,i)=>{
  if(i%100)return sql;
  const json=literal(JSON.stringify(rows.slice(i,i+100)));
  const desired='select * from jsonb_populate_recordset(null::'+table+', '+json+'::jsonb)';
  return sql+'insert into '+table+' '+desired+' on conflict do nothing;\n'+
   'do $integrity$ begin if exists (('+desired+') except (select * from '+table+')) then '+
   "raise exception 'DIRECT_V6_IMPORT_CONFLICT "+name+"'; end if; end $integrity$;\n";
 },'');
}

export function buildInstall(data=loadCatalog()){
 const {release,manifest_sha256,revision,sources,units,links}=data;
 let payload=importTable('release',[{id:release,manifest_sha256,integration_sha256:revision}]);
 payload+=importTable('source',sources)+importTable('unit',units)+importTable('link',links);
 payload+=`do $catalog$ begin
 if exists (select from public.direct_catalog_v6_link l join public.pda p on p.pda_id=l.pda_id where l.release='${release}' and l.grade<>p.grade)
 or (select count(*) from public.direct_catalog_v6_link where release='${release}')<>${links.length}
 or (select count(*) from public.direct_catalog_v6_unit where release='${release}')<>${units.length}
 or (select count(*) from public.direct_catalog_v6_source where release='${release}')<>${sources.length}
 then raise exception 'DIRECT_V6_RELEASE_DRIFT'; end if; end $catalog$;`;
 return raw(resolve(root,'docs/sql/direct-catalog-v6-v1.proposed.sql')).toString('utf8').replace(/\r\n/g,'\n').replace('-- IMPORT_DATA',()=>payload);
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const output=process.argv[2];
 if(!output)throw Error('Indica la ruta nueva del archivo de instalación SQL.');
 const data=loadCatalog();
 const sql=buildInstall(data);
 writeFileSync(output,sql,{flag:'wx'});
 console.log(JSON.stringify({release:data.release,revision:data.revision,sql_sha256:sha(sql),
  sources:data.sources.length,units:data.units.length,links:data.links.length,selectable:data.links.filter(l=>l.selectable).length}));
}
