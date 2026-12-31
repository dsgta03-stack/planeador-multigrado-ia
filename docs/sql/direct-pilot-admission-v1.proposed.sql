-- LAB only. Apply through the authorized change procedure after checking the project ref.
begin;
create schema if not exists multiplan_direct;
revoke all on schema multiplan_direct from public, anon, authenticated;

create table if not exists multiplan_direct.dispatch (
  id uuid primary key,
  owner_id uuid not null,
  stage text not null check (stage in ('authoring','curriculum','methodology')),
  run_id uuid,
  sequence integer not null check (sequence between 0 and 4),
  input_hash text,
  started_at timestamptz not null,
  lease_until timestamptz not null,
  finished_at timestamptz,
  job_closed_at timestamptz,
  http_status integer,
  total_tokens integer,
  unique (run_id, sequence)
);
create index if not exists direct_dispatch_period on multiplan_direct.dispatch (started_at desc);
create index if not exists direct_dispatch_owner_period on multiplan_direct.dispatch (owner_id, started_at desc);
create index if not exists direct_dispatch_active on multiplan_direct.dispatch (lease_until) where job_closed_at is null;
alter table multiplan_direct.dispatch enable row level security;
revoke all on multiplan_direct.dispatch from public, anon, authenticated;

create or replace function public.multiplan_direct_reserve_v1(
  p_id uuid, p_owner uuid, p_stage text, p_run uuid, p_sequence integer,
  p_teacher integer, p_global integer, p_calls integer, p_teacher_calls integer, p_seconds integer
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  t timestamptz;
  fingerprint text;
  n integer;
  own integer;
  duplicate uuid;
begin
  if p_id is null or p_owner is null or p_stage not in ('authoring','curriculum','methodology')
    or p_sequence not between 0 and 4 or (p_stage = 'authoring') <> (p_run is not null)
    or least(p_teacher,p_global,p_calls,p_teacher_calls,p_seconds) < 1
    or p_seconds > 86400 then
    raise exception 'DIRECT_INVALID_BUDGET';
  end if;
  -- Every reservation, across workers and stages, tests capacity in one transaction.
  perform pg_advisory_xact_lock(72203152);
  t := clock_timestamp();
  if p_run is not null then
    select request_hash into fingerprint from public.plan_runs
     where run_id = p_run and user_id = p_owner and status = 'GENERATING'
       and input_json ->> 'direct_version' = 'MULTIPLAN_DIRECT_LAB_V1';
    if fingerprint is null then return jsonb_build_object('code','REJECTED'); end if;
    if exists (select 1 from multiplan_direct.dispatch where run_id=p_run and sequence=p_sequence)
      then return jsonb_build_object('code','DUPLICATE'); end if;
    select d.run_id into duplicate from multiplan_direct.dispatch d
      join public.plan_runs r on r.run_id=d.run_id and r.user_id=p_owner
      where d.owner_id=p_owner and d.run_id<>p_run and d.input_hash=fingerprint
        and r.status='GENERATING' order by d.started_at desc limit 1;
    if duplicate is not null then return jsonb_build_object('code','EQUIVALENT','run_id',duplicate); end if;
  end if;
  if p_run is null or p_sequence=0 then
    select count(*), count(*) filter (where owner_id=p_owner) into n, own
      from multiplan_direct.dispatch where job_closed_at is null and lease_until>t and sequence=0;
    if n>=p_global then return jsonb_build_object('code','GLOBAL_LIMIT'); end if;
    if own>=p_teacher then return jsonb_build_object('code','TEACHER_LIMIT'); end if;
  elsif not exists(select 1 from multiplan_direct.dispatch
      where owner_id=p_owner and run_id=p_run and sequence=0 and job_closed_at is null and lease_until>t) then
    return jsonb_build_object('code','REJECTED');
  end if;
  select count(*), count(*) filter (where owner_id=p_owner) into n, own
    from multiplan_direct.dispatch where started_at > t-make_interval(secs=>p_seconds);
  if n>=p_calls then return jsonb_build_object('code','PERIOD_LIMIT'); end if;
  if own>=p_teacher_calls then return jsonb_build_object('code','TEACHER_PERIOD_LIMIT'); end if;
  insert into multiplan_direct.dispatch
    (id,owner_id,stage,run_id,sequence,input_hash,started_at,lease_until)
    values (p_id,p_owner,p_stage,p_run,p_sequence,fingerprint,t,t+interval '4 minutes');
  return jsonb_build_object('code','ADMITTED');
end $$;

create or replace function public.multiplan_direct_finish_v1(p_id uuid, p_status integer, p_tokens integer, p_close boolean)
returns boolean language sql security definer set search_path = pg_catalog as $$
 with updated as (
   update multiplan_direct.dispatch set finished_at=coalesce(finished_at,clock_timestamp()),
      http_status=coalesce(http_status,p_status),total_tokens=coalesce(total_tokens,p_tokens),
      job_closed_at=case when p_close then coalesce(job_closed_at,clock_timestamp()) else job_closed_at end
   where id=p_id returning 1
 ) select exists(select 1 from updated)
$$;

create or replace function public.multiplan_direct_progress_v1(p_owner uuid, p_run uuid)
returns jsonb language sql security definer set search_path = pg_catalog as $$
 select coalesce((
  select jsonb_build_object('state',
    case when exists(select 1 from multiplan_direct.dispatch lead where lead.run_id=p_run and lead.owner_id=p_owner and lead.sequence=0 and lead.job_closed_at is null and lead.lease_until>clock_timestamp()) then 'DISPATCHING'
         else 'DISPATCH_RECORDED' end,
    'started_at', started_at, 'status', http_status)
  from multiplan_direct.dispatch where owner_id=p_owner and run_id=p_run
  order by sequence desc limit 1
 ), '{"state":"NOT_DISPATCHED"}'::jsonb)
$$;

revoke all on function public.multiplan_direct_reserve_v1(uuid,uuid,text,uuid,integer,integer,integer,integer,integer,integer),
 public.multiplan_direct_finish_v1(uuid,integer,integer,boolean), public.multiplan_direct_progress_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.multiplan_direct_reserve_v1(uuid,uuid,text,uuid,integer,integer,integer,integer,integer,integer),
 public.multiplan_direct_finish_v1(uuid,integer,integer,boolean), public.multiplan_direct_progress_v1(uuid,uuid) to service_role;
commit;
