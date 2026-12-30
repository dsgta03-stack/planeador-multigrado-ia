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

test('parseEvaluatorResponse validates Option A sequential scores, duplicates, invalid scores, truncation, uneven grade coverage and legacy compatibility', () => {
  const candidates = make120Candidates();
  const allowed = new Set(candidates.map((c) => c.pda_id));
  const { indexToPdaId } = compactCandidatesForPrompt(candidates);

  const makeScores = (skipSet = new Set(), override = {}) => {
    const arr = [];
    for (let i = 1; i <= 120; i++) {
      if (skipSet.has(i)) continue;
      const p = override[i] !== undefined ? override[i] : ((i - 1) % 20 < 2 ? 82 : 12);
      arr.push({ i, p });
    }
    return arr;
  };
  const makeDetails = () => {
    const arr = [];
    for (let i = 1; i <= 120; i++) {
      if ((i - 1) % 20 < 2) {
        arr.push({ i, r: i % 20 === 1, j: 'Aporte curricular.', rp: 'Atiende residuos del patio.', rc: 'Viable multigrado.' });
      }
    }
    return arr;
  };
  const wrap = (body, finishReason = 'STOP', usageMetadata = undefined) => ({
    ...(usageMetadata ? { usageMetadata } : {}),
    candidates: [{ finishReason, content: { parts: [{ thought: true, text: 'skip' }, { text: JSON.stringify(body) }] } }],
  });

  // 1. Full 120/120 sequential scores + details only for pertinent items.
  const fullRaw = wrap(
    { scores: makeScores(), details: makeDetails() },
    'STOP',
    { promptTokenCount: 9000, candidatesTokenCount: 1600, thoughtsTokenCount: 0, totalTokenCount: 10600 },
  );
  const parsedFull = parseEvaluatorResponse(fullRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedFull.ok, true);
  assert.equal(parsedFull.byId.size, 12);
  assert.equal(parsedFull.notPertinentIds.size, 108);
  assert.equal(parsedFull.notPertinentScores.get(candidates[5].pda_id), 12);
  assert.equal(parsedFull.omittedIds.size, 0);
  assert.equal(parsedFull.coverage.mode, 'SEQUENTIAL_SCORES_V4A');
  assert.equal(parsedFull.coverage.scored_count, 120);
  for (let g = 1; g <= 6; g++) {
    assert.equal(parsedFull.coverage.by_grade[String(g)].coverage_pct, 100);
    assert.equal(parsedFull.coverage.by_grade[String(g)].pertinent, 2);
  }
  assert.deepEqual(extractEvaluatorUsage(fullRaw, 1234.6), {
    prompt_tokens: 9000,
    output_tokens: 1600,
    thoughts_tokens: 0,
    total_tokens: 10600,
    latency_ms: 1235,
    usage_status: 'REPORTED',
  });
  assert.deepEqual(extractEvaluatorUsage({}, 500), {
    prompt_tokens: null,
    output_tokens: null,
    thoughts_tokens: null,
    total_tokens: null,
    latency_ms: 500,
    usage_status: 'UNKNOWN',
  });

  // 2. Two accidental omissions stay in omittedIds (never in notPertinentIds).
  const slightRaw = wrap({ scores: makeScores(new Set([5, 25])), details: makeDetails() });
  const parsedSlight = parseEvaluatorResponse(slightRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedSlight.ok, true);
  assert.equal(parsedSlight.omittedIds.size, 2);
  assert.equal(parsedSlight.notPertinentIds.has(candidates[4].pda_id), false);
  assert.equal(parsedSlight.notPertinentIds.has(candidates[24].pda_id), false);

  // 3. Incomplete (>5 omitted).
  const bigOmitRaw = wrap({ scores: makeScores(new Set([5, 6, 25, 45, 65, 85, 105])), details: makeDetails() });
  const parsedBig = parseEvaluatorResponse(bigOmitRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedBig.ok, false);
  assert.equal(parsedBig.code, 'GEMINI_INCOMPLETE_EVALUATION');
  assert.equal(parsedBig.reason, 'PARTIAL_COVERAGE');
  assert.equal(parsedBig.coverage.omitted_count, 7);

  // 4. Uneven grade coverage (only 3 omitted total, ALL in grade 6 -> 17/20 = 85% < 90%).
  const unevenRaw = wrap({ scores: makeScores(new Set([118, 119, 120])), details: makeDetails() });
  const parsedUneven = parseEvaluatorResponse(unevenRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedUneven.ok, false);
  assert.equal(parsedUneven.code, 'GEMINI_INCOMPLETE_EVALUATION');
  assert.equal(parsedUneven.reason, 'PARTIAL_COVERAGE');
  assert.equal(parsedUneven.coverage.by_grade['6'].coverage_pct, 85);

  // 5. Truncated output (MAX_TOKENS).
  const truncatedRaw = { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{}' }] } }] };
  assert.deepEqual(parseEvaluatorResponse(truncatedRaw, allowed, indexToPdaId, candidates), {
    ok: false, code: 'GEMINI_INCOMPLETE_EVALUATION', reason: 'TRUNCATED_OUTPUT', status: 502, finish_reason: 'MAX_TOKENS',
  });

  // 6. Duplicate index in scores and in details.
  const dupScoreRaw = wrap({ scores: [...makeScores(), { i: 1, p: 80 }], details: makeDetails() });
  const parsedDupScore = parseEvaluatorResponse(dupScoreRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedDupScore.ok, false);
  assert.equal(parsedDupScore.code, 'GEMINI_BAD_SHAPE');
  assert.equal(parsedDupScore.reason, 'DUPLICATE_INDEX');

  const dupDetailRaw = wrap({ scores: makeScores(), details: [...makeDetails(), { i: 1, r: true, j: 'dup', rp: 'dup', rc: '' }] });
  const parsedDupDetail = parseEvaluatorResponse(dupDetailRaw, allowed, indexToPdaId, candidates);
  assert.equal(parsedDupDetail.ok, false);
  assert.equal(parsedDupDetail.code, 'GEMINI_BAD_SHAPE');
  assert.equal(parsedDupDetail.reason, 'DUPLICATE_DETAIL_INDEX');

  // 7. Invalid scores (-1, 101, 75.5).
  for (const badVal of [-1, 101, 75.5]) {
    const badScoreRaw = wrap({ scores: makeScores(new Set(), { 3: badVal }), details: makeDetails() });
    const parsedBad = parseEvaluatorResponse(badScoreRaw, allowed, indexToPdaId, candidates);
    assert.equal(parsedBad.ok, false);
    assert.equal(parsedBad.code, 'GEMINI_BAD_SHAPE');
    assert.equal(parsedBad.reason, 'INVALID_SCORE');
  }

  assert.equal(levelFromPertinence(82), 'Alta');
  assert.equal(levelFromPertinence(65), 'Media');
  assert.equal(levelFromPertinence(45), 'Baja');
  assert.equal(levelFromPertinence(44), 'No pertinente');

  // Legacy V3 shape remains accepted.
  const legacyAllowed = new Set(['P-1', 'P-2']);
  const legacyRaw = wrap({
    evaluations: [
      { pda_id: 'P-2', pertinence: 72, level: 'Media', recommended: false, relation_problem: 'Rel', relation_context: 'Ctx', multigrade_viability: 'Alta', justification: 'Ok' },
    ],
  });
  const parsedLegacy = parseEvaluatorResponse(legacyRaw, legacyAllowed);
  assert.equal(parsedLegacy.ok, true);
  assert.equal(parsedLegacy.byId.get('P-2').pertinence, 72);
  assert.equal(parsedLegacy.byId.get('P-2').level, 'Media');

  const badJson = parseEvaluatorResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"scores":[{"i":1' }] } }] }, allowed, indexToPdaId, candidates);
  assert.equal(badJson.ok, false);
  assert.equal(badJson.code, 'GEMINI_BAD_JSON');

  const badShape = parseEvaluatorResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"wrong":[]}' }] } }] }, allowed, indexToPdaId, candidates);
  assert.equal(badShape.ok, false);
  assert.equal(badShape.code, 'GEMINI_BAD_SHAPE');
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
