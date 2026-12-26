-- Count each kid PIN try BEFORE checking it, one at a time.
-- Before this, the lock was only checked at the start of each try, so many
-- tries sent at the same moment all got through before any of them counted.
-- Now the 5th try in a row sets the lock, and every try after it is refused
-- until the lock ends. A correct PIN still resets the count (kid-pin-login).
create or replace function public.kid_pin_claim_attempt(p_member uuid)
returns table(allowed boolean, failed_count integer, locked_until timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_count integer;
  v_until timestamptz;
begin
  insert into public.kid_pin_secrets as s (member_id, failed_count, updated_at)
  values (p_member, 0, now())
  on conflict (member_id) do nothing;

  select s.failed_count, s.locked_until into v_count, v_until
    from public.kid_pin_secrets s
   where s.member_id = p_member
   for update;

  if v_until is not null and v_until > now() then
    return query select false, coalesce(v_count, 0), v_until;
    return;
  end if;

  v_count := coalesce(v_count, 0) + 1;
  if v_count % 5 = 0 then
    v_until := now() + least(
      interval '24 hours',
      interval '15 minutes' * power(2, least(v_count / 5 - 1, 10))
    );
  end if;

  update public.kid_pin_secrets s
     set failed_count = v_count, locked_until = v_until, updated_at = now()
   where s.member_id = p_member;

  return query select true, v_count, v_until;
end;
$function$;

revoke all on function public.kid_pin_claim_attempt(uuid) from public, anon, authenticated;
grant execute on function public.kid_pin_claim_attempt(uuid) to service_role;
