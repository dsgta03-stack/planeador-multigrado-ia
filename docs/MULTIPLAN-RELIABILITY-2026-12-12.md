# Confiabilidad pedagógica de MULTIPLAN

Implementación offline del 12 de diciembre de 2026 en `codex/multiplan-reliability-20261212`, a partir de `45b8bd4`. `89d142d` conserva la línea base pedagógica local de los cambios concurrentes seleccionados. El perfil de ejecución también conserva la adaptación local ya existente de composición y transporte R5. El checkout activo, LAB y producción quedaron intactos.

## Cambios y pruebas por etapa

| Fase | Estado local | Evidencia y alcance |
| --- | --- | --- |
| 0. Protección | PASS | Worktree independiente. La línea base conserva los avances de autoría, revisión y reparación pedagógica. El diff conserva la separación entre el flujo normal y las operaciones durables de LAB. |
| 1. Evidencia curricular | PASS offline | `PDA_COMPONENT_REFS_V2` permite que el revisor devuelva referencias ordinales. El servidor reconstituye citas literales de la fuente autorizada y comprueba límites, cobertura sin solapamientos, dueño curricular, etapa y artefacto. `PDA_OBLIGATIONS_V1` vincula el inventario aprobado al grado y SHA-256 oficial. Autoría y reparación reciben sus obligaciones por grado. La revisión `WORKED` certificada exige una fila por componente y citas de acción y evidencia de la misma actividad. `PDA-03/04` reconoce la estructura canónica y preserva fallos semánticos y la lectura histórica. |
| 2. Simplificación | Parcial | Se mantiene una verificación pedagógica independiente de la metodología y se admite una organización de estudiantes concreta sin un vocabulario fijo. Una instrucción vaga como «Juntos» sigue bloqueando. Los errores de estructura mantienen el diagnóstico original. Quedan pendientes las propuestas para tiempos, preparación, dependencias entre sesiones y otros casos de las 57 reglas. |
| 3. Prevalidación | PASS para las verificaciones implementadas | La construcción conserva operaciones, tiempo y dueño curricular en 24 combinaciones de cantidad de grados y metodología. Un PDA sin sesión elegible con artefacto vuelve a la reparación existente antes de consumir revisión semántica o autoría de sesiones. Los 24 casos prueban contratos con datos sintéticos. |
| 4. Autorreparación | Parcial | Una diferencia inequívoca de presentación de recurso se resuelve con el catálogo autorizado y su uso. BPD-019 permite recuperar puntuación periférica cuando existe una subcadena literal en la misma etapa. Falta de evidencia sigue siendo un defecto. La ejecución conserva el límite de una reparación de sesiones y agrupa los hallazgos conocidos del gate. Se conservan las lecturas de reconciliación cuando el presupuesto impide emitir nuevas llamadas. |
| 5. Llamadas | Piloto offline | Agrupar etapas con método en Blueprint y metodología con requisitos funcionales en la revisión de sesiones reduce de 11 a 9 envíos nominales bajo los límites del piloto. `WORKED` conserva su llamada independiente. Los casos con familia omitida no se aprueban. Las opciones `combineBlueprintReview` y `combineOperationalReview` están desactivadas en el runtime certificado y no se usan en la ruta durable. |
| 6. R5 | PASS en las pruebas offline ejecutadas | La huella de versión detecta cambios de código. Se deriva de nuevo el inventario al verificar el resultado final recuperado. Se preservan la conciliación por request ID, revisión, identidad, hashes y el contrato de persistencia. `R5_PIPELINE_PEDAGOGICAL_REJECTED` distingue un rechazo posterior a la recuperación de una denegación de acceso o integridad. |

## Incidentes reproducidos

| Incidente reportado | Regresión offline |
| --- | --- |
| `175def5a` | Las referencias recuperan puntuación original y permiten comprobar una nominalización en la evidencia existente. |
| `f73a627d` | Una omisión, un solapamiento o una referencia que agrupa cláusulas claramente separadas no certifican cobertura. |
| `48283d81` | Una referencia que excluye el objeto de la acción no se amplía automáticamente a la actividad completa. |
| `1f00a08f` | Índices válidos reconstruyen `en` y `trabajo` desde la fuente. Las variantes de transcripción `in` y `trabalho` carecen de ese respaldo. |
| `WORKED` histórico | Dos respuestas conservadas que daban falso PASS ya no satisfacen el inventario de obligaciones. La revisión semántica sigue siendo necesaria incluso cuando todas las citas son literales. |

Las cuatro primeras regresiones reconstruyen los patrones reportados con entradas pequeñas. Los dos PDA de Inventario se conservan literalmente desde la fuente curricular versionada del repositorio y se emplean en las pruebas de contrato y proyección del revisor. No se recuperaron las ejecuciones remotas de esos cuatro incidentes.

## Recorrido integrado offline

`shadow/pipeline-v1/tests/pipeline.test.mjs` ejecuta el pipeline con autoría y revisión inyectadas. Normaliza un recurso existente, consume una sola reparación sobre la cobertura, aplica los gates, genera el ciclo canónico y comprueba SHA-256 contra el snapshot. La exportación produce un paquete DOCX abierto por el test, incluido su `word/document.xml`. Omitir una obligación o introducir una cita inventada devuelve `NOT_EVALUABLE` y deja sin proyección docente la ejecución.

El presupuesto certificado permite hasta 24 envíos nuevos en una ejecución, 14 minutos antes de iniciar otro envío y 3,500,000 unidades reservadas conservadoras calculadas con bytes de solicitud y el tope de salida. Admite un techo monetario si se configura también la tarifa de referencia. Los reintentos cuentan, las lecturas de conciliación quedan disponibles y las operaciones ya registradas cuentan para el tope de envíos durante la reanudación con ledger. Tiempo y reserva de unidades se calculan en memoria por invocación. Este control no mide facturación, latencia ni tokens reales.

## Evidencia de verificación

- 264 PASS, 0 FAIL, 0 SKIP en Blueprint, SessionGraph y reparación de recursos.
- 167 PASS, 0 FAIL, 2 SKIP en pipeline, transporte, presupuesto, recuperación y sus dependencias dirigidas. Dos escenarios auténticos positivos históricos siguen en SKIP porque los registros disponibles sólo contienen evidencia parcial.
- `npm test` PASS, incluidas las 36 pruebas de snapshot, propiedad y contrato del servidor. `npm run check:v0124` PASS.
- `deno check` del módulo aislado de trazabilidad PASS. El chequeo del entrypoint Edge completo no pudo resolver la dependencia `openai` del runtime Deno en caché. La consulta al registro encontró `UnknownIssuer` y se mantuvo la validación TLS.
- PostgreSQL real, evaluación real de Gemini, carga de 1,000 docentes y aceptación remota quedan sin ejecutar en esta intervención.

Para repetir el recorrido integrado sin servicios externos

```powershell
node --test --test-name-pattern 'offline acceptance' shadow/pipeline-v1/tests/pipeline.test.mjs
node --test tests/pedagogical-pda-trace.test.mjs tests/stage-checkpoint-recovery.test.mjs tests/r5-normal-resume-route.test.mjs
```

## Condiciones para integrar

GO para revisión y continuación offline. NO-GO para fusionar, desplegar o activar el piloto remoto de nueve llamadas. La siguiente validación requiere un candidato sincronizado frente al checkout de Antigravity, el typecheck del entrypoint Edge con las dependencias verificadas y una prueba comparativa autorizada de calidad y tasa de aprobación. Antes de incorporar código nuevo a un runtime R5, se deben preservar los intentos existentes en su combinación original de código y Node. La huella del código cambia con estas modificaciones y la recuperación rechaza mezclar versiones. No se migraron ni invalidaron checkpoints en LAB.

La segunda etapa documenta planificación flexible, reparación localizada, el cierre del bloqueo TLS y la reversión de una candidatura para LAB. [Integración reversible](./MULTIPLAN-RELIABILITY-INTEGRATION-2026-12-12.md)
