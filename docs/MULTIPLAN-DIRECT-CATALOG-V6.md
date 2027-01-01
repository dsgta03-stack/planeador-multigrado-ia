# Catálogo v6 en MULTIPLAN DIRECT

Candidato técnico para LAB `uttzuegoegquowakyfoh`. La rama conserva el motor de `a5ae5ae` y el catálogo publicado en `0fcac0b`. La configuración predeterminada sigue siendo v5. El candidato requiere el flujo de admisión y persistencia del piloto DIRECT ya aprobado.

## Auditoría de la muestra

Se verificaron el manifiesto, sus 30 fragmentos y el esquema. Los fragmentos contienen 427 proyectos, 2,364 actividades de proyecto, 2,309 unidades independientes y 2,184 vínculos. Se conservaron los 1,418 pares proyecto–PDA de v5. El importador confronta los IDs y grados con los PDA oficiales de v5 y comprueba SHA-256, rangos de páginas, pertenencia de las actividades, unicidad y referencias. Acepta una representación LF o CRLF solo cuando coincide con la huella publicada.

| PDA del intento ea092f13 | Contraste puntual con los PDF locales | Decisión para DIRECT |
| --- | --- | --- |
| `F3-SPC-1-026` | Trazos y números 1.º, p. 11, distingue cantidades cualitativas. En pp. 37–39 se identifican y escriben numerales en la recta. | Ejercicios opcionales para partes del desempeño. No acreditan por sí solos conteo, orden e interpretación de colecciones hasta 100. |
| `F3-SPC-2-037` | En Vinculación Fase 3, p. 21, está la fila de medición de segundo. El paquete no aporta una unidad verificable que reúna medición arbitraria y representación en recta. | Conservar la brecha. Ningún recurso ofrecido. |
| `F4-SPC-3-045` | Nuestros saberes 3.º, p. 109, define longitud y distingue formas de medir. La p. 113 ya incluye material de otro tema. Proyectos Escolares 3.º, p. impresa 150 y p. 152 del archivo, plantea medir el recorrido de una canica con instrumentos convencionales. | Longitud y las otras entradas catalogadas se ofrecen como consulta parcial. La actividad 108 sigue pendiente y queda excluida. |
| `F4-SPC-4-047` | Nuestros saberes 4.º, pp. 103–105, incluye geoplano, figuras y teselados. | Referencia parcial para adaptar a retículas. La tarea del docente debe distinguir contorno y superficie de forma explícita. |
| `F5-SPC-5-060` | Nuestros saberes 5.º, p. impresa 117, explica área. El PDA exige contrastar perímetros y áreas de polígonos en retícula. | Área queda como consulta. Vínculo a Volumen retenido para auditoría y excluido de las opciones docente. |
| `F5-SPC-6-061` | Nuestros saberes 6.º, p. 102, explica hectárea. La p. 110 define volumen. Actividad 1590, pp. impresas 147–149, trabaja unidades de superficie, cuadrículas y conservación del suelo. | Hectárea y actividad 1590 se presentan como apoyos parciales. Volumen queda fuera. El resultado sigue requiriendo problemas de perímetro y área de figuras compuestas. |

La muestra cotejó el SHA-256 de los libros abiertos con su manifiesto. También se verificó una correspondencia SEP fuera del caso matemático. La tabla de Vinculación Fase 3 en p. 27 vincula *Un día de fiesta en mi comunidad* y menciona pp. 198–211. El ejemplar de Proyectos Comunitarios de primero de la biblioteca inicia ese mismo proyecto en p. 252. DIRECT usa las páginas impresas de la edición identificada en el catálogo. Las páginas de una tabla de vinculación se conservan como evidencia de la relación.

El acceso de la aplicación habilita 2,034 vínculos. Conserva fuera del selector 53 propuestas pendientes, 95 brechas y los dos vínculos a Volumen observados en esta auditoría. Las etiquetas distinguen vinculación SEP y apoyos parciales. La presencia de un vínculo nunca acredita cobertura del PDA en la planeación.

## Integración y uso

- `MULTIPLAN_DIRECT_CATALOG=v6` habilita v6 solo en DIRECT y LAB. La búsqueda curricular y la metodología conservan sus solicitudes de IA. El servidor sustituye las tarjetas LTG después de la evaluación mediante una consulta autenticada. El docente puede elegir un recurso opcional por PDA desde el selector actual. Se muestran por separado proyectos, ejercicios, actividades, lecturas y referencias.
- Se vuelve a verificar cada par PDA–recurso elegido antes del envío. Se transmite una descripción acotada por unidad elegida. Las unidades no elegidas, las páginas, los hashes y el contenido completo de los libros quedan fuera de la solicitud de Gemini. Cuando el modelo cita la clave breve dentro de una tarea del PDA relacionado, MULTIPLAN inserta el título y las páginas impresas. Los recursos de consulta se mantienen como apoyos complementarios y omitir el recurso opcional no bloquea la entrega.
- El UUID conserva el catálogo elegido en la entrada. Los recibos nuevos archivan versión y huella. La trazabilidad del snapshot guarda las referencias usadas, tipo de relación, estado, SHA-256 del PDF y rango de archivo. Reanudar después de modificar el selector v5/v6 conserva el contexto original. Los snapshots previos se abren y descargan con su contenido.
- La comparación offline del cuerpo completo de autoría del escenario de matemáticas dio **11,862 bytes v5** con cero vínculos y **14,148 bytes v6** con cinco unidades elegidas. Diferencia de **2,286 bytes (19.3%)**. El cuerpo de las llamadas de búsqueda y metodología no cambia. Son bytes serializados, no tokens facturados. Una planeación sigue correspondiendo a un solo docente.

## Instalación controlada en LAB

1. Confirmar el SHA publicado de esta rama, la identidad LAB y el estado del servidor con Antigravity. Respaldar la configuración del selector, la versión del servidor y verificar el respaldo curricular existente. Registrar los conteos de v5 y una muestra de hashes de snapshots previos. Confirmar que v5 y el piloto DIRECT estén operativos.
2. Generar el instalador desde este checkout. El archivo destino debe ser nuevo. El script verifica el manifiesto antes de producir SQL. Confirmar tanto la huella de instalación como la de la revisión. El SQL de documentación es una plantilla, usar la salida completa del generador.

```powershell
node scripts/curricular/build-direct-catalog-v6.mjs '..\MULTIPLAN-DIRECT-CATALOG-V6-LAB.sql'
Get-FileHash -Algorithm SHA256 -LiteralPath '..\MULTIPLAN-DIRECT-CATALOG-V6-LAB.sql'
```

SHA-256 SQL `98d803bc1eb0ab93355962d7da07a89e31239b7a0b7a67b6a2d390cbe81871eb`. Revisión `395e0aa850a8808b859e7b9cd8ccd24b1c551a980c5369d73207b3ae179cf3d8`.

3. Desde la conexión PostgreSQL administrativa protegida ya validada con TLS `verify-full` para **LAB** ejecutar `psql -X -v ON_ERROR_STOP=1 -f ..\MULTIPLAN-DIRECT-CATALOG-V6-LAB.sql` con el perfil LAB establecido y sin poner secretos en argumentos. La transacción crea únicamente las cuatro tablas propias del catálogo y su RPC de lectura. Si existe una fila distinta para la misma revisión, aborta. Reaplicar el mismo archivo es idempotente. Confirmar 36 fuentes, 5,100 unidades, 2,184 filas de vínculos y 2,034 elegibles. Confirmar RLS, que `anon` no puede ejecutar el RPC, y los conteos previos de v5. El candidato no requiere desplegar Edge Functions.
4. Integrar el nuevo servidor cuando Antigravity coordine la sustitución de la instancia LAB. Usar el lanzador habitual con `MULTIPLAN_DIRECT_CATALOG=v6` en el proceso. Verificar que Auth apunta a LAB y que `/health` muestra `directCatalog=v6-0fcac0b` antes de la aceptación. Con dos docentes de LAB, comprobar selección del recurso y su tipo, los seis grados, brecha de segundo, exclusión de propuestas, historial, reutilización de UUID, Word y lectura cruzada rechazada. Registrar las tres llamadas ordinarias y su costo por etapa. Hacer el ensayo comparable v5/v6 con los límites del piloto.

## Reversión

Configurar `MULTIPLAN_DIRECT_CATALOG=v5` para las nuevas ejecuciones y reiniciar de forma coordinada solo LAB. Conservar las tablas v6, el runtime compatible y los recibos para los intentos ya vinculados a v6. Verificar un intento en curso y un snapshot completo tras cambiar el selector. Si más adelante se retira el RPC, hacerlo después de verificar que ningún intento lo necesita. La reversión no requiere borrar recursos, checkpoints, intentos ni snapshots.
