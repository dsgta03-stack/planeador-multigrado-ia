# Etapa 7: corrección de permisos administrados (sólo laboratorio)

## Resultado y alcance

GO local para revisar el paquete corregido y preparar una validación aislada
expresamente autorizada en MULTIPLAN-LAB (`uttzuegoegquowakyfoh`). NO-GO para
recuperación productiva. No se ejecutó SQL ni Auth contra Supabase remoto.
El ZIP de prevalidación y BLOQUEO_PERMISOS_SUPABASE.md no estaban disponibles
en los archivos locales; se reprodujo el hecho comunicado por el usuario.

## Defecto reproducido y corrección

El instalador sintético tiene USAGE auth y EXECUTE auth.uid(), pero NO GRANT
OPTION. Los GRANT originales producen avisos de "no privileges were granted";
el destinatario sigue sin permisos. Un exit code cero de GRANT no basta.
La fixture anterior tenía Auth propiedad del instalador y no reproducía esto.

`node scripts/prepare-stage7-validation.mjs` genera por defecto la variante
`artifacts/recovery-stage7-managed-grants`. Los borradores y el ZIP anteriores
se conservan como evidencia histórica; NO instalar el paquete antiguo.
La variante elimina exclusivamente la delegación de permisos Auth y sustituye
auth.uid() en funciones/políticas privadas por verified_actor_uid().
La política docente original de plan_runs no cambia.

El helper es SQL STABLE SECURITY INVOKER, propiedad de un rol NOLOGIN/NOBYPASSRLS,
en esquema privado, sin EXECUTE PUBLIC/anon/authenticated/service_role. Conserva
precedencia de claim.sub válido; cuando está vacío o ausente utiliza sub del JSON,
conforme al comportamiento MULTIPLAN-LAB confirmado por el usuario. No convierte
UUID inválidos en identidades. El helper anterior no hacía fallback con sub vacío:
esa diferencia está corregida. El parche adjunto y el DDL completo remoto no estaban
disponibles localmente; no se afirma equivalencia de otros casos no documentados.

El propietario de plan_runs necesita resolver el helper al crear su política:
recibe USAGE/EXECUTE temporales y se revocan antes del único COMMIT. También se
revoca SET al rol propietario. La auditoría verifica que no quedó ese acceso.

## Frontera de confianza obligatoria

El helper NO autentica JWT ni demuestra el origen de una variable PostgreSQL.
Sólo el worker privado puede establecer SET LOCAL claims en una transacción,
después de verifyExistingRecoveryOwner (Auth getUser + SELECT propio con RLS).
createIsolatedOwnershipBoundary usa prueba opaca, de un solo uso y con caducidad;
rechaza identidades enviadas por el navegador, copiadas o de otro verificador.
No usar user_metadata como identidad, ni exponer SQL/RPC que acepte owner/claims.
Los roles del navegador no tienen acceso privado ni pertenencia al executor;
el worker sigue NOLOGIN. No se provisiona ni despliega aquí un worker remoto.

Un administrador o una conexión SQL confiable comprometida pueden falsificar
GUCs: este helper no evita eso, igual que auth.uid(). La exclusividad del worker
y la verificación JWT reales siguen pendientes de prueba en el entorno aislado.
worker-boundary.reference.mjs es referencia para el checkout, NO un ejecutable
autónomo del ZIP; requiere recovery-ownership.mjs y no configura conexiones.

## Pruebas ejecutadas realmente

PostgreSQL 17.12 portable, sin servicio Windows, 127.0.0.1:55443, clusters
artifacts/postgres-managed-grants-20261122/{data,data-final}. No datos reales.

- Instalación/auditoría desde cero: 10/10 PASS (incluye contenedor Node).
- Matriz explícita de claims, una conexión nueva por caso: 7/7 PASS.
- Transacciones existentes sobre el SQL corregido: 14/14 PASS (13 escenarios).
- Adaptadores y journal real PostgreSQL: 12/12 PASS (11 escenarios), proveedores
  simulados. COMMIT observado desde otra conexión antes de enviar; UNKNOWN sólo
  lee el request_id original; nunca reenvía una solicitud ambigua.
- SQL adicional A/B: ambos leen exclusivamente su run; huérfano invisible;
  acceso cruzado privado y claims ausentes rechazados. Transacción revertida.
- Reproducción GRANT sin opción: destinatario sin permisos, transacción revertida.
- Contrato de identidad/paquete anterior: 14/14 PASS, Auth simulado explícito.
- Paquete corregido: 2/2 PASS.
- Regresiones conjuntas: 671 PASS, 2 omitidas, 0 FAIL.
- Deno: check PASS, test 1 PASS con 12 pasos; npm test y check:v0124 PASS.

Las dos omitidas pedagógicas siguen sin evidencia auténtica suficiente y no
certifican suficiencia curricular. Ninguna prueba llamó a Gemini o Supabase.
Los logs íntegros están en artifacts/managed-grants-*.log. Las copias de ejecución
managed-stage5-real.test.mjs / managed-stage6-real.test.mjs sólo cambian destino
local, imports de fixtures y ruta del cluster frente a las suites originales.

Se probaron lease/fencing antiguos, una sola adquisición/publicación concurrente,
revisión obsoleta, rollback sin artefacto ni reserva parciales, inmutabilidad,
adulteración, COMMIT fallido cero envíos, reinicio real del PostgreSQL desechable,
resultados tardíos, versiones distintas y recuperación con mismo request_id.

## Huellas, instalación futura y reversión

expected-database-catalog.json contiene SHA-256 de 13 funciones, 4 políticas y
19 restricciones, ACL, propietario y search_path. manifest.json liga los bytes
del paquete, fuentes y módulos. Recalcular catalog-fingerprint.sql en el destino
y comparar; una diferencia exige revisión, nunca aceptación automática.

RUNBOOK.md conserva el procedimiento aislado; ningún paso remoto fue ejecutado.
No instalar la fixture sintética Auth ni las pruebas en Supabase. El esquema
inicial real debe existir, plan_runs debe estar vacío y la identidad del destino
debe comprobarse externamente con TLS, no mediante GUCs declaradas.
La reversión rollback-disable.sql deja worker NOLOGIN y revoca executor, conserva
historial/datos; no borra objetos. No habilitar LOGIN ni generación en esta tarea.

Pendiente: comprobar permisos del instalador y definición auth.uid reales,
aplicar el paquete sólo con autorización, dos sesiones docentes legítimas y
worker privado verificado, aislamiento remoto, fingerprints y pruebas de lease
en la infraestructura definitiva. Hasta entonces no hay Auth/RLS remoto PASS.

## Cierre del helper: límite pendiente del esquema completo

La corrección final sólo cambia la huella de verified_actor_uid(); las otras 12
funciones, las 4 políticas y las 19 restricciones conservan sus definiciones.
El nuevo laboratorio está en artifacts/postgres-stage7-empty-sub-20261122/data.
Las pruebas de esta corrección se guardan en artifacts/stage7-empty-sub-*.log.
El primer lanzamiento conjunto de instalación/matriz ejecutó la matriz antes de
crear la base; se corrigió el orden ejecutándolas secuencialmente. Los fallos de
ese lanzamiento son de preparación, no se ocultan ni se cuentan como PASS.

NO se ejecutó el esquema COMPLETO de public.plan_runs: no existe su exportación
en el checkout ni hay adjunto accesible. Sólo está la fixture mínima de dos
columnas, PK/FK y RLS, identificada expresamente como sintética. No se inventaron
columnas, índices, defaults ni triggers para reemplazar ese DDL. El paquete del
helper queda corregido; cerrar la aceptación de instalación sobre el esquema
completo requiere ese archivo. NO-GO para declarar cumplido ese requisito.
