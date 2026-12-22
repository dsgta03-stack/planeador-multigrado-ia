# Continuidad de MULTIPLAN

Actualización del 19 de diciembre de 2026. La rama candidata oficial es `codex/multiplan-integrated-r5-20261212`. El código aceptado queda fijado en `0b937fc112b085529220be612d6516f9a5ac492e`, con merge `19c210a5223be5b75a3aa5a8644e4f7ed5f3cbea`. El manifiesto del respaldo registra también el SHA del commit de este cierre documental. Continúan como referencias la rama pedagógica `dfe1ff8b543720f04e1172afa0564604f232eba6` y el respaldo Antigravity `3c3a2ac441eceefbe4c630b83caccc3e1544216d`.

**Dictamen**. GO para cerrar y conservar la integración local. NO-GO para activar LAB hasta resolver la compatibilidad de los intentos antiguos, fijar el arranque aislado y acotar el alcance curricular de la aceptación. La base oficial de desarrollo sigue apuntando a LAB como destino previsto.

## Recuperación del acceso local · 19 de diciembre de 2026

Los puertos 3000 y 62047 carecían de servidor. Se restauró el checkout habitual de MULTIPLAN-LAB en http://127.0.0.1:62047 con el perfil persistente, la versión 0.12.4 y Node 24.19.0. Su huella 71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f coincide con el último runtime funcional documentado. La raíz y /health devolvieron HTTP 200. La interfaz «Planeador Multigrado IA» entrega el inicio de sesión para uttzuegoegquowakyfoh. El preflight R5 y sus banderas locales están desactivados. El puerto 3000 sigue libre y el candidato integrado af8559a continúa en su checkout separado.

No se encontró diario de restauración local ni leases activos. Management API devolvió HTTP 401 al intentar confirmar las compuertas remotas actuales. La consola de instalación que aguardaba un token se cerró antes de crear la sesión curricular o su respaldo. En ese momento, LAB conservaba el catálogo inicial de 8 PDA, 1 proyecto, 8 vínculos y 6 actividades.

## Catálogo curricular LAB · cierre del 19 de diciembre de 2026

**Instalación v5 cerrada en `uttzuegoegquowakyfoh`.** La sesión terminó con `CURRICULAR_INSTALL_AND_READONLY_VERIFICATION=PASS`. La lectura independiente confirmó los siguientes totales en PostgreSQL 17.12.

| Datos | Total |
| --- | ---: |
| PDA | 1 333 |
| Metadatos | 1 333 |
| Proyectos LTG | 427 |
| Vínculos | 1 418 |
| Actividades LTG | 2 364 |

Los cinco conjuntos tienen RLS y una política SELECT cada uno. El rol `authenticated` puede leer y carece de permisos de escritura. `anon` carece de acceso. La lectura encontró cero duplicados, referencias huérfanas y vectores FTS nulos. Las actividades coinciden con la huella canónica `c4c8137914392d1c865c6802d56ef1329acfda6c6e2f6b5fe6d1df28958eb22c`.

Antes y después de la instalación se cotejaron las huellas de los nueve intentos R5 (`2f2983715f23f02f81c3aac2c2be80cb53550a85c2504d5779c28f66e44d640e`) y los 255 checkpoints (`1ee62a0f992fdf12d273d9b58034e4a902affedf3b33d60107ef504ea40499ed`). Coincidieron también los 12 `plan_runs`, 9 contextos, 77 operaciones, 9 vinculaciones y las dos RPC preexistentes. Los tres PDA referenciados mantienen el texto literal y su huella. Se confirmaron cinco compuertas cerradas, ambas ventanas ausentes, `NO_BASELINE` y cero leases activos.

El paquete definitivo `MULTIPLAN_LAB_CONSOLIDATION_DEFINITIVE_20261211.zip` se verificó con SHA-256 `c2768e3e24e34be243aa196dd434ab34234633868cd200fa54c4cc6f4da80e35`. El token temporal de lectura resolvió el HTTP 401 y la autenticación PostgreSQL se verificó con TLS `verify-full`. El fallo de 003 se debió a que la RPC v4 de LAB recibe `integer[]` y `projects_for_pda` tiene una firma de retorno propia. La reanudación aplicó sólo 003 y 004. El ajuste de 003 (`83df7d5d4ef87fdd36cd10c7e802ca86a15939740f1fdfc23f63f5e76070a204`) se limitó a reconocer ambos contratos en sus verificaciones. Se conservaron el SQL de las cuatro funciones nuevas, sus permisos y la migración 004 del paquete.

| Evidencia local | SHA-256 |
| --- | --- |
| [Respaldo inicial de las cuatro tablas](<C:/Users/Sanchez O/AppData/Local/MULTIPLAN-LAB-Catalogo-v5-1797716333583/lab-catalog-before.dump>) | `1ec5e8a39a96d6dfb474da9c4f6725a5768f2bb5cf060de76c077d01a7770ac5` |
| [Respaldo parcial previo a 003/004](<C:/Users/Sanchez O/AppData/Local/MULTIPLAN-LAB-Catalogo-v5-1797716608173/lab-catalog-before.dump>) | `285b86ecd7e8bb7652891263141d1cab60b14977c391f0c64391842bfbaeab92` |
| [Instalador de reanudación 003/004](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/Invoke-MultiplanLabCurriculum-Resume003.ps1>) | `91ab3deabef9adc2405edeea302633946f39345d066f82de9df1db900b30215c` |

La [evidencia de instalación](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/curricular-install-evidence-1797716608173.txt>) registra los controles de compuertas, los respaldos y el resultado final. Cualquier reversión requiere una decisión separada. El lanzador `catalog/rollback-after-authorization.psql` retira las cuatro RPC aditivas y restituye las seis actividades iniciales. Una restauración completa del respaldo requiere valorar sus dependencias y validar el dump en un PostgreSQL desechable.

## Evaluador de PDA v5 · desplegado en LAB

**GO técnico verificado el 19 de diciembre de 2026.** `evaluate-pda-gemini-lab` está `ACTIVE` en la versión 173 exclusivamente en `uttzuegoegquowakyfoh`, con `verify_jwt=true` y SHA-256 remoto `61e779a66e31e94c151587415126f8798eb3476ae7470b6db910c47ba9314210`. Los tres archivos devueltos por Supabase coinciden byte por byte con el candidato. El paquete conserva el lock Deno y su manifiesto tiene SHA-256 `6f1713d5149d3d1f58664dbdda51a997c04e986730c80d4dfc3736b71e9a4f39`. El código usa la RPC `evaluate_pda_relevance_lab_v5` y el cliente de cada solicitud valida y reenvía el JWT dentro de LAB para aplicar RLS.

| Grado | Resultados RPC v5 | Vínculos devueltos por `projects_for_pda` | Actividades de sus proyectos vinculados |
| --- | ---: | ---: | ---: |
| 1.º | 20 | 233 | 372 |
| 2.º | 20 | 248 | 353 |
| 3.º | 20 | 201 | 389 |
| 4.º | 20 | 223 | 401 |
| 5.º | 20 | 243 | 416 |
| 6.º | 20 | 270 | 422 |

Las verificaciones de PostgreSQL antes y después de desplegar usaron el rol `authenticated`. Los PDA devueltos respetaron los grados solicitados y los vínculos apuntaron a proyectos visibles. El rol pudo leer las 2 364 actividades de las tablas LTG. Conservaron sus huellas los nueve intentos, los 255 checkpoints y las RPC preexistentes. El preflight y el control posterior confirmaron `Multiplan` por nombre, cinco compuertas cerradas, ventanas ausentes y `NO_BASELINE`. Se registraron cero leases activos.

La Edge Function desplegada devolvió HTTP 401 sin JWT y con JWT inválido. El proxy local `/api/retrieve` devolvió HTTP 401 con `AUTH_REQUIRED` sin credenciales. La prueba determinista ejecutó el handler real con red denegada y respuestas simuladas. Verificó la solicitud de los seis grados, el JWT en las consultas, la RPC v5, `projects_for_pda` y las claves `candidatesByGrade` y `linked_projects` que utilizan la interfaz habitual y el candidato integrado. El cliente web usa el proxy local. El preflight CORS previo para llamadas directas desde 62047 no confirmó ese origen.

Quedaron respaldados el [paquete desplegado y su recibo](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/edge-deployed-v173/LAB-DEPLOYMENT-RECEIPT.json>) y el [respaldo de reversión v172](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/edge-rollback-v172-verified/REMOTE-BACKUP-MANIFEST.json>). El recibo v173 tiene SHA-256 `a1ff2887141003889997f307a9132a6d77f3baed010c76f34e596383315eafdf`. El respaldo conserva los tres archivos remotos de la v172, su configuración JWT y el lock de las mismas dependencias. Deno 2.9.8 verificó ambos paquetes con el lock congelado. La v173 superó las comprobaciones previstas y la reversión no fue necesaria.

**Aceptación pendiente.** Una solicitud real de un docente hasta la respuesta semántica de Gemini. Las pruebas de este cierre se limitaron a consultas deterministas, rechazos de Auth y simulaciones sin red.

## Preparación de activación del candidato integrado · 19 de diciembre de 2026

**GO para la comprobación local aislada. NO-GO para abrir R5.** La línea oficial es `codex/multiplan-integrated-r5-20261212` sobre `af8559a62902dbf7d3ac84e0fdd04fc81860d26e`. Node `v24.19.0` calculó la huella `5956d4c0019452804ae3bc72f042a8704c886bbb6d5792fa43f6acf632d2ace9`. La preparación cambia los dos scripts locales de arranque y carga del perfil. El candidato quedó comprobado en `127.0.0.1:62049` con R5 apagado. La interfaz y `/health` devolvieron HTTP 200, el perfil DPAPI validó Auth de LAB y PostgreSQL de checkpoints pasó TLS `verify-full` mediante su login restringido. Las seis pruebas dirigidas de aislamiento pasaron.

El evaluador v173 y la RPC curricular v5 entran por el proxy existente `/api/retrieve` con la identidad de LAB y RLS. La consulta ya acreditada obtuvo 20 candidatos por grado y proyectos y actividades LTG en los seis grados. El inventario remoto confirmó componentes `ACTIVE` con JWT obligatorio: inicializador 180, worker canónico 188, arnés 183, Shadow 174, persistencia 174, evaluador 173 y metodología 172. Estas son las versiones del cotejo de código ya registrado. La página de 62049 sólo publica el destino Auth de `uttzuegoegquowakyfoh`. Los adaptadores del modo LAB rechazan el origen ajeno y las redirecciones. La comprobación usó un perfil LAB explícito y la salida a PostgreSQL se fijó al login y pooler propios de LAB.

### Condiciones que impiden abrir R5

1. LAB admite la pareja histórica y rechaza la huella del candidato. Véase el cotejo de admisión de esta sección.
2. La revisión pedagógica independiente posterior al guardado queda aplazada hasta cerrar la aceptación de R5. La validación pedagógica interna, la autorreparación y la validación curricular siguen siendo obligatorias.
3. Acreditar Auth con una cuenta docente LAB y autorizar explícitamente una ventana y el consumo de Gemini de una sola corrida integral. La prueba local confirma el arranque, el nombre de proyecto, los puertos, las puertas HTTP y los destinos de datos. Falta la prueba con JWT real dueño de un UUID nuevo a través de toda la cadena.

### Cotejo de admisión por versión · 19 de diciembre de 2026

**NO-GO remoto.** La consola segura terminó correctamente con Node 24.19.0 y destino LAB. La pareja remota coincide con las versiones del perfil y con la huella anterior `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f`. El candidato calcula `5956d4c0019452804ae3bc72f042a8704c886bbb6d5792fa43f6acf632d2ace9`. Las cinco compuertas estaban cerradas, sin ventanas ni restauraciones pendientes y sin leases activos. La lectura SQL de antes y después confirmó las mismas huellas para los nueve intentos, los 255 checkpoints y las tablas de contexto y operaciones. El UUID propuesto `dd807048-8d16-4274-9443-cb18aa31513e` no estaba registrado en LAB al cotejarlo. Volver a verificar su disponibilidad al autorizar el alcance.

La función canónica `localReviewCodeVersion` incluye Node y los bytes de cuatro directorios del runtime. Los dos árboles verificados contienen 63 y 65 módulos y difieren en 37 rutas. La integración cambió bytes del pipeline, reanudación, proyección, proveedores y reglas. El administrador conserva una sola pareja de versiones y `Assert-R5RemoteVersionPair` exige coincidencia. Su procedimiento de nueva línea base exige que no existan dependencias duraderas. Una actualización rutinaria puede cambiar la huella sin que cambie el formato SHA-256, y el preflight detecta precisamente esa situación.

El inventario remoto confirma inicializador v180, worker v188, harness v183, Shadow y persistencia v174, con JWT activo. La diferencia del inicializador es de empaquetado. v180 incorpora los auxiliares inline y el candidato usa `_shared/plan-run-binding.mjs`. La comparación diferencial reprodujo 12 flujos con las mismas respuestas, lecturas y escrituras propuestas, y nueve combinaciones de las compuertas. Cubre Auth, ámbito, expiración, validación, nueva fila, idempotencia, conflicto y errores de PostgreSQL. El verificador acepta esa proyección sólo para el EZBR v180 y las tres huellas de fuentes comprobadas. Cambiar cualquiera vuelve a bloquear el cotejo.

El cotejo descubrió que v188/v183 podían iniciar una transacción sobre otro run del mismo docente. Los candidatos locales ahora aplican identidad y UUID de la ventana del inicializador después de Auth y propiedad y antes de registrar un nonce, adquirir leases o escribir. Los manifiestos fijan el nuevo módulo compartido. Shadow, persistencia e inicializador conservan sus paquetes. El servidor integrado expone en loopback su huella de arranque únicamente cuando LAB, R5 y el alcance de ventana están habilitados. El administrador compara esa huella antes de activar las compuertas.

El modo `-OpenWindow -CandidateVersionAdmission -CandidateEdgeEvidenceFile <inventario>` exige otra autorización, confirmación interactiva, los dos bundles de alcance verificados, el servidor integrado en 62047, un UUID nuevo generado por el arnés, visibilidad completa en SQL, cero leases y ACK-loss deshabilitado. Admite la nueva huella con la misma versión de contrato y retiene la pareja anterior durante la ventana. El diario DPAPI conserva el valor anterior demostrado, además de las huellas de los estados esperados. El cierre verifica las cinco compuertas en cero antes de restaurar ese valor, retira sólo los seis temporales de su propia ventana, verifica la pareja original y archiva el diario. Si detecta un cambio externo conserva el diario y bloquea la restauración. `-RestorePending` vuelve a verificar los estados antes de reanudar el cierre.

Pruebas de este cierre: 32/32 pruebas dirigidas de Node, 4/4 casos del diario con DPAPI real en PowerShell 5.1 y Management API simulada, `npm test`, `npm run check:v0124`, Deno congelado para los dos entrypoints y manifiestos verificados. La simulación cubrió un UUID ya existente, cierre exacto normal y tras pérdida de ACK y cambios externos. El inventario remoto original de 51 archivos tiene SHA-256 `92dd08576b35e47fba87328f5b820077719f8373bc5c02ccf4d53cb51101cf4e`. `node tests/r5-initializer-v180-evidence-check.mjs <inventario>` reproduce los fixtures. El verificador `Test-R5VersionAdmission.ps1 -EdgeOnly -RequireWindowScope -EdgeEvidenceFile <inventario>` confirma la equivalencia v180 y localiza el cambio exigido en ambos bundles.

**Actualizaciones sucesivas.** El controlador calcula la huella del candidato desde Node y los bytes de su runtime. No requiere editar una allowlist por release. El preflight y el diario aplican exactamente esa huella y separan la ventana nueva del estado histórico. Se comprueba actividad de leases durante la transición, en vez de exigir que no existan intentos históricos. Los intentos conservan el `code_version`, `versions` y sus hashes de contexto y checkpoint. Para ventanas posteriores de recuperación se elige el runtime de la pareja persistida y se verifica su integridad; si falta, ese intento queda preservado y bloqueado. Un cambio en `VERSIONS_JSON` requiere verificar nuevos contratos y extender la misma transición a los valores recuperables de ambos miembros de la pareja. Operación simultánea de distintas parejas requiere seleccionar por vínculo durable y no por una variable global; el modo probado da una ventana serial por proyecto.

**Dictamen.** GO local para los dos candidatos de alcance. Falta autorización específica para desplegar únicamente el worker y el harness en LAB con JWT, manteniendo las cinco compuertas cerradas. Después se cotejan ambas versiones desplegadas antes de solicitar una ventana de probe autenticado. En esta fase no hubo escrituras, despliegues, generaciones ni cambios en los nueve intentos y sus 255 checkpoints.

### Despliegue LAB de alcance por ejecución · 19 de diciembre de 2026

**PASS del despliegue.** Se reemplazaron exclusivamente el worker canónico v188 por v189 y el arnés de checkpoints v183 por v184 en `uttzuegoegquowakyfoh`. Ambos están `ACTIVE` con `verify_jwt=true`. El inicializador v180 conserva la misma huella EZBR y los mismos tres archivos. Shadow y persistencia permanecen en v174.

| Función | Archivos remotos | SHA-256 EZBR |
| --- | ---: | --- |
| Worker canónico v189 | 20 | `952082ded36895f559dfe3dc928cb1d9f0686bbfecabcda35e4c6a7e196b95e1` |
| Arnés v184 | 16 | `af2ef84dd08984b6aee11b3f76df9eedf650fb157e2fd596d1fa78f4e2a5eaa8` |

El cotejo de lectura reconstruyó 19 y 15 archivos alcanzables desde los entrypoints, respectivamente. La API devuelve además `deno.json` por función. Los locks y los cinco módulos vendorizados sin imports del arnés no aparecen en EZBR y permanecen en el respaldo local. El único ajuste de bytes devueltos fue la retirada de un BOM en `v18-primitives.mjs` del arnés. `Test-R5VersionAdmission.ps1 -EdgeOnly -RequireWindowScope` pasó en Windows PowerShell 5.1 al leer el inventario explícitamente como UTF-8.

Las dos lecturas autenticadas confirmaron las cinco compuertas cerradas, los seis temporales ausentes, la pareja histórica vigente y ausencia de diario pendiente. Las consultas PostgreSQL ejecutadas con la misma serialización antes y después confirmaron cero leases activos y huellas idénticas de los nueve intentos y 255 checkpoints. Coincidieron además las huellas de los 12 `plan_runs`, nueve contextos, 77 operaciones y nueve vínculos de ejecución.

Los respaldos de v188 y v183 conservan los bytes devueltos por la API, configuración JWT, manifiesto y locks para verificar los entrypoints con Deno congelado en una copia local. La reversión quedó preparada y no fue necesario desplegarla. Para restaurar, usar los archivos listados en `previous.files` del manifiesto y la misma ruta de `index.ts` e import map `deno.json`, mantener JWT y volver a cotejar hashes de archivos aunque Supabase asigne un número de versión nuevo.

[Recibo y huellas](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/r5-edge-release-20261219-1797739991170/deployment-receipt.json>) · [Manifiesto de respaldo](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/r5-edge-release-20261219-1797739991170/deployment-backup-manifest.json>) · [Inventario Edge para admisión](<C:/Users/Sanchez O/.codex/visualizations/2026/11/10/01a1c66a-9e4e-77d2-989d-cd7e478eea95/multiplan-curricular-v5-local-check-20261213/r5-edge-release-20261219-1797739991170/r5-version-remote-edge-evidence-after.json>). SHA-256 del recibo `a9dc520d62b662ca0de4e7d1d26b440febef6ebf09f441338e4f7173616897ec`.

**GO técnico para preparar la admisión controlada.** El modo de candidato verificará la huella efectiva de 62047, separará el UUID nuevo del histórico y exigirá confirmación interactiva. La generación real permanece pendiente del probe autenticado exitoso y de autorización independiente para la ventana y Gemini. Este despliegue no modificó secretos ni compuertas.

### Aceptación controlada del candidato integrado

**Preflight de código, perfil y base PASS. Aceptación remota pendiente de autenticación administrativa.** El candidato integrado se inició en `127.0.0.1:62047` después de validar perfil LAB, CA, TLS `verify-full` y el login restringido de checkpoints. El puerto 3000 y la instancia de preparación de 62049 quedaron fuera del reinicio. `/health` confirmó `r5WindowScoped=true` y la huella `5956d4c0019452804ae3bc72f042a8704c886bbb6d5792fa43f6acf632d2ace9`. La API confirmó el evaluador v173, inicializador v180, worker v189, arnés v184, Shadow y persistencia v174, y metodología v172, con JWT obligatorio. La lectura SQL coincidió con las huellas del recibo para nueve intentos, 255 checkpoints y el resto de las tablas de recuperación. Cero leases activos.

El probe de alcance añade una solicitud con el mismo JWT legítimo, un UUID distinto y un modo deliberadamente inválido. Exige HTTP 403 `PLAN_RUN_TEST_ACCESS_DENIED` antes de marcar la ventana como verificada. Si el inicializador entrega HTTP 400 para el UUID ajeno, la prueba rechaza la ventana. Las 8 pruebas del probe, el diario DPAPI sintético y las comprobaciones `npm test` y `npm run check:v0124` pasaron.

Windows PowerShell 5.1 devolvió HTTP 401 al intentar leer los secretos con el token WRITE guardado. El token ADMIN guardado fue rechazado por el endpoint de consultas de lectura. El administrador integrado espera ambos permisos por separado en una consola con `Read-Host -AsSecureString` y sólo durante ese proceso. No se guardan nuevos tokens. La ventana exige además la confirmación interactiva y un propietario autenticado. En este punto no existían el diario de admisión ni los marcadores de ventana o de probe. No se inició la generación ni se consumió Gemini.

### Diagnóstico de admisión administrativa

`R5_MGMT_OPERATION_FAILED` era el código genérico del catch exterior. El transportista ahora informa el método, URL fijada a LAB, HTTP original, línea, tipo de excepción y mensaje de Supabase cuando la plantilla del mensaje está en la lista segura. El resto del mensaje se redacta. Las consultas de admisión ya se reconstruyen a partir del UUID validado o de la consulta de línea base, sin depender de variables del ámbito de llamada. Las regresiones de transporte pasaron 21/21 en PowerShell 5.1 y las del diario pasaron 4/4.

La prueba independiente `GET /v1/projects/uttzuegoegquowakyfoh/secrets` devolvió HTTP 401 `Invalid access token` con la credencial WRITE guardada. El WRITE Full Access introducido después sí pasó el GET independiente. La primera prueba ADMIN ocultaba el estado al validar la respuesta. Se corrigió el análisis de JSON y se verificó con un fixture HTTP 201 en PowerShell 5.1. La consola ADMIN de solo lectura posterior pasó tanto la autenticación independiente como la consulta restringida de UUID nuevo y leases. Se limpiaron los tokens de memoria al terminar. No se observaron diario DPAPI ni marcadores locales pendientes. La lectura SQL confirmó los mismos nueve intentos, 255 checkpoints y huellas del recibo, con cero leases. La verificación fresca de compuertas y temporales queda pendiente de una autenticación válida. No se ejecutó ninguna escritura remota ni se consumió Gemini.

### Secuencia de activación y reversión

- Antes de activar, obtener la pareja de versiones exacta, inventario de funciones y preflight de admisión bajo lectura autorizada. Confirmar cinco compuertas cerradas, ventanas ausentes, diario sin restauración pendiente y cero leases. Registrar las huellas de los intentos y checkpoints, la línea base recuperable con tipos y valores demostrables y los bundles actuales. Si se modifica temporalmente la versión, verificar de antemano que el valor anterior puede restaurarse mediante el procedimiento de diario.
- Mantener 62049 para la preparación. Tras la autorización, alinear el lanzador y el controlador en el puerto 62047, que el controlador usa para el probe. Parar únicamente el proceso LAB anterior identificado por PID, iniciar el candidato con el perfil LAB y la opción de prueba autorizada, y verificar su huella a partir del proceso que realmente escucha. Abrir la ventana existente para un solo UUID nuevo y el único propietario autorizado. Confirmar el probe de admisión antes de generar. Mantener ACK-loss apagado.
- Para revertir, cerrar la ventana mediante el diario existente, comprobar las cinco compuertas, retirar o restaurar las temporales y comprobar la pareja de versiones previa. Detener únicamente el candidato de 62047 y volver a iniciar el runtime anterior desde su checkout con su perfil. Si hubo un cambio autorizado de Edge, restaurar el bundle de esa función y confirmar por lectura la versión activa y el JWT. Comparar las huellas de los nueve intentos y los 255 checkpoints históricos. Conservar la evidencia del UUID nuevo.

### Prueba integral a ejecutar tras la autorización

1. Iniciar sesión como docente de LAB. Seleccionar 1.º a 6.º y usar un problema sintético común, por ejemplo reducción de residuos en la escuela. Consultar v5 desde la interfaz y seleccionar un PDA oficial por grado, anotando los identificadores. Elegir un vínculo LTG existente, si corresponde, y confirmar nombre, libro y página.
2. Generar una vez con el UUID nuevo de la ventana. Registrar el checkpoint verificado; si se usa la pausa controlada, reanudar sólo ese UUID y comprobar que no se duplican las operaciones confirmadas. Revisar cobertura de los seis grados, evidencia y reparación dirigida si aparece un caso reparable. Registrar resultados y códigos sanitizados, sin JWT, datos personales ni contenido de secretos.
3. Confirmar la persistencia del snapshot y su hash, recuperar la planeación en el historial del dueño y exportar `.docx`. Verificar que el ZIP OOXML abre y que `word/document.xml` refleja los seis grados y la planeación verificada. Cerrar la ventana y comparar las huellas de R5 con las previas.

## Trabajo terminado y evidencias

- Los 14 cruces quedaron resueltos. La prueba offline llega de la solicitud a Word, con reparación pedagógica, pausa, recuperación del mismo UUID, aislamiento, snapshot y lectura de historial. [Casos y decisiones de integración](MULTIPLAN-R5-CONTROLLED-INTEGRATION-2026-12-13.md).
- Evidencia aceptada: 838 PASS, 0 FAIL y 2 SKIP en Node; 9 PASS en PostgreSQL 17.12 local; 6 PASS y dos entrypoints en Deno 2.9.8; 108 PASS en PowerShell 5.1. En este cierre, 15/15 pruebas de aislamiento, rutas curriculares, historial y proxy pasaron por loopback con servicios simulados. El intento anterior del mismo test fue bloqueado por el acceso loopback del sandbox.
- Node exacto para este candidato: `v24.19.0`. Su huella R5 por bytes de los módulos comprometidos: `5956d4c0019452804ae3bc72f042a8704c886bbb6d5792fa43f6acf632d2ace9`. Los locks npm y Deno del árbol fijan las dependencias. Los manifiestos del worker y harness fijan archivos y esquemas. El respaldo local incluye bundle Git verificable, ZIP de código exacto, evidencias sanitizadas, SQL históricos de prueba y copia del runtime antiguo verificado. Ruta relativa: `artifacts/multiplan-integrated-r5-20261213/`.

## LAB en solo lectura

Proyecto `uttzuegoegquowakyfoh`. Las siete funciones relevantes inventariadas están `ACTIVE` y tienen `verify_jwt=true`. Las versiones siguientes son las que devuelve la API de administración. El hash remoto EZBR identifica un paquete empaquetado. El cotejo de contenido usa SHA-256 por archivo devuelto por la API.

| Función | Versión | Cotejo de fuentes devueltas |
| --- | ---: | --- |
| `plan-project-blueprint-v1-shadow` | 174 | 9/9 bytes iguales, incluye contrato R2. |
| `multiplan-stage7-worker-canonical-r5-lab` | 188 | 12/19 archivos iguales, 7 sólo LF/CRLF. |
| `multiplan-stage7-checkpoint-harness-r5-lab` | 183 | 7/15 iguales, 7 sólo LF/CRLF, 1 BOM UTF-8 en `v18-primitives.mjs`. |
| `persist-final-plan-snapshot-v1` | 174 | 5/5 iguales. |
| `initialize-plan-run-v1` | 180 | 2/3 iguales. `contract.mjs` remoto incluye inline la limpieza y el digest. El local los importa de `_shared/plan-run-binding.mjs`. Coinciden las reglas inspeccionadas de limpieza, los campos de control excluidos, el objeto versionado y SHA-256. El bundle local y el remoto tienen composición distinta. |
| `evaluate-pda-gemini-lab` | 173 | 3/3 archivos remotos coinciden con el candidato. RPC v5 activa, JWT obligatorio. |
| `recommend-methodology-v1` | 172 | 5/5 iguales. |

Los locks, manifiestos y algunos módulos vendorizados presentes sólo localmente figuran en la evidencia del respaldo. La API no devolvió esos archivos en los bundles desplegados. Los imports del código comparable se inspeccionaron sin invocar las funciones. En la base están las cinco tablas curriculares y las RPC canónicas de creación, lectura, lease y progreso; se confirmó RLS de `plan_runs`, política SELECT de propietario, roles restringidos y bucket privado Shadow. La comprobación no leyó valores de secretos Edge. El cotejo de admisión posterior confirmó las cinco compuertas cerradas, ausencia de ventanas y de diario pendiente. Revalidar inmediatamente antes de una operación autorizada.

### Pendientes R5 y runtimes

La numeración se ordena por fecha de creación y UUID de intento. El JSON local ignorado relaciona el ordinal con los UUID de run e intento. Los nueve intentos están `GENERATING`, sin lease activo ni snapshot final. Los propietarios coinciden. Contextos y checkpoints vigentes pasan la comparación de sus hashes almacenados contra sus bytes. Las huellas del contexto, intento y checkpoint coinciden dentro de cada fila.

| Intentos | Revisiones | Runtime exacto requerido | Disponibilidad |
| --- | --- | --- | --- |
| 1 y 2 | 25, 42 | `409ecb3f874eaa6e5aea8154cd6c364fda1fc51c21e4db932f5bc31dab15041b` | Bytes completos no verificados. |
| 3, 4 y 5 | 7, 22, 27 | `9082a2379283a4d65c932064ea7235214a41dc86053561ebc7cc1125b080b5a4` | Bytes completos no verificados. |
| 6 | 42 | `17cb5e13906489d2f56ef6e3bf4b029bdfba65aa61699fe7502be29ff7f4caea` | Bytes completos no verificados. |
| 7 | 30 | `f7fcec1d0f9d83ad7ea35c11286ab304c48c9a4899614b1d10d221cadd313382` | Bytes completos no verificados. |
| 8 | 42 | `7c1d562b0e53c16fa08954936c097f9e2b77a200556f81ef23a6583717e906af` | Bytes completos no verificados. |
| 9 | 18 | `71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f` | Los 63 módulos y la huella agregada coinciden. Candidato a reanudación con su runtime, sujeto a la admisión y comprobación de evidencia. |

El rastreo evaluó 93 revisiones locales en las variantes de finales de línea, el respaldo parcial del 9 de diciembre y nueve archivos locales anteriores. Las cinco huellas restantes quedaron sin una reconstrucción exacta demostrable. En los checkpoints no hubo operaciones de proveedor no terminales. Los registros sin objeto `result.json` coinciden con los identificadores de etapas de composición/Blueprint y carecen de entrada de proveedor en el checkpoint. Los objetos de resultados contabilizados corresponden a las operaciones de proveedor terminales, incluidas cuatro fallidas. La existencia de los objetos se comprobó por metadatos de Storage; su contenido y correspondencia criptográfica se deben validar con el lector propietario al reanudar. Hay además un `plan_run` de preflight sin contexto ni intento, que todavía no tiene checkpoint recuperable. La nueva huella integrada difiere de las seis antiguas. Ningún intento existente se debe reanudar con ella, ni se debe cambiar la línea base única dejando intentos sin ruta compatible.

## Componentes previos y dependencias

| Capacidad | Ubicación y situación |
| --- | --- |
| Generación, gates, reparación y Word | `shadow/project-blueprint-v1/`, `shadow/session-graph-v1/`, `shadow/pipeline-v1/`, `lib/v0124/docx-export.mjs`. Presentes y verificados offline. |
| Propiedad, recuperación, historial y snapshot | `lib/consolidation-r1/`, `lib/v0125/`, funciones R5 y manifiestos. Presentes. Falta aceptación real completa con identidad docente. |
| Catálogo de seis grados | `recovery/curricular-source/data/`: 28 archivos y manifiesto de 1 333 PDA, 1 333 metadatos, 427 proyectos y 1 418 vínculos. LAB tiene los 1 333 PDA de los seis grados, 1 333 metadatos, 427 proyectos, 1 418 vínculos y 2 364 actividades. |
| Búsqueda avanzada | `scripts/curricular/build-r5-curricular-search-migration.mjs` y `recovery/curricular-source/sql/`. El importador y los SQL v5 preparados para revisión están en la rama local `codex/r5-lab-curricular-import-v5-20261203`. LAB conserva v4 y `projects_for_pda`. Ya están instaladas `pda_metadata` y las cuatro RPC de búsqueda, incluida v5. |
| Actividades LTG completas | El paquete de 2 364 actividades, su manifiesto y preparadores de respaldo/reversión se trabajaron en `codex/lab-consolidation-prep` (`89504db2e1edab478de5fac033c124535fba312d`). Sus scripts específicos no están en el candidato. Las 2 364 actividades ya están instaladas y verificadas en LAB. El registro del paquete está en `docs/MULTIPLAN-LAB-CONSOLIDATION-PREP-2026-12-10.md` de esa rama. |
| Metodología y materiales | `supabase/functions/recommend-methodology-v1/` y `supabase/functions/generate-teaching-material-lab/`. Metodología coincide con LAB. Materiales está preparado localmente y ausente de LAB. |
| Revisión pedagógica independiente | `supabase/functions/plan-review-pedagogical-context-v1/` con trazabilidad PDA. Su versión del candidato requiere `plan-review-pedagogical-v1`. Ambos servicios están ausentes de LAB. El cierre previo de empaquetado para la variante de revisión de LAB está en `codex/lab-consolidation-prep`. |

## Respaldo, barrera de entorno y aceptación

1. Verificar SHA-256 del bundle, ZIP, manifiestos y evidencia con `backup-manifest.json`. Restaurar el bundle en una copia aparte con `git clone --branch codex/multiplan-integrated-r5-20261212 <candidate.bundle> <ruta-nueva>` y comparar `git rev-parse HEAD` con el manifiesto. Verificar Node 24.19.0 y la huella R5 antes de usarlo. Instalar desde los locks con `npm ci` y comprobar los entrypoints Deno con lock congelado y CA de confianza. El respaldo no lleva ejecutables ni cachés de dependencias. Usar una caché verificada o repositorios oficiales.
2. El lanzador vigente fija checkout y puerto 62047. Antes de usarlo, habilitar una ubicación aprobada que contenga exactamente el candidato o verificar un arranque equivalente aislado. No reutilizar el servidor de otro checkout. Comprobar `MULTIPLAN_AUTH_LAB_ENABLED=1`, URL exacta `https://uttzuegoegquowakyfoh.supabase.co`, clave publicable de LAB, endpoint Shadow fijado al mismo proyecto y pooler propio de LAB con TLS `verify-full`. El modo por defecto tiene rutas del proyecto original. Combinar el arranque en loopback con una lista de destinos permitidos para el proceso de LAB y verificar que URLs ajenas, redirecciones y configuración incompleta son rechazadas. Las 15 pruebas prueban esta lógica y respuestas simuladas.
3. Antes de abrir una ventana, exigir el aislamiento de versiones por propietario y UUID y conservar los intentos incompatibles fuera de esa ventana. Verificar compuertas, temporales y diario mediante el preflight de solo lectura. La prueba integral de seis grados usa la RPC v5 y el evaluador v173 ya instalados.
4. La aceptación futura requiere autorización específica, cinco compuertas inicialmente cerradas, credenciales A/B legítimas, un solo UUID, ventana de ocho minutos y ACK-loss deshabilitado. Mantener apagado el piloto de nueve llamadas. Comprobar checkpoint durable, pausa, mismo run al reanudar, ausencia de duplicación, aislamiento A/B, snapshot con hash y Word coherente. Ante incompatibilidad, evidencia no reconciliada o presupuesto excedido, cerrar y verificar restauración antes de repetir. [Procedimiento y límites](MULTIPLAN-R5-CONTROLLED-INTEGRATION-2026-12-13.md#aceptación-real-futura-y-criterio-de-suspensión).
5. Reversión local: conservar los dos orígenes y usar el bundle o revertir el merge respecto de su primer padre en la rama de integración. Para el runtime histórico verificado, usar el commit Antigravity y superponer sus 63 módulos comprobados del respaldo. Una futura reversión en LAB restaura sólo configuración previamente verificada con el diario. Conservar todos los intentos, las huellas vinculadas y los checkpoints.

**Siguiente tarea prioritaria.** Autorizar el probe de la ventana controlada para un UUID nuevo y, sólo después de comprobar la admisión, la primera generación real.

El catálogo v5 y el evaluador v173 quedaron desplegados sólo en LAB. Se preservaron la admisión R5, sus checkpoints y la instalación original.
