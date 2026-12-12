export const PDA_REFERENCE_FORMAT = 'PDA_COMPONENT_REFS_V2';

const words = source => typeof source === 'string'
  ? [...source.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
  : [];

// References are ordinals from the text supplied to this review, never offsets counted by the provider.
export const indexedText = source => words(source).map((match, i) => [i + 1, match[0]]);

export function resolveTextReference(source, reference) {
  const tokens = words(source);
  if (!Array.isArray(reference) || reference.length !== 2) return null;
  const [first, last] = reference;
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > tokens.length) return null;
  const start = first === 1 ? 0 : tokens[first - 1].index;
  const end = last === tokens.length ? source.length : tokens[last].index;
  return { start, end, text: source.slice(start, end) };
}

export function literalEvidence(source, quote) {
  if (typeof source !== 'string' || typeof quote !== 'string' || !quote.trim()) return '';
  if (source.includes(quote)) return quote;
  const trimmed = quote.trim().replace(/[.,;:]+$/, '').trimEnd();
  return trimmed && source.includes(trimmed) ? trimmed : '';
}
