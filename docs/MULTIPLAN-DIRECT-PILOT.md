# MULTIPLAN DIRECT V2.3.2 · Piloto técnico en LAB

Candidato `codex/direct-v232-pilot`, basado en `012ee27`. Destino único `uttzuegoegquowakyfoh`. Usar el perfil LAB persistente y el lanzador protegido en 127.0.0.1:62047. El control curricular y el prompt del motor permanecen vigentes.

## Admisión, recuperación y guardado

- El registro privado de PostgreSQL reserva capacidad por docente, capacidad global y llamadas por periodo en una transacción. Cuenta autoría, búsqueda y metodología. Cada intento de red, incluido un reintento, obtiene su propia reserva. La autoría mantiene una plaza durante el trabajo completo. Un fallo ambiguo al reservar o terminar puede consumir capacidad hasta que expire la reserva de cuatro minutos.
- La respuesta y la entrada del proveedor se conservan en el bucket privado existente. Un recibo de solicitud con una lectura comprobada de «sin despacho» admite reanudar el mismo UUID. Una reserva ya registrada bloquea el reenvío inicial. Después de cinco minutos sin resultado confirmado, el historial muestra el estado incierto. Al reanudar, se registra el estado revisable cuando corresponde y sigue disponible la comprobación de evidencia tardía. Esta reconciliación se ejecuta al consultar el historial y al reanudar. El servidor carece de un proceso periódico de recuperación.
- Las solicitudes equivalentes pendientes se reconocen por huella de entrada y propietario. Si dos peticiones inicializan IDs distintos simultáneamente, PostgreSQL admite únicamente un despacho equivalente mientras el ganador sigue en generación. El historial conserva ambos registros cuando se produce esa carrera.
- Los nuevos recibos guardan el contexto y la solicitud de autoría congelados. La recuperación conserva el ensamblador compatible con `DIRECT_SCHEMA_V3_2`. Para una versión nueva, mantener el ensamblador de los contratos pendientes o bloquear esos intentos y restaurar su runtime compatible. Los recibos anteriores que carecen de contexto solo se recuperan si coinciden con la huella original. Mantener los recibos intactos.
- El coordinador firma el guardado DIRECT con la clave privada de Shadow dentro de un dominio de firma exclusivo del snapshot. Incluye propietario, UUID, huellas de entrada, contexto, respuesta y snapshot, y versión de contrato. La función de persistencia confirma propietario y huellas antes de escribir. Los snapshots históricos confirmados siguen disponibles. El Word de una ejecución persistida se obtiene de la fila del propietario y del hash guardado. La edición del archivo descargado sigue disponible.
- La cuota se basa en llamadas, con tokens registrados cuando el proveedor los devuelve. Las etapas auxiliares conservan su comportamiento pedagógico y obtienen una reserva en cada llamada efectiva. El reuso de solicitudes equivalentes se aplica a autoría. El listado aún consulta snapshots completos y el bucket conserva sus recibos y nonces.

## Instalación coordinada por Antigravity

1. Confirmar el SHA del candidato y el destino LAB en el panel o la API. Confirmar que ningún intento esté en vuelo antes de sustituir código. Respaldar las cuatro funciones desplegadas, sus metadatos JWT y los valores de configuración de forma protegida. Conservar el perfil de autenticación ya aprobado. Registrar cuántas ejecuciones DIRECT y snapshots existen antes del cambio.
2. Aplicar únicamente [el SQL de admisión](sql/direct-pilot-admission-v1.proposed.sql) con la conexión administrativa LAB autenticada y TLS verificado. Usar una transacción con error fatal y sin publicar la URL de conexión. Verificar que los roles `anon` y `authenticated` carecen de permiso de ejecución y que `service_role` puede consultar el RPC de progreso. No aplicar otras migraciones.
3. Desplegar las cuatro funciones desde este mismo commit. Mantener `verify_jwt=true` y verificar la configuración y el código remotamente. Usar la conexión LAB ya autorizada. El orden evita ejecutar la nueva instancia antes de que la persistencia pueda comprobar sus firmas.

```powershell
$lab = 'uttzuegoegquowakyfoh'
foreach ($functionName in @(
    'persist-final-plan-snapshot-v1',
    'plan-project-blueprint-v1-shadow',
    'evaluate-pda-gemini-lab',
    'recommend-methodology-v1'
)) {
    supabase functions deploy $functionName --project-ref $lab --use-api
    if ($LASTEXITCODE) { throw "Despliegue detenido: $functionName" }
}
```

4. Habilitar `MULTIPLAN_DIRECT_PILOT_ENABLED=1` solo en LAB y fijar antes sus cuatro límites y periodo. Valores iniciales propuestos para dos cuentas sujetos al cupo efectivo de Gemini: `MULTIPLAN_DIRECT_MAX_TEACHER=1`, `MULTIPLAN_DIRECT_MAX_GLOBAL=2`, `MULTIPLAN_DIRECT_PERIOD_CALLS=12`, `MULTIPLAN_DIRECT_PERIOD_TEACHER_CALLS=6`, `MULTIPLAN_DIRECT_PERIOD_SECONDS=600`. Confirmar que Shadow y el persister conservan acceso a la misma clave de coordinador ya aprovisionada. Los límites de las etapas de currículo y metodología abarcan los usuarios de LAB mientras la compuerta del piloto esté activa.
5. Integrar el candidato en el checkout LAB que reconoce el lanzador protegido, después de coordinar con quien lo opera. Comparar la base con `012ee27`. Reiniciar solo la instancia LAB inactiva cuando se autorice. Verificar que `/health` anuncia DIRECT, que Auth apunta a LAB y que un intento controlado encuentra el endpoint de progreso de la admisión antes de autoría. Evitar iniciar el servidor con una mezcla de funciones antiguas y nuevas.

## Aceptación con dos cuentas

1. Con el docente A, seleccionar un caso de seis grados y cinco sesiones. Registrar consumo de cada etapa con las filas del registro privado, sin exportar identificadores personales ni material docente.
2. Lanzar una solicitud. Durante el procesamiento, abrir otra pestaña y volver al UUID existente desde Mis planeaciones. Verificar que el mismo UUID solo produce un despacho inicial y que los reintentos explícitos, si los hay, se contabilizan. Desconectar el cliente y volver a entrar. Reabrir y continuar el mismo intento.
3. Con el docente B, comprobar que el UUID de A no aparece y que la lectura, reanudación y descarga son rechazadas. Aplicar un límite pequeño y confirmar que una operación que exceda el presupuesto devuelve el aviso sin una llamada adicional. Restaurar el límite del piloto después de la comprobación.
4. Con A, confirmar que la huella guardada coincide, existe `direct_provenance`, el historial reabre el mismo snapshot y el Word abre correctamente. Registrar latencia y llamadas observadas. Ampliar la concurrencia solo después de medir el piloto.

## Reversión

Detener nuevas generaciones DIRECT en la configuración local, esperar a los trabajos en curso y deshabilitar el piloto de consumo en LAB. Conservar los snapshots, el registro privado de PostgreSQL y todos los objetos de evidencia. Mantener la validación de procedencia del persister mientras haya ejecuciones DIRECT. Restaurar paquetes desde el respaldo únicamente de forma coordinada y con la autoría DIRECT deshabilitada. La versión anterior del coordinador no puede guardar snapshots DIRECT con el persister endurecido. No mezclar runtimes para reanudar.
