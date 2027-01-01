// Rigorous offline evaluation of ALL 364 unlinked PDAs (295 previously matched + 69 remaining).
// Uses official SEP Vinculación tables + 2,309 structured non-project LTG units + 2,364 curated activities.
// Strictly separates OFFICIAL_SEP_VERIFIED, PEDAGOGICALLY_VERIFIED_OFFLINE,
// AUTOMATED_PROPOSAL_PENDING_REVIEW, and NO_VERIFIABLE_CORRESPONDENCE.
// Zero AI calls. Zero modifications to v5, LAB, or production.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteJson, escapeRegExp, norm } from "./text-cleaners-v6.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SHARDS_ROOT = path.join(REPO_ROOT, "recovery", "curricular-source", "data");
const SEP_TABLES_PATH = "C:/Users/Sanchez O/multiplan-ltg-library/extracted-text/sep-vinculacion-tables.json";
const CHECKPOINT_DIR = "C:/Users/Sanchez O/multiplan-ltg-library/v6-checkpoints";

const STOPWORDS = new Set([
  "para", "como", "desde", "hasta", "sobre", "entre", "durante", "mediante", "hacia",
  "donde", "cuando", "cuales", "cual", "quien", "este", "esta", "estos", "estas",
  "todo", "toda", "todos", "todas", "otro", "otra", "otros", "otras", "mismo", "misma",
  "algo", "cada", "solo", "pero", "sino", "unos", "unas", "porque", "aunque",
  "diferentes", "diversos", "diversas", "situaciones", "contexto", "contextos",
  "cotidianas", "cotidiana", "entorno", "escuela", "comunidad", "familia", "aula",
  "identifica", "reconoce", "describe", "explica", "compara", "ordena", "representa",
  "resuelve", "problemas", "problematicas", "utiliza", "emplea", "apoyo", "partir",
  "manera", "forma", "formas", "traves", "elementos", "caracteristicas", "propiedades",
  "parte", "tipo", "tipos", "valor", "valores", "relacion", "relaciones", "proceso",
  "procesos", "cambios", "acciones", "puede", "pueden", "sean", "sido", "tiene",
  "tienen", "hacen", "hacer", "usando", "primero", "despues", "luego", "finalmente",
  "paulatinamente", "expresa", "oralmente", "escrita", "lengua", "materna", "espanol",
  "estudio", "nocion", "nociones", "calculo", "construccion", "interpretacion",
  "organizacion", "regularidades", "efectos", "varios", "varias", "numeros", "numero",
  "distintos", "distintas", "elabora", "analiza", "participa", "propone", "comprende",
  "reflexiona", "conoce", "valora", "fomenta", "impulsa", "vinculadas", "vinculados",
  "permite", "permiten", "trata", "medios", "medio", "uso", "usos", "nivel", "niveles",
  "general", "propias", "propios", "propia", "propio", "algunos", "algunas", "mayor",
  "menor", "igual", "mas", "menos", "vida", "persona", "personas", "sociales",
  "escribe", "arriba", "abajo", "acerca", "repiten", "repite", "informacion",
  "acuerdos", "acuerdo", "normas", "norma", "lengua", "palabra", "palabras",
  "letras", "letra", "escritura", "respeto", "actitudes", "bienestar", "familia",
]);

const DOMAIN_PHRASES = [
  { match: /estudio de los numeros/, phrases: ["sucesion numerica", "numeros naturales", "valor posicional", "sistema de numeracion", "numeros decimales", "fracciones", "muchos o pocos", "cuenta de uno en uno", "cuenta de dos en dos", "recta numerica"], terms: ["decenas", "centenas", "millares", "fracciones", "decimales", "conteo", "contar", "colecciones"] },
  { match: /suma y resta/, phrases: ["suma y resta", "operaciones inversas", "problemas aditivos", "contemos los saltos"], terms: ["suma", "resta", "adicion", "sustraccion", "sumar", "restar"] },
  { match: /multiplicacion y division/, phrases: ["multiplicacion y division", "tablas de multiplicar", "algoritmo de la division", "reparto equitativo"], terms: ["multiplicacion", "division", "multiplicar", "dividir", "cociente", "producto", "reparto", "factores"] },
  { match: /perimetro|area|volumen/, phrases: ["perimetro y area", "calculo de area", "unidades cuadradas", "nocion de volumen", "metro cuadrado", "kilometro cuadrado"], terms: ["perimetro", "area", "superficie", "hectarea", "cuadricula", "geoplano", "mosaico", "volumen", "prismas", "cubos", "poligonos"] },
  { match: /medicion de longitud|masa y capacidad/, phrases: ["medicion de longitud", "unidades arbitrarias", "cinta metrica", "unidades de medida", "recta numerica"], terms: ["longitud", "metro", "centimetro", "decimetro", "kilogramo", "litro", "masa", "capacidad", "balanza", "regla"] },
  { match: /medicion del tiempo/, phrases: ["medicion del tiempo", "meses del ano", "dia y la noche", "linea del tiempo"], terms: ["calendario", "reloj", "hora", "minutos", "segundos", "semana", "meses", "trimestre"] },
  { match: /organizacion e interpretacion de datos/, phrases: ["tabla de frecuencias", "grafica de barras", "grafica circular", "media aritmetica", "interpretacion de datos"], terms: ["pictograma", "pictogramas", "encuesta", "grafica", "frecuencias", "moda", "datos", "tablas"] },
  { match: /proporcionalidad/, phrases: ["variacion proporcional", "tanto por ciento", "regla de tres", "valor unitario"], terms: ["proporcionalidad", "porcentaje", "razon", "proporcion"] },
  { match: /probabilidad/, phrases: ["experimento aleatorio", "juegos de azar", "probabilidad"], terms: ["probabilidad", "azar", "aleatorio", "suceso", "probable", "imposible"] },
  { match: /ubicacion espacial/, phrases: ["ubicacion espacial", "plano cartesiano", "puntos cardinales", "ubico las cosas"], terms: ["coordenadas", "croquis", "trayecto", "plano", "cartesiano", "mapa", "norte", "sur", "este", "oeste"] },
  { match: /cuerpos geometricos/, phrases: ["cuerpos geometricos", "prismas y piramides", "prismas rectos"], terms: ["prismas", "prisma", "piramides", "piramide", "cilindro", "cono", "esfera", "caras", "aristas", "vertices"] },
  { match: /figuras geometricas/, phrases: ["figuras geometricas", "eje de simetria", "simetria axial"], terms: ["simetria", "poligonos", "circulo", "circunferencia", "triangulo", "cuadrilatero", "geoplano"] },
  { match: /funciones vitales/, phrases: ["funciones vitales", "cadena alimentaria", "reproduccion sexual", "reproduccion asexual"], terms: ["reproduccion", "nutricion", "respiracion", "polinizacion", "ecosistema", "biodiversidad"] },
  { match: /fuerzas|calor/, phrases: ["efectos de la fuerza", "energia termica", "cambio de temperatura"], terms: ["fuerza", "movimiento", "deformacion", "friccion", "calor", "temperatura", "magnetismo"] },
  { match: /propiedades de los materiales/, phrases: ["estados de agregacion", "propiedades extensivas", "propiedades intensivas"], terms: ["masa", "volumen", "solido", "liquido", "gaseoso", "temperatura", "materia"] },
  { match: /sonido y la luz/, phrases: ["caracteristicas del sonido", "propagacion de la luz"], terms: ["sonido", "luz", "vibracion", "sombra", "reflexion", "refraccion"] },
  { match: /cuerpo humano/, phrases: ["cuerpo humano", "sistema inmunologico", "sistema nervioso", "sistema respiratorio", "sistema digestivo"], terms: ["sentidos", "organos", "salud", "higiene", "corazon", "pulmones", "vacunacion"] },
  { match: /escritura de nombres|propio/, phrases: ["mi nombre completo", "nombres de mis familiares", "nombre propio"], terms: ["nombre", "apellido", "familia", "escritura"] },
  { match: /diversidad linguistica/, phrases: ["diversidad linguistica", "lenguas indigenas", "pueblos originarios"], terms: ["lenguas", "linguistica", "indigena", "bilingue", "variantes"] },
  { match: /textos narrativos|narracion/, phrases: ["textos narrativos", "narracion de sucesos", "relaciones causales"], terms: ["narracion", "cuento", "leyenda", "fabula", "relato", "personajes"] },
  { match: /textos expositivos|informativos|nota informativa/, phrases: ["textos expositivos", "textos informativos", "nota informativa", "boletin informativo", "medios de comunicacion"], terms: ["periodico", "noticia", "expositivo", "informativo", "divulgacion"] },
  { match: /textos argumentativos|debate/, phrases: ["textos argumentativos", "argumentacion", "mesa redonda"], terms: ["argumento", "argumentos", "debate", "opinion", "postura", "tesis"] },
  { match: /derechos humanos|dignidad/, phrases: ["derechos humanos", "dignidad humana", "derechos de las ninas"], terms: ["derechos", "dignidad", "respeto", "igualdad", "justicia", "equidad"] },
  { match: /conflictos|cultura de paz/, phrases: ["cultura de paz", "resolucion de conflictos", "toma de decisiones"], terms: ["conflicto", "conflictos", "dialogo", "mediacion", "paz", "acuerdos"] },
];

const MATH_CONTENT_RE =
  /estudio de los numeros|suma y resta|multiplicacion y division|perimetro|area|volumen|medicion de longitud|medicion del tiempo|datos|proporcionalidad|probabilidad|ubicacion espacial|cuerpos geometricos|figuras geometricas/;

function loadShards(subdir) {
  const dir = path.join(SHARDS_ROOT, subdir);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      return Array.isArray(parsed.rows) ? parsed.rows : [];
    });
}

function isCleanMathHit(term, snippet) {
  const s = norm(snippet);
  if (
    term === "area" &&
    /\barea (?:de juego|comun|verde|de la escuela|escolar|de descanso|natural|protegida|libre)\b/.test(s) &&
    !/\b(?:perimetro|superficie|cuadrad|cm2|m2|rectangulo|triangulo|formula|reticula|hectarea)\b/.test(s)
  ) {
    return false;
  }
  if (term === "volumen" && /\bvolumen (?:de voz|de la voz|alto|bajo|de musica|de sonido)\b/.test(s)) return false;
  if (term === "regla" && /\b(?:reglas de|reglamento|respetar la regla|normas y reglas|regla de convivencia)\b/.test(s)) return false;
  if (term === "plano" && /\b(?:primer plano|plano didactico|en el plano personal|superficie plana)\b/.test(s) && !/\b(?:cartesiano|coordenadas|croquis|mapa|escala)\b/.test(s)) return false;
  if (term === "producto" && /\b(?:producto final|productos lacteos|productos quimicos|productos locales|productos alimenticios)\b/.test(s) && !/\b(?:multiplicacion|factores|cociente|operacion)\b/.test(s)) return false;
  if (term === "razon" && /\b(?:por esa razon|tiene razon|con razon|la razon de su)\b/.test(s) && !/\b(?:proporcion|porcentaje|magnitud|cociente)\b/.test(s)) return false;
  return true;
}

function buildQueryProfile(pda) {
  const nc = norm(pda.content_official);
  const np = norm(pda.pda_official);
  const phrases = new Set();
  const terms = new Set();

  for (const grp of DOMAIN_PHRASES) {
    if (grp.match.test(nc) || grp.match.test(np)) {
      for (const p of grp.phrases) phrases.add(p);
      for (const t of grp.terms) terms.add(t);
    }
  }
  // Add distinctive content words from content_official (stronger) and pda_official
  for (const w of nc.split(" ")) {
    if (w.length >= 6 && !STOPWORDS.has(w)) terms.add(w);
  }
  for (const w of np.split(" ")) {
    if (w.length >= 6 && !STOPWORDS.has(w)) terms.add(w);
  }
  const isMath = MATH_CONTENT_RE.test(nc);
  return {
    phrases: [...phrases].slice(0, 12),
    terms: [...terms].slice(0, 16),
    nc,
    isMath,
    isSpc: pda.field === "Saberes y Pensamiento Científico",
    isLenguajes: pda.field === "Lenguajes",
  };
}

function scoreUnit(unit, profile) {
  const titleNorm = norm(unit.title);
  const bodyNorm = norm(`${unit.extracted_from_pdf.excerpt} ${(unit.extracted_from_pdf.guiding_questions || []).join(" ")} ${(unit.extracted_from_pdf.consignas || []).join(" ")}`);
  const fullNorm = `${titleNorm} ${bodyNorm}`;

  const titlePhrases = [];
  const titleTerms = [];
  const bodyPhrases = [];
  const bodyTerms = [];

  for (const ph of profile.phrases) {
    const re = new RegExp(`\\b${escapeRegExp(ph)}\\b`);
    if (re.test(titleNorm)) titlePhrases.push(ph);
    else if (re.test(bodyNorm) && (!profile.isMath || isCleanMathHit(ph, bodyNorm))) bodyPhrases.push(ph);
  }
  for (const t of profile.terms) {
    const re = new RegExp(`\\b${escapeRegExp(t)}\\b`);
    if (re.test(titleNorm) && (!profile.isMath || isCleanMathHit(t, titleNorm))) titleTerms.push(t);
    else if (re.test(bodyNorm) && (!profile.isMath || isCleanMathHit(t, bodyNorm))) bodyTerms.push(t);
  }

  // Exact content phrase overlap in title — require multi-word substantive title (>= 12 chars & >= 2 words)
  const titleWords = titleNorm.split(" ").filter(Boolean);
  const exactContentHit =
    titleWords.length >= 2 &&
    titleNorm.length >= 12 &&
    profile.nc.length >= 12 &&
    (titleNorm.includes(profile.nc.slice(0, 22)) || profile.nc.includes(titleNorm));

  const titleScore = (exactContentHit ? 6 : 0) + titlePhrases.length * 4 + titleTerms.length * 2;
  const bodyScore = bodyPhrases.length * 2 + bodyTerms.length * 1;
  const totalScore = titleScore + bodyScore;

  return {
    titleScore,
    bodyScore,
    totalScore,
    exactContentHit,
    matchedTitle: [...new Set([...titlePhrases, ...titleTerms])],
    matchedBody: [...new Set([...bodyPhrases, ...bodyTerms])],
    matchedAll: [...new Set([...titlePhrases, ...titleTerms, ...bodyPhrases, ...bodyTerms])],
  };
}

function classifyUnitCandidate(unit, score, profile) {
  // Never match Trazos y Palabras to Math content
  if (profile.isMath && unit.book_category === "trazos_y_palabras") return null;
  // Never match Trazos y Números to non-SPC humanities/Lenguajes unless explicitly counting/math
  if (!profile.isSpc && unit.book_category === "trazos_y_numeros") return null;

  // Múltiples Lenguajes is literary/informative — hold to higher standard to prevent incidental hits
  if (unit.book_category === "multiples_lenguajes") {
    if (score.exactContentHit || (score.titleScore >= 4 && score.totalScore >= 5)) {
      return { status: "PEDAGOGICALLY_VERIFIED_OFFLINE", basis: `UNIT_TITLE_EXACT+DOMAIN(${score.matchedTitle.slice(0, 3).join(",")})` };
    }
    if (score.titleScore >= 2 && score.totalScore >= 4) {
      return { status: "AUTOMATED_PROPOSAL_PENDING_REVIEW", basis: `READING_TITLE_CANDIDATE(${score.matchedAll.slice(0, 3).join(",")})` };
    }
    return null;
  }

  // Nuestros Saberes / Trazos y Números / Trazos y Palabras / Cartografía / MGD
  // Prevent same-page sibling entries (e.g., "Variable" sharing p.102 with "Hectárea") from inheriting sibling's domain score:
  const isMultiEntryPage = unit.resource_id.includes("-2") || unit.resource_id.includes("-3") || unit.resource_id.includes("-4") || unit.resource_id.includes("-5");
  if (isMultiEntryPage && score.titleScore === 0) return null;

  // Canonical unambiguous math concept titles in Nuestros Saberes / Trazos y Números
  const CANONICAL_MATH_TITLES = new Set([
    "perimetro", "area", "volumen", "hectarea", "geoplano", "longitud", "masa",
    "capacidad", "simetria", "fracciones", "porcentaje", "probabilidad",
    "decenas", "centenas", "millares", "prisma", "prismas", "piramide", "piramides",
    "multiplicacion", "division", "suma", "resta", "calendario", "poligonos",
  ]);
  const singleTitleWord = norm(unit.title);
  const isCanonicalMathUnit =
    profile.isMath &&
    (unit.book_category === "nuestros_saberes" || unit.book_category === "trazos_y_numeros") &&
    CANONICAL_MATH_TITLES.has(singleTitleWord) &&
    score.matchedTitle.includes(singleTitleWord);

  if (
    isCanonicalMathUnit ||
    score.exactContentHit ||
    score.titleScore >= 4 ||
    (score.titleScore >= 2 && score.matchedBody.length >= 1) ||
    (unit.book_category === "nuestros_saberes" && !isMultiEntryPage && score.matchedBody.length >= 2 && score.bodyScore >= 3)
  ) {
    return {
      status: "PEDAGOGICALLY_VERIFIED_OFFLINE",
      basis: isCanonicalMathUnit
        ? `CANONICAL_MATH_UNIT(${singleTitleWord})+${unit.book_category.toUpperCase()}`
        : score.titleScore >= 2
          ? `UNIT_TITLE_MATCH(${(score.matchedTitle.length ? score.matchedTitle : [unit.title.slice(0, 28)]).slice(0, 3).join(",")})+${unit.book_category.toUpperCase()}`
          : `CONCEPT_MULTI_SIGNAL(${score.matchedBody.slice(0, 3).join(",")})+${unit.book_category.toUpperCase()}`,
    };
  }

  if ((score.titleScore >= 2 || (!isMultiEntryPage && score.matchedBody.length >= 2)) && score.totalScore >= 3) {
    return {
      status: "AUTOMATED_PROPOSAL_PENDING_REVIEW",
      basis: `EXCERPT_OVERLAP_CANDIDATE(${score.matchedAll.slice(0, 3).join(",")})+${unit.book_category.toUpperCase()}`,
    };
  }
  return null;
}

function matchSepProjectsToCatalog(sepProjectsText, gradeProjects) {
  const ns = norm(sepProjectsText);
  if (!ns) return [];
  const hits = [];
  for (const p of gradeProjects) {
    const np = norm(p.name);
    const probe = np.split(" ").slice(0, 4).join(" ");
    if (np.length >= 8 && (ns.includes(np) || (probe.length >= 12 && ns.includes(probe)))) {
      hits.push(p);
    }
  }
  return hits;
}

function main() {
  const force = process.argv.includes("--force");
  const pdas = loadShards("pda");
  const v5Links = loadShards("project_pda");
  const linkedPdaIds = new Set(v5Links.map((l) => l.pda_id));
  const unlinkedAll = pdas.filter((p) => !linkedPdaIds.has(p.pda_id));
  const sep = JSON.parse(fs.readFileSync(SEP_TABLES_PATH, "utf8"));

  const statusCounts = {
    OFFICIAL_SEP_VERIFIED: 0,
    PEDAGOGICALLY_VERIFIED_OFFLINE: 0,
    AUTOMATED_PROPOSAL_PENDING_REVIEW: 0,
    NO_VERIFIABLE_CORRESPONDENCE: 0,
  };
  const spcStatusCounts = { ...statusCounts };
  const primaryRelCounts = {};
  const totalLinkRecordsByType = {};
  let totalCandidateLinks = 0;

  for (let g = 1; g <= 6; g++) {
    const ckPath = path.join(CHECKPOINT_DIR, `unlinked-364-v6-g${g}.checkpoint.json`);
    if (!force && fs.existsSync(ckPath)) {
      const existing = JSON.parse(fs.readFileSync(ckPath, "utf8"));
      accumulate(existing.summary, statusCounts, spcStatusCounts, primaryRelCounts, totalLinkRecordsByType);
      totalCandidateLinks += existing.summary.total_links_emitted;
      console.log(`RESUME G${g}: ${existing.pda_evaluations.length} unlinked PDAs`);
      continue;
    }

    const paCk = JSON.parse(fs.readFileSync(path.join(CHECKPOINT_DIR, `projects-activities-g${g}.checkpoint.json`), "utf8"));
    const npCk = JSON.parse(fs.readFileSync(path.join(CHECKPOINT_DIR, `nonproject-resources-g${g}.checkpoint.json`), "utf8"));

    const gradeProjects = paCk.projects;
    const gradeActivities = paCk.activities;
    const gradeUnits = npCk.resources;
    const gradeUnlinked = unlinkedAll.filter((p) => Number(p.grade) === g);

    const pdaEvaluations = [];
    const gStatus = { OFFICIAL_SEP_VERIFIED: 0, PEDAGOGICALLY_VERIFIED_OFFLINE: 0, AUTOMATED_PROPOSAL_PENDING_REVIEW: 0, NO_VERIFIABLE_CORRESPONDENCE: 0 };
    const gSpcStatus = { ...gStatus };
    const gPrimaryRel = {};
    const gLinkTypes = {};
    let gLinksEmitted = 0;

    for (const pda of gradeUnlinked) {
      const profile = buildQueryProfile(pda);
      const links = [];

      // 1. Official SEP Vinculación table -> DIRECT_PROJECT (highest authority)
      const sepRow = sep.rows.find(
        (r) =>
          r.grades?.[String(g)] &&
          (norm(r.content) === profile.nc ||
            (profile.nc.length >= 25 && norm(r.content).includes(profile.nc.slice(0, 28))) ||
            (norm(r.content).length >= 25 && profile.nc.includes(norm(r.content).slice(0, 28)))),
      );
      const sepProjects = matchSepProjectsToCatalog(sepRow?.grades?.[String(g)]?.projects_text || "", gradeProjects);
      for (const proj of sepProjects) {
        const projActs = gradeActivities
          .filter((a) => a.project_id === proj.project_id && a.curated_pedagogical.substance_level !== "LOW")
          .slice(0, 4)
          .map((a) => a.activity_id);
        links.push({
          link_id: `V6-LK-SEP-${proj.project_id}__${pda.pda_id}`,
          pda_id: pda.pda_id,
          grade: g,
          field: pda.field,
          relation_type: "DIRECT_PROJECT",
          target_id: proj.project_id,
          target_kind: "project_ltg",
          book: proj.book,
          title: proj.name,
          pages_printed: `${proj.pages_printed.start}-${proj.pages_printed.end}`,
          pages_pdf: `${proj.pages_pdf.start}-${proj.pages_pdf.end}`,
          pdf_sha256_prefix: proj.pdf_sha256_prefix,
          supporting_activity_ids: projActs,
          correspondence_status: "OFFICIAL_SEP_VERIFIED",
          evidence_basis: `SEP_VINCULACION_PDF_P${sepRow?.pdf_page ?? "n/d"}+PROJECT_PDF_${proj.pdf_sha256_prefix}`,
          rank_score: 100,
          v5_existing: false,
        });
      }

      // 2. Non-project structured units (Nuestros Saberes, Trazos y números, Trazos y palabras, Múltiples Lenguajes, Cartografía, MGD)
      const unitHits = [];
      for (const unit of gradeUnits) {
        const sc = scoreUnit(unit, profile);
        if (sc.totalScore < 2) continue;
        const cls = classifyUnitCandidate(unit, sc, profile);
        if (!cls) continue;
        // Book-priority tiebreaker
        const bookBonus =
          unit.book_category === "trazos_y_numeros" && profile.isMath
            ? 2.5
            : unit.book_category === "nuestros_saberes"
              ? 2
              : unit.book_category === "trazos_y_palabras" && profile.isLenguajes
                ? 2
                : unit.book_category === "cartografia" || unit.book_category === "mexico_grandeza_diversidad"
                  ? 1
                  : 0;
        unitHits.push({ unit, sc, cls, rank: sc.totalScore + bookBonus });
      }
      unitHits.sort((a, b) => {
        const pa = a.cls.status === "PEDAGOGICALLY_VERIFIED_OFFLINE" ? 1 : 0;
        const pb = b.cls.status === "PEDAGOGICALLY_VERIFIED_OFFLINE" ? 1 : 0;
        return pb - pa || b.rank - a.rank || a.unit.pages_printed.start - b.unit.pages_printed.start;
      });

      const keptVerifiedUnits = unitHits.filter((h) => h.cls.status === "PEDAGOGICALLY_VERIFIED_OFFLINE").slice(0, 3);
      const keptProposalUnits = unitHits.filter((h) => h.cls.status === "AUTOMATED_PROPOSAL_PENDING_REVIEW").slice(0, 2);

      for (const h of [...keptVerifiedUnits, ...keptProposalUnits]) {
        links.push({
          link_id: `V6-LK-NP-${h.unit.resource_id}__${pda.pda_id}`,
          pda_id: pda.pda_id,
          grade: g,
          field: pda.field,
          relation_type: h.unit.relation_type,
          target_id: h.unit.resource_id,
          target_kind: "nonproject_resource",
          book: h.unit.book,
          title: h.unit.title,
          pages_printed: `${h.unit.pages_printed.start}-${h.unit.pages_printed.end}`,
          pages_pdf: `${h.unit.pages_pdf.start}-${h.unit.pages_pdf.end}`,
          pdf_sha256_prefix: h.unit.pdf_sha256_prefix,
          correspondence_status: h.cls.status,
          evidence_basis: h.cls.basis,
          matched_terms: h.sc.matchedAll.slice(0, 6),
          rank_score: h.rank,
          v5_existing: false,
        });
      }

      // 3. Complementary activities inside existing project books (only when no DIRECT_PROJECT exists)
      if (sepProjects.length === 0) {
        const actHits = [];
        for (const act of gradeActivities) {
          if (act.curated_pedagogical.substance_level === "LOW") continue;
          const actText = norm(
            `${act.title} ${act.curated_pedagogical.pedagogical_summary} ${(act.extracted_from_pdf.guiding_questions || []).join(" ")} ${(act.extracted_from_pdf.evidence_or_consignas || []).join(" ")}`,
          );
          let phHits = [];
          let tmHits = [];
          for (const ph of profile.phrases) {
            if (new RegExp(`\\b${escapeRegExp(ph)}\\b`).test(actText) && (!profile.isMath || isCleanMathHit(ph, actText))) {
              phHits.push(ph);
            }
          }
          for (const t of profile.terms) {
            if (new RegExp(`\\b${escapeRegExp(t)}\\b`).test(actText) && (!profile.isMath || isCleanMathHit(t, actText))) {
              tmHits.push(t);
            }
          }
          const score = phHits.length * 3 + tmHits.length;
          if (score >= 4 && phHits.length + tmHits.length >= 2) {
            actHits.push({ act, phHits, tmHits, score });
          }
        }
        actHits.sort((a, b) => b.score - a.score);
        // Keep top 1-2 distinct projects' best activity
        const seenProj = new Set();
        let added = 0;
        for (const h of actHits) {
          if (seenProj.has(h.act.project_id)) continue;
          seenProj.add(h.act.project_id);
          const status = h.score >= 5 && (h.phHits.length >= 1 || h.tmHits.length >= 3)
            ? "PEDAGOGICALLY_VERIFIED_OFFLINE"
            : "AUTOMATED_PROPOSAL_PENDING_REVIEW";
          links.push({
            link_id: `V6-LK-COMP-ACT${h.act.activity_id}__${pda.pda_id}`,
            pda_id: pda.pda_id,
            grade: g,
            field: pda.field,
            relation_type: "COMPLEMENTARY_ACTIVITY",
            target_id: String(h.act.activity_id),
            target_project_id: h.act.project_id,
            target_kind: "activity_ltg",
            book: h.act.book,
            title: `${h.act.title} (act. ${h.act.activity_id})`,
            pages_printed: `${h.act.pages_printed.start}-${h.act.pages_printed.end}`,
            pages_pdf: `${h.act.pages_pdf.start}-${h.act.pages_pdf.end}`,
            pdf_sha256_prefix: h.act.pdf_sha256_prefix,
            correspondence_status: status,
            evidence_basis: `COMP_ACT_ALIGN(${[...h.phHits, ...h.tmHits].slice(0, 4).join(",")})`,
            matched_terms: [...h.phHits, ...h.tmHits].slice(0, 6),
            rank_score: h.score,
            v5_existing: false,
          });
          added += 1;
          if (added >= 2) break;
        }
      }

      // Rank links: OFFICIAL_SEP_VERIFIED > PEDAGOGICALLY_VERIFIED_OFFLINE > AUTOMATED_PROPOSAL_PENDING_REVIEW
      const tier = (s) => (s === "OFFICIAL_SEP_VERIFIED" ? 3 : s === "PEDAGOGICALLY_VERIFIED_OFFLINE" ? 2 : 1);
      links.sort((a, b) => tier(b.correspondence_status) - tier(a.correspondence_status) || b.rank_score - a.rank_score);

      const best = links[0] || null;
      const bestStatus = best ? best.correspondence_status : "NO_VERIFIABLE_CORRESPONDENCE";
      const primaryRel = best ? best.relation_type : "NONE";

      gStatus[bestStatus] += 1;
      if (profile.isSpc) gSpcStatus[bestStatus] += 1;
      gPrimaryRel[primaryRel] = (gPrimaryRel[primaryRel] || 0) + 1;
      for (const lk of links) {
        gLinkTypes[lk.relation_type] = (gLinkTypes[lk.relation_type] || 0) + 1;
        gLinksEmitted += 1;
      }

      pdaEvaluations.push({
        pda_id: pda.pda_id,
        grade: g,
        phase: pda.phase,
        field: pda.field,
        content_official: pda.content_official,
        pda_official: pda.pda_official,
        primary_correspondence_status: bestStatus,
        primary_relation_type: primaryRel,
        sep_vinculacion_found_row: Boolean(sepRow),
        sep_vinculacion_pdf_page: sepRow?.pdf_page ?? null,
        verified_links_count: links.filter((l) => l.correspondence_status !== "AUTOMATED_PROPOSAL_PENDING_REVIEW").length,
        proposals_count: links.filter((l) => l.correspondence_status === "AUTOMATED_PROPOSAL_PENDING_REVIEW").length,
        links,
      });
    }

    pdaEvaluations.sort((a, b) => a.pda_id.localeCompare(b.pda_id));
    const gSummary = {
      unlinked_pdas: pdaEvaluations.length,
      status_counts: gStatus,
      spc_status_counts: gSpcStatus,
      primary_relation_counts: gPrimaryRel,
      link_records_by_type: gLinkTypes,
      total_links_emitted: gLinksEmitted,
    };

    atomicWriteJson(ckPath, {
      schema_version: "V6-UNLINKED-364-EVALUATION-CHECKPOINT-V1",
      grade: g,
      generated_at: new Date().toISOString(),
      summary: gSummary,
      pda_evaluations: pdaEvaluations,
    });
    accumulate(gSummary, statusCounts, spcStatusCounts, primaryRelCounts, totalLinkRecordsByType);
    totalCandidateLinks += gLinksEmitted;
    console.log(`DONE G${g}: ${pdaEvaluations.length} PDAs | ${JSON.stringify(gStatus)}`);
  }

  console.log(
    `UNLINKED_364_V6_COMPLETE: ${JSON.stringify({
      status_counts: statusCounts,
      spc_status_counts: spcStatusCounts,
      primary_relation_counts: primaryRelCounts,
      total_link_records_by_type: totalLinkRecordsByType,
      total_candidate_links: totalCandidateLinks,
    })}`,
  );
}

function accumulate(s, statusCounts, spcStatusCounts, primaryRelCounts, totalLinkRecordsByType) {
  for (const [k, v] of Object.entries(s.status_counts || {})) statusCounts[k] = (statusCounts[k] || 0) + v;
  for (const [k, v] of Object.entries(s.spc_status_counts || {})) spcStatusCounts[k] = (spcStatusCounts[k] || 0) + v;
  for (const [k, v] of Object.entries(s.primary_relation_counts || {})) primaryRelCounts[k] = (primaryRelCounts[k] || 0) + v;
  for (const [k, v] of Object.entries(s.link_records_by_type || {})) totalLinkRecordsByType[k] = (totalLinkRecordsByType[k] || 0) + v;
}

main();
