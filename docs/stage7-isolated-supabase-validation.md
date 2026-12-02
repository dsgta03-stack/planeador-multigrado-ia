# Etapa 7: procedimiento de aceptación aislada (NO ejecutado en Supabase)

## Decisión y límites

GO para preparar/revisar este paquete. La ejecución remota requiere autorización
separada del proyecto/branch exacto, costo y operaciones. NO-GO para activar
recuperación productiva. Auth/JWT/RLS reales permanecen PENDIENTES. Las pruebas
con JWT simulados o SET LOCAL de claims no sustituyen la prueba con dos docentes.

No utilizar el proyecto dvcrwzxznuqongutnifn, su UUID de preflight ni sus usuarios.
No usar un branch con datos copiados de docentes. El destino debe tener esquema
verificado y plan_runs vacío, sin secretos de IA, sin cron/webhooks/consumidores
que ejecuten IA. No reutilizar sesiones del proyecto actual: los dos docentes
son cuentas desechables DEL PROYECTO AISLADO. No se crean aquí proyectos/cuentas.

## Paquete y reconstrucción offline

`node scripts/prepare-stage7-validation.mjs` genera
`artifacts/recovery-stage7-managed-grants/` con migration.sql, security-audit.sql,
rollback-disable.sql, catalog-fingerprint.sql, catálogo esperado local,
acceptance-results.template.json, RUNBOOK.md y manifest.json. No hay secretos ni conexiones.
El manifiesto contiene SHA-256 exactos de SQL, módulos de recuperación/adaptadores,
gates y los siete archivos del gateway. Rehacer el paquete invalida cualquier
aceptación anterior si cambian los hashes. Guardar evidencias fuera del navegador.

SQL de origen: recovery-checkpoints-v1.supabase.proposed.sql y
recovery-stage-checkpoints-v1.proposed.sql. Sus cuerpos se incluyen sin alterar
reglas ni transiciones; se retiran BEGIN/COMMIT interiores para UN único COMMIT.
La variante corregida sustituye auth.uid() en funciones/políticas PRIVADAS por
verified_actor_uid() SECURITY INVOKER, sin delegar permisos del esquema auth.
La política docente preexistente de plan_runs no se altera. Consultar
MANAGED_GRANTS_RESULTS.md para los límites del helper y la evidencia local.
Se añade un GRANT SET temporal al instalador para que no dependa de SUPERUSER,
se fija pg_temp al final del search_path, se revocan accesos explícitos de
anon/authenticated/service_role y se añade el worker NOLOGIN. Al finalizar se
revoca la pertenencia temporal al rol propietario.

No se instaló Supabase CLI ni se inventó un nombre timestamp de migración. El
SQL es un artefacto revisable reproducible, NO una migración registrada aún.
En un checkout NUEVO y separado, el operador autorizado debe comprobar
`supabase --version`, `supabase migration new --help` y crear el archivo mediante
`supabase migration new recovery_stage7_isolated`. Copiar migration.sql a ese
archivo, comparar SHA-256 y revisar el destino antes de cualquier db push.
No enlazar ni ejecutar db push desde este checkout de MULTIPLAN.

## Requisitos previos verificables

1. Dos pruebas independientes de destino: project_ref del panel/control plane y
   origen HTTPS del proyecto; ambos distintos del proyecto actual. Comparar con
   host de conexión directa `db.<ref>.supabase.co`. No aceptar URLs con query,
   credenciales embebidas ni sslmode distinto de verify-full.
2. TLS verificado con CA y hostname correctos. Si la conexión directa IPv6 no
   funciona, DETENER; este paquete no certifica un pooler alternativo. Una futura
   variante debe verificar por separado su modo, identidad y semántica de sesión.
3. PostgreSQL 17 compatible, auth.users/auth.uid reales, roles anon/authenticated/
   service_role, esquema plan_runs exportado y revisado sin datos. Se verifican
   run_id UUID PK, user_id UUID nullable FK auth.users ON DELETE SET NULL, RLS.
   El DDL completo real no está en el repositorio: no sustituirlo por el fixture
   mínimo usado localmente ni afirmar compatibilidad total de todas sus columnas.
4. El instalador necesita CREATEROLE, crear esquema y conceder SET temporal,
   USAGE public y SELECT/REFERENCES sobre plan_runs. Sólo necesita USAGE auth
   para las comprobaciones iniciales de metadatos; NO GRANT OPTION sobre auth
   ni auth.uid. No delegar esos permisos. El acceso temporal del instalador al
   helper privado se revoca antes de COMMIT.
   Si falta cualquiera, rollback completo; no resolver dando SUPERUSER/BYPASSRLS.
5. A y B creados mediante Auth del entorno aislado. Un run sintético por cada
   uno y uno huérfano preparados DESPUÉS de instalar, mediante operación de
   fixture expresamente autorizada y respetando columnas/defaults reales.
   No habilitar initialize-plan-run-v1 ni el pipeline para preparar esos fixtures.

## Aplicación futura, todavía NO autorizada

Sólo con destino y cambio aprobados, conexión TLS verify-full, credenciales
administrativas fuera de argumentos/logs (almacén seguro/PGPASSFILE protegido),
ejecutar con psql ON_ERROR_STOP=1. No poner contraseña/JWT en comandos ni SQL.
En la misma conexión fijar, tras el guard externo de destino:

```
SET multiplan.validation.project_ref = '<REF_AISLADO_VERIFICADO>';
SET multiplan.validation.authorized_isolated = 'YES';
\i migration.sql
\i security-audit.sql
```

Los SET son reconocimientos del operador, NO prueba de identidad de la base;
por eso no sustituyen el pin externo de URL/host/TLS. La migración además exige
plan_runs vacío, roles/esquema nuevos y rol instalador no navegador/service_role.
Falla sin efectos parciales. No contiene INSERT de plan_runs ni habilita LOGIN.
No registra automaticamente esta migración en el ledger de Supabase.

## Autenticación y worker

El navegador inicia sesión normalmente contra Auth aislado. Mantener dos
perfiles separados A/B; reutilizar su cliente Auth en memoria y envío Bearer
habitual a un runner aislado autorizado. No copiar JWT al chat, consola, archivos,
captures de red ni evidencias. Nada de contraseñas o service_role en navegador.

`scripts/stage7-validation-contract.mjs` prepara el límite de prueba reutilizando
verifyExistingRecoveryOwner: GET Auth user y GET plan_runs con MISMO JWT y clave
publicable, sujeto a RLS. Su fetch sólo redirige esos GET al destino verificado;
no cambia la URL del helper de producción. El owner sale de Auth, no de body,
JWT decodificado o user_metadata. La prueba opaca es de servidor, de un uso y
vence en cinco segundos; no puede reconstruirse desde JSON ni cruzar instancias.
Cada transacción nueva/renovación necesita nueva comprobación de sesión/propiedad.

La migración deja multiplan_stage7_worker NOLOGIN y sin DML directo. No existe
aún un transporte remoto aprobado: el de laboratorio ejecuta postgres/trust
loopback y NO se puede apuntar a Supabase. Antes de aceptación de escrituras
deberá provisionarse un login worker de prueba con secreto efímero servidor-only,
VALID UNTIL, límite de conexiones y pertenencia exclusivamente al executor.
Esa provisión y el runner remoto requieren autorización y revisión separadas.

El transporte debe ejecutar BEGIN, SET LOCAL ROLE multiplan_recovery_executor,
SET LOCAL de request.jwt.claims/sub derivados SÓLO de la prueba Auth recién
verificada, función del contrato y COMMIT, sobre la MISMA conexión. Probar la
definición REAL de auth.uid y que un pool no herede claims. No interpolar SQL
desde navegador; reutilizar serialización segura. El worker nunca acepta un
request_id arbitrario para buscar evidencias fuera del intento autorizado.

Riesgo explícito: quien controla la conexión SQL confiable puede establecer
claims. RLS no autentica por sí sola esos valores. Un worker comprometido es una
frontera de confianza; no se afirma protección contra suplantación por un
administrador/BYPASSRLS. El docente no recibe ese login ni SET ROLE ni RPC privada.

## Matriz obligatoria (sin aprobación automática)

Cada caso debe almacenar PASS/FAIL/NOT_RUN y referencias de evidencia; un valor
SIMULATED_PASS no acredita aceptación real. Estado inicial: todos NOT_RUN.

| Grupo | Prueba / resultado requerido |
|---|---|
| Auth | A y B GET /auth/v1/user 200 con sesión legítima; dueño derivado del servidor |
| Propiedad | Cada uno lee su run; el otro no; huérfano/inexistente sin acceso |
| Sesión | JWT inválido, expirado y ausente rechazados ANTES de abrir transacción |
| Suplantación | body.owner/user_id y proof JSON ignorados/rechazados; run ajeno no autoriza |
| Artefactos | authenticated/anon/service_role sin USAGE/RPC/DML privado; otro docente no lee payload ni request_id |
| Privilegios | Worker sin rol owner/SUPERUSER/BYPASSRLS/DML; sólo funciones concedidas |
| Intención | Reserva y SENT visibles desde segunda conexión DESPUÉS de COMMIT, antes del proveedor simulado |
| Fallos | Fallo de COMMIT => cero envíos; respuesta perdida => UNKNOWN, sólo EVIDENCE_READ simulado por mismo ID |
| Concurrencia | Dos conexiones/procesos worker: un lease; holder viejo y fence viejo no publican |
| Atomicidad | Transacción abortada deja cero revisión/artefacto/reserva parcial; lease vencido durante publicación rechaza |
| Reinicio | Reiniciar SÓLO runner de prueba, no Supabase/MULTIPLAN; recuperar sin repetir etapas/familias completadas |
| Versiones | Cambiar Blueprint/snapshot/metodología/grafo/prompts/hash rechaza; no aprobar por estructura sola |
| Gates | Misma validación local, SGS y critical gate al restaurar; UNKNOWN bloquea READY_FOR_TEACHER |

Las respuestas IA siguen siendo simuladas y no se despliega el gateway generativo
para esta aceptación. Denegar red al runner salvo Auth/REST del proyecto aislado
y PostgreSQL verificado; interceptar transporte de proveedores con mocks que
fallen si intentan una URL real. Cero claves Gemini/Claude en ese entorno.

## Versiones y evidencia

Antes de pruebas comparar manifest.modules con módulos exactos del runner.
No basta commit/version de etiqueta: este working tree contiene cambios sin commit.
Para las funciones SQL, ejecutar catalog-fingerprint.sql como lectura del
instalador aislado. Comparar con expected-database-catalog.json mediante
compareDatabaseCatalog: hashes de funciones, propietarios, settings, ACL,
políticas y restricciones. Se exportaron realmente 12 funciones, 4 políticas y
19 restricciones en PostgreSQL 17.12 local. Los textos SQL compilados no igualan
byte a byte el archivo de migración. Registrar versión PostgreSQL y diferencias;
si difiere una función, no aceptar. security-audit.sql verifica privilegios sin
imprimir código ni datos de docentes. Definiciones/huellas SQL no son secretos.

Si posteriormente se despliega una Edge Function aislada, descargar su bundle y
comparar TODOS los archivos/imports contra el manifiesto, además de verify_jwt y
estado. No se despliega ninguna en esta etapa; DEPLOYED_FUNCTION_DIGEST_MATCH
queda NOT_RUN/NO_GO si una ruta depende de un bundle aún no verificado. Si no se
usa ninguna Edge Function, registrar NOT_APPLICABLE_NO_DEPLOYMENT explícito y
usesDeployedFunctions=false; no inventar un PASS de despliegue. La ruta
de aceptación local simulada no requiere publicar código de IA.

Evidencias: fecha UTC, alias A/B, ref aislado, hash del manifiesto, roles/grants,
request_id sintéticos, revisión/fence/lease, conteos, COMMIT observado y decisiones
de gates; nunca JWT, auth headers, contraseñas, emails, nombres o payload docente.
Guardar artefactos sintéticos completos con ACL local privada y retención corta;
generar results.json con NOT_RUN por defecto. No presentar mocks como Auth real.
Los dos controles positivos pedagógicos auténticos siguen OMITIDOS: ni estas
pruebas ni la simulación acreditan por sí solas calidad curricular.

## Cierre, reversión y eliminación

1. Detener solicitudes nuevas y apagar el runner aislado. No reanudar UNKNOWN.
2. Con destino verificado, ejecutar rollback-disable.sql autorizado: worker
   NOLOGIN y revocación de executor. Cerrar sus conexiones; esperar expiración
   de leases y comprobar que no queda trabajador activo. No matar otros procesos.
3. Archivar manifest/resultados/huellas y comprobar conteos de fixtures sólo
   propios. Se conserva el checkpoint: no borrar filas para forzar rollback.
4. No existe down destructivo automático: las familias de etapas ya almacenadas
   impiden restaurar ciegamente el CHECK antiguo. Quarantena es la reversión segura.
5. Revocar sesiones y credenciales de prueba. Eliminar SÓLO el proyecto/branch
   aislado tras autorización explícita, comprobar ref otra vez contra el manifiesto
   y control plane; nunca merge hacia producción. No hacer DROP CASCADE sobre
   esquemas de aplicación ni borrar usuarios/plan_runs del proyecto actual.
6. Verificar desaparición del recurso y fin de costos con el panel; sin permisos
   de eliminación, dejar NOLOGIN/cierre y documentar retención/costo pendientes.

Fuentes consultadas: documentación oficial Supabase de RLS, Database Functions,
Postgres Roles y CLI migration new; PostgreSQL 17 Role Membership/CREATE ROLE.
La preparación es reproducible, pero los permisos de un Supabase administrado,
la identidad real, el transporte privado y las versiones desplegadas no quedan
certificados hasta ejecutar esta matriz en el destino aislado autorizado.
