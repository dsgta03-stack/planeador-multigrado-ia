# Integración reversible de confiabilidad en MULTIPLAN LAB

12 de diciembre de 2026. La rama candidata es `codex/multiplan-reliability-20261212`. Su base compartida con la copia activa de Antigravity es `45b8bd45653af0cbae7d6c4858ce4249dbc38625`. Esta verificación usó archivos locales y dependencias públicas fijadas. Las operaciones en LAB descritas abajo son pasos para una aceptación posterior.

## Cambios que ya se pueden comprobar offline

- `BLUEPRINT_CONSTRUCTION_V2` conserva el catálogo y su secuencia, las sesiones solicitadas y sus límites. La autoría asigna operaciones según la carga y la finalidad, con una cita de acción y una evidencia por operación. V1 sigue disponible para consumidores anteriores. El compilador deriva el DAG de insumos realmente declarados y el enlace a la primera sesión consumidora cuando existe. Rechaza ciclos, productores futuros, operaciones omitidas o fuera de orden y exceso de minutos. Una sesión puede usar menos minutos y dedicar su tiempo a profundizar una operación existente.
- La preparación de sesión puede cerrar su bloque y alimentar una sesión posterior mediante `session_N:activity_key` cuando el Blueprint conecta productor y consumidor con un artefacto autorizado. El compilador resuelve la referencia a su `output_ref` canónico. Una referencia sin productor, futura o fuera del DAG sigue bloqueando. SGS-005 juzga el uso pedagógico del resultado y WORKED conserva la evidencia propia de la actividad.
- La reparación normal agrupa hallazgos de alcance comprobable y conserva sesiones que quedaron fuera de ese alcance. El nuevo recorrido integrado combina un alias de recurso, revisión incompleta y dos deficiencias de cobertura, corrige ambos PDA, conserva la sesión ajena y extrae el XML de Word. La verificación vuelve a pasar los gates sobre el grafo completo. Cuando un hallazgo afecta todo el grafo o carece de alcance demostrable, conserva el procedimiento de reparación general existente.
- La revisión incompleta permite recuperar los veredictos faltantes de una respuesta recibida y conserva los juicios válidos. Una operación de transporte incierta sigue por la conciliación existente. Un retorno a Blueprint permite una invocación adicional de reparación que usa las mismas fuentes y composición. Una segunda solicitud de rediseño detiene el recorrido. Estas dos ampliaciones se usan en el flujo certificado sin reanudación durable. En R5, el contrato de leases, las familias durables de auditoría y la reconciliación por identificador siguen al mando.
- El piloto de nueve llamadas permanece fuera de la ejecución certificada. La compatibilidad del transporte `PROJECT_BLUEPRINT_SHADOW_V1_R2` se verificó con el clasificador local.

## Deno y pruebas históricas

El almacén predeterminado de Deno produjo `UnknownIssuer`. Al añadir las CA de Windows y Mozilla en el proceso de comprobación, el registro npm pudo resolver y descargar las dependencias. El entrypoint pinnea `@supabase/functions-js@2.119.1` y el lock queda aislado de `deno.lock` del repositorio. La comprobación completa volvió a pasar con el lock congelado y la caché local. SHA-256 del lock verificado `c11d3d20c307e7db5c7feb0944410f136c103feab95320999c7ca93bb2b2669b`.

```powershell
$env:DENO_TLS_CA_STORE = 'system,mozilla'
$edge = 'supabase/functions/plan-review-pedagogical-context-v1'
deno check --no-config --node-modules-dir=none "--lock=$edge/deno.lock" --frozen-lockfile "$edge/index.ts"
```

Los dos positivos auténticos pendientes pertenecen a `F5-SPC-5-040` y `F5-SPC-6-026`. Se encontró la propuesta histórica local, se comprobó su hash y se ejecutaron las cinco pruebas que la leen directamente. La primera acción sigue sin evidencia de salud y la segunda sigue sin práctica en casa y escuela. Por ello ambos positivos auténticos permanecen en SKIP. Los negativos originales pasan y el positivo hasta Word usa entradas sintéticas. La suite ampliada también contiene una integración PostgreSQL optativa que requiere su base desechable preparada.

## Resultados de regresión

- 669 PASS, 0 FAIL y 3 SKIP en las 672 pruebas de Blueprint, SessionGraph, pipeline, R5 y trazabilidad. Los SKIP corresponden a los dos positivos auténticos descritos arriba y al escenario PostgreSQL optativo.
- npm test y npm run check:v0124 en PASS. La suite de snapshot incluida contiene 36 pruebas y no hubo fallos.
- La prueba hasta Word empleó un proveedor simulado. La verificación real contra LAB, PostgreSQL remoto y Gemini queda reservada al procedimiento de aceptación.

## Comparación con Antigravity

La comparación de tres vías se hizo en archivos temporales con `git merge-file -p`. Detectó 6 cruces idénticos, 5 integrables por texto y 14 que requieren resolución explícita. Durante la lectura de los cruces no cambió ningún archivo activo. Los cambios activos de credenciales, control de ventanas, transporte PostgreSQL, worker, harness y artefactos de importación quedan fuera de este candidato.

| Cruce | Decisión de integración que se debe comprobar |
| --- | --- |
| `provider.mjs`, `provider-schema.mjs`, `semantic-evidence.mjs`, `shadow.mjs` y sus tres pruebas de contrato | Antigravity conserva `PDA_COMPONENT_QUOTES_V1`. La nueva autoría usa `PDA_COMPONENT_REFS_V2` en el transporte R2. Mantener lectores históricos y cotejar que la reconstrucción ordinal, el inventario y la comprobación semántica se conserven en los procesos nuevos. |
| `session-provider.mjs`, `authoring.mjs`, `pipeline.test.mjs`, `session-provider.test.mjs` y `session-resource-enum-repair.test.mjs` | Preservar la reparación activa de recursos y la validación de contribución DIRECT. La nueva política de insumos amplía sólo cruces con enlace explícito y deja las actividades válidas fuera de la reparación localizada. |
| `history-ui.mjs` y `r5-normal-resume-route.test.mjs` | Conservar la recuperación y el tratamiento de espera del historial activo. Integrar el mensaje diferenciado de rechazo pedagógico y probar respuesta sin proyección ni escritura de snapshot. |
| Integraciones textuales limpias | `certified-runtime.mjs`, `unified-preview-server-route.mjs`, `session-contribution-repair.mjs`, `session-provider-split-critical.mjs`, `authoring-proposal.mjs`. Revisar el resultado ejecutable aunque el texto pueda combinarse. |

Con Node 24.19.0, el árbol activo inspeccionado produjo `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f` y el candidato produjo `ac0cf51c9d1e35a2fd210654e46f4aba0117530111a3ae04cee1e28e4e1f8dde`. Son huellas locales de código. El registro de un intento también fija versiones, fuentes, artefactos y opciones de ejecución. La rama candidata y la activa difieren en bytes y ninguna de esas dos huellas prueba el valor que tienen los intentos remotos.

## Integración y reversión cuando se autoricen

1. Cuando Antigravity cierre su conjunto de cambios, fijar su revisión y respaldar una copia exacta del runtime anterior, incluidos los bytes efectivos, Node, lock, configuración de arranque y manifiestos remotos verificados. Mantener los materiales protegidos fuera de Git. Volver a cotejar el destino del lanzador, porque su `RepoRoot` actual apunta al checkout activo.
2. En una copia de integración, aplicar los commits locales por bloques sin editar la rama activa. Resolver los cruces anteriores y verificar los contratos de autenticación, persistencia, RPC y reanudación. Ejecutar las suites locales con el resultado exacto y derivar nuevamente su huella con el ejecutable Node que atenderá LAB.
3. En una verificación futura de solo lectura, registrar por intento pendiente la huella de su código, versiones, estado de lease, revisión y SHA-256 de las vinculaciones. Asociar cada intento a su runtime exacto. Si LAB opera con una sola línea base canónica, terminar los intentos con su versión original antes de cambiar esa línea base o aplazar el corte. Evitar reetiquetar, reiniciar o migrar checkpoints. Un intento ligado a una huella incompatible queda íntegro para su runtime anterior.
4. Una vez aceptada una prueba real, cambiar la base oficial de forma coordinada y reversible. Ante un fallo, cerrar y verificar la admisión de nuevas ejecuciones y restaurar el runtime previo junto con su configuración autorizada y artefactos exactos. Los intentos que nazcan en el runtime nuevo se conservan ligados a ese runtime hasta que puedan continuarse. Las planeaciones históricas y los snapshots finalizados permanecen intactos.

## Aceptación posterior en LAB

- Confirmar proyecto `uttzuegoegquowakyfoh`, candidato y Node efectivos, integridad curricular, sesión A/B legítima y ausencia de restauración pendiente. Verificar versión del worker, harness y Shadow conforme a los manifiestos del candidato integrado. Mantener apagado el piloto de nueve llamadas.
- Usar el administrador vigente de ventana con diario DPAPI para un UUID nuevo y docente A. Abrir una ventana acotada con `-OpenWindow -PauseAfterFirstStage -InitializationId <UUID>` y ACK-loss deshabilitado. Confirmar probe efectivo. Usar un formulario real con dos grados y PDA verificados. Registrar códigos, tiempos y huellas sanitizados de la llamada Gemini real, los gates de Blueprint/sesión y cualquier reparación ejecutada.
- Confirmar el primer stage completo y su revisión y hash directamente en PostgreSQL mediante la lectura existente para el propietario. Tras la pausa, verificar que el historial muestra un avance durable y cerrar sesión. Entrar de nuevo como A, abrir el mismo intento en «Mis planeaciones» y reanudar bajo la misma huella y UUID. Si la ventana se agota, verificar el cierre antes de autorizar otra sobre el mismo run. El docente B debe recibir denegación al intentar acceder. Los IDs de operaciones confirmadas se deben conservar y el snapshot final debe coincidir con su SHA-256.
- Confirmar que el historial abre la planeación completa, descargar y revisar Word y verificar `R5_LAB_ADMISSION_CLOSED=PASS`, restauración del diario y retirada de los temporales del intento. Si no hubo defecto pedagógico en la solicitud, registrar reparación como no ejercitada. Para comprobarla de manera real hace falta una ejecución adicional autorizada que la desencadene sin rebajar un gate ni falsificar evidencia.

**Dictamen**. GO para revisión e integración aislada una vez fijado el conjunto de Antigravity. NO-GO para corte, fusión o activación en LAB hasta resolver los cruces, conservar las vinculaciones de versiones R5 y ejecutar la aceptación real.
