-- REFERENCE ONLY — original source recovered read-only. Review dependencies, grants, and security before LAB application.
CREATE OR REPLACE FUNCTION public.evaluate_pda_relevance_lab_v2(p_grades smallint[], p_problem text, p_context text DEFAULT ''::text, p_interests text DEFAULT ''::text, p_sessions integer DEFAULT 5, p_minutes integer DEFAULT 90, p_limit_per_grade integer DEFAULT 20)
 RETURNS TABLE(pda_id text, grade smallint, field text, content_official text, pda_official text, problem_direct_score numeric, context_score numeric, multigrade_score numeric, grade_score numeric, viability_score numeric, absolute_relevance numeric, relevance_label text, problem_gate_pass boolean, recommendation_status text, evidence_basis text)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
with corpus as (
  select count(*)::numeric as n from public.pda where active=true and verification_status='Verificado'
), raw_problem_terms as (
  select distinct t
  from unnest(tsvector_to_array(to_tsvector('spanish', coalesce(p_problem,'')))) t
), problem_term_stats as (
  select rpt.t,
         count(*) filter(where rpt.t = any(tsvector_to_array(p.fts)))::numeric as df_official,
         count(*) filter(where rpt.t = any(tsvector_to_array(m.metadata_fts)))::numeric as df_metadata
  from raw_problem_terms rpt
  cross join public.pda p
  join public.pda_metadata m on m.pda_id=p.pda_id
  where p.active=true and p.verification_status='Verificado'
  group by rpt.t
), problem_weights as (
  select pts.t,
         case when pts.df_official>0 then ln((c.n+1)/(pts.df_official+1))+1 else 0 end as w_official,
         case when pts.df_metadata>0 then ln((c.n+1)/(pts.df_metadata+1))+1 else 0 end as w_metadata
  from problem_term_stats pts cross join corpus c
), raw_context_terms as (
  select distinct t
  from unnest(tsvector_to_array(to_tsvector('spanish', coalesce(p_context,'')))) t
), context_term_stats as (
  select rct.t,
         count(*) filter(where rct.t = any(tsvector_to_array(p.fts)))::numeric as df_official,
         count(*) filter(where rct.t = any(tsvector_to_array(m.metadata_fts)))::numeric as df_metadata
  from raw_context_terms rct
  cross join public.pda p
  join public.pda_metadata m on m.pda_id=p.pda_id
  where p.active=true and p.verification_status='Verificado'
  group by rct.t
), context_weights as (
  select cts.t,
         case when cts.df_official>0 then ln((c.n+1)/(cts.df_official+1))+1 else 0 end as w_official,
         case when cts.df_metadata>0 then ln((c.n+1)/(cts.df_metadata+1))+1 else 0 end as w_metadata
  from context_term_stats cts cross join corpus c
), base as (
  select c.*, p.fts, m.metadata_fts
  from public.retrieve_case_candidates_v3_problem_first(
    p_grades,p_problem,p_context,p_interests,greatest(1,least(p_limit_per_grade,50))
  ) c
  join public.pda p on p.pda_id=c.pda_id
  join public.pda_metadata m on m.pda_id=c.pda_id
), weighted as (
  select b.*,
    coalesce((select sum(pw.w_official) filter(where pw.t = any(tsvector_to_array(b.fts))) / nullif(sum(pw.w_official) filter(where pw.w_official>0),0) from problem_weights pw),0) as problem_official_cov,
    coalesce((select sum(pw.w_metadata) filter(where pw.t = any(tsvector_to_array(b.metadata_fts))) / nullif(sum(pw.w_metadata) filter(where pw.w_metadata>0),0) from problem_weights pw),0) as problem_metadata_cov,
    coalesce((select sum(cw.w_official) filter(where cw.t = any(tsvector_to_array(b.fts))) / nullif(sum(cw.w_official) filter(where cw.w_official>0),0) from context_weights cw),0) as context_official_cov,
    coalesce((select sum(cw.w_metadata) filter(where cw.t = any(tsvector_to_array(b.metadata_fts))) / nullif(sum(cw.w_metadata) filter(where cw.w_metadata>0),0) from context_weights cw),0) as context_metadata_cov
  from base b
), scored as (
  select w.*,
    round(35 * least(1::numeric,
      0.72*w.problem_official_cov
      + 0.18*w.problem_metadata_cov
      + 0.10*least(1::numeric, ((w.problem_official_rank + 0.5*w.problem_metadata_rank)::numeric / 4))
    ),1) as a_score,
    round(20 * least(1::numeric,
      0.75*w.context_official_cov + 0.25*w.context_metadata_cov
    ),1) as b_score,
    case when w.multigrade_potential='Alto' then 20::numeric else 14::numeric end as c_score,
    15::numeric as d_score,
    case
      when greatest(1,p_sessions) >= 5 and greatest(15,p_minutes) >= 60 then 10::numeric
      when greatest(1,p_sessions) >= 3 then 8::numeric
      else 6::numeric
    end as e_score
  from weighted w
), final as (
  select s.*,
    round(least(100::numeric,s.a_score+s.b_score+s.c_score+s.d_score+s.e_score),1) as total,
    (s.a_score >= 10) as gate_ok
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
order by f.grade,f.total desc,f.problem_official_rank desc,f.pda_id;
$function$

