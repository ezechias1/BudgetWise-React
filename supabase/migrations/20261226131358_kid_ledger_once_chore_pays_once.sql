-- A one-time chore pays its reward once. If the parent un-ticks a chore that
-- was already paid and ticks it again, the chore still goes to "done" but no
-- second reward is written. Daily and weekly chores are not affected.
create or replace function public.kid_ledger_once_chore_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if new.source_type <> 'chore' or new.source_id is null then
    return new;
  end if;
  -- Lock the chore so two taps at the same moment can't both pass the check.
  perform 1 from public.family_chores
    where id = new.source_id and frequency = 'once'
    for update;
  if not found then
    return new;
  end if;
  if exists (
    select 1 from public.kid_ledger l
     where l.source_type = 'chore' and l.source_id = new.source_id
       and l.member_id = new.member_id and l.status <> 'void'
  ) then
    return null;
  end if;
  return new;
end;
$function$;
revoke all on function public.kid_ledger_once_chore_guard() from public, anon, authenticated;
create trigger kid_ledger_once_chore_guard before insert on public.kid_ledger
  for each row execute function public.kid_ledger_once_chore_guard();
