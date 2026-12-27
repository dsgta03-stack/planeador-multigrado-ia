# Estabilización del candidato R5

## Clasificación operativa de las 57 reglas

Los identificadores se agrupan por el responsable principal de la comprobación. Las comprobaciones mecánicas pueden ahorrar llamadas. Las decisiones que requieren juicio siguen sujetas a los gates existentes.

| Categoría | Reglas primarias | Responsable |
| --- | --- | --- |
| Deterministas (10) | PDA-03–04, PDA-06, MET-07, LTG-03, TIME-01, VAL-01–03, VAL-06 | Contrato, estados de trazabilidad, selección, recursos, sumas, trazas y compuertas. |
| Estructurales (10) | PRJ-02–06, SES-01–03, MG-05, MG-07 | Orden, identificadores, aristas de producción y consumo y continuidad entre sesiones. |
| Semánticas (14) | PRJ-01, PRJ-07, PDA-01–02, PDA-05, PDA-07–08, SES-04–05, MET-01–02, EVD-01, COH-01–02 | Verificar que la acción y la evidencia sustenten la relación sin ampliar citas ni inventar datos. |
| Pedagógicas (22) | SES-06, MET-03–06, EVD-02–05, MG-01–04, MG-06, LTG-01–02, LTG-04, TIME-02–04, COH-03, VAL-05 | Diseño didáctico, metodología, viabilidad, pertinencia y decisión sobre evidencia insuficiente. |
| Persistencia y recuperación (1) | VAL-04 | El resultado global y su estado durable deben coincidir con el resultado de los gates. El control de acceso, leases y hashes es adicional a las 57 reglas. |

## Evidencia de LAB

| Run | Revisión | Resultado persistido |
| --- | ---: | --- |
| 1b56a7c3… | 16 | Composición válida. Blueprint en CONSTRUCTION_REJECTED por BPD-019. Las dos propuestas contienen una cita no literal de RESULTADOS_ANALISIS. |
| ffa1b067… | 40 | Composición válida. Blueprint en NEEDS_REPAIR con BPS-004, BPS-005 y BPS-007 en NOT_EVALUABLE. Plan en ERROR, sin resultado final. |
| 93b32fe1… | 12 | Composición válida. La autoría de Blueprint respondió HTTP 200 y quedó registrada. Blueprint PENDING, sin sello de validación ni resultado final. Todas las citas de cobertura y referencias de etapa examinadas se anclan en el texto y el resultado coincide con composición. |

Las tres huellas SHA-256 se verificaron y no tenían leases activos. El último caso se detiene entre la respuesta de autoría y el checkpoint de validación. Los registros remotos consultados no permiten demostrar qué interrumpió ese tramo. Su composición y respuesta registrada son reutilizables por la ruta de reanudación con el runtime exacto 04b04923…, sujeto a la admisión y los gates. La autoría recibida todavía no es un Blueprint aprobado. Se verificó una copia local de los módulos de esa huella antes de tocar el candidato.

## Corrección de la procedencia de citas

BPD-019 reconstruye referencias de la etapa realmente declarada en la planificación flexible. Admite la representación Unicode canónicamente equivalente de una cita cuando puede recuperar un tramo único y literal de esa etapa. Conserva el texto original del tramo. La ausencia real, el cambio de acento o contenido y la ambigüedad siguen bloqueando. Continúan independientes las comprobaciones BPS-004, BPS-005 y BPS-007 y la reparación localizada existente. Las salidas históricas conservan su versión y sus checkpoints.

## Operación sin ventanas manuales

Para más de un docente, separar la sesión docente de la activación temporal de pruebas. Usar identidad validada y pertenencia al ámbito en cada operación, y adquirir leases cercados por intento antes de enviar al proveedor. Conservar la versión de cada intento, los resultados durables idempotentes y la conciliación antes de reenviar. Mantener un límite por docente, un límite global de concurrencia y un presupuesto de llamadas medido. Un almacén con historial verificable debe conservar el último estado y la causa terminal por separado. R5 LAB mantiene la ventana, la autorización por UUID y las restauraciones actuales. Una prueba de seis grados no certifica capacidad para 1,000 docentes. La transición requiere prueba de carga sobre un simulador del proveedor, luego una activación canaria con métricas de cola, consumo y recuperaciones.

## 2026-12-23 · Alternativa D, P0.5 y P0.6

La rama local `codex/multiplan-r5-p05-continuity` incorpora P0.2–P0.4 de Antigravity. El árbol de la unión `24623207e8628663cfef118d3a6328c1aecea665` coincide con `b770ec2be77f049241356d760beb6021033ad587`. La base previa quedó en `febf125d69f81eaa685348fee0feb5d7b147f12a`. El runtime resultante en Node 24.19.0 es `7a5c3b5370113cdc9e4d7412277a41be3c8deb3a31f85f59f9d065fa801da5ef`.

- El coordinador verifica la cadena antes del lease y al consumirla. Un recibo COMPLETED solo confirma entrega. Una etapa PENDING puede procesar ese recibo con la identidad original sin reenviar la operación. Un error de transporte conserva su UUID. La reparación rechazada definitivamente queda en REVISAR o ERROR con causa, etapa y revisión. Una escritura sin acuse válido exige reconciliar el historial.
- La admisión persistente requiere lista explícita, versión ya admitida y confirmación del inicializador tras autenticar al docente. El probe no inserta. El modo temporal rechaza el solapamiento incluso si las seis variables temporales estaban ausentes. El cierre no restaura secretos desde digests.
- Las pruebas locales retomaron los dos casos de seis grados de `shadow/pipeline-v1/tests/fixtures/real-six-grade-7727083c-5f134182.json`. Se inyectaron reparaciones y dictámenes acotados a las huellas de prueba. Se comprobaron cuatro sesiones y cinco filas preservadas por reparación, los controles internos, el historial, la descarga HTTP y el contenido de word/document.xml. Se reprodujo una interrupción adicional tras guardar la respuesta de reparación. La fila inválida sin corregir quedó bloqueada sin snapshot ni un segundo envío.
- 195 pruebas dirigidas de Node correctas. Los cuatro recorridos HTTP se volvieron a ejecutar tras añadir la segunda interrupción. npm test y npm run check:v0124 correctos. Deno ejecutó el inicializador con 14 pasos y seis pruebas adicionales de firma y aislamiento. La prueba independiente de PostgreSQL 17.12 sobre copia desechable pasó con Auth y proveedor sintéticos, RLS y lease reales, pérdida de acuse, recuperación de WORKED y rechazo de replay (42501 y HTTP 403). Windows PowerShell 5.1 verificó el administrador con transporte simulado y ocho casos del diario con DPAPI de prueba.
- LAB en lectura a las 23:06 UTC. 31 intentos, 1 056 checkpoints, 343 operaciones, cero leases activos y cero contextos de este candidato. Cuatro compuertas de escritura abiertas, ACK-loss cerrado, modo persistente activo sin lista, cero temporales y sin diario local pendiente. Inicializador v222, worker v232 y arnés v226 con JWT y lista opcional. El primero carece del acuse de admisión persistente. El auxiliar de HMAC desplegado en worker y arnés tiene una validación anterior de identificadores de Shadow. Shadow v216 sí admite identificadores sessiongraph. Persistencia v216 contiene la operación terminal. Sin escrituras remotas, consumo de Gemini ni aceptación en LAB.

### Integración y reversión

1. Con la rama integrada limpia y detenida en b770ec2, comprobar `git merge-base --is-ancestor b770ec2 codex/multiplan-r5-p05-continuity` y avanzar únicamente mediante `git merge --ff-only codex/multiplan-r5-p05-continuity` al coordinar el relevo. Ante divergencia, detener la integración. Conservar el worktree y runtime anteriores.
2. Usar el lockfile y Node 24.19.0. Validar `node scripts/stage7-r5-build-manifests.mjs --verify` con los dos SQL de referencia final6 y security-v2 originales fuera de Git. Recalcular localReviewCodeVersion y cotejar la huella anterior a cualquier admisión. No reasignar intentos históricos.
3. Con autorización específica y sin leases, respaldar paquetes y configuración recuperable, cerrar escrituras y modo persistente y verificar por lectura. Actualizar únicamente inicializador, worker y arnés con JWT. Exigir paridad de archivos mediante Test-R5VersionAdmission.ps1, conservar el runtime previo y rechazar una línea base desconocida. Ante discrepancia, restaurar los paquetes respaldados y mantener cerrada la admisión.
4. Solo con paridad y servidor LAB en modo ventana, usar el diario de Invoke-R5ManagementWindow.ps1, docente autorizado y UUID nuevo. Verificar el probe y rechazo cruzado, ejecutar una única prueba de seis grados, pausa, historial, recuperación, snapshot y DOCX. Cerrar, verificar las cinco compuertas, ausencia de temporales y leases. Ante fallo conservar el intento sin repetir la generación. Para volver al código previo usar el respaldo en su runtime original con admisión cerrada.

## 2026-12-24 · Diagnóstico offline de `30074274`, corrección de anclaje `expected_evidence` y restablecimiento de modo persistente LAB

- **Causa exacta de la discrepancia (`PASS` individual vs `NOT_EVALUABLE` global en `BPS-004`/`BPS-005`):** al reproducir offline el checkpoint 42 sellado de `30074274-d28d-40f6-a4f4-40e559756c82` (intento `1b664cf9-7afb-5cd8-a42e-2e4014657cec`, `code_version` `7a5c3b53…`, 0 llamadas a Gemini), los 6 PDA obtuvieron `bps004=PASS` y `bps005=PASS` del revisor, con `missing_in_contribution=[]` y `missing_in_operation=[]` en todos los grados. Sin embargo, `applyEvidenceAudit` bloqueó `G1–G5` por `COMPONENT_GRADE_EVIDENCE_QUOTE_NOT_LITERAL_OR_UNGROUNDED` (`semantic-evidence.mjs:193`):
  1. Faltaban 1–2 términos curriculares en `grade_contributions[*].expected_evidence` (`G1: Identifica`, `G2: Identifica`, `G3: acciones`, `G4: Propone/practica`, `G5: Construye`).
  2. `containsAnchor` exigía además orden monotónico izquierda-derecha (`cursor = matched + 1`), lo que habría rechazado incluso un `G1` reparado en nominalización natural del español (`"registro gráfico y clasificación de las actividades…"` frente a `"actividades…, las registra y clasifica"`), entrando en contradicción con `diagnosePdaContentGrounding`.
  3. En la revisión 2 (`BLUEPRINT_REPAIR`), el prompt solo tenía mandato `OBLIGATORIO` para `missing_in_operation` y no para `missing_in_evidence`; al ver `reviewer_status: PASS`, el modelo devolvió `expected_evidence` sin cambios (`changed_fields: ['$.revision']`).
- **Corrección mínima sin debilitar `BPS-004`/`BPS-005`:** `containsAnchor` ahora verifica presencia completa con consumo único de cada término sustantivo del ancla sin exigir orden monotónico artificial y amplía familias morfológicas irregulares del español; `buildPdaCoverageRepairTargets` expone `reviewer_overridden_by_local_evidence` y `required_field_updates`; `shadow.mjs` y `provider.mjs` hacen obligatoria la actualización de `expected_evidence` y `project_contribution` cuando existen brechas. Nuevo `localReviewCodeVersion`: `9a7addbd6ba25e1b9930ee2a6206ab359fee46e306ad899af07967bffa5a72e4`.
- **Recuperabilidad de `30074274`:** sus 42 checkpoints y 12 operaciones `COMPLETED` permanecen intactos. No puede avanzar a `SESSION_AUTHORING` sin violar `IMMUTABLE_STAGE_RESULT` ni `code_version` binding (`PROJECT_BLUEPRINT` quedó sellado en `COMPLETED/INCOMPLETE`, `NEEDS_REPAIR`); bajo su `code_version` original (`7a5c3b53…`) la reanudación únicamente lo reconciliaría de forma determinista a estado terminal `ERROR` sin invocar a Gemini.
- **Pruebas offline y admisión LAB:** 93/93 pruebas dirigidas (incluidas 2 regresiones nuevas basadas en `30074274`), `npm test` (37/37 snapshot + suites v0.12.4), `npm run check:v0124`, `r5-persistent-admission.test.ps1` y `r5-version-admission-journal.test.ps1` en `PASS`. Edge Functions LAB (`initialize-plan-run-v1` v230, `worker` v240, `harness` v234, `shadow` v223, `persist-final-plan-snapshot-v1` v223) con `verify_jwt=true` y paridad de manifiestos verificada.

## 2026-12-25 · Eficiencia de R5 y revisión verificable

Candidato local `codex/multiplan-r5-efficiency` desde `c9ea95720870074013196146812c6b3f6f2f82fd`. Node v24.19.0. Huella de ejecución local `f7ba6d7223450d8c5988612968a43b46677eb419a8b57a971bb5a1ee64e57d08`. No reasignar intentos históricos a esta huella. Se mantuvo intacto el checkout de integración.

### Evidencia del caso 36660d73

Lectura de LAB. La ejecución seguía en GENERATING, sin lease ni snapshot final, con 64 checkpoints. Entre el primero y el último transcurrieron 435,29 s. Es un intervalo de persistencia, no la latencia completa. El segundo grafo ya había consumido la reparación. El resultado guardado de revisión fue SESSION_REVIEW_UNAVAILABLE. Pasaron los 12 controles SGS. El evaluador marcó 10 WORKED como PASS, pero 2 de 14 citas de componentes no figuraban literalmente en la acción del grado. Las evidencias sí eran literales. Hubo 5 enlaces metodológicos aprobados y 8 funcionales aprobados frente a 6 rechazados. Aunque se corrigiesen ambas citas, subsistirían los fallos funcionales. El código anterior traducía la revisión no verificable en un bloqueo genérico sin registrar un desenlace. Nada de esto autoriza aprobar o reescribir ese intento.

| Solicitud histórica | Entrada | Salida |
|---|---:|---:|
| Composición, residuo calculado* | 37 288 | 1 137 |
| Blueprint inicial | 44 000 | 7 708 |
| Blueprint reparación | 51 336 | 8 110 |
| Revisión global | 45 216 | 1 527 |
| Revisión PDA | 8 371 | 2 042 |
| Revisión etapas | 3 776 | 871 |
| Revisión metodología | 3 772 | 1 284 |
| Autoría de sesiones | 60 675 | 9 371 |
| Reparación de sesiones | 74 887 | 8 091 |
| Revisión de sesiones | 56 400 | 1 437 |
| WORKED | 4 349 | 3 041 |
| Funcional | 7 915 | 1 815 |
| Metodología | 2 464 | 669 |
| Total reportado | 400 449 | 47 103 |

\* Doce registros con contadores suman 363 161 y 45 966. El residuo se obtiene por diferencia con el total comunicado, sin atribución independiente. La composición conserva ahora los contadores numéricos que entregue el proveedor mediante una lista de campos admitidos. El caso contenía 25 proyectos y 135 actividades en el catálogo. Solo 3 proyectos quedaron referenciados en el diseño.

### Contrato de trabajo y validación

- La composición recibe una ficha breve por actividad opcional. Las elecciones explícitas conservan el detalle. Antes del Blueprint se toman la base y los apoyos vinculantes. Tras la selección se proyectan proyectos y actividades referenciados. La fuente original sigue disponible para reconstrucción, validación de referencias y hashes. Sin selección vinculante se conserva el catálogo.
- El motor pedagógico normaliza los defectos mecánicos y vuelve a calcular obligaciones sobre el resultado. DIRECT con una única opción autorizada se resuelve sin proveedor. Una ambigüedad sigue requiriendo decisión. Para cambios localizados, SESSION_SCOPED_PATCH_V1 limita entradas y salidas por sesión, actividad, grado y campo. Los campos comunes y los de grado se autorizan por separado. El ensamblado y la comprobación de conservación son locales. Las reparaciones globales sin propietario inequívoco y la ruta especial LTG SGD-013 mantienen el contrato anterior.
- El evaluador WORKED puede señalar fragmentos contiguos mediante referencias de su propia fila. El cliente resuelve a la cadena literal antes del control existente. Una referencia ajena o inexistente no justifica un PASS. La evaluación pedagógica sigue siendo independiente. Una reparación idéntica tras fallo semántico no origina otra revisión. Ante cambios efectivos se conserva la verificación completa cuando el contrato depende del hash del grafo entero. No se transfieren certificaciones de otro grafo.
- R5 conserva fuentes, huellas, operaciones, exclusión y recibos. Una revisión incompleta sigue recuperable. Una revisión no evaluable sellada con el grafo correcto, tres recibos completos y verificables y sin operaciones inciertas se comunica como R5_REVIEW_UNVERIFIABLE y solicita FAILED por la vía terminal existente. Un rechazo pedagógico corresponde a NEEDS_ADJUSTMENT. La confirmación de escritura sigue siendo obligatoria. No se migra el histórico ni se alteran compuertas.

Responsabilidad primaria de las 57 reglas de `multiplan-pedagogical-rules-v1.md`. Los aspectos comprobables se resuelven con contratos, inventario y validadores existentes. La clasificación describe la responsabilidad principal, sin convertir coincidencias léxicas en aprobación pedagógica.

| Naturaleza | Reglas | Alcance |
|---|---|---|
| Determinista (6) | PDA-03/04/06, TIME-01, VAL-04/06 | Estados, selección, presupuesto de tiempo y decisión de compuertas. La suficiencia de un WORKED requiere juicio. |
| Estructural (15) | PRJ-02–06, SES-02–04, MET-02, MG-05, LTG-03, TIME-04, VAL-01–03 | Referencias, secuencia, recursos declarados, dependencias y revisión independiente. |
| Semántica (21) | PRJ-01/07, PDA-01/02/05/07/08, SES-01/05/06, MET-07, EVD-01/02/03/05, LTG-01/02/04, COH-01–03 | Sentido de la acción y la evidencia, pertinencia y uso real del contexto. |
| Pedagógica (15) | MET-01/03–06, EVD-04, MG-01–04/06/07, TIME-02/03, VAL-05 | Método, diferenciación, viabilidad y evaluación formativa. |
| Persistencia y recuperación | Transversal, fuera de las 57 | No constituye una segunda evaluación de contenido. |

### Comparación reproducible sin proveedor

`node --test shadow/pipeline-v1/tests/provider-budget.test.mjs` captura las solicitudes construidas para el fixture 7727083c de seis grados con transporte local interceptado. Suma bytes UTF-8 de system, prompt y response_schema según el adaptador Shadow. La reparación es un SGD-014 localizado en el grado 5 de la sesión 4. Es otro caso distinto al del consumo histórico.

| Entrada medida | c9ea957 | Candidato |
|---|---:|---:|
| Composición | 101 258 | 74 439 |
| Blueprint | 139 951 | 79 869 |
| Revisión global | 141 391 | 63 664 |
| Autoría | 206 386 | 128 659 |
| Reparación | 262 692 | 8 709 |
| Revisión de sesiones | 190 628 | 112 901 |
| Total de las seis entradas | 1 042 306 | 468 241 |

Reducción del 55,08 % de bytes en esta muestra y del 96,68 % en su reparación. No es una estimación de facturación ni una comparación de tokens entre ejecuciones equivalentes. La reparación mecánica probada usó cero llamadas. Una reparación semántica idéntica mantuvo un solo ciclo de revisión. El conjunto de 314 pruebas dirigidas pasó sin omisiones, incluidos casos 7727083c y 5f134182 con respuestas controladas hasta DOCX, interrupción y recuperación HTTP local. También pasaron npm test y npm run check:v0124. Los ensayos offline no validan la calidad de respuestas nuevas, latencia, persistencia remota ni capacidad para mil docentes.

Siguiente comprobación controlada. Antes de cualquier consumo, cotejar huella y paridad, admisión del candidato en LAB y autorización de una corrida nueva. Registrar contadores por tarea y por intento, tiempo completo hasta Word, repeticiones, estado de checkpoints y aprobaciones internas. Comparar con el objetivo de 100 000 tokens y después 50 000, sin cortar validez por presupuesto. Conservar los runtimes anteriores para los intentos existentes. Reversión local mediante el candidato c9ea957 para ejecuciones compatibles. No requiere SQL ni cambios de secretos.

## Traspaso a Antigravity — referencias LTG y recuperación

Base `4b18e4711781a959ad70abba11b6a5dbe964a7a8`, rama `codex/multiplan-r5-efficiency`. Node 24.19.0. Huella candidata `e4162879aef0d730d7128681053a12513226fc23c030579e1615eca4fd7a458c`.

- En LAB, el intento `af43caa0-4ad2-4acb-a66e-92a12641b77c` tiene 35 checkpoints. La revisión 35 conserva composición y Blueprint COMPLETED/VALID, y SESSION_AUTHORING PENDING con respuesta del proveedor COMPLETED de cinco sesiones. Solo se reprodujeron en memoria las referencias estructurales de la respuesta y la matriz autorizada. La sesión 5 copió una decisión USE y dos usos de la sesión 4. Los tres proyectos de la sesión 5 son inelegibles por NO_SESSION_PDA_INTERSECTION. El rechazo UNKNOWN_OR_NONLOCAL_ROW_ID es correcto. El prompt pedía también project_id, prohibido en el transporte. No hay prueba de que esa contradicción fuera el único motivo del error del modelo.
- El nuevo contrato de autoría solicita una sola fila por combinación elegible, con referencia corta local y usos ligados a activity_key única de la misma sesión. El motor deriva los identificadores verificados y los descartes fijos. Solo normaliza espacios exteriores y mayúsculas ASCII del alias. Ante ambigüedad, cruce de sesión o actividad no autorizada se rechaza SGD-013. El rechazo definitivo requiere respuesta confirmada. Se conservan los bloqueos para respuestas de transporte inciertas, los gates pedagógicos y la identidad del checkpoint.
- El intento anterior está vinculado a `f7ba6d7223450d8c5988612968a43b46677eb419a8b57a971bb5a1ee64e57d08`. El control en `lib/consolidation-r1/r5-initialization-runtime.mjs` impide reanudarlo bajo otra huella. Reproducir la respuesta original vuelve a fallar. No hay una referencia equivalente en la sesión 5 ni un contrato de migración que autorice trasplantar etapas. Conservar el intento para análisis. No reescribir el artefacto ni su hash.
- Pruebas offline: 144 casos dirigidos aprobados (incluyen cinco de HTTP local con proveedor controlado y DOCX), más 37 en npm test y check:v0124 correcto. En el fixture de seis grados, las actividades compiladas coincidieron tras ensamblar las filas. Tamaño de seis solicitudes en bytes UTF-8, de 468 241 a 450 007. Autoría 128 659 → 115 554, revisión 112 901 → 107 772, reparación localizada 8 709 sin cambio. La revisión conserva el grafo y los detalles de actividades usadas. El tamaño no mide tokens ni confirma aceptación real.
- Ejecución exclusiva de Antigravity. Comprobar /health en http://127.0.0.1:62047, huella candidata, r5PersistentLabMode y sesión docente admitida en LAB. Usar una planeación nueva de seis grados, con UUID nuevo. Pulsar Generar una vez. Si la red se interrumpe, reconciliar el mismo UUID en Mis planeaciones antes de Reanudar. Ante rechazo definitivo, conservar revisión y código sin relanzar. Verificar autoría, validación curricular, snapshot reabierto y DOCX. Contar una vez por petición efectiva el uso del proveedor por etapa y separar las lecturas de recuperación. La meta de 100 000 tokens sigue pendiente de medición.
