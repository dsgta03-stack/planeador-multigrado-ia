import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SHARDS_ROOT = path.join(REPO_ROOT, "recovery", "curricular-source", "data");
const MANIFEST_PATH = path.join(__dirname, "ltg-library-manifest.json");
const SEP_TABLES_PATH =
  "C:/Users/Sanchez O/multiplan-ltg-library/extracted-text/sep-vinculacion-tables.json";
const AUDIT_DIR =
  "C:/Users/Sanchez O/.gemini/antigravity/brain/2ebd03ad-17e6-4825-a33c-11f37e5c414d/scratch/catalog-v5-audit";

const STOPWORDS = new Set([
  "para", "como", "desde", "hasta", "sobre", "entre", "durante", "mediante", "hacia",
  "donde", "cuando", "cuales", "cual", "quien", "este", "esta", "estos", "estas",
  "todo", "toda", "todos", "todas", "otro", "otra", "otros", "otras", "mismo", "misma",
  "algo", "cada", "solo", "pero", "sino", "unos", "unas", "unos", "porque", "aunque",
  "diferentes", "diversos", "diversas", "situaciones", "contexto", "contextos",
  "cotidianas", "cotidiana", "entorno", "escuela", "comunidad", "familia", "aula",
  "identifica", "reconoce", "describe", "explica", "compara", "ordena", "representa",
  "resuelve", "problemas", "problematicas", "utiliza", "emplea", "apoyo", "partir",
  "manera", "forma", "formas", "traves", "elementos", "caracteristicas", "propiedades",
  "parte", "tipo", "tipos", "valor", "valores", "relacion", "relaciones", "proceso",
  "procesos", "cambios", "acciones", "manera", "puede", "pueden", "sean", "sido",
  "tiene", "tienen", "hacen", "hacer", "usando", "para", "como", "mas", "menos",
  "primero", "despues", "luego", "finalmente", "paulatinamente", "expresa", "oralmente",
  "escrita", "lengua", "materna", "espanol", "posible", "dado", "dada", "partes",
  "estudio", "nocion", "nociones", "calculo", "construccion", "interpretacion",
  "organizacion", "relacion", "caracteristicas", "propiedades", "efectos", "cambios",
  "regularidades", "diversas", "diversos", "varios", "varias", "numeros", "numero",
]);

function norm(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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

// High-precision domain phrases for Math / SPC PDAs to avoid false keyword hits
const SPC_DOMAIN_PHRASES = [
  { match: /estudio de los numeros/, queries: ["sucesion numerica", "numeros naturales", "valor posicional", "decenas", "centenas", "millares", "fracciones", "numeros decimales", "sistema de numeracion", "muchos o pocos", "cuenta de uno en uno", "cuenta de dos en dos", "numero uno", "numero dos", "numero tres", "recta numerica", "colecciones"] },
  { match: /suma y resta/, queries: ["suma", "resta", "adicion", "sustraccion", "algoritmo", "operaciones inversas", "problemas aditivos"] },
  { match: /multiplicacion y division/, queries: ["multiplicacion", "division", "producto", "cociente", "tablas de multiplicar", "reparto", "factores"] },
  { match: /perimetro|area|volumen/, queries: ["perimetro", "area", "superficie", "contorno", "reticula", "cuadricula", "poligonos", "hectarea", "unidades cuadradas", "volumen", "prismas", "cubos", "triangulos", "cuadrilateros"] },
  { match: /medicion de longitud|masa y capacidad/, queries: ["medicion de longitud", "longitud", "unidades arbitrarias", "recta numerica", "metro", "centimetro", "decimetro", "kilogramo", "litro", "masa", "capacidad", "balanza", "regla"] },
  { match: /medicion del tiempo/, queries: ["medicion del tiempo", "calendario", "reloj", "hora", "minutos", "segundos", "dia", "semana", "mes", "ano"] },
  { match: /organizacion e interpretacion de datos/, queries: ["tabla de frecuencias", "grafica de barras", "pictograma", "encuesta", "moda", "media aritmetica", "grafica circular", "datos"] },
  { match: /proporcionalidad/, queries: ["proporcionalidad", "porcentaje", "tanto por ciento", "regla de tres", "valor unitario", "razon"] },
  { match: /probabilidad/, queries: ["probabilidad", "azar", "aleatorio", "experimento aleatorio", "suceso", "probable", "imposible"] },
  { match: /ubicacion espacial/, queries: ["ubicacion espacial", "plano cartesiano", "coordenadas", "croquis", "puntos cardinales", "trayecto", "mapa"] },
  { match: /cuerpos geometricos/, queries: ["cuerpos geometricos", "prismas", "piramides", "cilindro", "cono", "esfera", "caras", "aristas", "vertices"] },
  { match: /figuras geometricas/, queries: ["figuras geometricas", "simetria", "eje de simetria", "poligonos", "circulo", "circunferencia", "triangulo", "cuadrilatero"] },
  { match: /funciones vitales/, queries: ["funciones vitales", "reproduccion", "nutricion", "respiracion", "polinizacion", "cadena alimentaria", "ecosistema"] },
  { match: /fuerzas|calor/, queries: ["fuerza", "movimiento", "deformacion", "friccion", "calor", "temperatura", "energia termica", "magnetismo"] },
  { match: /propiedades de los materiales/, queries: ["masa", "volumen", "longitud", "temperatura", "estados de agregacion", "solido", "liquido", "gaseoso"] },
  { match: /sonido y la luz/, queries: ["sonido", "luz", "vibracion", "sombra", "reflexion", "refraccion"] },
  { match: /cuerpo humano/, queries: ["cuerpo humano", "sistema", "sentidos", "organos", "salud", "higiene", "corazon", "pulmones"] },
  { match: /entorno natural/, queries: ["entorno natural", "seres vivos", "plantas", "animales", "biodiversidad", "agua", "suelo"] },
  { match: /cambios y regularidades/, queries: ["ciclo", "estaciones", "dia y noche", "fases de la luna", "fenomenos naturales"] },
  { match: /objetos del entorno/, queries: ["objetos del entorno", "materiales", "flexibilidad", "resistencia", "transparencia"] },
];

function extractSearchTerms(pda) {
  const nc = norm(pda.content_official);
  const np = norm(pda.pda_official);
  const out = [];
  if (pda.field === "Saberes y Pensamiento Científico") {
    for (const grp of SPC_DOMAIN_PHRASES) {
      if (grp.match.test(nc)) out.push(...grp.queries);
    }
  }
  const tokens = `${nc} ${np}`
    .split(" ")
    .filter((w) => w.length >= 6 && !STOPWORDS.has(w));
  const freq = new Map();
  for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
  for (const [w] of [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    if (!out.includes(w)) out.push(w);
  }
  return [...new Set(out)].slice(0, 12);
}

// Strict false-positive guard for math terms in non-math prose
function isCleanMathHit(term, snippet) {
  const s = norm(snippet);
  if (term === "area" && /\barea (?:de juego|comun|verde|de la escuela|escolar|de descanso|natural|protegida|libre)\b/.test(s) && !/\b(?:perimetro|superficie|cuadrad|cm2|m2|rectangulo|triangulo|formula|reticula|hectarea)\b/.test(s)) {
    return false;
  }
  if (term === "volumen" && /\bvolumen (?:de voz|de la voz|alto|bajo|de musica|de sonido)\b/.test(s)) {
    return false;
  }
  if (term === "regla" && /\b(?:reglas de|reglamento|respetar la regla|normas y reglas|regla de convivencia)\b/.test(s)) {
    return false;
  }
  if (term === "peso" && /\b(?:pesos mexicanos|cuesta|precio|moneda|sobrepeso)\b/.test(s) && !/\b(?:balanza|masa|gramo|kilogramo|fuerza|gravedad)\b/.test(s)) {
    return false;
  }
  if (term === "plano" && /\b(?:primer plano|plano didactico|en el plano personal|superficie plana)\b/.test(s) && !/\b(?:cartesiano|coordenadas|croquis|mapa|escala)\b/.test(s)) {
    return false;
  }
  return true;
}

function isNonContentPage(text) {
  const n = norm(text);
  if (/\b(?:creditos iconograficos|referencias bibliograficas|bibliografia|fuentes consultadas|fuentes de consulta|anexo|indice|glosario|creditos editoriales|como leer este libro)\b/.test(n.slice(0, 260))) {
    return true;
  }
  if (/(?:bajo licencia|fotografia de|ilustracion de|archivo iconografico|\(arr\.\)|\(ab\.\)|\(izq\.\)|\(der\.\))/.test(n) && (text.match(/\bp\.\s*\d+/g) || []).length >= 2) {
    return true;
  }
  if ((n.match(/\b(?:19|20)\d{2}\)\s*\./g) || []).length >= 2) {
    return true;
  }
  // Author bibliography entries like "apellido, nombre (2018)"
  const bibPattern = (text.match(/[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+,\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?\s*\((?:19|20)\d{2}\)/g) || []).length;
  if (bibPattern >= 2) return true;
  // Indesign metadata-only pages
  if (/\.indb\s+\d+/.test(text) && n.replace(/indb|ciudad de mexico|archivo iconografico/g, "").length < 100) {
    return true;
  }
  return false;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchBookPages(bookCache, terms, maxHits = 3, requireMathGuard = false, excludeFrontPages = 7) {
  const scored = [];
  for (const pg of bookCache.pages) {
    if (pg.pdf_page <= excludeFrontPages || pg.char_count < 60) continue;
    if (isNonContentPage(pg.text)) continue;
    const nt = norm(pg.text);
    const matched = [];
    for (const term of terms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`);
      const m = re.exec(nt);
      if (!m) continue;
      const idx = m.index;
      const snipRaw = nt.slice(Math.max(0, idx - 60), Math.min(nt.length, idx + 120));
      if (requireMathGuard && !isCleanMathHit(term, snipRaw)) continue;
      matched.push(term);
    }
    if (matched.length >= 2 || (matched.length === 1 && matched[0].includes(" "))) {
      const excerpt = pg.text.replace(/\s+/g, " ").trim().slice(0, 260);
      // Extract printed page heuristic from last/first number in page
      const nums = pg.text.match(/\b(\d{1,3})\b/g) || [];
      const firstNum = nums.length ? Number(nums[0]) : null;
      const lastNum = nums.length ? Number(nums[nums.length - 1]) : null;
      const printedGuess =
        lastNum && Math.abs(lastNum - pg.pdf_page) <= 10
          ? lastNum
          : firstNum && Math.abs(firstNum - pg.pdf_page) <= 10
            ? firstNum
            : pg.pdf_page;
      scored.push({
        pdf_page: pg.pdf_page,
        printed_page_guess: printedGuess,
        score: matched.reduce((s, t) => s + (t.includes(" ") ? 3 : 1), 0),
        matched_terms: matched.slice(0, 6),
        excerpt,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.pdf_page - b.pdf_page);
  return scored.slice(0, maxHits);
}

function matchSepProjectsToCatalog(sepProjectsText, gradeProjects) {
  const ns = norm(sepProjectsText);
  if (!ns) return [];
  const hits = [];
  for (const p of gradeProjects) {
    const np = norm(p.name);
    const probe = np.split(" ").slice(0, 4).join(" ");
    if (np.length >= 8 && (ns.includes(np) || (probe.length >= 12 && ns.includes(probe)))) {
      hits.push({ project_id: p.project_id, book: p.book, name: p.name, pages: `${p.start_page}-${p.end_page}` });
    }
  }
  return hits;
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const sep = JSON.parse(fs.readFileSync(SEP_TABLES_PATH, "utf8"));
  const projects = JSON.parse(fs.readFileSync(path.join(AUDIT_DIR, "projects_ltg_all_427.json"), "utf8"));
  const pdas = loadShards("pda");
  const links = loadShards("project_pda");
  const linkedIds = new Set(links.map((l) => l.pda_id));
  const unlinked = pdas.filter((p) => !linkedIds.has(p.pda_id));

  // Load non-project reference books grouped by grade
  const nsByGrade = new Map();
  const otherByGrade = new Map();
  const projByGrade = new Map();

  for (const b of manifest.books) {
    if (!b.extracted_pages_json || !fs.existsSync(b.extracted_pages_json)) continue;
    const cache = JSON.parse(fs.readFileSync(b.extracted_pages_json, "utf8"));
    const bundle = { entry: b, cache };
    if (b.category === "nuestros_saberes") {
      nsByGrade.set(Number(b.grade), bundle);
    } else if (["trazos_y_numeros", "trazos_y_palabras", "multiples_lenguajes", "cartografia", "mexico_grandeza_diversidad"].includes(b.category)) {
      const list = otherByGrade.get(Number(b.grade)) || [];
      list.push(bundle);
      otherByGrade.set(Number(b.grade), list);
    } else if (["proyectos_de_aula", "proyectos_escolares", "proyectos_comunitarios"].includes(b.category)) {
      const list = projByGrade.get(Number(b.grade)) || [];
      list.push(bundle);
      projByGrade.set(Number(b.grade), list);
    }
  }

  const results = [];
  const countsByCategory = {
    DIRECT_PROJECT_LINK: 0,
    COMPLEMENTARY_ACTIVITY: 0,
    NUESTROS_SABERES_REFERENCE: 0,
    OTHER_LTG_SUPPORT: 0,
    NO_VERIFIABLE_LTG_CORRESPONDENCE: 0,
  };
  const spcCounts = { ...countsByCategory };

  for (const pda of unlinked) {
    const g = Number(pda.grade);
    const isSpc = pda.field === "Saberes y Pensamiento Científico";
    const nc = norm(pda.content_official);
    const terms = extractSearchTerms(pda);
    const gradeProjects = projects.filter((p) => Number(p.grade) === g);

    // 1. Check official SEP Vinculación table
    const sepRow = sep.rows.find(
      (r) =>
        r.grades[String(g)] &&
        (norm(r.content) === nc ||
          (nc.length >= 25 && norm(r.content).includes(nc.slice(0, 28))) ||
          (norm(r.content).length >= 25 && nc.includes(norm(r.content).slice(0, 28)))),
    );
    const sepProjectsRaw = sepRow?.grades[String(g)]?.projects_text || "";
    const sepMatchedProjects = matchSepProjectsToCatalog(sepProjectsRaw, gradeProjects);

    // 2. Search Nuestros Saberes (same grade)
    const nsBundle = nsByGrade.get(g);
    const nsHits = nsBundle ? searchBookPages(nsBundle.cache, terms, 3, isSpc, 8) : [];

    const isMathContent =
      /estudio de los numeros|suma y resta|multiplicacion y division|perimetro|area|volumen|medicion de longitud|medicion del tiempo|datos|proporcionalidad|probabilidad|ubicacion espacial|cuerpos geometricos/.test(nc);

    // 3. Search other LTG books (same grade: skip trazos_y_palabras for Math contents)
    const otherHits = [];
    for (const ob of otherByGrade.get(g) || []) {
      if (isMathContent && ob.entry.category === "trazos_y_palabras") continue;
      const hits = searchBookPages(ob.cache, terms, 2, isSpc, ob.entry.category === "trazos_y_numeros" ? 5 : 6);
      const filteredHits = isMathContent && ob.entry.category !== "trazos_y_numeros"
        ? hits.filter((h) => h.score >= 3 || (h.matched_terms.length >= 2 && h.matched_terms.some((t) => ["kilogramo", "balanza", "perimetro", "hectarea", "cuadricula", "metro", "litro", "prismas", "piramides", "fracciones", "porcentaje", "probabilidad"].includes(t))))
        : hits;
      if (filteredHits.length > 0) {
        otherHits.push({
          book: ob.entry.title,
          category: ob.entry.category,
          pdf_file: ob.entry.filename,
          sha256_prefix: ob.entry.sha256.slice(0, 12),
          pages: filteredHits,
        });
      }
    }

    // 4. Search project books for genuinely relevant complementary activities if no SEP direct project
    const compProjectHits = [];
    if (sepMatchedProjects.length === 0) {
      for (const pb of projByGrade.get(g) || []) {
        const hits = searchBookPages(pb.cache, terms, 2, isSpc, 8);
        for (const h of hits) {
          if (h.score >= 3) {
            compProjectHits.push({
              book: pb.entry.title,
              category: pb.entry.category,
              pdf_file: pb.entry.filename,
              sha256_prefix: pb.entry.sha256.slice(0, 12),
              pdf_page: h.pdf_page,
              printed_page_guess: h.printed_page_guess,
              score: h.score,
              matched_terms: h.matched_terms,
              excerpt: h.excerpt,
            });
          }
        }
      }
      compProjectHits.sort((a, b) => b.score - a.score);
    }

    // Determine primary honest category (strict quality thresholds; no weak 2-token noise)
    let primaryCategory = "NO_VERIFIABLE_LTG_CORRESPONDENCE";
    const nsTopScore = nsHits[0]?.score ?? 0;
    const otherTopScore = otherHits.reduce((mx, o) => Math.max(mx, o.pages[0]?.score ?? 0), 0);
    const hasTrazosNumeros = otherHits.some((o) => o.category === "trazos_y_numeros");

    if (sepMatchedProjects.length > 0) {
      primaryCategory = "DIRECT_PROJECT_LINK";
    } else if (isMathContent && hasTrazosNumeros) {
      primaryCategory = "OTHER_LTG_SUPPORT";
    } else if (nsTopScore >= 3) {
      primaryCategory = "NUESTROS_SABERES_REFERENCE";
    } else if (compProjectHits.length > 0 && compProjectHits[0].score >= 4) {
      primaryCategory = "COMPLEMENTARY_ACTIVITY";
    } else if (otherTopScore >= 3) {
      primaryCategory = "OTHER_LTG_SUPPORT";
    } else if (isMathContent && nsHits.length >= 1 && nsHits[0].matched_terms.length >= 2) {
      primaryCategory = "NUESTROS_SABERES_REFERENCE";
    }

    countsByCategory[primaryCategory] += 1;
    if (isSpc) spcCounts[primaryCategory] += 1;

    results.push({
      pda_id: pda.pda_id,
      grade: g,
      phase: pda.phase,
      field: pda.field,
      content_official: pda.content_official,
      pda_official: pda.pda_official,
      primary_category: primaryCategory,
      sep_vinculacion: {
        found_row: Boolean(sepRow),
        sep_pdf_page: sepRow?.pdf_page ?? null,
        has_official_project: Boolean(sepRow?.grades[String(g)]?.has_official_project),
        matched_catalog_projects: sepMatchedProjects,
        raw_sep_text: sepProjectsRaw ? sepProjectsRaw.slice(0, 260) : null,
      },
      nuestros_saberes_refs: nsBundle
        ? {
            book: nsBundle.entry.title,
            pdf_file: nsBundle.entry.filename,
            sha256_prefix: nsBundle.entry.sha256.slice(0, 12),
            hits: nsHits,
          }
        : null,
      other_ltg_refs: otherHits.slice(0, 3),
      complementary_project_candidates: compProjectHits.slice(0, 2),
      terms_used: terms,
    });
  }

  // Sort SPC first, then by grade & pda_id
  results.sort((a, b) => {
    const as = a.field === "Saberes y Pensamiento Científico" ? 0 : 1;
    const bs = b.field === "Saberes y Pensamiento Científico" ? 0 : 1;
    return as - bs || a.grade - b.grade || a.pda_id.localeCompare(b.pda_id);
  });

  const targetMathIds = new Set([
    "F3-SPC-1-026",
    "F3-SPC-2-037",
    "F4-SPC-3-045",
    "F4-SPC-4-047",
    "F5-SPC-5-060",
    "F5-SPC-6-061",
  ]);

  const payload = {
    schema_version: "UNLINKED-364-PDA-COVERAGE-V1",
    generated_at: new Date().toISOString(),
    ai_calls: 0,
    catalog_v5_modified: false,
    supabase_modified: false,
    library_books_loaded: {
      nuestros_saberes_grades: [...nsByGrade.keys()].sort(),
      project_books_grades: [...projByGrade.keys()].sort(),
      other_ltg_grades: [...otherByGrade.keys()].sort(),
    },
    totals: {
      unlinked_pdas_analyzed: results.length,
      spc_unlinked_analyzed: results.filter((r) => r.field === "Saberes y Pensamiento Científico").length,
      overall_by_category: countsByCategory,
      spc_by_category: spcCounts,
      previously_unlinked_now_with_verified_source:
        results.length - countsByCategory.NO_VERIFIABLE_LTG_CORRESPONDENCE,
    },
    ea092f13_six_math_pdas: results.filter((r) => targetMathIds.has(r.pda_id)),
    spc_116_pdas: results.filter((r) => r.field === "Saberes y Pensamiento Científico"),
    all_364_pdas: results,
  };

  const outPath = path.join(__dirname, "unlinked-364-pda-coverage.json");
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ status: "UNLINKED_364_ANALYZED", totals: payload.totals }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
