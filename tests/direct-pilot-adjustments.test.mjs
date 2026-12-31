import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  inferTeacherCount,
  buildSessionTimeBudget,
  directContext,
  directSystem,
  presentDirect,
} from '../lib/consolidation-r1/direct-plan.mjs';
import { createMultiplanDocx } from '../lib/v0124/docx-export.mjs';
import { BASE_V084_HTML } from '../lib/consolidation-r1/ui/base-v084.mjs';
import { applyV084bUi } from '../lib/consolidation-r1/ui/v084b-ui.mjs';
import { TEACHER_PRESENTATION_UI } from '../lib/consolidation-r1/ui/teacher-presentation-ui.mjs';
import { DOCX_EXPORT_UI } from '../lib/v0124/docx-export-ui.mjs';
import { RESULT_GUARD } from '../lib/consolidation-r1/ui/result-guard-ui.mjs';
import {
  verifyDirectCrossTeacher,
  DIRECT_LAB_SERVER_URL,
  DIRECT_LAB_SUPABASE_URL,
} from '../lib/stage7-r5/direct-cross-teacher-check.mjs';

function makeSources(grades, context) {
  const pdas = grades.map(g => ({
    pda_id: `F${g <= 2 ? 3 : g <= 4 ? 4 : 5}-TEST-${g}-001`,
    grade: g,
    field: 'Ética',
    content_official: `Contenido ${g}`,
    pda_official: `Aprendizaje esperado ${g}.`,
    verification_status: 'verificado',
  }));
  return {
    constraints: {
      grades,
      selected_pda_ids: pdas.map(p => p.pda_id),
      students_by_grade: Object.fromEntries(grades.map(g => [String(g), 3])),
      original_context: context,
      original_problem: 'Cuidado del agua escolar.',
      reading_profile: 'Heterogénea',
      writing_profile: 'Heterogénea',
      autonomy_profile: 'Heterogénea',
      connectivity: 'ninguna',
      available_resources: ['Pizarrón', 'Cuadernos', 'LTG'],
      supports: ['Apoyo visual'],
      teacher_explicit_constraints: [],
      requested_sessions: 3,
      minutes_per_session: 60,
    },
    curriculum: {
      pdas,
      ltg: [],
    },
    methodology: {
      selected_id: 'aprendizaje_servicio',
      required_operations: ['PUNTO_DE_PARTIDA', 'ORGANICEMOS_ACTIVIDADES', 'COMPARTIMOS_Y_EVALUAMOS'],
    },
  };
}

test('single-teacher contract applies across all school types and grade combinations while preserving historical Word exports', async () => {
  assert.match(directSystem, /para un solo docente y el contexto declarado/);
  assert.match(directSystem, /supervisión a un solo docente/);

  for (const ctxText of [
    'Escuela unitaria rural.',
    'Escuela bidocente con dos docentes.',
    'Escuela tridocente rural.',
    'Escuela de organización completa.',
  ]) {
    assert.equal(inferTeacherCount({ grades: [1, 2, 3, 4, 5, 6], original_context: ctxText, teacher_count: 6 }), 1);
  }

  for (const combo of [[3], [1, 6], [1, 3, 6], [1, 2, 3], [4, 5, 6], [1, 2, 4, 6], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6]]) {
    const budget = buildSessionTimeBudget(60, combo, 6);
    assert.equal(budget.docentes, 1);
    assert.equal(budget.inicio + budget.rotaciones.reduce((a, b) => a + b, 0) + budget.cierre, 60);
    assert.deepEqual(budget.grupos.flat().sort((a, b) => a - b), combo);

    const ctx = directContext(makeSources(combo, 'Escuela de organización completa, 6 docentes.'), []);
    assert.equal(ctx.prompt.docentes, 1);
    assert.equal(ctx.prompt.presupuesto_tiempo.docentes, 1);

    const plan = presentDirect(ctx, '11111111-1111-4111-8111-111111111111', {
      title: 'Proyecto prueba',
      mission: 'Misión',
      product: 'Producto',
      sessions: [{ session_number: 1, phase: 'Inicio', total_minutes: 60, purpose: 'P', teacher_narrative: 'N', closure_narrative: 'C', activity_blocks: [] }],
      instrument: 'Rúbrica',
      impact: 'Impacto',
    });
    assert.equal(plan.teacher_count, 1);
  }

  // Historical snapshot with teacher_count: 2 renders unchanged in Word export.
  const histPlan = {
    run_id: '22222222-2222-4222-8222-222222222222',
    engine_version: 'MULTIPLAN_DIRECT_LAB_V1',
    teacher_count: 2,
    grades: [1, 2, 3, 4, 5, 6],
    context: 'Histórica bidocente',
    problem: 'Problema histórico',
    selected_pdas: [],
    project: { title: 'Histórica', mission: 'M', final_product: 'P' },
    methodology_engine: { methodology_primary: { id: 'aprendizaje_servicio', label: 'Aprendizaje Servicio' } },
    project_sequence: [],
    sessions: [{ session_number: 1, total_minutes: 60 }],
    teacher_presentation: {
      project_title: 'Histórica',
      project_mission: 'M',
      project_final_product: 'P',
      sessions: [{ session_number: 1, total_minutes: 60, phase: 'Inicio', purpose: 'P', activity_blocks: [] }],
      direct: { instrument: 'Rúbrica', impact: 'Impacto', observations: [] },
    },
  };
  const docxBuf = await createMultiplanDocx(histPlan);
  const xml = await (await JSZip.loadAsync(docxBuf, { checkCRC32: true })).file('word/document.xml').async('string');
  assert.ok(xml.includes('Docentes'));
  assert.ok(xml.includes('>2<'));
});

test('UI clarifies single-teacher grades, DIRECT saved vs pending review, Word helper text, and floating button visibility', () => {
  const html = applyV084bUi(BASE_V084_HTML);
  assert.ok(html.includes('Grados a tu cargo (planeación para 1 docente)'));
  assert.ok(html.includes('cada planeación se diseña para un solo docente'));
  assert.ok(html.includes("if($('status').previousElementSibling)$('status').previousElementSibling.textContent='Validador final'"));

  assert.ok(TEACHER_PRESENTATION_UI.includes('Estado de la planeación'));
  assert.ok(TEACHER_PRESENTATION_UI.includes('Planeación generada y guardada'));
  assert.ok(TEACHER_PRESENTATION_UI.includes('Revisión pedagógica docente pendiente antes de aplicar en aula'));
  assert.ok(TEACHER_PRESENTATION_UI.includes('Sin observaciones técnicas pendientes.'));

  assert.ok(DOCX_EXPORT_UI.includes('Planeación lista para descargar en Word editable (.docx).'));
  assert.ok(DOCX_EXPORT_UI.includes('historyOpen?\'none\':\'block\''));

  assert.ok(RESULT_GUARD.includes('#mpViewPlan{position:fixed;left:12px;bottom:52px;'));
  assert.ok(RESULT_GUARD.includes('const syncViewButton='));
  assert.ok(RESULT_GUARD.includes('!historyOpen&&!mainHidden&&!inView'));
  assert.ok(RESULT_GUARD.includes('Planeación generada y guardada.'));
});

test('verifyDirectCrossTeacher checks all 6 cross-teacher boundaries without leaking tokens and fails closed on 200 leaks', async () => {
  const runIdA = '10218c52-3793-4595-9df8-f2baa1a844b5';
  const hashA = 'a'.repeat(64);
  const ownerA = '80772b10-e460-4632-90e3-a4f183fcc2c4';
  const ownerB = 'a670dbd7-74bf-4b59-896b-6d7e52547f50';
  const fakeToken = 'eyJhbGciOiJIUzI1NiJ9.super-secret-jwt-payload.signature1234567890';
  const fakePassword = 'UltraSecretPassword!123';

  const makeMockFetch = (leakDetail = false) => async (url, init) => {
    if (url === `${DIRECT_LAB_SUPABASE_URL}/auth/v1/token?grant_type=password`) {
      return new Response(JSON.stringify({ access_token: fakeToken, user: { id: ownerB, aud: 'authenticated' }, expires_in: 3600 }), { status: 200 });
    }
    if (url === `${DIRECT_LAB_SUPABASE_URL}/auth/v1/user`) {
      return new Response(JSON.stringify({ id: ownerB, aud: 'authenticated' }), { status: 200 });
    }
    assert.equal(init.headers.authorization, `Bearer ${fakeToken}`);
    if (url === `${DIRECT_LAB_SERVER_URL}/api/history`) {
      return new Response(JSON.stringify({ items: [{ run_id: '753bb3ce-770a-44c8-b2b2-d8ddd6c1f434' }] }), { status: 200 });
    }
    if (url === `${DIRECT_LAB_SERVER_URL}/api/history/${runIdA}`) {
      return new Response(JSON.stringify(leakDetail ? { run_id: runIdA } : { code: 'PLAN_NOT_FOUND' }), { status: leakDetail ? 200 : 404 });
    }
    if (url.startsWith(`${DIRECT_LAB_SUPABASE_URL}/rest/v1/plan_runs?`)) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url === `${DIRECT_LAB_SERVER_URL}/api/v0125/unified-plan` || url === `${DIRECT_LAB_SERVER_URL}/api/gemini-plan`) {
      return new Response(JSON.stringify({ code: 'PLAN_RUN_NOT_FOUND' }), { status: 404 });
    }
    if (url === `${DIRECT_LAB_SUPABASE_URL}/functions/v1/persist-final-plan-snapshot-v1`) {
      const parsed = JSON.parse(init.body);
      assert.ok(Array.isArray(parsed?.snapshot?.sessions) && parsed.snapshot.sessions.length > 0);
      return new Response(JSON.stringify({ code: 'PLAN_NOT_FOUND' }), { status: 404 });
    }
    if (url === `${DIRECT_LAB_SERVER_URL}/api/export/docx` || url === `${DIRECT_LAB_SERVER_URL}/api/v0125/export/docx`) {
      return new Response(JSON.stringify({ code: 'DIRECT_NOT_FOUND' }), { status: 404 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const passRes = await verifyDirectCrossTeacher({
    publishableKey: 'sb_publishable_test_key',
    emailB: 'docenteb@gmail.com',
    passwordB: fakePassword,
    expectedOwnerA: ownerA,
    runIdA,
    hashA,
    fetchImpl: makeMockFetch(false),
  });
  assert.equal(passRes.ok, true);
  assert.equal(passRes.teacherBVerifiedDistinct, true);
  assert.equal(passRes.checks.length, 8);
  const serialized = JSON.stringify(passRes);
  assert.ok(!serialized.includes(fakeToken));
  assert.ok(!serialized.includes(fakePassword));

  const failRes = await verifyDirectCrossTeacher({
    publishableKey: 'sb_publishable_test_key',
    emailB: 'docenteb@gmail.com',
    passwordB: fakePassword,
    expectedOwnerA: ownerA,
    runIdA,
    hashA,
    fetchImpl: makeMockFetch(true),
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.checks.find(c => c.name === 'read_history_detail').rejected, false);

  await assert.rejects(
    verifyDirectCrossTeacher({
      publishableKey: 'sb_publishable_test_key',
      emailB: 'docenteb@gmail.com',
      passwordB: fakePassword,
      runIdA,
      hashA,
      labServerUrl: 'http://evil.example',
      fetchImpl: makeMockFetch(false),
    }),
    /LAB_SERVER_PIN_REJECTED/,
  );
});
