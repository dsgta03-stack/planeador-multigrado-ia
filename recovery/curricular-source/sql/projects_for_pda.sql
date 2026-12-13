-- REFERENCE ONLY — original source recovered read-only. Review dependencies, grants, and security before LAB application.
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
$function$

