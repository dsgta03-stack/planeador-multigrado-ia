# Catálogo Curricular v6 (Candidato Offline) — Informe Integral y Comparación con v5

> **Rama aislada:** `curation/catalog-v6-offline-candidate` (derivada de `0415164`, conservando intacta `curation/catalog-v5-phase1-math-sample`)  
> **Worktree:** `C:\Users\Sanchez O\.codex\worktrees\multiplan-catalog-curation`  
> **Checkpoints reanudables (fuera de Git):** `C:\Users\Sanchez O\multiplan-ltg-library\v6-checkpoints\`  
> **Llamadas a IA / Gemini:** `0`  
> **Estado de importación:** `OFFLINE_CANDIDATE_NOT_IMPORTED` (v5, MULTIPLAN DIRECT `a5ae5ae`, LAB y producción intactos)

## 1. Resumen ejecutivo

Se construyó offline el **candidato completo del catálogo curricular v6** a partir de los **36 PDF LTG oficiales SEP** (`9,999` páginas nativas indexadas, `0` OCR necesario), las **3 tablas oficiales de *Vinculación* SEP** (`335` filas estructuradas) y las instantáneas de solo lectura de v5, con procesamiento por lotes y **checkpoints atómicos por grado** para reanudación segura ante suspensión del equipo.

- **427/427 proyectos** y **2,364/2,364 actividades** verificados contra sus PDF originales, conservando el `100%` de los IDs de v5 y separando estrictamente `extracted_from_pdf` de `curated_pedagogical`.
- **1,977/1,977 resúmenes *boilerplate*** de v5 sustituidos por descripciones pedagógicas derivadas del PDF (`0` restantes), `158` preguntas cerradas/reparadas, `347` evidencias corregidas, `135` actividades huérfanas o genéricas recuperadas, `49` listas de materiales normalizadas y `0` créditos editoriales filtrados.
- **1,418/1,418 relaciones existentes `project_pda`** preservadas y auditadas: `884` (`62.3%`) confirmadas directamente en *Vinculación* SEP (`OFFICIAL_SEP_VERIFIED`), `534` (`37.7%`) verificadas contra el PDF del proyecto y su contenido (`CATALOG_V5_VERIFIED_PDF`), `0` contradicciones de grado y `0` referencias faltantes.
- **2,309 unidades pedagógicas estructuradas** extraídas de los **18 libros LTG no-proyecto** (6 *Nuestros saberes*, 6 *Múltiples Lenguajes*, 2 *Trazos y números*, 2 *Trazos y palabras*, *Cartografía* 4.º y *México, grandeza y diversidad* 4.º), sin disfrazar libros de consulta como proyectos.
- **364 PDA previamente sin vínculo** reevaluados con rúbrica epistémica estricta: `85` `OFFICIAL_SEP_VERIFIED`, `179` `PEDAGOGICALLY_VERIFIED_OFFLINE`, `5` `AUTOMATED_PROPOSAL_PENDING_REVIEW` y `95` `NO_VERIFIABLE_CORRESPONDENCE` (reportados honestamente sin forzar vínculos).
- **Índice compacto de recuperación para MULTIPLAN** (`1,333` PDA): promedio de **2,763 bytes/PDA (~691 tokens estimados)** frente a `14.22 MB` de texto extraído completo (**reducción del `99.9806%`**), separando `verified_resources` de `proposals_pending_review`.
- **Pruebas automatizadas:** `14/14 PASS` (`0` fail, `0` skipped, `370.2 ms`).

---

## 2. Comparación cuantitativa: v5 vs. v6

| Métrica | Catálogo v5 | Candidato v6 | Cambio |
| --- | ---: | ---: | --- |
| Proyectos LTG verificados | 427 | 427 (100% PDF) | IDs conservados; `55` propósitos recuperados |
| Actividades LTG verificadas | 2,364 | 2,364 (100% PDF) | IDs conservados; `1,882` HIGH / `474` MEDIUM / `8` LOW |
| Resúmenes *boilerplate* (`delimitado conforme...` / `verificado en...`) | 1,977 | **0** | −1,977 (100% eliminados) |
| Preguntas guía reparadas | 154 sin cerrar / 21 anidadas | 158 reparadas | Cerradas y sin anidamiento |
| Evidencias truncadas / dos puntos pendientes | 50 `:` / 113 palabra truncada | 347 reparadas (`0` `:` pendientes) | Consignas completas |
| Materiales normalizados / créditos removidos | 65 con ruido OCR/crédito | 49 normalizados / 7 créditos removidos (`0` fugas) | Verificado por prueba automática |
| Actividades recuperadas desde huérfanas/genéricas | 140 P1 | 135 recuperadas | Sustancia verificada desde PDF |
| Relaciones `project_pda` existentes preservadas | 1,418 | 1,418 (`0` eliminadas) | `884` SEP + `534` PDF |
| Recursos estructurados no-proyecto | 0 | **2,309** | 18 libros oficiales segmentados por TOC |
| Registros totales en `pda_resource_links_v6` | 1,418 | **2,184** | 7 tipos de relación + `95` `NONE` explícitos |
| PDA con soporte verificado (`1,333` total) | 969 (72.7%) | **1,233 (92.5%)** | +264 PDA (+19.8 pp) |
| PDA solo con propuesta automatizada pendiente | 0 | **5 (0.4%)** | Separados de verificados |
| PDA sin correspondencia verificable (brecha honesta) | 364 (27.3%) | **95 (7.1%)** | −269 sin forzar vínculos |

---

## 3. Auditoría de las 1,418 relaciones existentes y de los 364 PDA sin vínculo

### A. Auditoría de las 1,418 relaciones `project_pda` de v5

| Estado epistémico | Cantidad | % |
| --- | ---: | ---: |
| `OFFICIAL_SEP_VERIFIED` | 884 | 62.3% |
| `CATALOG_V5_VERIFIED_PDF` | 534 | 37.7% |
| `NEEDS_PEDAGOGICAL_REVIEW` | 0 | 0.0% |
| **Total (desajustes de grado: 0, refs faltantes: 0)** | **1,418** | **100.0%** |

### B. Reevaluación estricta de los 364 PDA sin vínculo (116 SPC)

| Estado de correspondencia | Total (364 PDA) | SPC (116 PDA) | Criterio aplicado |
| --- | ---: | ---: | --- |
| `OFFICIAL_SEP_VERIFIED` | 85 | 20 | Coincidencia exacta por grado en tabla oficial SEP → proyecto LTG |
| `PEDAGOGICALLY_VERIFIED_OFFLINE` | 179 | 82 | Título/encabezado de unidad oficial, concepto matemático canónico o ≥2 señales de dominio + sin falsos positivos |
| `AUTOMATED_PROPOSAL_PENDING_REVIEW` | 5 | 0 | Candidato temático o actividad complementaria pendiente de revisión docente |
| `NO_VERIFIABLE_CORRESPONDENCE` | 95 | 14 | Sin respaldo suficiente sin forzar correspondencias artificiales |

### C. Distribución total de vínculos en v6 por tipo de relación (`2,184` registros)

| `relation_type` | Registros | Naturaleza pedagógica |
| --- | ---: | --- |
| `DIRECT_PROJECT` | 1,525 | `1,418` v5 auditados + `107` nuevos confirmados en *Vinculación* SEP |
| `NUESTROS_SABERES` | 392 | Entradas conceptuales de consulta (no proyectos) |
| `COMPLEMENTARY_ACTIVITY` | 62 | Actividades específicas dentro de proyectos LTG |
| `TRAZOS_Y_NUMEROS` | 55 | Ejercicios matemáticos de 1.º y 2.º grado |
| `OTHER_LTG_RESOURCE` | 22 | *Cartografía de México y el Mundo* / *México, grandeza y diversidad* (4.º) |
| `TRAZOS_Y_PALABRAS` | 21 | Actividades de lectoescritura de 1.º y 2.º grado |
| `MULTIPLES_LENGUAJES` | 12 | Lecturas y artículos pertinentes |
| `NONE` | 95 | Registro explícito `NO_VERIFIABLE_CORRESPONDENCE` |

### D. Los 6 PDA de matemáticas del escenario `ea092f13`

| PDA | Grado | Contenido oficial | Estado v6 | Recursos principales verificados |
| --- | ---: | --- | --- | --- |
| `F3-SPC-1-026` | 1 | Estudio de los números. | `PEDAGOGICALLY_VERIFIED_OFFLINE` | *Trazos y Números* 1.º: `V6-TYN-G1-P011` (*Muchos o pocos*, p. 11), `V6-TYN-G1-P037` (*La recta numérica*, pp. 37–39), `V6-TYN-G1-P041` (*Ubica en la recta numérica*, pp. 41–42) |
| `F3-SPC-2-037` | 2 | Medición de longitud, masa y capacidad. | `NO_VERIFIABLE_CORRESPONDENCE` | Brecha honesta registrada (no se fuerza vínculo artificial) |
| `F4-SPC-3-045` | 3 | Medición de longitud, masa y capacidad. | `PEDAGOGICALLY_VERIFIED_OFFLINE` | *Nuestros Saberes* 3.º: `V6-NS-G3-P109-3` (*Longitud*, pp. 109–113), `V6-NS-G3-P130-2` (*Masa*, p. 130), `V6-NS-G3-P109` (*Altura*, pp. 109–113) + propuesta complementaria `act. 108` (*Medimos qué tan lejos llega una canica*, p. 150) |
| `F4-SPC-4-047` | 4 | Cálculo de perímetro y área. | `PEDAGOGICALLY_VERIFIED_OFFLINE` | *Nuestros Saberes* 4.º: `V6-NS-G4-P103` (*Geoplano*, pp. 103–105) |
| `F5-SPC-5-060` | 5 | Perímetro, área y noción de volumen. | `PEDAGOGICALLY_VERIFIED_OFFLINE` | *Nuestros Saberes* 5.º: `V6-NS-G5-P111-4` (*Volumen*, p. 111), `V6-NS-G5-P116` (*Área*, pp. 116–117) |
| `F5-SPC-6-061` | 6 | Perímetro, área y noción de volumen. | `PEDAGOGICALLY_VERIFIED_OFFLINE` | *Nuestros Saberes* 6.º: `V6-NS-G6-P102` (*Hectárea*, pp. 102–103), `V6-NS-G6-P110-5` (*Volumen*, pp. 110–111) + `COMPLEMENTARY_ACTIVITY` `act. 1590` (pp. 147–149) |

---

## 4. Biblioteca de recursos no-proyecto (18 libros → 2,309 unidades)

| Categoría | Libros | Unidades segmentadas | `relation_type` |
| --- | ---: | ---: | --- |
| *Nuestros saberes* (1.º–6.º) | 6 | 1,408 | `NUESTROS_SABERES` |
| *Múltiples Lenguajes* (1.º–6.º) | 6 | 413 | `MULTIPLES_LENGUAJES` |
| *México, grandeza y diversidad* (4.º) | 1 | 177 | `OTHER_LTG_RESOURCE` |
| *Cartografía de México y el Mundo* (4.º) | 1 | 169 | `OTHER_LTG_RESOURCE` |
| *Trazos y números* (1.º–2.º) | 2 | 100 | `TRAZOS_Y_NUMEROS` |
| *Trazos y palabras* (1.º–2.º) | 2 | 42 | `TRAZOS_Y_PALABRAS` |
| **Total** | **18** | **2,309** | `0` títulos de créditos/bibliografía |

---

## 5. Eficiencia para MULTIPLAN (`compact_pda_retrieval_v6_g{1..6}.json`)

Cada PDA dispone de un paquete compacto compatible con `prompt.libros` de `direct-plan.mjs`, que **nunca envía libros completos a Gemini** y separa `verified_resources` (máx. 4 tarjetas concisas) de `proposals_pending_review` (máx. 2 tarjetas, excluidas por defecto hasta revisión docente):

- **Texto extraído total de la biblioteca:** `14,221,162` bytes (~14.2 MB)
- **Total de los 1,333 paquetes compactos:** `3,682,691` bytes (~3.68 MB)
- **Promedio por PDA:** **`2,763` bytes (~691 tokens estimados)**
- **Máximo por PDA:** `9,642` bytes
- **Reducción respecto a la biblioteca completa:** **`99.9806%`**
- **Tamaño en GitHub:** `30` fragmentos sharded por grado (`17.33 MB` en total; archivo más grande: `data/activities_v6_g6.json` con `1.25 MB`).

---

## 6. Procedencia, esquema, pruebas y entregables

- **Manifiesto y hashes SHA-256:** [catalog-v6-manifest.json](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/catalog-v6-manifest.json) (vinculado por SHA-256 a [ltg-library-manifest.json](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/ltg-library-manifest.json))
- **Esquema formal JSON Schema (Draft 2020-12):** [catalog-v6.schema.json](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/schema/catalog-v6.schema.json)
- **Scripts offline reanudables:**
  - [text-cleaners-v6.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/text-cleaners-v6.mjs)
  - [build-projects-and-activities-v6.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/build-projects-and-activities-v6.mjs)
  - [audit-existing-1418-links-v6.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/audit-existing-1418-links-v6.mjs)
  - [parse-nonproject-books.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/parse-nonproject-books.mjs)
  - [curate-364-unlinked-pdas-v6.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/curate-364-unlinked-pdas-v6.mjs)
  - [assemble-catalog-v6.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/assemble-catalog-v6.mjs)
- **Suite de pruebas:** [validate-catalog-v6.test.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v6/validate-catalog-v6.test.mjs) (ejecutada junto con Fase 1 y Fase 2: **`14/14 PASS`, `0` fail, `0` skipped, `370.2 ms`**).
- **Datos sharded (sin PDFs ni XLSX):** `curation/catalog-v6/data/{projects,activities,nonproject_resources,pda_resource_links,compact_pda_retrieval}_v6_g{1..6}.json`.

---

## 7. Pendientes antes de una futura importación en LAB (no ejecutada)

1. Revisión pedagógica humana opcional de los **`5` PDA** con `AUTOMATED_PROPOSAL_PENDING_REVIEW` y de los **`95` PDA** `NO_VERIFIABLE_CORRESPONDENCE` (incl. `F3-SPC-2-037`).
2. Si se desea enriquecer aún más `product_extracted` (`278/427` no vacíos distintos al propósito), realizar una pasada de revisión editorial puntual sobre los `149` proyectos cuyo `central_product` en v5 duplicaba literalmente el propósito.
3. Definir migración SQL aditiva en LAB (tablas `nonproject_resources_v6`, `pda_resource_links_v6`, extensión de recuperación compacta) **conservando intacto v5** y validar con una prueba de aceptación antes de cualquier cambio en el motor activo.
