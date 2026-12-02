# Aplicabilidad WORKED: F4-ENS-3-026 y F5-ENS-6-008

STATUS: FIXED (contrato local de aplicabilidad; pendiente confirmar en un run del provider real).

## Estado inicial

HEAD: `9754e67c0ff7b987cd5ecd9b7f74db32cf1c0dae`.
`git status -sb`: únicamente el ZIP no rastreado `plan-project-blueprint-v1-shadow.zip`.
`git diff --check`: limpio. No se abrió ni modificó el ZIP.

## Causa y mecanismo exacto

1. `critical-audit.mjs`, `SESSION_CRITICAL_AUDIT_INSTRUCTION`, contenía ejemplos WORKED de explicar+proponer un acuerdo e indagar+compartir importancia. La condición se expresaba narrativamente como «Para explicar+proponer» y «Para indagar+compartir importancia»; no existía un selector de aplicabilidad que condicionara esos ejemplos por claim.
2. `session-provider-split-critical.mjs`, `FOCUS_INSTRUCTIONS.WORKED`, repetía ambos patrones; `createSplitCriticalReview` / `callGroup` los enviaba en TODAS las llamadas WORKED. Esta ruta usa su propia instrucción, no `request.instruction`; cambiar sólo el prompt combinado no corregía el split.
3. `critical-audit.mjs`, `buildCriticalClaimsInput`, transportaba el PDA oficial y la acción local, pero no requisitos aplicables. `criticalAuditResponseShape` permite texto libre en `component_checks.component`.
4. `validWorked` y `criticalClaimsGate` validan binding, cobertura de claims, estados y citas locales. Aceptan un dictamen FAIL con un componente no satisfecho sin determinar si ese componente procede del PDA. `worked-critical-repair.mjs`, `workedCriticalTarget`, convierte luego esos componentes en targets de reparación. No se modificaron estas funciones.

Esto demuestra la exposición universal de ejemplos y la propagación de un requisito falso reportado hasta el gate. La atribución de la elección semántica concreta del run original al modelo es una inferencia: no se ejecutó ni recuperó ese run durante este trabajo.

No es una lista fija ni una regex que active esos falsos requisitos para estos PDA:

- `session-graph-v1/authoring.mjs`, `workedSemanticMissing`: indagación con `/\bindag/`; explicación con `/\bexplic/`; propuesta con `/\bpropon/`; compartir con `/\b(compart|socializ|comunic)/`, sobre el PDA oficial normalizado.
- `session-provider.mjs`, `workedRequirements`, también selecciona señales desde el texto oficial. Usa alias de prompt como `PROPOSE_LOCAL_ACTION`, frente al ID local `PROPONE_LOCAL_ACTION`.
- F4 oficial no activa compartir; F5 oficial no activa proponer. `SOCIALIZA_RESULTS` no tiene una definición de requisito en SessionGraph/pipeline. Tampoco hay una condición determinista argumenta→propone en estas rutas.

## Representación y cambio mínimo

Antes de integrar el cambio se comprobó la ausencia de una taxonomía exhaustiva de componentes WORKED en estas rutas. `ARGUMENTA` existe como acción cognitiva del catálogo Blueprint, pero no como requisito local WORKED equivalente con su contrato. No se encontraron IDs locales específicos para ejemplificar, desarrollo social, salud/bienestar ni identificación local condicional.

Por eso no se agregaron IDs curriculares. `worked-applicability.mjs`, `workedApplicability`, conserva las oraciones oficiales literalmente en `official_components`, incluidas todas sus conjunciones y condiciones. No pretende resolverlas mediante palabras clave ni determinar automáticamente cuándo se cumple «Si es el caso».

`engine_requirements` reutiliza los IDs que devuelve la regla existente `workedSemanticMissing(official, '')`; para indagación incluye también el ID existente `INDAGA_OFFICIAL_SCOPE`, cuya comprobación local necesita una fuente no vacía. No se cambia la regla existente ni su evaluación de acciones.

`buildCriticalClaimsInput` agrega este contrato al claim y, por tanto, al hash del audit. Ambos prompts críticos usan la misma instrucción de autoridad: PDA oficial completo → fragmentos oficiales deterministas → reglas locales existentes. Los ejemplos no pueden crear componentes. Se eliminaron los dos ejemplos generales de los prompts WORKED críticos.

## Requisitos conservados

F4: indagación en fuentes sobre pueblos originarios anteriores a la primera invasión europea; procesamiento o contraste y registro trazable según las reglas existentes; correspondencia temática; identificación de pueblos del territorio de la entidad cuando corresponde. No socialización obligatoria.

F5: argumentar por qué la megadiversidad mexicana pertenece al patrimonio biocultural; vínculo con desarrollo social, salud y bienestar; ejemplificar elementos reconocidos mundialmente. No propuesta ni acuerdo obligatorio.

## Pruebas y alcance de la evidencia

Se usaron los textos oficiales completos exactos en `tests/worked-applicability.test.mjs`.

Antes de integrar: dos pruebas fallaron por ausencia del contrato `applicability`; las reglas locales excluyeron correctamente comunicación para F4. Dos auditorías inyectadas con los falsos componentes reportados reprodujeron el bloqueo del gate. Esto no fue una reproducción con un modelo remoto.

Después:

- Dirigidas: 28/28.
- SessionGraph/pipeline: `node --test shadow/session-graph-v1/tests/*.test.mjs shadow/pipeline-v1/tests/*.test.mjs`: 273/273, incluidas regresiones LTG.
- `npm.cmd test`: PASS.
- `npm.cmd run test:routes`: PASS, nueve suites hijas.
- `npm.cmd run check:v0124`: PASS.
- `git diff --check`: PASS.

Las pruebas de indagación insuficiente ejercitan el preflight real. Las pruebas semánticas de argumentación, vínculos, ejemplos e identificación local ejercitan el gate con dictámenes explícitos de prueba; no son un clasificador curricular ni certifican el juicio futuro del provider. El transporte split se prueba capturando el request con fetch simulado. No se ejecutó un run real de generación/review.

El gate conserva su validación previa: cualquier FAIL auténtico bloquea; auditoría ausente, binding incorrecto o cita inventada no permiten aprobación. También conserva su límite previo: no valida determinísticamente la procedencia semántica de cada nombre libre devuelto por el reviewer. El fix acota la selección en el contrato del reviewer, sin convertir un FAIL en PASS ni filtrar resultados desfavorables.

CRITICAL_GATE_WEAKENED: NO.
AUTHENTIC_REQUIREMENTS_PRESERVED: YES (PDA completo y reglas locales conservados).
LTG_REGRESSION: NONE en las pruebas ejecutadas.

NEXT_STEP: confirmar con un run real local que ambos reviews evalúan los componentes oficiales y no vuelven a exigir socialización/acuerdos. No hay commit, push ni deploy; no se modificaron Blueprint, Composition, LTG, SGD-013/014/017 ni DOCX. Las pruebas obligatorias npm incluyen sus pruebas DOCX existentes, sin editar ese subsistema.
