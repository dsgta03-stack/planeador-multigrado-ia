# Stage 7: cierre experimental LOCAL_E2E_READY

## Resultado y alcance

Se conectó el scope privado real de SQL al coordinador existente y a
runShadowPipeline. Clasificación: **LOCAL_E2E_READY**, no LAB_READY.
El servidor actual y las banderas reales siguen intactos. No existe una ruta
HTTP productiva que importe o habilite esta integración.

El ZIP de worker canónico previamente aprobado sigue idéntico; esta entrega
es un paquete de integración de servidor Node para revisión y replay local,
NO un reemplazo del worker v18 ni un ZIP de despliegue Edge automático.

## Enlace implementado

scripts/stage7-private-transport.mjs añade:

- createV18PrivateScopeFactory: usa asWorker del código v18 adaptado, su
  postgres@3.4.3, client.begin, SET LOCAL ROLE y claims verificados. Verifica
  login/capacidades restringidas y ejecuta sólo RPC existentes de lectura,
  acquire/renew/release y append_stage_state. Reutiliza el store existente.
- La respuesta de postgres se extrae de la columna JSON json_build_object;
  no se reconstruyen documentos desde hashes o metadatos HTTP.
- createAuthenticatedPrivateLabResumer: conecta verifyTeacher real de v18 y
  el lookup de plan_runs con el mismo JWT/RLS a la frontera existente y después
  al coordinador. Disabled por defecto antes de leer configuración.
- createLabReservedResultReader: sólo EVIDENCE_READ/result, un ID ya reservado,
  destino LAB fijo, sin GENERATE/REPAIR/REVIEW ni retries. Credencial compartida
  sólo del servidor; la propiedad procede del bundle privado/Auth, no del ID o
  de esa credencial. Sin canal configurado o evidencia verificable => BLOCKED.

El coordinador y los validadores existentes no se duplicaron. Las fuentes
provienen del contexto canónico completo, sus versiones y hashes se verifican;
antes de continuar se adquiere el lease y se compara la revisión esperada.
Las reconciliaciones esperan COMMIT antes de consumir el resultado. Los gates
actuales son los únicos que permiten READY_FOR_TEACHER.

## Ejecución local real

PostgreSQL 17.12 previamente desechable: 127.0.0.1:55443,
base multiplan_recovery_test_lab_audit_20261124. Sin instalar SQL nuevo,
modificar grants, roles ni RLS. Certificado temporal localhost/SAN 127.0.0.1,
confiado explícitamente como CA sólo por el cliente de prueba;
rejectUnauthorized=true durante toda la conexión. No se incluyó la clave en
el paquete. La conexión usa el login restringido stage7_lab_context_worker,
no postgres. El adaptador definitivo fija multiplan_stage7_lab_login.

La inspección pg_stat_ssl se hace al inicio de BEGIN, antes de SET LOCAL ROLE:
el ejecutor restringido no ve la fila de sesión de su login en esa vista.
No se amplían permisos para hacerla visible. Esa inspección sólo pertenece al
fixture, no añade consultas al transporte de LAB.

### Caso positivo representativo

- Primer proceso PID 22148: contexto, Composition, Blueprint, authoring, SGS,
  WORKED y resultado METHODOLOGY confirmados en PostgreSQL.
- Sale deliberadamente con código 75 después del COMMIT del resultado. Su salida
  se confirma antes de continuar. Se espera vencimiento del lease de prueba.
- Segundo proceso PID 24108: lee contexto/bundle completos por el puente SQL
  privado con TLS real y reutiliza la respuesta persistida de METHODOLOGY.
- Tercer proceso PID 1000 compite y queda BLOCKED sin nuevos envíos.
- El segundo ejecuta solamente FUNCTIONAL, vuelve a pasar los gates actuales
  de sesión y crítico, y publica READY_FOR_TEACHER en el checkpoint.

Contadores antes/después:

| Operación simulada | Antes | Después |
|---|---:|---:|
| Composition | 1 | 1 |
| Blueprint (driver de etapa) | 1 | 1 |
| Session Authoring | 1 | 1 |
| SGS | 1 | 1 |
| WORKED | 1 | 1 |
| METHODOLOGY | 1 | 1 |
| FUNCTIONAL | 0 | 1 |

Mismo ID METHODOLOGY:
sessiongraph-review-methodology-fa1d15b9-8e14-43e6-8f57-a177b308ae21.
Grafo final SHA-256:
13c08c0a662bf540eeebfe234cb6124d1fb91773d317bdb3a586b36d1a60612c.

### Contrato curricular y control negativo

Los PDA seleccionados son de quinto/sexto; participan grados 1 a 6. Textos e
IDs se comparan exactamente con fixtures/official-corpus.json, exportación
oficial local con procedencia documentada. No se certifica de nuevo el corpus
contra una consulta remota ni se asignan PDA ajenos a los primeros grados.

El test comprueba operaciones planificadas, student_steps, conexión entre
actividades, referencias a insumos previos, artefactos previstos, estados del
proyecto y cierre terminal. Ejecuta los compiladores y gates reales.
**No demuestra por sí solo calidad pedagógica auténtica**: propuestas y juicios
semánticos son fixtures explícitamente sintéticos, no productos de alumnos ni
aprobación docente. No se fabrica evidencia histórica.

El segundo escenario cambia una fila del resultado semántico simulado a FAIL.
El mismo puente TLS restaura el resultado; el pipeline devuelve BLOCKED con
PIPELINE_NOT_READY, nunca READY. FUNCTIONAL se ejecuta como familia pendiente
porque el reviewer actual completa las familias antes del gate agregado;
no es una repetición de METHODOLOGY/WORKED y no se cambió esa política.

## Pruebas y fallos corregidos

- 31 dirigidas: PASS, 0 FAIL, 0 SKIP. Incluyen HTTP 200 bloqueado, metadata-only,
  PENDING/UNKNOWN, revisión/fencing/identidad/versiones, autenticación, scopes,
  formato real del JSON postgres y lector durable estrictamente de lectura.
- Integración real: 2 escenarios PASS; el runner cuenta 3 PASS con el contenedor
  y 3 SKIP por suites importadas no habilitadas. No se adjudican a PASS.
- Sintaxis y git diff --check: PASS. No se repitieron las 683 regresiones.
- Los fallos preliminares se conservan separados: consulta pg_stat_ssl después
  del cambio de rol, forma real json_build_object, expectativa incorrecta de
  cero FUNCTIONAL en el caso FAIL y un typo del test pda_mobilizations frente al
  campo real pda_mobilization. No se relajó ningún gate para resolverlos.

Evidencia definitiva: artifacts/stage7-local-e2e-certified-final.log,
stage7-local-e2e-directed.log y stage7-local-e2e-evidence.json. Las ejecuciones
preliminares no forman parte del paquete aprobado como resultados PASS.

## Procedimiento exacto para aceptación LAB

1. Resolver SU-567484. Autorizar e instalar por separado el SQL canónico aprobado
   (SHA-256 ed09a1809cc6ec6e71e4668d9951daa70aa19b52475edb7169d16aea68c4a829).
   Comprobar catálogo, propietario y permisos con el checklist ya preparado.
2. Verificar SHA del paquete de integración y cada archivo del manifiesto.
   Preparar un backend de prueba privado Node compatible; no ejecutar este
   paquete como Edge Function ni sustituir v18. Reproducir Node/versiones exactas
   y mantener fuentes de la misma versión que los checkpoints. No adaptar hashes
   históricos para forzar compatibilidad.
3. Revisar las dependencias externas declaradas: PostgreSQL local/driver para
   replay y dependencias npm de package.json. El paquete conserva rutas del
   checkout; no contiene binarios PostgreSQL, node_modules generales ni secretos.
4. Instanciar createAuthenticatedPrivateLabResumer con enabled=false,
   primitivas v18 auditadas, env privado LAB, drivers y protocolo existentes.
   El factory sólo acepta credenciales de servidor. No exponer openPrivateScope
   ni SQL arbitrario por HTTP. No activar recuperación productiva.
5. Con autorización independiente, desplegar sólo el worker canónico bloqueado y
   verificar su empaquetado completo/JWT, sin reemplazar v18. Ejecutar el checklist
   A/B de docs/stage7-canonical-worker-lab-acceptance.md antes de continuar.
6. Autorizar una ventana de prueba backend privada con cuentas ficticias A/B,
   run/attempt propios y originales completos. Usar Supabase Auth real y consulta
   RLS con el mismo JWT; no usar dueño declarado por el cliente o service_role.
7. Abrir scope con asWorker de LAB, TLS CA/hostname real verificado y login
   restringido. No cambiar permisos, sslmode o CA para ignorar un error.
8. Reproducir exclusivamente con proveedores simulados los dos escenarios de
   este test y los negativos Auth/RLS, hashes/versiones, revisión cero,
   PENDING/UNKNOWN y metadata-only del checklist. Guardar sólo hashes, estados,
   IDs de prueba y contadores, nunca JWT, respuestas privadas o connection strings.
9. Para resultados ya en checkpoint, usar el documento íntegro verificado.
   Para resultados sólo existentes en el gateway durable, configurar únicamente
   MULTIPLAN_STAGE7_EVIDENCE_TOKEN y MULTIPLAN_STAGE7_EVIDENCE_IDENTITY del LAB
   en servidor. El lector fija plan-project-blueprint-v1-shadow DEL LAB; no hay
   fallback a producción. Su existencia/permisos deben confirmarse. Si no existe,
   o no devuelve input_hash verificable, ese intento permanece BLOCKED.
10. Releer checkpoint y reservas desde otra instancia, comprobar COMMIT, lease,
    fencing y cero duplicaciones. Reejecutar gates; NOT_EVALUABLE/FAIL no pasan.
11. Cerrar las banderas y el backend privado de prueba; comprobar bloqueos y
    huella de v18 intacta. No eliminar fixtures sin autorización separada.

## Únicos requisitos restantes para LAB_READY

- SQL canónico instalado con autorización y catálogo/permisos reales comprobados.
- Backend privado de prueba configurado con el puente preparado y confianza TLS
  real, sin credenciales en navegador ni permisos administrativos.
- Prueba A/B real y evidencia de integridad de las funciones desplegadas.
- Evidencia durable accesible y vinculada al ID para cada intento a reanudar.
  El lector externo sólo acepta resultados con input_hash verificable; no
  inventa versiones/modelo remotos que el proveedor no atestigüe. Sin evidencia,
  UNKNOWN continúa bloqueado y ese intento no recibe LAB_READY.
- Ejecución del procedimiento de aceptación bajo autorización separada.

Nada de lo anterior se ha ejecutado remotamente en esta tarea. Smoke autenticado
cloud PASS es evidencia externa del usuario; no reemplaza estas verificaciones.
