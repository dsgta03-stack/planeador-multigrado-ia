# Curaduría del Catálogo Curricular v5 — Fase 2: Biblioteca LTG, Bases SEP y Cobertura de 364 PDA

> **Rama aislada:** `curation/catalog-v5-phase1-math-sample`  
> **Worktree:** `C:\Users\Sanchez O\.codex\worktrees\multiplan-catalog-curation`  
> **Biblioteca binaria local (fuera de Git):** `C:\Users\Sanchez O\multiplan-ltg-library\`  
> **Llamadas a IA / Gemini:** `0`  
> **Modificaciones a v5, MULTIPLAN DIRECT, R5, Supabase LAB o producción:** `Ninguna`

## 1. Resumen ejecutivo

Se descargaron e indexaron offline **36/36 libros de texto gratuitos (LTG) oficiales SEP** desde Google Drive autorizado (`dsgta.03@gmail.com`), junto con **3 PDF oficiales de *Vinculación de contenidos y proyectos LTG*** (Fases 3, 4 y 5) y **7 hojas `.xlsx` de bases curriculares**.

- **Cobertura de extracción nativa:** `36/36` libros clasificados como `NATIVE_TEXT` (`9,999` páginas indexadas, `0` duplicados por SHA-256, `0` libros base faltantes, `0` errores de lectura, **`0` páginas que requirieron OCR**).
- **Alineación impreso ↔ PDF:** `18/18` libros de proyectos alineados al **100%** (`427/427` proyectos; `offset=0` en 1.º grado, `offset=+2` en 2.º a 6.º grado).
- **Verificación de actividades contra PDF original:** `29/29` actividades verificadas (lote de matemáticas Fase 1 + muestra multigrado P1/P2/P3), con `85` preguntas guía y `88` consignas/evidencias recuperadas.
- **Análisis de los `364` PDA sin vínculo en v5** (`116` de *Saberes y Pensamiento Científico*): **`295/364`** cuentan ahora con al menos una fuente verificable en la biblioteca oficial (`115/116` en SPC), manteniendo `69/364` (`1/116` en SPC) honestamente clasificados como `NO_VERIFIABLE_LTG_CORRESPONDENCE`.
- **Pruebas automatizadas:** `9/9 PASS` (`0` fallos, `0` omitidas).

---

## 2. Inventario de la biblioteca oficial (36 LTG + 3 PDF de Vinculación)

Los binarios `.pdf` y `.xlsx` permanecen exclusivamente en `C:\Users\Sanchez O\multiplan-ltg-library\`, indexados por SHA-256 en [ltg-library-manifest.json](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/ltg-library-manifest.json) y sin ningún binario en Git (`pdfs_committed_to_git: false`). Todos los registros cuentan con `gdrive_web_url` verificado (`0` faltantes).

| Grado | Categoría | Páginas | Extracción | % texto ≥80 chars | Edición detectada | ISBN detectado | SHA-256 (12 chars) |
| --- | --- | ---: | --- | ---: | --- | --- | --- |
| 1 | `multiples_lenguajes` | 256 | `NATIVE_TEXT` | 99.6% | Primera edición, 2024 | `978-607-579-334-4` | `143f3307ace8` |
| 1 | `nuestros_saberes` | 248 | `NATIVE_TEXT` | 100% | Primera edición, 2024 | `978-607-579-495-2` | `921e45273972` |
| 1 | `proyectos_comunitarios` | 272 | `NATIVE_TEXT` | 99.6% | n/d | n/d | `6b41addb39dc` |
| 1 | `proyectos_de_aula` | 240 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-338-2` | `f128f6574e32` |
| 1 | `proyectos_escolares` | 272 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-339-9` | `5ca168a0fe7d` |
| 1 | `trazos_y_numeros` | 128 | `NATIVE_TEXT` | 100% | Primera edición, 2024 | `978-607-579-497-6` | `af60f1bc1942` |
| 1 | `trazos_y_palabras` | 128 | `NATIVE_TEXT` | 100% | Primera edición, 2024 | `978-607-579-496-9` | `9f7f797e2872` |
| 2 | `multiples_lenguajes` | 256 | `NATIVE_TEXT` | 100% | n/d | `978-607-551-942-5` | `a8acb96ee902` |
| 2 | `nuestros_saberes` | 256 | `NATIVE_TEXT` | 100% | n/d | `978-607-551-944-9` | `3cd4d0c2f279` |
| 2 | `proyectos_comunitarios` | 280 | `NATIVE_TEXT` | 100% | n/d | `978-607-551-941-8` | `7e268e66d8c1` |
| 2 | `proyectos_de_aula` | 264 | `NATIVE_TEXT` | 98.5% | Primera edición, 2024 | `978-607-579-333-7` | `7d2dbe241e04` |
| 2 | `proyectos_escolares` | 272 | `NATIVE_TEXT` | 100% | n/d | `978-607-551-943-2` | `1528eabb8fc9` |
| 2 | `trazos_y_numeros` | 144 | `NATIVE_TEXT` | 100% | Primera edición, 2024 | n/d | `2e0b65e47974` |
| 2 | `trazos_y_palabras` | 112 | `NATIVE_TEXT` | 100% | Primera edición, 2024 | `978-607-579-498-3` | `cf7cb575f499` |
| 3 | `proyectos_de_aula` | 360 | `NATIVE_TEXT` | 100% | n/d | `978-607-551-964-7` | `c83d3a1ae631` |
| 3 | `multiples_lenguajes` | 256 | `NATIVE_TEXT` | 97.7% | n/d | `978-607-551-968-5` | `6c1c060f0cd6` |
| 3 | `nuestros_saberes` | 256 | `NATIVE_TEXT` | 97.3% | n/d | `978-607-551-967-8` | `b4b66a68131b` |
| 3 | `proyectos_comunitarios` | 360 | `NATIVE_TEXT` | 99.2% | n/d | `978-607-551-966-1` | `f651e5d29a5a` |
| 3 | `proyectos_escolares` | 360 | `NATIVE_TEXT` | 98.9% | n/d | `978-607-551-965-4` | `5879c9e4402c` |
| 4 | `cartografia` | 192 | `NATIVE_TEXT` | 97.9% | Primera edición, 2024 | `978-607-579-438-9` | `f30ab2c18999` |
| 4 | `proyectos_comunitarios` | 344 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-341-2` | `b725afa0b8f4` |
| 4 | `multiples_lenguajes` | 256 | `NATIVE_TEXT` | 98.0% | Segunda edición, 2024 | `978-607-579-330-6` | `2e154d7da1a1` |
| 4 | `nuestros_saberes` | 256 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-344-3` | `ff4c43c30e10` |
| 4 | `mexico_grandeza_diversidad` | 352 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-477-8` | `2a3fd7ad618d` |
| 4 | `proyectos_de_aula` | 360 | `NATIVE_TEXT` | 98.9% | n/d | `978-607-551-958-6` | `70f27ee7ab1c` |
| 4 | `proyectos_escolares` | 360 | `NATIVE_TEXT` | 98.1% | n/d | `978-607-551-959-3` | `cac2eb1d202c` |
| 5 | `proyectos_de_aula` | 368 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-337-5` | `1edc29208497` |
| 5 | `multiples_lenguajes` | 256 | `NATIVE_TEXT` | 96.9% | n/d | `978-607-551-979-1` | `d50b6653cf78` |
| 5 | `nuestros_saberes` | 255 | `NATIVE_TEXT` | 97.3% | Segunda edición, 2024 | n/d | `3082feb2c2c6` |
| 5 | `proyectos_comunitarios` | 344 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-342-9` | `605031b823fe` |
| 5 | `proyectos_escolares` | 344 | `NATIVE_TEXT` | 98.8% | Segunda edición, 2024 | `978-607-579-336-8` | `5b09a0b2cc6f` |
| 6 | `proyectos_de_aula` | 368 | `NATIVE_TEXT` | 99.7% | Segunda edición, 2024 | `978-607-579-332-0` | `85bc8e1639c3` |
| 6 | `multiples_lenguajes` | 256 | `NATIVE_TEXT` | 98.0% | n/d | `978-607-551-980-7` | `ef8af366d68a` |
| 6 | `nuestros_saberes` | 256 | `NATIVE_TEXT` | 98.8% | Primera edición, 2024 | `978-607-579-420-4` | `7054eef310d9` |
| 6 | `proyectos_comunitarios` | 344 | `NATIVE_TEXT` | 100% | Segunda edición, 2024 | `978-607-579-335-1` | `3426ee5da934` |
| 6 | `proyectos_escolares` | 368 | `NATIVE_TEXT` | 98.9% | Segunda edición, 2024 | `978-607-579-331-3` | `6999deeca9b6` |

### Copias locales preexistentes de 6.º *Nuestros Saberes* (solo lectura, no duplicadas ni modificadas)

| Archivo local | Tamaño | Páginas | SHA-256 (12 chars) | Coincide con copia Drive |
| --- | ---: | ---: | --- | --- |
| `Documents\...\6° P6SDA NUESTROS SABERES.pdf` | 42.3 MB | 258 | `087eb614d5b0` | No (variante previa) |
| `OneDrive\6° P6SDA NUESTROS SABERES.pdf` | 43.0 MB | 258 | `c9bde250db3d` | No (variante previa) |
| `OneDrive\6° P6SDA NUESTROS SABERES_OCR.pdf` | 211.7 MB | 258 | `ac47ce224d29` | No (OCR previo) |

> **Nota sobre materiales complementarios:** `missing_core_books = 0`. La carpeta adicional `Docente fase 3` (`1V8KGvnbkzLgNqWQn_QMoy23FOxUVopGx`) en la raíz de Google Drive no fue descargada en esta fase; queda disponible para revisión futura opcional.

---

## 3. Auditoría de bases curriculares y *Vinculación* oficial SEP

- **Paridad exacta con catálogo v5 (`0` diferencias):**
  - `BASE_PROYECTOS_LTG_FASE_3/4/5.xlsx`: `134 + 142 + 151 = 427` proyectos y `1,418` vínculos PDA–proyecto.
  - `BASE_MAESTRA_NEM_FASE_3/4/5.xlsx`: `345 + 457 + 531 = 1,333` PDA.
  - `BASE_EJES_ARTICULADORES_NEM.xlsx`: `7` ejes articuladores.
- **Tablas oficiales *Vinculación de contenidos y proyectos LTG*:**
  - `FASE_3_Vinculacion_Contenidos_y_Proyectos_LTG.pdf`: `29` páginas (`28` con texto nativo ≥80 chars).
  - `FASE_4_Vinculacion_Contenidos_y_Proyectos_LTG.pdf`: `35` páginas (`35` con texto nativo ≥80 chars).
  - `FASE_5_Vinculacion_Contenidos_y_Proyectos_LTG.pdf`: `43` páginas (`43` con texto nativo ≥80 chars).
  - **`335` filas estructuradas** extraídas mediante `pdfplumber` en `sep-vinculacion-tables.json`.
  - Confirmación curricular clave: los contenidos matemáticos *Estudio de los números* (1.º–6.º), *Medición de longitud, masa y capacidad* (2.º), *Cálculo de perímetro y área* (4.º) y *Perímetro, área y noción de volumen* (5.º–6.º) aparecen **sin proyecto asignado** en las tablas oficiales SEP; su soporte primario reside en *Nuestros Saberes* y *Trazos y Números*, no en proyectos independientes.

---

## 4. Cobertura de los `364` PDA sin vínculo (y desglose de `116` SPC)

Archivo generado: [unlinked-364-pda-coverage.json](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/unlinked-364-pda-coverage.json) (script [analyze_364_unlinked_pdas.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/analyze_364_unlinked_pdas.mjs)).

Durante la auditoría de calidad del clasificador se aplicaron cinco guardas contra falsos positivos:
1. Límites de palabra (`\b...\b`) para todo término individual (evita p. ej. que `adicion` coincida con `tradicion` o `azar` con `avanzar`).
2. Exclusión de páginas de créditos iconográficos, bibliografía, índice, glosario, anexos y *Cómo leer este libro*.
3. Exclusión de *Trazos y Palabras* para contenidos matemáticos y exigencia de mayor precisión en *Múltiples Lenguajes*.
4. Expresión léxica propia de grados iniciales en *Trazos y Números* (`muchos o pocos`, `cuenta de uno en uno`, `cuenta de dos en dos`, etc.).
5. Umbrales estrictos para evitar que coincidencias débiles de 2 palabras inflen referencias sin sustento pedagógico.

| Categoría | Total (364 PDA) | % | SPC (116 PDA) | % SPC |
| --- | ---: | ---: | ---: | ---: |
| `DIRECT_PROJECT_LINK` (proyecto oficial SEP en catálogo) | 85 | 23.4% | 20 | 17.2% |
| `COMPLEMENTARY_ACTIVITY` (actividad afín en libro de proyectos) | 15 | 4.1% | 3 | 2.6% |
| `NUESTROS_SABERES_REFERENCE` (soporte conceptual verificado) | 166 | 45.6% | 70 | 60.3% |
| `OTHER_LTG_SUPPORT` (*Trazos y números*, *Múltiples Lenguajes*, etc.) | 29 | 8.0% | 22 | 19.0% |
| `NO_VERIFIABLE_LTG_CORRESPONDENCE` | 69 | 19.0% | 1 | 0.9% |
| **Total analizado** | **364** | **100%** | **116** | **100%** |
| **Con fuente oficial verificable** | **295** | **81.0%** | **115** | **99.1%** |

### Los 6 PDA de matemáticas del escenario `ea092f13`

| PDA | Grado | Contenido oficial | Clasificación primaria | Referencia verificada en PDF original |
| --- | ---: | --- | --- | --- |
| `F3-SPC-1-026` | 1 | Estudio de los números. | `OTHER_LTG_SUPPORT` | *Trazos y Números* (1.º), p. 11 (*Muchos o pocos*) |
| `F3-SPC-2-037` | 2 | Medición de longitud, masa y capacidad. | `OTHER_LTG_SUPPORT` | *Trazos y Números* (2.º), PDF pp. 26–27 (*Cuenta de uno en uno / de dos en dos*); candidato complementario en *Proyectos de Aula* (2.º), PDF p. 125 (impresa p. 123) |
| `F4-SPC-3-045` | 3 | Medición de longitud, masa y capacidad. | `NUESTROS_SABERES_REFERENCE` | *Nuestros Saberes* (3.º), p. 130 (*Longitud: El metro como unidad...*), p. 82 (*recta numérica*); candidato complementario en *Proyectos Escolares* (3.º), PDF p. 183 (impresa p. 181) |
| `F4-SPC-4-047` | 4 | Cálculo de perímetro y área. | `NUESTROS_SABERES_REFERENCE` | *Nuestros Saberes* (4.º), p. 103 (*Geoplano / Mosaico*), p. 104 (*Simetría*) |
| `F5-SPC-5-060` | 5 | Perímetro, área y noción de volumen. | `NUESTROS_SABERES_REFERENCE` | *Nuestros Saberes* (5.º), p. 117 (*Área / Perímetro / hectárea*), p. 89 (*Geometría euclidiana*) |
| `F5-SPC-6-061` | 6 | Perímetro, área y noción de volumen. | `NUESTROS_SABERES_REFERENCE` | *Nuestros Saberes* (6.º), p. 102 (*Hectárea*); candidatos complementarios en *Proyectos Comunitarios* (6.º), PDF p. 107 (impresa p. 105) y PDF p. 149 (impresa p. 147: tabla de hectáreas y km²) |

### Actividades complementarias SPC destacadas (verificadas en PDF)

- `F4-SPC-3-047` (3.º, *Organización e interpretación de datos*): *Proyectos de Aula* (3.º), PDF p. 129 (impresa p. 127; términos `grafica de barras`, `datos`).
- `F4-SPC-4-044` (4.º, *Multiplicación y división*): *Proyectos Comunitarios* (4.º), PDF p. 119 (impresa p. 117; términos `multiplicacion`, `division`, `reparto`, `cifras`, `operaciones`).
- `F5-SPC-6-060` (6.º, *Ubicación espacial*): *Proyectos Comunitarios* (6.º), PDF p. 115 (impresa p. 113; términos `puntos cardinales`, `puntos`).

### Único PDA SPC sin correspondencia verificable

- `F4-SPC-4-045` (4.º, *Cuerpos geométricos y sus características*: prismas rectos). Se conserva honestamente como `NO_VERIFIABLE_LTG_CORRESPONDENCE` al no existir coincidencia textual robusta en los LTG de 4.º grado sin forzar un vínculo artificial.

---

## 5. Muestra verificada Antes (v5) vs. Después (PDF original)

Archivo completo: [phase2-verified-curation-sample.json](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/phase2-verified-curation-sample.json) (`29/29` actividades verificadas, **separando estrictamente `verified_from_original_pdf` de `curated_pedagogical_metadata`**).

| Act. | Proyecto | Libro y páginas (impresa / PDF) | Estado en `before_v5.materials` | Recuperado en `verified_from_original_pdf` |
| ---: | --- | --- | --- | --- |
| `1580` | `F5-LTG-6-COM-009` | *Proyectos Comunitarios* 6.º, pp. 116–119 (PDF 118–121, `3426ee5da934`) | Solo crédito editorial: `"Luz Fernanda Jacinto Rodero, ciudad de méxico"` | 13 ítems de materiales reales (juego de geometría, tijeras, pegamento blanco, lápices de colores, pintura acrílica, materiales naturales de la región), 1 pregunta guía y 3 consignas/evidencias; crédito editorial eliminado |
| `1590` | `F5-LTG-6-COM-011` | *Proyectos Comunitarios* 6.º, pp. 147–149 (PDF 149–151, `3426ee5da934`) | `null` | 6 preguntas guía (incl. `¿cuántos metros cuadrados (m2) están representados en la cuadrícula?`, `¿Cuántos metros cuadrados hay en un kilómetro cuadrado?`) y 3 consignas/evidencias |
| `1589` | `F5-LTG-6-COM-011` | *Proyectos Comunitarios* 6.º, pp. 145–147 (PDF 147–149, `3426ee5da934`) | `null` | 8 preguntas guía (incl. `¿Cómo se degrada el suelo?`) y 6 consignas/evidencias; crédito editorial eliminado |
| `2177` | `F3-LTG-2-AUL-009` | *Proyectos de Aula* 2.º, pp. 120–128 (PDF 122–130, `7d2dbe241e04`) | Lista genérica (`"cartulina; papel; lápiz..."`) | Materiales literales del PDF (2 pliegos de papel bond o kraft, plumón negro, color rojo, alimentos saludables, 2 cartulinas, lápiz adhesivo), 6 preguntas guía y 6 consignas/evidencias |
| `108` | `F4-LTG-3-ESC-009` | *Proyectos Escolares* 3.º, p. 150 (PDF 152, `5879c9e4402c`) | Punto y coma corrupto (`"Una cinta métrica; flexómetro..."`) | Materiales corregidos literalmente (`Una canica`, `Una cinta métrica o flexómetro`, `Una regla de 15 cm con divisiones en los centímetros y milímetros`, `Un gis`), 1 pregunta guía y 2 consignas |
| `1706` | `F3-LTG-1-ESC-009` | *Proyectos Escolares* 1.º, pp. 116–117 (PDF 116–117, `5ca168a0fe7d`) | Instrucciones mezcladas con crédito `"Lola Pelayo, jalisco"` | Crédito eliminado, 1 pregunta guía y 5 consignas/evidencias |
| `761` | `F4-LTG-4-COM-010` | *Proyectos Comunitarios* 4.º, pp. 138–139 (PDF 140–141, `b725afa0b8f4`) | `null` | 2 créditos editoriales y cabecera OCR eliminados; 1 pregunta guía y 1 consigna recuperadas |
| `1134` | `F5-LTG-5-COM-010` | *Proyectos Comunitarios* 5.º, pp. 128–129 (PDF 130–131, `605031b823fe`) | `null` | Crédito editorial y cabecera OCR eliminados; 2 consignas/evidencias recuperadas |

*Además de las 17 actividades matemáticas anteriores, la muestra incluye 12 actividades de validación multigrado P1/P2/P3 (`1799`, `1800`, `23`, `2156`, `394`, `395`, `597`, `598`, `945`, `948`, `1362`, `1363`) todas verificadas al 100% contra su PDF original.*

> **Nota sobre espaciado OCR/PDF:** en algunos ítems extraídos de `materials_verified` se conservan ligeras separaciones tipográficas del PDF fuente (ej. `"Lápice s de colores"`, `"Pintur a acrílica"`) como evidencia textual literal; una pasada de normalización ortográfica conservadora deberá ejecutarse antes de publicar la versión v6.

---

## 6. Verificación automatizada

Ejecución conjunta de [validate-phase1-sample.test.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/validate-phase1-sample.test.mjs) y [validate-phase2-curation.test.mjs](file:///C:/Users/Sanchez%20O/.codex/worktrees/multiplan-catalog-curation/curation/catalog-v5/validate-phase2-curation.test.mjs):

- **Resultado:** `9 tests | 9 pass | 0 fail | 0 skipped` (`409.55 ms`).
- Se valida: integridad SHA-256 y conteo de páginas de los 36 libros, `offset` 100% exacto en los 18 libros de proyectos, límites de página PDF, ausencia de créditos editoriales filtrados en `materials_verified`, cero IDs duplicados o inválidos en los 364 PDA, y separación estricta entre extracción original verificada y metadatos curados.

---

## 7. Preparación para la siguiente fase (sin ejecutar en LAB ni producción)

1. **Extensión de esquema para v6 (propuesta):** incorporar tipos de recurso no-proyecto (`nuestros_saberes`, `trazos_y_numeros`, `multiples_lenguajes`, `cartografia`, `mexico_grandeza_diversidad`) y fuerza de vínculo (`direct` / `complementary` / `reference`) en la capa de catálogo.
2. **Normalización y curaduría escalable:** extender la extracción verificada de materiales, preguntas guía y consignas a las `1,418` relaciones existentes y los `295` PDA recién respaldados, manteniendo `verified_from_original_pdf` y `curated_pedagogical_metadata` en campos distintos.
3. **Revisión pedagógica puntual:** revisar manualmente los `69` PDA clasificados como `NO_VERIFIABLE_LTG_CORRESPONDENCE` (incluido `F4-SPC-4-045`) y los materiales complementarios de `Docente fase 3` si se requieren.
4. **Migración futura controlada:** publicar v6 únicamente como migración aditiva verificada por SHA-256 en LAB, preservando v5 y sin modificar el motor de generación ni producción hasta aprobación expresa.
