# Etapa 7 cerrada: validación local integrada del esquema completo

Leer este informe antes de los informes históricos conservados en el paquete.
Sus advertencias de DDL ausente quedan resueltas por esta validación. No se
modificó la migración aprobada ni el SQL suministrado.

## Entradas verificadas

- Fuente: `C:\Users\Sanchez O\Downloads\multiplan_plan_runs_ddl_completo_20261122.sql`.
  Copia byte a byte: `plan_runs.full.source.sql`.
  SHA-256: `ffc4af45eff1690595e76f6cf18fd56332c62ff8012ec95ebbc3012eab41a9b5`.
- ZIP aprobado: `recovery-stage7-helper-final-20261122.zip`.
  SHA-256: `87c62f3727e26f579a7e02ded70ec79a3c70373e0401957024bec2b8a526ca79`.
- `migration.sql` se extrajo de ESE ZIP y se aplicó sin reconstruirlo desde los
  borradores ni cambiarlo. El manifiesto original sigue incluido sin alteración.
- Motor: PostgreSQL portable 17.12, sólo `127.0.0.1:55443`, sin servicio Windows.
  Cluster desechable: `artifacts/postgres-stage7-integrated-20261122/data`.
  Base: `multiplan_recovery_test_managed_grants`.

## Entorno y compatibilidad comprobados

Se simularon auth.users, auth.uid y los roles anon/authenticated/service_role.
Un propietario Auth separado concede USAGE/EXECUTE SIN GRANT OPTION al instalador
NOSUPERUSER. El instalador aplica primero el DDL completo y luego la migración.
No se usa un fixture mínimo de plan_runs ni se agregan columnas ficticias.

El DDL suministrado conserva sus 16 columnas (tipos, defaults, nulabilidad y
comentarios), 3 restricciones, 5 índices, función touch, trigger, RLS, política
docente y grants de tabla. Los catálogos before/after son idénticos en esas
definiciones; se verifican por separado los SELECT/REFERENCES limitados añadidos
al propietario de recuperación. La nueva política privada es la prevista.

Las 13 funciones privadas, 4 políticas de RECUPERACIÓN y 19 restricciones PRIVADAS
coinciden exactamente con expected-database-catalog.json, incluidos ACL, dueño y
search_path. La política docente original de plan_runs es adicional: NO son sólo
cuatro políticas en toda la base. Las tres restricciones de plan_runs también
son adicionales a las diecinueve privadas.

Se probaron NOT NULL de input_json/request_hash, defaults, status_check,
actualización automática de updated_at y FK ON DELETE SET NULL. El usuario A
lee sólo su fila; B sólo la suya; el registro huérfano es invisible; lecturas
privadas cruzadas o sin identidad son rechazadas. El esquema privado no concede
acceso a anon/authenticated/service_role; mantiene FORCE RLS y roles NOLOGIN.

## Pruebas y evidencias

El resumen final verificable es `integrated-results.json`. El empaquetador exige
los logs terminados, cero fallos y las cantidades exactas antes de producirlo:

- `tests/stage7-full-schema-postgres.test.mjs`: 11 PASS (10 escenarios + contenedor).
- `tests/stage7-empty-sub-postgres.test.mjs`: 7 PASS, conexiones independientes.
- Transacciones PostgreSQL: 14 PASS (13 escenarios + contenedor).
- Operaciones/adaptadores PostgreSQL: 12 PASS (11 escenarios + contenedor).
- Regresiones de pipeline/contratos: 673 PASS, 2 omitidas, cero fallos.
- Deno check PASS; test PASS con 12 pasos; npm test y check:v0124 PASS.
- Node --check de los scripts nuevos y git diff --check PASS.

Las dos omitidas pedagógicas siguen identificadas y no se presentan como
certificación curricular. Las respuestas de IA son simuladas, nunca remotas.

Se verificaron concurrencia de conexiones independientes, una sola adquisición,
revisión obsoleta, fencing, lease vencido, rollback sin publicación parcial,
inmutabilidad y adulteración, COMMIT antes de cada envío simulado, cero envíos
tras COMMIT fallido, UNKNOWN sin reenvío, respuesta tardía y recuperación tras
reiniciar realmente el PostgreSQL desechable (NO MULTIPLAN).

La prueba de respuesta tardía inicialmente falló dos veces con lease artificial
de 1 segundo: las conexiones psql no completaron de forma fiable la preparación
antes de expirar. La copia de laboratorio usa 5 segundos y espera REAL de 5,2
segundos para probar expiración; conserva todas las aserciones. No cambió SQL,
adaptadores ni tiempos de producción. Los logs de los dos fallos se conservan:
`artifacts/stage7-integrated-operations-first-run.log` y
`artifacts/stage7-integrated-operations-isolated-1s.log`.
No se contabilizan esos intentos como PASS. Las copias exactas de los tests
ejecutados se incluyen como referencias; se ejecutan desde este checkout.

Los logs finales están en `artifacts/stage7-integrated-*.log`; sus SHA-256 se
registran en integrated-results.json. Las huellas vuelven a comprobarse DESPUÉS
de todas las pruebas transaccionales, antes de empaquetar.

## Decisión y uso del paquete

GO para instalar el contrato aprobado en MULTIPLAN-LAB `uttzuegoegquowakyfoh`,
con autorización remota separada y verificando las precondiciones del RUNBOOK.
La validación LOCAL pendiente de Etapa 7 queda cerrada si el resumen final es
LOCAL_INTEGRATED_PASS. No hay autorización implícita de SQL remoto en esta tarea.

No ejecutar el bootstrap Auth sintético en Supabase. `plan_runs.full.source.sql`
es el DDL suministrado, sólo aplicable si la tabla no existe en el destino aislado.
Si ya existe, no sustituirla ni borrarla: comprobar su catálogo contra el DDL.
La migración exige plan_runs vacío y esquema/roles de recuperación frescos; ante
fallo se detiene sin efectos parciales. Mantener worker NOLOGIN y generación
deshabilitada; usar rollback-disable.sql para cuarentena sin borrar historial.

Esta ejecución NO demuestra Auth/JWT/RLS contra Supabase real. La autenticación
se simuló y los GUCs SQL no verifican JWT. El worker privado deberá verificar JWT
y propietario mediante el mecanismo existente antes de establecer claims locales.
No se habilita recuperación productiva ni WORKED V2. No hay nuevas garantías de
idempotencia de Gemini: UNKNOWN continúa bloqueando reenvíos automáticos.

No se tocaron 62045/62046, Supabase, Railway ni artefactos históricos; no hay
commits, push, llamadas reales de IA ni SQL remoto. El manifiesto integrado liga
todos los archivos añadidos y el manifiesto original; no contiene credenciales.
