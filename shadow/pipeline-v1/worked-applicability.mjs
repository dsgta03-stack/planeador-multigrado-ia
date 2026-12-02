import {workedSemanticMissing} from '../session-graph-v1/authoring.mjs';

// The engine has IDs for its local guardrails, but no exhaustive curricular
// component taxonomy (e.g. ejemplifica or salud/bienestar). Preserve the official
// sentences verbatim instead of inventing IDs or approximating their meaning.
export function workedApplicability(officialText){
 const official=typeof officialText==='string'?officialText:'';
 const official_components=(official.match(/[^.!?]+[.!?]*/g)||[]).map(s=>s.trim()).filter(Boolean);
 const engine_requirements=workedSemanticMissing(official,'');
 if(engine_requirements.includes('INDAGA_SOURCE_OR_OBSERVATION'))engine_requirements.push('INDAGA_OFFICIAL_SCOPE');
 return {official_components,engine_requirements};
}

export const WORKED_APPLICABILITY_INSTRUCTION='La autoridad de aplicabilidad es, en este orden: official_pda completo, applicability.official_components (fragmentos literales que conservan TODAS las conjunciones, finalidades y condiciones del PDA), y applicability.engine_requirements (reglas locales existentes). Evalúa TODOS los componentes sustantivos de cada fragmento, no sólo su verbo inicial. Una condición como "Si es el caso" conserva su carácter condicional; no la conviertas en obligación incondicional ni la omitas cuando corresponde. Los ejemplos narrativos sólo explican cómo evaluar un componente YA aplicable; NUNCA crean componentes nuevos. No exijas socialización, compartir, comunicación, propuesta ni acuerdos cuando no se derivan del PDA oficial o de una regla explícita aplicable. Usa exclusivamente student_action de la misma fila, sin heredar acciones ni aceptar verbos genéricos como desempeño. Para INDAGA_SOURCE_OR_OBSERVATION exige fuente/consulta/observación concreta; para INDAGA_PROCESS_OR_CONTRAST procesamiento o contraste; para INDAGA_TRACEABLE_RECORD registro trazable; para INDAGA_OFFICIAL_SCOPE que la indagación trate realmente el objeto oficial. Exige compartir o proponer sólo cuando sea aplicable. Argumentar exige razones y relaciones observables; describir no demuestra argumentación. Ejemplificar exige ejemplos concretos del objeto oficial. Cada conjunción sustantiva y finalidad del PDA debe cumplirse; marca FAIL si falta alguna. Copia citas literales de student_action para cada componente satisfecho; no concedas PASS por mencionar el PDA ni por repetir sus verbos.';
