-- Family owner handover.
--
-- Before: family_groups.owner_id -> auth.users is ON DELETE CASCADE, so when
-- the person who started a family deleted their account (Account page
-- "Purge Entire Account", or the Admin page delete), the family itself was
-- deleted for everyone: every member's link, the family goals, pending
-- requests, and every shared bill / shared expense the owner had added.
--
-- After: just before a login is deleted, every family it owns is handed to
-- the next adult in that family:
--   approved members only, never kids or people still waiting;
--   Partner first, then Parent, then Other family member;
--   inside a role, whoever joined first.
-- The family's shared bills, shared spending and family goals the owner added
-- move to the new owner, so the household keeps them. Everything personal of
-- the leaving owner is still deleted by the normal cascade.
-- If no other approved adult exists, nothing changes: the family is deleted
-- exactly as before.
--
-- The new owner sees a one-time note in the app (family_groups.handed_over_*).
--
-- Undo:
--   drop trigger if exists family_handover_before_user_delete on auth.users;
--   drop function if exists public.family_handover_before_user_delete();
--   drop function if exists public.family_handover_preview();
--   drop function if exists public.family_next_owner(uuid, uuid);
--   alter table public.family_groups drop column if exists handed_over_from,
--     drop column if exists handed_over_at;
--   then re-create family_links_guard_update without the handover lines
--   (20261217180100_family_expense_privacy.sql has the previous body).

alter table public.family_groups
  add column if not exists handed_over_from text,
  add column if not exists handed_over_at timestamptz;

-- Who takes over family `gid` when `leaving` goes. Null when nobody can.
create or replace function public.family_next_owner(gid uuid, leaving uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select l.user_id
  from family_links l
  where l.group_id = gid
    and l.user_id <> leaving
    and l.approved is true
    and coalesce(l.role, 'member') in ('partner', 'parent', 'member')
  order by
    case l.role when 'partner' then 0 when 'parent' then 1 else 2 end,
    l.joined_at nulls last,
    l.id
  limit 1
$$;

revoke all on function public.family_next_owner(uuid, uuid) from public, anon, authenticated;

-- For the purge box: which of my families would go to whom.
create or replace function public.family_handover_preview()
returns table (group_id uuid, family_name text, next_owner_name text)
language sql
stable
security definer
set search_path = public
as $$
  select g.id,
         g.family_name,
         (select l.display_name from family_links l
           where l.group_id = g.id
             and l.user_id = public.family_next_owner(g.id, auth.uid()))
  from family_groups g
  where auth.uid() is not null
    and g.owner_id = auth.uid()
$$;

revoke all on function public.family_handover_preview() from public, anon;
grant execute on function public.family_handover_preview() to authenticated;

-- The handover itself. Runs as the table owner, inside the same statement as
-- the login delete, so either both happen or neither does.
create or replace function public.family_handover_before_user_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  g record;
  heir uuid;
  leaving_name text;
begin
  for g in select id from family_groups where owner_id = old.id loop
    heir := public.family_next_owner(g.id, old.id);
    if heir is null then
      continue; -- nobody to take over: the cascade deletes the family as before
    end if;

    select display_name into leaving_name
    from family_links where group_id = g.id and user_id = old.id
    limit 1;

    -- Lets family_links_guard_update allow the role change below. The flag
    -- lives only until this transaction ends.
    perform set_config('budgetwise.family_handover', 'on', true);

    update family_groups
       set owner_id = heir,
           handed_over_from = coalesce(leaving_name, 'The previous owner'),
           handed_over_at = now()
     where id = g.id;

    update family_links set role = 'owner'
     where group_id = g.id and user_id = heir;

    -- Shared things the leaving owner added stay with the family.
    update bills set user_id = heir
     where user_id = old.id and group_id = g.id;

    update expenses set user_id = heir
     where user_id = old.id and group_id = g.id;

    update family_goals set user_id = heir
     where user_id = old.id and group_id = g.id and member_id is null;

    perform set_config('budgetwise.family_handover', 'off', true);
  end loop;

  return old;
end;
$$;

revoke all on function public.family_handover_before_user_delete() from public, anon, authenticated;

drop trigger if exists family_handover_before_user_delete on auth.users;
create trigger family_handover_before_user_delete
  before delete on auth.users
  for each row execute function public.family_handover_before_user_delete();

-- Same guard as before, plus one way through: the handover above. It only
-- applies with no signed-in user (the server deleting a login), so nobody can
-- use it from the app.
create or replace function public.family_links_guard_update()
returns trigger
language plpgsql
security definer
set search_path = public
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

  if auth.uid() is null
     and current_setting('budgetwise.family_handover', true) = 'on' then
    return new;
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
