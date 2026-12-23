-- When a family owner deletes their account, only things they put in the
-- family's shared space move to the next owner. Before this, any of their
-- bills or expenses that carried the family's id moved too, even ones kept in
-- Personal or Business mode, so the next owner could then see them.
create or replace function public.family_handover_before_user_delete()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  g record;
  heir uuid;
  leaving_name text;
begin
  for g in select id from family_groups where owner_id = old.id loop
    heir := public.family_next_owner(g.id, old.id);
    if heir is null then
      continue;
    end if;

    select display_name into leaving_name
    from family_links where group_id = g.id and user_id = old.id
    limit 1;

    perform set_config('budgetwise.family_handover', 'on', true);

    update family_groups
       set owner_id = heir,
           handed_over_from = coalesce(leaving_name, 'The previous owner'),
           handed_over_at = now()
     where id = g.id;

    update family_links set role = 'owner'
     where group_id = g.id and user_id = heir;

    -- Only shared Family things move. Personal and Business rows stay with
    -- the leaving account and are deleted with it.
    update bills set user_id = heir
     where user_id = old.id and group_id = g.id and account_mode = 'family';

    update expenses set user_id = heir
     where user_id = old.id and group_id = g.id and account_mode = 'family';

    update family_goals set user_id = heir
     where user_id = old.id and group_id = g.id and member_id is null;

    perform set_config('budgetwise.family_handover', 'off', true);
  end loop;

  return old;
end;
$function$;
