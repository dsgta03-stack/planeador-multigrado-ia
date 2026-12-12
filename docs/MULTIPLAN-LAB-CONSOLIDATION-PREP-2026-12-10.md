# Preparación de consolidación MULTIPLAN-LAB · 2026-12-10

La rama `codex/lab-consolidation-prep` parte del commit `45b8bd4`. El paquete se prepara desde el worktree independiente. Destino único `uttzuegoegquowakyfoh`. El checkout operativo, las funciones R5, el servidor, las compuertas, las cuentas y las ejecuciones quedan fuera del paquete.

## Preparar y verificar los archivos

Ejecutar desde la raíz de este worktree en Windows PowerShell 5.1:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\curricular\Prepare-LabConsolidation.ps1 -Destination .\artifacts\lab-consolidation-review
```

La preparación valida los SHA-256 externos de los tres ZIP existentes y cada archivo interno contra su manifiesto. Copia el catálogo, la búsqueda y los candidatos Edge a una carpeta nueva. Reconstruye y verifica el ZIP de revisión pedagógica, y registra todos los hashes en `LAB-RELEASE-MANIFEST.json`. El procedimiento no contiene llamadas HTTP, a Supabase CLI ni a PostgreSQL. Un destino existente se rechaza.

| Paquete | Contenido y condición |
|---|---|
| Catálogo | 1,333 PDA, 1,333 metadatos derivados, 427 proyectos y 1,418 vínculos. Importador v5 con reconciliación del snapshot exacto, FTS ponderado, IDs intactos y rollback transaccional automático ante discrepancias. |
| Búsqueda avanzada | Migración aditiva para v5 y helpers. Conserva v4 y `projects_for_pda`. Incluye reversión exclusivamente para las RPC nuevas. Requiere ejecutar el SQL antes de desplegar el evaluador v5. |
| Actividades LTG | Fuente identificada por lectura de metadatos del original. Exportador, huella, importador y verificación listos. NDJSON recibido y validado el 2026-12-11. El paquete integra las 2,364 filas. |
| Material didáctico | ZIP ya preparado, validado desde el árbol extraído con Deno. JWT docente, catálogo activo y verificado por RLS, secreto `Multiplan` del entorno LAB. |
| Revisión pedagógica | ZIP con la ruta contextual conocida por la aplicación y los criterios del core original v17. El core queda dentro del paquete y recibe únicamente el plan guardado y el contexto curricular verificado. No tiene un segundo endpoint público. |
| Metodología | Operativa en LAB al momento de la lectura. Queda fuera del conjunto de despliegue. |

## Incorporar las actividades LTG

Se comprobó en `public.ltg_project_activities` del proyecto original que hay **2,364 filas**, IDs consecutivos de 1 a 2,364, **427 proyectos**, ningún huérfano y una clave `(project_id, activity_order)` distinta por fila. Todas tienen estado `verified`, identificador de fuente y extracto registrados en origen. El manifiesto conserva los tres métodos de extracción reportados por la base y la huella agregada. Esa evidencia acredita procedencia e integridad del conjunto recuperado. La verificación editorial independiente queda fuera de esta preparación.

`docs/sql/lab-ltg-activities-export-readonly.sql` describe la consulta de exportación autorizable. Debe ejecutarse exclusivamente sobre una conexión al original cuyo destino haya sido comprobado, en transacción de solo lectura, con zona UTC, sin mostrar el resultado en consola. Guardar únicamente el NDJSON en un directorio de artefactos de acceso restringido, fuera de Git. La exportación completa llegó posteriormente del SQL Editor del original y se verificó en el worktree. La guía MULTIPLAN-LAB-LTG-EXPORT-ROLLBACK.md registra el ensayo y el paso de respaldo antes de instalar.

Para reconstruir el paquete con ese archivo, repetir el preparador en **un destino nuevo** pasando `-ActivitiesNdjson`. El generador comprueba la huella antes de aceptar el archivo. El algoritmo es SHA-256 sobre la salida de PostgreSQL 17 `to_jsonb(a)::text` en UTC, UTF-8, ordenada por `id` y separada por LF sin LF final. Las huellas de las seis filas provisionales de LAB están fijadas en el manifiesto. Solo se podrán reconciliar si coinciden ID, proyecto, orden y huella previa. El SQL conserva los IDs, actualiza esas filas al registro fuente, inserta las restantes y comprueba la huella final bajo bloqueo. Un estado distinto aborta. La repetición sobre una copia idéntica al origen es una operación vacía.

## Secuencia posterior autorizable

1. Fijar el commit y las funciones que entregue Antigravity. Cerrar la aceptación R5. Obtener y verificar un respaldo de las tablas curriculares de LAB, incluidas las seis actividades, y las versiones Edge que se vayan a sustituir. Confirmar que el proyecto de conexión es `uttzuegoegquowakyfoh`.
2. Con todas las fuentes validadas, el preparador genera `catalog/apply-after-authorization.psql`. Este archivo encadena las cuatro migraciones existentes seccionadas por sus transacciones y las verificaciones de solo lectura. Requiere invocar `psql -X` con `-v target_project_ref=uttzuegoegquowakyfoh` sobre **una conexión LAB ya comprobada**. El marcador del script valida la selección del operador dentro de la sesión. La comprobación del host y del proyecto se hace previamente. Ante un error, detenerse y registrar qué transacciones concluyeron antes del fallo.
3. Confirmar conteos, RLS, ACL, FTS, cobertura 1.º–6.º y huella de actividades. La instalación de las RPC y el cambio del evaluador son operaciones separadas. Si falla la búsqueda nueva, se puede volver al evaluador anterior y retirar las RPC añadidas mediante el SQL de reversión existente. Conservar los datos curriculares.
4. Tras autorización de despliegue, usar el manifiesto para desplegar individualmente en LAB el evaluador, materiales y revisión contextual con JWT activado. Mantener disponible el respaldo del evaluador activo para volver a su versión previa.
5. Verificar desde la interfaz con cuentas reales de LAB. Buscar PDA oficiales en seis grados, obtener metodología, generar un material de prueba, revisar el snapshot final guardado de A y comprobar que B no puede consultar esa ejecución. Confirmar reapertura y Word desde el historial. Registrar estados, códigos y cobertura. El preparador local no hace llamadas a Gemini ni abre ventanas R5.

## Otras diferencias funcionales relevantes

- **Caché de revisión.** El flujo actual tolera que falte. La implementación heredada acepta un resultado aportado por el llamante y actualiza `validator_json` de la planeación. Queda fuera de la primera consolidación para preservar la integridad de snapshots. La revisión contextual funciona sin caché y solamente sobre un snapshot guardado cuya huella íntegra coincide.
- **`retrieve-curriculum-v2`.** Es una ruta legado en el inventario original. El proxy consolidado consume `evaluate-pda-gemini-lab`, por lo que agregar el evaluador versionado cubre la ruta mantenida. No incorporar la función legado sin un consumidor identificado.
- **`plan-review-pedagogical-v1`.** El algoritmo se conserva en `review-core.mjs`, tras la misma URL contextual que usa el servidor. La revisión autentica con el helper LAB, lee con el JWT docente y RLS, comprueba propietario y snapshot y usa exclusivamente PDA oficiales. Los errores del proveedor se sanitizan. La revisión queda degradada si el proveedor falla, con las comprobaciones deterministas existentes.
- **Historial y Word.** Se conservan las rutas consolidadas. La adopción no traslada usuarios o historial anterior. R5 y esos recorridos se vuelven a comprobar sobre la versión que se adopte.

## Evidencia local

- PostgreSQL 17.12 temporal: catálogo real de 4,511 filas, diez resultados por grado 1–6, FTS con 1,333 vectores, las RPC v4 y `projects_for_pda` sin cambios y verificación RLS. Importación y reversión de las 2,364 actividades reales sobre una línea base local sintética: huella validada, actualización autorizada, inserción, repetición idempotente y rechazo de destino, alteración y accesos indebidos.
- Deno: cuatro pruebas del candidato de revisión. Comprueban JWT ausente e inválido, destino, propiedad A/B, snapshot alterado o corrupto, catálogo incompleto, degradación del proveedor y sanitización. `deno check --frozen` pasó para los tres candidatos desde los paquetes extraídos.
- Windows PowerShell 5.1: preparación ejecutada y manifiesto generado con destino LAB. La prueba de no sobrescritura también pasó. `SOURCE_AND_SQL_VERIFIED` confirma que el lote local incluye las actividades. La reversión remota aún requiere el respaldo exacto de las seis filas vigentes de LAB.
- Remoto: solo lecturas de metadatos y de código del revisor de origen. No se ejecutaron instalaciones ni invocaciones a las funciones candidatas.

- Regresiones Node: rutas canónicas 5/5, servicio canónico 5/5 y enrutamiento LAB 7/7. También pasaron npm test, npm run check:v0124 y git diff --check.
