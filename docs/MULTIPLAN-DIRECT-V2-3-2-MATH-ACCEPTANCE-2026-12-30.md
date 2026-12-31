# Informe de Aceptación Real — MULTIPLAN DIRECT V2.3.2 (`1a83bea`) · Escenario Matemáticas

- **Fecha:** 2026-12-30 (verificado 2026-12-31 UTC)
- **Run generado (1 sola llamada, 0 reintentos, 0 reconciliaciones):** **`ea092f13-8f37-413b-8137-5a00e5a657e6`**
- **Título:** *Exploradores de la Medida: Del Espacio Escolar a la Solución Comunitaria*
- **Entorno:** Supabase LAB `uttzuegoegquowakyfoh` · Servidor persistente `http://127.0.0.1:62047` (`1a83bea`)
- **Respaldos intactos:** `b77ecd7`, `6eeaf06`, `a6dc19b` (`respaldo/direct-lab-v2-3-1-a6dc19b`), `d22b3459` y todos sus recibos originales, producción (`dvcrwzxznuqongutnifn`), puerto `3000`, R5, catálogo v5, `evaluate-pda-gemini-lab` (`v233`), `recommend-methodology-v1` (`v232`) y `persist-final-plan-snapshot-v1` (`v236`).

---

## 1. Aclaración verificada de tiempos en `d22b3459` (sin modificar la planeación histórica)

Se comprobó en modo de solo lectura la correspondencia entre presupuesto, snapshot y Word de `d22b3459`:
- `buildSessionTimeBudget(60, [1,2,3,4,5,6], 1)` → **`8 + 14 + 14 + 14 + 10 = 60 min`**.
- `allocateSessionTimeBudget(60, 3)` → **`8 + 14 + 14 + 14 + 10 = 60 min`**.
- Snapshot persistido (`d22b3459`) `schedule_matrix` e `Inicio/Cierre` → **`8 + 14 + 14 + 14 + 10 = 60 min`**.
- Word descargado (`Planeacion_d22b3459_V2_3_Lectoescritura_UI.docx`) → **`8 + 14 + 14 + 14 + 10 = 60 min`**.
- **Conclusión:** presupuesto, snapshot y Word siempre coincidieron al 100%; la mención *`8+15+15+14+8`* en el informe anterior fue únicamente una errata de redacción.

---

## 2. Consumo real y tiempos de las tres etapas (Matemáticas vs. Lectoescritura vs. R5)

| Etapa | Función / Motor | Estado | Entrada | Salida | Total tokens | Latencia | Resultado |
|---|---|---|---:|---:|---:|---:|---|
| **1. Búsqueda de PDA** | `evaluate-pda-gemini-lab` (`v233`) | `200 STOP` | `8,450` | `3,055` | **`11,505`** | **`5.19 s`** | **`120/120` evaluados**, **`16` pertinentes / `104` no pertinentes** |
| **2. Metodología** | `recommend-methodology-v1` (`v232`) | `200 STOP` | `1,060` | `337` | **`1,397`** | **`1.27 s`** | `degraded: false` · **STEAM (`95%`)** |
| **3. Autoría V2.3.2** | `DIRECT_SCHEMA_V3_2` (`1a83bea`) | `200 STOP` (a la primera) | `2,038` | `8,479` | **`10,517`** | **`20.46 s`** | `0` reintentos, `0` reconciliaciones, `0` observaciones |
| **TOTAL `ea092f13`** | **3 llamadas efectivas** | **`APROBADO`** | **`11,548`** | **`11,871`** | **`23,419`** | **`26.91 s`** | **`-91.9%` tokens y `-94.8%` tiempo vs. R5 (`290,218` / `8m 34s`)** |

**Comparación con escenarios previos:**
- **R5 (residuos):** `290,218` tokens · `18` llamadas · `8 min 34 s`
- **DIRECT V2.3 (`d22b3459`, lectoescritura):** `32,047` tokens · `3` llamadas · `65.17 s` (PDA `108/120`)
- **DIRECT V2.3.2 (`ea092f13`, matemáticas):** **`23,419` tokens · `3` llamadas · `26.91 s`** (PDA **`16/120`**)

---

## 3. Verificación de discriminación de la búsqueda curricular (`v233`)

Comparar ambos escenarios demuestra con datos reales que `evaluate-pda-gemini-lab` (`v233`) **sí discrimina con precisión** cuando la problemática es focalizada:

| Grado | Pertinentes en Lectoescritura (amplia) | Pertinentes en Matemáticas (focalizada) | PDA seleccionado en Matemáticas (`ea092f13`) | Puntaje |
|---|---:|---:|---|---:|
| **1.º** | 16 / 20 | **1 / 20** | `F3-SPC-1-026` (*Estudio de los números.*) | `45%` |
| **2.º** | 19 / 20 | **3 / 20** | `F3-SPC-2-037` (*Medición de longitud, masa y capacidad.*) | `95%` |
| **3.º** | 19 / 20 | **3 / 20** | `F4-SPC-3-045` (*Medición de longitud, masa y capacidad.*) | `100%` |
| **4.º** | 18 / 20 | **2 / 20** | `F4-SPC-4-047` (*Cálculo de perímetro y área.*) | `95%` |
| **5.º** | 18 / 20 | **5 / 20** | `F5-SPC-5-060` (*Perímetro, área y noción de volumen.*) | `95%` |
| **6.º** | 18 / 20 | **2 / 20** | `F5-SPC-6-061` (*Perímetro, área y noción de volumen.*) | `95%` |
| **Total** | **108 / 120** (`90.0%`) | **16 / 120** (`13.3%`) | **6 / 6 de `Saberes y Pensamiento Científico`** | — |

---

## 4. Verificación técnica y de persistencia (`ea092f13`)

- **PostgreSQL LAB:** `status = APROBADO`, `completion_kind = DIRECT_PERSISTED_PENDING_TEACHER_REVIEW`, **`pedagogical_approval = false`**, `schema_version = FINAL-PLAN-SNAPSHOT-V1`, `hash_sha256 = 2418bdcf71885225521e62d76cabf3f603b461d60d30caf14b181936b9fb74ea`, `STORAGE_OBJECTS = 4`.
- **Contrato:** `DIRECT_SCHEMA_V3_2` · `teacher_count = 1` · `autonomous_adjustments = none` · `timing_adjustments = none` · `observations = []`.
- **Historial y reapertura:** confirmado en **Mis planeaciones** como `Lista` → `Ver planeación` → recarga íntegra (`HTTP 200`).
- **Word descargado desde la interfaz:** `Planeacion_ea092f13_V2_3_2_Matematicas_UI.docx` (`34,561` bytes, SHA-256 `b0a288c1c43ed2a40f4df242f4e55dd470718779d19f993565c9dffdb0db1309`).
  - `tables = 54`, `leaked_codes = 0`, `adjacent_tables = false`, `rot_header_with_tblHeader = false`.
  - `has_vista_rapida = true`, `has_misiones = true`, **`has_horario_multiplan = true`**, `has_apoyo_rezago = true`.
  - `sessions_count = 5`, `has_60_min = true` (**`8 + 14 + 14 + 14 + 10 = 60 min`** en todas las sesiones).
  - `pdas_in_xml = 6 / 6`, `student_rows = 18` (`3` por grado), `mentions_regla_or_cinta = true`.

---

## 5. Evaluación pedagógica honesta (`ea092f13`)

### Logros comprobados
1. **Cero contradicciones temporales:** `DIRECT_SCHEMA_V3_2` eliminó `inicio_y_continuidad` de la salida de Gemini y dejó `Horario y continuidad (MULTIPLAN)` como **fuente única** sincronizada con la matriz operativa y los minutos exactos.
2. **Alternancia real de turnos entre sesiones:**
   - S1: `R1=[1,2] → R2=[3,4] → R3=[5,6]`
   - S2: `R1=[3,4] → R2=[5,6] → R3=[1,2]`
   - S3: `R1=[5,6] → R2=[1,2] → R3=[3,4]`
   - S4: `R1=[1,2] → R2=[3,4] → R3=[5,6]`
   - S5: `R1=[3,4] → R2=[5,6] → R3=[1,2]`
3. **Progresión matemática diferenciada y real (no impuso el mismo concepto a los 6 grados):**
   - **1.º:** conteo y representación de colecciones pequeñas (hasta 10 elementos).
   - **2.º:** medición de longitudes con unidades arbitrarias (palitos/gomas).
   - **3.º:** medición con **regla y cinta métrica** (cm y m).
   - **4.º:** distinción entre contorno (perímetro) y superficie (área) en cuadrícula.
   - **5.º:** polígonos distintos con igual área y distinto perímetro.
   - **6.º:** perímetro y área de figuras compuestas (triángulos y cuadriláteros).
4. **Rúbrica diferenciada por ciclo:** `1.º–2.º`, `3.º–4.º` y `5.º–6.º`.
5. **Generalización demostrada:** funcionó en el primer intento tanto en **Lenguajes (ABP)** como en **Matemáticas (STEAM)** con **100% de cobertura autónoma**.

### Oportunidades de mejora honestas (NO bloqueantes)
1. **Profundidad de las misiones autónomas comunes (`S3` y `S5`):** en `S3 M1` (*«pasa en limpio y decora»*) y `S5 M1` (*«mensaje de agradecimiento»*) la carga matemática autónoma es baja para `28` minutos sin docente directo.
2. **Recursos adicionales menores en `S2`:** mencionó *cuerdas, tiza* y *hojas cuadriculadas* (el docente declaró *reglas, cinta métrica, hojas, cuadernos, pizarrón, lápices, libros de texto*).
3. **Cobertura LTG de SPC en catálogo v5:** ninguno de los 6 PDA matemáticos seleccionados presentó LTG vinculados en la interfaz (`Sin libros seleccionados.`); conviene verificar los vínculos `project_pda` de Matemáticas/SPC durante la futura curaduría del catálogo v5.
4. **Micro-ajuste de texto en `buildMissionScheduleText`:** cuando una única misión cubre `[1..6]` en 3 rotaciones de `14` min, la leyenda dice `(42 min continuos)` (duración total de la misión en el salón); conviene precisar en una mejora menor que cada subgrupo realiza **`28 min` autónomos** (2 de las 3 rotaciones).

---

## 6. Archivos entregados en Descargas

1. `C:\Users\Sanchez O\Downloads\Planeacion_ea092f13_V2_3_2_Matematicas_UI.docx` (`34,561` bytes)
2. `C:\Users\Sanchez O\Downloads\Informe_Aceptacion_V2_3_2_Matematicas_ea092f13.md` (este informe)
3. *(Conservados del ciclo anterior: `Muestra_MULTIPLAN_V2_3_Lectoescritura_Multigrado.docx`, `Planeacion_d22b3459_V2_3_Lectoescritura_UI.docx`, `Informe_Aceptacion_V2_3_Lectoescritura_d22b3459.md`.)*
