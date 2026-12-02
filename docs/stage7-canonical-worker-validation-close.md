# Stage 7 — cierre verificable del worker canónico

Fecha: 2026-11-24. Sólo validación local; sin despliegue, SQL remoto, Gemini,
cambio de permisos, activación de recuperación o reinicio de servidores.

## Inventario y diferencia de cobertura

El inventario completo por título, estado y log de procedencia está en
`artifacts/stage7-close-inventory.json`. Se genera reproduciblemente con
`node scripts/audit-stage7-worker-test-inventory.mjs`; reconoce UTF-8/UTF-16,
retira BOM y compara multiconjuntos, conservando títulos repetidos.

| Selección | PASS | FAIL | SKIP | Total |
|---|---:|---:|---:|---:|
| Anterior | 682 | 0 | 2 | 684 |
| Parcial v18 | 612 | 0 | 3 | 615 |
| Completa repetida ahora | 683 | 0 | 3 | 686 |
| Dirigidas Auth/canonical/v18 | 50 | 0 | 0 | 50 |
| TLS/conexión con driver real | 2 | 0 | 0 | 2 |
| Deno | 5 | 0 | 0 | 5 |

La selección parcial omitió 71 pruebas PASS del inventario anterior y añadió
dos pruebas: una PASS y una SKIP. Por eso la diferencia neta de PASS era 70.
No fueron regresiones fallidas ni pruebas aprobadas implícitamente.
`not_executed_in_partial` enumera exactamente las 71; `still_not_executed` ahora
está vacío. Las pruebas omitidas pertenecían a estos archivos:

- tests/provider-operation-journal.test.mjs
- tests/stage-checkpoint-recovery.test.mjs
- tests/stage7-managed-grants.test.mjs
- tests/stage7-validation-package.test.mjs
- tests/v0124-certified-runtime.mjs

Invocación completa ejecutada:

```
node --test shadow/project-composition-v1/tests/*.test.mjs shadow/project-blueprint-v1/tests/*.test.mjs shadow/session-graph-v1/tests/*.test.mjs shadow/pipeline-v1/tests/*.test.mjs tests/provider-operation-journal.test.mjs tests/stage-checkpoint-recovery.test.mjs tests/stage7-managed-grants.test.mjs tests/stage7-validation-package.test.mjs tests/v0124-certified-runtime.mjs
```

Se repitieron todos los títulos del inventario anterior. Esto no significa que
se hayan ejecutado todas las pruebas de cualquier subsistema del repositorio:
los escenarios PostgreSQL opt-in y otras suites no incluidas no se cuentan PASS.

Las tres omisiones siguen explícitas:

1. PostgreSQL lab integration: independent processes, real commit/lease/fencing.
   Integración opt-in no habilitada en esta ejecución; no se levantó PostgreSQL.
2. F5-SPC-6-026: complete authentic positive control. No existe testigo auténtico
   completo disponible; no se fabrica.
3. F5-SPC-5-040: complete authentic positive control. Igual limitación pedagógica.

## CLI, Deno y entrada real

CLI local 3.3.0 comprobada mediante --version, --help, functions --help y
functions serve --help. Se ejecutó directamente el binario ya descargado después
de que npx --offline no encontrara su metadata. El sandbox bloqueó inicialmente
el archivo interno de telemetría de la CLI; la repetición autorizada sólo
consultó ayuda. Evidencias: artifacts/stage7-close-*-help.log.

No se encontró Docker en PATH ni en sus ubicaciones estándar revisadas. No se
instaló infraestructura ni se invocó serve, que serviría todas las funciones.
Supabase Edge Runtime/eszip: **NOT_RUN**. No se presenta Deno como equivalente
perfecto del sandbox de Supabase.

Deno 2.1.4 check del index.ts empaquetado: PASS. Cinco pruebas Deno PASS con
permiso de red limitado a 127.0.0.1 y lectura de una sola bandera. Se importa
el index.ts real, interceptando sólo Deno.serve para fijar loopback y puerto
efímero. Una petición HTTP alcanza el bloqueo 404. Después, una fachada de
configuración sólo de prueba y Auth simulado demuestran que la misma entrada
rechaza JWT con 401 antes de SQL. Se restauran globals y se cierra ese servidor
efímero. No se invoca LAB y no se modifica ninguna bandera real.

La primera ejecución con el almacén público Windows falló por sandbox y provocó
un panic de Deno 2.1.4; la repetición autorizada pasó. La repetición final usa
las CA públicas Mozilla para evitar ese acceso al almacén Windows. No se
deshabilita TLS; las invocaciones de prueba son HTTP exclusivamente loopback.

Los imports estáticos de esquemas, hash/validador y npm:postgres@3.4.3 se cargan
y ejecutan. El manifiesto y sus archivos siguen pasando la verificación de
SHA-256. El JavaScript heredado no está completamente tipado (checkJs=false).

## TLS y transacción

La variante conserva `ssl:{rejectUnauthorized:true}`. El driver real 3.4.3
da prioridad a esa opción explícita sobre sslmode de la URL (src/index.js).
No se introdujo rejectUnauthorized:false ni excepción a certificados.

Pruebas nuevas contra loopback:

- Servidor TCP local implementa la negociación SSLRequest de PostgreSQL y
  presenta certificado autofirmado desechable. El driver real rechaza el
  certificado con código de confianza inválida antes de ejecutar la operación.
- Puerto local cerrado: ECONNREFUSED; cero operaciones y ningún éxito ficticio.

El servidor de prueba usa certificado/clave sintéticos generados en TEMP;
no son credenciales de LAB ni se incluyen en el paquete del worker.
La prueba usa inyección del constructor para dirigir el driver a loopback;
no modifica el pinning de dbUrl en el worker.

Las pruebas existentes confirman client.begin, SET LOCAL ROLE, claims locales,
installation guard, COMMIT anterior a la respuesta y rollback/cleanup. No se
declara aquí una conexión TLS PostgreSQL exitosa ni validación del certificado
real de LAB; ambas siguen pendientes.

## Seguridad y salidas

50 dirigidas repiten JWT ausente/inválido/expirado simulado, identidad A/B,
propiedad, hash/versión, fuentes originales, revisión cero, PENDING/UNKNOWN,
COMMIT perdido, concurrencia simulada, rechazo de rol privilegiado y redacción.
Las lecturas no conceden generación, reanudación o publicación. No se reenvía
ninguna operación incierta. No se han sustituido pruebas Auth/RLS reales por
estas simulaciones ni se ha certificado suficiencia curricular auténtica.

`npm test`, `check:v0124`, sintaxis de los archivos nuevos y `git diff --check`:
PASS. Se conservan los 23 archivos tracked previamente modificados; no se
cambió lógica funcional del worker en esta tarea ni código de producción.

Cambios de esta tarea:
- scripts/audit-stage7-worker-test-inventory.mjs (nuevo)
- tests/stage7-worker-tls.test.mjs (nuevo)
- tests/stage7-v18-deno.test.ts (ampliado)
- este informe y evidencias artifacts/stage7-close-*.

## Decisión

**NO-GO para declarar cerrado el requisito de ejecución equivalente a Supabase
Edge o autorizar despliegue como worker validado completamente.** El bloqueo
exacto es el empaquetado/ejecución Edge Runtime no disponible localmente.
El código tiene GO técnico para continuar esa comprobación aislada, manteniéndolo
apagado. Antes de habilitarlo faltan además TLS real, SQL instalado autorizado y
Auth/RLS A/B reales en LAB. Ninguna prueba local concede esas garantías.

Próxima acción mínima: ejecutar el paquete exacto en un Supabase Edge Runtime
local aislado cuando exista Docker/Edge Runtime disponible. No requiere Gemini,
migraciones remotas, secretos de LAB ni habilitar recuperación.
