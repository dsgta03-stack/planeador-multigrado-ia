-- REFERENCE ONLY — original source recovered read-only. Review dependencies, grants, and security before LAB application.
CREATE OR REPLACE FUNCTION public.evaluate_pda_relevance_lab_v4(p_grades smallint[], p_problem text, p_context text DEFAULT ''::text, p_interests text DEFAULT ''::text, p_sessions integer DEFAULT 5, p_minutes integer DEFAULT 90, p_limit_per_grade integer DEFAULT 20)
 RETURNS TABLE(pda_id text, grade smallint, field text, content_official text, pda_official text, problem_direct_score numeric, context_score numeric, multigrade_score numeric, grade_score numeric, viability_score numeric, absolute_relevance numeric, relevance_label text, problem_gate_pass boolean, recommendation_status text, evidence_basis text)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
with expansion_rules(rx,expansion) as (
  values
  ('aliment|ultraproces|frut|verdur|dieta|nutri','alimentación saludable dieta nutrición consumo alimentos salud'),
  ('agua|escasez|desperdici','agua potable consumo cuidado ahorro aprovechamiento responsable'),
  ('basur|residu|desech|recicl|contamin','residuos desechos separación reciclaje contaminación impacto ambiental cuidado entorno'),
  ('leer|leen|lectur|bibliotec|libro|texto','lectura leer libros biblioteca comprensión disfrute lector textos escritura'),
  ('conflict|burl|desacuerd|dialog|conviv|violenc','convivencia paz conflictos diálogo negociación mediación empatía resolución'),
  ('animal|mascot|fauna|maltrat|abandon','animales seres vivos fauna biodiversidad respeto cuidado responsabilidad bienestar'),
  ('particip|famil|comunicaci','familias participación colaboración comunicación corresponsabilidad comunidad escolar'),
  ('ruido|sonido|auditiv|volumen|intensidad','ruido sonido intensidad volumen contaminación auditiva audición cuidado salud')
), expanded as (
  select trim(coalesce(p_problem,'') || ' ' || coalesce(string_agg(er.expansion,' '),'')) as problem_expanded
  from expansion_rules er
  where lower(coalesce(p_problem,'')) ~ er.rx
), problem_value as (
  select case when exists(select 1 from expanded) then (select problem_expanded from expanded) else coalesce(p_problem,'') end as problem_expanded
)
select e.*
from problem_value pv
cross join lateral public.evaluate_pda_relevance_lab_v3(
  p_grades,pv.problem_expanded,p_context,p_interests,p_sessions,p_minutes,p_limit_per_grade
) e;
$function$

