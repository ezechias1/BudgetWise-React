-- Insight email alerts: switch ON, and how to switch OFF again.
-- Run the ON block only after the founder says yes.

-- ===== ON =====
-- From now on, new problems and feedback get emailed.
update public.ops_state set alerts_since = now() where id = 1;
-- Problems that already exist (and any "came back" they already had) are known.
insert into public.ops_alerts (ref, kind, status)
select 'p:' || id || ':' || came_back, 'problem', 'baseline' from public.ops_problems
on conflict (ref) do nothing;
-- User milestones already passed (e.g. 10, 20, 30) are known.
insert into public.ops_alerts (ref, kind, status)
select 'u:' || m, 'users', 'baseline'
  from generate_series(10, (select (count(*) / 10) * 10 from public.insight_counted_users())::int, 10) m
on conflict (ref) do nothing;
-- If it is already past 08:00 in South Africa, today's summary is skipped; the first comes tomorrow 08:00.
insert into public.ops_alerts (ref, kind, status)
select 's:' || to_char(now() at time zone 'Africa/Johannesburg', 'YYYY-MM-DD'), 'summary', 'baseline'
 where extract(hour from now() at time zone 'Africa/Johannesburg') >= 8
on conflict (ref) do nothing;
-- Every 10 minutes, 5 minutes after Insight's own check (ops-collect).
select cron.schedule('insight-alerts', '5-55/10 * * * *', 'select public.invoke_insight_alerts();');

-- ===== OFF (rollback) =====
-- select cron.unschedule('insight-alerts');
-- update public.ops_state set alerts_since = null where id = 1;
-- Full removal: drop function public.invoke_insight_alerts(); drop function public.ops_alerts_cleanup();
--   drop table public.ops_alerts; alter table public.ops_state drop column alerts_since;
--   and delete the insight-alerts edge function.

-- ===== Team CC (migration 20261222200000_insight_alerts_team) =====
-- ON:  update public.ops_state set alerts_team = true where id = 1;
-- OFF: update public.ops_state set alerts_team = false where id = 1;
