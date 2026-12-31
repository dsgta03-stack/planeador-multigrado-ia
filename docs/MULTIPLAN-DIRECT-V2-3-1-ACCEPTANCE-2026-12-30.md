# Informe de Aceptación Real y Diagnóstico — MULTIPLAN DIRECT V2.3 / V2.3.1

- **Fecha:** 2026-12-30 (recuperación verificada 2026-12-31 UTC)
- **Run recuperado:** `d22b3459-6a56-46ea-bf0e-ef04ef7ce8c0`
- **Entorno:** Supabase LAB `uttzuegoegquowakyfoh` · Servidor persistente `http://127.0.0.1:62047`
- **Respaldos preservados:** `b77ecd7` (`respaldo/direct-lab-v2-2-b77ecd7`), `6eeaf06` (`respaldo/direct-lab-v2-3-6eeaf06`), `persist-final-plan-snapshot-v1` `v235` (`backup-persist-v235.json`).
- **Despliegue remoto acotado:** `persist-final-plan-snapshot-v1` **`v236`** (`ACTIVE`, `verify_jwt=true`). Sin cambios en producción (`dvcrwzxznuqongutnifn`), puerto `3000`, R5, catálogo v5, `evaluate-pda-gemini-lab` (`v233`) ni `recommend-methodology-v1` (`v232`).

---

## 1. Consumo real y tiempos de las tres etapas (escenario lectoescritura multigrado)

| Etapa | Función / Motor | Estado | Tokens entrada | Tokens salida | Total tokens | Latencia | Resultado |
|---|---|---|---:|---:|---:|---:|---|
| **1. Búsqueda de PDA** | `evaluate-pda-gemini-lab` (`v233`) | `200 STOP` | `5,851` | `8,847` | **`14,698`** | `23.88 s` | `120/120` evaluados (`100%` por grado 1.º–6.º), `0` omitidos |
| **2. Metodología** | `recommend-methodology-v1` (`v232`) | `200 STOP` | `1,018` | `430` | **`1,448`** | `5.70 s` | `degraded: false` · Aprendizaje basado en problemas (`abp`, `90%`) |
| **3. Autoría V2.3** | `DIRECT_SCHEMA_V3` (`6eeaf06`) | Proveedor `200 STOP` (recuperada con `0` llamadas adicionales) | `4,464` | `11,437` | **`15,901`** | `35.59 s` | Recuperada determinísticamente y persistida como `APROBADO` (`pedagogical_approval: false`) |
| **Total 3 etapas** | **3 llamadas efectivas (0 reintentos)** | — | `11,333` | `20,714` | **`32,047`** | **`65.17 s`** | — |

---

## 2. Causa del bloqueo inicial (`DIRECT_AUTONOMOUS_COVERAGE`) y recuperación con 0 llamadas a Gemini

- **Causa exacta:** en el contrato `DIRECT_SCHEMA_V3` (`6eeaf06`), Gemini sí asignó una misión autónoma completa al **100% de los 6 grados en las 5 sesiones** (`M1=[1,2]`, `M2=[3,4]`, `M3=[5,6]`), pero distribuyó cíclicamente el enum `cuando` (`mientras_esperan` / `antes_de_directa` / `despues_de_directa`) manteniendo el orden fijo `R1=[1,2]`, `R2=[3,4]`, `R3=[5,6]`.
- **Reconciliación determinista auditable (`2b9d43a`):**
  - Solo se activa cuando **todos** los grados sin atención directa tienen misión asignada, la asignación es inequívoca (`1` misión por grado descubierto), la narrativa de `consigna` e `inicio_y_continuidad` es no vacía y **no** existe una dependencia pedagógica explícita de atención docente previa (`hasExplicitPriorDirectDependency`).
  - Se registraron **`9` ajustes auditables** en `traceability.autonomous_adjustments` (`S1 M2` y `S2–S5 M2/M3`), **`5` observaciones transparentes** visibles en `Advertencias` y en el Word, y **se conservó íntegro el recibo original** en Supabase Storage (`request.json`, `received.json`, `parsed.json`, `result.json` con marcas de tiempo originales `2026-12-30T08:53:19–55Z`).
- **Recuperación en vivo (`Mis planeaciones → Reanudar`):**
  - **0 llamadas nuevas a Gemini.**
  - Estado previo: `REVISAR` / `DIRECT_RECOVERABLE` (`DIRECT_AUTONOMOUS_COVERAGE`).
  - Estado posterior: **`APROBADO`** / `READY_FOR_TEACHER`, `schema_version: FINAL-PLAN-SNAPSHOT-V1`, **`pedagogical_approval: false`**, `hash_sha256: bf5b8f5a044822172761e7fbbdf44af8411c976832e329ec8188741567c541ec`.
  - Historial de estado conservado en `r5_terminal_outcome_history[0].reason = DIRECT_AUTONOMOUS_COVERAGE` y `direct_recovery.recovered_from_status = REVISAR`.
  - **Reapertura y descarga Word:** verificadas directamente desde **Mis planeaciones** → **Ver planeación** → **Descargar Word (.docx)**.

---

## 3. Verificación técnica del Word recuperado (`d22b3459`)

- **Archivo en Descargas:** `Planeacion_d22b3459_V2_3_Lectoescritura_UI.docx`
- **Tamaño:** `40,892` bytes · **SHA-256:** `fc392c93c083cf7b959b57aee2993a5f2c7645f54d7d4d01350be5fb7da7d6ae`
- **Integridad ZIP/XML (`JSZip`, `checkCRC32: true`):**
  - Sesiones: **`5`** × **`60 min`** (exactos: `8 + 15 + 15 + 14 + 8 = 60 min`).
  - Fases humanizadas: `Presentemos`, `Recolectemos`, `Formulemos el problema`, `Organicemos la experiencia`, `Resultados y análisis`.
  - PDA oficiales en XML: **`6 / 6`** (`F3-LEN-1-015`, `F3-LEN-2-020`, `F4-LEN-3-028`, `F4-LEN-4-030`, `F5-LEN-5-022`, `F5-LEN-6-017`).
  - Libros LTG en XML: **`4 / 4`** (`24/24` referencias oficiales válidas, `0` omitidos).
  - Códigos internos `L#A#` filtrados: **`0`**.
  - Tablas: `64` (`adjacent_tables: false`, `rot_header_with_tblHeader: false`).
  - `Vista rápida de la sesión`, `Misiones de trabajo autónomo`, `(continúa)`, `Apoyo para rezago` y observaciones de reconciliación: **`true`**.
  - Registro individual en blanco: **`18` filas** (`3` alumnos por grado).
- **Interfaz visual (sin solapamientos):**
  - `#mpViewPlan` vs `#mpPreviewBadge`: **`13.6 px`** libres.
  - `#mpDocxFab` vs `#mpUserBadge`: **`12.8 px`** libres.

---

## 4. Evaluación pedagógica honesta de `d22b3459` (aplicabilidad por un solo docente)

### Fortalezas comprobadas
- **Ningún grado queda desatendido** en las 15 rotaciones (cobertura 100% de 1.º a 6.º visible en la matriz operativa).
- **Diferenciación coherente con el diagnóstico:** 1.º vocales y dictado al docente; 2.º relación grafía-sonido consonántico; 3.º–4.º ideas centrales y resumen; 5.º–6.º textos informativos/argumentativos con nexos causales (`porque`, `ya que`) y rúbrica diferenciada en 3 ciclos.
- **Misiones continuas y realizables con apoyo de rezago:** tarjetas ilustradas, bancos de palabras, esquemas guía y lectura en voz baja por turnos.

### Aspectos pedagógicos a mejorar (observaciones honestas)
1. **Apego estricto a recursos declarados:** en `S3 M1` menciona *«arena»* y en `S4 M3` *«cartulina base y pegar»*, materiales no incluidos en la lista docente (`Libros de texto, Pizarrón, Cuadernos, Lápices, Colores, Hojas`).
2. **Orden fijo de rotaciones:** mantuvo `R1=[1,2] → R2=[3,4] → R3=[5,6]` en las 5 sesiones en lugar de alternar quién recibe atención directa primero.
3. **Concentración de LTG en Sesión 5:** agrupó `8` referencias (`L1A5..L4A5` + `L1A6..L4A6`) en la última sesión.
4. **Autonomía de 1.º–2.º en `S2`/`S3`:** pide dibujar objetos por letra inicial (`M`/`P`) o trazar letras vistas; conviene enfatizar aún más consignas orales/visuales para alumnos que aún no reconocen vocales.

---

## 5. Simplificación implementada en **MULTIPLAN DIRECT V2.3.1**

Para eliminar la trampa cíclica de `cuando` sin crear nuevas cadenas de validación ni reparar con IA:
- **`DIRECT_SCHEMA_V3_1`** reemplaza el enum de 3 valores `cuando` por un solo booleano explícito: **`requiere_directa_previa: boolean`**:
  - `false` (por defecto): misión continua durante todos los bloques sin atención directa.
  - `true`: dependencia pedagógica real; solo se activa después de la primera atención directa del grado (nunca se omite ni se reconcilia silenciosamente si deja un hueco).
- **Retrocompatibilidad total:** `assembleDirect` conserva soporte completo para `V1`, `V2`, `V3` y `V3.1`.
- **Cinco orientaciones concisas en `directSystem` (no bloqueantes):** alternancia razonable de atención directa entre sesiones, uso estricto de recursos declarados/disponibles, selección LTG por pertinencia real (evitando acumular sobrantes en la última sesión), consignas autónomas viables para alumnado pre-lector/pre-escritor y uso responsable de `requiere_directa_previa`.
- **Mapa `PHASE_LABELS` ampliado:** `FORMULEMOS_PROBLEMA`, `ORGANICEMOS_EXPERIENCIA`, `VIVAMOS_EXPERIENCIA`, `RESULTADOS_ANALISIS`.
- **Pruebas offline V2.3.1:** **`52 PASS · 0 FAIL · 3 SKIP`** (incluye pruebas explícitas de `requiere_directa_previa: true` válida, bloqueada y combinada con `false`, además de unitaria, bidocente, tridocente, monogrado y grados no consecutivos).

---

## 6. Revisión offline de la búsqueda curricular (`108 / 120` PDA pertinentes)

Se recuperaron los **`120 / 120`** candidatos evaluados de `evaluate-pda-gemini-lab` (`v233`) desde la pestaña activa (**0 llamadas de red nuevas**).

### A. Distribución de puntuaciones (general y por grado)
| Ámbito | Alta (`80–100`) | Media (`60–79`) | Baja (`45–59`) | No pertinente (`0–44`) | Total |
|---|---:|---:|---:|---:|---:|
| **Total** | **27 (22.5%)** | **68 (56.7%)** | **13 (10.8%)** | **12 (10.0%)** | **120** |
| **1.º** | 2 | 9 | 5 | 4 | 20 |
| **2.º** | 5 | 8 | 6 | 1 | 20 |
| **3.º** | 2 | 17 | 0 | 1 | 20 |
| **4.º** | 3 | 15 | 0 | 2 | 20 |
| **5.º** | 5 | 11 | 2 | 2 | 20 |
| **6.º** | 10 | 8 | 0 | 2 | 20 |

**Histograma exacto:** `90`: 2 · `85`: 13 · `80`: 12 · `75`: 27 · `70`: 25 · `65`: 14 · `60`: 2 · `55`: 3 · `50`: 3 · `45`: 7 · `40`: 7 · `35`: 2 · `30`: 3.

### B. Distribución por campo formativo
| Campo formativo | Alta | Media | Baja | No pertinente | Total |
|---|---:|---:|---:|---:|---:|
| **Lenguajes** | 27 | 68 | 13 | 6 | **114 (95.0%)** |
| **Saberes y Pensamiento Científico** | 0 | 0 | 0 | 2 | **2** |
| **Ética, Naturaleza y Sociedades** | 0 | 0 | 0 | 4 | **4** |
| **De lo Humano y lo Comunitario** | 0 | 0 | 0 | 0 | **0** |

### C. Ejemplos representativos por nivel
- **Alta (`80–100`):** `F3-LEN-2-020` (2.º, `90%`, relación sonido-letra), `F3-LEN-1-015` (1.º, `85%`, escritura colectiva por dictado), `F3-LEN-1-040` (1.º, `80%`, texto para destinatario externo).
- **Media (`60–79`):** `F3-LEN-1-003` (1.º, `75%`, direccionalidad de lectura), `F3-LEN-1-016` (1.º, `75%`, palabras repetidas), `F3-LEN-1-025` (1.º, `75%`, signos que acompañan letras).
- **Baja (`45–59`):** `F3-LEN-1-039` (1.º, `50%`, portadores de texto en familia), `F3-LEN-1-046` (1.º, `50%`, diversidad lingüística), `F3-LEN-1-036` (1.º, `45%`, necesidades comunitarias mediante observación).
- **No pertinente (`0–44`):** `F3-LEN-1-029` (1.º, `40%`, instructivos), `F3-LEN-1-047` (1.º, `40%`, testimonios familiares), `F3-SPC-1-032` (1.º, `35%`, tangram y figuras geométricas).

### D. Diagnóstico: amplitud del tema vs. discriminación del evaluador
1. **Efecto real de la amplitud del escenario (parcialmente justificado):** al describir simultáneamente **seis necesidades de lectoescritura distintas** (vocales, consolidación alfabética, fluidez, ideas principales, inferencia y argumentación), el prefiltro léxico trajo **`114/120` (95%) candidatos del campo `Lenguajes`**. Es razonable que muchos PDA de Lenguajes tengan vínculo temático real y que los 6 PDA de SPC/ENS hayan quedado descartados (`30–40%`).
2. **Insuficiente discriminación para recomendar (oportunidad futura clara):** el evaluador concentra **`66` candidatos (55%) en una franja estrecha (`65–75`)** y marca **`recommended: true` con un umbral demasiado bajo (`p >= 45`)**, mezclando los **`27` PDA verdaderamente prioritarios (`80–90%`)** con `68` medios y **`13` bajos (`45–55%`, como `F3-LEN-1-036` de observación de necesidades o `F3-LEN-1-046` de diversidad lingüística)**.
3. **Acción sugerida para una fase futura (NO ejecutada hoy):** mantener intacto `evaluate-pda-gemini-lab` (`v233`) hasta probarlo en un escenario no-Lenguajes (p. ej. Matemáticas/Ciencias), y después evaluar si conviene **elevar el umbral visual de «Recomendado»** (p. ej., `>= 75` o `top K` por grado) en vez de modificar el puntaje del modelo.

---

## 7. Archivos entregados en Descargas

1. `C:\Users\Sanchez O\Downloads\Muestra_MULTIPLAN_V2_3_Lectoescritura_Multigrado.docx` (muestra offline V2.3)
2. `C:\Users\Sanchez O\Downloads\Planeacion_d22b3459_V2_3_Lectoescritura_UI.docx` (Word real recuperado desde la interfaz)
3. `C:\Users\Sanchez O\Downloads\Informe_Aceptacion_V2_3_Lectoescritura_d22b3459.md` (este informe)
