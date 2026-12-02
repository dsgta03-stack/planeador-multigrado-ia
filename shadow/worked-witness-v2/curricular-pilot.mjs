// Offline proposed curricular inventory. Not a production import or authority.
import {readFileSync} from 'node:fs';
import {hash,deepFreeze} from '../project-blueprint-v1/contracts.mjs';
import {proposeComponents,evaluateWitnesses,VERSION} from './prototype.mjs';

export const PILOT_VERSION='WORKED_CURRICULAR_PILOT_V1';
const fixture=JSON.parse(readFileSync(new URL('../pipeline-v1/tests/fixtures/worked-observed-2108f54d.json',import.meta.url),'utf8'));
const corpus=JSON.parse(readFileSync(new URL('../project-blueprint-v1/fixtures/official-corpus.json',import.meta.url),'utf8'));
const records=fixture.records.filter(x=>x.kind==='INPUT');

const specifications={
 'F5-SPC-5-040':[
  ['Analiza los beneficios y riesgos generados',
   'Analizar beneficios y riesgos mediante razones y relaciones, no sólo enumerar términos.',
   'Análisis justificativo con efectos diferenciados y su relación con generación y consumo de energía térmica.',
   'El conjunto debe desarrollar beneficios y riesgos; no imponer una matriz exhaustiva de todas las combinaciones.',
   ['Sólo describe calor o aparatos.','Afirma que analizó sin desarrollar razones.']],
  ['en el medio ambiente',
   'Examinar efectos ambientales vinculados al proceso energético analizado.',
   'Efectos ambientales identificados y explicados en el análisis, con su vínculo al proceso.',
   'La mención de sustentabilidad sin efecto ni relación no demuestra análisis.',
   ['Sólo usa la palabra ambiente.','Describe un prototipo sin analizar efectos.']],
  ['en la salud',
   'Examinar efectos sobre la salud, distinguiéndolos de los ambientales.',
   'Análisis de efectos sobre salud y su vínculo con generación o consumo, dentro del análisis integral.',
   'No heredar salud de una conclusión exclusivamente ambiental.',
   ['Omite salud.','Añade salud como etiqueta sin explicar efectos.']],
  ['por la generación y consumo de energía térmica.',
   'Vincular el análisis de beneficios y riesgos con generación y consumo de energía térmica.',
   'Relaciones explicadas que permitan ubicar generación y consumo en el análisis.',
   'Revisar ambos procesos en conjunto, sin exigir experimentos o cálculos no indicados por este PDA.',
   ['Habla sólo de electricidad sin vínculo térmico.','Repite generación y consumo sin desarrollar la relación.']]
 ],
 'F5-SPC-6-026':[
  ['Indaga',
   'Indagar el consumo de energía por actividad mediante fuentes u observaciones concretas.',
   'Registro trazable de datos/fuentes y procesamiento o contraste conforme a las reglas locales existentes.',
   'Conservar la autoridad del PDA completo y las reglas de indagación ya vigentes; no imponer un tipo único de fuente.',
   ['Sólo afirma investiga.','No identifica fuentes, proceso ni registro.']],
  ['calcula el consumo de energía eléctrica, de gas o carbón que se utiliza en cada actividad;',
   'Calcular el consumo por actividad usando datos y un procedimiento identificable.',
   'Datos, procedimiento y consumo obtenido por actividad, con magnitudes/unidades cuando correspondan.',
   'No inventar exigencia de exactitud absoluta ni exigir gas y carbón como combustibles acumulativamente obligatorios; revisar el alcance de eléctrica y de gas o carbón con el docente.',
   ['Sólo identifica aparatos.','Menciona cálculos sin datos ni procedimiento.']],
  ['reconoce y practica acciones concretas para disminuir su consumo',
   'Reconocer y realizar acciones identificables de disminución del consumo.',
   'Acción identificable de ahorro y evidencia pertinente de su práctica; diferenciar reconocimiento, intención y realización.',
   'Un acuerdo o un prototipo no acredita por sí solo la práctica en los dos ámbitos. No exigir un porcentaje medido de reducción: el PDA no lo fija.',
   ['Sólo redacta acuerdos.','Declara cumplimiento pleno.','No describe qué se practica.']],
  ['en casa',
   'Situar la práctica concreta de ahorro en el ámbito de casa.',
   'Descripción específica de qué se practica en casa y registro pertinente a esa práctica.',
   'No exigir fotografías, recibos privados ni datos familiares: admitir evidencia no invasiva y alternativas docentes.',
   ['Sólo propone actuar en casa.','Traslada automáticamente al hogar una práctica escolar.']],
  ['escuela.',
   'Situar la práctica concreta de ahorro en el ámbito escolar.',
   'Descripción específica de qué se practica en la escuela y registro pertinente.',
   'El fragmento hereda la preposición y la acción coordinada del texto completo; no es un requisito aislado de vocabulario.',
   ['Menciona escuela sin acción.','Sólo expone a la comunidad sin acreditar práctica escolar.']]
 ]
};

export function proposedPilot(pda_id){
 const entry=records.find(x=>x.record.pda_id===pda_id);
 if(!entry)throw Error('PILOT_PDA_NOT_AVAILABLE');
 const official=entry.record.official_pda_text;
 const matched=corpus.pdas.find(p=>p.pda_id===pda_id&&p.verification_status==='Verificado'&&p.pda_official===official);
 const inventory=proposeComponents(official,specifications[pda_id].map(x=>x[0]));
 const obligations=inventory.components.map((c,i)=>({component_id:c.component_id,official_span:c.span,
  observable_action:specifications[pda_id][i][1],required_evidence:specifications[pda_id][i][2],
  minimum_conditions:specifications[pda_id][i][3],insufficiency:specifications[pda_id][i][4]}));
 const pilot={version:PILOT_VERSION,witness_version:VERSION,pda_id,grade:entry.record.grade,
  official_pda_text:official,official_text_hash:hash(official),inventory,obligations,
  source:{status:matched?'LOCAL_VERIFIED_EXPORT_MATCH':'EXECUTION_TEXT_PENDING_CORPUS_VERIFICATION',
   local_export:'shadow/project-blueprint-v1/fixtures/official-corpus.json',
   local_export_provenance:corpus.provenance,execution_log:fixture.provenance.log,line:entry.line,
   request_id:entry.record.request_id,critical_input_hash:entry.record.input_hash},
  review:{status:'PENDING_TEACHER_REVIEW',canonical:false,reviewer:null,reviewed_inventory_hash:null},
  evidence_stage_policy:{
   intent:'Declaración o acuerdo: no demuestra ejecución.',
   design:'Acción ejecutable y evidencia prevista: se evalúa el diseño, no se afirma que ya ocurrió.',
   execution:'Registro auténtico de la práctica o análisis realizado, con procedencia y contexto.',
   result:'Resultado observado: no se infiere de intención ni se exige una mejora cuantificada inexistente en el PDA.'
  }};
 return deepFreeze({...pilot,inventory_hash:hash(pilot)});
}

// Source verification and teacher-review gates are separate from the witness
// experiment; importing a proposed pilot can never turn it into authority.
export function evaluatePilot(record,pilot,options={}){
 if(!record?.inventory||!pilot?.inventory||pilot?.version!==PILOT_VERSION||record?.claim?.pda_id!==pilot.pda_id||
  record?.claim?.official_pda!==pilot.official_pda_text||hash(record?.inventory)!==hash(pilot.inventory)){
  return deepFreeze({version:PILOT_VERSION,status:'NOT_EVALUABLE',production_approval:false,reason:'PILOT_BINDING_MISMATCH'});
 }
 const witness=evaluateWitnesses(record,options);
 return deepFreeze({version:PILOT_VERSION,status:'NOT_EVALUABLE',production_approval:false,
  reason:pilot.source.status!=='LOCAL_VERIFIED_EXPORT_MATCH'?'OFFICIAL_SOURCE_NOT_LOCALLY_VERIFIED':'TEACHER_REVIEW_NOT_IMPLEMENTED',
  inventory_hash:pilot.inventory_hash,witness});
}

export function humanReviewForm(pilot){
 return deepFreeze({version:PILOT_VERSION,status:'PENDING',inventory_hash:pilot.inventory_hash,
  official_text_hash:pilot.official_text_hash,source_check:{status:'PENDING',reference:null},
  reviewer:{name_or_local_identifier:null,role:null,date:null},
  decisions:pilot.obligations.map(o=>({component_id:o.component_id,decision:'PENDING',
   allowed_decisions:['KEEP','REVISE','REMOVE'],official_reference:null,justification:null,
   false_requirement_check:null,evidence_stage_check:null})),
  relations:{mandatory_alternative_conditional:'PENDING',scope_of_conjunctions:'PENDING'},
  decision_effect:'DOCUMENTATION_ONLY_NO_AUTOMATIC_AUTHORITY'});
}
