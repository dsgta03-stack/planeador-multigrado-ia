# Correcciones focalizadas de instrucciones — propuesta 2108f54d

## Evidencia preservada

Se usa proposal-recovered.original.json y los dos claims exactos del log. La copia
cruda tiene hash canónico 2befcb7e108458eeaecbd47d155ad2afa59f1449a2d64a61cea56446cd84a5bf.
Los tests decodifican sólo una vista reversible en memoria para cotejarla con los
claims; no reescriben propuesta, Markdown, fuentes ni artefactos históricos.

## Causas y límites demostrados

| Defecto | Generación y contrato | Evaluación que corresponde | Evidencia disponible |
| --- | --- | --- | --- |
| Salud omitida, 5.º | La acción desarrolla sólo beneficios/riesgos ambientales; texto oficial íntegro exige también salud | SGS-002/003 y WORKED, por componente del PDA | WORKED PASS literal parcial registrado; no hay suficiencia de salud |
| Casa/escuela sin práctica concreta, 6.º | Consultar recibos y construir/exponer prototipos no describe por sí solo qué práctica de reducción se planifica en ambos ámbitos | SGS-002/003 y WORKED, sin heredar otra actividad | WORKED PASS registrado con una cita que no acredita ambos ámbitos |
| Organización de 90 minutos | Una actividad de 90 minutos NO es inválida por su duración; la carga de tareas y atención simultánea necesitan procedimiento/contexto | SGS-007/009/010/011 | Cinco bloques de 90 minutos y organización general; la sesión 4 agrupa construcción, prueba y exposición |
| Producto anunciado sin desarrollo suficiente | IDs, output y connection pueden existir sin explicar operaciones intermedias y uso del producto | SGS-005/006/008/011 | Pasos y conexiones presentes, pero se requiere juzgar su desarrollo, no contar sus campos |

La instrucción de autoría YA pedía cobertura íntegra, ejecución, diferenciación y
viabilidad. No se ha demostrado que la omisión se deba a falta de texto oficial.
El generador incumplió partes de ese contrato. El reviewer WORKED aceptó dos citas
insuficientes, y validWorked sólo comprueba forma/literalidad: la brecha semántica
local no queda eliminada por esta corrección de instrucciones.

SESSION_REVIEW PASS en la traza de este fallo indica respuesta recibida. El catch
de SESSION_CRITICAL_REVIEW retorna antes de sessionGraphGate. No disponemos de los
hallazgos SGS de ese reviewer; por tanto no se puede afirmar que cada SGS relevante
aprobó estos defectos. Tampoco hay PASS de las familias críticas no completadas.

## Cambios mínimos aplicados

- authoring.mjs: dos precisiones compartidas sobre evidencia PLANIFICADA y
  secuencia/procedimiento. No cambian esquemas, expresiones regulares ni reglas.
- session-provider.mjs: authoringGuardrails transmite ambas precisiones en las
  peticiones ya existentes GENERATE y REPAIR. No se añade llamada ni reintento.
- reviewer.mjs: las aplica a SGS existentes y exige justificar cada componente,
  atención multigrado y transformación insumo→operación→producto. Sin cuota de
  actividades, pasos o tiempos parciales obligatorios.
- critical-audit.mjs y session-provider-split-critical.mjs: WORKED recibe la
  precisión y pide checks separados para cláusulas que puedan fallar por separado.
  Las citas no pueden acreditar un componente distinto por inferencia. El system
  del split aclara planificación futura frente a certificación histórica.

V1 y WORKED V2 no se sustituyen, activan ni refactorizan. No se cambian gates ni
sus hashes, estados o lógica de aceptación. Una condición, alternativa o ejemplo
del PDA no se convierte en exigencia adicional; los ejemplos de ámbitos sólo se
aplican si aparecen oficialmente. No se inventan actividades para esta propuesta.

## Decisiones docentes legítimas

El docente debe confirmar recursos autorizados, datos accesibles, organización
viable, apoyos, continuidad fuera del aula si corresponde y alcance de los
prototipos seleccionados. No inferir falta de una decisión del silencio de un
extracto cuyo Blueprint y restricciones completos no están recuperados. No
inventar permisos, datos familiares, participación comunitaria o soluciones
técnicas. Datos simulados pueden planificarse cuando son pertinentes/autorizados;
no se requieren recibos privados, fotos o trabajos de una clase ya impartida.
La pertinencia de cada práctica, producto y distribución temporal sigue siendo
un juicio contextual, no una lista rígida o un mínimo nuevo de pasos.

## Qué prueban los tests

Se verifica integridad de los textos recuperados, déficits documentados,
transporte real de instrucciones a las rutas existentes y propagación de FAIL
con un audit explícito. Los fixtures ejecutables suficientes existentes siguen
pasando sus validadores y la integración local. Son controles técnicos sintéticos,
no positivos pedagógicos auténticos. Los dos positivos auténticos siguen ausentes.
El test de falsos PASS antiguos conserva la reproducción del defecto del gate;
no se modifica para fingir que un cambio de prompt creó una comprobación semántica.

## Pendiente de una generación/revisión real autorizada

Comprobar acciones y evidencias previstas completas para los PDA reales;
procedimiento y organización de la carga de 90 minutos; uso de insumos para
producir artefactos; suficiencia y ausencia de falsas exigencias en los hallazgos
por componente. Un docente debe contrastar el contenido, no sólo los estados
PASS. Las pruebas locales no demuestran calidad pedagógica ni garantizan que un
modelo vaya a obedecer las instrucciones precisadas. No se ejecutó generación,
revisión remota, reinicio o activación de V2.
