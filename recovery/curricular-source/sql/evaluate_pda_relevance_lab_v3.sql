-- REFERENCE ONLY — original source recovered read-only. Review dependencies, grants, and security before LAB application.
CREATE OR REPLACE FUNCTION public.evaluate_pda_relevance_lab_v3(p_grades smallint[], p_problem text, p_context text DEFAULT ''::text, p_interests text DEFAULT ''::text, p_sessions integer DEFAULT 5, p_minutes integer DEFAULT 90, p_limit_per_grade integer DEFAULT 20)
 RETURNS TABLE(pda_id text, grade smallint, field text, content_official text, pda_official text, problem_direct_score numeric, context_score numeric, multigrade_score numeric, grade_score numeric, viability_score numeric, absolute_relevance numeric, relevance_label text, problem_gate_pass boolean, recommendation_status text, evidence_basis text)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
with domain_lexicon(domain,rx,bonus,unlock_min) as (
  values
  ('Cuerpo, salud y alimentación','aliment|nutri|ultraproces|frut|verdur|dieta|comer|salud',10::numeric,6::numeric),
  ('Lectura, escritura y comunicación','leer|leen|lectur|bibliotec|libro|escrit|texto|cuento|poema|comprensi',10::numeric,6::numeric),
  ('Convivencia, paz y resolución de conflictos','conflict|burl|desacuerd|dialog|conviv|violenc|paz|empat',10::numeric,6::numeric),
  ('Ambiente y sustentabilidad','agua|basur|residu|contamin|escasez|desperdici|ambient|sustent|ecosistem',7::numeric,7::numeric),
  ('Seres vivos y biodiversidad','animal|mascot|biodivers|especie|fauna|maltrat|abandon|cuidado',9::numeric,6::numeric),
  ('Materia, energía y fenómenos físicos','ruido|sonido|auditiv|volumen|intensidad|luz|energ|fuerza',10::numeric,6::numeric),
  ('Comunidad y participación','particip|famil|comunicaci|comunidad|colabor|autoridad',4::numeric,12::numeric),
  ('Derechos, ciudadanía y democracia','derech|igualdad|discrimin|justicia|democr',7::numeric,8::numeric),
  ('Economía, trabajo y consumo','consum|costo|econom|compr|producto',6::numeric,8::numeric)
), target_domains as (
  select * from domain_lexicon
  where lower(coalesce(p_problem,'')) ~ rx
), base as (
  select b.*, m.semantic_domains,
         coalesce((select max(td.bonus) from target_domains td where td.domain=any(m.semantic_domains)),0::numeric) as semantic_bonus,
         coalesce((select min(td.unlock_min) from target_domains td where td.domain=any(m.semantic_domains)),999::numeric) as semantic_unlock_min,
         exists(select 1 from target_domains td where td.domain=any(m.semantic_domains)) as semantic_match
  from public.evaluate_pda_relevance_lab_v2(p_grades,p_problem,p_context,p_interests,p_sessions,p_minutes,p_limit_per_grade) b
  join public.pda_metadata m on m.pda_id=b.pda_id
), adjusted as (
  select b.*,
         least(35::numeric,b.problem_direct_score+b.semantic_bonus) as a2,
         least(100::numeric,b.absolute_relevance+b.semantic_bonus) as total2,
         (
           (b.problem_direct_score>=12)
           or (b.semantic_match and b.problem_direct_score>=b.semantic_unlock_min)
         ) as gate2
  from base b
)
select
  a.pda_id,a.grade,a.field,a.content_official,a.pda_official,
  round(a.a2,1),a.context_score,a.multigrade_score,a.grade_score,a.viability_score,round(a.total2,1),
  case
    when not a.gate2 then 'No recomendado'
    when a.total2>=90 then 'Excepcional'
    when a.total2>=80 then 'Alta'
    when a.total2>=70 then 'Media'
    when a.total2>=60 then 'Débil'
    else 'No recomendado'
  end,
  a.gate2,
  case
    when not a.gate2 then 'SIN_VINCULACION_DIRECTA_SUFICIENTE'
    when a.total2>=70 then 'RECOMENDADO'
    when a.total2>=60 then 'REVISAR'
    else 'NO_RECOMENDADO'
  end,
  a.evidence_basis
from adjusted a
order by a.grade,a.total2 desc,a.pda_id;
$function$

