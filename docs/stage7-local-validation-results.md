# Resultados locales de Etapa 7

## Comprobado

- PostgreSQL portable 17.12 desechable, sólo 127.0.0.1:55442; no servicio Windows.
- Migración empaquetada aplicada desde cero en UNA transacción con instalador
  NOSUPERUSER CREATEROLE. 7 escenarios y contenedor: 8 PASS, 0 fallos/omisiones.
  Evidencia: artifacts/stage7-postgres-package-final.log.
- Fallo inicial demostrado: REVOKE del esquema recién creado para owner fallaba
  con el instalador no SUPERUSER. El empaquetador añade SET LOCAL ROLE owner sólo
  para ese REVOKE y retorna al instalador para los grants que le pertenecen.
  El borrador aprobado de Etapa 6 y las reglas del pipeline no fueron alterados.
- El fallo revierte toda la migración. Destino ausente/proyecto actual y segunda
  aplicación son rechazados. Quarantena retira executor del worker sin borrar
  plan_runs ni checkpoints. Worker continúa NOLOGIN.
- Auditoría real del catálogo local: 12 funciones, 4 políticas y 19 restricciones;
  propietarios NOLOGIN/NOBYPASSRLS, RLS FORCE, sin acceso privado de navegador ni
  service_role; search_path explícito pg_catalog, private schema, pg_temp.
- Paquete/guard/identidad simulada/comparación: 14 PASS,
  artifacts/stage7-package-tests-final.log. No son JWT ni RLS de Supabase reales.
- Suite conjunta: 667 PASS, 2 omitidas, artifacts/stage7-regressions.log (incluye
  la primera revisión de 10 pruebas del paquete; las 14 finales se ejecutaron
  separadamente, no sumar duplicados).
- Preflight/propiedad/UI: 158 PASS, artifacts/stage7-preflight-regressions.log.
- Deno check y 12 pasos offline PASS; npm test y check:v0124 PASS; sintaxis de
  scripts/tests y git diff --check PASS. No hubo llamadas remotas a bases/modelos.

## No comprobado todavía

Auth/Supabase/JWT de dos docentes reales, grants del servicio administrado,
aprovisionamiento y transporte TLS del worker, contexto real de auth.uid,
artefactos/checkpoints en Supabase aislado y cualquier bundle desplegado.
No se creó proyecto ni branch y no se registró migración vía CLI. El esquema
completo real de plan_runs requiere copia/exportación revisada sin datos.
Todos los criterios de acceptance-results.template.json permanecen NOT_RUN.

Las pruebas transaccionales de Etapas 5/6 son evidencia local anterior, no se
atribuyen a Supabase ni se inventa que se repitieron contra infraestructura real.
Los controles positivos pedagógicos auténticos de quinto y sexto siguen omitidos.
UNKNOWN sigue bloqueando publicación; ninguna recuperación de Google fue inventada.

## Decisión

GO condicionado para preparar una ejecución aislada autorizada. NO-GO para
declarar autenticación/RLS remotas certificadas o activar recuperación productiva.
Antes de ejecutar: aprobar destino/costos exactos, esquema vacío, dos sesiones
de prueba y canal privado worker revisado. No reutilizar el transporte postgres/
trust ni la instancia/identidad docente de producción. No habrá generación real.
