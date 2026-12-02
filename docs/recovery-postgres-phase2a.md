# Fase 2A — contrato transaccional PostgreSQL propuesto

**Actualización 2026-11-18:** la propuesta ya se ejecutó con PostgreSQL 17.12 local.
Ver [resultados reales](recovery-postgres-phase2a-results-20261118.md).
El resto de este documento conserva el diagnóstico anterior a esa ejecución.

**PREPARED / UNEXECUTED. NO-GO para conectar a fase 1.**

## Evidencia de esquema y autenticación

No existe DDL de `plan_runs`, migraciones ni configuración de PostgreSQL en este
checkout. Lo comprobado son consumidores, no el esquema remoto:

- `supabase/functions/persist-final-plan-snapshot-v1/index.ts:34`: verifica token
  mediante `db.auth.getUser(token)`; usa el id devuelto, no un owner del cuerpo.
  En la línea 44 consulta `plan_runs.run_id,user_id,validator_json`, filtrando por
  run_id y ese userId. El formato de runId se valida como UUID en ese handler.
- `supabase/functions/pedagogical-review-cache-v1/index.ts:34,46`: mismo mecanismo
  de sesión y propiedad. No demuestra tipos SQL, índices, políticas ni unicidad.
- La ruta local sólo exige autorización Bearer y la transporta. No hay todavía
  un contexto verificado de propietario para el backend de recuperación.
- El endpoint Blueprint de evidencia utiliza una clave privilegiada compartida;
  no es el backend autorizado por docente que necesita este contrato.

No se encontró psql/postgres/initdb/pg_ctl/Docker/Supabase CLI en PATH, instalaciones
en sus rutas habituales, proceso PostgreSQL ni listener local observado en
5432/54322. No se inspeccionaron cadenas de conexión, variables secretas ni bases
remotas. Esto indica que no hay un entorno de prueba disponible para esta tarea;
no demuestra la ausencia de cualquier instalación en una ubicación desconocida.

## Archivos entregados

- `docs/sql/recovery-checkpoints-v1.proposed.sql`: propuesta, no migración aplicada.
- `docs/sql/tests/recovery-checkpoints-v1.fixture.sql`: contrato sintético de esquema.
- `docs/sql/tests/recovery-checkpoints-v1.test.sql`: casos secuenciales reales de SQL,
  preparados pero no ejecutados.
- `docs/sql/tests/recovery-checkpoints-v1.concurrent-setup.sql` y
  `session-a.sql` / `session-b.sql` con el mismo prefijo: prueba con dos conexiones.

No se creó un historial de migraciones Supabase: falta CLI y no se aplicó DDL.
El script exige una base desechable cuyo nombre empiece por
`multiplan_recovery_test_`. Requiere verificar `plan_runs.run_id/user_id` de tipo
UUID, unicidad del run_id, RLS habilitado y `auth.uid()` existente. Si los tipos
reales difieren, se debe adaptar explícitamente la propuesta, no hacer coerción.
El fixture exige base vacía; su DDL **no representa un esquema real recuperado**.

## Esquema mínimo

Schema privado `multiplan_recovery`, sin exposición por Data API:

| Tabla nueva | Propósito |
| --- | --- |
| attempts | Propietario, run_id existente, attempt_id, fuentes completas, bindings/versiones inmutables; cursor de revisión, fencing y lease |
| checkpoints | Texto completo por revisión inmutable, hash SHA-256 de sus bytes UTF-8, fencing y fecha; PK intento/revisión |
| operations | Reserva inmutable y globalmente única del request_id, familia, intento, input_hash, versión y operación sustituida cuando procede |

No se supone una columna `project_id` en plan_runs. El anclaje de propiedad es un
run_id que **debe existir y pertenecer al usuario**. attempt_id es una identidad
nueva del contrato de almacenamiento, no un request_id de Gemini. La integración
debe establecer el vínculo entre el proyecto del runtime y ese registro; no puede
confundir run_id con composition_id, base_run_id o blueprint_id.

Las fuentes completas quedan fijadas al registrar el intento, junto con hashes
esperados, Composition y grafo/revisión. Un grafo reparado diferente invalida esa
unidad de recuperación y requiere otro registro; no puede reemplazar resultados
anteriores dentro de las mismas vinculaciones.
El critical_input_hash se fija también en el registro: las tres familias deben
referirse al mismo request de claims construido por las funciones existentes.

## Autorización

- Sin parámetro owner libre en las operaciones SQL. Se obtiene de `auth.uid()`.
- Esto NO verifica JWT criptográficamente. El futuro servidor debe ejecutar
  getUser sobre la sesión, comprobar el usuario y establecer el contexto de una
  conexión DB confiable **dentro de una transacción**, limpiándolo al finalizar.
  No copiar un subject, cabecera o GUC procedente libremente del navegador.
- `multiplan_recovery_executor` es NOLOGIN, sin permisos de tabla, y sólo recibe
  EXECUTE de las operaciones públicas de este contrato. No se conceden permisos
  a PUBLIC, anon ni authenticated. La membresía de una conexión backend dedicada
  no está provisionada y no debe otorgarse a roles de navegador.
- Funciones SECURITY DEFINER sólo en schema privado, search_path fijo, dueño
  NOLOGIN/NOBYPASSRLS. Se justifican para evitar DML directo que eluda el protocolo.
  RLS ENABLE/FORCE en tablas nuevas, propiedad contrastada contra plan_runs, y una
  política SELECT estrecha en plan_runs exclusivamente para ese dueño interno.
- El permiso REFERENCES(run_id) sólo permite crear el FK; no concede escritura
  de plan_runs. No se agregan columnas ni se cambia su modelo existente.
- Privilegios del dueño, políticas reales, gateway, membresías y acceso de los
  roles de navegador necesitan revisión en una instancia antes de utilizarlos.

Un GUC no es una credencial: cualquier cliente SQL con acceso suficiente puede
declararlo. La seguridad depende de que sólo el backend autenticador pueda acceder
al rol executor. La propuesta no afirma resolver ese límite sin provisionarlo.

## Operaciones atómicas

| Función | Contrato |
| --- | --- |
| create_attempt | Deriva owner, comprueba run propio y registra bindings/versiones/fuentes inmutables |
| read_state | Lee cursor y payload en una sola sentencia, autoriza y comprueba hash de bytes; no adquiere lease |
| acquire | Bloquea fila con FOR UPDATE; compara revisión/bindings/versiones; falla si ocupado; incrementa fence al adquirir o recuperar lease vencido |
| renew | Exige titular, fencing, revisión y lease vigente; nunca revive uno ya vencido |
| append_state | Exige lease y revisión esperada; publica versión completa, reservas de operaciones y cursor dentro de la misma transacción |
| release | Exige lease vigente y fencing actual; limpia titular e incrementa fencing |

clock_timestamp del servidor de base de datos decide la expiración. Se vuelve a
comprobar al escribir el cursor. No hay locks en memoria ni transacciones abiertas
durante llamadas HTTP. Un trabajador antiguo no puede escribir, renovar o liberar
con el fencing anterior después de adquirir otro trabajador.

Un checkpoint INITIALIZING puede conservarse sin snapshot, con familias vacías,
pero no es reanudable. Una vez existe snapshot completo no puede volver a null.
La estructura se conserva como el wrapper de fase 1 `{data,digest}`; el texto
original no se reformatea. DB añade un hash de bytes distinto al hash canónico JS.

El payload puede contener un resultado crítico FAIL: COMPLETED significa respuesta
recibida, nunca aprobación. SQL valida forma, vinculaciones, inmutabilidad y
transiciones; **no evalúa suficiencia pedagógica ni sustituye gates**.

## Barrera de durabilidad y operaciones ambiguas

1. Registrar PENDING con request_id/input_hash/familia/versión en append_state.
2. Esperar confirmación de **COMMIT**. Un RETURNING dentro de una transacción aún
   abierta no basta. Si la confirmación es ambigua, leer el estado/reserva antes
   de actuar; no generar otro ID ni enviar nuevamente por suposición.
3. Sólo el trabajador que registró la operación y conserva el lease puede enviarla.
   Un trabajador reanudado encuentra PENDING/ACCEPTED y únicamente lee result por
   el ID ya registrado, incluso si el envío original quizá nunca ocurrió.
4. ACCEPTED preserva el ID. No puede eliminarse una familia ni sustituirse un ID
   ambiguo. COMPLETED y FAILED son terminales inmutables para ese ID.
5. Un nuevo ID sólo se registra tras FAILED con provider_status 429/500/502/503/504,
   y autorización explícita del servidor mediante p_allow_retry. No hay retry
   automático ni sustitución por una validación curricular fallida.
6. Después de validar y recuperar respuestas se usan los mismos gates de fase 1.

La BD no impide que código externo haga HTTP sin respetar este protocolo. La
garantía end-to-end necesita la futura integración asíncrona y sus pruebas. El
fencing no cancela HTTP ya en vuelo ni crea idempotencia del proveedor.

## Integridad: alcance preciso

SQL calcula y comprueba el hash de bytes persistidos; bloquea UPDATE/DELETE sobre
versiones y reservas; compara fuentes completas y bindings contra el registro
inmutable. No recalcula el hash canónico JavaScript de cada artefacto ni verifica
que una afirmación remota PASS sea verdadera. Esos controles siguen en fase 1,
antes de reutilizar el checkpoint y de aprobar los gates.

Un servidor autorizado que envíe contenido nuevo con hash de bytes correcto no es
un ataque detectado únicamente por ese hash; debe pasar los validadores existentes.
Administradores DB y el backend confiable son parte de la frontera de confianza.
Los errores deben convertirse a códigos seguros y las consultas deben usar
parámetros, sin registrar payloads/SQL con datos internos en navegador o logs.

## Pruebas preparadas y resultados reales

**PostgreSQL ejecutado: NO. Sintaxis PL/pgSQL, privilegios, RLS y concurrencia:
PENDIENTES. No se sustituyeron con mocks ni se contó como PASS inspeccionar SQL.**

El script secuencial prepara: propietario distinto/sin contexto; versión obsoleta;
segunda adquisición ocupada; revisión antigua; digest incorrecto; snapshot
incompleto; fuentes/grafo/owner alterados; error después de insertar reserva con
rollback de cursor/checkpoint; ID ambiguo no sustituible; terminal inmutable;
lease vencido; adquisición por nuevo trabajador; fencing antiguo; DML directo
denegado e inmutabilidad incluso frente a UPDATE administrativo normal.

Para una futura base desechable y una conexión de prueba ya configurada sin
exponer credenciales (NO ejecutado en esta fase):

```powershell
psql -X -v ON_ERROR_STOP=1 -f docs/sql/tests/recovery-checkpoints-v1.test.sql
psql -X -v ON_ERROR_STOP=1 -f docs/sql/tests/recovery-checkpoints-v1.concurrent-setup.sql
# Dos conexiones independientes: iniciar B cuando A emita la barrera indicada.
psql -X -v ON_ERROR_STOP=1 -f docs/sql/tests/recovery-checkpoints-v1.session-a.sql
psql -X -v ON_ERROR_STOP=1 -f docs/sql/tests/recovery-checkpoints-v1.session-b.sql
```

La conexión no se descubre automáticamente desde variables de producción. Los
scripts requieren un cluster desechable: los roles PostgreSQL son globales al
cluster y los nombres nuevos abortarán si ya existen. No contienen DROP ni
truncado. La espera de sesión A es únicamente una barrera de test.

Estos casos usan payloads sintéticos de almacenamiento, no planes aprobables ni
sesiones/JWT auténticos. Probarlos no demostraría por sí solo autenticación real,
durabilidad ante caída eléctrica, failover o bloqueo repartido sobre otra topología.
La prueba de dos procesos tras un reinicio y la pérdida de confirmación COMMIT
requieren también un harness real del adaptador futuro; no se declaran cubiertas.

## Cambios mínimos posteriores de integración (NO realizados)

1. Provisionar y probar backend/roles/políticas reales; verificar DDL y propiedad
   de un run existente. No exponer esta API interna al navegador.
2. Volver awaitables io.read/io.write y los métodos que los usan en el mismo
   localReviewRecovery; esperar cada transición antes de fetch, conservando el
   adaptador local. No devolver Promises que el controlador síncrono ignore.
3. Registrar el intento cuando se conozcan grafo y bindings completos; resolver
   explícitamente la escritura INITIALIZING de fase 1, que hoy ocurre antes de
   conocer esos bindings. No omitir silenciosamente una barrera de persistencia.
4. Integrar adquisición, heartbeat, fencing, commit confirmado y liberación;
   cualquier pérdida de lease detiene nuevos envíos, sin reenviar IDs ambiguos.
5. Validar hashes canónicos/versiones/identidad y ejecutar gates existentes; probar
   reinicio y dos instancias con contadores de cero regeneraciones anteriores.

Decisión: **GO para ejecutar/revisar el contrato en PostgreSQL aislado cuando esté
disponible; NO-GO para conectarlo al pipeline todavía.** Código del pipeline,
prompts, WORKED V2, artefactos y servidor PID 6492 se conservaron sin cambios.

Referencias públicas consultadas (sin acceso al proyecto Supabase):
[bloqueos PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html),
[funciones y permisos](https://www.postgresql.org/docs/current/sql-createfunction.html).
