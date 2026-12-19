-- Bank links for the USA/Canada (Plaid) and Germany (Salt Edge), test copy.
-- Lets expenses fetched from those banks say where they came from.
-- Additive only: every existing value is still allowed.
-- Rollback: put the list back to manual, csv, mono, alert, stokvel
-- (only after removing any rows with source plaid or saltedge).
alter table public.expenses drop constraint expenses_source_check;
alter table public.expenses add constraint expenses_source_check check (source = any (array['manual'::text, 'csv'::text, 'mono'::text, 'alert'::text, 'stokvel'::text, 'plaid'::text, 'saltedge'::text]));
