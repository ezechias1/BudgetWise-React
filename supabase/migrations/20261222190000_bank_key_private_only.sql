-- Bank access keys live only in bank_links_private (server-only).
-- linked_accounts.plaid_access_token now holds "plaid:<item id>" for Plaid
-- banks: a plain reference with no access in it. Also keeps the person's
-- language for bank alerts.
--
-- Rollback: alter table public.bank_links_private drop column lang;
--   (any "plaid:<item>" rows can be pointed back at the key with
--    update linked_accounts la set plaid_access_token = b.access_token
--    from bank_links_private b where la.plaid_access_token = 'plaid:' || b.ref;)

alter table public.bank_links_private
  add column if not exists lang text not null default 'en'
  check (lang in ('en', 'fr', 'de'));

-- Any Plaid row still holding the key itself: swap it for the reference.
update public.linked_accounts la
   set plaid_access_token = 'plaid:' || b.ref
  from public.bank_links_private b
 where b.provider = 'plaid'
   and la.plaid_access_token = b.access_token;
