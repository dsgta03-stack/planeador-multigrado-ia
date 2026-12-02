# Inicialización autenticada de plan_runs — preparación local

Estado: implementado localmente, experimental OFF, Edge Function NO desplegada.
No habilita checkpoints ni recuperación productiva. No se modificó Supabase,
usuarios, registros, RLS o migraciones, ni se reinició el servidor.

## Contrato reutilizado y diferencia demostrada

`plan-support-methodology-v65-beta9/index.ts:140,163` verifica con
`db.auth.getUser(token)` y hace INSERT usando exclusivamente ese user.id.
`beta10/index.ts:52,55,56` usa lo mismo, GENERATING y metadatos del motor; su
cache por request_hash sólo busca APROBADO. Ni ese SELECT antes de INSERT ni
el UUID request_hash nuevo de beta9 garantizan inicialización idempotente.
No se invocan esas funciones antiguas porque también ejecutan proveedores.

La función nueva `initialize-plan-run-v1` reutiliza el SDK fijado a 2.57.4 y
Auth.getUser; no implementa otro validador de JWT. El service_role permanece en
el entorno Edge, como en los escritores anteriores. Nunca se utiliza como JWT
docente ni se envía al navegador/servidor local. El servidor local envía clave
publicable y el JWT recibido del docente a la función de inicialización.

## Creación NEW

La bandera `MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL=1` habilita la preparación
en la UI y servidor local. La Edge usa una bandera DIFERENTE y exclusiva del
servidor: `MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED=1`. Sólo el valor exacto 1
habilita la función; ausencia, 0 y otros valores rechazan POST con 404 antes de
leer cuerpo/credenciales, construir el cliente, llamar Auth o acceder a plan_runs.
No se leen credenciales al cargar el módulo. Ningún campo o cabecera de la
solicitud puede habilitarla. `supabase/config.toml` fija verify_jwt=true para
esta función; además getUser y las comprobaciones de propiedad siguen obligatorias.
La configuración efectiva remota todavía no fue consultada ni modificada.

La solicitud local NEW (por defecto) requiere la cabecera
`x-multiplan-initialization-id`: UUID v4 que el cliente de prueba conserva ANTES
del primer envío y reutiliza para toda repetición de esa inicialización. No se
generan sustitutos ante un error. La UI experimental ya genera y conserva esa
clave en sessionStorage antes del envío, en reintentos y al recargar la pestaña.
Guarda sólo UUID, hash y estados fijos, nunca textos pedagógicos ni credenciales.
“Iniciar otro intento” cambia explícitamente el intento sin enviar una solicitud
ni borrar los metadatos anteriores. Cambiar la entrada crea otro intento.
El estado local es de la pestaña, no un checkpoint durable ni una garantía de
conservación después de cerrarla. En modo NEW no se acepta body.run_id.

La Edge recibe `{mode:'NEW',initialization_id,input_json}`. Primero verifica Auth;
owner, user_id, metadatos editables y campos de credenciales del cuerpo nunca
determinan el propietario. El INSERT incluye:

- run_id = initialization_id; user_id = id devuelto por Auth.
- input_json = entrada de planeación sin identidad/credenciales ni control de
  transporte; request_hash = SHA256 canónico de esa entrada, versión de contrato
  y engine_version. No es el hash curricular ni reemplaza los bindings de fuentes.
- engine_version = MULTIPLAN_SHADOW_PIPELINE_V1;
  retrieval_version = PLAN_RUN_PREFLIGHT_V1.
- retrieval_json con versión de inicialización; status = GENERATING;
  model_provider = google; model_name = gemini-3.5-flash-lite (modelo planificado,
  no afirmación de que haya sido ejecutado). No cambia el modelo del runtime.

Se conservan nombres/campos/status de los INSERT existentes; los valores de
versión identifican el motor actual. La totalidad de CHECKs/defaults/columnas
obligatorias del esquema real todavía debe contrastarse con un INSERT autorizado.
No se supone que un fixture demuestre la aceptación real de estos metadatos.

El run_id no proviene de composition_id. Elegir el UUID de inicialización no
acredita propiedad: toda lectura usa run_id + user.id autenticado. Se aprovecha
la PK UUID única real confirmada, sin inventar una restricción UNIQUE request_hash.

## Persistencia e idempotencia

1. Lectura propia por run_id/user_id. Si falla la lectura, no se intenta INSERT.
2. Si ya existe, comprobar request_hash, engine y versión antes de reutilizar
   la inicialización. Entrada diferente: 409. Nunca sobrescribir/upsert.
3. Si no existe, INSERT con el mismo UUID explícito. Concurrencia: la PK sólo
   admite una fila. Ante 23505 se vuelve a leer únicamente el registro propio.
4. Resultado no confirmado (red, respuesta inválida, error DB): fallo cerrado,
   ningún proveedor. No hay retry automático. Una repetición explícita mantiene
   el UUID; puede leer el registro que sí llegó a confirmarse. Un INSERT repetido
   con ese mismo UUID tampoco puede crear una segunda fila.
5. Sólo una respuesta CREATED/201 permite entrar en el runtime. EXISTING/200 se
   convierte localmente en PLAN_RUN_ALREADY_INITIALIZED/409, sin volver a generar.
   Esto también evita que el perdedor de una inicialización concurrente inicie
   otra generación. No se promete completar automáticamente un trabajo que nunca
   arrancó después del INSERT, ni idempotencia arbitraria de todas las etapas.

La clave debe mantenerse estable. Dos claves diferentes expresan intentos
diferentes aunque tengan la misma entrada. No se afirma deduplicación global
por contenido ni protección contra crear deliberadamente múltiples intentos.

## Reanudación RESUME

`body.plan_run_mode='RESUME'` y body.run_id UUID existente. Se reutiliza
verifyExistingRecoveryOwner: GET /auth/v1/user y SELECT de plan_runs con JWT
docente sujeto a RLS, más comprobación explícita de propietario no nulo.
Fila inexistente/ajena/huérfana: 404. No hay escritura ni creación alternativa.

Una verificación propia correcta todavía termina con
PLAN_RUN_RESUME_NOT_CONNECTED/409: no se reinicia el pipeline completo ni se
afirma recuperación. Conectar el almacén durable y sus bindings sigue separado.

## Rutas

`createUnifiedPreviewServerRoute` aplica el preflight bajo bandera, después del
lock de concurrencia y antes de crear runtime/proveedores. Cubre los alias reales
/api/gemini-plan y /api/v0125/unified-plan. El run_id confirmado llega al adaptador
canónico, por lo que se asocia a la futura persistencia final.

`createCertifiedServerRoute` aplica el mismo preflight a /api/certified-plan, sin
duplicar Auth ni INSERT. Sólo bajo bandera incluye el run_id confirmado en entrada
y respuesta. Los contratos previos permanecen iguales con bandera apagada.
Errores del preflight usan una lista fija de códigos; no se reflejan mensajes
arbitrarios, JWT ni errores DB. El lock existente se libera también en esos casos.

## Pruebas y límites

Pruebas locales: creación, Auth inválido, falsificación de owner/metadatos,
propietario NULL/ajeno, inexistencia, persistencia fallida, respuesta perdida
después de guardar, inicializaciones simultáneas con la misma clave, cambio de
entrada, ausencia de clave, bandera apagada y bloqueo antes del runtime. Los
proveedores y Supabase están simulados; esto NO verifica Auth, RLS ni concurrencia
real contra Supabase. Ningún gate curricular se sustituye para aprobar un plan.

No se modifica el estado posterior de plan_runs automáticamente: GENERATING
describe la inicialización, no READY_FOR_TEACHER. La transición final/errores y su
retención siguen pendientes; el preflight no convierte ese estado en aprobación.

Antes de una prueba autenticada de escritura hacen falta: autorización explícita
de despliegue de esta función, revisión de configuración/plataforma y permisos,
validación del DDL completo/constraints, y autorización de crear un intento de
prueba con sesión real mediante un mecanismo seguro. Probar la función aislada
no requiere IA. No activar la bandera de generación para esa comprobación aislada.
No se solicitan JWT ni claves copiados al chat. No se ejecutará el script señalado
por Avast. Recuperación y WORKED V2 permanecen desactivados.

Actualización de cierre: 77/77 pruebas Node dirigidas (incluyen UI real en VM y
GET local de la aplicación), npm test, test:routes y check:v0124 PASS.
Deno 2.1.4 portable oficial: deno check --frozen PASS y deno test con entrypoint
real/SDK fijado, HTTP simulado, sin allow-net/allow-env: 1 test y 6 pasos PASS.
Se añadieron deno.json aislado, lockfile y versión explícita de tipos JSR.
El grafo resuelve sin errores. No hay CLI Supabase ni Docker disponibles, por
lo que no se produjo/verificó el ESZIP real de Supabase ni se probó el runtime
desplegado. Deno no sustituye esa comprobación. git diff --check PASS.

Decisión: GO limitado para solicitar el despliegue exclusivo de la función con
la bandera apagada, como prueba controlada del empaquetado de plataforma.
Este GO no afirma que ESZIP esté verificado y no autoriza ejecutarlo en esta tarea.
NO-GO para activar generación, recuperación o escrituras reales hasta autorizar
la prueba de inserción y verificar sesión/constraints reales. El servidor activo
no se reinició y ambas banderas siguen desactivadas por defecto.

Comprobación focalizada posterior: deno check --frozen PASS y entrypoint Deno
con 8 pasos PASS. Uno usa un servidor HTTP efímero en 127.0.0.1 (no puerto 3000)
y comprueba cinco valores de bandera inactivos con JWT sintético aceptado por
Auth simulado, UI encendida e intentos de habilitación por cuerpo/cabecera.
Cero accesos a credenciales/Auth/DB y cero inserciones. Otro comprueba que copiar
el request_hash del registro no permite aceptar entrada distinta: el servidor
calcula su propio SHA256 y devuelve conflicto. No se probó un JWT real.
Comando local: deno test --cached-only --no-prompt --allow-net=127.0.0.1
--config supabase/functions/initialize-plan-run-v1/deno.json
tests/deno-plan-run-preflight.test.ts. No requiere allow-env ni red externa.
