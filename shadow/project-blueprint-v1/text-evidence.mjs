export const PDA_REFERENCE_FORMAT = 'PDA_COMPONENT_REFS_V2';

const words = source => typeof source === 'string'
  ? [...source.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
  : [];

// References are ordinals from the text supplied to this review, never offsets counted by the provider.
export const indexedText = source => words(source).map((match, i) => [i + 1, match[0]]);

export function resolveTextReference(source, reference) {
  const tokens = words(source);
  if (!Array.isArray(reference) || (reference.length !== 1 && reference.length !== 2)) return null;
  const first = reference[0];
  const last = reference.length === 1 ? first : reference[1];
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > tokens.length) return null;
  const start = first === 1 ? 0 : tokens[first - 1].index;
  const end = last === tokens.length ? source.length : tokens[last].index;
  return { start, end, text: source.slice(start, end) };
}

// Reject collapsing multiple independent clauses/sentences into one component,
// while preserving legitimate Spanish initials (e.g. "Francisco I. Madero"),
// semicolon-introduced examples ("; por ejemplo, ..."), and embedded inquiry
// lists ("¿qué pasa...?, ¿cómo viven...?") inside a single PDA obligation.
const CLAUSE_STARTER_AFTER_SEMICOLON = /^(?:y\s*,|(?:explica|compara|describe|identifica|indaga|analiza|argumenta|propone|practica|establece|reconoce|valora|reflexiona|registra|clasifica|elabora|construye|representa|dialoga|comparte|comprende|promueve|difunde|participa|plantea|diseña|organiza|usa|aplica|resuelve|estima|mide|calcula|interpreta|contrasta|relaciona|investiga|explora|comunica|revisa|evalúa|concluye|demuestra|justifica|experimenta|formula|selecciona|recopila|distingue|diferencia|integra|revalora|desarrolla|verifica|comprueba|asume|colabora|acuerda|actúa)\b)/iu;

export function hasIndependentClauseBreak(text) {
  if (typeof text !== 'string') return false;
  const inner = text.trim().replace(/[;.!?]+$/, '');
  if (!inner) return false;
  if (/(?<!\b\p{Lu})\.\s+\p{Lu}/u.test(inner)) return true;
  if (/[!?]\s+\p{Lu}/u.test(inner)) return true;
  const semicolons = [...inner.matchAll(/;\s*/g)];
  if (!semicolons.length) return false;
  const isNounListEnumeration = semicolons.length >= 2 && semicolons.every(m => !CLAUSE_STARTER_AFTER_SEMICOLON.test(inner.slice(m.index + m[0].length)));
  if (isNounListEnumeration) return false;
  for (const match of semicolons) {
    const after = inner.slice(match.index + match[0].length);
    if (!/^(?:por\s+ejemplo|tales\s+como|es\s+decir|entre\s+otr[oa]s|como\b|y\s+a\s+¿)/i.test(after)) {
      return true;
    }
  }
  return false;
}

export function literalEvidence(source, quote) {
  if (typeof source !== 'string' || typeof quote !== 'string' || !quote.trim()) return '';
  if (source.includes(quote)) return quote;
  const trimmed = quote.trim().replace(/[.,;:]+$/, '').trimEnd();
  if (!trimmed) return '';
  if (source.includes(trimmed)) return trimmed;
  // Canonically equivalent Unicode may use different byte sequences. Recover
  // the original substring without folding accents, punctuation, or case.
  const target=trimmed.normalize('NFC');
  const segments=new Intl.Segmenter('es',{granularity:'grapheme'}).segment(source);
  let normalized='', boundaries=new Map([[0,0]]);
  for(const {segment,index} of segments){
    normalized+=segment.normalize('NFC');
    boundaries.set(normalized.length,index+segment.length);
  }
  const start=normalized.indexOf(target);
  if(start<0 || normalized.indexOf(target,start+1)!==-1) return '';
  const end=start+target.length;
  return boundaries.has(start)&&boundaries.has(end)?source.slice(boundaries.get(start),boundaries.get(end)):'';
}
