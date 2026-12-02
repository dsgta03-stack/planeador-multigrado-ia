# Recuperación local de SESSION_CRITICAL_REVIEW — fase 1

Estado: opción de prueba local, sin ruta HTTP y sin persistencia nueva en Supabase.
No recupera retroactivamente la ejecución histórica 2108f54d. No activa WORKED V2.

## Ruta implementada

`runShadowPipeline` conserva su flujo habitual cuando no recibe
`options.localReviewRecovery`. Con esa opción exige el driver split existente con
contrato `LOCAL_REVIEW_RECOVERY_V1` y un almacén local exclusivo. No hay otro pipeline.

Antes de la revisión crítica guarda fuentes completas recibidas del caller,
Composition, metadatos de su proveedor disponibles, envelope Blueprint aprobado,
aprobación, propuesta normalizada, grafo compilado exacto, revisión/reparaciones,
respuesta SGS completa y metadatos/request_id SGS. Los inputs se conservan sin
reconstruirlos desde logs ni hashes. La procedencia curricular externa sigue siendo
responsabilidad de la adquisición autorizada existente: este almacén no verifica
un corpus remoto ni certifica un fixture como fuente curricular auténtica.

Cada familia crítica guarda su request_id **antes del envío**, input_hash y versión:

- `PENDING`: envío no confirmado, podría haber sido recibido; nunca reenviar REVIEW.
- `ACCEPTED`: se recibió 202 con el mismo ID; sigue sin conocerse el resultado final.
- `FAILED`: respuesta HTTP/durable definitiva de error; conserva códigos numéricos.
- `COMPLETED`: respuesta estructurada disponible, con hash y provider/request_id.
  No significa PASS curricular: también puede contener hallazgos FAIL.

Una reanudación restaura el mismo grafo y SGS; no llama a Composition, Blueprint,
Authoring ni SGS. Reutiliza familias completas y consulta **sólo EVIDENCE_READ/result**
para IDs pendientes/aceptados. Un PENDING sin resultado queda indisponible, aunque
el remoto nunca lo hubiese recibido: no hay garantía inventada de idempotencia.

Un FAILED no se reintenta por defecto. El caller local debe proporcionar
`retryFailedFamilies:true` y el estado debe tener provider_status 429/500/502/503/504.
Entonces se permite una nueva revisión de esa familia, con ID nuevo e historial
del anterior. No es recuperación del error durable ni un retry automático global.
Un 400, resultado incompleto o rechazo curricular no dispara una nueva revisión.

Al completar las familias se ejecutan los mismos `sessionGraphGate`,
`criticalClaimsGate`, aprobaciones y proyección. La reanudación no invoca REPAIR
automáticamente si estos gates rechazan el contenido.

## Uso contractual local (no es una instrucción de generación real)

```js
const store = createLocalReviewCheckpoint(directory);
// Primera ejecución SIMULADA: los drivers son los existentes con fetch simulado.
const first = await runShadowPipeline({ sources, drivers, options: {
  graphId, maxSessionRepairs: 0,
  localReviewRecovery: { store, owner, project_id }
}});
// Después de una interrupción, conservar estos bindings fuera del checkpoint.
const expected = {
  graph_hash: hash(first.session_graph),
  blueprint_hash: hash(first.blueprint),
  composition_id: first.project_composition.composition_id
};
const resumed = await runShadowPipeline({ sources, drivers, options: {
  localReviewRecovery: {
    store: createLocalReviewCheckpoint(directory), owner, project_id,
    resume: true, expected,
    retryFailedFamilies: true // sólo cuando se autoriza repetir un error definitivo transitorio
  }
}});
```

El servidor/runtime certificado no recibe esta opción. No se añadió bandera de
entorno, endpoint de reanudación, cola ni otro evaluador. Un driver monolítico no
compatible se rechaza antes de ejecutar etapas.

## Integridad y exclusión

- Digest del estado completo, hashes de artefactos/respuestas, bindings esperados
  independientes del checkpoint, fuentes completas idénticas, propietario y proyecto.
- Aprobación y fuente Blueprint, validación compilada y binding SGS con funciones existentes.
- Digest de bytes de módulos y schemas locales relevantes y versión Node. Incluye
  prompts aunque sus etiquetas de versión no cambien. Código distinto exige rechazo.
- `resume.lock` creado con `wx` protege toda la operación, también entre procesos
  locales que usan la misma ruta. No se roba un lock abandonado automáticamente.
- Estados `state-00000001.json`, etc., inmutables. Escritura temporal exclusiva,
  fsync del archivo y publicación atómica create-only mediante hard link. Nunca
  se sobrescribe un estado previo. Un temporal incompleto no se lee como checkpoint.
- Se rechaza un checkpoint finalizado y no se sustituyen automáticamente versiones
  corruptas por estados antiguos, evitando reenvíos ambiguos.

## Pruebas y límites

`node --test shadow/pipeline-v1/tests/local-review-recovery.test.mjs`

Los checkpoints de prueba se conservan en directorios nuevos
`$env:TEMP\multiplan-local-recovery-*`. Son **sintéticos**, sin artefactos históricos
ni credenciales; los compiladores y gates reales se ejecutan. Las respuestas
semánticas simuladas sólo prueban contratos/transiciones, no calidad pedagógica.

Contadores del caso WORKED completado / METHODOLOGY durable 503:

| Operación | Primera ejecución | Reanudación |
| --- | ---: | ---: |
| Composition | 1 | 0 |
| Blueprint | 1 | 0 |
| Authoring | 1 | 0 |
| SGS | 1 | 0 |
| WORKED | 1 | 0 |
| METHODOLOGY | 1 | 1 (nueva operación explícita) |
| FUNCTIONAL | 0 | 1 |

Se evitan cinco invocaciones de etapas/revisiones ya completadas. Los drivers
simulados anteriores a la crítica no miden el número de peticiones internas que
habría hecho cada etapa a Gemini. Si ya existe resultado durable de METHODOLOGY,
la reanudación hace cero REVIEW de METHODOLOGY: sólo lectura por el mismo ID.

No hay ACL remota ni identidad autenticada en esta fase: owner/project_id son
assertions de un caller local confiable. Un checksum no es firma ni autenticación.
Los permisos POSIX solicitados no garantizan ACL privadas en Windows; los archivos
reales requerirían una ubicación protegida y política de retención. El hard link
requiere soporte del filesystem. Se probó publicación atómica, no resistencia
certificada a pérdida eléctrica. Un lock/temporal de una caída requiere inspección
local antes de retirarlo; no se implementa limpieza destructiva automática.

GO para implementar fase 2 con persistencia durable y acceso autorizado por
propietario/proyecto, control de versión y exclusión condicional del lado servidor.
NO-GO para anunciar recuperación de producción o activar una ruta HTTP ahora.
