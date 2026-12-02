import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createSupabaseCurriculumLookup} from '../shadow/router-integration-v1/supabase-curriculum.mjs';
import {buildPipelineSourcesFromProductionRequest} from '../shadow/router-integration-v1/source-adapter.mjs';
import {R5_LAB_PROVISIONAL_CURRICULUM_PROVENANCE} from '../shadow/pipeline-v1/r5-attempt-initialization.mjs';

const samplePath=fileURLToPath(new URL('../artifacts/multiplan-r5-lab-provisional-sample-v1/source-rows.json',import.meta.url));
const provisionalProvenance=R5_LAB_PROVISIONAL_CURRICULUM_PROVENANCE;

test('R5 LAB provisional sample builds the existing source contracts using only its included rows',async()=>{
 const data=JSON.parse(await readFile(samplePath,'utf8'));
 const calls=[];
 const fetchImpl=async(url,init={})=>{
  const u=new URL(String(url));calls.push(u.pathname);
  assert.equal(u.origin,'https://uttzuegoegquowakyfoh.supabase.co');
  assert.equal(init.headers.authorization,'Bearer local-synthetic-only');
  assert.equal(init.headers.apikey,'sb_publishable_local_synthetic');
  if(u.pathname.endsWith('/pda'))return Response.json(data.pda);
  if(u.pathname.endsWith('/project_pda'))return Response.json(data.project_pda);
  if(u.pathname.endsWith('/projects_ltg'))return Response.json(data.projects_ltg);
  if(u.pathname.endsWith('/ltg_project_activities'))return Response.json(data.ltg_project_activities);
  assert.fail(`Unexpected local fixture path: ${u.pathname}`);
 };
 const curriculumLookup=createSupabaseCurriculumLookup({
  url:'https://uttzuegoegquowakyfoh.supabase.co',
  publishableKey:'sb_publishable_local_synthetic',
  authorization:'Bearer local-synthetic-only',
  fetchImpl,
  corpusProvenance:provisionalProvenance
 });
 const body={
  grados:[5],pdas:data.pda.map(row=>({pda_id:row.pda_id,grade:5})),
  contexto:'Contexto ficticio y acotado a prueba LAB.',
  situacion_problema:'Solicitud sintética para probar la construcción de fuentes.',
  sesiones:4,minutos:60,methodology_selection:'proyectos_comunitarios',
  teacher_constraints:{students_by_grade:{5:12},reading_profile:'Perfil sintético.',writing_profile:'Perfil sintético.',autonomy_profile:'Perfil sintético.',connectivity:'Sin conexión requerida.',available_resources:['papel','lápices'],supports:['andamiaje docente'],teacher_explicit_constraints:['Muestra provisional LAB.']}
 };
 const result=await buildPipelineSourcesFromProductionRequest(body,{curriculumLookup});
 assert.equal(result.status,'READY_FOR_PIPELINE');
 assert.equal(result.sources.curriculum.corpus_version_or_provenance,provisionalProvenance);
 assert.deepEqual(result.sources.curriculum.pdas.map(row=>row.pda_id),data.pda.map(row=>row.pda_id));
 assert.equal(result.sources.curriculum.ltg.length,1);
 assert.equal(result.sources.curriculum.ltg[0].project_id,'F5-LTG-5-AUL-017');
 assert.equal(result.sources.curriculum.ltg[0].verified_activities.length,6);
 assert.equal(calls.length,4);
});

test('prepared import is target-labelled, transactional, no-overwrite and count-checked',async()=>{
 const sql=await readFile(new URL('../artifacts/multiplan-r5-lab-provisional-sample-v1/IMPORT-LAB-PROVISIONAL.sql',import.meta.url),'utf8');
 assert.match(sql,/Target project_ref must be exactly uttzuegoegquowakyfoh/);
 assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);
 assert.equal((sql.match(/^COMMIT;$/gm)||[]).length,1);
 assert.equal((sql.match(/^INSERT INTO public\.pda\b/gm)||[]).length,8);
 assert.equal((sql.match(/^INSERT INTO public\.projects_ltg\b/gm)||[]).length,1);
 assert.equal((sql.match(/^INSERT INTO public\.project_pda\b/gm)||[]).length,8);
 assert.equal((sql.match(/^INSERT INTO public\.ltg_project_activities\b/gm)||[]).length,6);
 assert.match(sql,/R5_LAB_PROVISIONAL_SAMPLE_IDS_ALREADY_EXIST/);
 assert.match(sql,/R5_LAB_PROVISIONAL_SAMPLE_POSTCHECK_FAILED/);
 assert.doesNotMatch(sql,/\bON\s+CONFLICT\b|\bUPDATE\s+public\./i);
 assert.match(sql,/not an officially certified LTG catalog/i);
});
