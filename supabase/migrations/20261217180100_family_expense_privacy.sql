-- ============================================================
-- Family privacy fix.
--
-- Applied 17 Dec 2026 with the owner's yes ("Yes, go ahead").
--
-- 1. expenses_insert allowed a family owner, or a member with role
--    'parent', to insert an expense under ANOTHER adult's user_id in any
--    mode, including that person's Personal. Writing for someone else is
--    now only allowed for Family-mode rows. Writing your own rows is
--    unchanged. No app screen writes cross-user expenses today; server
--    functions use the service role and are not affected by RLS.
--
-- 2. A member could change the role on their own family_links row (for
--    example to 'parent'), which is what unlocked (1). Role changes are now
--    the group owner's alone, and a self-join always starts as 'member'.
--    The owner picks Partner or Parent when approving.
-- ============================================================

drop policy if exists expenses_insert on expenses;
create policy expenses_insert
  on expenses for insert
  with check (
    user_id = auth.uid()
    or (account_mode = 'family' and can_insert_expense_for(user_id))
  );

create or replace function family_links_guard_update()
returns trigger
language plpgsql
security definer
set search_path = 'public'
as $$
begin
  if new.group_id is distinct from old.group_id then
    raise exception 'family_links.group_id cannot be changed (delete and re-join instead)'
      using errcode = '42501';
  end if;

  if new.user_id is distinct from old.user_id then
    raise exception 'family_links.user_id cannot be changed'
      using errcode = '42501';
  end if;

  if (new.approved is distinct from old.approved)
     and not is_group_owner(old.group_id) then
    raise exception 'only the group owner can approve or remove a member'
      using errcode = '42501';
  end if;

  if (new.role is distinct from old.role)
     and not is_group_owner(old.group_id) then
    raise exception 'only the group owner can change a member''s role'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- New: a self-join can't pick its own role.
create or replace function family_links_guard_insert()
returns trigger
language plpgsql
security definer
set search_path = 'public'
as $$
begin
  if auth.uid() is not null and not is_group_owner(new.group_id) then
    new.role := 'member';
  end if;
  return new;
end;
$$;

drop trigger if exists family_links_guard_insert_trg on family_links;
create trigger family_links_guard_insert_trg
  before insert on family_links
  for each row execute function family_links_guard_insert();

-- Trigger-only functions: nobody needs to call these directly.
revoke all on function family_links_guard_insert() from public, anon, authenticated;
revoke all on function bills_guard_update() from public, anon, authenticated;
