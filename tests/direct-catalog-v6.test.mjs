import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadCatalog } from '../scripts/curricular/build-direct-catalog-v6.mjs';
import { DIRECT_CATALOG_V6_REVISION,directCatalogVersion,directV6Context } from '../lib/consolidation-r1/direct-catalog-v6.mjs';
import { directContext,directSchema,directSystem } from '../lib/consolidation-r1/direct-plan.mjs';
import { outputBudget } from '../supabase/functions/plan-project-blueprint-v1-shadow/output-budget.mjs';

test('v6 uses only selected and verified units and measures the exact authoring payload offline',async t=>{
 const data=loadCatalog();
 assert.equal(data.revision,DIRECT_CATALOG_V6_REVISION);
 const ids=['F3-SPC-1-026','F3-SPC-2-037','F4-SPC-3-045','F4-SPC-4-047','F5-SPC-5-060','F5-SPC-6-061'];
 const base=new URL('../recovery/curricular-source/data/pda/',import.meta.url);
 const pdas=readdirSync(base).flatMap(f=>JSON.parse(readFileSync(new URL(f,base))).rows)
  .filter(p=>ids.includes(p.pda_id)).map(p=>({...p,verification_status:'verificado'}));
 const sources={constraints:{grades:[1,2,3,4,5,6],selected_pda_ids:ids,students_by_grade:{},
  requested_sessions:5,minutes_per_session:60,original_problem:'Medición de espacios de la escuela',
  original_context:'Caso offline de matemáticas multigrado.',available_resources:['Reglas','Pizarrón'],
  supports:[],teacher_explicit_constraints:[]},curriculum:{pdas,ltg:[]},
  methodology:{selected_id:'steam',required_operations:[]}};
 const requested=data.links.filter(l=>ids.includes(l.pda_id)&&l.selectable);
 const choices=[...Map.groupBy(requested,x=>x.pda_id).values()].map(([l])=>({pda_id:l.pda_id,id:l.unit_id}));
 assert.equal(choices.length,5);
 const byId=new Map(data.units.map(u=>[u.id,u]));
 const target={lab:true,url:'https://uttzuegoegquowakyfoh.supabase.co',publishableKey:'synthetic',
  fetchImpl:async(url,init)=>{
   assert.match(url,/\/rpc\/direct_catalog_v6_lookup$/);
   const query=JSON.parse(init.body);
   assert.equal(query.p_choices.length,5);
   const options=requested.filter(l=>query.p_choices.some(c=>c.pda_id===l.pda_id&&c.id===l.unit_id)).map(l=>({
    ...byId.get(l.unit_id),pda_id:l.pda_id,correspondence:l.correspondence,relation_type:l.relation_type
   }));
   return Response.json({revision:data.revision,options});
 }};
 const v5=directContext(sources);
 const v6=await directV6Context(sources,choices,target,'Bearer synthetic');
 assert.equal(v5.prompt.docentes,1);
 assert.equal(v6.prompt.docentes,1);
 assert.equal(v6.prompt.libros.length,5);
 assert.deepEqual(v5.prompt.pda,v6.prompt.pda);
 const serialized=JSON.stringify(v6.prompt);
 assert.doesNotMatch(serialized,/pages_pdf|pdf_sha256|PENDING_REVIEW|V6-(?:NS|TYN)-G/);
 // This is the complete body serialized by the Shadow transport for GENERATE.
 const wire=prompt=>JSON.stringify({systemInstruction:{parts:[{text:directSystem}]},
  contents:[{role:'user',parts:[{text:JSON.stringify(prompt)}]}],
  generationConfig:{maxOutputTokens:outputBudget('GENERATE','gemini-3.5-flash-lite'),
   responseFormat:{text:{mimeType:'APPLICATION_JSON',schema:directSchema}}}});
 const oldBytes=Buffer.byteLength(wire(v5.prompt)),newBytes=Buffer.byteLength(wire(v6.prompt));
 assert.ok(newBytes>oldBytes&&newBytes-oldBytes<2600);
 t.diagnostic(JSON.stringify({v5_authoring_bytes:oldBytes,v6_authoring_bytes:newBytes,
  v6_added_bytes:newBytes-oldBytes,selected_units:5,real_model_calls:0}));
});
test('catalogue switch is LAB-only and defaults to v5',()=>{
 assert.equal(directCatalogVersion({}),'v5');
 assert.throws(()=>directCatalogVersion({MULTIPLAN_DIRECT_CATALOG:'v6'}),/LAB_ONLY/);
 assert.throws(()=>directCatalogVersion({MULTIPLAN_DIRECT_CATALOG:'unknown'}),/CONFIGURATION/);
});
