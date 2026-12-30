import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVALUATION_SCHEMA,
  EVALUATOR_MAX_OUTPUT_TOKENS,
  buildCatalogFingerprint,
  buildEvaluatorCacheKey,
  buildEvaluatorRequestBody,
  compactCandidatesForPrompt,
  extractEvaluatorUsage,
  levelFromPertinence,
  parseEvaluatorResponse,
} from '../supabase/functions/evaluate-pda-gemini-lab/core.mjs';

function make120Candidates() {
  const sharedContents = [
    'Impacto de las actividades humanas en el entorno natural, así como acciones y prácticas socioculturales para su cuidado.',
    'Impacto de las actividades humanas en la naturaleza y en la salud.',
    'Pérdida de biodiversidad, problemas medio ambientales en la comunidad, México y el mundo, acciones orientadas a fortalecer estilos de vida sustentables.',
  ];
  const out = [];
  for (let g = 1; g <= 6; g++) {
    for (let i = 1; i <= 20; i++) {
      out.push({
        pda_id: `F${g <= 2 ? 3 : g <= 4 ? 4 : 5}-SPC-${g}-${String(i).padStart(3, '0')}`,
        grade: g,
        field: 'Saberes y Pensamiento Científico',
        content_official: sharedContents[(g + (i % 2)) % sharedContents.length],
        pda_official: `Desempeño oficial de prueba para grado ${g} candidato ${i} relacionado con el cuidado del entorno natural.`,
        semantic_domains: 'ambiente,salud',
        multigrade_potential: 'Alto potencial para trabajo colaborativo multigrado con actividades diferenciadas.',
        lexical_absolute_relevance: 42.3456,
        lexical_status: 'REVISAR',
        evidence_basis: 'recuperación léxica oficial v5',
      });
    }
  }
  return out;
}

test('buildEvaluatorRequestBody uses compact indexed tuples and sparse schema keeping all 120 candidates', () => {
  const candidates = make120Candidates();
  const legacySize = JSON.stringify(candidates).length;
  const compact = compactCandidatesForPrompt(candidates);
  assert.equal(compact.contents.length, 3);
  assert.equal(compact.items.length, 120);
  const compactSize = JSON.stringify(compact.contents).length + JSON.stringify(compact.items).length;
  const reductionPct = ((legacySize - compactSize) / legacySize) * 100;
  assert.ok(reductionPct > 50, `Expected >50% payload reduction, got ${reductionPct.toFixed(1)}%`);

  for (let i = 0; i < candidates.length; i++) {
    const [idx, grade, cIdx, pda] = compact.items[i];
    assert.equal(idx, i + 1);
    assert.equal(compact.indexToPdaId.get(idx), candidates[i].pda_id);
    assert.equal(grade, candidates[i].grade);
    assert.equal(compact.contents[cIdx], candidates[i].content_official);
    assert.equal(pda, candidates[i].pda_official);
  }

  const body = JSON.parse(buildEvaluatorRequestBody({
    problem: 'Acumulación de residuos sólidos en el patio escolar.',
    context: 'Escuela primaria multigrado rural.',
    interests: '',
    sessions: 5,
    minutes: 50,
    candidates,
  }));
  assert.equal(body.generationConfig.maxOutputTokens, EVALUATOR_MAX_OUTPUT_TOKENS);
  assert.equal(body.generationConfig.responseFormat.text.mimeType, 'APPLICATION_JSON');
  assert.deepEqual(body.generationConfig.responseFormat.text.schema, EVALUATION_SCHEMA);
  assert.equal(body.generationConfig.responseFormat.text.schema.additionalProperties, false);
});

test('parseEvaluatorResponse resolves compact indices, reconstructs level, keeps legacy compatibility and validates usage status', () => {
  const candidates = [
    { pda_id: 'P-1', grade: 1, field: 'SPC', content_official: 'C1', pda_official: 'PDA 1' },
    { pda_id: 'P-2', grade: 2, field: 'SPC', content_official: 'C2', pda_official: 'PDA 2' },
  ];
  const allowed = new Set(['P-1', 'P-2']);
  const { indexToPdaId } = compactCandidatesForPrompt(candidates);

  const compactRaw = {
    usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 300, totalTokenCount: 1200 },
    candidates: [{
      content: {
        parts: [
          { thought: true, text: 'ignoring thought text' },
          {
            text: JSON.stringify({
              evaluations: [
                { i: 1, p: 140, r: true, j: 'Pertinente al patio', rp: 'Atiende residuos', rc: 'Viable rural' },
                { i: 999, p: 90, r: true, j: 'Fake', rp: 'x', rc: 'x' },
              ],
            }),
          },
        ],
      },
    }],
  };
  const parsed = parseEvaluatorResponse(compactRaw, allowed, indexToPdaId);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.byId.size, 1);
  assert.deepEqual(parsed.byId.get('P-1'), {
    pda_id: 'P-1',
    pertinence: 100,
    level: 'Alta',
    recommended: true,
    relation_problem: 'Atiende residuos',
    relation_context: 'Viable rural',
    multigrade_viability: '',
    justification: 'Pertinente al patio',
  });
  assert.equal(parsed.byId.has('P-2'), false);
  assert.equal(levelFromPertinence(82), 'Alta');
  assert.equal(levelFromPertinence(65), 'Media');
  assert.equal(levelFromPertinence(45), 'Baja');
  assert.equal(levelFromPertinence(44), 'No pertinente');

  assert.deepEqual(extractEvaluatorUsage(compactRaw, 1234.6), {
    prompt_tokens: 900,
    output_tokens: 300,
    total_tokens: 1200,
    latency_ms: 1235,
    usage_status: 'REPORTED',
  });
  assert.deepEqual(extractEvaluatorUsage({}, 500), {
    prompt_tokens: null,
    output_tokens: null,
    total_tokens: null,
    latency_ms: 500,
    usage_status: 'UNKNOWN',
  });

  // Legacy V3 shape remains accepted.
  const legacyRaw = {
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            evaluations: [
              { pda_id: 'P-2', pertinence: 72, level: 'Media', recommended: false, relation_problem: 'Rel', relation_context: 'Ctx', multigrade_viability: 'Alta', justification: 'Ok' },
            ],
          }),
        }],
      },
    }],
  };
  const parsedLegacy = parseEvaluatorResponse(legacyRaw, allowed, indexToPdaId);
  assert.equal(parsedLegacy.ok, true);
  assert.equal(parsedLegacy.byId.get('P-2').pertinence, 72);
  assert.equal(parsedLegacy.byId.get('P-2').level, 'Media');

  const badJson = parseEvaluatorResponse({ candidates: [{ content: { parts: [{ text: '{"evaluations":[{"i":1' }] } }] }, allowed, indexToPdaId);
  assert.deepEqual(badJson, { ok: false, code: 'GEMINI_BAD_JSON', status: 502 });

  const badShape = parseEvaluatorResponse({ candidates: [{ content: { parts: [{ text: '{"wrong":[]}' }] } }] }, allowed, indexToPdaId);
  assert.deepEqual(badShape, { ok: false, code: 'GEMINI_BAD_SHAPE', status: 502 });
});

test('buildEvaluatorCacheKey is deterministic and invalidates on user, context, version or catalog changes', async () => {
  const candidates = make120Candidates();
  const base = {
    userId: 'teacher-a',
    grades: [6, 1, 2, 3, 4, 5],
    problem: 'Residuos  en el Patio',
    context: 'Escuela rural',
    interests: '',
    sessions: 5,
    minutes: 50,
    candidates,
  };
  const k1 = await buildEvaluatorCacheKey(base);
  const k2 = await buildEvaluatorCacheKey({
    ...base,
    grades: [1, 2, 3, 4, 5, 6],
    problem: 'residuos en el patio',
  });
  assert.equal(k1.cache_key, k2.cache_key);
  assert.equal(k1.catalog_fingerprint, await buildCatalogFingerprint(candidates));

  const kOtherUser = await buildEvaluatorCacheKey({ ...base, userId: 'teacher-b' });
  assert.notEqual(k1.cache_key, kOtherUser.cache_key);

  const kOtherVersion = await buildEvaluatorCacheKey({ ...base, evaluatorVersion: 'V5-NEXT' });
  assert.notEqual(k1.cache_key, kOtherVersion.cache_key);

  const modifiedCatalog = candidates.map((c, idx) => idx === 0 ? { ...c, pda_official: c.pda_official + ' actualizado' } : c);
  const kOtherCatalog = await buildEvaluatorCacheKey({ ...base, candidates: modifiedCatalog });
  assert.notEqual(k1.cache_key, kOtherCatalog.cache_key);
  assert.notEqual(k1.catalog_fingerprint, kOtherCatalog.catalog_fingerprint);

  await assert.rejects(() => buildEvaluatorCacheKey({ ...base, userId: '' }), /CACHE_USER_SCOPE_REQUIRED/);
});
