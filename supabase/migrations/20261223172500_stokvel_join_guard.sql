-- Joining a stokvel yourself only ever creates a pending request.
-- Before this, anyone who knew a group's id could insert themselves with
-- approved = true (or role = 'owner') and read the group's bank reference,
-- contributions and payouts. The group owner can still add approved members.
drop policy if exists stokvel_members_insert on public.stokvel_members;
create policy stokvel_members_insert on public.stokvel_members
  for insert
  with check (
    public.is_stokvel_owner(stokvel_id)
    or (user_id = auth.uid() and approved is not true and coalesce(role, 'member') = 'member')
  );
