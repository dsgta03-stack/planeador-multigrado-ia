# Stage 7: candidato de esquema aislado para LAB

## Alcance

El candidato generado en `artifacts/stage7-isolated-schema-candidate-20261124-r4/migration.sql` instala un namespace Stage 7 separado. No renombra, modifica ni reutiliza `multiplan_recovery`, y no crea políticas, grants, FK ni triggers sobre `public.plan_runs` o `auth`. No está instalado en Supabase.

La migración se deriva de las fuentes SQL certificadas de checkpoints, operaciones, contexto canónico y bundle. SHA-256 de `migration.sql`: `0dd27249ff1dd6d388771123a7e61c297814b125c9d5ad223dc540990a3e3274`. El manifiesto registra el hash y digest de fuentes.

## Cambios mínimos respecto al esquema existente

- Usa un esquema, propietario `NOLOGIN` y ejecutor `NOLOGIN` nuevos; los objetos nuevos tienen propietario aislado y RLS habilitada y forzada.
- `run_bindings` sustituye el FK/policy directo a `public.plan_runs`. El worker privado sólo lo crea después de validar Supabase Auth y hacer una lectura del `run_id` usando el mismo JWT y la RLS ya existente.
- El nuevo ejecutor recibe `USAGE` del esquema y `EXECUTE` de las RPC permitidas; no recibe `SELECT` sobre tablas privadas, `auth` ni `public.plan_runs`, ni `BYPASSRLS`.
- La lectura inicial de un contexto inexistente devuelve `NULL` al worker autenticado. Un bundle no existente o ajeno sigue siendo rechazado; revisión cero no fabrica checkpoints.
- La instalación crea roles separados y concede temporalmente al instalador `SET` sobre el dueño aislado y `CREATE` en la base para que éste cree su esquema. Ambos permisos se revocan antes del `COMMIT`. El worker no recibe esos permisos.
- Los estados de lease, revisión, fencing, operaciones y gates proceden del SQL existente, con nombres de esquema transformados; no se desactiva RLS.

## Límite de confianza

PostgreSQL no valida por sí solo la firma JWT de Supabase. `verified_actor_uid()` lee claims locales de transacción. Sólo el worker privado puede abrir la transacción del ejecutor y debe verificar Auth, propietario y la consulta RLS de `plan_runs` con el mismo JWT en cada operación externa. Los identificadores declarados por el navegador no prueban propiedad. Una toma de control del worker o de sus credenciales de conexión rompería esa frontera; este riesgo no se resuelve con el SQL.

La consulta de Auth/RLS y la transacción PostgreSQL no comparten una transacción distribuida. Existe una ventana TOCTOU entre verificar `plan_runs` y crear el binding privado. Los datos siguen aislados por el propietario del binding, pero no se demuestra atomicidad de propiedad respecto de una modificación concurrente de la fila pública. Supabase-LAB debe revisar si el flujo existente hace inmutable la propiedad o si acepta esa limitación.

## Validación local

PostgreSQL local 17.12, en una base nueva `template0`, con `auth.users`, `auth.uid()` y `public.plan_runs` sintéticos, RLS forzada y dos identidades ficticias. La fixture no contiene datos ni sesiones de Supabase reales.

- `tests/stage7-isolated-schema-postgres.test.mjs`: 4/4 PASS — configuración de roles, RLS, aislamiento A/B, falta de privilegios de lectura del ejecutor y transporte al esquema aislado.
- `tests/stage7-isolated-schema-e2e-postgres.test.mjs`: 3/3 escenarios PASS — recuperación por propietarios A y B desde procesos independientes, competidor concurrente, gates existentes. Incluye tres pruebas importadas omitidas por bandera; no cuentan como PASS.
- `tests/stage7-process-recovery-postgres.test.mjs` con el namespace local: 15/15 PASS — pérdida de respuesta, crash, PENDING/UNKNOWN, 503, fallo de escritura, fencing/lease vencido, propietario, hash/versiones, contexto corrupto/ausente y rechazo del gate.

Las evaluaciones de proveedores son simuladas. Estos resultados validan el contrato técnico y la ejecución de gates, no suficiencia curricular auténtica.

`migration.local.sql` en el directorio r4 es una variante exclusivamente local con nombres temporales para evitar colisión de roles globales del clúster de pruebas. No se debe desplegar. El único SQL candidato para revisión remota es `migration.sql` y aún requiere autorización separada.

## Bloqueos antes de instalar en LAB

1. Verificar, sin conceder privilegios al worker, que el instalador autorizado puede crear los roles nuevos, concederse temporalmente `SET` sobre el propietario recién creado y conceder `CREATE` de base al dueño; la migración falla cerrada si no puede.
2. Adaptar y auditar un worker nuevo e independiente para usar el schema y rol ejecutor aislados. El worker v18 y el transporte actual de v18 permanecen intactos y apuntan al namespace anterior.
3. Resolver/revisar la ventana entre Auth + consulta RLS y la escritura del binding; no se prueba garantía transaccional conjunta.
4. Revisar la migración y el hash con el administrador de LAB antes de ejecutar cualquier SQL remoto.

## Decisión

**NO-GO para instalación remota por ahora.** La migración está validada en PostgreSQL local y no requiere modificar objetos existentes. No se ha verificado la capacidad del instalador de Supabase-LAB para el grant temporal requerido, ni existe aún un worker nuevo conectado al namespace aislado, y la propiedad externa no es atómica con el binding privado. **GO** para revisión técnica del SQL candidato; no para ejecutarlo.
