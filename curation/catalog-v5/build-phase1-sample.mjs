import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadV5ReadOnlyData, TARGET_MATH_PDA_IDS } from "./audit-math-pda-gaps.mjs";
import {
  cleanProjectPurposeAndProduct,
  detectActivityDefects,
  normalizeOcrMaterials,
  stripEditorialCredits,
  validateCuratedSample,
} from "./curation-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function buildV5Index(data) {
  const pdasById = new Map(data.pdas.map((r) => [r.pda_id, r]));
  const projectsById = new Map(data.projects.map((r) => [r.project_id, r]));
  const activitiesById = new Map(data.activities.map((r) => [Number(r.id), r]));
  const activitiesByProject = new Map();
  for (const a of data.activities) {
    const list = activitiesByProject.get(a.project_id) || [];
    list.push(a);
    activitiesByProject.set(a.project_id, list);
  }
  const linksByPdaId = new Map();
  for (const l of data.links) {
    const list = linksByPdaId.get(l.pda_id) || [];
    list.push(l);
    linksByPdaId.set(l.pda_id, list);
  }
  return { pdasById, projectsById, activitiesById, activitiesByProject, linksByPdaId };
}

function buildActivitySample(act, proj, enrichment) {
  const defectsBefore = detectActivityDefects(act, proj);
  const matNorm = normalizeOcrMaterials(act.materials);
  const evCredit = stripEditorialCredits(act.evidence_or_record ?? "");
  const evTruncated =
    defectsBefore.includes("EVIDENCE_DANGLING_COLON") ||
    defectsBefore.includes("EVIDENCE_TRUNCATED");
  const qTruncated = defectsBefore.includes("QUESTIONS_UNCLOSED_TRUNCATED");
  const pendingPdf =
    evTruncated ||
    qTruncated ||
    defectsBefore.includes("EVIDENCE_REFERENCES_MISSING_VISUAL") ||
    defectsBefore.includes("ORPHAN_NO_SUBSTANCE") ||
    defectsBefore.includes("LOW_SUBSTANCE_GENERIC_CUADERNO") ||
    matNorm.warnings.includes("MATERIALS_LIKELY_TRUNCATED") ||
    matNorm.removedFragments.length > 0 ||
    enrichment?.evidence_basis === "PENDING_PDF_REEXTRACTION";

  return {
    activity_id: Number(act.id),
    activity_order: act.activity_order,
    title: act.title,
    before_v5: {
      page_start: act.page_start,
      page_end: act.page_end,
      activity_summary: act.activity_summary,
      organization: act.organization,
      materials: act.materials,
      guiding_questions: act.guiding_questions,
      evidence_or_record: act.evidence_or_record,
      product_contribution: act.product_contribution,
      defects_detected: defectsBefore,
    },
    after_curated: {
      source_citation: `${proj.book}, ${proj.grade}.º grado, «${proj.name}», pp. ${act.page_start}–${act.page_end} (${proj.project_id}, act. ${act.id})`,
      verification_status: pendingPdf
        ? "CLEANED_OFFLINE_PENDING_PDF_REEXTRACTION"
        : "CLEANED_OFFLINE_VERIFIED_FROM_V5_RECORD",
      pending_pdf_verification: pendingPdf,
      verified_from_source: {
        page_start: act.page_start,
        page_end: act.page_end,
        organization: act.organization,
        materials_cleaned: matNorm.items,
        removed_editorial_credits: [
          ...new Set([...matNorm.removedCredits, ...evCredit.removedCredits]),
        ],
        removed_instruction_fragments: matNorm.removedFragments,
        guiding_questions_raw: act.guiding_questions,
        questions_truncated_flag: qTruncated,
        evidence_cleaned: evCredit.cleaned || null,
        evidence_truncated_flag: evTruncated,
      },
      curated_pedagogical_enrichment: enrichment,
    },
  };
}

function buildProjectSample(proj, v5Index, activityIds, activityEnrichments, projectEnrichment) {
  const cleanProj = cleanProjectPurposeAndProduct(proj);
  const acts = activityIds
    .map((id) => v5Index.activitiesById.get(Number(id)))
    .filter(Boolean)
    .map((act) => buildActivitySample(act, proj, activityEnrichments[act.id] || {}));

  return {
    project_id: proj.project_id,
    book: proj.book,
    grade: proj.grade,
    name: proj.name,
    before_v5: {
      start_page: proj.start_page,
      end_page: proj.end_page,
      related_contents: proj.related_contents,
      purpose: proj.purpose,
      central_product: proj.central_product,
      verification_status: proj.verification_status,
      defects_detected: cleanProj.defects,
    },
    after_curated: {
      source_citation: `${proj.book}, ${proj.grade}.º grado, pp. ${proj.start_page}–${proj.end_page} (${proj.project_id})`,
      verification_status: cleanProj.needsPdfReextraction
        ? "CLEANED_OFFLINE_PENDING_PDF_REEXTRACTION"
        : "CLEANED_OFFLINE_VERIFIED_FROM_V5_RECORD",
      pending_pdf_verification: cleanProj.needsPdfReextraction,
      verified_from_source: {
        start_page: proj.start_page,
        end_page: proj.end_page,
        related_contents: proj.related_contents,
        purpose_cleaned: cleanProj.cleanedPurpose,
        removed_purpose_credits: cleanProj.removedPurposeCredits,
        central_product_cleaned: cleanProj.cleanedProductRaw || null,
        central_product_duplicated_purpose: cleanProj.productDuplicatesPurpose,
      },
      curated_pedagogical_enrichment: projectEnrichment,
    },
    activity_samples: acts,
  };
}

function main() {
  const data = loadV5ReadOnlyData();
  const v5Index = buildV5Index(data);

  const pdaRow = (id) => v5Index.pdasById.get(id);
  const projRow = (id) => v5Index.projectsById.get(id);

  const items = [
    // ==================== GRADE 1 ====================
    {
      pda_id: "F3-SPC-1-026",
      grade: 1,
      disposition: "NO_DIRECT_PROJECT_FOUND",
      before_v5: {
        content_official: pdaRow("F3-SPC-1-026").content_official,
        pda_official: pdaRow("F3-SPC-1-026").pda_official,
        existing_links: (v5Index.linksByPdaId.get("F3-SPC-1-026") || []).length,
        existing_link_ids: [],
      },
      proposed_project_pda_links: [],
      evaluated_and_declined_projects: [
        {
          project_id: "F3-LTG-1-AUL-010",
          reason_declined:
            "Proyecto centrado en azúcares añadidos y alimentación saludable; el conteo de cucharadas es incidental y no desarrolla colecciones ni escritura de números hasta 100.",
          source_check: "BASE PROYECTOS LTG – FASE 3.xlsx + catálogo v5 (pp. 102–111).",
        },
        {
          project_id: "F3-LTG-1-AUL-011",
          reason_declined:
            "Centrado en resistencia de tubos de papel (60 hojas/latas); no aborda sistemáticamente lectura, escritura ni orden de colecciones.",
          source_check: "BASE PROYECTOS LTG – FASE 3.xlsx + catálogo v5 (pp. 112–121).",
        },
        {
          project_id: "F3-LTG-1-ESC-009",
          reason_declined:
            "Ya vinculado en v5 a F3-SPC-1-006 y F3-SPC-1-033 (longitud cintura/estatura). No corresponde forzarlo para Estudio de los números.",
          source_check: "BASE PROYECTOS LTG – FASE 3.xlsx + catálogo v5 (pp. 104–117).",
        },
      ],
      non_project_official_references: [
        {
          book: "Múltiples Lenguajes: Trazos y números (1.º grado)",
          section_or_topic: "«Contar para llegar a diez» (p. 32) y secuencia de conteo/trazo numérico",
          source_status: "REFERENCED_VIA_OFFICIAL_CONALITEG_SEARCH_PENDING_LOCAL_PDF",
          pending_pdf_verification: true,
          note: "Libro oficial fuera del esquema actual de projects_ltg en v5; se recomienda modelarlo en una tabla separada de recursos de apoyo.",
        },
        {
          book: "Nuestros saberes: Libro para alumnos, maestros y familia (1.º grado)",
          section_or_topic: "Consulta conceptual de sistema de numeración y agrupamientos",
          source_status: "PENDING_LOCAL_PDF_FOR_EXACT_PAGES",
          pending_pdf_verification: true,
          note: "No se incluyen números de página porque el PDF oficial local de 1.º grado no está en disco.",
        },
      ],
      project_samples: [
        buildProjectSample(
          projRow("F3-LTG-1-ESC-009"),
          v5Index,
          [1706],
          {
            1706: {
              pedagogical_use_note:
                "Muestra exclusiva de limpieza P3/P4 (no vinculada a F3-SPC-1-026). Se separa la instrucción editorial infiltrada y el crédito «Lola Pelayo, jalisco» del campo materials.",
              suggested_summary_draft:
                "Muestra curada pendiente de verificación contra PDF oficial pp. 116–117 para confirmar la lista completa de materiales del cartel de la Cinta de prevención de la obesidad.",
              evidence_basis: "CURATED_NOTE_NO_INVENTED_MATERIAL",
            },
          },
          {
            editorial_note:
              "Proyecto verificado en BASE PROYECTOS LTG – FASE 3.xlsx (pp. 104–117) para F3-SPC-1-006 y F3-SPC-1-033; conservado sin forzar vínculo con F3-SPC-1-026.",
            curated_purpose_summary:
              "Propósito ya conciso en v5 (verificado en hoja Fase 3).",
          },
        ),
      ],
    },

    // ==================== GRADE 2 ====================
    {
      pda_id: "F3-SPC-2-037",
      grade: 2,
      disposition: "PROJECT_LINK_PROPOSED",
      before_v5: {
        content_official: pdaRow("F3-SPC-2-037").content_official,
        pda_official: pdaRow("F3-SPC-2-037").pda_official,
        existing_links: (v5Index.linksByPdaId.get("F3-SPC-2-037") || []).length,
        existing_link_ids: [],
      },
      proposed_project_pda_links: [
        {
          project_id: "F3-LTG-2-AUL-009",
          link_strength: "PARTIAL_COMPLEMENTARY",
          covered_pda_components: [
            "Estimación y medición con unidades arbitrarias/corporales de la comunidad (método de la mano y vasos medidores).",
          ],
          uncovered_pda_components: [
            "Comparación/ordenamiento sistemático de longitudes.",
            "Representación de longitudes en rectas numéricas.",
          ],
          supporting_activity_ids: [2176, 2177],
          source_evidence:
            "Proyectos de Aula 2.º pp. 118–129 («¡Una mano a la alimentación!»). Contenido v5 relacionado incluye «Medición de longitud, masa y capacidad.» y las preguntas guía abordan explícitamente medir porciones con la mano.",
          curated_rationale:
            "Vínculo parcial y complementario honesto: aporta el uso de unidades arbitrarias (mano) para estimar y medir, pero su foco principal es alimentación/porciones y no incluye rectas numéricas.",
          pending_pdf_verification: true,
        },
        {
          project_id: "F3-LTG-2-AUL-010",
          link_strength: "PARTIAL_COMPLEMENTARY",
          covered_pda_components: [
            "Medición y comparación de longitudes/estiramientos con marcas de referencia e instrumentos (regla, metro) en experimento con dinamómetro.",
          ],
          uncovered_pda_components: [
            "Uso explícito de unidades arbitrarias comunitarias (el proyecto usa regla/metro y marcas).",
            "Confirmación textual directa de rectas numéricas en el PDF impreso.",
          ],
          supporting_activity_ids: [2181],
          source_evidence:
            "Proyectos de Aula 2.º pp. 130–143 («¡Se puede estirar!»). Actividad 2181 (pp. 132–138) registra materiales «regla; metro; tierra; plastilina; resorte» y tabla de observaciones sobre estiramiento.",
          curated_rationale:
            "Vínculo parcial y complementario: aunque el contenido principal es fuerza y deformación (ya vinculado a F3-SPC-2-016 y F3-SPC-2-017), la medición del alargamiento del dinamómetro ofrece contexto real de medición de longitudes.",
          pending_pdf_verification: true,
        },
      ],
      evaluated_and_declined_projects: [
        {
          project_id: "F3-LTG-2-COM-007",
          reason_declined:
            "«¿Cómo cargamos objetos pesados?» se enfoca en masa/peso y fuerzas (ya vinculado a F3-SPC-2-038), no en longitudes ni rectas numéricas.",
          source_check: "Catálogo v5 (pp. 92–103).",
        },
      ],
      non_project_official_references: [
        {
          book: "Nuestros saberes: Libro para alumnos, maestros y familia (2.º grado)",
          section_or_topic: "Medición de longitud y recta numérica (páginas por verificar en PDF oficial)",
          source_status: "PENDING_LOCAL_PDF_FOR_EXACT_PAGES",
          pending_pdf_verification: true,
          note: "Se requiere para cubrir la parte de recta numérica no cubierta por los proyectos.",
        },
      ],
      project_samples: [
        buildProjectSample(
          projRow("F3-LTG-2-AUL-009"),
          v5Index,
          [2176, 2177],
          {
            2176: {
              pedagogical_use_note:
                "Actividad detonadora para introducir la pregunta de cómo medir sin báscula usando unidades arbitrarias corporales (mano).",
              suggested_summary_draft:
                "Explorar alimentos locales y plantear cómo estimar y medir porciones usando la mano como unidad de referencia.",
              evidence_basis: "DERIVED_FROM_V5_PURPOSE_AND_QUESTIONS_PENDING_PDF",
            },
            2177: {
              pedagogical_use_note:
                "Momento útil para comparar ventajas y dificultades de medir con unidades no convencionales antes de introducir la recta numérica con el docente.",
              suggested_summary_draft:
                "Diseñar registros y vasos medidores con materiales del aula (cartulina, vasos, papel) y discutir ventajas/limitaciones de medir con la mano.",
              evidence_basis: "DERIVED_FROM_V5_MATERIALS_AND_QUESTIONS_PENDING_PDF",
            },
          },
          {
            editorial_note:
              "Proyecto limpio en propósito y producto en v5; solo requiere desduplicar product_contribution respecto a central_product y quitar encabezado boilerplate de activity_summary.",
            curated_purpose_summary:
              "Calcular porciones saludables usando el método de la mano y diseñar vasos medidores.",
          },
        ),
        buildProjectSample(
          projRow("F3-LTG-2-AUL-010"),
          v5Index,
          [2181],
          {
            2181: {
              pedagogical_use_note:
                "Mide el alargamiento de resortes/ligas con regla y marcas; requiere que el docente agregue explícitamente el traslado de medidas a una recta numérica si busca cubrir todo F3-SPC-2-037.",
              suggested_summary_draft:
                "Construir y probar un dinamómetro casero registrando en tabla cuánto se estiran los materiales al aplicar fuerza o peso.",
              evidence_basis: "DERIVED_FROM_V5_MATERIALS_AND_EVIDENCE_PENDING_PDF",
            },
          },
          {
            editorial_note:
              "Propósito y producto concisos en v5; sin créditos filtrados.",
            curated_purpose_summary:
              "Explorar elasticidad fabricando un dinamómetro y medir estiramientos.",
          },
        ),
      ],
    },

    // ==================== GRADE 3 ====================
    {
      pda_id: "F4-SPC-3-045",
      grade: 3,
      disposition: "PROJECT_LINK_PROPOSED",
      before_v5: {
        content_official: pdaRow("F4-SPC-3-045").content_official,
        pda_official: pdaRow("F4-SPC-3-045").pda_official,
        existing_links: (v5Index.linksByPdaId.get("F4-SPC-3-045") || []).length,
        existing_link_ids: [],
      },
      proposed_project_pda_links: [
        {
          project_id: "F4-LTG-3-ESC-009",
          link_strength: "DIRECT",
          covered_pda_components: [
            "Medición, estimación y comparación de longitudes en situaciones reales (trayectoria de una canica).",
            "Uso de metro, centímetro y milímetro con regla, cinta métrica y flexómetro.",
            "Ordenamiento y comparación de distancias recorridas y conversión cm ↔ mm.",
          ],
          uncovered_pda_components: [
            "Masa (kilogramo, medios y cuartos).",
            "Capacidad (litro, medios y cuartos).",
          ],
          supporting_activity_ids: [108, 110],
          source_evidence:
            "Proyectos Escolares 3.º pp. 144–161 («Construyamos un carro para la escuela»). Actividad 108 (p. 150) mide distancias de canica en cm y mm con regla, cinta métrica y flexómetro; Actividad 110 (pp. 154–157) ordena, compara y convierte cm a mm.",
          curated_rationale:
            "Es el vínculo más sólido de los seis PDA analizados: cubre de forma directa y explícita el componente de longitud (cm, mm, metro, instrumentos convencionales, comparación y orden).",
          pending_pdf_verification: true,
        },
        {
          project_id: "F4-LTG-3-AUL-009",
          link_strength: "PARTIAL_COMPLEMENTARY",
          covered_pda_components: [
            "Fracciones de uso cotidiano (1/2 y 1/4) aplicadas a porciones de barra nutritiva (act. 217).",
            "Referencia a medida de longitud de 25 cm de diámetro (act. 215).",
          ],
          uncovered_pda_components: [
            "Conversión explícita de kg, L y submúltiplos (dm, cm, m).",
          ],
          supporting_activity_ids: [215, 217],
          source_evidence:
            "Proyectos de Aula 3.º pp. 132–149 («Creando/preparar alimentos sanos»). Act. 217 (pp. 145–148) plantea literalmente «¿Qué cantidad de Barra nutritiva tendrías si juntas 1/2 de barra con 1/4 de barra?» y usa tazas como medida.",
          curated_rationale:
            "Complementa la noción de medios y cuartos y mediciones de recetas, aunque el foco central es alimentación saludable y no metro/kilogramo/litro formales.",
          pending_pdf_verification: true,
        },
        {
          project_id: "F4-LTG-3-ESC-008",
          link_strength: "PARTIAL_COMPLEMENTARY",
          covered_pda_components: [
            "Capacidad de envase convencional (botella de 600 mL) y medición con regla antes/después de congelar agua.",
          ],
          uncovered_pda_components: [
            "Litro completo, medios/cuartos de litro, kilogramo y decímetro.",
          ],
          supporting_activity_ids: [104],
          source_evidence:
            "Proyectos Escolares 3.º pp. 122–143 («¿Cómo conservar nuestros alimentos?»). Act. 104 (pp. 124–129) registra literalmente «Botella plástica de 600 mL con tapa... y regla» para medir cambios físicos del agua.",
          curated_rationale:
            "Aporta contexto experimental de capacidad (mL) y longitud (regla), complementario al proyecto principal de conservación de alimentos.",
          pending_pdf_verification: false,
        },
      ],
      evaluated_and_declined_projects: [],
      non_project_official_references: [
        {
          book: "Nuestros saberes: Libro para alumnos, maestros y familia (3.º grado)",
          section_or_topic: "Equivalencias metro/decímetro/centímetro, kilogramo y litro (páginas por verificar)",
          source_status: "PENDING_LOCAL_PDF_FOR_EXACT_PAGES",
          pending_pdf_verification: true,
          note: "Necesario para completar masa (kg) y capacidad (L, medios y cuartos).",
        },
      ],
      project_samples: [
        buildProjectSample(
          projRow("F4-LTG-3-ESC-009"),
          v5Index,
          [108, 110],
          {
            108: {
              pedagogical_use_note:
                "Actividad de referencia en 3.º grado (resumen real ya redactado en v5). Solo se repara el punto y coma roto «en los; centímetros y milímetros» en materials.",
              suggested_summary_draft:
                "Conserva el resumen pedagógico de calidad de v5 (lanzamiento de canica 5 veces y medición en cm y mm).",
              evidence_basis: "V5_REAL_SUMMARY_PRESERVED",
            },
            110: {
              pedagogical_use_note:
                "Excelente cierre cuantitativo para ordenar distancias, comparar lanzamientos y convertir cm a mm.",
              suggested_summary_draft:
                "Conserva el resumen pedagógico de calidad de v5 (comparación de distancias y conversión cm ↔ mm).",
              evidence_basis: "V5_REAL_SUMMARY_PRESERVED",
            },
          },
          {
            editorial_note:
              "En v5 central_product quedó truncado a la primera oración de purpose («experimentarán con algunos objetos...»). Requiere definir producto central desde PDF oficial: carro escolar construido con materiales reciclados.",
            curated_purpose_summary:
              "Experimentar con movimiento y fuerzas (distancias en cm/mm) para diseñar un carro escolar.",
          },
        ),
        buildProjectSample(
          projRow("F4-LTG-3-AUL-009"),
          v5Index,
          [215, 217],
          {
            215: {
              pedagogical_use_note:
                "Incluye referencia a círculo de 25 cm de diámetro; materiales ya en formato legible.",
              suggested_summary_draft:
                "Clasificar alimentos locales en el Plato del Bien Comer (círculo de cartón de 25 cm).",
              evidence_basis: "DERIVED_FROM_V5_MATERIALS_AND_QUESTIONS",
            },
            217: {
              pedagogical_use_note:
                "Aporta el ejercicio de suma intuitiva de 1/2 y 1/4 al dividir la barra nutritiva.",
              suggested_summary_draft:
                "Preparar la barra nutritiva y resolver preguntas sobre particiones en medios y cuartos.",
              evidence_basis: "DERIVED_FROM_V5_QUESTIONS_PENDING_PDF",
            },
          },
          {
            editorial_note:
              "central_product duplica la primera oración de purpose; producto real descrito en purpose es «Barra nutritiva».",
            curated_purpose_summary:
              "Clasificar alimentos locales y elaborar una barra nutritiva trabajando nociones de 1/2 y 1/4.",
          },
        ),
        buildProjectSample(
          projRow("F4-LTG-3-ESC-008"),
          v5Index,
          [104],
          {
            104: {
              pedagogical_use_note:
                "Resumen pedagógico real ya presente en v5 (estándar editorial para 3.º grado). Solo se marca su uso complementario en capacidad (600 mL) y medición con regla.",
              suggested_summary_draft:
                "Conserva el resumen pedagógico de calidad de v5 (medir antes/después de congelar agua en botella de 600 mL).",
              evidence_basis: "V5_REAL_SUMMARY_PRESERVED",
            },
          },
          {
            editorial_note:
              "central_product duplica a purpose en v5 (corregir a «Refrigerador casero sin energía eléctrica» tras verificar pp. 122–143).",
            curated_purpose_summary:
              "Observar cambios de estado del agua midiendo con botella de 600 mL y regla para diseñar un refrigerador casero.",
          },
        ),
      ],
    },

    // ==================== GRADE 4 ====================
    {
      pda_id: "F4-SPC-4-047",
      grade: 4,
      disposition: "NO_DIRECT_PROJECT_FOUND",
      before_v5: {
        content_official: pdaRow("F4-SPC-4-047").content_official,
        pda_official: pdaRow("F4-SPC-4-047").pda_official,
        existing_links: (v5Index.linksByPdaId.get("F4-SPC-4-047") || []).length,
        existing_link_ids: [],
      },
      proposed_project_pda_links: [],
      evaluated_and_declined_projects: [
        {
          project_id: "F4-LTG-4-COM-010",
          reason_declined:
            "«La naturaleza en un bordado» (pp. 138–149) aborda simetría y características de figuras geométricas (ya vinculado a F4-SPC-4-046), no cálculo de perímetro/área con retículas.",
          source_check: "Catálogo v5 (pp. 138–149).",
        },
        {
          project_id: "F4-LTG-4-ESC-008",
          reason_declined:
            "«¡Serás la arquitecta o el arquitecto de tu escuela!» (pp. 124–141) pertenece a Lenguajes (planos, mapas, rosa de los vientos) y no desarrolla perímetro/área con unidades ni retículas.",
          source_check: "Catálogo v5 + verificación documental (pp. 124–139).",
        },
        {
          project_id: "F4-LTG-4-ESC-010",
          reason_declined:
            "«¡Todxs a escena…! Pero con seguridad» trata desplazamiento, tiempo y planos cartesianos (ya vinculado a F4-SPC-4-048), no contorno vs. superficie.",
          source_check: "Catálogo v5 (pp. 154–167).",
        },
      ],
      non_project_official_references: [
        {
          book: "Nuestros saberes: Libro para alumnos, maestros y familia (4.º grado)",
          section_or_topic: "Contorno, superficie, perímetro, área y uso de retículas (páginas por verificar)",
          source_status: "PENDING_LOCAL_PDF_FOR_EXACT_PAGES",
          pending_pdf_verification: true,
          note: "Se recomienda vincular en una futura tabla `reference_book_topics` al incorporar el PDF oficial de 4.º grado.",
        },
      ],
      project_samples: [
        buildProjectSample(
          projRow("F4-LTG-4-COM-010"),
          v5Index,
          [761, 763, 764],
          {
            761: {
              pedagogical_use_note:
                "Muestra exclusiva de limpieza P2/P3 (no vinculada a F4-SPC-4-047). El campo evidence_or_record quedó truncado en «algunas de las figuras».",
              suggested_summary_draft:
                "Requiere re-extracción del PDF oficial P4PCA pp. 138–139 para recuperar la instrucción completa.",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
            763: {
              pedagogical_use_note:
                "Muestra de limpieza P2: el texto de evidence_or_record apunta a una tabla faltante del libro («en la siguiente tabla»).",
              suggested_summary_draft:
                "Requiere PDF oficial P4PCA p. 147 para capturar encabezados reales de la tabla.",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
            764: {
              pedagogical_use_note:
                "Muestra de duplicación entre actividades consecutivas en v5: 763 y 764 comparten exactamente la misma evidencia y pregunta.",
              suggested_summary_draft:
                "Requiere re-extracción de pp. 147–148 para diferenciar «Comprendemos» de «Socializamos y aplicamos».",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
          },
          {
            editorial_note:
              "El purpose en v5 contenía créditos editoriales («Autora: Luz María Luna Martínez... Rutila Vega Rubio, tlaxcala»), encabezado «139 Escenario comunitario» y texto narrativo filtrado. Limpiado determinísticamente offline.",
            curated_purpose_summary:
              "Identificar patrones simétricos en la naturaleza para representarlos en artesanías (proyecto de F4-SPC-4-046).",
          },
        ),
      ],
    },

    // ==================== GRADE 5 ====================
    {
      pda_id: "F5-SPC-5-060",
      grade: 5,
      disposition: "NO_DIRECT_PROJECT_FOUND",
      before_v5: {
        content_official: pdaRow("F5-SPC-5-060").content_official,
        pda_official: pdaRow("F5-SPC-5-060").pda_official,
        existing_links: (v5Index.linksByPdaId.get("F5-SPC-5-060") || []).length,
        existing_link_ids: [],
      },
      proposed_project_pda_links: [],
      evaluated_and_declined_projects: [
        {
          project_id: "F5-LTG-5-COM-010",
          reason_declined:
            "«Conservemos la flora y la fauna» (pp. 116–129) trabaja simetría y ejes en polígonos (ya vinculado a F5-SPC-5-057), no relación área/perímetro en retículas ni unidades lineales vs. cuadráticas.",
          source_check: "Catálogo v5 (pp. 116–129).",
        },
        {
          project_id: "F5-LTG-5-COM-011",
          reason_declined:
            "«Nuestro jardín para conservar a los polinizadores» (pp. 130–143) aborda biodiversidad, conteo de especies y porcentajes en gráfica (ya vinculado a F5-SPC-5-018..020). Aunque el diseño de un jardín permite una extensión docente de área/perímetro, no constituye un vínculo original del LTG.",
          source_check: "Catálogo v5 (pp. 130–143).",
        },
      ],
      non_project_official_references: [
        {
          book: "Nuestros saberes: Libro para alumnos, maestros y familia (5.º grado)",
          section_or_topic: "Perímetro, área, unidades lineales/cuadráticas y retículas (páginas por verificar)",
          source_status: "PENDING_LOCAL_PDF_FOR_EXACT_PAGES",
          pending_pdf_verification: true,
          note: "Diversas fuentes educativas de la NEM confirman que este contenido de 5.º grado no tiene un proyecto exclusivo en los libros de Proyectos y se apoya en Nuestros Saberes.",
        },
      ],
      project_samples: [
        buildProjectSample(
          projRow("F5-LTG-5-COM-010"),
          v5Index,
          [1134],
          {
            1134: {
              pedagogical_use_note:
                "Muestra exclusiva de limpieza P2/P3 (no vinculada a F5-SPC-5-060): evidence_or_record contenía el crédito «Filomena Tun Cocon, quintana roo» duplicado, encabezado «129 Escenario comunitario» y corte a mitad de palabra («en el per»).",
              suggested_summary_draft:
                "Requiere re-extracción del PDF oficial P5PCA pp. 128–129 para completar la consigna de la historieta/boletín.",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
          },
          {
            editorial_note:
              "Se removió el título repetido al final de purpose y se marcó central_product truncado/duplicado.",
            curated_purpose_summary:
              "Crear un hotel entomológico identificando ejes de simetría en plantas y animales (proyecto de F5-SPC-5-057).",
          },
        ),
      ],
    },

    // ==================== GRADE 6 ====================
    {
      pda_id: "F5-SPC-6-061",
      grade: 6,
      disposition: "PROJECT_LINK_PROPOSED",
      before_v5: {
        content_official: pdaRow("F5-SPC-6-061").content_official,
        pda_official: pdaRow("F5-SPC-6-061").pda_official,
        existing_links: (v5Index.linksByPdaId.get("F5-SPC-6-061") || []).length,
        existing_link_ids: [],
      },
      proposed_project_pda_links: [
        {
          project_id: "F5-LTG-6-COM-011",
          link_strength: "PARTIAL_COMPLEMENTARY",
          covered_pda_components: [
            "Cálculo/comparación de superficies y unidades de área (hectáreas y kilómetros cuadrados) en contexto de degradación del suelo (act. 1589, pp. 145–147).",
          ],
          uncovered_pda_components: [
            "Perímetro y área de figuras compuestas por triángulos y cuadriláteros.",
            "Unidades convencionales específicas del PDA (m, cm, m², cm²).",
          ],
          supporting_activity_ids: [1589, 1590],
          source_evidence:
            "Proyectos Comunitarios 6.º pp. 134–149 («Descubre un tesoro en el suelo»). Act. 1589 (pp. 145–147) evidencia: «Completa la tabla escribiendo en hectáreas y en kilómetros cuadrados el nivel de pérdida de vegetación y de suelo en relación con la superficie nacional».",
          curated_rationale:
            "Vínculo parcial y complementario honesto: moviliza noción cuantitativa de superficie y unidades de área (ha, km²), pero NO cubre descomposición de figuras compuestas por triángulos y cuadriláteros en cm²/m².",
          pending_pdf_verification: true,
        },
      ],
      evaluated_and_declined_projects: [
        {
          project_id: "F5-LTG-6-COM-009",
          reason_declined:
            "«¡Ingenieras e ingenieros a la obra, por mí y por todos los seres vivos!» (pp. 100–119) aborda pérdida de biodiversidad, muestreo vegetal y propuesta de bioconstrucción sustentable; aunque usa juego de geometría (act. 1578), los datos en v5 no acreditan cálculo de figuras compuestas en cm²/m².",
          source_check: "Catálogo v5 (pp. 100–119).",
        },
        {
          project_id: "F5-LTG-6-COM-010",
          reason_declined:
            "«Mosaicos de biodiversidad: el desafío de la simetría» se enfoca en simetría axial/central (ya vinculado a F5-SPC-6-057 y F5-SPC-6-058).",
          source_check: "Catálogo v5 (pp. 120–133).",
        },
      ],
      non_project_official_references: [
        {
          book: "Nuestros saberes: Libro para alumnos, maestros y familia (6.º grado, P6SDA)",
          local_file:
            "C:/Users/Sanchez O/Documents/docs. Venustiano Carranza Garza/Planeación y materiales/Libros y recursos/6° P6SDA NUESTROS SABERES.pdf",
          section_or_topic:
            "p. 102 (definición de hectárea = 10,000 m² para medir superficies); pp. 95–96 (figuras geométricas y simetría). Perímetro/área de figuras compuestas por triángulos y cuadriláteros requiere verificación visual de páginas específicas en el PDF local.",
          source_status: "LOCAL_OFFICIAL_PDF_PRESENT_PAGE_102_CROSS_VERIFIED",
          pending_pdf_verification: true,
          note: "Se confirmó la presencia del PDF oficial en disco (44.3 MB) y la copia OCR (222 MB), pero la lectura automatizada de páginas exactas de polígonos compuestos requiere OCR/renderizado externo (sin librerías PDF de Python instaladas en esta máquina).",
        },
      ],
      project_samples: [
        buildProjectSample(
          projRow("F5-LTG-6-COM-011"),
          v5Index,
          [1589, 1590],
          {
            1589: {
              pedagogical_use_note:
                "Actividad con vínculo parcial real a superficie y áreas (ha y km²). Complementar con figuras compuestas en m²/cm² para cubrir completamente F5-SPC-6-061.",
              suggested_summary_draft:
                "Analizar imágenes de degradación del suelo y completar tabla de superficie perdida en hectáreas y kilómetros cuadrados.",
              evidence_basis: "DERIVED_FROM_V5_EVIDENCE_AND_QUESTIONS_PENDING_PDF",
            },
            1590: {
              pedagogical_use_note:
                "Organización de datos en tabla y gráfica de barras; evidencia truncada en «d) Escriban en su cuad».",
              suggested_summary_draft:
                "Ordenar datos del suelo en tabla y gráfica de barras; integrar propuesta al diorama (requiere PDF pp. 147–149 para completar inciso d).",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
          },
          {
            editorial_note:
              "Se removió el título repetido y el crédito «Alex Flores Avila, puebla» de purpose; central_product truncado y duplicado fue marcado para re-extracción.",
            curated_purpose_summary:
              "Analizar degradación y conservación del suelo (incluye cálculo de superficies en ha y km²) mediante un diorama.",
          },
        ),
        buildProjectSample(
          projRow("F5-LTG-6-COM-009"),
          v5Index,
          [1578, 1580],
          {
            1578: {
              pedagogical_use_note:
                "Muestra de limpieza OCR P3 (evaluado, no forzado como vínculo directo): viñetas «o » normalizadas en lista estructurada de 4 materiales (incluye «Un juego de geometría»).",
              suggested_summary_draft:
                "Investigar características del ecosistema local y funciones vitales (requiere PDF pp. 103–114 para verificar si el juego de geometría se usa en cálculo de áreas).",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
            1580: {
              pedagogical_use_note:
                "Muestra crítica P2/P3: materials contenía únicamente el crédito editorial «Luz Fernanda Jacinto Rodero, ciudad de méxico» y evidence_or_record terminaba en dos puntos colgantes («que incluya:»).",
              suggested_summary_draft:
                "Requiere re-extracción del PDF oficial P6PCA pp. 116–119 para recuperar los campos de la ficha descriptiva.",
              evidence_basis: "PENDING_PDF_REEXTRACTION",
            },
          },
          {
            editorial_note:
              "Se removió el título repetido y el crédito truncado «Luz Fernanda Jacinto Rod» de purpose.",
            curated_purpose_summary:
              "Describir cambios en funciones vitales de seres vivos y proponer muestreo vegetal o bioconstrucción sustentable.",
          },
        ),
      ],
    },
  ];

  const sample = {
    schema_version: "CATALOG-V5-CURATION-SAMPLE-PHASE1-V1",
    created_on: "2026-12-31",
    branch: "curation/catalog-v5-phase1-math-sample",
    base_commit: "a5ae5ae",
    catalog_v5_modified: false,
    supabase_modified: false,
    ai_calls: 0,
    provenance_policy:
      "Separación estricta entre `verified_from_source` (datos recuperados o limpiados determinísticamente de v5/fuentes oficiales sin inventar) y `curated_pedagogical_enrichment` (notas curatoriales o borradores claramente etiquetados). Todo campo truncado o página no verificada localmente lleva `pending_pdf_verification: true`.",
    summary: {
      total_target_pdas: TARGET_MATH_PDA_IDS.length,
      pdas_with_proposed_links: items.filter((i) => i.disposition === "PROJECT_LINK_PROPOSED").length,
      pdas_with_no_direct_project: items.filter((i) => i.disposition === "NO_DIRECT_PROJECT_FOUND").length,
      total_proposed_links: items.reduce((n, i) => n + i.proposed_project_pda_links.length, 0),
      direct_links: items.reduce(
        (n, i) => n + i.proposed_project_pda_links.filter((l) => l.link_strength === "DIRECT").length,
        0,
      ),
      partial_complementary_links: items.reduce(
        (n, i) =>
          n +
          i.proposed_project_pda_links.filter((l) => l.link_strength === "PARTIAL_COMPLEMENTARY")
            .length,
        0,
      ),
      total_project_samples: items.reduce((n, i) => n + i.project_samples.length, 0),
      total_activity_samples: items.reduce(
        (n, i) =>
          n + i.project_samples.reduce((m, p) => m + p.activity_samples.length, 0),
        0,
      ),
    },
    items,
  };

  const validation = validateCuratedSample(sample, v5Index);
  if (!validation.ok) {
    console.error("SAMPLE_VALIDATION_FAILED:", validation.errors);
    process.exit(1);
  }

  const outPath = path.join(__dirname, "phase1-math-curation-sample.json");
  fs.writeFileSync(outPath, `${JSON.stringify(sample, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify({
      status: "PHASE1_SAMPLE_BUILT_AND_VALIDATED",
      path: outPath,
      summary: sample.summary,
    }),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
