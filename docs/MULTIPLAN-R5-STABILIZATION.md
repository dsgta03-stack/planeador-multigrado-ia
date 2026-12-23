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
