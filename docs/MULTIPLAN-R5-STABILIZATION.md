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
