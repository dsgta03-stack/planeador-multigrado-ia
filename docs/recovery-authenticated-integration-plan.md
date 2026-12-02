# Recuperación autenticada: preparación local

## Evidencia y alcance

Los hechos del esquema real fueron comunicados por el usuario después de una
consulta de sólo lectura: run_id UUID PK; user_id UUID nullable con FK a
auth.users(id) ON DELETE SET NULL; RLS habilitado; authenticated SELECT por
auth.uid() no nulo e igual a user_id, sin escritura directa; service_role elevado
y BYPASSRLS. No se consultó Supabase en esta tarea ni se repitió PostgreSQL.
No se afirma conocer el DDL completo, defaults, demás columnas obligatorias,
políticas adicionales, definición actual de auth.uid() ni grants de otros roles.

## Preparado e implementado localmente, no conectado

- `lib/v0125/recovery-ownership.mjs`: verifyExistingRecoveryOwner.
  Hace GET a /auth/v1/user (mismo servicio que auth.getUser) con JWT docente y
  clave publicable. Después GET a plan_runs seleccionando sólo run_id,user_id,
  filtrando por run_id y el id devuelto por Auth, con el mismo JWT sujeto a RLS.
  Comprueba propiedad no nula y coincidencia también en la respuesta. No decodifica
  JWT como prueba, no admite owner del navegador ni usa user_metadata.
  Devuelve únicamente owner/run_id al servidor. No escribe filas ni registra
  cuerpos, credenciales o mensajes arbitrarios. Reutiliza el predicado de
  persist-final-plan-snapshot-v1; no se cambió ni desplegó esa función.
- `tests/recovery-ownership.test.mjs`: 12 pruebas deterministas de protocolo y
  consistencia del borrador. Incluyen dueño nulo/ajeno, otro run, RLS sin filas,
  Auth rechazado, metadatos falsos, fallos de red/JSON y clave privilegiada indebida.
  No verifican JWT criptográfico ni RLS real; eso depende del servicio real.
- `docs/sql/recovery-checkpoints-v1.supabase.proposed.sql`: borrador de migración,
  NO aplicado ni registrado en Supabase. Conserva íntegro el cuerpo transaccional
  del SQL de laboratorio desde la creación de roles. Sustituye sólo la barrera
  de nombre de base aislada por comprobaciones de PK/FK del esquema confirmado;
  conserva comprobaciones de UUID, RLS y existencia de auth.uid(). Es create-only:
  objetos/roles existentes causan fallo, no se reemplazan ciegamente.

El SQL local probado permanece intacto. No se añadieron grants de recuperación
a anon/authenticated, ni permisos de tabla para el navegador, ni un login backend.
La sintaxis/instalación del nuevo preflight todavía no se ha probado en PostgreSQL.

## Conexión mínima diseñada, NO implementada

1. En createUnifiedPreviewServerRoute, después de leer Bearer y validar JSON,
   antes de runtimeFactory/proveedores, ejecutar la comprobación de propiedad
   únicamente cuando se autorice explícitamente recuperación autenticada.
   Con recuperación apagada conservar la ruta actual sin consultas adicionales.
   La ruta actual sólo valida formato Bearer; el helper nuevo todavía no se importa.
2. Exigir un plan_runs ya existente. La ruta actual transporta body.run_id opcional
   al adaptador canónico y no acredita ni crea esa fila antes del pipeline. Sin
   run_id devolver RECOVERY_OWNED_RUN_REQUIRED (412) antes de gastar llamadas.
   Fila inexistente, ajena, huérfana o invisible: no recuperar; no revelar dueño.
   No convertir correlation_id, blueprint_id ni composition_id en run_id.
3. Construir en servidor el contexto:
   owner = usuario verificado; project_id de fase 1 = run_id propio; attempt_id
   independiente generado por servidor al iniciar el intento. project_id aquí
   es el nombre heredado del contrato, NO una nueva columna de plan_runs.
   Los bindings conservan composition_id, Blueprint, grafo, fuentes, metodología,
   hashes y versiones. No aceptar esos vínculos como autoridad sólo por venir
   del cliente: deben contrastarse con el estado autorizado del servidor.
4. Mantener la lógica asíncrona existente. Preparar un transporte de servidor
   a PostgreSQL con conexión restringida, habilitada para el rol executor del
   contrato; no reutilizar la conexión postgres/trust del laboratorio. Cada
   transacción establece el contexto de identidad derivado de Auth, nunca un
   campo owner del navegador. Debe comprobarse antes cómo la auth.uid() real
   consume el contexto de claims y cómo se provisiona ese login de mínimos
   privilegios. No conceder a clientes la capacidad de establecer ese contexto.
   Esta conexión/credencial NO está provisionada ni implementada.
5. Las funciones privadas verifican de nuevo propiedad actual de plan_runs en
   lectura, adquisición y publicación. Una fila user_id NULL no autoriza nada.
   El owner del checkpoint sigue siendo NOT NULL aunque la fila original admita
   NULL. Tras borrar una cuenta, SET NULL hace inaccesible su recuperación;
   retención/borrado de esos checkpoints requerirá una política independiente.
6. Capturar el primer estado completo después de SGS como ya hace fase 1. Antes
   de cada REVIEW, confirmar PENDING/request_id mediante COMMIT; si falla, no
   enviar. Lease, renovación, revisión esperada, fencing, snapshots inmutables y
   validadores/gates permanecen idénticos. PENDING/ACCEPTED ambiguos sólo se leen
   por el mismo ID. Un hash no sustituye autorización.
7. Antes de usar la credencial compartida para EVIDENCE_READ, obtener request_id
   de la operación persistida en el intento autorizado y comprobar familia,
   versión, hashes y resultado. Nunca aceptar un request_id arbitrario del
   navegador como autorización. No se expone el endpoint privilegiado al cliente.

## Incompatibilidades que impiden activar ahora

- No hay garantía de un plan_runs propio antes de la generación. Puede prepararse
  la variante que exige uno existente, pero no sirve para una generación sin fila.
- No puede implementarse creación de plan_runs con seguridad sin recuperar sus
  demás columnas obligatorias, defaults, estados y contrato de creación autorizado.
  authenticated no tiene INSERT; no se cambiarán esos grants como atajo.
- Falta provisionar el canal backend privado y verificar el contexto real de
  auth.uid(). La clave compartida de Blueprint no acredita identidad docente.
- Falta decidir/verificar vigencia de la autorización de un trabajador cuando
  expira o se revoca la sesión. No se promete que getUser sea prueba de vigencia
  perpetua ni que la renovación de lease equivalga a renovar autenticación.

No se amplía el pipeline para resolver estos puntos. No se crea un segundo
sistema de autenticación, tabla de usuarios ni otro evaluador.

## Pruebas siguientes con JWT real y entorno autorizado

Sin IA: dos cuentas de prueba, un run propio por cuenta y una fila huérfana de
prueba preparada por un administrador autorizado. Comprobar acceso propio,
rechazo cruzado y NULL, JWT inválido/expirado, ausencia de INSERT y acceso directo
a checkpoints desde authenticated. No mostrar identidades ni credenciales.
Primero validar Auth/SELECT, que no cambia datos; probar escrituras/leases sólo
en un entorno aislado autorizado después de aprobar la migración y permisos.

Después verificar rol executor sin BYPASSRLS, definición auth.uid(), grants,
search_path, políticas efectivas e imposibilidad de suplantar contexto; repetir
concurrencia/fencing/COMMIT y fallos ambiguos contra esa infraestructura. No
ejecutar el script local señalado por Avast. Se necesitará otro procedimiento
de prueba previamente revisado si vuelve a ser necesario PostgreSQL.

Decisión: GO para revisar esta preparación y verificar Auth/propiedad con JWT real
en sólo lectura; NO-GO para conectar HTTP o activar recuperación de producción.
