# Etapa 5: PostgreSQL real, laboratorio aislado

## Alcance y entorno

PostgreSQL portable 17.12, sin instalación ni servicio de Windows. Clúster nuevo
`artifacts/postgres-stage5-20261122/data`, sólo `127.0.0.1:55441`.
Base exclusiva `multiplan_recovery_test_stage5`. Autenticación trust sólo en este
laboratorio loopback: NO representa autenticación de producción.
No se ejecutaron los scripts históricos de instalación PostgreSQL. Se invocaron
directamente initdb, pg_ctl y psql del portable existente.

La preparación creó auth.users y auth.uid() sintéticos y plan_runs con UUID PK,
FK nullable ON DELETE SET NULL y RLS. Aplicación desde cero:
1. docs/sql/recovery-checkpoints-v1.supabase.proposed.sql
2. docs/sql/recovery-stage-checkpoints-v1.proposed.sql

No extensión adicional: sha256/convert_to pertenecen a PostgreSQL 17.
Roles owner/executor NOLOGIN, NOBYPASSRLS; esquema privado, tablas con FORCE RLS,
triggers de inmutabilidad, FK e índices del contrato base. El ejecutor no tiene
DML directo ni acceso a funciones auxiliares; usa las funciones autorizadas.
Las conexiones de prueba arrancan como administrador local sólo para SET LOCAL
ROLE: las operaciones verificadas se realizan como executor o authenticated.
Las consultas administrativas sirven para montar fixtures y contar reservas,
no se presentan como demostración de RLS docente.

## Defectos reproducidos y corregidos

En `append_stage_state`:
- Un campo artifact ausente producía SQL NULL y el comparador `<> 'null'::jsonb`
  no rechazaba la reserva. Ahora usa `IS DISTINCT FROM`.
- El lease sólo se comprobaba antes de validar/insertar. Un trigger de prueba
  con pg_sleep permitió demostrar publicación después de su vencimiento.
  Ahora se vuelve a comprobar el reloj y se actualiza la cabecera mediante
  holder/fence/revision/lease vigentes; un fallo revierte también las inserciones.
- CREATE OR REPLACE permite aplicar la corrección de funciones en el laboratorio.

Evidencia de fallos anteriores: artifacts/stage5-defects-before.log.

## Pruebas reales

`tests/stage5-postgres-real.test.mjs`: 13 escenarios, 14 PASS contando el padre,
0 fallos, 0 omitidos. Evidencia: artifacts/stage5-postgres-final.log.

- Dos conexiones independientes compiten: una obtiene lease, otra RECOVERY_BUSY.
- Dos publicaciones con igual revisión: una confirma, otra rechaza revisión vieja.
- Reserva request_id visible desde otra conexión después de COMMIT y antes del
  contador de envío simulado.
- Lease vencido: nuevo holder/fence; publicación del holder anterior rechazada.
- Error posterior a append dentro de la misma transacción: cero checkpoint y
  cero reserva parcial.
- Otro propietario y contexto sin identidad no leen ni adquieren el intento.
  authenticated sólo lee su plan_run; escritura directa del executor denegada.
- Historia inmutable, digest adulterado rechazado, reserva previa obligatoria y
  request_id global único.
- Checkpoint confirmado sobrevive stop/start del único clúster desechable.
- Campo artifact ausente y vencimiento durante publicación rechazan y revierten.
- Versiones diferentes impiden adquirir; resultado completado inmutable.
- Otro proceso Node recupera el mismo request_id PENDING: cero reenvíos.
- Reversión DDL de las dos funciones dentro de BEGIN/ROLLBACK conserva el contrato
  y la tabla unrelated_sentinel. Es ensayo transaccional, NO migración down final.
- Adaptador asíncrono existente, stageMode, contra PostgreSQL real: COMMIT antes
  de envío simulado; error antes de COMMIT impide envío y no deja intento;
  segunda instancia restaura la reserva sin reenviar.

Para repetir contra este clúster ya preparado:
```
$env:MULTIPLAN_STAGE5_POSTGRES='1'
$env:MULTIPLAN_STAGE5_REUSE='1'
node --test tests/stage5-postgres-real.test.mjs
```
El test incluye reinicio exclusivamente del clúster desechable. Sin la bandera,
la prueba se omite explícitamente. La preparación inicial exige base y roles
frescos; no ejecutar contra otra instalación ni cambiar su destino.

## Regresiones

- Pipeline/SessionGraph/Blueprint/Composition + stage recovery: 638 PASS,
  2 omitidas (controles positivos auténticos WORKED de quinto y sexto no existen).
  artifacts/stage5-regressions.log. Las pruebas lab-postgres anteriores, fijadas
  a otra base/puerto, se excluyeron; no se cuentan como ejecutadas esta vez.
- Recuperación/preflight/UI/transporte: 158 PASS,
  artifacts/stage5-directed-regressions.log.
- Deno check y 12 pasos del entrypoint offline: PASS, artifacts/stage5-deno.log.
- npm test y check:v0124: PASS, archivos artifacts/stage5-*.log.
- node --check del nuevo test y git diff --check: PASS.

## Identificadores reales frente a laboratorio

- Composition: lib/v0124/certified-runtime.mjs crea requestId antes de fetch.
- Blueprint: shadow/project-blueprint-v1/provider.mjs crea requestId por intento.
- Authoring/repair/SGS: shadow/pipeline-v1/session-provider.mjs crea request_id en
  call; el retry permitido genera otra operación lógica.
- Familias críticas: session-provider-split-critical.mjs registra PENDING mediante
  recovery.record antes del envío, y consulta el ID original si queda ambiguo.
- stage-recovery.mjs exige protocol.prepare, guarda PENDING y espera persistencia
  antes de invoke. La prueba real confirma la reserva y COMMIT del adaptador.

No se ha demostrado aún que los IDs internos de los tres primeros proveedores
sean los mismos que entrega protocol.prepare en una integración HTTP real.
No sustituirlos con IDs de telemetría ni afirmar idempotencia de GENERATE.
Una reserva PENDING no demuestra aceptación remota: requiere EVIDENCE_READ del
ID original; sin resultado suficiente permanece bloqueada, sin reenvío automático.

## Límites, reversión y decisión

SQL verifica persistencia, identidad contextual, integridad de transporte y
transiciones; no certifica contenido pedagógico. Los validadores y gates reales
siguen siendo obligatorios en el backend al publicar/restaurar artefactos.
La identidad contextual del laboratorio es sintética. Quedan por verificar JWT
real, transporte de auth.uid fiable, roles/grants definitivos y acceso propietario
en Supabase. No se habilitó recuperación en HTTP ni en producción.

Antes de una reversión remota deben inspeccionarse las operaciones existentes:
restaurar el CHECK de familias antiguo no es posible si ya hay reservas de etapas
nuevas. No borrar historia para forzarlo. No se entrega un down destructivo.

GO para preparar una validación aislada y autorizada en Supabase; NO-GO para
activar recuperación productiva. Primero vincular de forma verificable los IDs
reales y establecer el transporte autenticado del propietario. Cualquier cambio
remoto requiere autorización separada. Los servidores 62045/62046 y el UUID real
no fueron modificados ni reiniciados. No hubo llamadas a IA ni Supabase remoto.
