-- Bill reminders (phone alerts). Applied to the live database on 17 Dec 2026 with the owner's yes.
--
-- 1. Each person's choice of 1, 2 or 3 days' warning (2 by default).
--    Additive: existing rows get 2, nothing else in user_settings changes.
--    People already read and update their own row (existing policies).
alter table public.user_settings
  add column if not exists bill_reminder_days smallint not null default 2
  check (bill_reminder_days between 1 and 3);

-- 2. One row per reminder sent, so each one goes out once only.
--    Only the server function uses it: no access for app users at all.
create table if not exists public.bill_reminder_log (
  bill_id    uuid not null references public.bills(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  due_date   date not null,
  kind       text not null check (kind in ('before', 'due_day')),
  sent_at    timestamptz not null default now(),
  primary key (bill_id, due_date, kind)
);
create index if not exists bill_reminder_log_sent_at_idx on public.bill_reminder_log (sent_at);
create index if not exists bill_reminder_log_user_id_idx on public.bill_reminder_log (user_id);
alter table public.bill_reminder_log enable row level security;
revoke all on public.bill_reminder_log from anon, authenticated;

-- Undo: alter table public.user_settings drop column bill_reminder_days;
--       drop table public.bill_reminder_log;
