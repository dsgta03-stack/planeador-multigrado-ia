-- REFERENCE ONLY — original source recovered read-only. Review dependencies, grants, and security before LAB application.
CREATE OR REPLACE FUNCTION public.evaluate_pda_relevance_lab_v1(p_grades smallint[], p_problem text, p_context text DEFAULT ''::text, p_interests text DEFAULT ''::text, p_sessions integer DEFAULT 5, p_minutes integer DEFAULT 90, p_limit_per_grade integer DEFAULT 20)
 RETURNS TABLE(pda_id text, grade smallint, field text, content_official text, pda_official text, problem_direct_score numeric, context_score numeric, multigrade_score numeric, grade_score numeric, viability_score numeric, absolute_relevance numeric, relevance_label text, problem_gate_pass boolean, recommendation_status text, evidence_basis text)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
with problem_terms as (
  select coalesce(array_agg(distinct t), array[]::text[]) as terms
  from unnest(tsvector_to_array(to_tsvector('spanish', coalesce(p_problem,'')))) t
), context_terms as (
  select coalesce(array_agg(distinct t), array[]::text[]) as terms
  from unnest(tsvector_to_array(to_tsvector('spanish', coalesce(p_context,'')))) t
), base as (
  select c.*, p.fts, m.metadata_fts,
         pt.terms as pterms, ct.terms as cterms
  from public.retrieve_case_candidates_v3_problem_first(
    p_grades,p_problem,p_context,p_interests,greatest(1,least(p_limit_per_grade,50))
  ) c
  join public.pda p on p.pda_id=c.pda_id
  join public.pda_metadata m on m.pda_id=c.pda_id
  cross join problem_terms pt
  cross join context_terms ct
), coverage as (
  select b.*,
    case when cardinality(pterms)=0 then 0::numeric else
      (select count(*)::numeric/cardinality(pterms) from unnest(pterms) x where x = any(tsvector_to_array(b.fts))) end as problem_official_cov,
    case when cardinality(pterms)=0 then 0::numeric else
      (select count(*)::numeric/cardinality(pterms) from unnest(pterms) x where x = any(tsvector_to_array(b.metadata_fts))) end as problem_metadata_cov,
    case when cardinality(cterms)=0 then 0::numeric else
      (select count(*)::numeric/cardinality(cterms) from unnest(cterms) x where x = any(tsvector_to_array(b.fts))) end as context_official_cov,
    case when cardinality(cterms)=0 then 0::numeric else
      (select count(*)::numeric/cardinality(cterms) from unnest(cterms) x where x = any(tsvector_to_array(b.metadata_fts))) end as context_metadata_cov
  from base b
), scored as (
  select c.*,
    round(35 * least(1::numeric,
      0.60*c.problem_official_cov
      + 0.20*c.problem_metadata_cov
      + 0.20*least(1::numeric, ((c.problem_official_rank + 0.5*c.problem_metadata_rank)::numeric / 4))
    ),1) as a_score,
    round(20 * least(1::numeric,
      0.70*c.context_official_cov + 0.30*c.context_metadata_cov
    ),1) as b_score,
    case when c.multigrade_potential='Alto' then 20::numeric else 14::numeric end as c_score,
    15::numeric as d_score,
    case
      when greatest(1,p_sessions) >= 5 and greatest(15,p_minutes) >= 60 then 10::numeric
      when greatest(1,p_sessions) >= 3 then 8::numeric
      else 6::numeric
    end as e_score
  from coverage c
), final as (
  select s.*,
    round(least(100::numeric, s.a_score+s.b_score+s.c_score+s.d_score+s.e_score),1) as total,
    (s.a_score >= 12) as gate_ok
  from scored s
)
select
  f.pda_id,f.grade,f.field,f.content_official,f.pda_official,
  f.a_score,f.b_score,f.c_score,f.d_score,f.e_score,f.total,
  case
    when not f.gate_ok then 'No recomendado'
    when f.total >= 90 then 'Excepcional'
    when f.total >= 80 then 'Alta'
    when f.total >= 70 then 'Media'
    when f.total >= 60 then 'Débil'
    else 'No recomendado'
  end,
  f.gate_ok,
  case
    when not f.gate_ok then 'SIN_VINCULACION_DIRECTA_SUFICIENTE'
    when f.total >= 70 then 'RECOMENDADO'
    when f.total >= 60 then 'REVISAR'
    else 'NO_RECOMENDADO'
  end,
  f.evidence_basis
from final f
order by f.grade, f.total desc, f.problem_official_rank desc, f.pda_id;
$function$

