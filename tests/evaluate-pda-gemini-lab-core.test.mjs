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

test('parseEvaluatorResponse enforces complete partition, never labels omitted as not pertinent, rejects MAX_TOKENS/incomplete and keeps legacy compatibility', () => {
  const candidates = make120Candidates();
  const allowed = new Set(candidates.map((c) => c.pda_id));
  const { indexToPdaId } = compactCandidatesForPrompt(candidates);

  // Full 120/120 partition: 12 pertinent (2 per grade) + 108 explicitly not pertinent.
  const pertinentIndices = [];
  const notPertinentIndices = [];
  for (let i = 1; i <= 120; i++) {
    if ((i - 1) % 20 < 2) pertinentIndices.push(i);
    else notPertinentIndices.push(i);
  }
  const fullRaw = {
    usageMetadata: { promptTokenCount: 9000, candidatesTokenCount: 1500, totalTokenCount: 10500 },
    candidates: [{
      finishReason: 'STOP',
      content: {
        parts: [
          { thought: true, text: 'ignoring thought text' },
          {
            text: JSON.stringify({
              evaluations: pertinentIndices.map((i) => ({
                i, p: i === 1 ? 140 : 78, r: i % 20 === 1, j: 'Pertinente al patio', rp: 'Atiende residuos', rc: 'Viable rural',
              })),
              not_pertinent_indices: notPertinentIndices,
              evaluated_count: 120,
            }),
          },
        ],
      },
    }],
  };
  const parsedFull = parseEvaluatorResponse(fullRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedFull.ok, true);
  assert.equal(parsedFull.byId.size, 12);
  assert.equal(parsedFull.notPertinentIds.size, 108);
  assert.equal(parsedFull.omittedIds.size, 0);
  assert.equal(parsedFull.coverage.evaluated_pertinent, 12);
  assert.equal(parsedFull.coverage.explicitly_not_pertinent, 108);
  assert.equal(parsedFull.coverage.omitted_count, 0);
  assert.equal(parsedFull.byId.get(candidates[0].pda_id).pertinence, 100);
  assert.equal(parsedFull.byId.get(candidates[0].pda_id).level, 'Alta');
  for (let g = 1; g <= 6; g++) {
    assert.equal(parsedFull.coverage.by_grade[String(g)].coverage_pct, 100);
    assert.equal(parsedFull.coverage.by_grade[String(g)].pertinent, 2);
  }

  // 2 accidental omissions stay explicitly in omittedIds (never in notPertinentIds).
  const slightOmitRaw = {
    candidates: [{
      finishReason: 'STOP',
      content: {
        parts: [{
          text: JSON.stringify({
            evaluations: pertinentIndices.map((i) => ({ i, p: 72, r: true, j: 'Ok', rp: 'Residuos', rc: '' })),
            not_pertinent_indices: notPertinentIndices.slice(2),
            evaluated_count: 118,
          }),
        }],
      },
    }],
  };
  const parsedSlight = parseEvaluatorResponse(slightOmitRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedSlight.ok, true);
  assert.equal(parsedSlight.omittedIds.size, 2);
  for (const id of parsedSlight.omittedIds) {
    assert.equal(parsedSlight.notPertinentIds.has(id), false);
    assert.equal(parsedSlight.byId.has(id), false);
  }

  // Reject MAX_TOKENS or missing entire grade / >5 omitted.
  const truncatedRaw = { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{}' }] } }] };
  assert.deepEqual(parseEvaluatorResponse(truncatedRaw, allowed, indexToPdaId, candidates), {
    ok: false, code: 'GEMINI_INCOMPLETE_EVALUATION', status: 502, finish_reason: 'MAX_TOKENS',
  });
  const bigOmitRaw = {
    candidates: [{
      finishReason: 'STOP',
      content: {
        parts: [{
          text: JSON.stringify({
            evaluations: pertinentIndices.map((i) => ({ i, p: 72, r: true, j: 'Ok', rp: 'Residuos', rc: '' })),
            not_pertinent_indices: notPertinentIndices.slice(10),
            evaluated_count: 110,
          }),
        }],
      },
    }],
  };
  const parsedBig = parseEvaluatorResponse(bigOmitRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedBig.ok, false);
  assert.equal(parsedBig.code, 'GEMINI_INCOMPLETE_EVALUATION');
  assert.equal(parsedBig.coverage.omitted_count, 10);

  assert.equal(levelFromPertinence(82), 'Alta');
  assert.equal(levelFromPertinence(65), 'Media');
  assert.equal(levelFromPertinence(45), 'Baja');
  assert.equal(levelFromPertinence(44), 'No pertinente');

  assert.deepEqual(extractEvaluatorUsage(fullRaw, 1234.6), {
    prompt_tokens: 9000,
    output_tokens: 1500,
    total_tokens: 10500,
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
  const legacyAllowed = new Set(['P-1', 'P-2']);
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
  const parsedLegacy = parseEvaluatorResponse(legacyRaw, legacyAllowed);
  assert.equal(parsedLegacy.ok, true);
  assert.equal(parsedLegacy.byId.get('P-2').pertinence, 72);
  assert.equal(parsedLegacy.byId.get('P-2').level, 'Media');

  const badJson = parseEvaluatorResponse({ candidates: [{ content: { parts: [{ text: '{"evaluations":[{"i":1' }] } }] }, allowed, indexToPdaId, candidates);
  assert.deepEqual(badJson, { ok: false, code: 'GEMINI_BAD_JSON', status: 502 });

  const badShape = parseEvaluatorResponse({ candidates: [{ content: { parts: [{ text: '{"wrong":[]}' }] } }] }, allowed, indexToPdaId, candidates);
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
