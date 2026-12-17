-- Pilot features: payday, bills, setup and POPIA consent.
-- Applied to the live project on 16 Dec 2026 as "pilot_bills_payday_consent".
-- Additive only: four nullable columns on user_settings and one new
-- owner-only table. Safe to re-run.

-- 1. user_settings: payday, consent record, setup finished.
alter table public.user_settings
  add column if not exists payday_day smallint
    check (payday_day between 1 and 31),
  add column if not exists popia_consent_version text,
  add column if not exists popia_consent_at timestamptz,
  add column if not exists onboarding_done_at timestamptz;

comment on column public.user_settings.payday_day is
  'Day of the month the user is paid (1-31; past month end = last day). Null = calendar month.';
comment on column public.user_settings.popia_consent_version is
  'Version of the consent wording the user agreed to (POPIA). See POPIA_CONSENT_VERSION in the app.';
comment on column public.user_settings.popia_consent_at is
  'When the user agreed to that consent wording.';

-- 2. bills: regular outgoings with the day they go off.
create table if not exists public.bills (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid()
                    references auth.users (id) on delete cascade,
  account_mode    text not null default 'personal'
                    check (account_mode in ('personal', 'family', 'business')),
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  amount          numeric(12, 2) not null check (amount > 0 and amount < 100000000),
  due_day         smallint not null check (due_day between 1 and 31),
  category        text not null default 'Other' check (char_length(category) <= 60),
  last_paid_month text check (last_paid_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  created_at      timestamptz not null default now()
);

create index if not exists bills_user_mode_idx on public.bills (user_id, account_mode);

alter table public.bills enable row level security;

drop policy if exists "bills_select_own" on public.bills;
create policy "bills_select_own" on public.bills
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "bills_insert_own" on public.bills;
create policy "bills_insert_own" on public.bills
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "bills_update_own" on public.bills;
create policy "bills_update_own" on public.bills
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "bills_delete_own" on public.bills;
create policy "bills_delete_own" on public.bills
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.bills from anon, public;
grant select, insert, update, delete on public.bills to authenticated;
