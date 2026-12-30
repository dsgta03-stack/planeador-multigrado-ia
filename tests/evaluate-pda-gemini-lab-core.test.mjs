import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVALUATION_SCHEMA,
  EVALUATOR_MAX_OUTPUT_TOKENS,
  buildEvaluatorRequestBody,
  compactCandidatesForPrompt,
  extractEvaluatorUsage,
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

test('buildEvaluatorRequestBody uses structured JSON schema and reduces redundant context across 120 candidates', () => {
  const candidates = make120Candidates();
  const legacySize = JSON.stringify(candidates).length;
  const compact = compactCandidatesForPrompt(candidates);
  assert.equal(compact.contents.length, 3);
  assert.equal(compact.items.length, 120);
  const compactSize = JSON.stringify(compact.contents).length + JSON.stringify(compact.items).length;
  const reductionPct = ((legacySize - compactSize) / legacySize) * 100;
  assert.ok(reductionPct > 30, `Expected >30% payload reduction, got ${reductionPct.toFixed(1)}%`);

  for (let i = 0; i < candidates.length; i++) {
    assert.equal(compact.items[i].pda_id, candidates[i].pda_id);
    assert.equal(compact.contents[compact.items[i].c], candidates[i].content_official);
    assert.equal(compact.items[i].pda, candidates[i].pda_official);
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

test('parseEvaluatorResponse validates JSON, ignores unknown IDs, extracts usage and hides raw text on failure', () => {
  const allowed = new Set(['P-1', 'P-2']);
  const validRaw = {
    usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 300, totalTokenCount: 1200 },
    candidates: [{
      content: {
        parts: [
          { thought: true, text: 'ignoring thought text' },
          {
            text: JSON.stringify({
              evaluations: [
                { pda_id: 'P-1', pertinence: 140, level: 'Alta', recommended: true, relation_problem: 'Alta', relation_context: 'Viable', multigrade_viability: 'Alta', justification: 'Pertinente' },
                { pda_id: 'FAKE-ID', pertinence: 90, level: 'Alta', recommended: true, relation_problem: 'x', relation_context: 'x', multigrade_viability: 'x', justification: 'x' },
              ],
            }),
          },
        ],
      },
    }],
  };
  const parsed = parseEvaluatorResponse(validRaw, allowed);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.byId.size, 1);
  assert.equal(parsed.byId.get('P-1').pertinence, 100);
  assert.equal(parsed.byId.has('FAKE-ID'), false);
  assert.deepEqual(extractEvaluatorUsage(validRaw, 1234.6), {
    prompt_tokens: 900,
    output_tokens: 300,
    total_tokens: 1200,
    latency_ms: 1235,
  });

  const badJson = parseEvaluatorResponse({ candidates: [{ content: { parts: [{ text: '{"evaluations":[{"pda_id":"P-1"' }] } }] }, allowed);
  assert.deepEqual(badJson, { ok: false, code: 'GEMINI_BAD_JSON', status: 502 });

  const badShape = parseEvaluatorResponse({ candidates: [{ content: { parts: [{ text: '{"wrong":[]}' }] } }] }, allowed);
  assert.deepEqual(badShape, { ok: false, code: 'GEMINI_BAD_SHAPE', status: 502 });
});
