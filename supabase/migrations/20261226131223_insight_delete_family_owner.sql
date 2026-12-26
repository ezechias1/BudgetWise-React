create or replace function public.insight_delete_user(p_user uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  target     record;
  kid_logins uuid[];
  claims     text := current_setting('request.jwt.claims', true);
  claim_sub  text := current_setting('request.jwt.claim.sub', true);
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'You can''t delete your own account here';
  end if;

  select id, raw_app_meta_data into target from auth.users where id = p_user;
  if target.id is null then
    raise exception 'account not found';
  end if;
  if coalesce(target.raw_app_meta_data->>'budgetwise_admin', '') = 'true' then
    raise exception 'The founder account can''t be deleted here';
  end if;

  -- Only a kid's own login (kid-<member id>@budgetwise.app), same rule as
  -- purge-account. Read first: the member rows go with the account.
  select coalesce(array_agg(u.id), '{}') into kid_logins
    from public.family_members m
    join auth.users u on u.id = m.auth_user_id
   where m.user_id = p_user
     and lower(u.email) = 'kid-' || m.id || '@budgetwise.app';

  -- The staff checks are done. From here the delete runs as the server, the
  -- same way purge-account does, so the family hand-over isn't refused by the
  -- rules that stop one person changing another person's rows.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- One delete. Shared Family things pass to the next owner first (trigger
  -- family_handover_before_user_delete), then everything else goes with the
  -- account. Deleting expenses by hand before this lost the shared ones.
  delete from auth.users where id = p_user;
  delete from auth.users where id = any (kid_logins);

  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);

  return jsonb_build_object('ok', true, 'result', 'Account deleted');
end;
$function$;
