# Etapa 6 — operaciones durables de los adaptadores existentes

## Implementación y alcance

Optativa mediante `options.stageRecovery.providerOperations === true` dentro del
laboratorio ya existente. No se montó una ruta HTTP, no se habilitó producción.
`provider-operations.mjs` es un helper de transporte dentro del checkpoint de
etapas, no otro pipeline, almacén ni evaluador. Usa el mismo io.write/guard y las
mismas tablas attempts/checkpoints/operations del contrato PostgreSQL.

Un AsyncLocalStorage delimita la ejecución del intento. Fuera de ese contexto
los fetch originales reciben exactamente sus argumentos y conservan respuestas
y excepciones. Los adaptadores siguen creando sus IDs habituales; la reserva los
vincula de forma estable al hash del JSON enviado, familia y versión local. En
una restauración se reutiliza el ID reservado, aunque el adaptador proponga un
UUID nuevo. operation_id y request_id son el MISMO identificador de MULTIPLAN,
no un identificador inventado de Google. El ID abstracto de la etapa es distinto
de sus varias operaciones wire (por ejemplo GENERATE y los reviewers de Blueprint).

## Matriz de adaptadores y proveedor

| Etapa | Punto de envío | ID previo controlado por MULTIPLAN | ID devuelto | COMMIT / recuperación |
|---|---|---|---|---|
| Composition | lib/v0124/certified-runtime.mjs, invoke | UUID v4 | Gateway repite request_id; no ID Google en result actual | Reserva y SENT confirmados antes del fetch; EVIDENCE_READ/result por ese UUID |
| Blueprint GENERATE/REPAIR y focos REVIEW | shadow/project-blueprint-v1/provider.mjs, callProvider | UUID v4 por operación | Igual limitación | Mismo contrato; cada foco/prompt tiene su hash e ID |
| Session Authoring | session-provider.mjs, call/GENERATE | sessiongraph-generate-UUID | Gateway repite ID; provider ID opcional | Mismo contrato, recuperación por ID original |
| Session Repair | session-provider.mjs, call/REPAIR | sessiongraph-repair-UUID | Igual | Mismo call/contrato |
| SGS | session-provider.mjs, call/REVIEW | sessiongraph-review-UUID | Igual | Probado con caída y restauración desde otro proceso |
| WORKED | session-provider-split-critical.mjs, callGroup | sessiongraph-review-worked-UUID | Igual | Reserva real más registro PENDING de fase 1; resultados completados no se repiten |
| METHODOLOGY | mismo callGroup | sessiongraph-review-methodology-UUID | Igual | EVIDENCE_READ/result, nunca reenvío por estado incierto |
| FUNCTIONAL | mismo callGroup | sessiongraph-review-functional-UUID | Igual | Idéntico |

Todos usan plan-project-blueprint-v1-shadow, que llama al Gemini síncrono
`models/{model}:generateContent`. El modelo no fue modificado. No se encontró un
adaptador Claude/Anthropic activo en lib, shadow o las funciones locales.

`supabase/functions/plan-project-blueprint-v1-shadow/index.ts` reserva un archivo
request, responde 202 y ejecuta mediante waitUntil. EVIDENCE_READ busca result por
request_id; un 202 PENDING significa ausencia de resultado, NO demuestra que
Google recibió la solicitud. evidence-store.mjs conserva archivos privados; no
es una transacción global ni una garantía de exactamente una ejecución Google.

El JSON de Google puede contener responseId, pero durable-response/parseCandidate
actuales no lo propagan al result consultado normalmente. El journal conserva
responseId/provider_response_id si el body recibido lo incluye; en otro caso
provider_id=null. No añade consultas auxiliares sólo para obtenerlo. El received
remoto puede conservar el envelope bruto; no se consultó remotamente.

Referencia oficial inspeccionada: https://ai.google.dev/api/generate-content .
No se integró una clave de idempotencia: no se verificó tal contrato para el
generateContent síncrono utilizado. Tampoco se verificó un GET por responseId
para recuperar esa llamada. El mecanismo utilizable aquí es el EVIDENCE_READ
implementado por MULTIPLAN, no una API de recuperación de Google.

Los proxies /api/retrieve, /api/material y /api/methodology-recommendation son
operaciones previas/externas a las etapas de este checkpoint; no se afirma que
esta integración les proporcione recuperación. Los servidores históricos y
funciones plan-support-* conservan sus contratos y no fueron modificados.

## Estados y publicación

- RESERVED: ID y hash del JSON/versión confirmados en checkpoint inmutable; aún
  no se ha confirmado intención de enviar.
- SENT: segundo COMMIT antes de fetch. Significa envío posible, no recepción
  acreditada. Caer después de este COMMIT y antes de fetch sigue siendo ambiguo.
- COMPLETED: respuesta durable completa, hash y versión local conservados antes
  de entregar el resultado al adaptador. NO significa aprobación pedagógica.
- FAILED: respuesta durable definitiva con error. Las políticas existentes de
  retry de fallos temporales definitivos pueden reservar otro ID con supersedes.
- UNKNOWN: transporte/JSON no confirmado o SHADOW_EXECUTION_FAILED del catch
  remoto (puede ocultar envío incierto). Nunca autoriza otro GENERATE/REVIEW.

No se publica VALID para una etapa con operaciones no confirmadas de su familia;
ni se registra una familia crítica COMPLETED si su operación wire no lo está.
READY_FOR_TEACHER exige los gates originales y ausencia de operaciones inciertas.
Los rechazos semánticos siguen siendo rechazos aunque el transporte esté COMPLETED.

En una restauración el adaptador puede recibir un envelope 202 LOCAL de
continuación para entrar en su polling existente, sin enviar la operación otra
vez. No es una respuesta HTTP remota ni evidencia de aceptación. Los trazadores
anteriores describen ese envelope igual que una respuesta: para acreditar envío
real hay que usar el journal/counters, no ese 202 aislado.

Resultados durables ya conservados se leen del checkpoint y se verifica su hash.
Si no existe resultado se consulta sólo result con el ID original. Si permanece
pendiente o el endpoint no permite recuperarlo, se bloquea sin inventar éxito.
Operaciones faltantes al recuperar una etapa no se inician automáticamente.

`manualRetryOf` es configuración confiable del laboratorio, no un dato de la UI:
sólo permite nueva reserva desde FAILED; UNKNOWN/SENT no se reenvían. Se probó la
autorización en el journal y el adaptador PostgreSQL. La reanudación completa de
una familia crítica FAILED conserva los bloqueos/autorizaciones de fase 1; no
se añadió una ruta HTTP para autorizarla ni se declara resuelta esa operación UI.

## SQL e integridad

Se extendió únicamente append_stage_state en el SQL propuesto. provider_operations
vive en el payload versionado; las reservas reutilizan operations y su PK global.
Se conservan dueño, intento, RLS forzada, revisión esperada, lease y fencing.
Registro de familias y journal comparten una reserva sólo si intento/familia/hash
y versión coinciden. Historia, bindings y resultados terminales son inmutables.
Cambios de estado inválidos, resultados incompletos y publicaciones con UNKNOWN
se rechazan. supersedes apunta a una reserva previa fallida del mismo contenido.
No se añadieron tablas ni escrituras directas para roles de navegador.

## Pruebas y evidencias

- tests/provider-operation-journal.test.mjs: 11 PASS. Incluye compatibilidad
  apagada, argumentos/señales/excepciones, COMMIT antes del envío, UNKNOWN sin
  reenvío, logger inexistente/sin secretos, JSON inválido, resultado íntegro,
  retry existente de 503 con espera 8200 e ID distinto y adaptadores reales.
- tests/stage-checkpoint-recovery.test.mjs: 29 PASS. Los dos añadidos conectan
  las operaciones reales con runShadowPipeline y rechazan un payload semántico
  aparentemente válido cuyo transporte sigue sin confirmar.
- tests/provider-operation-postgres.test.mjs: 11 escenarios PostgreSQL reales,
  12 PASS contando contenedor. Evidencia artifacts/stage6-postgres-final.log.
  COMMIT observado desde otra conexión antes del fetch simulado de cada adaptador;
  fallos antes de COMMIT, caída después de SENT, caída tras respuesta confirmada,
  proceso independiente, UNKNOWN, dos trabajadores, fencing/lease perdido,
  versiones/resultados adulterados y nuevo ID de retry manual tras FAILED.
  El test final invoca Composition, Blueprint, Session Authoring y las tres
  familias críticas reales. Sus respuestas de IA son sintéticas, no pedagógicas.
- Regresiones conjuntas: 657 PASS y 2 omitidas, artifacts/stage6-regressions-final.log.
  Las omitidas siguen siendo los controles positivos auténticos de
  F5-SPC-5-040 y F5-SPC-6-026: no existe evidencia completa para inventarlos.
- Preflight/propiedad/UI: 158 PASS, artifacts/stage6-preflight-regressions.log.
- Deno check y 12 pasos offline PASS; npm test, check:v0124, node --check y
  git diff --check PASS. Logs artifacts/stage6-*.
- Las regresiones transaccionales de Etapa 5 se repitieron separadamente con el
  SQL ampliado: artifacts/stage6-stage5-postgres-regression.log.

## Límites y decisión

GO para preparar una validación aislada en Supabase con autorización separada;
NO-GO para activar recuperación productiva. No hubo llamadas reales a IA/Supabase,
ni cambios al UUID original, reinicios 62045/62046, commits o despliegues.

Pendientes: transporte autenticado del propietario/JWT real y roles definitivos;
atestación de versión y binding de la respuesta del gateway; versión real del
modelo/responseId no propagados; durabilidad y disponibilidad del endpoint
remoto. Si Google ejecutó pero el gateway perdió toda evidencia, no hay mecanismo
comprobado para resolverlo: UNKNOWN requiere revisión controlada, no nuevo envío.

El COMMIT antes de enviar no hace atómica la frontera PostgreSQL/HTTP. Fencing
impide publicar desde trabajadores antiguos, pero no puede cancelar una solicitud
ya aceptada por Google. La garantía demostrada es no reenvío automático desde
MULTIPLAN y publicación protegida, no exactamente-una-ejecución del proveedor.

Se conservó el límite de payload de 8 MB; los resultados completos aumentan el
tamaño de revisiones y las transacciones. No se midieron latencia/costos reales
de IA: cero llamadas y cero tokens consumidos en esta validación.
