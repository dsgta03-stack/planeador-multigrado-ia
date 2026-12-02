# Stage 7 R5 — evidencia local previa a LAB

Estado: **BLOCKED para liberar a LAB**. La ejecución local integral sí pasó; no equivale a aceptación remota.

## Cambios locales de esta intervención

- `supabase/functions/multiplan-stage7-worker-canonical-r5-lab/deno.json`: resolución npm controlada mediante `nodeModulesDir: auto`; dependencias fijadas por `deno.lock` (`postgres@3.4.3`).
- `vendor/worker-core.mjs`: casts explícitos para conteos PostgreSQL que se comparan como enteros y consulta del RPC mediante `SELECT ... AS lab_result` con allowlist cerrado.
- `vendor/canonical-store.mjs`, `v18-adapter.mjs`: transporte de filas/resultados del driver normalizado y entrega del objeto íntegro `RECOVERY_BUNDLE_V1` únicamente al flujo coordinador firmado; el camino de docente devuelve sólo estado y metadatos.
- `shadow/pipeline-v1/r5-private-bundle-transport.mjs` y `experimental-private-resume.mjs`: el transporte valida el bundle completo y lo entrega sin pérdida al coordinador, que vuelve a comprobar bindings, hashes, revisiones y operaciones antes de continuar.
- `shadow/pipeline-v1/r5-private-local-transport.mjs`, pruebas Node/Deno y candidato de aprovisionamiento HMAC.

La primera prueba HTTP+Deno/PostgreSQL detectó y permitió corregir dos defectos reales: `count(*)` llegaba como texto, provocando el rechazo del rol válido, y una consulta `json_build_object` no tenía la forma de fila que el core validaba. Ambos cambios mantienen el allowlist de tres RPC, la ausencia de grants de tabla, Auth/RLS, el HMAC, TLS configurado y los gates.

## Evidencia ejecutada

- Deno 2.9.8: `deno check --node-modules-dir=auto --frozen --lock deno.lock index.ts` pasó para el worker canónico y el harness.
- Deno: seis pruebas (autenticación/RLS de prueba, HMAC, HTTP privado y controles de exposición) PASS.
- Node dirigido: 40 pruebas PASS para worker, transporte, coordinador, estados `PENDING/UNKNOWN`, hashes, bindings, fencing, allowlists y fallos cerrados.
- PostgreSQL local 17.12: provisión HMAC 1/1 PASS. El test prueba la función instaladora, idempotencia/conflictos y que el login restringido no puede leer la clave ni ejecutar la instalación.
- Integración combinada: `tests/experimental-private-resume-r5-postgres.test.mjs` PASS con el handler HTTP servido por Deno, PostgreSQL 17.12 local, fixtures Auth/RLS sintéticos y proveedores simulados. Resultado: bundle íntegro, nonce/replay rechazado, acceso cruzado A/B rechazado, lease competidor bloqueado, recuperación después de ACK perdido, cero repetición de Composition/Blueprint/Authoring/SGS/WORKED, gates de Session y Critical PASS y `READY_FOR_TEACHER` sólo al final. El gate negativo inyectado falló como corresponde.
- `npm.cmd test`, `npm.cmd run check:v0124` y `git diff --check` pasaron antes de empaquetar.

**Alcance de autenticación:** las pruebas integradas usan identidades y tokens sintéticos. Prueban el flujo del mismo bearer hacia las superficies Auth/RLS simuladas en PostgreSQL, no una firma JWT de Supabase real.

**TLS y pooler:** código y pruebas estáticas exigen host Session Pooler IPv4, puerto 5432, usuario acotado y `ssl.rejectUnauthorized=true`. PostgreSQL local desechable se ejecutó por loopback sin TLS; no se abrió una sesión real al pooler, no se validó su certificado y no se usaron cuentas R5 reales.

## Custodia HMAC preparada, no ejecutada remotamente

`artifacts/stage7-r5-key-provision-v1/provision-key-helper.sql`, `scripts/stage7-r5/provision-key.ts` y `scripts/stage7-r5/provision-hmac-keys.ps1` preparan una operación de LAB explícita y desactivada por defecto. Tras autorización posterior, el operador deberá:

1. Verificar el proyecto `uttzuegoegquowakyfoh`, el Session Pooler IPv4 y el estado de las funciones/roles con preflight de sólo lectura.
2. Aplicar primero el helper SQL bajo la identidad instaladora autorizada; su función es ejecutable sólo por `postgres`, no retorna bytes y la prueba local demuestra que el login restringido no puede consultarla ni ejecutar el helper.
3. Ejecutar el aprovisionador con `-ApplyLab` y una confirmación `ShouldProcess`. El generador crea dos claves independientes de 256 bits: aserción identidad (Edge + tabla privada PostgreSQL) y coordinación (Edge + proceso coordinador). La clave sólo viaja en un archivo temporal con ACL de usuario/SYSTEM, lectura `--allow-read` limitada y parámetro SQL enlazado; la salida sólo informa estados. El archivo se elimina en `finally`; el mecanismo no promete borrado forense seguro del medio ni de memoria del proceso.
4. Cargar `MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64` también en el gestor de secretos del proceso coordinador autorizado. La variable está definida en el contrato, pero **este repositorio/entorno no identifica ni configura el gestor de secretos del coordinador**. No copiarla a navegador, terminal, chat, archivo de proyecto o log. Sin un destino de secretos concreto, no ejecutar el paso ni declarar lista la clave.
5. Antes de cualquier solicitud remota real, comprobar presencia de los nombres de secreto, que las dos claves no sean iguales, la fila activa única, los ACL/RPC y la ausencia de valores en salida. No imprimir ni recuperar el contenido de claves.

La función Edge permanece deshabilitada por sus flags; el harness también requiere flag y ventana UTC acotada. Esta tarea no instaló el helper, no ejecutó el script, no modificó secretos y no realizó llamadas remotas.

## Bloqueos concretos para `LAB_RELEASE_CANDIDATE_READY`

1. Falta identificar y aprobar el gestor de secretos del proceso coordinador para custodiar la segunda copia de la clave de coordinación. El aprovisionador actual deja ese paso como precondición manual; no demuestra el destino.
2. Falta una sesión real de los logins R5 por el Session Pooler IPv4 con validación de certificado; las credenciales reales estaban fuera de alcance.
3. Falta aceptación con dos sesiones reales de Supabase Auth/RLS. El bearer/JWT en las pruebas es sintético.
4. No se verificó conectividad de la Edge Function desplegada al host Session Pooler con esas credenciales, ni se desplegó el candidato.

No hay endpoint público nuevo para descargar el bundle: el bundle sólo se devuelve con `delivery=coordinator`, firma HMAC válida, nonce consumible y el JWT del propietario; el camino normal de docente no contiene payload. El módulo coordinador tampoco se montó como ruta HTTP pública.

## Desactivación / reversión posterior

En una aceptación futura autorizada, primero deshabilitar las dos funciones y comprobar 404 sin acceso a DB. Preservar `v18`. Si se desplegara el candidato bajo nombre independiente, eliminar únicamente esos nombres nuevos con aprobación separada. El SQL V2 no tiene downgrade destructivo en este paquete: detenerse tras deshabilitar, conservar evidencia y someter cualquier retirada de claves/tablas a revisión/autoridad separada.

Conclusión: **`BLOCKED` para despliegue/aceptación remota** hasta resolver los cuatro bloqueos; **PASS local** para el flujo sintético integrado descrito arriba.
