-- PROPOSED LAB-only install of recovered curricular search routines.
-- Target project: uttzuegoegquowakyfoh. NOT EXECUTED.
-- Requires the verified pda_metadata LAB migration and validated source catalog import first.
-- v1 is intentionally omitted: v4 calls v3 -> v2 -> retrieve_case_candidates_v3_problem_first.
BEGIN;
DO $r5_preflight$ BEGIN
    IF current_setting('multiplan.target_project_ref',true) IS DISTINCT FROM 'uttzuegoegquowakyfoh' THEN RAISE EXCEPTION 'R5_LAB_TARGET_MARKER_REQUIRED'; END IF;
    IF to_regprocedure('public.retrieve_case_candidates_v3_problem_first(smallint[],text,text,text,integer)') IS NOT NULL THEN RAISE EXCEPTION 'R5_EXISTING_FUNCTION_REQUIRES_REVIEW:retrieve_case_candidates_v3_problem_first'; END IF;
    IF to_regprocedure('public.evaluate_pda_relevance_lab_v2(smallint[],text,text,text,integer,integer,integer)') IS NOT NULL THEN RAISE EXCEPTION 'R5_EXISTING_FUNCTION_REQUIRES_REVIEW:evaluate_pda_relevance_lab_v2'; END IF;
    IF to_regprocedure('public.evaluate_pda_relevance_lab_v3(smallint[],text,text,text,integer,integer,integer)') IS NOT NULL THEN RAISE EXCEPTION 'R5_EXISTING_FUNCTION_REQUIRES_REVIEW:evaluate_pda_relevance_lab_v3'; END IF;
    IF to_regprocedure('public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer)') IS NOT NULL THEN RAISE EXCEPTION 'R5_EXISTING_FUNCTION_REQUIRES_REVIEW:evaluate_pda_relevance_lab_v4'; END IF;
    IF to_regprocedure('public.projects_for_pda(text[])') IS NOT NULL THEN RAISE EXCEPTION 'R5_EXISTING_FUNCTION_REQUIRES_REVIEW:projects_for_pda'; END IF;

    IF to_regclass('public.pda') IS NULL THEN RAISE EXCEPTION 'R5_REQUIRED_TABLE_MISSING:pda'; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.pda'::regclass) THEN RAISE EXCEPTION 'R5_REQUIRED_RLS_DISABLED:pda'; END IF;
    IF has_table_privilege('anon','public.pda','SELECT') THEN RAISE EXCEPTION 'R5_ANON_SELECT_PRESENT:pda'; END IF;
    IF NOT has_table_privilege('authenticated','public.pda','SELECT') THEN RAISE EXCEPTION 'R5_AUTHENTICATED_SELECT_MISSING:pda'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='fts' AND udt_name='tsvector') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda.fts'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='pda_id' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda.pda_id'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='active' AND udt_name='bool') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda.active'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='verification_status' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda.verification_status'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda' AND column_name='grade' AND udt_name='int2') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda.grade'; END IF;

    IF to_regclass('public.pda_metadata') IS NULL THEN RAISE EXCEPTION 'R5_REQUIRED_TABLE_MISSING:pda_metadata'; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.pda_metadata'::regclass) THEN RAISE EXCEPTION 'R5_REQUIRED_RLS_DISABLED:pda_metadata'; END IF;
    IF has_table_privilege('anon','public.pda_metadata','SELECT') THEN RAISE EXCEPTION 'R5_ANON_SELECT_PRESENT:pda_metadata'; END IF;
    IF NOT has_table_privilege('authenticated','public.pda_metadata','SELECT') THEN RAISE EXCEPTION 'R5_AUTHENTICATED_SELECT_MISSING:pda_metadata'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_fts' AND udt_name='tsvector') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.metadata_fts'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='pda_id' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.pda_id'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='semantic_domains' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.semantic_domains'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='possible_problems' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.possible_problems'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='compatible_contexts' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.compatible_contexts'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='cognitive_actions' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.cognitive_actions'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='potential_interests' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.potential_interests'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='observable_support_needs' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.observable_support_needs'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='potential_axes' AND udt_name='_text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.potential_axes'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='multigrade_potential' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.multigrade_potential'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='search_text' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.search_text'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_version' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.metadata_version'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='review_status' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.review_status'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_origin' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:pda_metadata.metadata_origin'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pda_metadata' AND column_name='metadata_fts' AND is_generated='ALWAYS' AND generation_expression ILIKE '%to_tsvector%' AND generation_expression ILIKE '%search_text%') THEN RAISE EXCEPTION 'R5_REQUIRED_GENERATED_COLUMN_MISMATCH:pda_metadata.metadata_fts'; END IF;

    IF to_regclass('public.projects_ltg') IS NULL THEN RAISE EXCEPTION 'R5_REQUIRED_TABLE_MISSING:projects_ltg'; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.projects_ltg'::regclass) THEN RAISE EXCEPTION 'R5_REQUIRED_RLS_DISABLED:projects_ltg'; END IF;
    IF has_table_privilege('anon','public.projects_ltg','SELECT') THEN RAISE EXCEPTION 'R5_ANON_SELECT_PRESENT:projects_ltg'; END IF;
    IF NOT has_table_privilege('authenticated','public.projects_ltg','SELECT') THEN RAISE EXCEPTION 'R5_AUTHENTICATED_SELECT_MISSING:projects_ltg'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects_ltg' AND column_name='project_id' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:projects_ltg.project_id'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects_ltg' AND column_name='active' AND udt_name='bool') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:projects_ltg.active'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects_ltg' AND column_name='verification_status' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:projects_ltg.verification_status'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects_ltg' AND column_name='grade' AND udt_name='int2') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:projects_ltg.grade'; END IF;

    IF to_regclass('public.project_pda') IS NULL THEN RAISE EXCEPTION 'R5_REQUIRED_TABLE_MISSING:project_pda'; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.project_pda'::regclass) THEN RAISE EXCEPTION 'R5_REQUIRED_RLS_DISABLED:project_pda'; END IF;
    IF has_table_privilege('anon','public.project_pda','SELECT') THEN RAISE EXCEPTION 'R5_ANON_SELECT_PRESENT:project_pda'; END IF;
    IF NOT has_table_privilege('authenticated','public.project_pda','SELECT') THEN RAISE EXCEPTION 'R5_AUTHENTICATED_SELECT_MISSING:project_pda'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='project_pda' AND column_name='project_id' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:project_pda.project_id'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='project_pda' AND column_name='pda_id' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:project_pda.pda_id'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='project_pda' AND column_name='active' AND udt_name='bool') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:project_pda.active'; END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='project_pda' AND column_name='verification_type' AND udt_name='text') THEN RAISE EXCEPTION 'R5_REQUIRED_COLUMN_TYPE_MISSING:project_pda.verification_type'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='pda_metadata' AND p.policyname='authenticated_read_metadata_for_verified_pda' AND p.cmd='SELECT' AND p.roles @> ARRAY['authenticated']::name[] AND p.qual ILIKE '%pda_id%' AND p.qual ILIKE '%active%' AND p.qual ILIKE '%verification_status%' AND p.qual ILIKE '%Verificado%') THEN RAISE EXCEPTION 'R5_PDA_METADATA_VERIFIED_AUTHENTICATED_POLICY_REQUIRED'; END IF;
    IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='pda_metadata') <> 1 THEN RAISE EXCEPTION 'R5_UNEXPECTED_PDA_METADATA_POLICY_PRESENT'; END IF;
    IF NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='public.pda_metadata'::regclass) THEN RAISE EXCEPTION 'R5_PDA_METADATA_RLS_MODE_MISMATCH'; END IF;
    IF (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.pda_metadata'::regclass) <> 'postgres' THEN RAISE EXCEPTION 'R5_PDA_METADATA_OWNER_MISMATCH'; END IF;
    IF has_table_privilege('service_role','public.pda_metadata','SELECT') THEN RAISE EXCEPTION 'R5_PDA_METADATA_SERVICE_ROLE_GRANT_PRESENT'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass AND conname='pda_metadata_pkey' AND contype='p' AND cardinality(conkey)=1 AND conkey[1]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.pda_metadata'::regclass AND attname='pda_id')) THEN RAISE EXCEPTION 'R5_PDA_METADATA_PRIMARY_KEY_MISMATCH'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pda_metadata'::regclass AND conname='pda_metadata_pda_id_fkey' AND contype='f' AND confdeltype='c' AND confrelid='public.pda'::regclass) THEN RAISE EXCEPTION 'R5_PDA_METADATA_FOREIGN_KEY_MISMATCH'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='pda_metadata' AND indexname='idx_pda_metadata_fts' AND indexdef ILIKE '%USING gin (metadata_fts)%') THEN RAISE EXCEPTION 'R5_PDA_METADATA_GIN_INDEX_MISSING'; END IF;
END $r5_preflight$;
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
$function$;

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
$function$;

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
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION public.projects_for_pda(p_pda_ids text[])
 RETURNS TABLE(project_id text, grade smallint, book text, scenario text, name text, start_page text, end_page text, pda_id text, verification_type text)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  select pr.project_id, pr.grade, pr.book, pr.scenario, pr.name, pr.start_page, pr.end_page,
         pp.pda_id, pp.verification_type
  from public.project_pda pp
  join public.projects_ltg pr on pr.project_id = pp.project_id and pr.active = true
  where pp.active = true and pp.pda_id = any(p_pda_ids)
  order by pr.grade, pr.project_id, pp.pda_id;
$function$;
ALTER FUNCTION public.retrieve_case_candidates_v3_problem_first(smallint[],text,text,text,integer) SECURITY INVOKER;
ALTER FUNCTION public.evaluate_pda_relevance_lab_v2(smallint[],text,text,text,integer,integer,integer) SECURITY INVOKER;
ALTER FUNCTION public.evaluate_pda_relevance_lab_v3(smallint[],text,text,text,integer,integer,integer) SECURITY INVOKER;
ALTER FUNCTION public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer) SECURITY INVOKER;
ALTER FUNCTION public.projects_for_pda(text[]) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.retrieve_case_candidates_v3_problem_first(smallint[],text,text,text,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.retrieve_case_candidates_v3_problem_first(smallint[],text,text,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.evaluate_pda_relevance_lab_v2(smallint[],text,text,text,integer,integer,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.evaluate_pda_relevance_lab_v2(smallint[],text,text,text,integer,integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.evaluate_pda_relevance_lab_v3(smallint[],text,text,text,integer,integer,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.evaluate_pda_relevance_lab_v3(smallint[],text,text,text,integer,integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.evaluate_pda_relevance_lab_v4(smallint[],text,text,text,integer,integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.projects_for_pda(text[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.projects_for_pda(text[]) TO authenticated;
COMMIT;
