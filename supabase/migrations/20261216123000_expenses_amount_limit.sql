-- Refuse absurd expense amounts (same ceiling as bills). NOT VALID: new and
-- edited rows are checked; existing rows are left exactly as they are.
alter table public.expenses
  add constraint expenses_amount_limit check (abs(amount) < 100000000) not valid;
