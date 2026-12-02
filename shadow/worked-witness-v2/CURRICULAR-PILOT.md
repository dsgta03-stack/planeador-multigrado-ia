# Piloto curricular V1 — revisión docente pendiente, sin integración

## Fuentes y límite comprobado

El export local `shadow/project-blueprint-v1/fixtures/official-corpus.json` declara
procedencia de exportación de PDA oficiales verificados del 23-09-2026 y contiene
seis filas. **Ninguna corresponde a estos dos PDA.** No se consultó ningún servidor.
Por tanto no fue posible recuperar ambos textos desde ese corpus verificado.

Los siguientes textos se conservan íntegros tal como llegaron al reviewer en la
ejecución 2108f54d-7f1b-445c-8da8-a71421ba7e75. Fuente disponible: líneas 109–110 de
`multiplan-local-20261116-202908-855-activation2-reserved.stderr.log`, copiadas en
`pipeline-v1/tests/fixtures/worked-observed-2108f54d.json`. Son textos de ejecución
pendientes de cotejo independiente con el corpus verificado, no una nueva
certificación de fuente oficial.

**F5-SPC-5-040**

> Analiza los beneficios y riesgos generados en el medio ambiente y en la salud por la generación y consumo de energía térmica.

**F5-SPC-6-026**

> Indaga y calcula el consumo de energía eléctrica, de gas o carbón que se utiliza en cada actividad; reconoce y practica acciones concretas para disminuir su consumo en casa y escuela.

## Inventario propuesto

`curricular-pilot.mjs` conserva los textos, fragmentos con offsets, acciones
observables, evidencias, condiciones e insuficiencias. Versión:
WORKED_CURRICULAR_PILOT_V1, autoridad PROPOSED_NOT_CANONICAL. Los archivos
`pilot-inventories.v1.json` y `pilot-human-review.v1.json` son exportaciones
revisables; no son datos de entrada de los gates de producción.

| PDA / ámbito propuesto | Acción y evidencia para revisar | Insuficiente |
| --- | --- | --- |
| 5.º: beneficios y riesgos | Análisis razonado de efectos y relaciones con los procesos energéticos | Describir aparatos, enumerar palabras o declarar cumplimiento |
| 5.º: medio ambiente | Efectos ambientales analizados con justificación pertinente | Etiqueta ambiental sin análisis |
| 5.º: salud | Efectos sobre salud desarrollados y justificados | Heredar salud de una explicación exclusivamente ambiental |
| 5.º: generación y consumo térmicos | Relacionar ambos procesos con beneficios/riesgos | Repetir los términos o limitarse a electricidad sin vínculo térmico |
| 6.º: indaga | Fuentes/observaciones concretas, procesamiento y registro trazable conforme a reglas existentes | Investiga genérico o fuentes meramente mencionadas |
| 6.º: calcula | Datos, procedimiento y consumo por actividad; magnitudes/unidades cuando correspondan | Tablas anunciadas sin operación ni datos |
| 6.º: reconoce y practica | Acción concreta de disminución del consumo y evidencia pertinente de práctica | Acuerdos, intención o prototipo por sí solos |
| 6.º: casa | Práctica concreta situada en casa con un registro pertinente | Mención del hogar o propuesta futura sin operación ejecutable |
| 6.º: escuela | Práctica concreta situada en escuela con un registro pertinente | Exposición comunitaria asumida como práctica escolar |

Estas filas se interpretan conjuntamente con el PDA completo. No fijan un
número de ejemplos, una matriz exhaustiva de combinaciones, porcentajes de ahorro,
exactitud absoluta, ni combustibles acumulativamente obligatorios. En particular,
la relación entre energía eléctrica y la alternativa gas/carbón queda señalada
para revisión docente; no se decide con un split mecánico de conjunciones.

## Intención, diseño, ejecución y resultados

- Intención/acuerdo: documenta una decisión, no que se haya practicado.
- Diseño de planeación: debe describir operaciones concretas y ejecutables y la
  evidencia prevista; no demuestra realización efectiva por estudiantes.
- Ejecución real: exige artefactos auténticos o registros de operaciones con
  procedencia, ámbito y contexto suficientes para verificar lo realizado.
- Resultados: distinguir los datos/resultados que el cálculo produce de una
  reducción efectiva del consumo. No inferir ahorro logrado por haberlo propuesto
  ni exigir resultados cuantificados no indicados por el PDA.

No se exige al autor de una planeación que presente trabajos de alumnos antes de
impartirla. La evaluación de diseño y la validación de ejecución real son objetos
distintos; este piloto no fabrica trabajos para suplir esa diferencia.

## Disponibilidad de positivos auténticos

Se localizaron descripciones y referencias `artifact_session_4/5`, no los trabajos
que demostrarían salud, cálculo ni práctica en ambos ámbitos. No se localizaron
archivos locales con esas referencias como artefactos auténticos, ni un snapshot
curricular completo de esta ejecución. Un ID o el nombre de un producto no prueba
su contenido. Ambos controles positivos auténticos permanecen omitidos y
NOT_EVALUABLE. No se descargaron evidencias remotas.

Haría falta, para evaluación del diseño, una acción completa y su evidencia
prevista cotejadas con el texto oficial y el proyecto; para ejecución real,
análisis realizado de efectos ambientales y de salud vinculados con generación y
consumo térmicos, y registro de indagación/cálculo y prácticas concretas de ahorro
en casa y escuela. La revisión debe admitir testimonios y registros no invasivos:
no se necesitan datos familiares, fotografías ni recibos privados por obligación.

## Resultados de los negativos

Los dos claims históricos se conservan literalmente y permanecen sin aprobación.
Variantes sintéticas que sólo añaden «Cumplo plenamente» y repiten el PDA pueden
satisfacer VALID_QUOTE y cobertura estructural, pero no SEMANTICALLY_SUFFICIENT.
El prototipo consume los componentes sin un filtro de palabras que otorgue PASS.

El piloto agrega un cierre explícito por fuente no cotejada y revisión docente
pendiente. No implementa autenticación de docentes ni una transición automática
de inventario propuesto a autoridad. Ni editar una etiqueta a APPROVED ni llenar
el formulario autoriza el inventario. Sigue siendo NO-GO para integración.

## Lista de revisión humana

1. Cotejar ID, grado, texto íntegro, versión y procedencia con fuente verificada.
2. Revisar cada fragmento contra el PDA completo: aceptar, eliminar o proponer
   modificación, con motivo y referencia literal; no añadir demandas ajenas.
3. Resolver alcances AND/OR, condiciones y complementos compartidos; evitar
   convertir ejemplos o alternativas en requisitos acumulativos.
4. Revisar conjuntamente salud/ambiente, beneficios/riesgos, generación/consumo y
   casa/escuela; no aceptar que un ámbito sustituya a otro.
5. Distinguir intención, operación de diseño, ejecución y resultados observados.
6. Comprobar que las evidencias solicitadas son suficientes, accesibles y no
   invasivas, sin imponer materiales, cantidades ni mediciones nuevas.
7. Registrar identidad/rol docente, fecha, decisiones por obligación, desacuerdos,
   versión e inventory_hash. Un cambio invalida el cotejo anterior.
8. Resolver desacuerdos antes de una adjudicación independiente; si faltan fuente
   o evidencia, mantener NOT_EVALUABLE, sin convertir formularios en PASS.
9. Incorporar positivos auténticos completos y revisión de falsos negativos antes
   de decidir integración. Documentar falibilidad humana y semántica.

`humanReviewForm()` genera el formulario pendiente vinculado al hash exacto.
Las revisiones son documentos separados: no reescriben corpus, logs ni artefactos
históricos, y no se confunden con recibos autenticados del prototipo V2.
