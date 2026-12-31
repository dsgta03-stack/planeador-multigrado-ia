import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import JSZip from 'jszip';
import {presentDirect} from '../lib/consolidation-r1/direct-plan.mjs';
import {persistCanonicalSnapshot,canonicalizeHistoryDetail} from '../lib/v0125/canonical-history.mjs';
import {canonicalPlanHash} from '../lib/v0125/blueprint-canonical-adapter.mjs';
import {exportCanonicalPlanDocx} from '../lib/v0125/canonical-plan-services.mjs';
import {renderTeacherSessions} from '../lib/consolidation-r1/ui/teacher-presentation-ui.mjs';
import {SNAPSHOT_VERSION} from '../lib/v0124/history-fidelity.mjs';

// Private Markdown evidence is test input only. Never accept Markdown as a live plan.
const dir=process.env.MULTIPLAN_DIRECT_FIXTURES;
const read=file=>readFileSync(join(dir,file),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
for(const letter of ['d','b','c'])test('Historical provider response '+letter+' to snapshot, history, presentation and Word',{skip:!dir},async t=>{
 const common=read('common-input-data.md'),prompt=read('prompt-prueba-'+letter+'.txt');
 const raw=JSON.parse(read('raw-response-prueba-'+letter+'.json'));
 assert.equal(sha(prompt),raw.prompt_sha256);
 assert.equal(sha(common),JSON.parse(read('metrics-summary-bcd.json')).common_input_sha256);
 assert.equal(raw.http_status,200);assert.equal(raw.effective_calls,1);
 const cand=raw.response.candidates[0];
 assert.equal(cand.finishReason,'STOP');
 const text=cand.content.parts.filter(p=>!p.thought).map(p=>p.text).join('');
 const pdas=Array.from(common.matchAll(/- (\d)\.º grado \((\S+) · ([^)]+)\)\s+- Contenido oficial: (.+)\s+- PDA oficial completo: (.+)/g),
  ([,grade,pda_id,field,content_official,pda_official])=>({grade:+grade,pda_id,field,content_official,pda_official}));
 assert.equal(pdas.length,6);
 for(const p of pdas)assert.ok(prompt.includes(p.pda_official));
 const markers=[...text.matchAll(/^#{2,5}\s+sesión\s+(\d+)\s*[:.-]\s*(.+)/gmi)];
 assert.deepEqual(markers.map(m=>+m[1]),[1,2,3,4,5]);
 const clean=s=>s.replace(/[*#]/g,'').trim();
 const grades=pdas.map(p=>p.grade);
 const evaluationStart=letter==='d'?text.indexOf('### Pauta de Evaluación'):text.length;
 const intro=text.slice(0,markers[0].index);
 let mission=clean(intro),product='',impact='',instrument='';
 if(letter==='d'){
  assert.ok(evaluationStart>markers.at(-1).index);
  const sections=intro.split(/\*\*(?:Propósito general|Producto o servicio comunitario concreto|Mecanismo de valoración del alcance y barreras):\*\*/i);
  assert.equal(sections.length,4);
  [mission,product,impact]=sections.slice(1).map(clean);
  instrument=clean(text.slice(evaluationStart));
  for(const p of pdas)assert.ok(instrument.includes(p.pda_id));
 }
 const sessions=markers.map((m,i)=>{
  const content=text.slice(m.index+m[0].length,markers[i+1]?.index??evaluationStart);
  if(letter==='d'){
   const minutes=[...content.matchAll(/^\* \*\*(?:Inicio|Desarrollo|Cierre).+?\((\d+) minutos\)/gm)].map(m=>Number(m[1]));
   assert.equal(minutes.length,3);
   assert.equal(minutes.reduce((sum,n)=>sum+n,0),50);
  }
  const blocks=content.split(/\r?\n/).map(clean).filter(Boolean);
  assert.ok(blocks.length);
  return {session_number:i+1,phase:clean(m[2]),purpose:'',total_minutes:50,partial_product:'',
   teacher_narrative:'',closure_narrative:'',activity_blocks:blocks.map(narrative=>({label:'Secuencia',grades:[],narrative}))};
 });
 const context={c:{grades,original_context:common.match(/Contexto escolar y comunitario: (.*)/)[1],
  original_problem:common.match(/Problemática prioritaria: (.*)/)[1],available_resources:common.match(/Recursos disponibles: (.*)/)[1].split(', '),supports:[]},
  methodology:{selected_id:'aprendizaje_servicio'},pdas};
 const plan=presentDirect(context,randomUUID(),{title:'Prueba histórica '+letter.toUpperCase(),
  mission,product,instrument,impact,sessions,trace:{historical_response:sha(text)}});
 assert.equal(Object.hasOwn(plan,'students_by_grade'),false);
 const canonical_plan_hash=canonicalPlanHash(plan);
 let db;
 const ack=await persistCanonicalSnapshot({authorization:'Bearer synthetic',plan,canonical_plan_hash,persistImpl:async(_,value)=>{
  db=JSON.stringify({validator_json:{final_output_snapshot:value,final_output_snapshot_meta:{hash_sha256:canonicalPlanHash(value),schema_version:SNAPSHOT_VERSION}}});
  return {status:'PERSISTED',hash:canonicalPlanHash(value)};
 }});
 assert.equal(ack.status,'PERSISTED');
 const detail=canonicalizeHistoryDetail(JSON.parse(db));
 assert.equal(detail.canonical_plan_hash,canonical_plan_hash);
 const html=renderTeacherSessions(detail.model_output_json.teacher_presentation);
 assert.equal((html.match(/<h4>Sesión /g)||[]).length,5);
 const doc=await exportCanonicalPlanDocx({plan:detail.model_output_json,canonical_plan_hash});
 assert.equal(doc.http_status,200);
 const xml=await (await JSZip.loadAsync(doc.buffer,{checkCRC32:true})).file('word/document.xml').async('string');
 for(const p of pdas)assert.ok(xml.includes(p.pda_id)&&xml.includes(p.pda_official));
 for(const s of sessions)assert.ok(xml.includes('Sesión '+s.session_number));
 if(process.env.MULTIPLAN_DIRECT_SAMPLES){
  mkdirSync(process.env.MULTIPLAN_DIRECT_SAMPLES,{recursive:true});
  writeFileSync(join(process.env.MULTIPLAN_DIRECT_SAMPLES,letter+'.docx'),doc.buffer);
 }
 t.diagnostic('DOCX '+doc.buffer.length+' bytes; archived usage '+raw.response.usageMetadata.totalTokenCount);
});
