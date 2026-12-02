# Stage 7: contexto curricular canónico independiente en shadow

## Estado inicial y comparación de sólo lectura

Rama: consolidation-single-app-r1. HEAD: b3c6889
(`fix(session): scope WORKED requirements and retry transient provider failures`).
Se conservaron los 23 archivos tracked modificados y los archivos untracked
acumulados. No checkout, fetch, pull, merge, reset, commit ni push.

PR #9 consultado mediante GET a la API pública de GitHub, sin credenciales:
https://github.com/dsgta03-stack/planeador-multigrado-ia/pull/9

- Estado OPEN/DRAFT; head 575da64c42da4bdc058979a11f73329e0d75ffbf.
- Base 9754e67c0ff7b987cd5ecd9b7f74db32cf1c0dae; local conserva el commit posterior
  b3c6889 y el trabajo no integrado. No se aplicó ningún archivo remoto.
- 12 archivos añadidos: recovery-v1/decision, authenticated-adapter,
  canonical-revalidation, lab-bundle-reader, documentación y tests.
- Sus lectores/revalidadores son shadow/read-only y bloquean con
  CANONICAL_CONTEXT_NOT_PERSISTED si no hay un registro independiente original.
  No implementan persistencia canónica ni publican READY_FOR_TEACHER.
- Nuestro withStageRecovery ya escribe fuentes completas y reservas del intento,
  reutiliza IDs durables y ejecuta los gates reales. attempts.sources del SQL es
  inmutable, pero no sustituye una fuente canónica independiente del intento.
- Se completa esa carencia en los módulos existentes, sin copiar otro adaptador
  Auth ni el motor de decisiones del PR. Los JSON de comparación están en
  artifacts/stage7-pr9-{readonly,files-readonly}.json.

## Implementación local ejecutable

`openCanonicalRecoveryContext` vive en local-review-checkpoint.mjs. Reutiliza
exactamente el contrato async store.exclusive/io.read/io.write/io.guard del
almacén local atómico existente, sin un segundo pipeline o un nuevo evaluador.
El registro independiente por propietario/run contiene:

- context_version CANONICAL_RECOVERY_CONTEXT_V1;
- context_id determinista = SHA-256 certificado de {owner,run_id};
- owner y run_id obtenidos por el servidor confiable, no del body del navegador;
- versions y localReviewCodeVersion;
- sources completas constraints/curriculum/methodology, fuentes/IDs/textos intactos;
- sources_hash y source_bindings existentes de los artefactos.

Se usan canonical(), hash(), assertContract(), constraintsHash(), snapshotHash()
y sourceBinding() existentes. SHA-256 no crea una autoridad curricular nueva:
comprueba integridad e igualdad respecto del registro inicial confiable.
La normalización ordena claves JSON; no resume ni reformula textos oficiales,
no reconstruye snapshots, no crea PDA, no cambia IDs/timestamps originales.

Una inicialización nueva exige initialize===true y las tres fuentes completas
válidas. Se espera a que io.write confirme persistencia y se relee lo escrito
antes de continuar. Duplicar el mismo registro no escribe de nuevo; si cambia
contenido, propietario, run o versión se rechaza. Un fallo/acuse perdido impide
enviar al proveedor; al reintentar se lee el registro confirmado, no se reescribe.

El filesystem usa el almacén ya existente: lock exclusivo, fsync y publicación
atómica create-only de state-00000001.json. Las pruebas sólo usan fuentes
sintéticas y directorios temporales. No se escriben ni modifican artefactos
históricos. Los permisos del sistema de archivos deben protegerse en despliegue;
esto no aporta cifrado ni reemplaza una autorización remota por propietario.

## Conexión con runShadowPipeline

Sólo se activa con options.stageRecovery.labOnly y canonicalContext explícito:

```js
// owner/run_id deben proceder de la validación Auth/propiedad ya existente.
stageRecovery: {
  labOnly: true, owner: verified.owner, run_id: verified.run_id,
  attempt_id, versions, store: attemptStore, protocol,
  canonicalContext: { store: independentContextStore, initialize: true }
}
```

Al reanudar, se omite initialize y puede omitirse sources. Se exige el registro
independiente ya confirmado; nunca se usa attempt.sources, un hash aislado,
input_json incompleto ni un fixture como sustituto. El checkpoint incorpora
canonical_context_hash y sus fuentes deben coincidir. El almacén canónico y el
del intento deben ser distintos; se rechaza incluso la misma ruta local abierta
mediante dos instancias de almacén.

La ruta continúa por withStageRecovery/runShadowPipeline y los drivers actuales.
PENDING/UNKNOWN conservan los IDs existentes y sólo consultan resultados: no
se reenvía una operación ambigua. Al restaurar resultados se ejecutan nuevamente
las validaciones existentes de Composition, Blueprint, SessionGraph, SGS y
criticalClaimsGate antes de publicar. No se aceptan gates mock en lugar de esos
validadores; sólo las respuestas semánticas y proveedores son simulados.

Sin canonicalContext, la rama anterior no cambia. Sin stageRecovery, tampoco
se ejecuta este código. No hay nuevas rutas HTTP ni flags de UI, activación
remota, nuevas tablas, migraciones o cambios de permisos/secrets. La recuperación
continúa desactivada por defecto; WORKED V2 no se activa.

## Pruebas y evidencias

38/38 pruebas dirigidas en tests/stage-checkpoint-recovery.test.mjs; incluye
9 casos nuevos que reutilizan el escenario de pipeline y sus validadores.

- Una escritura, relectura exacta, reordenación de claves idempotente.
- Otro propietario/run/versión rechazados; texto curricular alterado con hash
  interno recalculado también se rechaza por inmutabilidad.
- Hash de snapshot/registro corrupto y fuentes ausentes: fallo cerrado.
- Fuentes completas restauradas desde un almacén local independiente; segunda
  ejecución terminada con cero llamadas adicionales al proveedor.
- Fallo antes de COMMIT y pérdida de respuesta después de COMMIT: cero llamadas
  durante el fallo, sin segunda escritura tras confirmación ambigua.
- PENDING y UNKNOWN: request_id original, cero reenvíos.
- No se rellenan fuentes canónicas ausentes desde el checkpoint existente.
- Contexto y checkpoint no pueden compartir el mismo directorio.
- Snapshot semántico adulterado con digests recalculados: el gate real rechaza,
  sin proveedores adicionales ni publicación de resultado ficticio.

Logs: artifacts/stage7-canonical-context-tests.log y
artifacts/stage7-canonical-context-regressions.log. npm test/check:v0124 y
comprobaciones de sintaxis se registran con el mismo prefijo. Los tests usan
juicios semánticos sintéticos; no certifican calidad pedagógica auténtica.
Resultado final de regresiones: 682 PASS, 2 omitidas, cero fallos. npm test,
check:v0124, sintaxis y git diff --check PASS. La comparación con el manifiesto
anterior identifica únicamente stage-recovery.mjs y local-review-checkpoint.mjs
como módulos de runtime modificados en esta tarea; los demás se conservaron.

## Límites y decisión

GO para continuar la integración shadow/local con estos contratos. NO-GO para
activar recuperación en producción o afirmar persistencia canónica real en
Supabase. No se hicieron llamadas a Gemini/Supabase ni reinicios de servidores.

Pendiente: adaptar un almacenamiento independiente remoto con identidad Auth
verificada, autorización por propietario y publicación create-once/COMMIT real.
La tabla attempts actual y EVIDENCE_READ no se reinterpretan como tal almacén.
El futuro trusted reader del PR #9 podrá combinar el registro original aquí
definido con attempt_sources/bindings/versions autorizados en una vista coherente;
todavía no está conectado ni se inventó un endpoint remoto para escribirlo.

Los checkpoints antiguos no reciben fuentes ni hashes nuevos automáticamente.
Al incorporar código/opciones de contexto cambia localReviewCodeVersion y el
binding esperado: se rechaza reutilizar versiones antiguas sin un procedimiento
de compatibilidad explícito, no se regeneran ni alteran sus artefactos.
Un administrador con escritura arbitraria sobre disco no se vuelve confiable
por un SHA-256; la frontera de confianza del servidor/almacenamiento sigue siendo
obligatoria. El owner usado en tests es sintético, no prueba de JWT real.

Archivos funcionales modificados: local-review-checkpoint.mjs, stage-recovery.mjs
y tests/stage-checkpoint-recovery.test.mjs. El resto es documentación/evidencia.
