# Prueba local de la referencia curricular R5

## Artefacto probado

- Archivo: `artifacts/multiplan-curriculum-schema-reference-20261201.sql`
- Copiado byte por byte desde `Downloads/multiplan_curriculum_schema_reference.sql`.
- SHA-256: `583b387403dd9b93344286893dd1123367fc68a799f17f2760bba76cc819b675`.
- Contiene `BEGIN` y termina en `ROLLBACK`; permanece como referencia transaccional, no como migración instalable.

## Entorno y resultado

- PostgreSQL portable 17.12 del repositorio.
- Clúster temporal aislado, `listen_addresses=127.0.0.1`, puerto 55461.
- Roles locales sintéticos `anon` y `authenticated`, sin login; no se consultó Supabase.
- Ejecución literal del archivo: `PASS`, alcanzó `ROLLBACK`.
- Segunda ejecución sobre copia temporal con aserciones previas al rollback: `PASS` para 4 tablas, 15 constraints, 14 índices (incluidos los respaldados por constraints), 4 políticas SELECT, RLS en las cuatro tablas, sin SELECT para `anon`, SELECT para `authenticated`, sin INSERT para `authenticated`, y ausencia de DDL de la secuencia.
- Después del rollback: cero objetos de referencia en `public`.
- Se detuvo únicamente el proceso temporal y se eliminó su directorio temporal; puerto 55461 quedó sin listener.

## Diferencias y límites

- Las columnas que consume `createSupabaseCurriculumLookup` están presentes en las cuatro tablas; la referencia incluye además columnas que el productor no consulta.
- `ltg_project_activities_id_seq` se documenta como existente en producción, pero no está creada en esta referencia. No se infirieron su owning column, default, parámetros ni ACL.
- El SQL propone grants LAB restringidos; no reproduce las ACL más amplias de producción, especialmente en `ltg_project_activities`.
- La referencia no establece propietarios: el owner en una instalación será quien ejecute el DDL. La estrategia de owner/roles de LAB requiere aprobación y mapeo explícitos.
- No se validó el cierre de dependencias externas ni la procedencia editorial/importación de las filas. No se probaron ni copiaron datos.

## Reproducción

El artefacto exacto se ejecutó con `psql -X -w -h 127.0.0.1 -p 55461 -U postgres -d postgres -v ON_ERROR_STOP=1 -f artifacts/multiplan-curriculum-schema-reference-20261201.sql`. El clúster temporal fue destruido tras la prueba. Para validar el estado intermedio, la segunda pasada insertó aserciones solo en una copia temporal antes del `ROLLBACK`; el artefacto de referencia no se alteró.
