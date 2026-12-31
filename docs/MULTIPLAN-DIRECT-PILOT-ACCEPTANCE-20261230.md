# Informe de aceptación técnica · MULTIPLAN DIRECT V2.3.2 (Piloto LAB)

- **Fecha:** 2026-12-30 (2026-12-31 UTC)
- **Destino exclusivo:** Supabase-LAB `uttzuegoegquowakyfoh` (producción `dvcrwzxznuqongutnifn` y puerto `3000` sin cambios)
- **Candidato instalado:** `6f58a70040486d4c0e1ca30a6d902d0dbc334850` (rama `codex/direct-v232-pilot`)
- **Respaldo previo en GitHub:** tag `respaldo/direct-lab-v2-3-2-012ee27` en `012ee27f0bcb9236b8e1d52f931aa70f3e861a1e`
- **Servidor LAB:** `http://127.0.0.1:62047` (`MULTIPLAN_DIRECT_LAB_V1`, `r5PersistentLabMode=true`, `r5WindowScoped=false`, HTTP `200`)
- **Generaciones reales ejecutadas:** **1 de 2** autorizadas (Docente A)

## 1. Instalación controlada verificada

### Conteos previos y posteriores en LAB
| Métrica | Antes | Después |
| --- | ---: | ---: |
| `public.plan_runs` (`direct_version IS NOT NULL`) | 7 | 8 |
| `public.plan_runs` con `final_output_snapshot` | 6 | 7 |
| `public.plan_runs` DIRECT en `GENERATING` | 1 (histórico) | 1 (sin cambio) |
| Esquema `multiplan_direct` | `false` | `true` |
| Filas en `multiplan_direct.dispatch` | — | 3 (`0` sin cerrar) |

### SQL de admisión autorizado
- Archivo aplicado verbatim en transacción única: `docs/sql/direct-pilot-admission-v1.proposed.sql` (`HTTP 201`).
- Verificación de privilegios y aislamiento:
  - `schema_exists = true`, `rls_enabled = true` en `multiplan_direct.dispatch`.
  - `anon` y `authenticated`: `USAGE` en esquema `false`, `EXECUTE` en las 3 RPC `false`.
  - `supabase_read_only_user`: ejecución directa rechazada con `42501`.
  - `service_role`: `EXECUTE` `true` en `multiplan_direct_reserve_v1`, `multiplan_direct_finish_v1` y `multiplan_direct_progress_v1` (sonda `NOT_DISPATCHED`).

### Edge Functions desplegadas en orden (`verify_jwt=true`)
| Función | Versión previa | Versión piloto | Estado | `verify_jwt` |
| --- | --- | --- | --- | --- |
| `persist-final-plan-snapshot-v1` | `v236` | `v237` | `ACTIVE` | `true` |
| `plan-project-blueprint-v1-shadow` | `v232` | `v233` | `ACTIVE` | `true` |
| `evaluate-pda-gemini-lab` | `v233` | `v234` | `ACTIVE` | `true` |
| `recommend-methodology-v1` | `v232` | `v233` | `ACTIVE` | `true` |

### Límites del piloto configurados (valores de secretos omitidos por seguridad)
1. Configurados **antes** de activar la compuerta:
   - `MULTIPLAN_DIRECT_MAX_TEACHER = 1`
   - `MULTIPLAN_DIRECT_MAX_GLOBAL = 2`
   - `MULTIPLAN_DIRECT_PERIOD_CALLS = 12` (bajado temporalmente a `1` para prueba de límite y restaurado a `12`)
   - `MULTIPLAN_DIRECT_PERIOD_TEACHER_CALLS = 6`
   - `MULTIPLAN_DIRECT_PERIOD_SECONDS = 600`
2. Activación posterior: `MULTIPLAN_DIRECT_PILOT_ENABLED = 1`.
3. Se verificó la presencia de `MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64` y las 6 variables del piloto.

## 2. Pruebas sin Gemini (offline, simulación y autenticación negativa)
- **Pruebas unitarias (`6f58a700`):** `tests/direct-lab.test.mjs`, `tests/persist-final-plan-snapshot-v1.test.mjs`, `tests/direct-historical.test.mjs` → **35 PASS, 0 FAIL, 3 SKIP** (históricos esperados).
- **Simulación de concurrencia/límites/firma (`sim-pilot-concurrency.mjs`):**
  - Ráfaga global de 10 solicitudes simultáneas (`max_global=2`): **2 admitidas, 8 rechazadas (`429 DIRECT_LIMIT_REACHED`)**.
  - Ráfaga por docente de 5 solicitudes simultáneas (`max_teacher=1`): **1 admitida, 4 rechazadas (`429 DIRECT_LIMIT_REACHED`)**.
  - 5 reservas concurrentes del mismo UUID: **1 admitida, 4 rechazadas (`409 DIRECT_DISPATCH_EXISTS`)**.
  - Límite por periodo (`6`): **6 admitidas, 1 rechazada (`429 DIRECT_LIMIT_REACHED`)**.
  - Reservas sin cerrar (`leaked_reservations`): **0**.
  - Firma HMAC `signDirectSnapshot`/`verifyDirectSnapshot`: **PASS** (alteración de snapshot, propietario o clave rechazada).
- **Rechazos sin JWT / JWT inválido en vivo (`HTTP 401`):**
  - Servidor local `62047`: `GET /api/history`, `GET /api/history/<uuid>`, `POST /api/v0125/unified-plan`, `POST /api/gemini-plan`, `POST /api/v0125/export/docx` → todos **401**.
  - 4 Edge Functions remotas sin `Authorization` → todas **401 (`UNAUTHORIZED_NO_AUTH_HEADER`)**.
  - `multiplan_direct.dispatch` permaneció en **0 filas** tras todas las pruebas negativas.

## 3. Aceptación en vivo — Docente A (1 generación integral)
- **Escenario:** escuela rural unitaria, 1 docente, 6 grados (`1.º`–`6.º`), 18 alumnos (`3` por grado), sin internet, 5 sesiones de 60 min. Problemática nueva: cuidado del agua y hábitos de higiene escolar.
- **`run_id`:** `10218c52-3793-4595-9df8-f2baa1a844b5`
- **Título generado:** *Guardianes del agua y la salud: Cuidando nuestros recursos y hábitos comunitarios*
- **PDA seleccionados (6):** `F3-DHC-1-018`, `F3-ENS-2-005`, `F4-DHC-3-027`, `F4-DHC-4-025`, `F5-SPC-5-025`, `F5-ENS-6-017` (con 1 LTG seleccionado por grado).
- **Metodología recomendada y aceptada:** Aprendizaje Servicio (`aprendizaje_servicio`, 95%, sin degradación).
- **Comportamiento multipestaña:** mientras `POST /api/gemini-plan` seguía en vuelo en la pestaña 1, la pestaña 2 mostró inmediatamente en *Mis planeaciones* el mismo UUID en estado `DIRECT_PENDING` con `recovery_available: true` y botón `Reanudar` (sin lanzar un segundo despacho). Al finalizar la pestaña 1, actualizar la pestaña 2 pasó el mismo UUID a `READY_FOR_TEACHER` (`Lista`).
- **Estado durable y procedencia en PostgreSQL LAB:**
  - `public.plan_runs.status = APROBADO`
  - `final_output_snapshot_meta.pedagogical_approval = false`
  - `final_output_snapshot_meta.completion_kind = DIRECT_PERSISTED_PENDING_TEACHER_REVIEW`
  - `final_output_snapshot_meta.hash_sha256 = 218f3b3fbc2070fb815cb4a3beb823fe3465a78bf51d8391aa5bd76d5088c0ef` (**verificado `match: true` recomputando SHA-256 canónico sobre `final_output_snapshot`**)
  - `direct_provenance`: `contract = DIRECT_SCHEMA_V3_2`, `context = a9b552011973e3da3a5941a1e80e1777bbf95edd80c11b623cf30902ace718f2`, `receipt = b76a1439175506ba451e2b02815bf402865df4052020b2e88129675d1be736cf`
  - Recibos inmutables en Storage (`multiplan-blueprint-shadow-evidence-v1`): `request.json`, `received.json`, `parsed.json`, `result.json` (4/4).
- **Word descargado desde la interfaz:** `POST /api/export/docx` (`HTTP 200`, `37,020` bytes, `word/document.xml` de `550,406` bytes, ZIP válido). Copia local en Descargas: `Planeacion_10218c52_V2_3_2_Pilot_UI.docx`.

### Telemetría real registrada en `multiplan_direct.dispatch`
| Etapa | `sequence` | Inicio (UTC) | Fin / Cierre (UTC) | HTTP | Entrada | Salida | Total tokens | Latencia UI |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `curriculum` (`evaluate-pda-gemini-lab` v234) | 0 | `05:34:44.463` | `05:34:59.304` | 200 | 8,261 | 6,566 | 14,827 | 14.998 s |
| `methodology` (`recommend-methodology-v1` v233) | 0 | `05:36:07.950` | `05:36:10.159` | 200 | 1,035 | 405 | 1,440 | 2.423 s |
| `authoring` (`plan-project-blueprint-v1-shadow` v233) | 0 | `05:36:32.381` | `05:37:01.099` / cierre `05:37:01.522` | 200 | 5,797 | 9,514 | 15,311 | 28.720 s |
| **Total** | — | — | **0 reservas abiertas** | **200** | **15,093** | **16,485** | **31,578** | **46.14 s** |

## 4. Aceptación en vivo — Docente B (aislamiento y límite de presupuesto, 0 llamadas a Gemini)
- **Aislamiento de historial en vivo (`GET /api/history`):** **PASS**. HTTP `200`, devuelve únicamente el registro propio del docente B (`753bb3ce-770a-44c8-b2b2-d8ddd6c1f434`) y no incluye `10218c52-3793-4595-9df8-f2baa1a844b5`.
- **Aplicación efectiva del límite de presupuesto en vivo (`MULTIPLAN_DIRECT_PERIOD_CALLS=1` temporal):** **PASS**.
  - Al pulsar *Buscar candidatos oficiales* (`POST /api/retrieve` → `evaluate-pda-gemini-lab`), la Edge Function respondió **`HTTP 429`** con el aviso visible **`DIRECT_LIMIT_REACHED`** y `0` reintentos.
  - Se restauró inmediatamente `MULTIPLAN_DIRECT_PERIOD_CALLS=12` (`HTTP 201`, secretos requeridos presentes).
  - Auditoría posterior de `multiplan_direct.dispatch`: **`total_rows = 3`**, **`teacher_b_rows = 0`**, **`unclosed_rows = 0`**, **`total_tokens_sum = 31578`**.
- **Alcance no ejecutado directamente desde el sandbox del navegador (limitación explícita):**
  - El subagente `webview_browser` no permite leer `localStorage`/tokens Bearer para disparar `fetch` arbitrarios con cuerpo personalizado desde la sesión del docente B. Por ello, los 5 rechazos cruzados directos por API (`GET /api/history/<idA>`, `POST /api/gemini-plan` resume sobre `<idA>`, `POST /api/export/docx`, `POST /api/v0125/export/docx` y `POST persist-final-plan-snapshot-v1` sobre `<idA>`) quedaron cubiertos por pruebas automatizadas (`persist-final-plan-snapshot-v1.test.mjs`, `direct-lab.test.mjs`), RLS y la inspección del código de `createDirectDocxResolver`, pero quedan pendientes de prueba HTTP autenticada con token real del docente B si se desea validación directa adicional.

## 5. Observaciones menores de interfaz detectadas (sin modificar código)
1. El botón de generación en la UI invoca `POST /api/gemini-plan` (alias compatible enrutado a `directRoute`) en lugar de `/api/v0125/unified-plan`.
2. La tarjeta *Validador final* muestra `"🟡 Planeación incompleta"` con advertencias vacías para planeaciones DIRECT (pensada para campos de R5), aunque el estado durable es `APROBADO` y el historial muestra `Lista`.
3. La tarjeta de exportación conserva el texto auxiliar `"Genera o abre una planeación para habilitar la descarga."` aunque el botón `"Descargar Word (.docx)"` funciona correctamente.
4. Tras reabrir una planeación desde *Mis planeaciones*, quedó visible un botón flotante `"Ver planeación"` en la esquina inferior izquierda.

## 6. Decisión sobre segunda generación real
No se ejecutó una segunda generación completa con el docente B para conservar cuota: la operación independiente, aislamiento de historial, control de concurrencia (simulado), protección de UUID duplicado, aplicación real de `429 DIRECT_LIMIT_REACHED`, firma y procedencia del snapshot, persistencia y exportación Word quedaron comprobados con **1 generación real**.
