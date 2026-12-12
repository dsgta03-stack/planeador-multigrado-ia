# Exportación y reversión de actividades LTG

## Fuente autorizada

Proyecto original `dvcrwzxznuqongutnifn`. Tabla única `public.ltg_project_activities`. La consulta es de solo lectura y el archivo queda fuera de Git. El manifiesto fija el orden, los 2,364 IDs originales, los 427 proyectos, las seis huellas del respaldo provisional de LAB y el SHA-256 de los 3,371,286 bytes canónicos del origen. Para la exportación se excluyen tablas de usuarios, credenciales, sesiones, historial y planeaciones.

### Usar el acceso de PostgreSQL ya autorizado

Desde la raíz del worktree, utilice el host de conexión del **proyecto original** y su CA validada. Para IPv4 mediante Session Pooler use la identidad `postgres.dvcrwzxznuqongutnifn` y el host que el panel **Connect** muestra para el original. Para conexión directa use `db.dvcrwzxznuqongutnifn.supabase.co` y `postgres`. La contraseña se introduce únicamente en el prompt de `psql`; el comando no toma credenciales como parámetros.

```powershell
& .\scripts\curricular\export-r5-curricular-catalog-readonly.ps1 -ActivitiesOnly -PsqlPath $psqlExe -HostName $originalHost -UserName $originalUser -CaFile $originalCa -OutputPath .\artifacts\ltg-activities.ndjson
```

El exportador habilita TLS `verify-full`, fija UTF-8, abre una transacción de solo lectura, normaliza a LF sin LF final, valida huella y guarda el archivo sin sobrescribir.

### Usar una sesión ya autenticada del panel

En el SQL Editor del original ejecute la consulta de `docs/sql/lab-ltg-activities-export-readonly.sql` sin límite de resultados y descargue el CSV de la cuadrícula de resultados. Guárdelo como `artifacts/ltg-activities-original.csv`. El campo de texto `row_json` conserva la serialización de PostgreSQL. El normalizador acepta CSV de una columna, JSON de objetos con esa columna o NDJSON producido por psql. Una exportación incompleta o con objetos reserializados se rechazará.

### Evidencia de la exportación · 2026-12-11

El CSV descargado por el operador desde el proyecto original se validó sin conectarse a Supabase. El NDJSON de 3,371,286 bytes contiene 2,364 actividades verificadas de 427 proyectos, con IDs y pares proyecto–orden únicos. Concordó con la huella canónica del origen: `c4c8137914392d1c865c6802d56ef1329acfda6c6e2f6b5fe6d1df28958eb22c`. El generador preservó los textos y los metadatos de procedencia. La evidencia acredita la correspondencia con el origen y su estado de verificación registrado.

PostgreSQL 17.12 cargó y revirtió las 2,364 actividades reales sobre una línea base local sintética de seis registros. Pasaron la reejecución, la recuperación exacta de esa línea base, el rechazo de cambios ajenos y el aislamiento de permisos. La reversión de búsqueda conservó las RPC anteriores y los 4,511 registros de catálogo. La búsqueda devolvió diez resultados en cada grado, del 1.º al 6.º.

El paquete local para LAB está en `artifacts/lab-consolidation-ready-20261211`. El CSV, el NDJSON, el ZIP y el SQL generado se conservan en el equipo. GitHub conserva código fuente, pruebas, documentación y huellas. Las 28 particiones curriculares y la base del importador v5 se recuperan de los PR [#12](https://github.com/dsgta03-stack/planeador-multigrado-ia/pull/12) y [#13](https://github.com/dsgta03-stack/planeador-multigrado-ia/pull/13). Los ZIP previos que consume el preparador deben estar en `artifacts/`. El preparador valida sus SHA-256 y sus manifiestos antes de utilizarlos.

## Construcción y validación local

```powershell
.\scripts\curricular\Prepare-LabConsolidation.ps1 -Destination .\artifacts\lab-consolidation-ltg -ActivitiesExport .\artifacts\ltg-activities-original.csv
```

El preparador incorpora el NDJSON verificado, el SQL de actividades, la secuencia de instalación y la consulta posterior. También incluye el catálogo, búsqueda avanzada, evaluador, materiales y revisión del paquete anterior. Para la prueba con el conjunto original, fije `MULTIPLAN_LTG_SOURCE_FILE` al NDJSON verificado y ejecute `test-r5-lab-import-postgres17.mjs`. El ensayo usa una base desechable y una línea base provisional sintética de seis IDs reales. Las huellas del destino remoto siguen fijadas en su manifiesto. Para verificar también el SQL exacto y la compuerta de destino del paquete, fije MULTIPLAN_LTG_PACKAGE_DIR a la carpeta que contiene LAB-RELEASE-MANIFEST.json.

## Respaldo y reversión antes de publicar

1. Desde el LAB verificado, obtener el NDJSON completo de su tabla de actividades usando `docs/sql/lab-ltg-activities-backup-readonly.sql`. Guardarlo en custodia local. Conservar también los respaldos de catálogo y la versión previa del evaluador. Los scripts requieren autorización aparte para cualquier aplicación remota.
2. Proporcionar ese respaldo como `-LabActivitiesBackup` al preparar el release en una carpeta nueva. El generador de reversión exige exactamente las seis filas y huellas del manifiesto. No hay rollback destructivo si falta el respaldo o difiere.
3. Antes de activar la versión nueva, si falla la aceptación, mantener la aplicación sin tráfico y comprobar que no haya ejecuciones que dependan del catálogo nuevo. Restaurar primero el evaluador anterior con JWT habilitado. La reversión aditiva de búsqueda comprende solo las cuatro RPC añadidas y usa `RESTRICT`.
4. Para revertir actividades, confirmar el destino LAB y que el catálogo sigue sin uso. Aplicar exclusivamente el SQL `rollback/004-ltg-activities.sql` generado, con `multiplan.target_project_ref=uttzuegoegquowakyfoh` y `multiplan.ltg_rollback_before_use=1` en la misma sesión autorizada. Si el lote completo conserva su huella o si la línea base ya está restaurada, el SQL procede de forma controlada. Si el destino cambió, hay una FK entrante o un disparador externo, se detiene sin borrar registros. Comprueba las seis filas restauradas y su SHA-256.
5. El rollback funcional conserva las tablas aditivas de catálogo y sus datos. Una reversión completa del catálogo requiere una operación separada desde el respaldo del paso 1 y una comprobación de dependencias antes de retirar datos. Ningún script elimina ejecuciones, modifica usuarios o altera compuertas R5.
