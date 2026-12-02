# Stage 7 R5 — auditoría local con PostgreSQL 17.12

## Resultado

`BLOCKED`. Las funciones R5 y final6 sí persisten y devuelven el bundle completo, pero el límite de identidad permite suplantación por quien posea el login SQL. Además, final6 acepta una segunda reserva con otro `request_id` para la misma familia y `input_hash` si se omite `supersedes` mientras la primera operación está `UNKNOWN`. No se conectó el coordinador a estas credenciales.

## Entorno y alcance

- PostgreSQL local desechable 17.12, loopback, puerto 55439, UTF-8.
- Se instaló localmente el DDL de `plan_runs`, final6 y el instalador R5 exactos. `auth.users`/`auth.uid()` fueron sustitutos sintéticos; no prueban Supabase Auth.
- Docentes A/B, `plan_runs`, contextos y artefactos fueron sintéticos. Cero llamadas remotas o a proveedores IA.
- El clúster se detuvo al acabar. Se conservaron sus archivos y logs para auditoría.
- Manifiesto del worker R5 local: 17/17 SHA-256 coinciden; `source_digest=4335167ced4df7350a50f897afc98e4662467a2c3b637fefdbd48a562a42caa1`, SQL final6 `de3b0043c0da8acca43afe79d2ca44058f06982b041e93ab5b5ecc09a2f71255`.
- El manifiesto local no identifica una versión desplegada ni contiene un hash del worker remoto v19. La relación entre el metadato remoto “19” y este candidato queda `NOT_VERIFIED`; no se consultó ni modificó el despliegue.

## Capacidades y brechas

| RPC | PostgreSQL final6 | Adaptador R5 | Coordinador local | Brecha comprobada |
|---|---|---|---|---|
| `put_canonical_context` | Escritura inicial inmutable, hash, owner/run/attempt/version | Allowlist canonical; carga fuentes originales desde configuración servidor | `experimental-private-resume` aún usa stores con nombres/contratos del esquema anterior | Falta un scope R5 que conecte transporte y store al coordinador |
| `read_canonical_context` | Devuelve payload canónico y SHA-256; la lectura local coincidió byte por byte | Lee y valida el contexto completo | El resumer espera contexto completo, pero no usa el login/esquema aislado | Falta el adaptador autenticado R5 |
| `read_bundle` | `RECOVERY_BUNDLE_V1`: canonical payload, checkpoint completo, revisión, bindings, hashes y operaciones en una instantánea | Lo lee y valida internamente; la respuesta HTTP deliberadamente devuelve sólo resumen y banderas de autorización `false` | El coordinador consume bundle completo, pero no está conectado al worker R5 | El endpoint diagnóstico no entrega el bundle a un coordinador; hace falta un canal privado servidor-a-servidor, no exponerlo al navegador |
| `create_stage_attempt` | Vincula fuentes, owner, run, attempt y versiones; trigger exige contexto canónico previo | Harness lo llama desde seed fijo de laboratorio | Store `stageMode` puede construir la operación, pero usa un transporte/schema anterior | Falta el wiring al executor R5 |
| `acquire` | Exclusión por lease, revisión y fencing | Harness permite adquirir | Store local implementa lease/fence contra esquema legado | Falta transporte R5 dividido por rol |
| `append_stage_state` | Escribe payload, operaciones y revisión atómicamente; SHA, transiciones, lease/fencing; acepta artefactos y resultados completos | Harness limita el payload de prueba a estados de reserva/envío/ambigüedad | Pipeline stage-recovery ya usa el contrato de store, pero no está enlazado a R5 | Falta adaptador R5 y una regla SQL contra IDs alternos en operaciones ambiguas |
| `read_state` | Devuelve payload íntegro, hash y revisión; lectura local verificada | Harness lo usa internamente y resume estado | Store local verifica el payload, pero no desde el executor R5 | Falta adaptador R5 |
| `read_stage_attempt` | Devuelve bindings/versiones/revisión; IDs ausente o ajeno se ocultan tras verificación del run | Harness usa lectura de intento para idempotencia | No sustituye `read_bundle` ni contiene artefactos | No es una lectura de artefactos; se requiere `read_bundle` privado |

Separación de privilegios comprobada: executor canonical tiene exactamente 3 funciones; checkpoint, 5; ninguno tiene privilegios DML directos sobre tablas. No se amplió el allowlist.

## Ejecución PostgreSQL real

Script reproducible: `artifacts/stage7-r5-local-integration-20261125/r5-real-rpc-audit.mjs`.

- 24 comprobaciones PASS: conteos de RPC y no-DML; PUT/read canónico; acceso A/B; creación/lectura de intento; lease inicial; checkpoint/revisión; rechazo atómico de hash corrupto; lectura del bundle íntegro; repetición exacta del mismo ID sin fila duplicada; recuperación del ACK perdido desde otra sesión `psql`; adquisición tras expirar lease con fence superior; rechazo del fence anterior; estados `RESERVED → SENT → UNKNOWN`; recuperación persistida de `UNKNOWN`; persistencia y lectura de artefacto/resultado sintético completado; rechazo de `READY_FOR_TEACHER` con gate crítico distinto de PASS; rechazo sin claim.
- 1 FAIL deliberado: final6 aceptó un segundo UUID `request_id` para `PROJECT_COMPOSITION` con el mismo intento y `input_hash` cuando el anterior seguía `UNKNOWN` y el nuevo registro omitió `supersedes`. Resultado observable: dos filas de operación para ese trabajo.
- Hallazgo de seguridad reproducido: el login técnico restringido hizo `SET LOCAL ROLE` y pudo fijar `request.jwt.claim.sub`/`request.jwt.claims` a A; `read_bundle` devolvió el bundle sintético de A. Con claim B contra el run de A, la RPC devolvió `RECOVERY_FORBIDDEN`. Esto demuestra aislamiento condicional por claim, no autenticación criptográfica.
- Se almacenó un artefacto y respuesta sintéticos completos y se recuperaron; no se invocó ningún proveedor. No se declaró `READY_FOR_TEACHER`.

## Identidad: riesgo y propuesta antes de implementar

`verified_actor_uid()` y `assert_live_plan_run_owner()` leen GUC modificables por el cliente SQL. Auth/RLS se comprueban en el worker HTTP, pero el motor PostgreSQL no puede probar que quien fijó el GUC sea ese worker. Un poseedor de la contraseña SQL puede llamar las RPC directamente y falsificar A/B. `FOR SHARE` protege contra cambios concurrentes de propietario después de la comprobación; no autentica a quien construyó el GUC.

Alternativas:

1. **Recomendada si el poseedor del login SQL se considera adversario: aserción privada firmada de corta vida.** El worker valida JWT con Supabase Auth y hace la lectura `plan_runs` con el mismo JWT/RLS. Después emite una aserción HMAC por transacción, ligada a `sub`, `run_id`, `attempt_id`, audiencia/operación, expiración corta y `jti`. La SQL SECURITY DEFINER verifica la firma con una clave no legible por logins, consume el `jti` en la transacción y compara la propiedad viva bajo bloqueo. Los GUC sin firma nunca dan identidad. Esto requiere una migración aditiva de helper/almacén interno y cambio de los workers; no añade RPC HTTP ni abre tablas.
   - Riesgos/prerrequisitos: confirmar `pgcrypto.hmac` en LAB y esquema seguro de clave; rotación coordinada; política de reloj y expiración; tabla de nonces vinculada a la transacción; impedir que logs revelen la aserción. HMAC implica secreto compartido: compromiso del worker o del verificador SQL permite suplantación.
2. **Verificar JWT directamente dentro de SQL.** Evita secreto HMAC compartido, pero introduce dependencia de verificación JWKS/rotación/algoritmos en PostgreSQL y requiere comprobar extensión y disponibilidad real; no está demostrado aquí.
3. **Confiar en el worker como única frontera.** Mantener GUC resulta aceptable sólo si los logins SQL jamás se entregan ni quedan accesibles a usuarios/servicios no confiables. No cumple la amenaza solicitada de un cliente que posee esas credenciales; no recomendado para esta aceptación.

No implementé ninguna alternativa porque requiere modificar el contrato de identidad SQL. Hacer ahora un adaptador que pase `sub` en GUC trasladaría silenciosamente el fallo al coordinador.

## Duplicación de operaciones

El payload repetido con el mismo `request_id` conserva una sola fila gracias a la PK y se recuperó correctamente tras perder ACK. Pero `append_stage_state` sólo valida `supersedes` cuando el campo está presente. Un nuevo ID con el mismo `family`/`input_hash` y omisión de `supersedes` fue aceptado mientras el anterior era `UNKNOWN`.

Propuesta local para una migración futura: en la validación transaccional de `append_stage_state`, buscar operaciones previas del mismo intento/familia/hash en el checkpoint anterior y actual. Rechazar cualquier segundo ID si la anterior está `RESERVED`, `SENT`, `UNKNOWN` o `COMPLETED`. Permitir una sustitución sólo cuando la anterior está `FAILED` con resultado durable y el nuevo `supersedes` señala exactamente esa reserva, sujeto a la política explícita de retry ya existente. Mantener PK, lease, fence y allowlists actuales. Pruebas: omisión de `supersedes`, ID alterno durante UNKNOWN, replay exacto, fallo definitivo con supersedes válido y resultados contradictorios.

## Gates y resultados

Las pruebas locales dirigidas del pipeline/review pasaron 91/91, incluyendo auditoría crítica y fallos semánticos. `npm test`, `check:v0124`, `git diff --check` y Deno 2.9.8 (3/3) pasaron. Sin embargo, esos gates no se ejecutaron sobre el artefacto recuperado desde R5: el adaptador aún no lo entrega al coordinador. La validación SQL sólo rechazó el marcador READY con un gate no aprobado; la base no certifica por sí misma que el worker ejecutó gates reales.

## Cambios locales

- Añadido únicamente el script de auditoría reproducible bajo `artifacts/`.
- No se modificaron módulos del pipeline, final4, SQL final6, workers remotos ni producción.
- Los archivos del working tree preexistentes se conservaron.

## Decisión

`BLOCKED`. Antes de conectar reanudación: (1) decidir e implementar la prueba criptográfica worker→SQL; (2) cerrar la reserva de un segundo request ID para operación no fallida/ambigua; (3) crear el adaptador R5 dual-role privado hacia el coordinador existente y probar la recuperación con sus gates reales usando este bundle; (4) verificar el hash/código desplegado v19 mediante evidencia remota autorizada, porque el manifiesto local no lo acredita.
