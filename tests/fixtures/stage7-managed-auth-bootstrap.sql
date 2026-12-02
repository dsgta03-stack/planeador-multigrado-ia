-- Synthetic bootstrap ONLY, executed by the disposable cluster administrator.
-- Installer can use Auth, but cannot delegate its privileges.
create role synthetic_auth_admin nologin;
create schema auth authorization synthetic_auth_admin;
set role synthetic_auth_admin;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
 (current_setting('request.jwt.claims',true)::jsonb->>'sub')),'')::uuid
$$;
revoke all on schema auth from public;
revoke all on function auth.uid() from public;
grant usage on schema auth to stage7_installer,authenticated;
grant execute on function auth.uid() to stage7_installer,authenticated;
grant references(id) on auth.users to stage7_installer;
reset role;
set role stage7_installer;
create table public.plan_runs(run_id uuid primary key,user_id uuid references auth.users(id) on delete set null);
alter table public.plan_runs enable row level security;
create policy own_read on public.plan_runs for select to authenticated
 using(auth.uid() is not null and user_id=auth.uid());
grant select on public.plan_runs to authenticated;
create table public.unrelated_sentinel(value text);
insert into public.unrelated_sentinel values('preserve');
reset role;
