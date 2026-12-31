import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import {
  directContext,
  assembleDirect,
  DIRECT_CONTRACT_V3,
  DIRECT_CONTRACT_V3_1,
  DIRECT_CONTRACT_V3_2,
  DIRECT_VALIDATION_POLICY,
  inferTeacherCount,
  allocateSessionTimeBudget,
  buildSessionTimeBudget,
  buildMissionScheduleText,
  resolveSessionAutonomousSchedule,
  humanizeLtgRefs,
} from '../lib/consolidation-r1/direct-plan.mjs';
import { createMultiplanDocx } from '../lib/v0124/docx-export.mjs';
import { renderTeacherSessions } from '../lib/consolidation-r1/ui/teacher-presentation-ui.mjs';
import { RESULT_GUARD } from '../lib/consolidation-r1/ui/result-guard-ui.mjs';

function makeSources({
  grades = [1, 2, 3, 4, 5, 6],
  sessions = 3,
  minutes = 50,
  context = 'Escuela primaria unitaria rural multigrado, un solo docente.',
  problem = 'Dificultades de lectura compartida y escritura con sentido comunicativo.',
  students = null,
  methodology = 'aprendizaje_servicio',
  operations = ['PUNTO_DE_PARTIDA', 'ORGANICEMOS_ACTIVIDADES', 'COMPARTIMOS_Y_EVALUAMOS'],
  selectedGrades = null,
  ltg = [],
} = {}) {
  const pdas = (selectedGrades || grades).map(g => ({
    pda_id: `PDA-${g}`,
    grade: g,
    field: 'Lenguajes',
    content_official: `Contenido oficial de Lenguajes ${g}.º`,
    pda_official: `Desempeño oficial de lectura y escritura para ${g}.º grado.`,
    verification_status: 'verificado',
  }));
  const students_by_grade = students || Object.fromEntries(grades.map((g, i) => [g, 3 + i]));
  return {
    constraints: {
      grades,
      selected_pda_ids: pdas.map(p => p.pda_id),
      requested_sessions: sessions,
      minutes_per_session: minutes,
      original_context: context,
      original_problem: problem,
      students_by_grade,
      reading_profile: 'Heterogénea: niveles presilábico, silábico y alfabético.',
      writing_profile: 'Heterogénea con apoyo para consolidación.',
      autonomy_profile: 'Variable según grado y madurez lectora.',
      connectivity: 'Sin internet',
      available_resources: ['Pizarrón', 'Tarjetas', 'Cuadernos', 'Biblioteca de aula'],
      supports: [],
      teacher_explicit_constraints: [],
    },
    curriculum: { pdas, ltg },
    methodology: { selected_id: methodology, required_operations: operations },
  };
}

function makeTask(grade, pdaKeys) {
  return {
    grado: grade,
    pda: pdaKeys,
    accion: `Dinámica diferenciada de oralidad y lectura guiada para ${grade}.º grado.`,
    evidencia: `Producción observable específica de ${grade}.º`,
    criterio: `Muestra avance concreto en ${grade}.º`,
    retro: `Si logra el criterio, orienta a ampliar su argumento; si requiere apoyo, retoma el modelo.`,
  };
}

function makeV3Plan({
  grades = [1, 2, 3, 4, 5, 6],
  sessions = 3,
  rotationGroups,
  missions,
  phaseNames = null,
  pdaKeysForGrade = g => [`P${grades.indexOf(g) + 1}`],
  librosForSession = () => [],
  customDocente = null,
}) {
  return {
    titulo: 'Biblioteca viva multigrado',
    proposito: 'Fortalecer la lectura compartida y producción de textos con sentido comunitario.',
    producto: 'Antología sonora y escrita de relatos locales para las familias.',
    destinatarios: 'Estudiantes, docentes y familias de la comunidad rural.',
    valoracion: 'Valorar avances con observación directa y lista sencilla de impacto lector.',
    alcance_curricular: grades.map((g, idx) => ({
      pda: `P${idx + 1}`,
      trabajado_en_proyecto: `Se aborda comprensión y producción situada en ${g}.º.`,
      continuidad_posterior: `Ampliar con otros géneros textuales después del proyecto en ${g}.º.`,
    })),
    sesiones: Array.from({ length: sessions }, (_, i) => ({
      momento: phaseNames ? phaseNames[i] : `Exploración y creación ${i + 1}`,
      meta: `Avanzar en la lectura y escritura compartida durante la sesión ${i + 1}.`,
      recursos: ['Pizarrón', 'Tarjetas', 'Cuadernos', 'Biblioteca de aula'],
      inicio: 'Lectura breve en voz alta por el docente para activar ideas y modelar la consigna.',
      rotaciones: rotationGroups.map((group, ri) => ({
        directa: group,
        docente: customDocente ? customDocente(i, ri, group) : `Acompaña a ${group.map(g => `${g}.º`).join(', ')} con preguntas y modelado.`,
        tareas: group.map(g => makeTask(g, pdaKeysForGrade(g))),
      })),
      trabajo_autonomo: missions,
      colaboracion: 'Intercambio final de hallazgos entre grados.',
      apoyos: 'Consignas visuales en pizarrón, bancos de palabras y pareja tutora en el mismo salón.',
      libros: librosForSession(i),
      cierre: 'Puesta en común breve sobre lo logrado y preparación de la siguiente sesión.',
      avance: `Avance esperado de la sesión ${i + 1}.`,
      producto_parcial: `Producto parcial previsto ${i + 1}.`,
      prepara_siguiente: i < sessions - 1 ? `Prepara la sesión ${i + 2}.` : 'Enlaza con la presentación comunitaria final.',
    })),
    instrumento: {
      titulo: 'Rúbrica formativa de lectoescritura multigrado',
      tipo: 'Rúbrica analítica',
      criterios: [
        {
          criterio: 'Comprensión y producción con sentido comunicativo',
          pda: grades.map((_, idx) => `P${idx + 1}`),
          inicial: 'Reconoce elementos aislados con acompañamiento.',
          en_desarrollo: 'Comprende ideas centrales y produce borradores guiados.',
          logrado: 'Comprende e integra ideas claras en su producción.',
          destacado: 'Argumenta con claridad y apoya a sus compañeros.',
        },
      ],
    },
  };
}

test('inferTeacherCount always enforces 1 teacher regardless of school organization or explicit count', () => {
  assert.equal(inferTeacherCount({ grades: [1, 2, 3, 4, 5, 6], original_context: 'Escuela primaria unitaria rural.' }), 1);
  assert.equal(inferTeacherCount({ grades: [1, 2, 3, 4, 5, 6], original_context: 'Escuela bidocente con dos docentes.' }), 1);
  assert.equal(inferTeacherCount({ grades: [1, 2, 3, 4, 5, 6], original_context: 'Escuela tridocente rural.' }), 1);
  assert.equal(inferTeacherCount({ grades: [1, 2, 3, 4, 5, 6], original_context: 'Escuela de organización completa.' }), 1);
  assert.equal(inferTeacherCount({ grades: [1, 3, 6], original_context: 'Primaria', teacher_count: 2 }), 1);
  assert.equal(inferTeacherCount({ grades: [4, 5], original_context: 'Escuela tetradocente', docentes: 4 }), 1);
});

test('V2.3 multigrade scenarios: unitaria 6g, bidocente, tridocente, monogrado, non-consecutive grades, heterogeneous levels', async () => {
  // 1. Unitaria 6 grades with multi-rotation continuing missions, cross-grade pairs [1,6] and common differentiated tasks
  const uniSources = makeSources({
    grades: [1, 2, 3, 4, 5, 6],
    sessions: 3,
    minutes: 50,
    context: 'Primaria unitaria rural, un solo docente.',
    students: { 1: 2, 2: 4, 3: 3, 4: 5, 5: 6, 6: 4 },
  });
  const uniCtx = directContext(uniSources, []);
  assert.equal(uniCtx.prompt.docentes, 1);
  assert.equal(uniCtx.prompt.presupuesto_tiempo.inicio_min + uniCtx.prompt.presupuesto_tiempo.rotaciones_min.reduce((a, b) => a + b, 0) + uniCtx.prompt.presupuesto_tiempo.cierre_min, 50);

  const uniPlan = assembleDirect(uniCtx, randomUUID(), makeV3Plan({
    grades: [1, 2, 3, 4, 5, 6],
    rotationGroups: [[1, 2], [3, 4], [5, 6]],
    missions: [
      {
        titulo: 'Taller de tarjetas silábicas y lectura en pareja',
        grados: [1, 6],
        agrupamiento: 'Parejas tutoras intergrado (6.º apoya a 1.º cuando no están en directa)',
        cuando: 'mientras_esperan',
        consigna: 'Armar tarjetas ilustradas de palabras clave y practicar lectura en voz baja.',
        materiales: ['Tarjetas', 'Biblioteca de aula'],
        inicio_y_continuidad: 'Inicia desde el ejemplo del pizarrón y continúa en las rotaciones libres.',
        evidencia: 'Colección de tarjetas clasificadas.',
        extension: 'Crear una oración oral con dos tarjetas.',
        apoyo_rezago: 'Banco de pictogramas, sílabas móviles y apoyo lector del compañero mayor.',
      },
      {
        titulo: 'Exploración guiada de relatos locales',
        grados: [2, 3, 4, 5],
        agrupamiento: 'Actividad común diferenciada por nivel lector',
        cuando: 'mientras_esperan',
        consigna: 'Leer un relato breve de la biblioteca e identificar personaje, problema y enseñanza.',
        materiales: ['Biblioteca de aula', 'Cuadernos'],
        inicio_y_continuidad: 'Se mantiene continua durante dos rotaciones consecutivas sin interrupciones.',
        evidencia: 'Ficha gráfica o escrita diferenciada.',
        extension: 'Preparar una pregunta oral para compartir en el cierre.',
        apoyo_rezago: 'Lectura compartida con guion de tres viñetas y palabras clave.',
      },
    ],
  }));
  assert.equal(uniPlan.traceability.contract_version, DIRECT_CONTRACT_V3);
  assert.equal(uniPlan.teacher_count, 1);
  // Every non-direct grade must be covered in every rotation AND continuing missions must be flagged
  const s1Matrix = uniPlan.teacher_presentation.sessions[0].schedule_matrix;
  assert.equal(s1Matrix.length, 5); // opening + 3 rotations + closure
  const r2Matrix = s1Matrix[2];
  assert.equal(r2Matrix.kind, 'rotation');
  const r2CoveredGrades = r2Matrix.autonomous_assignments.flatMap(a => a.grades).sort((a, b) => a - b);
  assert.deepEqual(r2CoveredGrades, [1, 2, 5, 6]);
  assert.ok(r2Matrix.autonomous_assignments.some(a => a.continuing === true));

  // Verify rubric grades were derived deterministically from pda[]
  assert.deepEqual(uniPlan.teacher_presentation.direct.instrument.criterios[0].grados, [1, 2, 3, 4, 5, 6]);

  // 2. Bidocente (2 teachers, 6 grades, 2 blocks of 3 grades)
  const biSources = makeSources({
    grades: [1, 2, 3, 4, 5, 6],
    sessions: 2,
    minutes: 50,
    context: 'Primaria bidocente rural con dos docentes.',
    operations: ['PUNTO_DE_PARTIDA', 'COMPARTIMOS_Y_EVALUAMOS'],
  });
  const biCtx = directContext(biSources, []);
  assert.equal(biCtx.prompt.docentes, 1);
  assert.deepEqual(biCtx.prompt.presupuesto_tiempo.bloques_sugeridos, [[1, 2], [3, 4], [5, 6]]);
  const biPlan = assembleDirect(biCtx, randomUUID(), makeV3Plan({
    grades: [1, 2, 3, 4, 5, 6],
    sessions: 2,
    rotationGroups: [[1, 2, 3], [4, 5, 6]],
    missions: [
      {
        titulo: 'Lectura autónoma por ciclos',
        grados: [1, 2, 3, 4, 5, 6],
        agrupamiento: 'Dos equipos grandes por ciclo',
        cuando: 'mientras_esperan',
        consigna: 'Seleccionar y comentar un texto de la biblioteca de aula.',
        materiales: ['Biblioteca de aula'],
        inicio_y_continuidad: 'Inicia al comenzar la rotación alterna.',
        evidencia: 'Nota o dibujo de ideas clave.',
        extension: 'Sugerir una pregunta para la plenaria.',
        apoyo_rezago: 'Lectura acompañada con tarjeta de preguntas visuales.',
      },
    ],
  }));
  assert.equal(biPlan.teacher_count, 1);
  assert.equal(biPlan.teacher_presentation.sessions[0].schedule_matrix.length, 4);

  // 3. School labeled tridocente still generates for 1 teacher in MULTIPLAN
  const triSources = makeSources({
    grades: [1, 2, 3, 4, 5, 6],
    sessions: 2,
    minutes: 50,
    context: 'Escuela tridocente rural con tres docentes.',
    operations: ['PUNTO_DE_PARTIDA', 'COMPARTIMOS_Y_EVALUAMOS'],
  });
  const triCtx = directContext(triSources, []);
  assert.equal(triCtx.prompt.docentes, 1);
  const triPlan = assembleDirect(triCtx, randomUUID(), makeV3Plan({
    grades: [1, 2, 3, 4, 5, 6],
    sessions: 2,
    rotationGroups: [[1, 2, 3, 4, 5, 6]],
    missions: [],
  }));
  assert.equal(triPlan.teacher_count, 1);
  assert.equal(triPlan.teacher_presentation.sessions[0].schedule_matrix[1].autonomous_summary, 'Atención directa simultánea a todos los grados');

  // 4. Single grade (monogrado): 1 block, trabajo_autonomo: []
  const monoSources = makeSources({
    grades: [3],
    sessions: 2,
    minutes: 45,
    context: 'Grupo único de tercer grado.',
    operations: ['PUNTO_DE_PARTIDA', 'COMPARTIMOS_Y_EVALUAMOS'],
  });
  const monoCtx = directContext(monoSources, []);
  assert.equal(monoCtx.prompt.docentes, 1);
  assert.deepEqual(monoCtx.prompt.presupuesto_tiempo.bloques_sugeridos, [[3]]);
  const monoPlan = assembleDirect(monoCtx, randomUUID(), makeV3Plan({
    grades: [3],
    sessions: 2,
    rotationGroups: [[3]],
    missions: [],
  }));
  assert.equal(monoPlan.teacher_presentation.sessions[0].total_minutes, 45);
  assert.equal(monoPlan.teacher_presentation.sessions[0].schedule_matrix[1].minutes + monoPlan.teacher_presentation.sessions[0].schedule_matrix[0].minutes + monoPlan.teacher_presentation.sessions[0].schedule_matrix[2].minutes, 45);

  // 5. Non-consecutive grades [1, 3, 6]
  const nonConsec = makeSources({
    grades: [1, 3, 6],
    sessions: 2,
    minutes: 50,
    context: 'Aula multigrado con primero, tercero y sexto.',
    operations: ['PUNTO_DE_PARTIDA', 'COMPARTIMOS_Y_EVALUAMOS'],
  });
  const ncCtx = directContext(nonConsec, []);
  const ncBudget = buildSessionTimeBudget(50, [1, 3, 6], 1);
  assert.deepEqual(ncBudget.grupos, [[1], [3], [6]]);
  const ncPlan = assembleDirect(ncCtx, randomUUID(), makeV3Plan({
    grades: [1, 3, 6],
    sessions: 2,
    rotationGroups: [[1], [3, 6]],
    missions: [
      {
        titulo: 'Misión de lectura previa',
        grados: [3, 6],
        agrupamiento: 'Trabajo en parejas entre 3.º y 6.º',
        cuando: 'antes_de_directa',
        consigna: 'Explorar títulos y anticipar de qué trata el texto.',
        materiales: ['Biblioteca de aula'],
        inicio_y_continuidad: 'Se realiza antes de reunirse con el docente.',
        evidencia: 'Lista de predicciones.',
        extension: 'Escribir una pregunta nueva.',
        apoyo_rezago: 'Lectura guiada por el compañero de 6.º.',
      },
      {
        titulo: 'Misión de práctica posterior',
        grados: [1],
        agrupamiento: 'Individual con apoyo visual',
        cuando: 'despues_de_directa',
        consigna: 'Clasificar tarjetas de palabras trabajadas con el docente.',
        materiales: ['Tarjetas'],
        inicio_y_continuidad: 'Comienza después de la atención directa de la rotación 1.',
        evidencia: 'Tarjetas ordenadas.',
        extension: 'Leer las tarjetas en voz baja a un compañero.',
        apoyo_rezago: 'Tarjetas con imagen y letra inicial resaltada.',
      },
    ],
  }));
  assert.deepEqual(ncPlan.teacher_presentation.sessions[0].schedule_matrix[1].autonomous_assignments[0].grades, [3, 6]);
  assert.deepEqual(ncPlan.teacher_presentation.sessions[0].schedule_matrix[2].autonomous_assignments[0].grades, [1]);

  // Verify Word output and HTML render on unitaria plan
  const docxBuf = await createMultiplanDocx(uniPlan);
  const xml = await (await JSZip.loadAsync(docxBuf, { checkCRC32: true })).file('word/document.xml').async('string');
  assert.ok(xml.includes('Vista rápida de la sesión'));
  assert.ok(xml.includes('Misiones de trabajo autónomo'));
  assert.ok(xml.includes('continúa'));
  assert.ok(xml.includes('Apoyo para rezago'));
  assert.ok(xml.includes('Docentes'));
  assert.ok(!xml.includes('</w:tbl><w:tbl>'));
  const html = renderTeacherSessions(uniPlan.teacher_presentation);
  assert.ok(html.includes('Vista rápida de la sesión (Matriz operativa)'));
  assert.ok(html.includes('Misiones de trabajo autónomo'));
  assert.ok(RESULT_GUARD.includes('left:12px;bottom:52px;'));
});

test('no auto-assigned methodology phase, no auto-attributed PDA on preparatory task, and pedagogical dependency checks', () => {
  const sources = makeSources({
    grades: [1, 2, 3],
    sessions: 3,
    minutes: 50,
    operations: ['PUNTO_DE_PARTIDA', 'ORGANICEMOS_ACTIVIDADES', 'COMPARTIMOS_Y_EVALUAMOS'],
  });
  const ctx = directContext(sources, []);
  const prepPlan = makeV3Plan({
    grades: [1, 2, 3],
    sessions: 3,
    phaseNames: ['Exploración inicial libre', 'Diseño del proyecto', 'Cierre comunitario'],
    rotationGroups: [[1], [2], [3]],
    // Session 0 uses preparatory pda: [] for grade 1; grades 2 and 3 cover their PDAs later
    missions: [
      {
        titulo: 'Misión general',
        grados: [1, 2, 3],
        agrupamiento: 'Equipos',
        cuando: 'mientras_esperan',
        consigna: 'Organizar materiales y registrar ideas.',
        materiales: ['Cuadernos'],
        inicio_y_continuidad: 'Continúa entre rotaciones.',
        evidencia: 'Notas breves.',
        extension: 'Revisar ortografía.',
        apoyo_rezago: 'Usar pictogramas.',
      },
    ],
  });
  // Make grade 1 task in session 1 preparatory (pda: []) while covered in sessions 2 and 3
  prepPlan.sesiones[0].rotaciones[0].tareas[0].pda = [];
  const assembled = assembleDirect(ctx, randomUUID(), prepPlan);
  // Phase was NOT overwritten with 'Punto de partida'
  assert.equal(assembled.teacher_presentation.sessions[0].phase, 'Exploración inicial libre');
  // Preparatory task preserved empty pda_ids (NO auto-attribution)
  assert.deepEqual(assembled.teacher_presentation.sessions[0].activity_blocks[0].direct_tasks[0].pda_ids, []);

  // Dependency violation WITH explicit pedagogical prior-direct dependency: MUST remain blocked (NOT reconciled!)
  const realDepAfter = makeV3Plan({
    grades: [1, 2, 3],
    sessions: 1,
    rotationGroups: [[1], [2], [3]],
    missions: [
      { titulo: 'A', grados: [1, 2], agrupamiento: 'Par', cuando: 'mientras_esperan', consigna: 'Explorar tarjetas.', materiales: ['Cuadernos'], inicio_y_continuidad: 'Continúa.', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
      { titulo: 'B', grados: [3], agrupamiento: 'Ind', cuando: 'despues_de_directa', consigna: 'Aplica el modelo recién explicado por el docente en la atención directa.', materiales: ['Cuadernos'], inicio_y_continuidad: 'Al terminar con el docente.', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
    ],
  });
  assert.throws(() => resolveSessionAutonomousSchedule(realDepAfter.sesiones[0], [1, 2, 3], 1), { code: 'DIRECT_AUTONOMOUS_COVERAGE' });

  // Unambiguous label mismatch WITHOUT real prior-direct dependency -> deterministic, auditable reconciliation!
  const labelMismatch = makeV3Plan({
    grades: [1, 2, 3],
    sessions: 1,
    rotationGroups: [[1], [2], [3]],
    missions: [
      { titulo: 'A', grados: [2, 3], agrupamiento: 'Par', cuando: 'mientras_esperan', consigna: 'Observar ilustraciones.', materiales: ['Cuadernos'], inicio_y_continuidad: 'Inicia al comenzar la sesión.', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
      { titulo: 'B', grados: [1], agrupamiento: 'Ind', cuando: 'antes_de_directa', consigna: 'Clasificar tarjetas conocidas.', materiales: ['Cuadernos'], inicio_y_continuidad: 'Inicia al arrancar la sesión y se mantiene constante.', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
    ],
  });
  const beforeMismatch = JSON.stringify(labelMismatch);
  const reconciledSched = resolveSessionAutonomousSchedule(labelMismatch.sesiones[0], [1, 2, 3], 1);
  assert.equal(JSON.stringify(labelMismatch), beforeMismatch);
  assert.equal(reconciledSched.autonomous_adjustments.length, 1);
  assert.equal(reconciledSched.autonomous_adjustments[0].mission_id, 'M2');
  assert.equal(reconciledSched.autonomous_adjustments[0].original_when, 'antes_de_directa');
  assert.equal(reconciledSched.autonomous_adjustments[0].resolved_when, 'mientras_esperan');
  assert.equal(reconciledSched.autonomous_adjustments[0].reason, 'UNIQUE_AUTONOMOUS_MISSION_CONTINUOUS_RECONCILIATION');

  // Ambiguous grade (appears in 2 missions) -> MUST remain blocked!
  const ambiguousAuto = makeV3Plan({
    grades: [1, 2, 3],
    sessions: 1,
    rotationGroups: [[1], [2], [3]],
    missions: [
      { titulo: 'A', grados: [1, 2], agrupamiento: 'Par', cuando: 'mientras_esperan', consigna: 'x', materiales: ['Cuadernos'], inicio_y_continuidad: 'x', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
      { titulo: 'B', grados: [3], agrupamiento: 'Ind', cuando: 'despues_de_directa', consigna: 'x', materiales: ['Cuadernos'], inicio_y_continuidad: 'x', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
      { titulo: 'C', grados: [3], agrupamiento: 'Ind', cuando: 'despues_de_directa', consigna: 'y', materiales: ['Cuadernos'], inicio_y_continuidad: 'y', evidencia: 'y', extension: 'y', apoyo_rezago: 'y' },
    ],
  });
  assert.throws(() => resolveSessionAutonomousSchedule(ambiguousAuto.sesiones[0], [1, 2, 3], 1), { code: 'DIRECT_AUTONOMOUS_COVERAGE' });

  // Missing grade completely from trabajo_autonomo -> DIRECT_AUTONOMOUS_COVERAGE
  const missingGradeAuto = makeV3Plan({
    grades: [1, 2, 3],
    sessions: 1,
    rotationGroups: [[1], [2], [3]],
    missions: [
      { titulo: 'A', grados: [1, 2], agrupamiento: 'Par', cuando: 'mientras_esperan', consigna: 'x', materiales: ['Cuadernos'], inicio_y_continuidad: 'x', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
    ],
  });
  assert.throws(() => resolveSessionAutonomousSchedule(missingGradeAuto.sesiones[0], [1, 2, 3], 1), { code: 'DIRECT_AUTONOMOUS_COVERAGE' });
});

test('humanizeLtgRefs replaces valid L#A# codes and rejects invented codes; catalog v5 filter drops orphans only', () => {
  const ltg = [
    {
      project_id: 'proj1',
      grade: 1,
      book: 'Proyectos de Aula',
      scenario: 'Aula',
      name: 'Nombrario del grupo',
      pages: { start: 18, end: 25 },
      related_contents: 'Escritura de nombres.',
      purpose: 'Elaborar un nombrario escolar.',
      central_product: 'Nombrario ilustrado.',
      verified_pda_links: ['PDA-1'],
      verified_activities: [
        {
          activity_id: 'orphan1',
          activity_order: 1,
          title: 'Planificamos',
          verification_status: 'verified',
          page_start: 18,
          page_end: 19,
          summary: 'Momento «Planificamos» del proyecto «Nombrario del grupo», delimitado conforme a los encabezados y páginas impresas del Libro de Texto Gratuito.',
          guiding_questions: '',
          evidence_or_record: '',
          materials: '',
          organization: 'Plenaria',
          product_contribution: 'Propósito/producto del LTG: Nombrario',
        },
        {
          activity_id: 'keep1',
          activity_order: 2,
          title: 'Nos acercamos',
          verification_status: 'verified',
          page_start: 20,
          page_end: 22,
          summary: 'Momento «Nos acercamos» del proyecto «Nombrario del grupo», delimitado conforme a los encabezados y páginas impresas del Libro de Texto Gratuito.',
          guiding_questions: '¿Qué letras aparecen en tu nombre?',
          evidence_or_record: 'Tabla comparativa de letras iniciales.',
          materials: '',
          organization: 'Parejas',
          product_contribution: '',
        },
      ],
    },
    {
      project_id: 'proj2',
      grade: 2,
      book: 'Proyectos Comunitarios',
      scenario: 'Comunitario',
      name: 'Relatos del barrio',
      pages: { start: 40, end: 48 },
      related_contents: 'Oralidad.',
      purpose: 'Recopilar historias locales.',
      central_product: 'Cuaderno de relatos.',
      verified_pda_links: ['PDA-2'],
      verified_activities: [
        {
          activity_id: 'only_orphan',
          activity_order: 1,
          title: 'Difundimos',
          verification_status: 'verified',
          page_start: 47,
          page_end: 48,
          summary: 'Momento «Difundimos» del proyecto «Relatos del barrio», delimitado conforme a los encabezados y páginas impresas del Libro de Texto Gratuito.',
          guiding_questions: '',
          evidence_or_record: '',
          materials: '',
          organization: '',
          product_contribution: '',
        },
      ],
    },
  ];
  const sources = makeSources({ grades: [1, 2], sessions: 1, minutes: 50, ltg, operations: ['PUNTO_DE_PARTIDA'] });
  const ctx = directContext(sources, [
    { project_id: 'proj1', pda_id: 'PDA-1' },
    { project_id: 'proj2', pda_id: 'PDA-2' },
  ]);
  // Orphan activity excluded; boilerplate summary activity with real questions/evidence KEPT
  assert.equal(ctx.prompt.libros[0].actividades.length, 1);
  assert.equal(ctx.prompt.libros[0].actividades[0].ref, 'L1A1');
  assert.equal(ctx.prompt.libros[0].actividades[0].titulo, 'Nos acercamos');
  // Project whose ALL activities are orphan retains general project-level ref
  assert.equal(ctx.prompt.libros[1].actividades.length, 1);
  assert.equal(ctx.prompt.libros[1].actividades[0].ref, 'L2');
  assert.ok(ctx.prompt.libros[1].actividades[0].nota_catalogo);

  const humanized = humanizeLtgRefs('Retoma la pregunta detonadora de L1A1 y contrasta con L2.', ctx.refs);
  assert.equal(
    humanized,
    'Retoma la pregunta detonadora de LTG Proyectos de Aula, «Nombrario del grupo» (Nos acercamos, pp. 20–22) y contrasta con LTG Proyectos Comunitarios, «Relatos del barrio» (pp. 40–48).'
  );
  assert.throws(() => humanizeLtgRefs('Usa L9A9 para cerrar.', ctx.refs), { code: 'DIRECT_LTG_REFERENCE' });

  // Inside assembleDirect, leaked valid L1A1 code in teacher prose is humanized automatically
  const v3 = makeV3Plan({
    grades: [1, 2],
    sessions: 1,
    rotationGroups: [[1], [2]],
    missions: [
      { titulo: 'Lectura', grados: [1, 2], agrupamiento: 'Individual', cuando: 'mientras_esperan', consigna: 'Usar L1A1 como guía.', materiales: ['Cuadernos'], inicio_y_continuidad: 'Continúa.', evidencia: 'Lista.', extension: 'Compartir.', apoyo_rezago: 'Tarjetas.' },
    ],
    librosForSession: () => [{ ref: 'L1A1', modo: 'adaptado', adaptacion: 'Usar la pregunta inicial.' }],
    customDocente: () => 'Comenta con el grupo la actividad L1A1.',
  });
  const plan = assembleDirect(ctx, randomUUID(), v3);
  assert.ok(!JSON.stringify(plan.teacher_presentation).includes('L1A1'));
  assert.ok(plan.teacher_presentation.sessions[0].activity_blocks[0].narrative.includes('Nombrario del grupo'));
  assert.ok(plan.teacher_presentation.sessions[0].autonomous_missions[0].consigna.includes('pp. 20–22'));
});

test('allocateSessionTimeBudget enforces exact sums for arbitrary rotation counts', () => {
  for (const mins of [30, 40, 45, 50, 60, 90]) {
    for (const rots of [1, 2, 3, 4]) {
      const a = allocateSessionTimeBudget(mins, rots);
      assert.equal(a.inicio + a.rotaciones.reduce((s, v) => s + v, 0) + a.cierre, mins);
      assert.ok(a.inicio >= 3 && a.cierre >= 3 && a.rotaciones.every(v => v >= 5));
    }
  }
  assert.throws(() => allocateSessionTimeBudget(20, 6), { code: 'DIRECT_TIMING' });
});

test('V2.3.1 requiere_directa_previa: continuous by default, explicit dependencies respected and never bypassed', () => {
  const sources = makeSources({ grades: [1, 2, 3, 4], sessions: 2, minutes: 50, operations: ['PUNTO_DE_PARTIDA', 'COMPARTIMOS_Y_EVALUAMOS'] });
  const ctx = directContext(sources, []);
  const v31 = {
    titulo: 'Círculo de lectura V2.3.1',
    proposito: 'Fortalecer lectura compartida.',
    producto: 'Antología comunitaria.',
    destinatarios: 'Estudiantes y familias.',
    valoracion: 'Valoración formativa prevista.',
    alcance_curricular: [1, 2, 3, 4].map(g => ({ pda: `P${g}`, trabajado_en_proyecto: `Trabajo ${g}`, continuidad_posterior: `Continuidad ${g}` })),
    sesiones: [0, 1].map(i => ({
      momento: i ? 'Compartimos y evaluamos' : 'Punto de partida',
      meta: `Meta ${i + 1}`,
      recursos: ['Pizarrón', 'Cuadernos'],
      inicio: 'Apertura común.',
      rotaciones: [[1, 2], [3, 4]].map(group => ({
        directa: group,
        docente: `Atiende a ${group.join(', ')}`,
        tareas: group.map(g => makeTask(g, [`P${g}`])),
      })),
      trabajo_autonomo: [
        // 1.º y 2.º reciben directa en R1 -> pueden tener misión posterior explícita (true)
        { titulo: 'Consolidación guiada', grados: [1, 2], agrupamiento: 'Parejas', requiere_directa_previa: true, consigna: 'Aplica lo modelado con el docente.', materiales: ['Cuadernos'], inicio_y_continuidad: 'Después de R1.', evidencia: 'Tarjetas.', extension: 'Compartir oralmente.', apoyo_rezago: 'Tarjetas visuales.' },
        // 3.º y 4.º esperan R2 -> misión continua por defecto (false)
        { titulo: 'Lectura exploratoria', grados: [3, 4], agrupamiento: 'Equipos', requiere_directa_previa: false, consigna: 'Explorar títulos y anticipar ideas.', materiales: ['Biblioteca de aula'], inicio_y_continuidad: 'Desde el inicio.', evidencia: 'Predicciones.', extension: 'Anotar una pregunta.', apoyo_rezago: 'Guía visual.' },
      ],
      colaboracion: 'Intercambio final.',
      apoyos: 'Tarjetas y pizarrón.',
      libros: [],
      cierre: 'Cierre común.',
      avance: `Avance ${i + 1}`,
      producto_parcial: `Producto ${i + 1}`,
      prepara_siguiente: i ? 'Cierra.' : 'Prepara sesión 2.',
    })),
    instrumento: {
      titulo: 'Rúbrica V2.3.1',
      tipo: 'Rúbrica',
      criterios: [{ criterio: 'Comprensión', pda: ['P1', 'P2', 'P3', 'P4'], inicial: 'I', en_desarrollo: 'D', logrado: 'L', destacado: 'S' }],
    },
  };
  const assembled = assembleDirect(ctx, randomUUID(), v31);
  assert.equal(assembled.traceability.contract_version, DIRECT_CONTRACT_V3_1);
  assert.equal(assembled.traceability.autonomous_adjustments, undefined);
  assert.deepEqual(assembled.teacher_presentation.sessions[0].schedule_matrix[1].autonomous_assignments[0].grades, [3, 4]);
  assert.deepEqual(assembled.teacher_presentation.sessions[0].schedule_matrix[2].autonomous_assignments[0].grades, [1, 2]);

  // Explicit dependency (true) WITHOUT prior direct or fallback false mission MUST fail (never bypassed!)
  const badV31 = structuredClone(v31);
  badV31.sesiones[0].trabajo_autonomo[1].requiere_directa_previa = true;
  assert.throws(() => resolveSessionAutonomousSchedule(badV31.sesiones[0], [1, 2, 3, 4], 1), { code: 'DIRECT_AUTONOMOUS_COVERAGE' });

  // Both false (before direct) and true (after direct) on same grade across 3 rotations
  const threeRotSession = {
    rotaciones: [{ directa: [1] }, { directa: [2] }, { directa: [3] }],
    trabajo_autonomo: [
      { titulo: 'Antes de directa', grados: [2, 3], agrupamiento: 'Par', requiere_directa_previa: false, consigna: 'x', materiales: [], inicio_y_continuidad: 'x', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
      { titulo: 'Después de directa', grados: [1, 2], agrupamiento: 'Par', requiere_directa_previa: true, consigna: 'x', materiales: [], inicio_y_continuidad: 'x', evidencia: 'x', extension: 'x', apoyo_rezago: 'x' },
    ],
  };
  const sched = resolveSessionAutonomousSchedule(threeRotSession, [1, 2, 3], 1, [14, 14, 14]);
  assert.deepEqual(sched.byRotation.get(1).map(x => [x.mission_id, x.grades]), [['M1', [2, 3]]]);
  assert.deepEqual(sched.byRotation.get(2).map(x => [x.mission_id, x.grades]), [['M1', [3]], ['M2', [1]]]);
  assert.deepEqual(sched.byRotation.get(3).map(x => [x.mission_id, x.grades]), [['M2', [1, 2]]]);
  assert.match(sched.missions[0].horario_efectivo, /rotaciones 1 y 2 \(28 min continuos\)/);
  assert.match(sched.missions[1].horario_efectivo, /rotaciones 2 y 3 \(28 min continuos\).*después de la atención directa previa/i);
});

test('V2.3.2 omits redundant inicio_y_continuidad, computes exact horario_efectivo, and flags prose contradictions without hiding them', () => {
  const sources = makeSources({ grades: [1, 2, 3, 4, 5, 6], sessions: 1, minutes: 60, operations: ['PUNTO_DE_PARTIDA'] });
  const ctx = directContext(sources, []);
  const v32 = {
    titulo: 'Medición escolar V2.3.2',
    proposito: 'Resolver mediciones reales.',
    producto: 'Croquis escolar.',
    destinatarios: 'Comunidad escolar.',
    valoracion: 'Valoración prevista.',
    alcance_curricular: [1, 2, 3, 4, 5, 6].map(g => ({ pda: `P${g}`, trabajado_en_proyecto: `T${g}`, continuidad_posterior: `C${g}` })),
    sesiones: [{
      momento: 'Punto de partida',
      meta: 'Medir espacios',
      recursos: ['Reglas', 'Cinta métrica', 'Cuadernos'],
      inicio: 'Apertura común.',
      rotaciones: [[1, 2], [3, 4], [5, 6]].map(group => ({
        directa: group,
        docente: `Guía a ${group.join(', ')}`,
        tareas: group.map(g => makeTask(g, [`P${g}`])),
      })),
      trabajo_autonomo: [
        { titulo: 'Comparar longitudes', grados: [1, 2], agrupamiento: 'Parejas', requiere_directa_previa: false, consigna: 'Comparar objetos con palmos.', materiales: ['Cuadernos'], evidencia: 'Dibujo comparativo.', extension: 'Ordenar tres objetos.', apoyo_rezago: 'Objetos concretos.' },
        { titulo: 'Estimación de lados', grados: [3, 4], agrupamiento: 'Tríos', requiere_directa_previa: false, consigna: 'Estimar longitudes de mesas.', materiales: ['Reglas'], evidencia: 'Tabla de estimación.', extension: 'Verificar con regla.', apoyo_rezago: 'Ejemplo en pizarrón.' },
        { titulo: 'Croquis preliminar', grados: [5, 6], agrupamiento: 'Equipos', requiere_directa_previa: false, consigna: 'Elaborar croquis después de la explicación del docente sobre escala.', materiales: ['Hojas'], evidencia: 'Croquis inicial.', extension: 'Anotar unidades.', apoyo_rezago: 'Plantilla cuadriculada.' },
      ],
      colaboracion: 'Contraste de medidas.',
      apoyos: 'Reglas y ejemplo visual.',
      libros: [],
      cierre: 'Cierre grupal.',
      avance: 'Primeras mediciones.',
      producto_parcial: 'Registros.',
      prepara_siguiente: 'Cierra.',
    }],
    instrumento: {
      titulo: 'Rúbrica V2.3.2',
      tipo: 'Rúbrica',
      criterios: [{ criterio: 'Medición', pda: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'], inicial: 'I', en_desarrollo: 'D', logrado: 'L', destacado: 'S' }],
    },
  };
  const assembled = assembleDirect(ctx, randomUUID(), v32);
  assert.equal(assembled.traceability.contract_version, DIRECT_CONTRACT_V3_2);
  const s1 = assembled.teacher_presentation.sessions[0];
  assert.deepEqual(s1.schedule_matrix.map(r => r.minutes), [8, 14, 14, 14, 10]);
  assert.equal(s1.autonomous_missions[0].inicio_y_continuidad, undefined);
  assert.match(s1.autonomous_missions[0].horario_efectivo, /rotaciones 2 y 3 \(28 min continuos\)/);
  assert.match(s1.autonomous_missions[1].horario_efectivo, /rotación 1 \(14 min\) y continúa en 3 \(14 min\)/);
  assert.match(s1.autonomous_missions[2].horario_efectivo, /rotaciones 1 y 2 \(28 min continuos\)/);
  assert.ok(assembled.teacher_presentation.direct.observations.some(o => o.includes('Revisar misión M3')));
  assert.equal(buildMissionScheduleText({ requiere_directa_previa: false }, [2], [14, 14, 14]), 'Activa en rotación 2 (14 min). Inicia tras la apertura común y se mantiene en los bloques sin atención directa.');
});
