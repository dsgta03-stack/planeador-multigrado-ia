# Etapa 7: compatibilidad final del instalador con pg_read_all_data

## Decisión

GO para instalar la migración corregida de checkpoints en MULTIPLAN-LAB
`uttzuegoegquowakyfoh`, mediante una operación remota autorizada por separado.
La validación LOCAL está cerrada. No se ejecutó SQL remoto, no se habilitó
recuperación productiva y no se verificó Supabase Auth real en estas pruebas.

Este informe sustituye los diagnósticos históricos conservados en el ZIP.
La instalación real de plan_runs ya fue confirmada por el usuario: NO volver
a aplicar plan_runs.full.source.sql en MULTIPLAN-LAB si la tabla ya existe.
Esa copia se conserva como evidencia del esquema completo usado localmente.

## Parche exacto y alcance

Fuente: `C:\Users\Sanchez O\Downloads\multiplan_stage7_pg_read_all_data_compat.patch`.
Se aplica únicamente al DO de auditoría de migration.sql y al mismo DO del
archivo security-audit.sql; se actualiza su fuente local
`docs/sql/stage7-managed-security-audit.sql`. Se incluye installer-usage.patch.

El chequeo anterior confundía USAGE efectivo heredado de pg_read_all_data con
el GRANT explícito temporal. La corrección consulta aclexplode(pg_namespace.nspacl)
y rechaza sólo si queda USAGE cuyo grantee es session_user. No modifica grants,
pertenencias, RLS, funciones de recuperación, lease, fencing ni lógica curricular.

El ZIP de origen es recovery-stage7-integrated-final-20261122.zip, SHA-256
`b1a9a7089b60fc8b58cb1e411e7fe47a0c542583db252215567b589496ccc363`.
source-manifest.before-patch.json conserva su manifiesto anterior. La comparación
de código demuestra que migration.sql sólo recibió el parche suministrado.
El generador local reproduce la misma migración normalizando exclusivamente EOL.

## Prueba real en PostgreSQL local

PostgreSQL portable 17.12, 127.0.0.1:55443, sin servicio Windows ni datos reales.
Cluster: artifacts/postgres-stage7-pg-read-20261123/data.
Se aplica el DDL completo suministrado (SHA-256
`ffc4af45eff1690595e76f6cf18fd56332c62ff8012ec95ebbc3012eab41a9b5`),
con 16 columnas, 3 restricciones, 5 índices y trigger.

El instalador stage7_installer es NOSUPERUSER, hereda pg_read_all_data y tiene
USAGE auth/EXECUTE auth.uid sin GRANT OPTION. Auth tiene un propietario separado.

Resultados focalizados: 13/13 PASS, incluidos:

1. La migración ANTERIOR falla con TEMPORARY_INSTALLER_ACCESS_NOT_REMOVED; la
   transacción deja el esquema privado ausente. Se reproduce el fallo reportado.
2. La migración corregida se instala en ese mismo entorno.
3. USAGE efectivo sigue siendo TRUE por herencia y no hay ACL explícito residual.
   La auditoría corregida pasa.
4. Se añade deliberadamente un GRANT USAGE explícito al mismo instalador.
   La auditoría rechaza con TEMPORARY_INSTALLER_ACCESS_NOT_REMOVED.
5. Se revoca en finally únicamente ese permiso de prueba; la auditoría vuelve
   a pasar aunque el acceso efectivo heredado sigue presente.
6. El catálogo completo de plan_runs conserva columnas, defaults, índices,
   restricciones, función, trigger, política docente y grants previos.
7. Coincidencia exacta de 13 funciones, 4 políticas de RECUPERACIÓN y 19
   restricciones PRIVADAS. La política docente y las 3 restricciones de
   plan_runs son adicionales; no confundir estos ámbitos.
8. A/B sólo acceden a sus filas; huérfano invisible, identidad vacía y acceso
   privado cruzado rechazados. Roles del navegador y service_role no reciben
   acceso al esquema privado. El helper conserva SECURITY INVOKER.

Las huellas se vuelven a consultar después de las suites y el catálogo esperado
se regenera desde PostgreSQL. Las definiciones y huellas de las 13 funciones,
4 políticas y 19 restricciones permanecen idénticas: el DO de auditoría no es
una función persistida. Cambian SHA-256 de migration.sql, security-audit.sql
y los manifiestos que los vinculan.

## Regresiones finales

- Claims: 7/7 PASS (sub válido, vacío, ausente y fallback JSON).
- Transacciones PostgreSQL reales: 14/14 PASS.
- Operaciones/adaptadores con proveedor simulado: 12/12 PASS.
- Suites generales: 673 PASS, 2 omitidas, cero fallos.
- Deno check PASS; test PASS con 12 pasos; npm test y check:v0124 PASS.
- Node --check de los scripts y git diff --check PASS.

Se probaron exclusión entre conexiones, revisiones obsoletas, lease vencido,
fencing antiguo, atomicidad, corrupción/inmutabilidad, COMMIT previo a envío
simulado, persistencia fallida con cero envíos, UNKNOWN sin reenvío, respuestas
tardías y recuperación tras reinicio real del PostgreSQL desechable. La copia
de laboratorio mantiene el lease de 5 segundos y espera real de 5,2 segundos
para respuesta tardía, ya documentados en la validación integrada anterior.
No se cambiaron tiempos de producción ni aserciones de seguridad.

Los logs íntegros están en artifacts/stage7-pg-read-*.log. integrated-results.json
incluye cantidades y huellas de las evidencias finales; integrated-manifest.json
vincula todos los archivos del ZIP. Las referencias de tests se ejecutan desde
este checkout con sus módulos existentes, no son un nuevo pipeline.

Las dos omitidas pedagógicas siguen pendientes de evidencia auténtica; no se
presentan como PASS. Auth está SIMULADO: SET LOCAL claims no verifica JWT.
Los permisos efectivos preexistentes del administrador no se eliminan ni se
presentan como privilegios concedidos por esta migración. El worker privado
sigue obligado a verificar JWT y propietario antes de establecer las claims.

## Operación autorizable y límites

Usar únicamente migration.sql de ESTE paquete, después de comprobar proyecto,
esquema completo, plan_runs vacío y ausencia de roles/esquema parciales. No
aplicar DDL de Auth sintético ni tests en Supabase. El fallo previo fue
transaccional en laboratorio; no presumir sin comprobarlo que la instalación
remota tampoco dejó objetos. El RUNBOOK mantiene las precondiciones fail-closed.

No se requiere alterar funciones, esquemas ni datos de producción para este
parche. La reversión sigue siendo rollback-disable.sql, sin borrar historial.
No habilitar LOGIN del worker, generación, WORKED V2 ni recuperación productiva.
No hay llamadas a Gemini, cambios remotos, commits ni push. Los servidores
MULTIPLAN 62045/62046 no se reinician; sólo se detiene el PostgreSQL desechable.
