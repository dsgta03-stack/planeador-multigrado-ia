/**
 * Deterministic Spanish morphological normalizer for local authoring guardrails.
 * Handles regular/irregular Spanish verb conjugations, enclitics, and nominal
 * stems without piecemeal word-by-word regex patching, while strictly preserving
 * anti-gaming exclusions (pure intention infinitives and bare passive participles).
 */

export const normalizeSpanish=text=>String(text||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');

const SPANISH_VERB_ENDINGS='(?:a|as|an|amos|ais|e|es|en|emos|eis|o|ando|iendo|yendo|io|ieron|aron|aba|aban|abamos|ia|ian|iamos|ara|aran|era|eran|ira|iran|ria|rian)(?:se|lo|la|los|las|le|les|nos)?';

const INTENTION_PREFIX=/\b(?:para|a\s+fin\s+de|con\s+el\s+fin\s+de|con\s+la\s+intencion\s+de|con\s+el\s+proposito\s+de|orientad[oa]s?\s+a|encaminad[oa]s?\s+a|dirigid[oa]s?\s+a|busc\w*\s+|intent\w*\s+|plane\w*\s+|esper\w*\s+|quer\w*\s+|dese\w*\s+)$/;

const PASSIVE_PARTICIPLE_SUFFIX=/(?:ad|id)[oa]s?$/;

const ACTION_INFINITIVE_REGEX=stems=>new RegExp(`\\b(?:${stems.join('|')})(?:ar|er|ir)(?:se|lo|la|los|las|le|les|nos)?\\b`,'g');
const ACTION_CONJUGATED_REGEX=stems=>new RegExp(`\\b(?:${stems.join('|')})${SPANISH_VERB_ENDINGS}\\b`,'g');

/**
 * Checks whether a Spanish text expresses an active verb from `stems`.
 * - Matches conjugated active forms (present, gerund, preterite, imperfect,
 *   subjunctive, future/conditional) and enclitics.
 * - Rejects passive/adjectival participles (e.g. "acuerdos propuestos").
 * - When `rejectIntention` is true, rejects infinitives preceded by intention
 *   or purpose markers (e.g. "para proponer", "con la intención de proponer").
 */
export function hasActiveSpanishVerb(text,stems,{rejectIntention=false,requiredObjectAfter=null}={}){
 const norm=normalizeSpanish(text);
 const conjugated=ACTION_CONJUGATED_REGEX(stems);
 for(const match of norm.matchAll(conjugated)){
  const token=match[0];
  if(PASSIVE_PARTICIPLE_SUFFIX.test(token))continue;
  if(requiredObjectAfter){
   const window=norm.slice(match.index+token.length,match.index+token.length+90);
   if(!requiredObjectAfter.test(window))continue;
  }
  return true;
 }
 if(!rejectIntention){
  const infinitive=ACTION_INFINITIVE_REGEX(stems);
  for(const match of norm.matchAll(infinitive)){
   const before=norm.slice(Math.max(0,match.index-40),match.index);
   if(INTENTION_PREFIX.test(before))continue;
   if(requiredObjectAfter){
    const window=norm.slice(match.index+match[0].length,match.index+match[0].length+90);
    if(!requiredObjectAfter.test(window))continue;
   }
   return true;
  }
 }
 return false;
}

const SCOPE_STOPWORDS=new Set([
 'acerca','desde','entre','hacia','hasta','sobre','segun','para','como','cuando','donde','quien','quienes','cuales',
 'estas','estos','forma','formas','manera','maneras','importancia','socializacion','comparte','compartir','explica',
 'explicar','comunica','comunicar','indaga','indagar','informacion','procesa','procesar','acciones','accion',
 'maneras','mediante','traves','partir','durante','dentro','tambien','ademas','luego','despues','antes','mismo','misma'
]);

const SUFFIX_STRIP=/(?:aciones|iciones|amientos|imientos|idades|acion|icion|amiento|imiento|idades|idad|ables|ibles|mente|iendo|yendo|ando|aron|ieron|amos|emos|imos|able|ible|es|os|as|s|o|a|e)$/;

export function spanishLexicalStem(word){
 const clean=normalizeSpanish(word).replace(/[^a-z0-9]/g,'');
 if(clean.length<5||SCOPE_STOPWORDS.has(clean))return null;
 const stripped=clean.replace(SUFFIX_STRIP,'');
 const root=stripped.length>=4?stripped:clean;
 return root.slice(0,6);
}

export function extractSpanishScopeStems(text){
 const tokens=normalizeSpanish(text).split(/[^a-z0-9]+/);
 const stems=[];
 for(const token of tokens){
  const stem=spanishLexicalStem(token);
  if(stem)stems.push(stem);
 }
 return stems;
}

export function spanishStemsOverlap(officialText,clauseText){
 const officialStems=extractSpanishScopeStems(officialText);
 const clauseStems=extractSpanishScopeStems(clauseText);
 if(!officialStems.length||!clauseStems.length)return false;
 return officialStems.some(o=>clauseStems.some(c=>o===c||o.startsWith(c)||c.startsWith(o)));
}

/**
 * Extracts the grammatical inquiry clause around the first source/observation
 * marker: keeps the leading part of the same [.;] clause (for Spanish
 * pre-gerund constructions like "Indaga los problemas de X consultando...")
 * plus the post-match complement up to the first [.;,] boundary so off-topic
 * inquiry followed by on-topic sharing is still rejected.
 */
export function extractInquiryScopeClause(text,sourceRegex){
 const norm=normalizeSpanish(text);
 const match=sourceRegex.exec(norm);
 if(!match)return '';
 const before=norm.slice(0,match.index);
 const clauseStart=Math.max(before.lastIndexOf('.'),before.lastIndexOf(';'))+1;
 const lead=norm.slice(Math.max(clauseStart,match.index-240),match.index);
 const tail=norm.slice(match.index,Math.min(norm.length,match.index+240)).split(/[.;,]/)[0];
 return `${lead}${tail}`;
}
