# Continuidad de MULTIPLAN

Actualización del 13 de diciembre de 2026. La rama candidata oficial es `codex/multiplan-integrated-r5-20261212`. El código aceptado queda fijado en `0b937fc112b085529220be612d6516f9a5ac492e`, con merge `19c210a5223be5b75a3aa5a8644e4f7ed5f3cbea`. El manifiesto del respaldo registra también el SHA del commit de este cierre documental. Continúan como referencias la rama pedagógica `dfe1ff8b543720f04e1172afa0564604f232eba6` y el respaldo Antigravity `3c3a2ac441eceefbe4c630b83caccc3e1544216d`.

**Dictamen**. GO para cerrar y conservar la integración local. NO-GO para activar LAB hasta resolver la compatibilidad de los intentos antiguos, fijar el arranque aislado y acotar el alcance curricular de la aceptación. La base oficial de desarrollo sigue apuntando a LAB como destino previsto.

## Catálogo curricular LAB · 13 de diciembre de 2026

**GO para autorizar la instalación curricular v5 en LAB.** La inspección usaba WRITE, que la Management API rechazó con HTTP 401 y R5_MGMT_TOKEN_INVALID_OR_EXPIRED. La respuesta no distingue invalidación, revocación o vencimiento. La inspección fija ahora ADMIN para esta lectura y obtuvo HTTP 200 en uttzuegoegquowakyfoh desde Windows PowerShell 5.1. La administración de secretos sigue usando WRITE. Verificación local dirigida PASS 17/17. Corrección fijada en 85f61d398c7b491f8f02d926d339f9a2c680f1a3.

Las cinco compuertas devolvieron PRESENT_CLOSED, incluido ACK-loss. Las ventanas del inicializador y del harness devolvieron ABSENT. La inspección registró NO_BASELINE y el perfil DPAPI efectivo no tenía diario pendiente ni marcadores de ventana. El mutex de administración estaba libre. La consulta PostgreSQL confirmó las cuatro huellas exactas del snapshot de partida, ausencia de pda_metadata y las RPC aditivas, nueve intentos y cero leases activos. Esta verificación se hizo por lectura.

### Paquete exacto y ensayo

Se reutiliza `MULTIPLAN_LAB_CONSOLIDATION_DEFINITIVE_20261211.zip`, SHA-256 `c2768e3e24e34be243aa196dd434ab34234633868cd200fa54c4cc6f4da80e35`, del respaldo de `codex/lab-consolidation-prep`. Se verificaron 73 entradas y los 72 hashes del manifiesto. El candidato integrado ya contiene el catálogo fuente de los seis grados, el constructor de búsqueda y el evaluador. El importador exacto v5 vive además en el respaldo `7f90cafdec149177c051f9f5dd4b682f5ea852a4`, y el ZIP contiene sus SQL, actividades y reversión. El código del evaluador empaquetado coincide con el candidato al comparar LF.

- PostgreSQL 17.12 desechable procesó 1 333 PDA, 1 333 metadatos, 427 proyectos, 1 418 vínculos y 2 364 actividades. Cobertura por grado: 168, 177, 229, 228, 255 y 276 PDA. La RPC v5 devolvió diez resultados por grado y los 1 333 vectores FTS coincidieron. Se comprobó que los roles y las RPC existentes siguen íntegros.
- Coincidieron las cuatro huellas completas del snapshot local y la lectura de LAB. Pasaron la repetición idempotente de datos, el rechazo de una fila alterada, la reversión de la búsqueda y la restitución exacta de las seis actividades. La reversión se repitió sin cambios. El paquete mantiene los ocho identificadores provisionales y sólo reconcilia estados autorizados. Los tres textos PDA que citan los intentos conservaron su SHA-256 literal. El proyecto y las seis actividades históricas conservan ID y relación. Los nueve intentos guardan fuentes propias y no tienen claves foráneas a estas cuatro tablas.
- Deno verificó el evaluador v5 con lock congelado y caché local. Diez pruebas de perfil y arranque pasaron en loopback con transporte simulado. El perfil persistente lab-profile.json y la contraseña de checkpoint protegida no estaban disponibles en el perfil local inspeccionado, así que quedó pendiente el arranque con credenciales reales. En modo LAB, la configuración faltante, el otro proyecto y los endpoints ajenos se rechazan. La prueba local con firma de coordinador aceptó un contexto nuevo y rechazó una lectura con huella anterior mediante HTTP 409, conservando el contexto.
- No es necesario recuperar los cinco runtimes faltantes para instalar el catálogo. Para una futura ventana, reservar un UUID nuevo, vincularlo al propietario y a la huella integrada, excluir RESUME de los intentos históricos en la primera aceptación y mantener el rechazo criptográfico antes de proveedor o escrituras. La prueba local acredita la barrera de versión. El administrador actual fija la huella anterior y su operación de línea base exige dependencias incompatibles ausentes. Cualquier cambio de admisión para nuevas ejecuciones requiere revisión y autorización separadas. No editar esa comprobación ni los checkpoints en esta fase.

### Procedimiento autorizable

El auxiliar local `Invoke-MultiplanLabCurriculum.ps1` (SHA-256 `cf7ef9c505ac8c43a8953dbbdabec00b12c94641a2da8928278cca6ee5259038`) deja el modo por defecto en verificación local. Validar:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $instalador -PackageZip $zip -SessionDirectory $sesionNueva
```

Ejecutar desde PowerShell normal bajo la cuenta Windows propietaria del perfil DPAPI, sólo tras autorización expresa de instalación. El auxiliar vuelve a comprobar las compuertas, las dos ventanas, el diario, los leases y el snapshot dentro del mutex. Coordinar que no haya otra administración de LAB durante la instalación.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $instalador -PackageZip $zip -SessionDirectory $sesionNueva -PostgresBin $pgBin -CaFile $ca -IntegratedRepo $checkoutIntegrado -Apply
```

El auxiliar fija el pooler IPv4 y el usuario `postgres.uttzuegoegquowakyfoh` con `sslmode=verify-full`. Solicita la contraseña en psql/pg_dump y no la recibe como argumento. Conserva `lab-catalog-before.dump` y su SHA-256 con sólo las cuatro tablas curriculares. Verifica las huellas de partida, comprueba el respaldo y vuelve a verificar compuertas y snapshot. Ejecuta el lanzador existente del ZIP en orden: `001` metadatos/RLS, `002` datos v5, `003` RPC aditivas y `004` actividades. Las cuatro transacciones son independientes. Una falla detiene las posteriores. Los verificadores del paquete comprueban conteos, FTS, privilegios y huella LTG. No se instala otra vez el esquema base.

La única Edge Function necesaria para usar la búsqueda nueva es `evaluate-pda-gemini-lab`. El paquete `edge-evaluator/` conserva JWT. Tras el PASS de SQL y una autorización de despliegue separada, comprobar secretos por nombre y conservar el respaldo de la v172. Sus tres fuentes exactas, configuración JWT y manifiesto quedaron en la carpeta local de revisión edge-rollback-v172, con hash remoto d6537b3484ded3560a3bbc0198fec805029faab4267ceddf2f1691e8cb2d7814. Supabase CLI 3.4.0 confirmó estos parámetros locales de ayuda:

```powershell
& $supabase --workdir $edgeEvaluator functions deploy evaluate-pda-gemini-lab --remote=uttzuegoegquowakyfoh --use-api
```

Verificar estado ACTIVE, JWT y contenido remoto por lectura. Comprobar la firma de v5, roles/RLS y la cobertura de seis grados antes de admitir tráfico. Materiales y revisión pedagógica quedan en sus paquetes separados, fuera de este mínimo.

Para revertir antes de que haya consumo del catálogo nuevo, restaurar primero el evaluador v172 si se llegó a sustituir. Usar desde la conexión LAB comprobada `catalog/rollback-after-authorization.psql` con `-v target_project_ref=uttzuegoegquowakyfoh -v rollback_before_use=1` tras autorización. Retira sólo las cuatro RPC nuevas y restaura las seis actividades originales. Conserva PDA, metadatos, proyectos y vínculos. Para devolver las cuatro tablas al estado previo, validar el dump en una base desechable y revisar dependencias antes de autorizar una restauración específica. No hacer limpieza automática de filas ni checkpoints.

**Siguiente paso**. Autorizar únicamente el respaldo y la instalación curricular. Los cinco runtimes históricos faltantes quedan fuera de este procedimiento. La activación R5 y el despliegue del evaluador se autorizan por separado.

## Trabajo terminado y evidencias

- Los 14 cruces quedaron resueltos. La prueba offline llega de la solicitud a Word, con reparación pedagógica, pausa, recuperación del mismo UUID, aislamiento, snapshot y lectura de historial. [Casos y decisiones de integración](MULTIPLAN-R5-CONTROLLED-INTEGRATION-2026-12-13.md).
- Evidencia aceptada: 838 PASS, 0 FAIL y 2 SKIP en Node; 9 PASS en PostgreSQL 17.12 local; 6 PASS y dos entrypoints en Deno 2.9.8; 108 PASS en PowerShell 5.1. En este cierre, 15/15 pruebas de aislamiento, rutas curriculares, historial y proxy pasaron por loopback con servicios simulados. El intento anterior del mismo test fue bloqueado por el acceso loopback del sandbox.
- Node exacto para este candidato: `v24.19.0`. Su huella R5 por bytes de los módulos comprometidos: `5956d4c0019452804ae3bc72f042a8704c886bbb6d5792fa43f6acf632d2ace9`. Los locks npm y Deno del árbol fijan las dependencias. Los manifiestos del worker y harness fijan archivos y esquemas. El respaldo local incluye bundle Git verificable, ZIP de código exacto, evidencias sanitizadas, SQL históricos de prueba y copia del runtime antiguo verificado. Ruta relativa: `artifacts/multiplan-integrated-r5-20261213/`.

## LAB en solo lectura

Proyecto `uttzuegoegquowakyfoh`. Las siete funciones relevantes inventariadas están `ACTIVE` y tienen `verify_jwt=true`. Las versiones siguientes son las que devuelve la API de administración. El hash remoto EZBR identifica un paquete empaquetado. El cotejo de contenido usa SHA-256 por archivo devuelto por la API.

| Función | Versión | Cotejo de fuentes devueltas |
| --- | ---: | --- |
| `plan-project-blueprint-v1-shadow` | 174 | 9/9 bytes iguales, incluye contrato R2. |
| `multiplan-stage7-worker-canonical-r5-lab` | 188 | 12/19 archivos iguales, 7 sólo LF/CRLF. |
| `multiplan-stage7-checkpoint-harness-r5-lab` | 183 | 7/15 iguales, 7 sólo LF/CRLF, 1 BOM UTF-8 en `v18-primitives.mjs`. |
| `persist-final-plan-snapshot-v1` | 174 | 5/5 iguales. |
| `initialize-plan-run-v1` | 180 | 2/3 iguales. `contract.mjs` remoto incluye inline la limpieza y el digest. El local los importa de `_shared/plan-run-binding.mjs`. Coinciden las reglas inspeccionadas de limpieza, los campos de control excluidos, el objeto versionado y SHA-256. El bundle local y el remoto tienen composición distinta. |
| `evaluate-pda-gemini-lab` | 172 | 2/3 iguales. Remoto llama RPC v4; el candidato en el ZIP llama v5 y devuelve códigos sanitizados adicionales. v5 está ausente en LAB. |
| `recommend-methodology-v1` | 172 | 5/5 iguales. |

Los locks, manifiestos y algunos módulos vendorizados presentes sólo localmente figuran en la evidencia del respaldo. La API no devolvió esos archivos en los bundles desplegados. Los imports del código comparable se inspeccionaron sin invocar las funciones. En la base están las cuatro tablas curriculares y las RPC canónicas de creación, lectura, lease y progreso; se confirmó RLS de `plan_runs`, política SELECT de propietario, roles restringidos y bucket privado Shadow. La comprobación no leyó valores de secretos Edge. El estado operativo de las cinco compuertas, la ausencia de ventana y el diario requieren una lectura bajo el perfil autorizado antes de cualquier activación.

### Pendientes R5 y runtimes

La numeración se ordena por fecha de creación y UUID de intento. El JSON local ignorado relaciona el ordinal con los UUID de run e intento. Los nueve intentos están `GENERATING`, sin lease activo ni snapshot final. Los propietarios coinciden. Contextos y checkpoints vigentes pasan la comparación de sus hashes almacenados contra sus bytes. Las huellas del contexto, intento y checkpoint coinciden dentro de cada fila.

| Intentos | Revisiones | Runtime exacto requerido | Disponibilidad |
| --- | --- | --- | --- |
| 1 y 2 | 25, 42 | `409ecb3f874eaa6e5aea8154cd6c364fda1fc51c21e4db932f5bc31dab15041b` | Bytes completos no verificados. |
| 3, 4 y 5 | 7, 22, 27 | `9082a2379283a4d65c932064ea7235214a41dc86053561ebc7cc1125b080b5a4` | Bytes completos no verificados. |
| 6 | 42 | `17cb5e13906489d2f56ef6e3bf4b029bdfba65aa61699fe7502be29ff7f4caea` | Bytes completos no verificados. |
| 7 | 30 | `f7fcec1d0f9d83ad7ea35c11286ab304c48c9a4899614b1d10d221cadd313382` | Bytes completos no verificados. |
| 8 | 42 | `7c1d562b0e53c16fa08954936c097f9e2b77a200556f81ef23a6583717e906af` | Bytes completos no verificados. |
| 9 | 18 | `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f` | Los 63 módulos y la huella agregada coinciden. Candidato a reanudación con su runtime, sujeto a la admisión y comprobación de evidencia. |

El rastreo evaluó 93 revisiones locales en las variantes de finales de línea, el respaldo parcial del 9 de diciembre y nueve archivos locales anteriores. Las cinco huellas restantes quedaron sin una reconstrucción exacta demostrable. En los checkpoints no hubo operaciones de proveedor no terminales. Los registros sin objeto `result.json` coinciden con los identificadores de etapas de composición/Blueprint y carecen de entrada de proveedor en el checkpoint. Los objetos de resultados contabilizados corresponden a las operaciones de proveedor terminales, incluidas cuatro fallidas. La existencia de los objetos se comprobó por metadatos de Storage; su contenido y correspondencia criptográfica se deben validar con el lector propietario al reanudar. Hay además un `plan_run` de preflight sin contexto ni intento, que todavía no tiene checkpoint recuperable. La nueva huella integrada difiere de las seis antiguas. Ningún intento existente se debe reanudar con ella, ni se debe cambiar la línea base única dejando intentos sin ruta compatible.

## Componentes previos y dependencias

| Capacidad | Ubicación y situación |
| --- | --- |
| Generación, gates, reparación y Word | `shadow/project-blueprint-v1/`, `shadow/session-graph-v1/`, `shadow/pipeline-v1/`, `lib/v0124/docx-export.mjs`. Presentes y verificados offline. |
| Propiedad, recuperación, historial y snapshot | `lib/consolidation-r1/`, `lib/v0125/`, funciones R5 y manifiestos. Presentes. Falta aceptación real completa con identidad docente. |
| Catálogo de seis grados | `recovery/curricular-source/data/`: 28 archivos y manifiesto de 1 333 PDA, 1 333 metadatos, 427 proyectos y 1 418 vínculos. LAB tiene 8 PDA de 5.º, 1 proyecto, 8 vínculos y 6 actividades. |
| Búsqueda avanzada | `scripts/curricular/build-r5-curricular-search-migration.mjs` y `recovery/curricular-source/sql/`. El importador y los SQL v5 preparados para revisión están en la rama local `codex/r5-lab-curricular-import-v5-20261203`. LAB conserva v4 y `projects_for_pda`. Faltan v5, `pda_metadata` y la recuperación avanzada. |
| Actividades LTG completas | El paquete de 2 364 actividades, su manifiesto y preparadores de respaldo/reversión se trabajaron en `codex/lab-consolidation-prep` (`89504db2e1edab478de5fac033c124535fba312d`). Sus scripts específicos no están en el candidato. El registro del paquete está en `docs/MULTIPLAN-LAB-CONSOLIDATION-PREP-2026-12-10.md` de esa rama. |
| Metodología y materiales | `supabase/functions/recommend-methodology-v1/` y `supabase/functions/generate-teaching-material-lab/`. Metodología coincide con LAB. Materiales está preparado localmente y ausente de LAB. |
| Revisión pedagógica independiente | `supabase/functions/plan-review-pedagogical-context-v1/` con trazabilidad PDA. Su versión del candidato requiere `plan-review-pedagogical-v1`. Ambos servicios están ausentes de LAB. El cierre previo de empaquetado para la variante de revisión de LAB está en `codex/lab-consolidation-prep`. |

## Respaldo, barrera de entorno y aceptación

1. Verificar SHA-256 del bundle, ZIP, manifiestos y evidencia con `backup-manifest.json`. Restaurar el bundle en una copia aparte con `git clone --branch codex/multiplan-integrated-r5-20261212 <candidate.bundle> <ruta-nueva>` y comparar `git rev-parse HEAD` con el manifiesto. Verificar Node 24.19.0 y la huella R5 antes de usarlo. Instalar desde los locks con `npm ci` y comprobar los entrypoints Deno con lock congelado y CA de confianza. El respaldo no lleva ejecutables ni cachés de dependencias. Usar una caché verificada o repositorios oficiales.
2. El lanzador vigente fija checkout y puerto 62047. Antes de usarlo, habilitar una ubicación aprobada que contenga exactamente el candidato o verificar un arranque equivalente aislado. No reutilizar el servidor de otro checkout. Comprobar `MULTIPLAN_AUTH_LAB_ENABLED=1`, URL exacta `https://uttzuegoegquowakyfoh.supabase.co`, clave publicable de LAB, endpoint Shadow fijado al mismo proyecto y pooler propio de LAB con TLS `verify-full`. El modo por defecto tiene rutas del proyecto original. Combinar el arranque en loopback con una lista de destinos permitidos para el proceso de LAB y verificar que URLs ajenas, redirecciones y configuración incompleta son rechazadas. Las 15 pruebas prueban esta lógica y respuestas simuladas.
3. Antes de abrir una ventana, recuperar las cinco huellas faltantes o dejar los intentos incompatibles explícitamente preservados y sin tráfico bajo la nueva línea base. Verificar el diario y la correspondencia de compuertas y ventana mediante el preflight de solo lectura del administrador. Si se busca aceptación integral de seis grados, materiales y revisión, resolver primero las dependencias curriculares y Edge de la tabla. Para una prueba acotada de R5, usar exclusivamente los PDA de quinto ya verificados y los servicios que sí están en LAB.
4. La aceptación futura requiere autorización específica, cinco compuertas inicialmente cerradas, credenciales A/B legítimas, un solo UUID, ventana de ocho minutos y ACK-loss deshabilitado. Mantener apagado el piloto de nueve llamadas. Comprobar checkpoint durable, pausa, mismo run al reanudar, ausencia de duplicación, aislamiento A/B, snapshot con hash y Word coherente. Ante incompatibilidad, evidencia no reconciliada o presupuesto excedido, cerrar y verificar restauración antes de repetir. [Procedimiento y límites](MULTIPLAN-R5-CONTROLLED-INTEGRATION-2026-12-13.md#aceptación-real-futura-y-criterio-de-suspensión).
5. Reversión local: conservar los dos orígenes y usar el bundle o revertir el merge respecto de su primer padre en la rama de integración. Para el runtime histórico verificado, usar el commit Antigravity y superponer sus 63 módulos comprobados del respaldo. Una futura reversión en LAB restaura sólo configuración previamente verificada con el diario. Conservar todos los intentos, las huellas vinculadas y los checkpoints.

**Siguiente tarea prioritaria**. Cerrar la asignación de runtimes por intento y comprobar el perfil de arranque del candidato en un entorno LAB con destino bloqueado. Después autorizar una única aceptación R5 acotada. La migración curricular y los despliegues adicionales requieren decisiones separadas.

Este cierre no efectuó escrituras en LAB, activaciones, despliegues, migraciones, generaciones ni publicaciones.
