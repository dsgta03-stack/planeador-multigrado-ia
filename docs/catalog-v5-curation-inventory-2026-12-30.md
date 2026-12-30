# Inventario Priorizado de Curaduría — Catálogo Curricular v5 (Solo lectura)

- **Fecha:** 2026-12-30
- **Fuente:** respaldo offline de solo lectura (`427` proyectos y `2,364` actividades de Supabase LAB `uttzuegoegquowakyfoh`).
- **Estado del catálogo oficial:** **INTACTO (0 modificaciones).**
- **Inventario estructurado completo (JSON con todos los IDs):** `C:\Users\Sanchez O\.gemini\antigravity\brain\2ebd03ad-17e6-4825-a33c-11f37e5c414d\scratch\catalog-v5-audit\catalog_v5_curation_inventory.json`.

## 1. Resumen por prioridad mutuamente excluyente (Actividades: `2,364`)

Cada actividad se asigna a su **prioridad más alta** (si tiene varios defectos a la vez, se cuenta una sola vez en su prioridad principal):

| Prioridad | Criterio | Actividades | Acción recomendada (futura fase independiente) |
|---|---|---:|---|
| **P1 — Crítica** | Actividades huérfanas sin sustancia pedagógica o solo «registro en cuaderno» genérico | **140** | Verificar páginas impresas del LTG y enriquecer descripción/preguntas/evidencia; mientras tanto, `direct-plan.mjs` V2.3 las excluye de `prompt.libros` sin perder el proyecto. |
| **P2 — Alta** | Registros con truncamientos (evidencia cortada, preguntas sin `?`, aporte incompleto), concentrados en **4.º** y **6.º** | **431** | Re-extraer de los PDF oficiales los campos truncados empezando por 4.º grado y luego 6.º grado. |
| **P3 — Media** | Errores de extracción OCR (`o ` viñetas, `¿…¿`, créditos de autor/estado en materiales, `;` roto en paréntesis) sin P1/P2 | **23** | Corregir extracción y separar créditos editoriales de campos pedagógicos. *(Total acumulado con OCR/créditos incluyendo P2: **65** actividades).* |
| **P4 — Mejora editorial** | Resúmenes de relleno (*boilerplate*) y duplicaciones de `product_contribution` cuando existen otros campos útiles | **1,392** | Redactar resúmenes concisos por actividad (como ya ocurre en 3.º) y deduplicar aportes; ya mitigados en runtime por la limpieza de V2.1/V2.3. |
| **Total con observaciones** | | **1,986** | *(Totales transversales no excluyentes: **1,977** resúmenes de relleno, **1,598** `product_contribution` duplicados).* |

## 2. Distribución por grado

| Grado | P1 (Sin sustancia) | P2 (Truncamientos) | P3 (OCR/Créditos) | P4 (Relleno/Dup.) |
|---|---:|---:|---:|---:|
| **1.º** | 40 | 0 | 3 | 318 |
| **2.º** | 42 | 3 | 3 | 297 |
| **3.º** | 11 | 3 | 3 | 49 |
| **4.º** | 17 | 309 | 3 | 65 |
| **5.º** | 9 | 27 | 0 | 368 |
| **6.º** | 21 | 89 | 11 | 295 |

## 3. Resumen de proyectos (`427` totales · `273` con observaciones)

- **P2 (truncamiento en `purpose` o `central_product`):** **92** proyectos *(incluye **13** que además tienen créditos editoriales al final de `purpose`, por lo que P3 exclusivo queda en 0; en la auditoría previa de campos individuales se contabilizaron **18** con créditos y **274** duplicados de `purpose`)*.
- **P4 (`central_product` duplica a `purpose` sin truncamiento):** **181** proyectos *(total acumulado con duplicación: **273** proyectos)*.

## 4. Muestra de registros prioritarios

### P1 — Actividades sin sustancia pedagógica (primeros 10 casos)
| Grado | Libro | Proyecto | Actividad | Páginas | ID |
|---|---|---|---|---|---|
| 1.º | Proyectos de Aula | Los saberes de mi comunidad | Difundimos y consideramos | 46-47 | `1800` |
| 1.º | Proyectos de Aula | ¡Creemos textos en colectivo! | Difundimos y consideramos | 56-57 | `1806` |
| 1.º | Proyectos de Aula | Hagamos historietas con historias familiares o comunitarias | Planificamos | 61-62 | `1809` |
| 1.º | Proyectos de Aula | Me autorreconozco | Nos acercamos | 83-84 | `1822` |
| 1.º | Proyectos de Aula | ¡Cuidado con los azúcares! | Saberes de nuestra comunidad | 102-104 | `1830` |
| 1.º | Proyectos de Aula | Soy único y tú también | Definimos el problema | 132-133 | `1844` |
| 1.º | Proyectos de Aula | Diálogo para la justicia | Definimos el problema | 139-139 | `1850` |
| 1.º | Proyectos de Aula | Mi cuerpo dentro de una burbuja | Definimos el problema | 145-146 | `1856` |
| 1.º | Proyectos de Aula | La importancia del bosque | Definimos el problema | 160-161 | `1868` |
| 1.º | Proyectos de Aula | México y la diversidad de símbolos culturales que lo representan | Definimos el problema | 169-170 | `1874` |

### P2 — Truncamientos en 4.º y 6.º grado (primeros 10 casos)
| Grado | Libro | Proyecto | Actividad | Defectos | ID |
|---|---|---|---|---|---|
| 4.º | Proyectos de Aula | ¡Niñas y niños de mi aula, somos noticia! | Lo construimos | SUMMARY_BOILERPLATE_PAGINAS, QUESTIONS_UNCLOSED_TRUNCATED, QUESTIONS_OCR_NESTED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `590` |
| 4.º | Proyectos de Aula | ¡Niñas y niños de mi aula, somos noticia! | Revisamos la experiencia | SUMMARY_BOILERPLATE_PAGINAS, QUESTIONS_UNCLOSED_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `592` |
| 4.º | Proyectos de Aula | En resumen, ¡actuemos por una alimentación saludable! | Lo que sabemos | SUMMARY_BOILERPLATE_PAGINAS, QUESTIONS_UNCLOSED_TRUNCATED, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `593` |
| 4.º | Proyectos de Aula | En resumen, ¡actuemos por una alimentación saludable! | ¿Cómo lo haremos? | SUMMARY_BOILERPLATE_PAGINAS, QUESTIONS_UNCLOSED_TRUNCATED, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `594` |
| 4.º | Proyectos de Aula | En resumen, ¡actuemos por una alimentación saludable! | Nos acercamos | SUMMARY_BOILERPLATE_PAGINAS, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `595` |
| 4.º | Proyectos de Aula | En resumen, ¡actuemos por una alimentación saludable! | Lo construimos | SUMMARY_BOILERPLATE_PAGINAS, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `596` |
| 4.º | Proyectos de Aula | En resumen, ¡actuemos por una alimentación saludable! | Revisamos la experiencia | SUMMARY_BOILERPLATE_PAGINAS, EVIDENCE_DANGLING_WORD, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `598` |
| 4.º | Proyectos de Aula | ¡Toc, toc!, ¿adivina quién viene a vernos hoy? | Lo que sabemos | SUMMARY_BOILERPLATE_PAGINAS, QUESTIONS_UNCLOSED_TRUNCATED, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `599` |
| 4.º | Proyectos de Aula | ¡Toc, toc!, ¿adivina quién viene a vernos hoy? | ¿Cómo lo haremos? | SUMMARY_BOILERPLATE_PAGINAS, QUESTIONS_UNCLOSED_TRUNCATED, MATERIALS_OCR_BULLETS, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `600` |
| 4.º | Proyectos de Aula | ¡Toc, toc!, ¿adivina quién viene a vernos hoy? | Nos acercamos | SUMMARY_BOILERPLATE_PAGINAS, PROD_CONTRIB_TRUNCATED, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `601` |

### P3 — Errores OCR y créditos filtrados (primeros 10 casos)
| Grado | Libro | Proyecto | Actividad | Defectos | ID |
|---|---|---|---|---|---|
| 1.º | Proyectos de Aula | Lámparas de luz solar | Plan y acción | SUMMARY_BOILERPLATE_DELIMITADO, MATERIALS_BROKEN_PAREN_SEMI | `1839` |
| 1.º | Proyectos de Aula | La importancia del bosque | Organizamos la experiencia | SUMMARY_BOILERPLATE_DELIMITADO, MATERIALS_BROKEN_PAREN_SEMI | `1869` |
| 1.º | Proyectos Comunitarios | Mi derecho a la alimentación y los alimentos de mi comunidad | Organizamos la experiencia | SUMMARY_BOILERPLATE_DELIMITADO, MATERIALS_AUTHOR_CREDIT | `1965` |
| 2.º | Proyectos de Aula | Conozcámonos mejor para hacer equipo | Nos presentamos y reconocemos al grupo | MATERIALS_OCR_BULLETS | `23` |
| 2.º | Proyectos Escolares | Había una vez... una obra de teatro | Identificamos cuento y teatro | MATERIALS_OCR_BULLETS | `6` |
| 2.º | Proyectos Escolares | Había una vez... una obra de teatro | Exploramos una obra teatral | MATERIALS_OCR_BULLETS | `7` |
| 3.º | Proyectos Escolares | El placer de aprender a través de un instructivo | Reconocemos cómo funcionan los instructivos | MATERIALS_OCR_BULLETS | `62` |
| 3.º | Proyectos Escolares | El placer de aprender a través de un instructivo | Investigamos tipos y características de instructivos | MATERIALS_OCR_BULLETS | `64` |
| 3.º | Proyectos Escolares | Juego y reconozco mis necesidades y derechos | Construimos un juego sobre necesidades y derechos | MATERIALS_BROKEN_PAREN_SEMI | `135` |
| 4.º | Proyectos Comunitarios | La composta lleva su tiempo, pero vale la pena | Comprendemos | SUMMARY_BOILERPLATE_DELIMITADO, MATERIALS_OCR_BULLETS, PROD_CONTRIB_DUPLICATED_IN_PROJECT | `773` |

## 5. Plan de curaduría por lotes (fuera del alcance de V2.3)

1. **Lote 1 (P1 — `140` actividades):** revisar manualmente las actividades huérfanas de 2.º (42), 1.º (40), 6.º (21), 4.º (17), 3.º (11) y 5.º (9) desde los PDF oficiales.
2. **Lote 2 (P2 — `431` actividades y `92` proyectos):** re-extraer sin corte de longitud los registros truncados de **4.º grado (309)** y **6.º grado (89)**, más 5.º (27), 2.º (3) y 3.º (3), y los proyectos con `purpose`/`central_product` cortados.
3. **Lote 3 (P3 — `23` exclusivos / `65` acumulados):** limpiar viñetas OCR, preguntas anidadas y créditos editoriales.
4. **Lote 4 (P4 — `1,392` exclusivos):** enriquecer progresivamente `activity_summary` (usando 3.º grado como estándar de referencia) y deduplicar `product_contribution`.

> **Nota operativa:** en **MULTIPLAN DIRECT V2.3**, `directContext` excluye de `prompt.libros` únicamente las actividades sin ningún campo pedagógico útil (y conserva el proyecto entero con referencia general si ninguna actividad sobrevive), sin descartar actividades con resumen de relleno que sí aportan preguntas, evidencia útil, materiales o aporte.
