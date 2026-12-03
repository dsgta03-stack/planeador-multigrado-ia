# MANDATO DE EJECUCIÓN — INTEGRAR R5 EN MULTIPLAN LOCAL (NO RECONSTRUIR)

Fecha: 2026-12-03. Responsable de ejecución: Codex con acceso al equipo Windows donde el servidor de MULTIPLAN está arrancado en http://127.0.0.1:62047.

## OBJETIVO INNEGOCIABLE
El docente inicia una planeación en el MULTIPLAN **original**; antes de llamar a Gemini o al motor de generación se crea una ejecución durable asociada a su cuenta y a su entrada; tras cada etapa o sesión validada queda un checkpoint remoto duradero; si Gemini 503/timeout, corte de internet o cierre de navegador interrumpen la operación, la ejecución aparece en **Mis planeaciones** y se puede **Reanudar** sin repetir operaciones ya confirmadas, hasta guardar un snapshot final y exportarlo a Word.

**NO** se solicita volver a construir R5 ni crear una aplicación alternativa LAB. **NO** migrar PDA ni volver a trabajar en la selección curricular; MULTIPLAN original ya posee catálogo completo en Supabase principal (`dvcrwzxznuqongutnifn`). El objetivo es incorporar el motor R5 probado en el **servidor local** de MULTIPLAN sin alterar su comportamiento estable no relacionado.

## CONTEXTO REAL VERIFICADO (no adivinar)
Repositorio: `dsgta03-stack/planeador-multigrado-ia`.
Rama de código con integración R5: `codex/r5-lab-auth-isolation-20261202`, PR #11, último head conocido `45b8bd45653af0cbae7d6c4858ce4249dbc38625` (revalidar antes de modificar).
Servidor local existente: `127.0.0.1:62047`; no reiniciar a ciegas.
Punto de entrada: `server-consolidation-r1.mjs` llama `createR5InitializationRuntimeDependencies` y `listenConsolidatedServer`.
Capa HTTP: `lib/consolidation-r1/server.mjs`, `lib/v0125/unified-preview-server-route.mjs`.
Capa de inicialización y recuperación: `lib/consolidation-r1/r5-initialization-runtime.mjs`, `lib/v0125/plan-run-preflight.mjs`, `shadow/pipeline-v1/r5-attempt-initialization.mjs`, `shadow/pipeline-v1/experimental-private-resume.mjs`.
Persistencia: `shadow/pipeline-v1/r5-private-bundle-transport.mjs`, `r5-private-checkpoint-transport.mjs`, `lib/consolidation-r1/r5-checkpoint-postgres-transport.mjs`, funciones/RPC ya existentes de R5.
Historial: `lib/consolidation-r1/history-routes.mjs`; UI: `lib/consolidation-r1/ui/history-ui.mjs`; puente de inicialización: `lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs`. Auth UI: `lib/consolidation-r1/ui/auth-ui.mjs`: **el navegador agrega el bearer a rutas /api/**; no extraer JWT ni depender de que PowerShell herede cookies.
Hay 80 pruebas dirigidas PASS y pruebas PostgreSQL local PASS, pero **ningún checkpoint remoto real**.
En `lib/v0125/unified-preview-server-route.mjs`, el modo experimental R5 depende de `supabaseTarget.lab`, de varias banderas; el caso no-LAB de `RESUME` devuelve `PLAN_RUN_RESUME_NOT_CONNECTED`. Este es un bloqueo funcional CONCRETO de la integración en MULTIPLAN original.
`readRecoverySummary` se expone al historial solo cuando `recoveryEnabled`; no confundir presencia del botón con recuperación efectiva.
En `lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs`, los identificadores temporales están en `sessionStorage`; el sistema debe recuperar desde la BD por cuenta tras cerrar pestaña, sin depender de ese almacenamiento.
El código R5 tiene actualmente vínculos/guardas de LAB, incluidos `uttzuegoegquowakyfoh`; **NO apuntar identidades de producción al worker LAB, ni quitar la separación de entornos**.

## QUÉ EJECUTAR AHORA (AUTONOMÍA Y ORDEN)

### Fase 0 — Identificar exactamente el servidor local (máximo una inspección)
En el equipo del usuario verificar proceso que escucha puerto 62047, working directory, comando de inicio, rama y commit activos; leer la configuración de entorno en memoria SIN imprimir secretos. Resguardar estado/commit y directorio local de cambios no confirmados. Determinar si el proceso ya ejecuta el código PR #11 o una versión anterior. NO desplegar Railway ni cambiar servidor cloud. Mantener el servidor existente hasta contar con versión validada y procedimiento de restauración.

### Fase 1 — Construir la integración real, no otro laboratorio
1. Trazar ruta de generación normal: entrada -> autenticación docente -> preflight run durable -> fuente curricular oficial original -> proveedor/Gemini -> etapas del pipeline -> checkpoints validados -> snapshot final -> historial/Word.
2. Localizar todas las guardas que solo permiten R5 en LAB. Generalizar la **integración de código y contratos** para que puedan funcionar sobre el proyecto original, SIN pasar tokens, datos o workers entre proyectos ni debilitar `verify_jwt`, RLS o identidad firmada. Si faltan RPC/funciones en el proyecto de destino, generar migración aditiva y despliegue mínimo revisable, con compatibilidad y reversión. No usar SQL admin con identidad docente simulada.
3. Reutilizar contratos de R5 `create_attempt`, `put_canonical_context`, `append_stage_state`, `read_bundle`, lease/fencing, hashes, `request_id`, operaciones con resultado incierto, `readRecoverySummary` y `r5Resumer`. No crear un segundo motor.
4. **Antes de invocar proveedor**, persistir input/contexto/plan_run, con idempotencia y vínculo a propietario. Al completar una etapa o sesión validada, commit durable. Ante 503/timeout, conservar progreso; conservar `request_id` para reconciliar; nunca reenviar `SENT/UNKNOWN` automáticamente. Nunca presentar plan final sin gates y snapshot.
5. Corrigir el bloqueo `PLAN_RUN_RESUME_NOT_CONNECTED` en el flujo original conectando `RESUME` al resumer validado y al mismo `run_id`/attempt. No simplemente cambiar el código HTTP para ocultar el bloqueo: debe recuperar contexto/checkpoint y continuar trabajo.
6. Historial debe listar incompletas desde la base de datos por propietario aun tras cerrar navegador o borrar `sessionStorage`; `Reanudar` solo si existe evidencia válida; mostrar progreso real y estados bloqueados. Los estados `FAILED/ERROR` con bundle válido deben comprobarse. No enviar bundle privado ni currículo completo al navegador.
7. Mantener operativas búsqueda PDA, selección curricular, generación actual, historial de resultados anteriores, edición/vista y Word del servidor original.

### Fase 2 — Pruebas automáticas que sean evidencia
Crear pruebas nuevas que reproduzcan *los defectos concretos*:
- Runtime en configuración del proyecto original no debe devolver `PLAN_RUN_RESUME_NOT_CONNECTED` cuando existe bundle R5 válido y dueño autorizado; debe continuar.
- Gemini devuelve 503 después de un checkpoint: el mismo run permanece recuperable.
- Reinicio completo de proceso y nueva sesión (sin sessionStorage): el run aparece en Mis planeaciones.
- Reanudación no llama de nuevo a operación confirmada ni duplica request_id.
- Resultado UNKNOWN no se reenvía hasta reconciliarse.
- Docente B no lee/reanuda el run A; token ausente/expirado 401.
- Cambio de bindings, digest o versión -> bloqueo íntegro, sin exposición.
- Gates fallidos no guardan snapshot final.
- Snapshot final válido se lee y exporta .docx.
- Flujo de generación sin R5 permanece idéntico mientras feature flag está desactivada.

No usar respuestas mock como sustituto de aceptación remota; reportarlas separadamente. Ejecutar pruebas existentes y nuevas. Si fallan, corregir causa raíz y repetir sin consultar al usuario a cada paso.

### Fase 3 — Actualizar servidor local de MULTIPLAN
Aplicar código probado al checkout/proceso que atiende `127.0.0.1:62047` de manera controlada, conservando respaldo y arranque anterior. Verificar `/health`, login real, catálogo original, menú, historia, generación y exportación; comprobar que versión/código realmente cambiaron. Evitar múltiples servidores competidores. Si el proceso está siendo usado, preservar trabajos abiertos y efectuar una parada limpia cuando sea seguro.

### Fase 4 — Aceptación real con datos de prueba
Ejecutar con usuario autenticado legítimo: generar -> checkpoint remoto comprobable (contar y verificar hash/revisión/owner en BD correcta) -> falla controlada -> cerrar/reabrir navegador -> historial -> Reanudar -> mismo run_id sin duplicar -> snapshot final -> reabrir -> Word. Comprobar denegación para docente B. No extraer JWT del navegador para logs; la propia app ya autentica `/api`. No cambiar ni borrar planeaciones del docente real: usar cuentas y runs claramente identificados como pruebas. Conservar banderas anteriores y restaurar estados de ventana temporales.

**Restricción de cambios productivos:** antes de cualquier escritura/migración/despliegue a Supabase principal: respaldo verificable, migración aditiva mínima, identidades/roles autorizados, rollback preparado, comprobaciones RLS; mantener flags apagadas hasta completar aceptación. Usuario ya autorizó operaciones necesarias, pero no justifica eliminar datos reales, comprometer secretos ni saltarse garantías.

## SALIDAS Y EVIDENCIA OBLIGATORIAS
Mantener `docs/R5-AUTONOMOUS-EXECUTION-LOG.md` con ID de error, traza, causa, archivos, corrección, prueba y commit. En el PR #11 separar modificaciones de ejecución LAB anteriores frente a integración real. NO incluir cambios curriculares preexistentes ni fusionar a ciegas 66 archivos del PR #11. Preservar trabajo del usuario.

Entregar por fases un resumen con: código modificado, resultado local, versión activa `127.0.0.1:62047`, contenido/checkpoint remoto verificado, reanudación autenticada, snapshot y Word. `PASS` únicamente si el criterio end-to-end se comprobó; `PARTIAL/BLOCKED` solo indicando impedimento irreducible y todas las acciones realizadas, nunca otro plan abstracto.

## MODO AUTÓNOMO
No parar ante cada error. Ejecuta -> diagnostica -> corrige -> añade regresión -> verifica -> documenta -> continúa. No preguntar de nuevo lo que el usuario ya autorizó. Si el entorno local requiere una acción interactiva ineludible para el docente (por ejemplo, iniciar sesión), reducirla a **una única acción puntual y concreta**. Si una rama falla, avanzar otras tareas útiles. No dedicar más tiempo a migración de PDA ni pruebas de evaluador curricular.

**ORDEN FINAL: trabaja AHORA sobre código y servidor local; no respondas con un nuevo plan. El objetivo es MULTIPLAN original con R5 integrado y funcionando.**
