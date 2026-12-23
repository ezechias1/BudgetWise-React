-- ============================================================
-- Shared Family bills.
--
-- Applied 17 Dec 2026 with the owner's yes ("Yes, go ahead").
--
-- Until now a bill belonged only to the person who added it, so a partner
-- in the same Family never saw the rent and couldn't mark it paid. Family
-- bills now carry the household's group_id, the same way Family expenses
-- already do (see 20260812000002_shared_family_ledger.sql), and every
-- approved member of that household can see, edit, mark paid and delete
-- them.
--
-- Personal and Business bills are untouched: still owner-only.
-- ============================================================

alter table bills
  add column if not exists group_id uuid references family_groups(id) on delete set null;

create index if not exists bills_family_group_idx
  on bills (group_id)
  where account_mode = 'family';

-- Read, edit and delete for household members. Reuses the Family ledger's
-- helper: true only when the row is Family-mode, has a group, and the caller
-- is an approved member of that group. Additive to the existing owner
-- policies.
drop policy if exists bills_select_family on bills;
create policy bills_select_family
  on bills for select to authenticated
  using (can_read_family_expense(group_id, account_mode));

drop policy if exists bills_update_family on bills;
create policy bills_update_family
  on bills for update to authenticated
  using (can_read_family_expense(group_id, account_mode))
  with check (can_read_family_expense(group_id, account_mode));

drop policy if exists bills_delete_family on bills;
create policy bills_delete_family
  on bills for delete to authenticated
  using (can_read_family_expense(group_id, account_mode));

-- Write guard (RESTRICTIVE, so it ANDs with the policies above): a bill may
-- only carry a group_id when it is a Family bill AND the writer is an
-- approved member of that group. Without this, anyone could tag their own
-- bill with another household's group_id and push it into that household's
-- bill list.
drop policy if exists bills_group_write_guard_insert on bills;
create policy bills_group_write_guard_insert
  on bills as restrictive for insert to authenticated
  with check (
    group_id is null
    or (account_mode = 'family' and is_approved_family_member(group_id))
  );

drop policy if exists bills_group_write_guard_update on bills;
create policy bills_group_write_guard_update
  on bills as restrictive for update to authenticated
  using (true)
  with check (
    group_id is null
    or (account_mode = 'family' and is_approved_family_member(group_id))
  );

-- Column guard. A household member may change a shared bill's name, amount,
-- due day, category and paid month, but never who created it, and only the
-- creator may move it in or out of the Family (group_id / account_mode).
-- Server jobs (no auth.uid()) are not restricted.
create or replace function bills_guard_update()
returns trigger
language plpgsql
set search_path = 'public'
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'bills.user_id cannot be changed' using errcode = '42501';
  end if;
  if old.user_id <> auth.uid()
     and (new.group_id is distinct from old.group_id
          or new.account_mode is distinct from old.account_mode) then
    raise exception 'only the person who added this bill can move it'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists bills_guard_update_trg on bills;
create trigger bills_guard_update_trg
  before update on bills
  for each row execute function bills_guard_update();
