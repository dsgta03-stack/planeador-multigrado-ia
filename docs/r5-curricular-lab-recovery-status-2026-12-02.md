# Recuperación curricular en LAB: dependencias y estado

## Evidencia de fuente

Los archivos recuperados se extrajeron del árbol del PR #12, commit
`fa075c775dfcf1d41b23f04ed4981044af11bb17`. El manifiesto
`recovery/curricular-source/source-manifest.json` guarda Git blob SHA-1 y
SHA-256 por archivo; los once archivos fuente locales coinciden byte por byte
con el árbol del PR. El commit del README documenta que los
códigos de Edge fueron observados en producción como versiones 22, 19 y 17,
pero esas versiones no son despliegues LAB.

## Dependencias SQL confirmadas en el código recuperado

| Rutina | Dependencias efectivas |
| --- | --- |
| `retrieve_case_candidates_v3_problem_first` | `public.pda` (`fts`, identificador, grado, fase, campo, textos, activo y verificación); `public.pda_metadata` (`metadata_fts`, dominios/acciones/ejes `text[]`, potencial multigrado, versión y estado de revisión); `public.project_pda`; `public.projects_ltg`; configuración FTS `spanish`; funciones integradas de PostgreSQL para tsquery/tsvector, ranking y JSONB. |
| `evaluate_pda_relevance_lab_v2` | `pda`, `pda_metadata` y `retrieve_case_candidates_v3_problem_first`; recalcula ponderaciones IDF. |
| `evaluate_pda_relevance_lab_v3` | v2 y `pda_metadata`; aplica reglas semánticas recuperadas. |
| `evaluate_pda_relevance_lab_v4` | v3; expande términos de la problemática antes de puntuar. |
| `projects_for_pda` | `project_pda` y `projects_ltg`; limita a vínculos y proyectos activos. |
| `evaluate_pda_relevance_lab_v1` | Rutina antigua independiente; no está en la cadena v4 y se excluye de la instalación propuesta. |

El SQL usa funciones integradas de PostgreSQL; el código recuperado no muestra
una extensión no estándar. `pda.fts` y `pda_metadata.metadata_fts` deben estar
materializados con el mismo corpus/normalización que el original y respaldados
por índices GIN. No se recalculan ni se inventan durante la importación.

## Brechas que impiden completar la búsqueda

- El DDL de `pda_metadata` ya está recuperado en
  `recovery/curricular-source/sql/pda_metadata.schema.reference.sql`: 14
  columnas, `metadata_fts` STORED generada, PK `pda_id`, FK a `pda(pda_id)` con
  CASCADE, índice GIN y RLS habilitado sin políticas. La referencia documenta
  grant de tabla a `service_role`; la candidata LAB no lo copia.
- El DDL exacto es compatible estáticamente con el esquema LAB instalado:
  `public.pda.pda_id` es `text` y clave primaria. La candidata comprueba además
  RLS, propietario, tipos/defaults, PK/FK, índice y grants. No fue posible
  contrastar el catálogo LAB actual por conexión remota en esta sesión.
- Para que los candidatos Edge consulten usando JWT docente, la candidata LAB
  agrega únicamente `SELECT` a `authenticated`, revoca los demás ACL y añade
  una política que limita filas a PDA activos y verificados. La función SQL
  candidata exige esa política exacta y `SECURITY INVOKER`; no se desactiva RLS.
- No se recuperó el conjunto completo de filas. El exportador preparado exige
  el origen `dvcrwzxznuqongutnifn`, TLS `verify-full`, y los conteos
  1333/1333/427/1418. `psql` no está instalado/configurado y la consulta de
  lectura `supabase db query --remote=dvcrwzxznuqongutnifn --read-only` falló
  con `HttpClientError: Transport error`; sin JSON real no hay SQL de
  importación, hash de payload ni respaldo/importación LAB.
- LAB ya contiene la muestra provisional y filas de prueba. El importador
  propuesto solo inserta faltantes idénticos; aborta ante filas extra o
  diferencias, y nunca actualiza ni borra. Es probable que las filas
  provisionales requieran comparación exacta antes de llegar a los conteos
  totales; no se limpian automáticamente.
- No había `psql` disponible ni un PostgreSQL local escuchando en 5432/55449.
  No se aplicó SQL local o remoto en esta intervención.

## Seguridad de los Edge candidates LAB

Los códigos recuperados de evaluación y materiales usaban `verify_jwt=false`,
un cliente `service_role` para consultas y detalles crudos de errores. Los
candidates nuevos preservan la lógica pedagógica, pero requieren
`verify_jwt=true`, validan el bearer con Auth, fijan la URL al proyecto LAB y
usan una clave anon/publicable con el mismo JWT en el cliente PostgREST para que
RLS aplique. El helper rechaza claves `sb_secret_*` y JWT con claim de rol
`service_role`. La función de metodología ahora tiene esa misma autenticación.
Los errores hacia el cliente están sanitizados y el CORS ya no usa `*`.

La búsqueda solo debe entrar por el proxy actual, que reenvía la sesión docente.
No se agregaron rutas, RPC ni usos de `service_role`. La llamada a Gemini
requiere el secreto ya gestionado en el entorno de funciones; ninguna prueba de
esta sesión la invocó.

## Artefactos locales preparados

- `docs/sql/r5-curricular-source-readonly-preflight.sql`: consulta columnas,
  defaults, owners, RLS, constraints, índices, policies, privilegios,
  secuencias, triggers y dependencias; estadísticas de estado agregadas.
- `docs/sql/r5-curricular-source-export-readonly.sql` y
  `scripts/curricular/export-r5-curricular-catalog-readonly.ps1`: exportación
  de solo lectura, transacción `REPEATABLE READ READ ONLY`, origen fijado y
  TLS `verify-full`; solicita la contraseña con `psql -W`, nunca la guarda.
- `scripts/curricular/verify-and-build-r5-catalog.mjs`: valida conteos, forma
  contra el esquema exportado, claves, cardinalidad PDA/metadata, relaciones y
  estados; produce SHA-256 de archivo y del payload JSON normalizado. La
  normalización es UTF-8 sin BOM, claves recursivas en orden lexicográfico,
  filas ordenadas por PK y JSON compacto.
- `artifacts/r5-curricular-lab-functions-v1-proposed.sql`: instala únicamente
  las cinco rutinas requeridas, en transacción, como `SECURITY INVOKER`, revoca
  `PUBLIC`/`anon`/`service_role` y da `EXECUTE` a `authenticated`. Exige la
  estructura y política de metadata propuestas antes de crear RPCs. Es
  candidato, no migración ejecutada.
- `scripts/curricular/build-r5-pda-metadata-lab-migration.mjs` y
  `artifacts/r5-curricular-lab-pda-metadata-v1-proposed.sql`: derivan el DDL
  del SHA-256 verificado y aplican una política LAB específica para lectura de
  metadata asociada a PDA activos/verificados; no copian el grant amplio del
  origen. No crea ni modifica filas curriculares.
- `scripts/curricular/build-r5-curricular-functions-sql.mjs`: reconstruye ese
  SQL únicamente desde los cinco archivos recuperados requeridos.
- `scripts/curricular/prepare-lab-edge-candidates.mjs` y los tres directorios
  `supabase/functions/{evaluate-pda-gemini-lab,generate-teaching-material-lab,recommend-methodology-v1}`:
  candidatos aislados con versiones de SDK fijadas y `verify_jwt=true`.

El importador generado también exige el marcador de sesión
`multiplan.target_project_ref=uttzuegoegquowakyfoh`; dicho marcador evita errores
operativos, no es una prueba criptográfica del destino. Nunca sustituye la
comprobación de host/usuario del cliente y del proyecto en el CLI.

## Secuencia segura pendiente

1. Con una sesión autorizada de solo lectura, ejecutar el exportador al origen
   fijado; comprobar los conteos, procedencia y hashes. El DDL de metadata ya
   está recuperado; sus ACL productivos no se copian.
2. Revisar el manifiesto, la política y el preflight antes de cualquier
   escritura; obtener un respaldo verificable de LAB.
3. Ejecutar esquema de metadata y datos en PostgreSQL 17 local desechable, y
   demostrar conteos, relaciones, búsquedas de grados 1–6 y RLS.
4. Con la autorización de esta intervención, respaldar LAB; instalar allí el
   DDL LAB de metadata, importar el catálogo sin sobrescribir y aplicar las
   funciones SQL candidatas. La operación queda bloqueada ahora por la falta
   de exportación/backup y por el transporte remoto.
5. Desplegar solo las tres Edge Functions con el CLI 3.4.0, después de validar
   el catálogo y las funciones SQL:

   ```powershell
   & $cli functions deploy evaluate-pda-gemini-lab generate-teaching-material-lab recommend-methodology-v1 --remote=uttzuegoegquowakyfoh --use-api
   ```

   `verify_jwt=true` está en `supabase/config.toml`; el comando no usa
   `--no-verify-jwt`. Este comando se documenta para después y no se ejecutó.
6. Verificar con usuarios Auth LAB las búsquedas, PDA/IDs, proyectos, errores y
   aislamiento real; recién entonces probar generación R5 con su ventana
   autorizada por separado.

No se aplicaron cambios en producción ni en LAB, no se invocó Gemini, no se
activaron banderas y no se desplegaron funciones.

## Validación local de esta preparación

- Las 10 fuentes coinciden con SHA-256 y Git blob del manifiesto.
- Pruebas dirigidas Node: 7/7 PASS.
- `npm test`: PASS; incluye las seis suites funcionales base y 36/36 casos
  de persistencia/historial R5.
- `npm run check:v0124`: PASS.
- `deno check` de los tres entrypoints LAB: PASS.
- Pruebas Deno de autenticación/aislamiento: 3/3 PASS.
- Parseo PowerShell del exportador: PASS; `node --check` de scripts y pruebas:
  PASS; `git diff --check`: PASS (solo advertencias de normalización LF/CRLF).
- No se ejecutó SQL contra PostgreSQL: no hay `psql` ni instancia local
  disponible. No se exportaron filas, no se aplicó la migración candidata y
  no se desplegaron funciones ni se enviaron solicitudes HTTP reales.

## Actualización del 2026-12-03

El PR #12 ahora contiene `pda_metadata.schema.reference.sql`. Se verificaron
los 11 archivos fuente contra los Git blobs y SHA-256 del commit
`fa075c775dfcf1d41b23f04ed4981044af11bb17` (11/11 PASS). La referencia confirma
14 columnas, FTS generada STORED, PK, FK CASCADE, índice GIN, RLS sin políticas
y grant productivo a `service_role`. La migración propuesta conserva la forma
de tabla e índice, pero sustituye ese grant por `authenticated SELECT` y una
política RLS que solo deja ver filas ligadas a PDA activos/verificados; revoca
los demás ACL y no deshabilita RLS.

La importación ahora valida la expresión generada de `metadata_fts`, excluye
esa columna del `INSERT` destino y comprueba que el tsvector exportado coincide
con `to_tsvector('spanish', search_text)`. El status `verification_status` de
PDA debe ser exactamente `Verificado`, que es el valor case-sensitive usado
por el SQL recuperado.

Pruebas dirigidas posteriores a estos cambios: Node 9/9 PASS, incluyendo el
contrato de la migración metadata, la política RLS y la exclusión de columnas
generadas. La consulta remota `supabase db query --remote=dvcrwzxznuqongutnifn
--read-only` se intentó una vez y devolvió `HttpClientError: Transport error`
tanto dentro como fuera del sandbox. No se reiteró. Por ello no hubo backup ni
escrituras en LAB ni consulta con filas a producción.

## Actualizacion 2026-12-03: exportacion de PR #12

Se recuperaron desde el head del PR #12 (7005aeb9fdcea37087690bcbb04d8cfcf0c00ba5) los 28 fragmentos JSON y manifest. Integridad del arbol Git: 29/29; conteos validados: PDA 1333, metadata 1333, proyectos 427, relaciones 1418. La importacion, re-ejecucion idempotente y las cinco RPC pasaron en PostgreSQL local 17.12; Node 11/11 y Deno check de tres entrypoints y Auth 3/3 tambien pasaron.

No hubo backup, escrituras ni despliegues remotos: una consulta de solo lectura a LAB falló por transporte/TLS incluso fuera del sandbox. El reporte vigente, hashes y el bloqueo de aceptación están en [r5-curricular-lab-import-results-2026-12-03.md](r5-curricular-lab-import-results-2026-12-03.md).
