# Worker canónico: revisión y aceptación LAB

Preparación local, 2026-11-24. Sin autorización de despliegue o activación.
El usuario confirmó smoke cloud autenticado PASS; no se repitió aquí. Ese smoke
no demuestra conexión PostgreSQL, SQL canónico ni permisos de este worker.

## Paquete y alcance exactos

Archivo: artifacts/recovery-stage7-canonical-worker-final.zip.
Directorio revisable: artifacts/recovery-stage7-canonical-worker-final/.
Nombre independiente: multiplan-stage7-canonical-worker-lab.
Único destino permitido: uttzuegoegquowakyfoh.
No reemplaza multiplan-stage7-worker-lab v18 ni el smoke desplegado.
supabase/config.toml incluye sólo la nueva función con verify_jwt=true.

Las 17 dependencias del paquete anterior se copian byte por byte y se agrega
la configuración de función. El manifiesto final registra las 18 huellas con
rutas relativas y la procedencia v18, sin rutas personales ni secretos.
Incluye index.ts, v18-primitives.mjs, v18-adapter.mjs, deno.json, deno.lock,
siete módulos vendor y los cinco esquemas certificados. No incluye datos
curriculares de un docente, .env, claves, contraseñas, fixtures o logs.

## Lo que realmente hace

- JWT validado mediante Supabase Auth /auth/v1/user; no identidad del cliente.
- Mismo JWT para consultar plan_runs propio bajo RLS, con dueño no nulo.
- postgres@3.4.3 y ssl:{rejectUnauthorized:true}; no bypass de certificados.
- client.begin, rol executor y claims SET LOCAL derivados del usuario verificado.
- Verificación del login restringido y sello de instalación LAB.
- Tres operaciones: put_canonical_context, read_canonical_context y read_bundle.
- Originales completos desde configuración confiable del servidor, con dueño,
  run_id, attempt_id, versiones y hashes; nunca reconstruidos desde checkpoint.
- Bundle SQL atómico con verificación local de contexto, checkpoint, revisiones
  y reservas/request_id existentes. Revisión cero no inventa un checkpoint.
- PENDING/UNKNOWN y revisiones incompletas permanecen bloqueantes.
- Lecturas y respuestas nunca autorizan generación, reanudación o publicación.

**Límite importante:** este worker de revisión NO adquiere ni renueva leases,
no publica checkpoints y no despacha operaciones remotas. Lease/fencing siguen
en las funciones SQL existentes y sus adaptadores ya probados. Leer un bundle
no comprueba que un trabajador posea ahora un lease válido ni autoriza reanudar.
No se declara aquí recuperación completa de producción.

## Bloqueo antes de instalar SQL

MULTIPLAN_STAGE7_CANONICAL_ENABLED ausente o diferente de 1 produce 404
LAB_CANONICAL_WORKER_DISABLED antes de cargar configuración de credenciales,
validar Auth o abrir una transacción. El gateway JWT permanece habilitado y
puede rechazar antes esa petición. No configurar esta bandera todavía.

Si alguien habilitara la bandera sin SQL, las RPC inexistentes/validaciones
fallarían cerradas; no se autoriza recuperación. No hay un sensor independiente
del ticket o de aprobación humana: el bloqueo operativo depende también de
mantener la bandera apagada y exigir el checklist antes de habilitarla.

## Criterios para autorizar despliegue posterior

1. Confirmar autorización explícita, destino LAB y nombre nuevo. Comprobar que
   no colisiona con una función existente; no sobrescribir v18 ni smoke.
2. Resolver el ticket de Supabase. Autorizar e instalar por separado el SQL
   aprobado, SHA-256
   ed09a1809cc6ec6e71e4668d9951daa70aa19b52475edb7169d16aea68c4a829.
   Verificar catálogo, propietario, RLS forzada, versiones y funciones instaladas.
3. Validar permisos exactos del login/ejecutor y ausencia de privilegios de
   administración/SET owner. No ampliar privilegios para superar una prueba.
4. Comparar el SHA-256 del ZIP y todas las huellas internas con el manifiesto.
   Conservar verify_jwt=true y la bandera canónica apagada o ausente.
5. Autorizar sólo el despliegue de la nueva función; sin secretos de IA,
   migraciones adicionales ni configuración de producción.
6. Verificar empaquetado real del nuevo worker, estado desplegado y JWT efectivo.
   El smoke PASS no sustituye la verificación del paquete completo.
7. Con sesión ficticia LAB legítima, comprobar 404 interno por bandera apagada,
   distinguiéndolo de 401/403 del gateway. Cero escrituras de contexto/checkpoint.

## Criterios antes de habilitar pruebas de datos

Requieren autorización posterior independiente. Variables sólo del servidor:
MULTIPLAN_STAGE7_LAB_DB_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEYS,
MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON,
MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION,
MULTIPLAN_STAGE7_CANONICAL_ORIGINAL_CONTEXT_JSON y, al final, la bandera.
No introducir valores reales en informes ni ZIP. El envelope de originales es
fijo para la prueba aislada; no es un servicio productivo de ingestión.

- Verificar cadena TLS y hostname reales; ante error detenerse, sin desactivar TLS.
- Cuentas ficticias A/B del LAB y run/attempt propios, no UUID de producción.
- JWT inválido/expirado rechazado antes de SQL; A no accede a B ni viceversa.
- Fuentes completas autorizadas y hashes/versiones exactos; ausentes => rechazo.
- Escritura inicial, relectura e idempotencia; cambio de contexto => rechazo.
- revision=0 => 409, sin checkpoint sintético; bundle válido sólo con evidencia.
- PENDING/UNKNOWN sin recuperación automática ni segundo envío.
- COMMIT perdido, lectura consistente, concurrencia e integridad por propietario.
- Probar lease/fencing y rechazo de trabajadores obsoletos por el contrato SQL
  separado; no atribuir esos efectos al endpoint de lectura.
- Todos los campos recovery/generation/publication_authorized deben seguir false.
- Cerrar prueba apagando bandera y comprobar rechazo interno con JWT válido.
  No borrar registros automáticamente.

## Resultado de esta preparación

4 pruebas nuevas PASS: integridad byte por byte, nombre independiente/JWT y
bloqueo inicial, transporte TLS/transacción, allowlist sin secretos.
No se repitieron las 683 regresiones ni se cambiaron código funcional,
servidores, flags o artefactos históricos.

GO para revisión técnica del paquete. NO-GO actual para instalar/habilitar:
SQL pendiente y autorización de despliegue todavía inexistente. Una vez
cumplidos los criterios anteriores, puede autorizarse sólo despliegue bloqueado
en LAB. Producción y recuperación siguen fuera de alcance.

## Procedimiento único definitivo de aceptación integral

Esta secuencia concreta sustituye cualquier interpretación de las listas
anteriores como procedimientos separados. Preparada localmente; las acciones
remotas siguientes NO se ejecutaron. Cada cambio futuro requiere su autorización.
Smoke cloud autenticado PASS es evidencia externa aportada por el usuario;
no es aceptación del worker completo ni de las RPC privadas.

### 0. Fijar evidencia y condiciones de parada

ZIP aprobado SHA-256:
`0a7c56c1e8f6afc8aa0040dcc3817eca61822320af0a07ac4f8e882755897b34`.
Auditoría nueva: `artifacts/stage7-integral-package-audit.json`.
19 archivos ZIP cotejados con disco: 18 payloads cotejados además con cada
SHA-256 del manifiesto; el archivo 19 es el propio manifiesto. Sin duplicados
ni rutas ascendentes. No se modificó el ZIP ni sus fuentes.

Registrar cada caso con: case_id, fecha UTC, actor A/B (sin datos personales),
HTTP status, código permitido, comprobaciones booleanas, versión/huella del
worker y resultado PASS/FAIL/NOT_RUN. No guardar respuestas completas, tokens,
contraseñas, connection strings o fuentes curriculares. Un caso sin sesión o
fixture válido es NOT_RUN, nunca PASS por inferencia.

Parar ante destino distinto, hash incompatible, permisos inesperados, fallo
TLS, acceso cruzado, solicitud a IA o bandera productiva activa. No corregir
permisos, TLS ni datos automáticamente para continuar.

### 1. Precondiciones y control de cambios

- Resolver ticket y verificar SQL canónico instalado por identidad autorizada,
  catálogo, versión y huella aprobados; esta preparación no lo instala.
- Autorizar por separado despliegue del nombre independiente, con bandera
  canónica apagada y verify_jwt=true. Confirmar bytes desplegados contra paquete.
- Comparar antes/después el fuente descargado de v18, SHA-256 original
  `27ea64740e420b65ce30bfa740157de3a87f2bf1a2189913f9a8b43e83198ef9`,
  nombre y versión. Usar descarga de sólo lectura a carpeta aislada, sin
  reemplazar fuentes locales ni ejecutar el worker v18. Si no hay acceso de
  lectura al fuente, marcar integridad remota NOT_RUN y detener aprobación.
- Confirmar sello LAB, rol/login restringido y RLS forzada mediante auditoría
  de catálogo autorizada. No usar una credencial privilegiada para probar RLS.
- Disponer de clientes Auth LAB separados A/B con sesiones legítimas en memoria.
  No usar cuentas productivas, extraer sesiones de navegador ni copiar JWT.
- Preparar con autorización separada fixtures sintéticos propios RA/AA y RB/AB,
  con contexto completo verificado, versiones exactas y un checkpoint válido.
  Son run_id/attempt_id diferentes, vinculados a sus propietarios reales Auth.
  No crearlos desde el smoke ni inferirlos de estado GENERATING.
- Para PENDING/UNKNOWN, revisión cero y corrupción usar fixtures separados y
  un preparador de laboratorio autorizado. Nunca alterar checkpoints inmutables
  ya válidos ni desactivar RLS para fabricar corrupción. Si no se puede preparar
  el caso legalmente, dejarlo NOT_RUN; conservar su regresión local como evidencia
  separada, sin adjudicarle aprobación remota.

### 2. Bloqueos y autenticación HTTP

Mantener la bandera apagada inicialmente. Con cliente A legítimo, invocar:

```js
// Pseudocódigo reproducible dentro del cliente LAB existente: no autentica
// por su cuenta ni extrae el JWT. RA y AA son identificadores del fixture A.
const {data, error, response} = await labA.functions.invoke(
  'multiplan-stage7-canonical-worker-lab',
  {body: {operation: 'read_canonical_context', run_id: RA, attempt_id: AA}}
);
// Evaluar HTTP del Response/context de error, según el cliente existente.
// No imprimir data/error completos ni la sesión. No crear otro cliente con
// service_role ni sustituir el rechazo por un error de red.
```

Exigir 404 LAB_CANONICAL_WORKER_DISABLED interno con JWT válido. Un 401 del
gateway no demuestra este bloqueo. Verificar ausencia de escrituras mediante
relectura autorizada de revisiones/conteos antes/después.

El fallo por SQL ausente se prueba localmente con transporte simulado que
rechaza la RPC, o en un entorno vacío distinto expresamente autorizado.
**No desinstalar SQL de LAB para probarlo.** La respuesta actual es 503
LAB_OPERATION_UNCONFIRMED, sin autorizaciones ni éxito. Con la bandera apagada
no se llega a SQL; comprobar ambos casos por separado, sin confundirlos.

Sólo después de todas las precondiciones, solicitar autorización para una
ventana de prueba del worker canónico. Esta bandera habilita las tres
operaciones, incluida put; no es un interruptor de sólo lectura ni una ventana
automática por usuario. El operador debe cerrarla manualmente al terminar.
La bandera de recuperación productiva permanece apagada siempre.

### 3. Casos de lectura A (no equivalen a reanudación B)

Para repetir el ejemplo, cambiar sólo cliente/operación/IDs conforme a la tabla.
No introducir owner, user_id, fuentes o versiones como campos del navegador.

| Caso | Invocación / requisito | Resultado obligatorio |
|---|---|---|
| A-OWN | A, read_canonical_context RA/AA | 200 LAB_EVIDENCE_VERIFIED; hashes iguales al contexto autorizado |
| B-OWN | B, read_canonical_context RB/AB | Igual, exclusivamente B |
| CROSS-AB | A consulta RB/AB | 404 RECOVERY_OWNED_RUN_NOT_FOUND; ningún artefacto |
| CROSS-BA | B consulta RA/AA | Igual; ninguna transacción privada autorizada |
| NULL/MISSING | run huérfano o inexistente | 404; no diferencia que revele datos de otro propietario |
| FOREIGN-ATTEMPT | A usa RA con attempt de B | Rechazo sin artefactos; no aceptar 200; registrar código real |
| NO-JWT | Sin Authorization, clave pública LAB si el gateway la requiere | 401/403; no desactivar verify_jwt |
| EXPIRED | Sesión LAB realmente expirada, sin auto-refresh del cliente de prueba | 401/403; no fabricar JWT ni llamar expire a un token inventado |
| SPOOF | Añadir user_id/owner al body | 400 LAB_REQUEST_INVALID; el cuerpo no acredita identidad |
| READ-TWICE | Dos lecturas propias idénticas | Context hash y sources_hash estables; cero cambios de revisión/operaciones |
| BUNDLE | read_bundle RA/AA con evidencia completa | Integridad verificada; revision y vínculos esperados; autorizaciones false |
| REV0 | read_bundle de intento con revision=0 | 409 RECOVERY_CHECKPOINT_NOT_PERSISTED; sin checkpoint inventado |
| PENDING | read_bundle con reserva pendiente verificada | 200 LAB_EVIDENCE_BLOCKED; unresolved presente; nunca autorizar ejecución |
| UNKNOWN | read_bundle con operación UNKNOWN | Igual; mismo request_id; ningún reenvío |
| VERSION | Fixture incompatible con configuración esperada | Rechazo 409 por binding/versión; registrar código exacto |
| HASH | Payload alterado del fixture adversarial autorizado | Rechazo, nunca LAB_EVIDENCE_VERIFIED; fallo SQL puede ser 503 sanitizado |

En cada éxito, comprobar recovery_authorized, generation_authorized y
publication_authorized exactamente false. No confundir HTTP 200 con permiso
de ejecución o con READY_FOR_TEACHER. Un cliente que renueva automáticamente
el token no sirve para certificar el caso EXPIRED.

### 4. TLS, artefactos completos y no modificación

- Revisar que el fuente desplegado mantiene postgres@3.4.3 y
  ssl:{rejectUnauthorized:true}; sin overrides permisivos. Una RPC correcta por
  esa ruta prueba conexión con esa política; pg_stat_ssl por sí solo sólo prueba
  cifrado, no validación de certificado/hostname.
- Asociar la revisión de configuración segura del servidor y la prueba local
  del driver contra certificado no confiable con el resultado real LAB. Si falla
  la cadena CA del servidor, detener; no añadir rejectUnauthorized:false.
- El endpoint entrega metadatos, NO el contexto ni checkpoint completo al
  navegador. Verificar contenidos completos mediante la ruta privada de servidor
  o consulta autorizada de sólo lectura y validadores existentes; guardar sólo
  hashes/booleanos, no datos privados en el informe. Sin ese acceso, la revisión
  del artefacto completo queda NOT_RUN aunque el HTTP sea 200.
- read_bundle obtiene contexto/checkpoint/reservas en una instantánea SQL;
  contrastar revision/IDs con evidencia autorizada del fixture. Las lecturas no
  crean lease, no cambian fencing y no reservan request_id nuevos.
- Repetir comprobación de huella/versión v18. No basta decir que no fue el destino
  del deploy para demostrar integridad remota antes/después.

### 5. Cierre y decisión de lectura

Apagar la bandera canónica, comprobar de nuevo 404 interno con sesión válida,
guardar únicamente evidencia sanitizada y confirmar ausencia de nuevas
operaciones, IA o modificaciones de registros ajenos. No borrar fixtures sin
autorización. Si no se puede apagar/verificar el cierre, registrar incidente y
no continuar aceptación.

**GO-LECTURA** sólo con todos los casos aplicables y obligatorios PASS, SQL y
paquete aprobados, Auth/RLS reales, TLS verificado, artefactos completos
comprobados, v18 intacto y cierre confirmado. Cualquier FAIL o caso obligatorio
NOT_RUN implica NO-GO para declarar aceptación integral. Ese GO no autoriza B.

## Matriz de implementación: lectura A frente a reanudación B

| Componente | Estado y ubicación | Pendiente / bloqueo |
|---|---|---|
| A: Auth/propiedad | Worker-core + v18-primitives + recovery-ownership; local probado | Repetir A/B real para worker completo tras SQL |
| A: originales inmutables | canonical-store, put/read SQL y hash certificado | SQL canónico remoto y fixtures autorizados pendientes |
| A: bundle atómico | readLabPostgresRecoveryBundle, read_bundle SQL | Verificación real de artefactos y roles LAB pendiente |
| A: consulta HTTP | Sólo tres acciones; respuesta metadatos, sin continuación | Despliegue independiente autorizado pendiente |
| B: fuentes/bindings | openCanonicalRecoveryContext en local-review-checkpoint.mjs | Conectar lector privado autenticado a stageRecovery; no reconstruir fuentes |
| B: stages y gates | withStageRecovery en stage-recovery.mjs, runShadowPipeline en pipeline.mjs | Adaptación de transporte autenticado definitivo no conectada al worker |
| B: lease/fencing/revision | createLabPostgresReviewCheckpoint en lab-postgres-review-checkpoint.mjs: acquire/renew/guard/write/release | Adaptador local usa transporte psql de laboratorio; no es transporte Deno desplegado |
| B: reservas antes del envío | reserveProviderOperation y durableOperationFetch en provider-operations.mjs, save espera COMMIT | Verificar puente SQL autenticado de operaciones; lectura sola no lo implementa |
| B: reconciliación | Drivers/recuperación locales conservan request_id y evidencia; UNKNOWN no reenvía | Evidencia durable real e identidad verificadas; no hay recuperación genérica de cualquier proveedor |
| B: familias completadas | openLocalReviewRecovery y reviewStore reutilizan resultados con hashes/versiones | Validación real entre instancias autenticadas pendiente |
| B: publicación final | stage-recovery revalida Composition, Blueprint, grafo y gates actuales | No conectada al endpoint canónico, sin autorización productiva |

El worker canónico NO integra B por el hecho de leer esos mismos datos. No se
añadió un endpoint de ejecución ni una segunda autenticación/pipeline.

## Pruebas dirigidas para aceptación futura (no ejecutadas ahora)

Selección local preparatoria, sólo si hay cambios o se autoriza refrescarla:

```
node --test tests/stage7-canonical-final-package.test.mjs tests/stage7-v18-adapter.test.mjs tests/stage7-authenticated-canonical-worker.test.mjs tests/recovery-ownership.test.mjs tests/stage7-worker-tls.test.mjs
```

Para B, antes de conectar, usar provider-operation-journal.test.mjs,
stage-checkpoint-recovery.test.mjs y las suites PostgreSQL locales existentes
con opt-in explícito. Exigir dos procesos/leases, fencing obsoleto rechazado,
COMMIT antes de envío, reserva única, resultado perdido, UNKNOWN sin reenvío,
versiones/fuentes modificadas rechazadas, cero regeneraciones y gates reales
ejecutados. Proveedores simulados; ningún PASS de infraestructura certifica
suficiencia pedagógica. Mantener los dos controles auténticos omitidos visibles.

**GO-REANUDACIÓN** requiere además puente autenticado probado de extremo a
extremo, lease/fencing transaccionales entre instancias, operaciones ambiguas
reconciliadas por el ID original y gates reales tras restauración. Hoy:
**NO-GO**, aunque posteriormente A obtenga GO. Esta tarea sólo prepara el
procedimiento; no implementa ninguno de los enlaces pendientes.
