# MULTIPLAN R5 — Dossier de Respaldo y Entrega para Integración con Codex

- **Fecha:** 2026-12-12 (hora de Ciudad de México)
- **Responsable de este respaldo:** Antigravity (línea R5 LAB)
- **Responsable único de la integración:** Codex (tercera rama y worktree independientes)
- **Estado de la línea R5:** Congelada y protegida tras entrega; sin fusiones unilaterales, sin modificaciones a producción (`dvcrwzxznuqongutnifn`), sin ventanas abiertas y sin consumo adicional de Gemini.

---

## 1. Protección del estado actual y estado seguro verificado

Comprobado en solo lectura antes de emitir este respaldo:

- **Supabase-LAB (`uttzuegoegquowakyfoh`) — `Invoke-R5ManagementWindow.ps1 -InspectExistingState`:**
  - `R5_EXISTING_STATE_TARGET=uttzuegoegquowakyfoh`
  - `R5_BASELINE_STATE=NO_BASELINE` (sin diario DPAPI pendiente)
  - `R5_INITIALIZER_WINDOW_STATE=ABSENT`
  - `R5_CHECKPOINT_WINDOW_STATE=ABSENT`
  - `R5_TEST_WINDOW_STATE=ABSENT`
  - **5/5 compuertas en `PRESENT_CLOSED`:**
    1. `MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED`
    2. `MULTIPLAN_R5_LAB_INITIALIZER_RELEASE`
    3. `MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED`
    4. `MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED`
    5. `MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED`
- **Servidor LAB local (`127.0.0.1:62047`):** detenido (`R5_LAB_SERVER=ALREADY_STOPPED`). Puerto `3000` intacto.
- **PostgreSQL LAB:** `0` leases activos (`lease_active=false` en los 9 intentos). Los 9 `plan_runs`, contextos canónicos, intentos, checkpoints y operaciones se conservan íntegros y sin borrados.
- **Producción (`dvcrwzxznuqongutnifn`) y MULTIPLAN original:** intactos y sin cambios.

---

## 2. Referencia local, exacta y reproducible del respaldo

- **Repositorio Git compartido:** `C:\Users\Sanchez O\multiplan-session-r2\git-recovery-shadow`
- **Worktree de trabajo R5:** `C:\Users\Sanchez O\multiplan-consolidation-r1-test`
- **Rama base del worktree:** `codex/r5-lab-auth-isolation-20261202`
- **Commit base (`HEAD` intacto del worktree):** `45b8bd45653af0cbae7d6c4858ce4249dbc38625` (`Record LAB R5 acceptance session blocker`)
- **Rama candidata de Codex (referencia de comparación en solo lectura, sin modificar):** `codex/multiplan-reliability-20261212` (`dfe1ff8b543720f04e1172afa0564604f232eba6`)
- **Merge-base entre ambas líneas:** `45b8bd45653af0cbae7d6c4858ce4249dbc38625`
- **Rama local inmutable de respaldo Git (fuente recomendada para Codex):** `respaldo/multiplan-r5-antigravity-2026-12-12`
- **Tag anotado inmutable de respaldo Git:** `respaldo-r5-antigravity-2026-12-12`
- **Paquete local complementario (SHA exacto del commit/árbol, manifiesto SHA-256 de todos los archivos, parches unificados y evidencia forense sanitizada):** `artifacts/r5-antigravity-handoff-20261212/`
  - `manifest.json` — incluye `backup_commit_sha`, `backup_tree_sha`, `localReviewCodeVersion`, hashes de los 63 módulos `shadow/` y SHA-256 de los 164 archivos del delta (163 previos + este dossier).
  - `git-diff-from-45b8bd4.patch` — parche unificado completo de todos los archivos trackeados modificados desde `45b8bd4`.
  - `git-diff-antigravity-since-dec9.patch` — parche acotado a los archivos trackeados modificados específicamente por Antigravity desde el respaldo pre-Antigravity del 2026-12-09.
  - `overlaps-with-codex-reliability.json` — clasificación exacta de los 14 archivos fuente y 11 pruebas que cruzan con `codex/multiplan-reliability-20261212`.
  - `r5-lab-forensic-9-runs-2026-12-12.json` — instantánea sanitizada (sin secretos) de los 9 runs en PostgreSQL LAB.

> **Nota técnica de construcción del respaldo Git:** el commit de `respaldo/multiplan-r5-antigravity-2026-12-12` se construyó con `GIT_INDEX_FILE` temporal y `-c core.autocrlf=false` (`git write-tree` + `git commit-tree`), capturando **el 100 % de los archivos modificados y no rastreados (sin secretos, sin `.dpapi`, sin `.env`, sin `artifacts/`)** con sus bytes exactos (conservando LF en `shadow/`), sin mover `HEAD` de `codex/r5-lab-auth-isolation-20261202` ni tocar ningún otro worktree o rama.

---

## 3. Inventario de modificaciones y preservación de trabajo previo

### Resumen cuantitativo del delta respecto a `45b8bd4`

- **Archivos trackeados modificados:** 58
- **Archivos nuevos no trackeados de proyecto:** 105 (+1: este dossier = 106 en el respaldo Git)
- **Delta total respecto a `45b8bd4`:** 163 archivos de código/pruebas/docs/scripts (+1 este dossier)
  - **124 archivos** corresponden al estado previo no confirmado de Codex anterior al 2026-12-09 (`artifacts/r5-backup-before-antigravity-20261209/files/`), **preservados byte a byte sin alteración**.
  - **39 archivos** fueron modificados o creados por Antigravity (2026-12-09 a 2026-12-12).

### 3.1. Cambios de infraestructura R5 (INDISPENSABLES para conservar en la integración)

| Archivo | Tipo | Propósito técnico indispensable |
|---|---|---|
| `supabase/functions/_shared/supabase-root-ca-2021.mjs` | Nuevo | CA pública raíz de Supabase para TLS estricto (`rejectUnauthorized: true`, `servername`, `TLSv1.2+`) hacia el pooler `aws-1-us-east-1.pooler.supabase.com:5432` (resuelve HTTP 503 `SELF_SIGNED_CERT_IN_CHAIN`). |
| `supabase/functions/_shared/r5-coordinator-auth.mjs` | Modificado | Acepta la ruta pública `/functions/v1/...` y la ruta corta del runtime Edge en `verifyR5ShadowCoordinatorRequest` manteniendo HMAC-SHA256, vigencia, audiencia y cuerpo firmado. |
| `supabase/functions/multiplan-stage7-worker-canonical-r5-lab/{index.ts,manifest.json,v18-primitives.mjs,vendor/worker-core.mjs}` | Modificado | Desplegado en LAB **v88** (`ACTIVE`, `verify_jwt=true`). TLS con CA de Supabase, traducción correcta de SQLSTATE `42501`/`P0001`, y `read_bundle` -> HTTP `404 RECOVERY_ATTEMPT_NOT_FOUND` cuando aún no existe contexto/intento tras validar propietario vivo. |
| `supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/{index.ts,manifest.json,v18-primitives.mjs,checkpoint-core.mjs}` | Modificado | Desplegado en LAB **v72** (`ACTIVE`, `verify_jwt=true`). TLS con CA de Supabase, casts `::integer`, columnas `can_put`/`can_read_context`/`can_read_bundle` y manejo de SQLSTATE `42501`/`P0001`. |
| `supabase/functions/plan-project-blueprint-v1-shadow/handler.mjs` | Modificado | Desplegado en LAB **v130** (`ACTIVE`, `verify_jwt=true`). Reintento acotado dentro del mismo `request_id` únicamente ante errores explícitos pre-inferencia de Gemini (`503 UNAVAILABLE` y `429 RESOURCE_EXHAUSTED` con cero candidatos); nunca reintenta `500`/`502`/`504`, errores de red ni respuestas con candidatos. |
| `docs/sql/r5-read-canonical-context-uninitialized-fix.proposed.sql` | Nuevo | SQL aplicado en LAB mediante migración PG17 con rol puente efímero `r5_read_canonical_context_uninitialized_bridge_fix`: `multiplan_recovery_isolated.read_canonical_context` retorna `null` solo para el propietario vivo cuando aún no existen `run_bindings`, conservando propietario, `SECURITY DEFINER`, `search_path`, ACL y rechazo `42501` entre docentes. Rollback guardado en `artifacts/r5-lab-edge-tls-and-pg-candidate-20261209/rollback-read-canonical-context-before-20261209.sql`. |
| `lib/consolidation-r1/r5-checkpoint-postgres-transport.mjs` | Modificado | Acepta `session_user === 'multiplan_stage7_checkpoint_login'` (pooler sin sufijo de tenant), desempaqueta `row.json_build_object.lab_result`, `connect_timeout: 20`, `idle_timeout: 30` y mapeo completo de códigos `P0001`. |
| `lib/consolidation-r1/r5-initialization-runtime.mjs` | Modificado | `leaseSeconds: 90`, `acquireWaitMs: 10000`, `readDurableResult` con soporte `sessiongraph-*` y reconciliación criptográfica de `part: 'request'` para familias sin `output.input_hash`, diagnóstico seguro `R5_RESUME_DIAGNOSTIC`, y detección de etapas `COMPLETED/INCOMPLETE` como `INTEGRITY_BLOCKED` en `readRecoverySummary`. |
| `lib/consolidation-r1/server.mjs` | Modificado | `server.requestTimeout = 900_000` (evita corte a 300 s en Node durante ejecuciones multi-etapa) y soporte simétrico opcional de `readRecoverySummary` inyectable en `createConsolidatedServer`. |
| `lib/v0124/certified-runtime.mjs` | Modificado (**cruce**) | Enlace de `blueprintOptions` dentro de `drivers.blueprintRunner` (conserva `execution_options_hash`), transporte split-critical autenticado por JWT/HMAC, limpieza de `input_hash` reconciliado antes de `compileAuthoring`, preservación del ciclo de 4 focos `REVIEW` y `blueprintEvidenceStore`, y relanzamiento de `PROVIDER_UNAVAILABLE` para que un `503` no selle la etapa como `COMPLETED/INCOMPLETE`. |
| `lib/v0124/history-fidelity.mjs` | Modificado | Timeouts de persistencia/readback de snapshot ajustados a `25 s` / `20 s`. |
| `lib/consolidation-r1/ui/{history-ui.mjs,result-guard-ui.mjs,v084c-ui.mjs}` | Modificado (`history-ui.mjs` **cruce**) | Distinción clara en UI entre pausa controlada `R5_ACCEPTANCE_CHECKPOINT_PAUSED`, `R5_RECOVERY_PENDING_EVIDENCE`, `R5_RECOVERY_LEASE_BUSY`, `LAB_EVIDENCE_BLOCKED` y errores reales; asignación síncrona de `state.canonicalPlanHash` al abrir una planeación del historial. |
| `scripts/stage7-r5/start-lab-isolated.ps1` | Modificado | Activa `MULTIPLAN_CERTIFIED_R2_ENABLED=1` y `MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED=1` únicamente bajo `-EnableR5ForAuthorizedLabTest`. |
| `scripts/stage7-r5/Invoke-R5ManagementWindow.ps1` | Modificado (untracked) | Línea base `R5ApprovedCanonicalVersion` sincronizada a `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f` (requerirá recalcularse tras integración de Codex). |
| `tests/r5-isolated-e2e-simulated-provider.test.mjs` | Nuevo | Prueba integral aislada de 11 puntos de infraestructura R5 con proveedor simulado (cero bypass de validadores). |
| `tests/{r5-initialization-runtime.test.mjs,r5-normal-resume-route.test.mjs,stage7-r5-candidates.test.mjs,stage7-r5-coordinator-auth.test.mjs,stage7-r5-dynamic-worker-http.test.mjs,stage7-r5-shadow-security.test.mjs}` | Modificado (`r5-normal-resume-route.test.mjs` **cruce**) | Cobertura unitaria/integración de TLS, rutas cortas, reconciliación de `PROJECT_BLUEPRINT`, `PROVIDER_UNAVAILABLE`, reintento pre-inferencia 503/429 y ciclo HTTP completo hasta DOCX. |

### 3.2. Cambios de validadores, prompts y esquemas respaldados (BPS-004, BPS-005, BPD-019, citas, anclas, puntuación y overflow FSA)

Todos estos archivos se conservan íntegramente en el respaldo Git `respaldo/multiplan-r5-antigravity-2026-12-12` y en el parche `artifacts/r5-antigravity-handoff-20261212/git-diff-antigravity-since-dec9.patch`:

- **`shadow/project-blueprint-v1/semantic-evidence.mjs`** (*cruce con Codex*): transición de `PDA_COMPONENT_OFFSETS_V1` (donde Gemini fallaba índices UTF-16) a verificación determinista por citas literales (`official_span`, `anchor_quote`, `contribution_quote`, `operation_quote`, `evidence_quote`), normalización de diacríticos en español (`foldSpanish`), flexibilidad de flexión verbal/nominalización únicamente en el primer token verbal del ancla (`sameSpanishVerbForm`) y preservación de cobertura carácter por carácter del texto oficial del PDA sin debilitar el gate local.
- **`shadow/project-blueprint-v1/provider-schema.mjs`** y **`shadow/project-blueprint-v1/provider.mjs`** (*cruces con Codex*):
  - **Corrección crítica de contrato con Gemini (CONSERVAR EN INTEGRACIÓN):** eliminación del `operation_quote.enum` largo en `REVIEW STAGES` que disparó HTTP `400 INVALID_ARGUMENT` (*too many states for serving*) en el run `4db319da`, manteniendo la validación literal local estricta en código.
  - Esquema PDA con `component_checks` y `SHADOW_OPERATION_CONTRACT_VERSION`.
- **`shadow/pipeline-v1/session-provider-split-critical.mjs`** (*cruce con Codex*):
  - **Corrección preventiva crítica (CONSERVAR EN INTEGRACIÓN):** límite `MAX_FUNCTIONAL_QUOTE_ENUM_CHARS = 400` para evitar el mismo HTTP `400` de exceso de estados FSA de Gemini en `FUNCTIONAL` cuando las citas de acción/evidencia son extensas.
- **`shadow/project-blueprint-v1/authoring-proposal.mjs`** y **`shadow/project-blueprint-v1/grade-contribution-contract.mjs`** (*cruces con Codex*): endurecimiento de instrucciones de autoría para incluir anclajes curriculares literales en `project_contribution`, `expected_evidence` y `student_operation`. Nota: en el run `1f00a08f`, `BPD-019 ACTION_QUOTE_NOT_LITERAL` siguió rechazando erratas de copia de 1 carácter del LLM (`"trabalho"`, `"in"`), confirmando que la solución estructural corresponde a la línea de simplificación y autorreparación de Codex.
- **`shadow/project-blueprint-v1/tests/{semantic-evidence.test.mjs,operation-contract-compatibility.test.mjs,provider-pda-review-schema.test.mjs}`** (*cruces con Codex*): pruebas unitarias de los contratos anteriores (24/24 PASS en `semantic-evidence.test.mjs`).

---

## 4. Estado real de R5 — Qué está comprobado vs pendiente

| Capacidad | Offline / Unitaria | Proveedor simulado E2E | Gemini real en LAB (`uttzuegoegquowakyfoh`) | Estado real |
|---|---|---|---|---|
| Inicialización `plan_runs` (`NEW` HTTP 201) + RLS | **PASS** | **PASS** | **COMPROBADO** (9 runs reales) | **Comprobado en LAB** |
| Contexto canónico inmutable + worker/harness TLS+HMAC+JWT | **PASS** | **PASS** | **COMPROBADO** (8/9 runs) | **Comprobado en LAB** |
| Checkpoint durable en PostgreSQL (`multiplan_recovery_isolated`) | **PASS** | **PASS** | **COMPROBADO** (hasta rev 42 en `fa2d309a`, `175def5a`, `48283d81`) | **Comprobado en LAB** |
| Pausa controlada tras Etapa 1 (`R5_ACCEPTANCE_CHECKPOINT_PAUSED`) | **PASS** | **PASS** | **COMPROBADO** | **Comprobado en LAB** |
| Recuperación con mismo `run_id` desde *Mis planeaciones* | **PASS** | **PASS** | **COMPROBADO** (en los 8 runs que superaron Etapa 1) | **Comprobado en LAB** |
| Reutilización de Etapa 1 confirmada sin reenvío a Gemini | **PASS** | **PASS** | **COMPROBADO** (`PROJECT_COMPOSITION=1` tras `RESUME`) | **Comprobado en LAB** |
| Reconciliación durable de operaciones (ej. tras `STALE_RECOVERY_LEASE`) | **PASS** | **PASS** | **COMPROBADO** (reconciliación real en 4 ms en `5b9eb714`) | **Comprobado en LAB** |
| Continuación hasta `SESSION_AUTHORING` -> `SESSION_CRITICAL_REVIEW` -> `READY_FOR_TEACHER` | **PASS** | **PASS** (rev 5 -> 36, todos los gates reales activos) | **PENDIENTE** (bloqueado por rechazos pedagógicos de Etapa 2 `BPS-004`/`005`/`BPD-019` con Gemini real) | **Solo simulado; pendiente en LAB real** |
| Persistencia de snapshot final `FINAL-PLAN-SNAPSHOT-V1` | **PASS** (36/36) | **PASS** (1 escritura, hash verificado) | **PENDIENTE** (Edge `persist-final-plan-snapshot-v1` v99 verificada `ACTIVE`, `verify_jwt=true`, sin snapshot real aún por bloqueo en Etapa 2) | **Solo simulado; pendiente en LAB real** |
| Historial *Mis planeaciones* (`R5_INCOMPLETE` -> `READY_FOR_TEACHER`) | **PASS** | **PASS** | **PARCIAL** (`R5_INCOMPLETE` + botón `Reanudar` comprobado en LAB; `READY_FOR_TEACHER` desde R5 pendiente) | **Parcial en LAB; completo simulado** |
| Descarga Word (`.docx`) válida de planeación generada por R5 | **PASS** | **PASS** (18,467 B OOXML ZIP + `word/document.xml` verificados) | **PENDIENTE** (depende de completar Etapa 2–5 en LAB) | **Solo simulado; pendiente en LAB real** |
| Ausencia de duplicaciones (re-resume idempotente) | **PASS** | **PASS** (0 llamadas, 0 escrituras extra) | **PARCIAL** (comprobado en inicialización/Etapa 1; pendiente en run finalizado) | **Completo simulado; parcial en LAB** |
| Aislamiento por usuario (Docente B bloqueado) | **PASS** | **PASS** (0 listado, 404 detalle, 404 resume) | **COMPROBADO** (RLS + `42501` en `read_canonical_context` + JWT/HMAC) | **Comprobado** |

### Clasificación forense de los 9 runs y todos los `R5_RECOVERY_BLOCKED` observados en LAB

**Ninguno de los 9 runs falló por un defecto real de recuperación R5** tras las correcciones de infraestructura:

| # | `run_id` | `attempt_id` | Rev | Fence | `cp` / `ops` | `code_ver` (prefijo) | Categoría | Evidencia exacta |
|---|---|---|---|---|---|---|---|---|
| 1 | `5b9eb714-2dc6-46b4-95bb-a3095faba763` | `07d7fe36-03ef-55d8-ab04-aa2300b3bc97` | 25 | 4 | 25 / 7 | `409ecb3f874e` | **Fallo del proveedor** (+ bug previo ya corregido en `blueprintRunner`) | Etapa 1 `VALID`; recuperación OK. Gemini `503 PROVIDER_UNAVAILABLE` en `REVIEW STAGES` selló Etapa 2 como `COMPLETED/INCOMPLETE` antes del parche. |
| 2 | `fa2d309a-3f9b-425d-897d-0ddf41469d64` | `30b4092b-95a0-5f59-9c53-eb12bb63b2bf` | 42 | 3 | 42 / 13 | `409ecb3f874e` | **Rechazo pedagógico posterior a recuperación correcta** | 11/11 HTTP 200; 2 revisiones completas; `BPS-004`/`005` `NOT_EVALUABLE` por error de conteo UTF-16 (`265/319`, `240/283`). |
| 3 | `73945655-0878-45c5-8ec7-9002e36fe77e` | `76fbed97-668a-5e15-8123-58592266fa0f` | 7 | 2 | 7 / 2 | `9082a2379283` | **Fallo del proveedor** | Gemini `503` (`http=502`) en `PROJECT_COMPOSITION` (previo a v130). |
| 4 | `bd858a21-2ff5-44d5-8a99-1d3675da0180` | `3f814985-3916-5a52-a7d3-7080199ee59f` | 22 | 3 | 22 / 7 | `9082a2379283` | **Fallo del proveedor** (+ regla anti-reemplazo PG) | Recuperación OK. Gemini `503` en `REVIEW PDA`; `guard_operation_reservation()` bloqueó reintento (`UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY`). Mitigado con v130. |
| 5 | `4db319da-9512-4463-b46f-01725670b41c` | `7c493aef-9706-56c1-bb70-b94a34deb7f9` | 27 | 4 | 27 / 8 | `9082a2379283` | **Otro problema técnico (esquema vs proveedor)** | Recuperación OK. Gemini HTTP `400 INVALID_ARGUMENT` (*too many states for serving*) en `REVIEW STAGES` por `operation_quote.enum` largo (ya corregido). |
| 6 | `175def5a-3588-466c-8299-fe158c51978c` | `9829ebec-545c-5161-99ca-c768106fa076` | 42 | 4 | 42 / 13 | `17cb5e139064` | **Rechazo pedagógico posterior a recuperación correcta** | 11/11 HTTP 200; `BPS-004`/`005` `NOT_EVALUABLE` (verbo `Indaga` omitido en `expected_evidence`, `;` vs `.`). |
| 7 | `f73a627d-975f-4262-9ee2-43180b5fa5ce` | `d9a70a56-90b6-529d-ae08-2ba495df3dd0` | 30 | 3 | 30 / 9 | `f7fcec1d0f9d` | **Rechazo pedagógico posterior a recuperación correcta** | 7/7 HTTP 200; `BPS-004`/`005` `NOT_EVALUABLE` (evidencia genérica + colapso de anclas a `"Indaga"`). |
| 8 | `48283d81-e4bf-4403-9901-4f076688a416` | `1577ecae-4c92-5dc9-a1be-911464e6a548` | 42 | 4 | 42 / 13 | `7c1d562b0e53` | **Rechazo pedagógico posterior a recuperación correcta** | 11/11 HTTP 200; Blueprint rev 2 cubría ambos PDA, pero `BPS-004`/`005` rechazó por citas/anclas no contiguas. |
| 9 | `1f00a08f-79a2-45ce-9f90-83d6e1ae9184` | `69c94041-c5be-53b0-a9b1-019d3706bcdc` | 18 | 3 | 18 / 5 | `71aeb8503b07` | **Rechazo pedagógico / autoría posterior a recuperación correcta** | 3/3 HTTP 200; `BPD-019 ACTION_QUOTE_NOT_LITERAL` por erratas de 1 carácter del LLM (`"trabalho"`, `"in"`). |

- **Eventos adicionales no-fallo observados durante operación:** `RECOVERY_BUSY` transitorio al pulsar `Reanudar` antes de vencer el lease, `R5_PRIVATE_BUNDLE_HTTP_REJECTED` al expirar la ventana de 8 min, y `BINDING_MISMATCH` (= **incompatibilidad criptográfica esperada de versión**) si se intenta reanudar un run creado bajo un `code_version` anterior.

---

## 5. Compatibilidad de versiones, hashes, contratos, runtime y configuración (sin secretos)

### 5.1. Runtime y dependencias

- **Node.js:** `v24.19.0` (exacto — incluido en el cálculo criptográfico de `localReviewCodeVersion()`; `package.json` requiere `>=22`).
- **Git:** `2.55.0.windows.3`
- **Windows PowerShell:** `5.1.26100.9818`
- **Paquete:** `planeador-multigrado-ia-demo@0.12.4`
- **Dependencias exactas (`package.json`):** `docx: 9.7.1`, `postgres: 3.4.3`, `devDependencies: {}`.

### 5.2. Contratos y versiones R5

- `localReviewCodeVersion()` actual (sincronizada con LAB `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION`):
  `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f`
- **Fórmula de `localReviewCodeVersion()`** (`shadow/pipeline-v1/local-review-checkpoint.mjs:53-63`):
  `hash({ node: process.versions.node, modules: <63 archivos .mjs/.json de shadow/{pipeline-v1,session-graph-v1,project-blueprint-v1,project-composition-v1} excluyendo tests/ y fixtures/> })`
- **Constantes de contrato:**
  - `LOCAL_REVIEW_CHECKPOINT_VERSION = "LOCAL_REVIEW_CHECKPOINT_V1"`
  - `CANONICAL_RECOVERY_CONTEXT_VERSION = "CANONICAL_RECOVERY_CONTEXT_V1"`
  - `STAGE_CHECKPOINT_VERSION = "PIPELINE_STAGE_CHECKPOINT_V1"`
  - `R5_INITIAL_ATTEMPT_VERSION = "R5_INITIAL_ATTEMPT_V1"`
  - `PLAN_RUN_ENGINE = "MULTIPLAN_SHADOW_PIPELINE_V1"`
  - `PLAN_RUN_PREFLIGHT_VERSION = "PLAN_RUN_PREFLIGHT_V1"`
  - `canonical_store = "POSTGRES_CANONICAL_V1"`
  - `FINAL_SNAPSHOT_SCHEMA = "FINAL-PLAN-SNAPSHOT-V1"`
- **Versiones Edge Functions desplegadas actualmente en LAB (`uttzuegoegquowakyfoh`, todas `ACTIVE`, `verify_jwt=true`):**
  - `multiplan-stage7-worker-canonical-r5-lab`: **v88**
  - `multiplan-stage7-checkpoint-harness-r5-lab`: **v72**
  - `plan-project-blueprint-v1-shadow`: **v130**
  - `persist-final-plan-snapshot-v1`: **v99**
  - `recommend-methodology-v1`: **v41**
- **Migración SQL aplicada en LAB:** `r5_read_canonical_context_uninitialized_bridge_fix` (esquema `multiplan_recovery_isolated`, propietario y ACLs originales preservados).

### 5.3. Reglas críticas de compatibilidad para Codex

1. **No forzar coincidencias de hashes ni debilitar validación:** cada intento histórico está ligado criptográficamente a su `code_version` original (`409ecb3f874e`, `9082a2379283`, `17cb5e139064`, `f7fcec1d0f9d`, `7c1d562b0e53`, `71aeb8503b07`). Al integrar los cambios de `shadow/` de `codex/multiplan-reliability-20261212`, `localReviewCodeVersion()` **cambiará legítimamente**. Los 9 runs históricos deben conservarse intactos como evidencia y las nuevas pruebas integradas deberán ejecutarse con un UUID nuevo tras actualizar la línea base remota `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION` y `R5ApprovedCanonicalVersion` en `Invoke-R5ManagementWindow.ps1` mediante el procedimiento autorizado de credenciales separadas.
2. **Atención a finales de línea LF vs CRLF en Windows:** `localReviewCodeVersion()` calcula SHA-256 sobre `readFileSync(path, 'utf8')` sin normalizar `\r\n`. En Windows con `core.autocrlf=true`, un checkout que convierta `shadow/**/*.mjs` o `.json` a CRLF producirá un `code_version` distinto. Se recomienda mantener LF en `shadow/` y validar que el `localReviewCodeVersion()` coincida exactamente entre máquina de despliegue y servidor LAB bajo `node v24.19.0`.
3. **Reconciliación de operaciones (`readDurableResult`):** conservar en `lib/consolidation-r1/r5-initialization-runtime.mjs` el patrón `DURABLE_REQUEST_ID` con prefijos `sessiongraph-*` y el mapa `REQUEST_BOUND_FAMILIES` (`PROJECT_COMPOSITION`, `PROJECT_BLUEPRINT`, `SESSION_AUTHORING`, `SESSION_REPAIR`) para que resultados durables cuyo esquema no devuelve `output.input_hash` puedan verificarse criptográficamente contra `part: 'request'`.
4. **Variables de configuración requeridas para levantar LAB R5 (nombres únicamente, valores en perfil DPAPI local, jamás en Git):**
   - `MULTIPLAN_AUTH_LAB_ENABLED=1`, `SUPABASE_URL=https://uttzuegoegquowakyfoh.supabase.co`, `SUPABASE_PUBLISHABLE_KEY`
   - `MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED=1`, `MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL=1`
   - `MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED=1`, `MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED=1`
   - `MULTIPLAN_CERTIFIED_R2_ENABLED=1`, `MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED=1` (inyectadas por `start-lab-isolated.ps1` bajo `-EnableR5ForAuthorizedLabTest`)
   - `MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64`, `MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64`, `MULTIPLAN_STAGE7_R5_ASSERTION_KID`, `MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64`
   - `MULTIPLAN_STAGE7_CHECKPOINT_DB_URL`, `MULTIPLAN_STAGE7_R5_CA_FILE`, `MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT`
   - `MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION` (en secretos LAB)

---

## 6. Resultados de pruebas y evidencias reproducibles (ejecutadas 2026-12-12, offline / sin Gemini)

1. **Suite consolidada R5 (6 archivos):** **87/87 PASS, 0 FAIL** (`25.8 s`):
   - `tests/r5-isolated-e2e-simulated-provider.test.mjs` — **1/1 PASS** (`mode: SIMULATED_PROVIDER_R5_INFRASTRUCTURE_E2E`, `live_gemini_validation: false`, rev `5 -> 36`, `canonical_plan_hash` verificado, `docx_bytes: 18467`, contadores exactos `= 1` en todas las etapas/escrituras, 11/11 requisitos).
   - `tests/stage-checkpoint-recovery.test.mjs` — PASS
   - `tests/experimental-private-resume.test.mjs` — PASS
   - `tests/r5-normal-resume-route.test.mjs` — PASS
   - `tests/r5-initialization-runtime.test.mjs` — PASS
   - `tests/stage7-r5-shadow-security.test.mjs` — PASS (incluye 3 pruebas de reintento pre-inferencia 503/429 de v130)
2. **`npm test`:** **PASS** (fidelidad historial 6/6, caché revisión 4/4, coherencia proyecto 12/12, `DOCX_EXPORT_V1_PASS` 15407 B, UI DOCX 4/4, ciclo completo 18/18, y `test:r5-snapshot` **36/36 PASS**).
3. **`npm run check:v0124`:** **PASS**.
4. **`shadow/project-blueprint-v1/tests/semantic-evidence.test.mjs`:** **24/24 PASS**.

---

## 7. Riesgos pendientes (declarados abiertamente)

1. **Validación E2E con Gemini real en LAB aún pendiente:** no se ha completado una generación real de punta a punta hasta `READY_FOR_TEACHER` + snapshot final + `.docx` contra Gemini real en LAB debido a los rechazos pedagógicos de Etapa 2 (`BPS-004`/`005`/`BPD-019`). Esto queda programado para después de la integración de Codex.
2. **Desajuste de `code_version` por CRLF/LF en Windows:** si el worktree integrado de Codex cambia terminaciones de línea en `shadow/`, `localReviewCodeVersion()` cambiará. Verificar LF antes de fijar la nueva línea base.
3. **Temporización de lease tras pausa de Etapa 1:** con `leaseSeconds: 90` y `leaseMode: 'reacquire'` sin RPC explícito de liberación anticipada, pulsar `Reanudar` inmediatamente (<90 s) tras `R5_ACCEPTANCE_CHECKPOINT_PAUSED` devuelve `R5_RECOVERY_LEASE_BUSY` hasta que expire el lease (comportamiento seguro, no corrupto, pero conviene considerarlo en el flujo de aceptación o evaluar liberación controlada de lease tras pausa).
4. **Ráfagas prolongadas de Gemini `503 UNAVAILABLE`:** v130 mitiga picos breves con reintentos acotados dentro del mismo `request_id`; una caída sostenida de Gemini superior a la ventana de reintento seguirá terminando limpiamente en error de proveedor sin corromper checkpoints ni violar `guard_operation_reservation()`.
5. **Revisión de Edge Functions tras integración:** si Codex modificó `supabase/functions/plan-review-pedagogical-context-v1/` (presente en `codex/multiplan-reliability-20261212`), ese despliegue adicional deberá evaluarse por separado manteniendo `verify_jwt=true`; las 3 Edge Functions R5 ya desplegadas en LAB (`worker-canonical` v88, `checkpoint-harness` v72, `plan-project-blueprint-v1-shadow` v130) deben conservar todos sus cambios de TLS, HMAC, SQLSTATE y reintento 503/429.

---

## 8. Guía directa para Codex sobre los 14 cruces de archivos fuente (y 11 de pruebas)

Al comparar `45b8bd4..respaldo/multiplan-r5-antigravity-2026-12-12` contra `45b8bd4..codex/multiplan-reliability-20261212`, existen exactamente **14 archivos fuente de producción/runtime** (y **11 archivos de pruebas**) que aparecen en ambas líneas:

### A. 6 cruces que Antigravity NO modificó (son solo trabajo previo de Codex pre-2026-12-09)
Codex puede tomar directamente su versión más reciente de `codex/multiplan-reliability-20261212` sin riesgo de perder trabajo de Antigravity:
1. `lib/v0125/unified-preview-server-route.mjs`
2. `shadow/pipeline-v1/session-contribution-repair.mjs`
3. `shadow/pipeline-v1/session-provider.mjs`
4. `shadow/pipeline-v1/worked-critical-repair.mjs`
5. `shadow/project-blueprint-v1/shadow.mjs`
6. `shadow/session-graph-v1/authoring.mjs`

### B. 8 cruces donde SÍ hubo cambios de Antigravity (resolución recomendada caso por caso)
7. **`lib/v0124/certified-runtime.mjs` — FUSIONAR CUIDADOSAMENTE (R5 CRÍTICO):** conservar obligatoriamente de R5 el enlace de `blueprintOptions` en `drivers.blueprintRunner`, el transporte split-critical autenticado con identidad/token, la limpieza de `input_hash` reconciliado antes de `compileAuthoring`, la preservación de `blueprintEvidenceStore`/4 focos `REVIEW` y el relanzamiento de `PROVIDER_UNAVAILABLE` (evita sellar `COMPLETED/INCOMPLETE` ante `503`).
8. **`lib/consolidation-r1/ui/history-ui.mjs` — FUSIONAR CUIDADOSAMENTE (R5 UI):** conservar los mensajes diferenciados de R5 (`R5_ACCEPTANCE_CHECKPOINT_PAUSED`, `R5_RECOVERY_PENDING_EVIDENCE`, `R5_RECOVERY_LEASE_BUSY`, `LAB_EVIDENCE_BLOCKED`) y la fijación síncrona de `state.canonicalPlanHash`.
9. **`shadow/pipeline-v1/session-provider-split-critical.mjs` — CONSERVAR GUARDA FSA:** conservar el límite `MAX_FUNCTIONAL_QUOTE_ENUM_CHARS = 400` para prevenir HTTP 400 FSA state overflow en Gemini (son solo 6 líneas autocontenidas).
10. **`shadow/project-blueprint-v1/provider.mjs` — PREFERIR LÍNEA CODEX + CONSERVAR GUARDA FSA:** si la rama de Codex aún incluye un `operation_quote.enum` sin cota en `REVIEW STAGES`, omitirlo o acotarlo como en este respaldo para evitar que Gemini vuelva a devolver HTTP 400 *too many states for serving* (evidenciado en el run `4db319da`).
11. **`shadow/project-blueprint-v1/semantic-evidence.mjs` — PREFERIR LÍNEA PEDAGÓGICA CODEX:** este respaldo contiene nuestro parche previo de `BPS-004`/`BPS-005` por citas/anclas; Codex puede reemplazarlo por su diseño de simplificación/autorreparación pedagógica, usando nuestro respaldo solo como referencia de los casos reales de `48283d81`/`f73a627d`/`175def5a`.
12. **`shadow/project-blueprint-v1/provider-schema.mjs` — PREFERIR LÍNEA PEDAGÓGICA CODEX** (verificando límite de estados del esquema para Gemini).
13. **`shadow/project-blueprint-v1/authoring-proposal.mjs` — PREFERIR LÍNEA PEDAGÓGICA CODEX** (solo se ajustó `AUTHORING_INSTRUCTION` para citas/anclas).
14. **`shadow/project-blueprint-v1/grade-contribution-contract.mjs` — PREFERIR LÍNEA PEDAGÓGICA CODEX** (solo ajuste menor de instrucción/contrato asociado a `BPS-004`/`005`).

### C. 11 cruces en archivos de pruebas
- **7 sin cambios de Antigravity (tomar versión de Codex):** `shadow/pipeline-v1/tests/{direct-artifact-repair,pipeline,session-provider,session-resource-enum-repair,worked-coverage-by-selected-pda,worked-critical-repair}.test.mjs` y `shadow/project-blueprint-v1/tests/pda-coverage-repair-targets.test.mjs`.
- **4 con cambios de Antigravity:**
  - `tests/r5-normal-resume-route.test.mjs` — **fusionar** conservando la prueba completa del ciclo HTTP LAB (`NEW pause -> RESUME -> snapshot -> history -> DOCX`) y las verificaciones de mensajes UI.
  - `shadow/project-blueprint-v1/tests/{semantic-evidence,operation-contract-compatibility,provider-pda-review-schema}.test.mjs` — adaptar al diseño pedagógico de Codex conservando la prueba de prevención de overflow FSA en `STAGES`.
