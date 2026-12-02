# Fase 2A — validación REAL en PostgreSQL local, 2026-11-18

## Resultado

**PASS del contrato SQL en PostgreSQL 17.12 local.** No se conectó al pipeline.
No hay verificación de Supabase Auth, roles/políticas desplegados ni DDL real de
plan_runs. GO para integrar/probar un adaptador asíncrono en laboratorio;
NO-GO para activar recuperación de producción.

Evidencia persistida en:
`artifacts/postgres-local-test-20261117/results-cluster-02-20261118-211542-570/`

- `report.json`: 14 procesos/comandos con código de salida 0, tiempos y rutas de logs.
- `validation-summary.json`: resultados y SHA-256 de los archivos SQL.
- `04-sequential.stdout.log` / `.stderr.log`: aplicación del DDL y pruebas SQL.
- `06-session-a.*` / `07-session-b.*`: dos conexiones reales, no mocks.
- `08-durable-register.*`, `09-durable-observe-before-send.*`,
  `10-unique-reservation.*`, `13-durable-observe-after-restart.*`.
- `simulated-dispatch.json`: un envío simulado, posterior al COMMIT observado.
- `postgres-server.log`: escucha sólo 127.0.0.1 y apagados completos.

## Entorno

winget disponible (1.29.380); no se usó su instalador. Se descargó el ZIP oficial
EDB PostgreSQL 17.12, enlazado desde postgresql.org. Sólo se extrajeron bin/lib/share.
ZIP SHA-256: `a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c`.
Es un hash de la descarga, no una firma ni comparación con un checksum externo.

Cluster nuevo `artifacts/postgres-local-test-20261117/cluster-02`, base
`multiplan_recovery_test_20261118`, puerto 55439, listen_addresses=127.0.0.1.
Sin instalador, servicio Windows, cambios de firewall/PATH o credenciales de
producción. Autenticación trust sólo en este laboratorio con datos sintéticos;
no es una configuración para producción. El cluster se detuvo al terminar y se
conservaron sus archivos para inspección; no quedó escuchando.

## Scripts realmente ejecutados

1. `recovery-checkpoints-v1.test.sql`, que incluye el fixture y
   `recovery-checkpoints-v1.proposed.sql` completos.
2. `recovery-checkpoints-v1.concurrent-setup.sql`.
3. `recovery-checkpoints-v1.session-a.sql` y `.session-b.sql` simultáneamente.
4. `recovery-checkpoints-v1.durable-register.sql`.
5. `recovery-checkpoints-v1.durable-observe.sql`, antes del envío simulado y
   nuevamente después de reiniciar PostgreSQL.
6. `recovery-checkpoints-v1.unique-reservation.sql`.

La propuesta SQL se aplicó sin errores de sintaxis ni correcciones funcionales.
SHA-256 del archivo aplicado:
`47d8d541ca8c5c234a849318814b058f1dc9652ef8e0eaa53b37e47638aacd2e`.
Los encabezados antiguos UNEXECUTED indican su estado al redactarlos; este informe
es la evidencia posterior de su ejecución, no una afirmación retroactiva.

## Garantías comprobadas y límites

| Caso | Evidencia PostgreSQL real |
| --- | --- |
| Otro propietario / sin contexto | RECOVERY_FORBIDDEN bajo los roles y RLS propuestos |
| Versión incompatible / revisión esperada obsoleta | Rechazo, sin publicar estado nuevo |
| Checkpoint incompleto, owner/fuentes/grafo incompatibles | Rechazo de los casos preparados |
| Digest incorrecto / versiones inmutables / DML directo | Digest rechazado, UPDATE bloqueado y permisos denegados |
| Fallo después de insertar una reserva | Rollback de checkpoint, cursor y reserva; mismo ID utilizable tras el rollback |
| ID ambiguo sustituido | Rechazo; no habilita un nuevo ID automáticamente |
| Lease vencido / fencing antiguo | Renovación, liberación y publicación antigua rechazadas; nuevo fence monotónico |
| Dos conexiones | Backends 21784 y 28416; B esperó 9909 ms y recibió RECOVERY_BUSY tras el COMMIT de A |
| Reserva global única | Otro intento con el mismo request_id recibió SQLSTATE 23505; su cursor quedó en 0 |
| Barrera antes de envío | Otra conexión observó revisión 1/PENDING/ID original tras COMMIT; sólo entonces el harness escribió el marcador de envío simulado |
| Reinicio | Postmaster 37828 → 10324; el mismo ID y estado PENDING se recuperaron tras arrancar de nuevo |

El único envío simulado es un marcador local; no se hizo HTTP ni se ejecutó
GENERATE/REPAIR/REVIEW remoto. No se reenvió tras el reinicio. Las pruebas no
constituyen una integración end-to-end con runShadowPipeline ni un control de
aprobación curricular. Tampoco prueban durabilidad ante pérdida eléctrica,
failover, aislamiento distinto de la configuración probada o caída de red en COMMIT.

La implementación de auth.uid del fixture lee un contexto GUC sintético. Se
ejecutaron realmente RLS y permisos PostgreSQL, pero **no** se verificó un JWT,
getUser, la sesión de un docente ni el esquema/políticas de Supabase desplegados.
Un backend confiable debe establecer ese contexto desde autenticación verificada;
un owner/GUC declarado por el cliente no es prueba de propiedad.

El digest de bytes y las vinculaciones SQL no sustituyen los hashes canónicos ni
los gates de fase 1. Un servidor autorizado que envíe contenido alterado con un
digest nuevo correcto requiere esos controles de aplicación antes de reutilizarlo.

## Errores encontrados

No hubo errores demostrados del contrato SQL. Hubo incidencias del entorno/harness:

- Descarga inicial interrumpida: se reanudó el ZIP y se comprobó su lectura completa.
- initdb dentro del sandbox encontró un error de token restringido. Se conservó
  cluster-01 sin utilizar y se inicializó cluster-02 con el usuario normal, sin UAC.
- La política de scripts bloqueó el primer intento. Se autorizó Bypass sólo para
  el proceso del harness, sin cambiar la política persistente del equipo.
- El helper no retenía el Handle del proceso corto y obtuvo ExitCode=null aunque
  pg_ctl arrancó correctamente. Se corrigió la captura, se detuvo exclusivamente
  ese PostgreSQL identificado y la ejecución completa posterior pasó.

## Reproducción y siguiente integración

Harness: `scripts/test-recovery-postgres-local.ps1`. Para una ejecución nueva usa
un ClusterName nuevo (`cluster-03`, etc.); no elimina ni reinicializa clusters o
bases previos. Sólo administra el binario, puerto y data_directory de este
laboratorio, valida PID/ruta y detiene el servidor en finally. No descubre cadenas
de conexión remotas. El Bypass, si hace falta y se autoriza, es sólo por proceso.

Pendiente antes de uso real:

1. Verificar DDL, tipos, unicidad, propiedad del run y políticas reales; provisionar
   roles internos y autenticar la sesión en un backend confiable.
2. Adaptar el mismo controlador de fase 1 a I/O awaitable con COMMIT confirmado,
   heartbeat y fencing. No conectar un adaptador que devuelva Promises ignoradas.
3. Probar ese adaptador con los compiladores/gates existentes, reinicios, dos
   instancias y contadores de cero regeneraciones; probar COMMIT ambiguo y pérdida
   de lease mientras hay HTTP en vuelo, sin reenviar una operación ambigua.

Servidor MULTIPLAN PID 6492 conservado con su inicio de 2026-11-16 20:29:09.
Sin cambios en prompts, WORKED V2, pipeline, artefactos históricos o Supabase remoto.
Sin commit/push/deploy.
