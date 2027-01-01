-- LAB only. This file is a template used by build-direct-catalog-v6.mjs.
begin;
create table if not exists public.direct_catalog_v6_release (
  id text primary key, manifest_sha256 text not null check (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  integration_sha256 text not null check (integration_sha256 ~ '^[a-f0-9]{64}$')
);
create table if not exists public.direct_catalog_v6_source (
  release text not null references public.direct_catalog_v6_release(id),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  grade smallint not null check (grade between 1 and 6),
  filename text not null, title text not null, edition text, isbn text,
  page_count integer not null check (page_count>0),
  primary key(release,sha256)
);
create table if not exists public.direct_catalog_v6_unit (
  release text not null,
  id text not null, grade smallint not null check (grade between 1 and 6),
  kind text not null check (kind in ('PROJECT','ACTIVITY','REFERENCE','EXERCISE','READING')),
  book text not null, category text not null, title text not null,
  pdf_sha256 text not null,
  printed_start integer not null, printed_end integer not null,
  pdf_start integer not null, pdf_end integer not null,
  summary text not null check (length(summary)<=260),
  primary key(release,id,grade),
  foreign key(release,pdf_sha256) references public.direct_catalog_v6_source(release,sha256),
  check(printed_start>0 and printed_end>=printed_start and pdf_start>0 and pdf_end>=pdf_start)
);
create table if not exists public.direct_catalog_v6_link (
  release text not null references public.direct_catalog_v6_release(id),
  id text not null, pda_id text not null references public.pda(pda_id),
  grade smallint not null check (grade between 1 and 6),
  unit_id text, relation_type text not null, correspondence text not null,
  evidence_basis text not null, selectable boolean not null,
  primary key(release,id),
  foreign key(release,unit_id,grade) references public.direct_catalog_v6_unit(release,id,grade),
  check (not selectable or (unit_id is not null and correspondence in
   ('OFFICIAL_SEP_VERIFIED','CATALOG_V5_VERIFIED_PDF','PEDAGOGICALLY_VERIFIED_OFFLINE')))
);
create index if not exists direct_catalog_v6_link_lookup on public.direct_catalog_v6_link(release,pda_id,unit_id) where selectable;
create index if not exists direct_catalog_v6_unit_source on public.direct_catalog_v6_unit(release,pdf_sha256);

alter table public.direct_catalog_v6_release enable row level security;
alter table public.direct_catalog_v6_source enable row level security;
alter table public.direct_catalog_v6_unit enable row level security;
alter table public.direct_catalog_v6_link enable row level security;

revoke all on public.direct_catalog_v6_release, public.direct_catalog_v6_source, public.direct_catalog_v6_unit, public.direct_catalog_v6_link from public, anon, authenticated;
grant select on public.direct_catalog_v6_release, public.direct_catalog_v6_source, public.direct_catalog_v6_unit, public.direct_catalog_v6_link to authenticated;
drop policy if exists direct_v6_release_read on public.direct_catalog_v6_release;
create policy direct_v6_release_read on public.direct_catalog_v6_release for select to authenticated using (true);
drop policy if exists direct_v6_source_read on public.direct_catalog_v6_source;
create policy direct_v6_source_read on public.direct_catalog_v6_source for select to authenticated using (true);
drop policy if exists direct_v6_unit_read on public.direct_catalog_v6_unit;
create policy direct_v6_unit_read on public.direct_catalog_v6_unit for select to authenticated using (true);
drop policy if exists direct_v6_link_read on public.direct_catalog_v6_link;
create policy direct_v6_link_read on public.direct_catalog_v6_link for select to authenticated using (selectable);

-- p_choices=NULL returns option labels only. Supplied choices return exact allowlisted pairs.
create or replace function public.direct_catalog_v6_lookup(
  p_release text, p_pda_ids text[], p_choices jsonb default null
) returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 select jsonb_build_object('revision',r.integration_sha256,'options',coalesce((
  select jsonb_agg(to_jsonb(o) order by o.pda_id,o.id)
  from (
   select distinct on (l.pda_id,u.id)
     l.pda_id,u.id,u.grade,u.kind,u.book,u.category,u.title,
     u.printed_start,u.printed_end,u.pdf_start,u.pdf_end,u.pdf_sha256,
     l.correspondence,l.relation_type,
     case when p_choices is not null then u.summary end as summary
    from public.direct_catalog_v6_link l
    join public.direct_catalog_v6_unit u on (u.release,u.id,u.grade)=(l.release,l.unit_id,l.grade)
    join public.pda p on p.pda_id=l.pda_id and p.grade=l.grade and p.active
    where l.release=r.id and l.selectable and l.pda_id=any(p_pda_ids)
      and (p_choices is null or p_choices @> jsonb_build_array(jsonb_build_object('pda_id',l.pda_id,'id',u.id)))
    order by l.pda_id,u.id, case l.correspondence when 'OFFICIAL_SEP_VERIFIED' then 0
                     when 'CATALOG_V5_VERIFIED_PDF' then 1 else 2 end
   ) o
 ),'[]'::jsonb))
 from public.direct_catalog_v6_release r
 where r.id=p_release and cardinality(p_pda_ids)<=120
   and (p_choices is null or (jsonb_typeof(p_choices)='array' and jsonb_array_length(p_choices)<=24))
$$;
revoke all on function public.direct_catalog_v6_lookup(text,text[],jsonb) from public,anon;
grant execute on function public.direct_catalog_v6_lookup(text,text[],jsonb) to authenticated;

-- IMPORT_DATA
commit;
