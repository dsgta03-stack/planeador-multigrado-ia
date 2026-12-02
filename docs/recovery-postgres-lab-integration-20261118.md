# Integración de recuperación: laboratorio PostgreSQL, 2026-11-18

Estado: GO para verificar después autenticación/esquema reales; NO-GO para
recuperación de producción. No se conectó ninguna ruta HTTP ni se activó WORKED V2.
No hubo llamadas HTTP/remotas ni reinicios del servidor MULTIPLAN.

## Implementación

`lab-postgres-review-checkpoint.mjs` implementa `store.exclusive(io)` del mecanismo
existente. Sólo admite activación explícita de laboratorio, PostgreSQL en
127.0.0.1, puerto distinto de 3000 y nombre de base `multiplan_recovery_test_*`.
Usa psql portable con parámetros locales explícitos, entorno libpq limpiado y
SQL por stdin; los valores se codifican como UTF-8 hex. Cada operación tiene
BEGIN/COMMIT y sólo resuelve al terminar correctamente psql. Los errores externos
se reducen a códigos permitidos; no se imprimen datos ni SQL.

El controlador existente ahora espera read/write/capture/record/finish. El driver
split espera la escritura de PENDING antes de ejecutar REVIEW; también comprueba
lease antes de REVIEW y EVIDENCE_READ. No cambian cuerpos, prompts, gates, UUID
remotos, timeouts ni política de reintentos. Sin recuperación no se consulta PG.

El primer checkpoint completo se confirma después de SGS: fuentes completas,
Composition, Blueprint aprobado, grafo, propuesta, SGS, hashes y versiones. La
inicialización anterior a ese punto permanece en memoria porque todavía no
existen los bindings inmutables del grafo; no se promete recuperar etapas previas.
La creación del intento, adquisición y primer checkpoint son una sola transacción.

Cada publicación usa revisión esperada, holder y fence. La renovación periódica
y escrituras se serializan dentro del trabajador; la exclusión entre procesos
la decide PostgreSQL, no esa cola. Cualquier error de persistencia/lease invalida
el adaptador y bloquea publicaciones y envíos posteriores. Una escritura cuyo
COMMIT sea ambiguo nunca se reenvía automáticamente. Un nuevo proceso debe leer
el estado confirmado. La liberación es condicional; si falla, el lease vence.

Se reutilizan los validadores de fase 1 y los gates originales al restaurar y
finalizar. No se implementó un segundo pipeline. Los hooks de fallo son exclusivos
de los tests, no están conectados al servidor.

## Pruebas efectivas

PostgreSQL portable 17.12, clúster nuevo `cluster-03`, 127.0.0.1:55439,
base `multiplan_recovery_test_20261118`, sin servicio Windows. Detenido al terminar.

Registro final:
`artifacts/postgres-local-test-20261117/results-cluster-03-20261118-222713-699/report.json`
y `03-node-pipeline-integration.stdout.log`: 9 PASS, 0 FAIL, 0 omitidas.

- WORKED completo y METHODOLOGY con 503 definitivo: segundo proceso reanuda las
  familias faltantes con la autorización de retry existente.
- Error SQL después de append y antes de COMMIT: rollback real, ID no publicado,
  cero envíos de METHODOLOGY; segundo proceso puede continuar.
- Caída real de Node después de COMMIT y antes del envío: PENDING conservado;
  segundo proceso sólo consulta el ID original. No se fabrica un resultado.
- Caída después de respuesta simulada y COMMIT de ACCEPTED: segundo proceso
  recupera el resultado del mismo ID, sin repetir REVIEW, y ejecuta los gates.
- Dos procesos intentan reanudar: uno recibe RECOVERY_BUSY. Heartbeat conserva
  la exclusividad más allá de la duración original del lease.
- Lease vencido y nuevo holder: publicación SQL del trabajador antiguo rechazada;
  también se bloquea su barrera previa al envío.
- Actor sintético distinto: lectura denegada por el contrato SQL/RLS de fixture.
- Adaptador rechaza habilitación implícita y nombre de base de producción.

Cada envío simulado abre otra conexión para observar el checkpoint PENDING con
el ID exacto después de COMMIT. Los archivos `integration/*/events.jsonl` contienen
PID, operación, ID y `commit_observed:true`, sin cuerpos ni credenciales.
Por escenario de reanudación: Composition=1, Blueprint=1, Authoring=1, SGS=1,
WORKED=1 para todo el intento. Se evitan cinco repeticiones de etapas/familias
completadas. Cuando el resultado ya existe, METHODOLOGY=1; ante 503 definitivo,
METHODOLOGY=2, con un nuevo ID autorizado (no es reenvío ambiguo).

Suite conjunta: 801 tests, 794 PASS, 0 FAIL, 7 omitidas (6 anteriores y prueba
PG opt-in que se ejecutó aparte). Recuperación fase 1: 24/24 PASS, incluida en
esa suite. npm test y check:v0124 PASS. git diff --check PASS.

Primer intento falló por un token ficticio demasiado corto en el fixture, ya
corregido sin cambiar validadores. Los logs fallidos se conservaron. Las dos
ejecuciones PG siguientes pasaron; la última comprobó publicación stale directa.
Las pruebas SQL 2A también se repitieron en el clúster nuevo antes de integrar.
SQL intacto: SHA256
`47d8d541ca8c5c234a849318814b058f1dc9652ef8e0eaa53b37e47638aacd2e`.

## Repetición exclusivamente local

Desde PowerShell normal, sin administrador, con el clúster de laboratorio detenido:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-recovery-postgres-local.ps1 -ClusterName cluster-03 -IntegrationOnly
```

El script valida identidad/puerto del PostgreSQL propio, conserva logs históricos,
crea otro directorio de resultados y detiene sólo su clúster al terminar. Para
repetir también el despliegue y pruebas SQL desde cero, usar otro nombre de
clúster inexistente con `-Integration`, sin reutilizar una base ya creada.

## Límites

- `auth.uid()` es un fixture basado en contexto de conexión, no autenticación JWT.
  No hay integración de usuarios reales ni prueba del esquema real de plan_runs.
- psql se conecta como postgres sólo para establecer el rol executor y contexto
  sintéticos. Esto no constituye un adaptador de seguridad de producción.
- No se desplegó nada en Supabase ni se evaluó su RLS real/pooling/permisos.
- No hay promesa de exactamente una ejecución remota: PENDING ambiguo se consulta
  por ID y puede permanecer indisponible si el remoto nunca recibió la operación.
- Un lease no cancela un HTTP ya enviado; fencing impide que un trabajador viejo
  publique. La reserva previa y la recuperación por ID evitan reenvíos automáticos.
- Falta verificar recuperación de evidencia con la infraestructura definitiva,
  su asociación auténtica con actor, familia, versión y hashes. Los proveedores
  aquí son sintéticos; superar los gates en el fixture no prueba calidad docente.
- El transporte psql por transacción prioriza aislamiento y prueba local, no
  rendimiento ni despliegue. No se midieron costos de IA ni latencia remota.

Siguiente fase autorizable: comprobar identidad derivada de sesión verificada,
propiedad real de plan_runs y permisos/RLS del esquema definitivo, antes de
conectar un adaptador productivo o permitir una recuperación real.
