-- Pilot: bill suggestions a person hid with X ("don't suggest this again").
-- New table only; nothing existing is changed. One row per hidden name, per
-- person and account type. Each person can only see, add and remove their own
-- rows. Rows go when the person's account is deleted.
create table if not exists public.bill_suggestion_dismissals (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_mode text not null default 'personal'
    check (account_mode in ('personal', 'family', 'business')),
  name_key text not null check (char_length(name_key) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (user_id, account_mode, name_key)
);

alter table public.bill_suggestion_dismissals enable row level security;

revoke all on public.bill_suggestion_dismissals from anon, authenticated;
grant select, insert, delete on public.bill_suggestion_dismissals to authenticated;

create policy bill_suggestion_dismissals_select_own on public.bill_suggestion_dismissals
  for select to authenticated using (user_id = (select auth.uid()));
create policy bill_suggestion_dismissals_insert_own on public.bill_suggestion_dismissals
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy bill_suggestion_dismissals_delete_own on public.bill_suggestion_dismissals
  for delete to authenticated using (user_id = (select auth.uid()));
