-- Private lookup for instant bank updates (test copy for now).
-- When Plaid or Salt Edge says "this bank has new payments", the message only
-- names its own id (Plaid item_id, Salt Edge customer_id). This table maps that
-- id to the BudgetWise person. Plaid's access token is kept here too, so the
-- server can fetch the new payments.
--
-- Private: RLS on with no policies, and no grants to app users, so only the
-- server (service role) can read or write it. People can't see it in the app.
--
-- Rollback: drop table public.bank_links_private;
create table if not exists public.bank_links_private (
  provider text not null check (provider in ('plaid', 'saltedge')),
  ref text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  access_token text,
  created_at timestamptz not null default now(),
  primary key (provider, ref)
);
create index if not exists bank_links_private_user_idx on public.bank_links_private (user_id);
alter table public.bank_links_private enable row level security;
revoke all on public.bank_links_private from anon, authenticated;
