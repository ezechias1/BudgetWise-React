-- Instant bank updates (test copy for now), all additive.
-- 1. income_entries can hold money that came in through a linked bank
--    (source plaid/saltedge), with external_id so the same deposit is never
--    added twice.
-- 2. linked_accounts gets the bank's own brand colour and logo, so each card
--    looks like that bank.
--
-- Rollback:
--   drop index if exists public.income_entries_user_external_uniq;
--   alter table public.income_entries drop column if exists external_id;
--   alter table public.income_entries drop constraint income_entries_source_check;
--   alter table public.income_entries add constraint income_entries_source_check
--     check (source in ('manual','migrated','stokvel','csv','mono','payout'));
--   alter table public.linked_accounts drop column if exists brand_color, drop column if exists logo;
alter table public.income_entries add column if not exists external_id text;
create unique index if not exists income_entries_user_external_uniq
  on public.income_entries (user_id, external_id) where external_id is not null;
alter table public.income_entries drop constraint if exists income_entries_source_check;
alter table public.income_entries add constraint income_entries_source_check
  check (source in ('manual','migrated','stokvel','csv','mono','payout','plaid','saltedge'));
alter table public.linked_accounts
  add column if not exists brand_color text,
  add column if not exists logo text;
