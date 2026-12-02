# Stage 7: coordinación privada experimental de reanudación

## Enlaces reutilizados y enlace nuevo

| Enlace | Implementación existente |
|---|---|
| Auth y propiedad | createIsolatedOwnershipBoundary en scripts/stage7-validation-contract.mjs; verifyExistingRecoveryOwner en lib/v0125/recovery-ownership.mjs |
| Contexto original | createLabPostgresCanonicalContext/readLabPostgresRecoveryBundle en shadow/pipeline-v1/lab-postgres-canonical-context.mjs; openCanonicalRecoveryContext en local-review-checkpoint.mjs |
| Etapas, fuentes, versiones, dependencias | withStageRecovery en shadow/pipeline-v1/stage-recovery.mjs |
| Revisiones completadas y gates | openLocalReviewRecovery, runShadowPipeline y los gates actuales |
| Lease, fencing, revisión y COMMIT | createLabPostgresReviewCheckpoint en lab-postgres-review-checkpoint.mjs |
| ID reservado y reconciliación del transporte | reserveProviderOperation/durableOperationFetch en provider-operations.mjs y drivers existentes |

Faltaba coordinar la identidad verificada, el bundle privado, los resultados
durables pendientes y la adquisición del store antes de continuar el pipeline.
El nuevo createExperimentalPrivateResumer en experimental-private-resume.mjs
conecta esos contratos. No hay segundo pipeline, endpoint HTTP ni evaluador.

## Flujo implementado

1. Factory privada con `enabled=false` por defecto. La opción se suministra
   sólo desde servidor/prueba; no se interpreta una bandera del navegador.
   Ningún servidor existente importa o habilita esta coordinación.
2. LAB_EVIDENCE_BLOCKED, incluso con HTTP 200, devuelve BLOCKED antes de Auth.
3. La frontera existente verifica JWT y run propio. Su prueba opaca de un uso
   abre openPrivateScope con identidad server-side y attempt_id validado.
4. El scope privado aporta transporte SQL y store restringidos, drivers y
   protocolo existentes. read_bundle recupera documentos completos y verifica
   hashes, versiones, identidad y reservas. No usa metadatos públicos como datos.
5. Relee el contexto independiente inmutable y verifica la versión exacta del
   código. Fuentes ausentes no se reconstruyen a partir del checkpoint.
6. Operaciones ambiguas sólo consultan resultados por su ID ya reservado. Sin
   resultado confirmado, BLOCKED antes de adquirir el store o enviar trabajo.
   El lector privado debe ser exclusivamente de evidencia, no GENERATE/REVIEW.
7. Un resultado completo previamente persistido se comprueba por hash. Un
   resultado recuperado debe declarar los mismos request_id/family/input_hash/
   version y COMMIT confirmado. Sólo el contrato privado confiable puede aportar
   esa confirmación, nunca el cliente. El resultado debe ser durable HTTP 200 y
   vinculado al mismo input_hash; errores durables no se convierten en éxito.
8. Se adquiere el store existente y se compara de nuevo el digest y revisión del
   head. io.guard exige lease/fencing vigente. La reconciliación se guarda con
   COMMIT antes de entregar el resultado a los drivers. No crea UUID nuevos.
9. runShadowPipeline/withStageRecovery ejecutan los validadores y gates actuales.
   COMPLETED del transporte no significa VALID curricular. Un rechazo semántico
   recuperado sigue rechazado. Sólo READY_FOR_TEACHER devuelve LOCAL_READY.
10. SQL ausente, revisión divergente, identidad incompatible o error de lease
    cierran con BLOCKED sanitizado. Nunca se imprime la excepción o un secreto.

Un resultado final ya completo se revalida sin exigir lease de ejecución nuevo;
no se permite nueva escritura o envío por esa ruta. Para toda continuación o
reconciliación sí se exige guard. El store conserva control de revisión de cada
publicación. Se agregó únicamente un getter de revisión al adaptador existente.

## Cambios

- shadow/pipeline-v1/experimental-private-resume.mjs: coordinación opt-in.
- shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs: getter revision privado.
- tests/fixtures/stage7-process-worker.mjs: modo de prueba resume-private,
  reutilizando los drivers simulados y store PostgreSQL existentes.
- tests/experimental-private-resume.test.mjs: pruebas de contrato y rechazo.
- tests/experimental-private-resume-postgres.test.mjs: procesos Node distintos,
  PostgreSQL real, concurrencia, fencing, acuse perdido y gates reales.

No se alteraron worker v18, ZIP aprobado, SQL, permisos, RLS, prompts, gates,
artefactos históricos ni rutas HTTP. El código nuevo cambia legítimamente el
hash local de versión: checkpoints previos con otro hash siguen incompatibles;
no se reescribieron para hacerlos compatibles.

## Evidencias y resultados

- 18 pruebas de contrato: PASS, 0 FAIL. Cubren disabled, HTTP 200 bloqueado,
  sólo metadatos, SQL ausente, Auth denegado, PENDING/UNKNOWN/SENT sin resultado,
  hash, versiones, propietario, revisión, fencing, receipt ajeno y resultado
  persistido. Son mocks; no prueban Auth real.
- 49 regresiones relacionadas (journal y stage recovery): PASS, 0 FAIL.
  No se repitieron las 683 pruebas completas.
- Repetición conjunta final con código fijo: 67 PASS, 0 FAIL, 0 SKIP
  (18 nuevas + 49 relacionadas), log private-resume-final-directed-regressions.log.
- PostgreSQL 17.12 existente y desechable, exclusivamente 127.0.0.1:55443,
  base multiplan_recovery_test_lab_audit_20261124. Se reutilizó el SQL ya
  instalado; no se ejecutaron migraciones, grants o cambios RLS.
  El proceso PostgreSQL de prueba se cerró al terminar mediante pg_ctl; no se
  detuvo ni reinició ningún servidor HTTP existente.
- Las tres suites PostgreSQL importadas como utilidades no se habilitaron en
  esta invocación: quedan SKIP, no PASS. Los escenarios nuevos sí son reales.
- Corrida PostgreSQL estable: seis escenarios nuevos PASS, cero FAIL; el runner
  informa 7 PASS contando el contenedor y 3 SKIP por las suites importadas.
  Escenarios: resultado UNKNOWN confirmado, UNKNOWN sin resultado, rechazo
  semántico, dos procesos coordinadores, fencing vencido y acuse perdido tras
  COMMIT. Duración total aproximada: 143 segundos.
- npm test, check:v0124, sintaxis y git diff --check: PASS.

La primera iteración PostgreSQL tuvo dos fallos mientras se modificaban módulos
versionados durante el ensayo. No se usa esa corrida para acreditar aceptación.
La corrida estable posterior conserva el código funcional fijo y tiene su log
separado. Otra invocación con filtro no coincidió con el padre de los subtests;
no acredita concurrencia. La prueba completa estable sí ejecuta el escenario.

Evidencias: artifacts/private-resume-directed.log,
private-resume-related-regressions.log, private-resume-postgres-stable.log,
private-resume-call-evidence.json, private-resume-npm.log, private-resume-check.log.
Los proveedores y las respuestas Auth de esos procesos son simulados; la
persistencia, transacciones y exclusión PostgreSQL son reales. No se declara
calidad pedagógica auténtica por aprobar esos fixtures.

En la recuperación positiva, el primer proceso envía una vez Composition,
Blueprint, Authoring, SGS, WORKED y METHODOLOGY. El segundo sólo envía FUNCTIONAL.
En la contienda, un tercer proceso no envía nada. METHODOLOGY conserva el ID y
el resultado confirmados; los gates de sesión y crítico deben pasar realmente.
Los contadores detallados por proceso/ID están en el JSON de evidencia.

## Estado y límites

Clasificación de contrato y ruta: **LOCAL_READY**, demostrada en la corrida
estable con los seis escenarios nuevos aprobados. Cada intento sin evidencia válida
sigue devolviendo BLOCKED. No es LAB_READY ni recuperación productiva.

Faltan instalación canónica autorizada, puente SQL privado autenticado definitivo
en LAB, permisos verificados y sesiones A/B reales. openPrivateScope debe enlazar
al rol restringido sin psql/credencial privilegiada en producción. El contrato
de readDurableResult exige un lector privado auténtico que demuestre sus vínculos
y persistencia; los archivos del proveedor simulado no prueban ese contrato real.

No existe recuperación universal del proveedor: UNKNOWN sin evidencia bloquea;
no se inventa idempotencia ni se repiten envíos ambiguos. La coordinación actual
reconcilia resultados durables exitosos HTTP 200 del contrato existente, no
cualquier respuesta 2xx. El worker canónico público continúa siendo de consulta.
