-- Insight email alerts (task 23).
--
-- The insight-alerts edge function emails hello@budgetwiseglobal.com about:
--   * each new Maintenance problem (repeats of one error are one problem,
--     grouped by ops_problems.fingerprint), and again if a fixed one comes back
--   * each new feedback message
--   * every 10 counted users (counted the same way as Insight)
--   * a daily summary at 08:00 South Africa time
--
-- This migration only adds the record table, an on/off switch and the helper
-- that calls the function. It schedules nothing: alerts stay OFF until
-- ops_state.alerts_since is set and the 'insight-alerts' cron job is added
-- (see supabase/rollback/20261222_insight_alerts_golive.sql).

-- One row per email Insight decided to send (or held back). `ref` makes each
-- alert happen once: 'p:<problem id>:<came_back>', 'f:<feedback id>',
-- 'u:<milestone>', 's:<SA date>', or 'test:...' for hand-run tests.
create table if not exists public.ops_alerts (
  id         bigint generated always as identity primary key,
  ref        text not null unique,
  kind       text not null check (kind in ('problem', 'feedback', 'users', 'summary', 'test')),
  subject    text,
  status     text not null default 'sending'
             check (status in ('sending', 'sent', 'failed', 'capped', 'baseline')),
  error      text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists ops_alerts_created_idx on public.ops_alerts (created_at desc);
alter table public.ops_alerts enable row level security;
revoke all on public.ops_alerts from anon, authenticated;

-- The switch: null = alerts off. When set, only problems and feedback from
-- this moment on are emailed (older ones are already in Insight).
alter table public.ops_state add column if not exists alerts_since timestamptz;

-- Called by the 'insight-alerts' cron job once alerts are switched on.
create or replace function public.invoke_insight_alerts()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
  rid    bigint;
begin
  select decrypted_secret into secret
    from vault.decrypted_secrets where name = 'cron_invoke_secret';
  if secret is null then
    raise exception 'cron_invoke_secret missing from vault';
  end if;
  rid := net.http_post(
    url     := 'https://trkdlwukjyupvvcyzebf.supabase.co/functions/v1/insight-alerts',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', secret),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  begin
    insert into public.ops_http_calls (request_id, fn) values (rid, 'insight-alerts');
  exception when others then null;
  end;
end $$;
revoke all on function public.invoke_insight_alerts() from public, anon, authenticated;

-- Keep the record small.
create or replace function public.ops_alerts_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ops_alerts
   where created_at < now() - interval '120 days'
     and kind in ('summary', 'test');
$$;
revoke all on function public.ops_alerts_cleanup() from public, anon, authenticated;
grant execute on function public.ops_alerts_cleanup() to service_role;
