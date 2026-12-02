# MULTIPLAN Stage 7 R5 — Seguridad local V2

## Resultado

`SECURITY_LOCAL_PASS` para los dos defectos SQL locales reproducidos. No equivale a aceptación de Auth/RLS de Supabase, a despliegue ni a integración del coordinador. El pipeline productivo y la recuperación continúan deshabilitados.

## Cambios locales

- Candidata aditiva nueva: `artifacts/stage7-r5-security-v2-20261125/migration.sql`, generada desde `build-migration.mjs`, final6 y el instalador R5 existente. SHA-256: `77b6c6ea44102d9b6f3516a3725128b48193eaac00df24946f490cac8e5fd18b`. Final6 permanece intacto, SHA-256 `de3b0043c0da8acca43afe79d2ca44058f06982b041e93ab5b5ecc09a2f71255`.
- Firmante común: `supabase/functions/_shared/r5-identity-assertion.mjs`. La aserción HMAC incluye docente, run, attempt, audiencia fija, alcance RPC, `txid`, expiración de 45 segundos, `kid` y `jti` aleatorio. La clave proviene solo del almacén de secretos del servidor; no se incluye en código, manifest ni paquete.
- Los dos adaptadores PostgreSQL inician transacción, ejecutan `SET LOCAL ROLE`, obtienen `pg_current_xact_id()`, y solo entonces firman y fijan la aserción. La autenticación y lectura de propiedad del plan usan el JWT docente antes de firmar. Se retiró del harness el establecimiento de `request.jwt.claim.sub` y `request.jwt.claims`; esos GUC ya no son fuente de identidad.
- El SQL verifica HMAC, versión, emisor, audiencia, identidad, run, attempt, scope y transaction ID; consume `jti` de forma transaccional. GUC sin firma, token modificado, vencido, con otra audiencia/run/attempt, scope alterado o replay en otra transacción son rechazados.
- `guard_operation_reservation` bloquea el intento antes de insertar y examina la reserva anterior por intento/familia/hash. Otro `request_id` se rechaza si la operación anterior está `RESERVED`, `SENT`, `UNKNOWN` o `COMPLETED`, o si no hay evidencia íntegra. La misma ID conserva idempotencia. `supersedes` solo se permite con vínculo explícito al registro inmediato anterior, estado `FAILED`, resultado durable con hash presente y HTTP terminal 4xx; excluye 408, 409, 425, 429 y todos los 5xx. El 503 continúa bloqueado.
- Los allowlists se conservan en tres RPC canónicas y cinco RPC de checkpoints; no se añaden permisos DML directos a tablas.
- Manifiestos V2 verificados: worker canónico `source_digest=da7f7143f5181b15f97824868ab30f790b1a2f696a213914e933cdc65b43a5c3`; harness `source_digest=fcf58295dc5df0f4546edf9dec4d510f79a35fa33ed3024e374f441b3556c31d`. Ambos incorporan SHA-256 de `_shared/r5-identity-assertion.mjs` como dependencia compartida.
- Paquete revisable: `artifacts/stage7-r5-security-v2-review-20261125.zip`; 58 archivos de fuente en su manifiesto interno, hashes verificados tras empaquetar y sin `.env`, tokens, credenciales o datos reales. Incluye final6 e instalador R5 solo como dependencias fuente para reproducir la candidata; no contiene datos del clúster.

## PostgreSQL 17.12 desechable

Se creó un clúster nuevo en `127.0.0.1:55449`, base `stage7_r5_security_v2_final`, con usuarios sintéticos A/B. Se aplicaron desde cero el esquema de prueba `plan_runs`, final6, el instalador R5 y la migración V2. No se conectó a Supabase, producción ni proveedores de IA.

`r5-security-postgres-audit.mjs` terminó con **38 PASS / 0 FAIL**. Evidencia reproducible en `artifacts/stage7-r5-security-v2-20261125/postgres-audit-final.log`. Entre las verificaciones están: suplantación solo por GUC; aserción modificada o firmada con clave incorrecta; expiración; audiencia/run/attempt incorrectos; replay entre transacciones; scope alterado; aislamiento A/B; contexto y bundle íntegros; payload, revisión y SHA de checkpoint; ACK perdido; reserva idempotente; rechazo de otro ID en `RESERVED`, `SENT` y `UNKNOWN`; `supersedes` terminal 400; rechazo de reemplazo tras 503; lease, fencing y carrera de dos conexiones. En la carrera hubo una publicación y un rechazo, una sola fila equivalente. Ambas rutas de lectura recuperaron un artefacto y un resultado sintéticos completos, con la misma revisión/hash y operaciones; una escritura `READY_FOR_TEACHER` con gate crítico FAIL se rechazó sin cambiar el checkpoint.

Auditoría posterior: 3 RPC canónicas, 5 de checkpoint, cero privilegios directos de tabla para logins/ejecutores, helper HMAC no ejecutable por los ejecutores, puente temporal ausente, `SELECT` temporal de `postgres` revocado, `CREATE` de esquema revocado, guard activo y RLS forzada en las siete tablas privadas.

## Pruebas locales

- Node R5: 19/19 PASS (`node --test tests/stage7-r5-*.test.mjs`).
- Deno 2.9.8: ambos entrypoints `deno check --cached-only` PASS; 5/5 pruebas Deno PASS. Sin descarga ni red.
- Sintaxis de los módulos nuevos: PASS.
- `npm.cmd test`: PASS.
- `npm.cmd run check:v0124`: PASS.
- `git diff --check`: PASS; Git emitió avisos de normalización LF/CRLF en archivos locales preexistentes, sin errores de whitespace.

## Límites y riesgos pendientes

- La clave HMAC se almacena en una tabla privada PostgreSQL para que el verificador SQL pueda validar firmas. Los logins de aplicación y ejecutores no pueden leer esa tabla; una identidad DBA/superusuario o compromiso del worker/backend queda fuera de esa frontera y podría comprometer la identidad. Se requieren procedimiento de provisioning/rotación, custodia y auditoría para LAB.
- Usuarios `auth.users` y `plan_runs` de esta prueba son sintéticos. La verificación de JWT, Auth, RLS real y el propietario real no se ejercitaron contra Supabase.
- No se ejecutó el coordinador `experimental-private-resume` con este transporte, ni gates curriculares reales sobre un bundle recuperado. No se declara `READY_FOR_TEACHER`.
- No se cambió ni verificó una versión remota del worker. La relación de metadata remota v19 con este código sigue sin verificar.
- Los resultados `result_hash` del contrato se comprueban por formato en la política `supersedes`; verificar el hash semántico del resultado requiere que el adaptador compute el hash canónico conforme al contrato antes de firmar. La aserción no vuelve verdaderos los contenidos de un resultado.

## Siguiente cambio mínimo

Conectar un adaptador privado servidor-a-servidor que solicite `read_bundle`, valide propietario, bindings, versiones y hashes, y entregue el payload completo directamente a `experimental-private-resume`. Después, el coordinador debe revalidar las etapas con los gates existentes y publicar únicamente sus resultados; HTTP diagnóstico no debe exponer el bundle ni interpretar `PENDING/UNKNOWN` como permiso de envío.

No ejecutar esta candidata en LAB sin autorización separada y un plan aprobado para aprovisionar/rotar la clave de aserción.
