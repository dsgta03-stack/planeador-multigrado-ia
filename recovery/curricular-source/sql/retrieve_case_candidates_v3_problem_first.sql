-- REFERENCE ONLY — original source recovered read-only. Review dependencies, grants, and security before LAB application.
CREATE OR REPLACE FUNCTION public.retrieve_case_candidates_v3_problem_first(p_grades smallint[], p_problem text, p_context text DEFAULT ''::text, p_interests text DEFAULT ''::text, p_limit_per_grade integer DEFAULT 20)
 RETURNS TABLE(pda_id text, phase smallint, grade smallint, field text, content_official text, pda_official text, problem_official_rank real, problem_metadata_rank real, context_rank real, interest_rank real, combined_rank real, evidence_basis text, semantic_domains text[], cognitive_actions text[], potential_axes text[], multigrade_potential text, metadata_version text, review_status text, linked_projects jsonb)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
with q as (
  select
    case when nullif(trim(p_problem),'') is null then null::tsquery
         else websearch_to_tsquery('spanish', regexp_replace(trim(p_problem), '[[:space:]]+', ' OR ', 'g')) end as qp,
    case when nullif(trim(p_context),'') is null then null::tsquery
         else websearch_to_tsquery('spanish', regexp_replace(trim(p_context), '[[:space:]]+', ' OR ', 'g')) end as qc,
    case when nullif(trim(p_interests),'') is null then null::tsquery
         else websearch_to_tsquery('spanish', regexp_replace(trim(p_interests), '[[:space:]]+', ' OR ', 'g')) end as qi
), scored as (
  select
    p.pda_id,p.phase,p.grade,p.field,p.content_official,p.pda_official,
    case when q.qp is not null and p.fts @@ q.qp then ts_rank_cd(p.fts,q.qp) else 0::real end as po,
    case when q.qp is not null and m.metadata_fts @@ q.qp then ts_rank_cd(m.metadata_fts,q.qp) else 0::real end as pm,
    (
      case when q.qc is not null and p.fts @@ q.qc then ts_rank_cd(p.fts,q.qc) else 0::real end
      + 0.30 * case when q.qc is not null and m.metadata_fts @@ q.qc then ts_rank_cd(m.metadata_fts,q.qc) else 0::real end
    )::real as cr,
    case when q.qi is not null and m.metadata_fts @@ q.qi then ts_rank_cd(m.metadata_fts,q.qi) else 0::real end as ir,
    m.semantic_domains,m.cognitive_actions,m.potential_axes,m.multigrade_potential,m.metadata_version,m.review_status
  from public.pda p
  join public.pda_metadata m on m.pda_id=p.pda_id
  cross join q
  where p.active=true
    and p.verification_status='Verificado'
    and p.grade=any(p_grades)
), problem_candidates as (
  select s.*,
    (
      2.20*s.po
      + 0.70*s.pm
      + 0.10*s.cr
      + 0.05*s.ir
    )::real as total_score
  from scored s
  where s.po>0 or s.pm>0
), ranked as (
  select pc.*,
    row_number() over (
      partition by pc.grade
      order by pc.total_score desc, pc.po desc, pc.pm desc, pc.pda_id
    ) as rn
  from problem_candidates pc
)
select
  r.pda_id,r.phase,r.grade,r.field,r.content_official,r.pda_official,
  r.po,r.pm,r.cr,r.ir,r.total_score,
  case
    when r.po>0 then 'problema:oficial'
    when r.pm>0 then 'problema:metadata'
    else 'problema'
  end,
  r.semantic_domains,r.cognitive_actions,r.potential_axes,r.multigrade_potential,r.metadata_version,r.review_status,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'project_id',pr.project_id,'name',pr.name,'book',pr.book,'scenario',pr.scenario,
      'start_page',pr.start_page,'end_page',pr.end_page,
      'verification_status',pr.verification_status,'verification_type',pp.verification_type
    ) order by pr.project_id)
    from public.project_pda pp
    join public.projects_ltg pr on pr.project_id=pp.project_id and pr.active=true
    where pp.pda_id=r.pda_id and pp.active=true
  ),'[]'::jsonb)
from ranked r
where r.rn <= greatest(1,least(p_limit_per_grade,50))
order by r.grade,r.total_score desc,r.pda_id;
$function$

