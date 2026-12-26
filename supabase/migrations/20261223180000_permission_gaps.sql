-- Fix 7: close three small permission gaps. Each rule below keeps what the
-- app does today and only blocks requests the app never makes.

-- 1. Family goals.
-- A goal's owner can't be changed from the app. Before this, a kid funding
-- their own goal could also move it to another account.
create or replace function public.family_goals_owner_guard()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.user_id is distinct from old.user_id
     and auth.uid() is not null
     and coalesce(current_setting('budgetwise.family_handover', true), 'off') <> 'on' then
    raise exception 'family_goals.user_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.family_goals_owner_guard() from public, anon, authenticated;

drop trigger if exists family_goals_owner_guard on public.family_goals;
create trigger family_goals_owner_guard
  before update on public.family_goals
  for each row execute function public.family_goals_owner_guard();

-- A parent can only attach a goal to one of their own kids.
drop policy if exists "Users manage own family goals" on public.family_goals;
create policy "Users manage own family goals" on public.family_goals
  for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (member_id is null or exists (
      select 1 from public.family_members fm
      where fm.id = family_goals.member_id and fm.user_id = auth.uid()))
  );

drop policy if exists "parent manages own family_goals" on public.family_goals;
create policy "parent manages own family_goals" on public.family_goals
  for update to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (member_id is null or exists (
      select 1 from public.family_members fm
      where fm.id = family_goals.member_id and fm.user_id = auth.uid()))
  );

-- A kid sees shared family goals, but not a brother's or sister's own goals.
-- (Each kid still sees their own through "kid reads own family_goals".)
drop policy if exists "child reads parent family_goals" on public.family_goals;
create policy "child reads parent family_goals" on public.family_goals
  for select to authenticated
  using (
    member_id is null
    and user_id in (
      select fm.user_id from public.family_members fm
      where fm.auth_user_id = auth.uid())
  );

-- 2. Kid money requests: a parent can only answer requests for their own kids.
drop policy if exists "parent manages own money requests" on public.kid_money_requests;
create policy "parent manages own money requests" on public.kid_money_requests
  for all to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.family_members fm
      where fm.id = kid_money_requests.member_id and fm.user_id = auth.uid())
  );

-- 3. Trips: a trip can only point at a family the person belongs to, and a
-- trip never stops a family from being deleted.
drop policy if exists "users manage own trips" on public.trips;
create policy "users manage own trips" on public.trips
  for all to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (group_id is null or public.is_approved_family_member(group_id))
  );

alter table public.trips drop constraint if exists trips_group_id_fkey;
alter table public.trips
  add constraint trips_group_id_fkey foreign key (group_id)
  references public.family_groups(id) on delete set null;
