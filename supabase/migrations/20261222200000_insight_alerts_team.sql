-- Insight alerts: copy in everyone who can sign in to Insight (task 23, 22 Dec).
-- Staff = budgetwise_admin (the founder) or insight_access (people he adds in
-- Insight). They get each alert as CC; hello@budgetwiseglobal.com stays the To.
-- Switched by ops_state.alerts_team (false until the founder says yes).

alter table public.ops_state add column if not exists alerts_team boolean not null default false;

create or replace function public.ops_alert_recipients()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct lower(u.email)), '{}')
    from auth.users u
   where u.deleted_at is null
     and u.email is not null
     and u.email_confirmed_at is not null
     and (u.banned_until is null or u.banned_until < now())
     and (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true'
       or coalesce(u.raw_app_meta_data->>'insight_access', '') = 'true');
$$;
revoke all on function public.ops_alert_recipients() from public, anon, authenticated;
grant execute on function public.ops_alert_recipients() to service_role;
