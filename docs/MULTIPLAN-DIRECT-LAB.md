# MULTIPLAN · Generación directa experimental en LAB

Candidato `codex/multiplan-direct-lab` sobre `9c7e6e83c779303952975fb62e6d2ed49d4812fd`. La opción queda apagada por defecto. Solo admite el perfil persistente de LAB en `uttzuegoegquowakyfoh` y el arranque local en 127.0.0.1:62047. No requiere migrar datos, desplegar funciones ni abrir ventanas.

## Contrato y evidencia

- [Prompt íntegro y esquema JSON](../lib/consolidation-r1/direct-plan.mjs) en `directSystem` y `directSchema`. La adaptación de D pide título, propósito, producto, valoración, sesiones e instrumento. Cada sesión contiene momento, meta, inicio, rotaciones, tareas por grado, colaboración, apoyos, libros, cierre y avance. El tiempo autónomo simultáneo no se suma dos veces. Los identificadores breves P1, L1A1, etc. se resuelven exclusivamente contra la selección oficial. El texto generado no suministra páginas oficiales. El código comprueba referencias y cobertura declarada, sin certificar el juicio pedagógico.
- [Ruta directa](../lib/consolidation-r1/direct-route.mjs). Usa la inicialización y autorización existentes. Una solicitud integral ordinaria por UUID al transporte firmado Shadow mediante GENERATE y el contrato de transporte R2. Sin ejecutar Blueprint, worker de sesiones ni revisiones semánticas automáticas. Shadow conserva su manejo de sobrecarga. Las consultas de evidencia no generan texto. El evaluador curricular, la recomendación metodológica y otras acciones auxiliares pueden tener costo separado.
- El servidor exige autoría y pertenencia de la ejecución, compara la entrada persistida y la huella de las fuentes, recupera `result` o `received` y valida el contrato antes de guardar. Para mostrar éxito exige releer el snapshot del propietario y comparar SHA-256. Si solo existe el recibo de inicio, conserva la incertidumbre y no vuelve a generar. Si el resultado es incompleto queda para ajuste. Los avisos de diferenciación o rotación se muestran al docente. No se reconstruyen frases, evidencias ni actividades inexistentes.
- Catálogo LAB comprobado en lectura durante la preparación, con 1,333 PDA, 1,333 metadatos, 427 proyectos LTG, 1,418 vínculos y 2,364 actividades. Se reutiliza la consulta autenticada de la aplicación. El contexto de IA solo incorpora los libros elegidos.
- Regresión offline con Node 24.19.0. Pasaron 48 pruebas dirigidas, `npm test` (incluye 37 pruebas de contratos) y `npm run check:v0124`. [Históricas](../tests/direct-historical.test.mjs) reproduce B/C/D desde los archivos privados originales, verifica huellas de entrada y prompt, adapta Markdown solo en la prueba y exporta Word. D conserva las cinco sumas de 50 minutos y la pauta de los seis grados. Los 7,345 tokens y 18.47 s son históricos. [Integración](../tests/direct-lab.test.mjs) utiliza el servidor local y el handler de Shadow con proveedor, Auth, Storage y base de datos simulados. Cubre pérdida de confirmación, reinicio del servidor con el almacén simulado conservado, aislamiento, concurrencia, referencias, historial, presentación y DOCX con CRC. La respuesta JSON real, la persistencia remota y el costo nuevo siguen pendientes.

## Entrega a Antigravity

1. Coordinar la incorporación con quien controla el checkout integrado. Usar únicamente el directorio que ya reconoce el lanzador protegido, con el servidor sin solicitudes activas. Detenerse si cambió la base, hay cambios ajenos o el perfil persistente dejó de estar autorizado. No copiar secretos ni omitir las verificaciones del lanzador. Ejecutar el avance de rama solo al autorizar la integración.

```powershell
Set-Location -LiteralPath (Join-Path $env:USERPROFILE '.codex\worktrees\multiplan-integrated-r5\multiplan-consolidation-r1-test')
if ((git branch --show-current) -ne 'codex/multiplan-integrated-r5-20261212' -or (git status --porcelain) -or (git rev-parse HEAD) -ne '9c7e6e83c779303952975fb62e6d2ed49d4812fd') { throw 'Revisar base antes de integrar' }
git merge --ff-only codex/multiplan-direct-lab
if ($LASTEXITCODE) { throw 'Integración detenida' }
```

2. Si ya hay una instancia gestionada y se confirmó que está inactiva, usar primero el mismo lanzador con `-Stop`. El arranque normal puede reutilizar una instancia anterior. Activar para este proceso y verificar antes de generar.

```powershell
$start = '.\scripts\stage7-r5\Start-Multiplan-LAB.ps1'
$env:MULTIPLAN_DIRECT_LAB_ENABLED='1'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $start -NoBrowser
if ($LASTEXITCODE) { throw 'Arranque detenido' }
$h = Invoke-RestMethod 'http://127.0.0.1:62047/health'
if ($h.directGeneration -ne 'MULTIPLAN_DIRECT_LAB_V1' -or $h.r5PersistentLabMode -ne $true -or $h.r5CodeVersion -ne 'e4162879aef0d730d7128681053a12513226fc23c030579e1615eca4fd7a458c') { throw 'Detener antes de generar' }
```

3. Solo Antigravity realiza las pruebas reales. Iniciar sesión en LAB, usar el mismo caso de D con seis grados, cinco sesiones de 50 minutos y Aprendizaje Servicio. Registrar aparte las operaciones auxiliares. Pulsar Generar una vez. Ante pérdida de respuesta, usar Mis planeaciones → Reanudar sobre el mismo UUID. No pulsar Iniciar otro intento para recuperar. Un recibo sin resultado requiere revisar la evidencia de la operación antes de considerar una nueva solicitud.
4. Verificar actividades aplicables por grado y PDA, rotación, evaluación, seguridad, evidencia de servicio y fidelidad de los libros elegidos. Reabrir el mismo UUID tras nueva sesión. Comparar la huella del snapshot, abrir el Word y contrastar los seis grados, las cinco sesiones, las páginas, las adaptaciones y el instrumento vacío. Confirmar aislamiento con otro docente de prueba. Registrar solo métricas sanitizadas de `plan.usage` (entrada, salida, total, latencia), llamadas efectivas incluyendo reintentos y tiempo total. Los objetivos orientativos para autoría son menos de 10,000 tokens y 30 segundos. Probar después otros grados, metodologías y casos sin LTG según autorización.
5. Reversión con el servidor inactivo. Ejecutar el lanzador protegido con `-Stop`, quitar `Env:MULTIPLAN_DIRECT_LAB_ENABLED` del proceso y volver a ejecutar el lanzador sin la opción experimental. Comprobar que desapareció `directGeneration`. Los intentos pendientes de cada motor se reanudan solo en su modo original. Los documentos guardados siguen en el historial. No trasladar intentos entre motores ni alterar hashes o checkpoints.
