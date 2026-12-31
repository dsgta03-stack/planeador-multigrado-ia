# Curaduría del Catálogo Curricular v5 — Fase 1 (Muestra Matemáticas)

- **Fecha:** 2026-12-31
- **Rama independiente:** `curation/catalog-v5-phase1-math-sample`
- **Commit base respaldado (intacto):** `a5ae5ae` (`direct-lab/pilot-v232-hardening-20261230`)
- **Worktree aislado:** `C:\Users\Sanchez O\.codex\worktrees\multiplan-catalog-curation`
- **Catálogo v5 oficial / Supabase LAB / Producción:** **INTACTOS (0 modificaciones)**
- **Llamadas a IA / Generaciones nuevas:** **0** (`100%` procesamiento offline determinista)

---

## 1. Resumen de la auditoría recuperada de v5 + cobertura relacional

Se reutilizó íntegramente el inventario de auditoría existente de v5 (`catalog_v5_full_audit_report.json` y `catalog_v5_curation_inventory.json`: **427 proyectos**, **2,364 actividades**, **P1: 140**, **P2: 431**, **P3: 23 exclusivas / 65 acumuladas**, **P4: 1,392**, **273 proyectos con observaciones**) sin repetir dicho trabajo, y se añadió la medición relacional de `project_pda` (`1,418` vínculos en v5 sobre `1,333` PDA):

| Campo formativo | Total PDA | Vinculados | Sin vínculo | % sin vínculo | Sin vínculo por grado (`1.º / 2.º / 3.º / 4.º / 5.º / 6.º`) |
|---|---:|---:|---:|---:|---|
| **De lo Humano y lo Comunitario** | 180 | 145 | 35 | 19.4% | `8 / 7 / 7 / 7 / 2 / 4` |
| **Ética, Naturaleza y Sociedades** | 309 | 252 | 57 | 18.4% | `5 / 4 / 16 / 12 / 5 / 15` |
| **Lenguajes** | 541 | 385 | 156 | 28.8% | `48 / 40 / 37 / 15 / 9 / 7` |
| **Saberes y Pensamiento Científico (SPC)** | 303 | 187 | **116** | **38.3%** | `16 / 19 / 21 / 16 / 20 / 24` |
| **TOTAL** | **1,333** | **969** | **364** | **27.3%** | — |

**Hallazgo estructural en SPC (`116` PDA sin vínculo):** el déficit se concentra en contenidos matemáticos puros que en la NEM suelen trabajarse transversalmente o mediante *Nuestros saberes* / *Múltiples Lenguajes: Trazos y números* más que en proyectos exclusivos:
- *Estudio de los números.* — **28** PDA sin vínculo.
- *Suma y resta, su relación como operaciones inversas.* — **9** (más **7** de *Construcción de la noción…*).
- *Multiplicación y división, su relación como operaciones inversas.* — **9** (más **4** de *Construcción de la noción…*).
- *Organización e interpretación de datos.* — **7** · *Relaciones de proporcionalidad.* — **7**.
- *Cuerpos geométricos y sus características.* — **5** · *Perímetro, área y noción de volumen.* — **5**.
- *Medición de longitud, masa y capacidad.* — **4** · *Medición del tiempo.* — **3** · *Ubicación espacial.* — **3** · *Nociones de probabilidad.* — **3** · *Cálculo de perímetro y área.* — **1**.

---

## 2. Diagnóstico de los 6 PDA de matemáticas (`ea092f13`) y matriz de correspondencia

Los 6 PDA seleccionados en la prueba real de matemáticas (`ea092f13`) tienen **`0` vínculos `project_pda` en v5**. Tras evaluar los proyectos candidatos de cada grado en los `427` registros de v5 y cruzar con las fuentes oficiales locales y documentales disponibles, **NO se forzaron vínculos artificiales**:

| Grado | PDA | Contenido oficial | Disposición Fase 1 | Vínculos propuestos (`project_id`) | Fuerza | Cobertura real vs. brechas honestas |
|---|---|---|---|---|---|---|
| **1.º** | `F3-SPC-1-026` | *Estudio de los números.* | **`NO_DIRECT_PROJECT_FOUND`** | Ninguno (se declinan `AUL-010`, `AUL-011`, `ESC-009`) | — | Conteo incidental en proyectos de salud/estructuras; corresponde a *Múltiples Lenguajes: Trazos y números 1.º* (p. 32 *«Contar para llegar a diez»*) y *Nuestros saberes 1.º* (fuera del esquema actual de `projects_ltg`). |
| **2.º** | `F3-SPC-2-037` | *Medición de longitud, masa y capacidad.* | `PROJECT_LINK_PROPOSED` | `F3-LTG-2-AUL-009` (*¡Una mano a la alimentación!*, pp. 118–129) | `PARTIAL_COMPLEMENTARY` | Cubre unidades arbitrarias/corporales (método de la mano y vasos medidores); **no** cubre rectas numéricas. |
| **2.º** | `F3-SPC-2-037` | *(ídem)* | *(ídem)* | `F3-LTG-2-AUL-010` (*¡Se puede estirar!*, pp. 130–143) | `PARTIAL_COMPLEMENTARY` | Act. `2181` mide estiramientos con `regla`/`metro`/marcas; foco principal es elasticidad/fuerza; recta numérica pendiente de verificar en PDF. |
| **3.º** | `F4-SPC-3-045` | *Medición de longitud, masa y capacidad.* | `PROJECT_LINK_PROPOSED` | `F4-LTG-3-ESC-009` (*Construyamos un carro para la escuela*, pp. 144–161) | **`DIRECT`** | Act. `108` (p. 150) y `110` (pp. 154–157): cm, mm, metro, regla, cinta métrica, flexómetro, comparación y ordenamiento de distancias. **No** cubre kg ni L. |
| **3.º** | `F4-SPC-3-045` | *(ídem)* | *(ídem)* | `F4-LTG-3-AUL-009` (*Creando/preparar alimentos sanos*, pp. 132–149) | `PARTIAL_COMPLEMENTARY` | Act. `217` (pp. 145–148): `1/2` y `1/4` en barra nutritiva; act. `215`: círculo de `25 cm`. **No** cubre kg/L/dm formales. |
| **3.º** | `F4-SPC-3-045` | *(ídem)* | *(ídem)* | `F4-LTG-3-ESC-008` (*¿Cómo conservar nuestros alimentos?*, pp. 122–143) | `PARTIAL_COMPLEMENTARY` | Act. `104` (pp. 124–129): botella de `600 mL` y `regla` para medir cambios físicos del agua. **No** cubre L completo ni kg. |
| **4.º** | `F4-SPC-4-047` | *Cálculo de perímetro y área.* | **`NO_DIRECT_PROJECT_FOUND`** | Ninguno (se declinan `COM-010`, `ESC-008`, `ESC-010`) | — | `COM-010` es simetría (`F4-SPC-4-046`), `ESC-008` es Lenguajes (mapas/planos/rosa de los vientos), `ESC-010` es desplazamiento/plano cartesiano (`F4-SPC-4-048`). Apoyo conceptual en *Nuestros saberes 4.º*. |
| **5.º** | `F5-SPC-5-060` | *Perímetro, área y noción de volumen.* | **`NO_DIRECT_PROJECT_FOUND`** | Ninguno (se declinan `COM-010`, `COM-011`) | — | `COM-010` es simetría (`F5-SPC-5-057`) y `COM-011` es biodiversidad/porcentajes (`F5-SPC-5-018..020`). Este contenido de 5.º no cuenta con proyecto exclusivo en libros de Proyectos; requiere *Nuestros saberes 5.º*. |
| **6.º** | `F5-SPC-6-061` | *Perímetro, área y noción de volumen.* | `PROJECT_LINK_PROPOSED` | `F5-LTG-6-COM-011` (*Descubre un tesoro en el suelo*, pp. 134–149) | `PARTIAL_COMPLEMENTARY` | Act. `1589` (pp. 145–147): tabla de pérdida de vegetación/suelo en **hectáreas y km²**. **No** cubre descomposición de figuras compuestas (triángulos/cuadriláteros) en `cm²`/`m²`. |

**Resumen numérico de la muestra (`phase1-math-curation-sample.json`):**
- `6` PDA analizados (`0` vínculos previos en v5) → `3` PDA con vínculos propuestos (`1` `DIRECT` + `5` `PARTIAL_COMPLEMENTARY` = `6` vínculos), `3` PDA honestamente clasificados como `NO_DIRECT_PROJECT_FOUND`.
- `10` proyectos y `17` actividades documentados en formato **antes / después**, con separación estricta entre `verified_from_source` y `curated_pedagogical_enrichment`.

**Proyecto evaluado y declinado adicionalmente en 6.º:** `F5-LTG-6-COM-009` (*¡Ingenieras e ingenieros a la obra, por mí y por todos los seres vivos!*, pp. 100–119) y en 2.º: `F3-LTG-2-COM-007` (*¿Cómo cargamos objetos pesados?*, pp. 92–103, masa `F3-SPC-2-038`).

---

## 3. Inventario de fuentes originales disponibles vs. faltantes

| Tipo de fuente | Estado local | Uso en Fase 1 |
|---|---|---|
| `BASE PROYECTOS LTG – FASE 3.xlsx` (`Downloads/Descargas organizadas/Hojas de cálculo/`) | **Disponible** (`69` proyectos de **1.º grado únicamente**) | Verificación directa de `F3-LTG-1-AUL-010`, `AUL-011`, `ESC-009`, `ESC-012` (título, páginas, propósito, producto, PDA). |
| `Copia de BASE MAESTRA NEM – FASE 3.xlsx` | **Disponible** | Referencia oficial de PDA de Fase 3. |
| `6° P6SDA NUESTROS SABERES.pdf` (`44.3 MB`) y copia `_OCR.pdf` (`222 MB`) | **Disponible en disco** | Referencia oficial local de 6.º grado (p. 102 *hectárea = 10,000 m²*; pp. 95–96 *figuras geométricas y simetría* contrastadas). Lectura visual/OCR de páginas de polígonos compuestos queda pendiente porque el entorno carece de librerías PDF de Python (`fitz`/`pypdf`/`pdfplumber`). |
| `ACTUALIZADO 6TO CONTENIDOS, PDA Y PROYECTOS conv[1].pdf`, `Programa_Sintetico_Fase_3.pdf`, planes analíticos 5.º/6.º | **Disponible en disco** | Referencia de verificación de contenidos y proyectos. |
| **18 PDF oficiales de Proyectos CONALITEG (`P1PAA`..`P6PCA`)** | **Faltantes localmente** | Requeridos para re-extraer sin truncamientos los `431` registros P2, `140` P1 y confirmar consignas literales/materiales completos. |
| **PDF locales de *Nuestros saberes* 1.º–5.º y *Trazos y números* 1.º** | **Faltantes localmente** | Requeridos para verificar páginas exactas de libros complementarios antes de modelarlos en base de datos. |

> **Nota de seguridad (TLS):** con reloj local `2026-12-31`, `curl` hacia `libros.conaliteg.gob.mx` devolvió `SEC_E_CERT_EXPIRED`. **No se desactivó TLS** (`-k` no fue utilizado).

---

## 4. Muestra comparativa Antes (Catálogo v5) / Después (Curaduría Fase 1)

En todos los registros de `phase1-math-curation-sample.json` se separan explícitamente:
- **`verified_from_source`:** datos originales o limpiados determinísticamente sin inventar nada.
- **`curated_pedagogical_enrichment`:** notas curatoriales o borradores claramente etiquetados.
- **`pending_pdf_verification: true`:** bandera explícita en todo campo truncado, huérfano, con instrucción infiltrada o referencia a tabla/imagen ausente.

Ejemplos representativos de la limpieza offline reproducible (`curation-lib.mjs`):

| Registro | Grado | Defectos en v5 (**Antes**) | Resultado determinista (**Después**) | ¿Requiere PDF? |
|---|---|---|---|---|
| **Act. `1706`** (`F3-LTG-1-ESC-009`, pp. 116–117) | 1.º | `materials` contenía instrucciones infiltradas (`Colocaremos la cinta en: 2. ... 3. ...`) y el crédito **`Lola Pelayo, jalisco`**. | Crédito e instrucciones separados en `removed_editorial_credits` y `removed_instruction_fragments`; `materials_cleaned: []` (sin inventar materiales). | **Sí** |
| **Act. `2177`** (`F3-LTG-2-AUL-009`, pp. 120–128) | 2.º | Resumen con encabezado boilerplate + `product_contribution` duplica `central_product`. | Conserva materiales verificados (`cartulina; papel; lápiz; recortes; vasos; imágenes`) y preguntas reales sobre medir con la mano; propuesta de resumen curado etiquetada aparte. | Sí (recta numérica) |
| **Act. `108`** (`F4-LTG-3-ESC-009`, p. 150) | 3.º | Punto y coma roto en `materials`: `con divisiones en los; centímetros y milímetros`. | Reparado determinísticamente a `Una regla de 15 cm con divisiones en los centímetros y milímetros`. Resumen pedagógico real de 3.º grado preservado. | No en `materials` (vínculo sí) |
| **Proy. `F4-LTG-4-COM-010`** (pp. 138–149) | 4.º | `purpose` incluía `Autora: Luz María Luna Martínez... ciudad de méxico Rutila Vega Rubio, tlaxcala 139 Escenario comunitario La semana pasada...`. | Créditos, encabezado y narrativa infiltrada removidos limpiamente; `central_product` duplicado limpiado y marcado para re-extracción. | **Sí** (`761`, `763`, `764`) |
| **Act. `1134`** (`F5-LTG-5-COM-010`, pp. 128–129) | 5.º | `evidence_or_record` contenía `Filomena Tun Cocon, quintana roo` duplicado, encabezado `129 Escenario comunitario` y truncamiento `en el per`. | Créditos y encabezado extraídos; truncamiento detectado y marcado `evidence_truncated_flag: true`. | **Sí** |
| **Proy. `F5-LTG-6-COM-011`** (pp. 134–149) | 6.º | `purpose` terminaba con título repetido + `Alex Flores Avila, puebla`; `act. 1590` truncada en `d) Escriban en su cuad`. | Crédito y título repetido removidos; `act. 1589` conservada como evidencia real de `hectáreas` y `km²`; `act. 1590` marcada `pending_pdf_verification: true`. | **Sí** (`1590` y `central_product`) |
| **Act. `1578`** (`F5-LTG-6-COM-009`, pp. 103–114) | 6.º | Viñetas OCR `o Hojas de colores o Una cartulina... o Un juego de geometría o Lápices de colores`. | Normalizado a lista limpia de 4 ítems: `["Hojas de colores", "Una cartulina u hoja de rotafolio", "Un juego de geometría", "Lápices de colores"]`. | Sí (confirmar uso de geometría) |
| **Act. `1580`** (`F5-LTG-6-COM-009`, pp. 116–119) | 6.º | `materials` era únicamente `Luz Fernanda Jacinto Rodero, ciudad de méxico`; `evidence_or_record` acababa en `que incluya:`. | Crédito removido (`materials_cleaned: []`), dos puntos colgantes marcados (`EVIDENCE_DANGLING_COLON`, `evidence_truncated_flag: true`). | **Sí** |

---

## 5. Artefactos offline reproducibles creados en esta rama

- [`curation/catalog-v5/curation-lib.mjs`](../curation/catalog-v5/curation-lib.mjs): limpiadores deterministas (`stripEditorialCredits`, `normalizeOcrMaterials`, `cleanProjectPurposeAndProduct`, `detectActivityDefects`) y validador estricto de procedencia (`validateCuratedSample`).
- [`curation/catalog-v5/audit-math-pda-gaps.mjs`](../curation/catalog-v5/audit-math-pda-gaps.mjs) → genera [`phase1-audit-summary.json`](../curation/catalog-v5/phase1-audit-summary.json).
- [`curation/catalog-v5/build-phase1-sample.mjs`](../curation/catalog-v5/build-phase1-sample.mjs) → genera [`phase1-math-curation-sample.json`](../curation/catalog-v5/phase1-math-curation-sample.json).
- [`curation/catalog-v5/validate-phase1-sample.test.mjs`](../curation/catalog-v5/validate-phase1-sample.test.mjs) → **6/6 tests PASS** (0 FAIL, 0 SKIP, ~300 ms).

---

## 6. Propuesta escalonada para extender la curaduría al resto del catálogo

| Fase | Alcance | Enfoque offline (bajo/cero consumo IA) | Criterio de salida |
|---|---|---|---|
| **Fase A — Limpieza determinista masiva (P3 + P4 mecánico)** | `427` proyectos y `2,364` actividades | Ejecutar `curation-lib.mjs` en lotes sobre todo v5 para extraer créditos filtrados (`18` proyectos / `7+` materiales), viñetas OCR (`37+`), `;` rotos, encabezados `Escenario` y duplicados `central_product`/`product_contribution`, generando un reporte de diffs sin tocar v5. | `0` créditos conocidos, `0` viñetas `o ` en campos limpios, tests de regresión verdes. |
| **Fase B — Ingesta local de PDF oficiales CONALITEG** | 18 libros de Proyectos + 6 *Nuestros saberes* + *Trazos y números* (1.º–2.º) | Colocar los PDF oficiales en una carpeta local de solo lectura (con SHA-256 por archivo) y usar extracción determinista por rango de páginas (`page_start`..`page_end`) con Python (`pypdf`/`pdfplumber` o OCR local) en lugar de enviar libros enteros a IA. | Manifiesto de 25+ PDF con digests SHA-256 y texto indexado por página. |
| **Fase C — Re-extracción P2 y P1** | `431` actividades P2 (4.º: `309`, 6.º: `89`, 5.º: `27`), `92` proyectos truncados y `140` actividades P1 | Re-extraer sin corte de longitud desde los PDF locales únicamente los registros marcados `pending_pdf_verification: true`. Opcionalmente usar IA de bajo costo **solo** para redactar resúmenes concisos (`activity_summary`) estilo 3.º grado en el subconjunto verificado. | `<5%` truncamientos residuales; `0` actividades P1 publicadas sin revisión. |
| **Fase D — Cobertura curricular `project_pda` + extensión de esquema para libros de apoyo** | `364` PDA sin vínculo (priorizando `116` de SPC y `156` de Lenguajes) | Añadir tipo de vínculo en `project_pda` (`direct` vs. `partial_complementary` vs. `contextual`) y una tabla separada `reference_book_topics` para *Nuestros saberes* y *Múltiples Lenguajes: Trazos y números* (resuelve limpiamente casos como `F3-SPC-1-026`, `F4-SPC-4-047`, `F5-SPC-5-060`). | Cobertura honesta documentada por PDA (`direct`, `complementary`, `reference_book` o `no_ltg_source`). |
| **Fase E — Empaquetado hash-verificado y piloto controlado en LAB** | Migración SQL v6 reversible en `uttzuegoegquowakyfoh` | Reutilizar el patrón de validación estricta (`verify-and-build-r5-catalog.mjs`) con hashes SHA-256 por tabla, respaldo previo, migración aditiva y prueba de no regresión con `direct-lab` antes de cualquier cambio en producción. | Aprobación explícita del propietario + pruebas de búsqueda PDA/LTG y Word verdes. |
