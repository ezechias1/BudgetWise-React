-- South African bank linking with Banklink (test copy for now). Additive only.
-- 1. banklink_links: a private list of who linked which bank. RLS on with no
--    policies and no grants, so only the server can read or write it. Bank
--    logins are NOT here: Banklink holds them, locked with our key.
-- 2. Payments and money in can say they came from Banklink. Every value that
--    was allowed before is still allowed.
--
-- Rollback (after removing any rows with source 'banklink'):
--   drop table public.banklink_links;
--   alter table public.expenses drop constraint expenses_source_check;
--   alter table public.expenses add constraint expenses_source_check
--     check (source in ('manual','csv','mono','alert','stokvel','plaid','saltedge'));
--   alter table public.income_entries drop constraint income_entries_source_check;
--   alter table public.income_entries add constraint income_entries_source_check
--     check (source in ('manual','migrated','stokvel','csv','mono','payout','plaid','saltedge'));
create table public.banklink_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bank_id text not null check (bank_id in ('fnb', 'standard_bank', 'nedbank', 'capitec')),
  mode text not null default 'personal' check (mode in ('personal', 'family', 'business')),
  status text not null default 'pending' check (status in ('pending', 'linked', 'needs_login')),
  request_id text unique,            -- Banklink's id for the open sign-in page
  profile_id text unique,            -- Banklink's id for the saved bank link
  last_day date,                     -- South African day of the last good fetch
  last_try_at timestamptz,           -- stops two fetches at once
  last_error text,                   -- short code only, never a bank message
  open_job text,                     -- a fetch whose answer still has to be collected
  seen jsonb not null default '[]',  -- payments already handled in the last days
  lang text not null default 'en' check (lang in ('en', 'fr', 'de')),
  created_at timestamptz not null default now()
);
create index banklink_links_user_idx on public.banklink_links (user_id);
alter table public.banklink_links enable row level security;
revoke all on public.banklink_links from anon, authenticated;

alter table public.expenses drop constraint expenses_source_check;
alter table public.expenses add constraint expenses_source_check
  check (source in ('manual','csv','mono','alert','stokvel','plaid','saltedge','banklink'));
alter table public.income_entries drop constraint income_entries_source_check;
alter table public.income_entries add constraint income_entries_source_check
  check (source in ('manual','migrated','stokvel','csv','mono','payout','plaid','saltedge','banklink'));
