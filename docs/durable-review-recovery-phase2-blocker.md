# Fase 2 — bloqueo de infraestructura verificable

Estado: BLOCKED / NO-GO. No se implementó un adaptador ni se habilitó recuperación.
Auditoría exclusivamente del checkout local; no se consultó la configuración
desplegada, políticas, tablas ni permisos reales de Supabase.

## Hechos comprobados

1. `supabase/functions/plan-project-blueprint-v1-shadow/index.ts`, handler:
   autoriza contra `SUPABASE_SECRET_KEYS`; no valida JWT de usuario con getUser
   ni vincula request_id a propietario, proyecto o intento. EVIDENCE_READ acepta
   request_id/part tras esa autorización compartida. No hay operación de escritura
   arbitraria de checkpoints. BLUEPRINT_TRACE_WRITE tiene otro contrato específico.
2. `evidence-store.mjs`, evidenceStore: bucket privado
   `multiplan-blueprint-shadow-evidence-v1`, objetos `<id>/<part>.json`, creación
   por POST, lectura y listado con clave privilegiada. No hay CAS/revisión
   condicional, adquisición/renovación/liberación de lease ni fencing. La creación
   exclusiva puede impedir sobrescribir un objeto concreto; no constituye por sí
   sola un protocolo de recuperación de un bloqueo tras una caída.
3. `blueprint-trace-store.mjs`, blueprintTraceStore: referencias y trazas
   create-only por Blueprint/revisión. No implementa autorización por docente ni
   transacción conjunta de checkpoint, cursor y exclusión.
4. `persist-final-plan-snapshot-v1/index.ts` y
   `pedagogical-review-cache-v1/index.ts`: sí derivan userId de auth.getUser y
   comprueban plan_runs.user_id. No son un backend de recuperación: actualizan
   validator_json por run_id/user_id sin condición sobre revisión previa. No se
   deben reutilizar sus campos de snapshots finales/caché para checkpoints.
5. `lib/v0124/generation-exclusion.mjs` limita un único proceso. El lock de
   `createLocalReviewCheckpoint` protege únicamente la ruta de filesystem local.
6. `local-review-checkpoint.mjs`, openLocalReviewRecovery, usa io.read/write
   síncronos. Un adaptador remoto que devolviese Promises sin adaptar y esperar
   esas barreras permitiría enviar REVIEW antes de confirmar la persistencia del
   request_id. No se ha conectado tal adaptador.

No se localizó en el código SQL/RPC de checkpoints con autorización y exclusión
atómica. Esto no demuestra que no exista nada fuera del checkout; su presencia,
permisos y garantías remotas no están verificados.

## Contrato mínimo necesario, propuesto, NO implementado

- Identidad: verificar sesión con un mecanismo de servidor confiable y derivar
  user_id; comprobar propiedad del proyecto/intento en un registro autorizado.
  Ignorar cualquier owner enviado libremente por el navegador.
- Estado: revisiones completas inmutables por propietario/proyecto/intento,
  contenido y hashes de fase 1, versión exacta, secuencia y vínculos entre estados.
- Exclusión: adquisición atómica respaldada por almacenamiento compartido;
  token de fencing monotónico, revisión esperada y comprobación de vigencia al
  escribir. Renovación/liberación sólo por el titular. Un trabajador antiguo no
  puede escribir tras perder la titularidad.
- Publicación: append atómico de nueva revisión y avance condicional del cursor.
  No aceptar overwrite/upsert ciego ni read-modify-write sin condición.
- Operaciones remotas: persistir PENDING/request_id y confirmar commit antes de
  enviar REVIEW. Tras pérdida de lease o caída, sólo reconsultar IDs ambiguos;
  nunca asumir que la ausencia de resultado permite reenviar. Un lease no cancela
  una petición externa ya enviada ni proporciona idempotencia del proveedor.
- Lectura: autorizar propietario/proyecto/intento antes de devolver contenido;
  recuperar por cursor consistente y validar contratos existentes. No devolver
  checkpoints internos ni credenciales al navegador.
- Mantener separados el contenido grande inmutable (Storage privado, si se usa)
  y la coordinación transaccional, con integridad de referencias. Una referencia
  no debe publicarse antes de confirmar la escritura de su objeto.

Un RPC transaccional en Postgres con tablas/políticas adecuadas es un candidato
para coordinación y autorización. Es infraestructura nueva por implementar y
verificar, no una capacidad atribuida al endpoint actual.

## Requisitos para desbloquear

Preparar y verificar el contrato backend de identidad, propiedad y coordinación
transaccional en un entorno de prueba autorizado. Después adaptar el mismo
localReviewRecovery para esperar lecturas/escrituras durables, conservando el
almacén local y sin duplicar gates ni lógica de recuperación.

Sólo entonces tienen sentido las pruebas de fase 2 con dos procesos, reinicio,
acceso cruzado, expiración/fencing, escritura fallida y resultados ambiguos. Las
pruebas simuladas serían necesarias, pero además se requiere verificar el backend
real y sus permisos antes de anunciar recuperación de producción.

La fase 1 permanece intacta y desactivada por defecto. No se modificaron prompts,
evaluadores, fuentes históricas, funciones desplegadas ni el servidor activo.
