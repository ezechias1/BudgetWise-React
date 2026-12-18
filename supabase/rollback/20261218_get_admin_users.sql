-- Rollback: restores the old app Admin page's user list (dropped 18 Dec 2026).
CREATE OR REPLACE FUNCTION public.get_admin_users()
 RETURNS TABLE(id uuid, email text, full_name text, account_type text, company_name text, family_name text, provider text, created_at timestamp with time zone, last_sign_in timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    u.id,
    u.email::text,
    (u.raw_user_meta_data->>'full_name')::text,
    (u.raw_user_meta_data->>'primary_account')::text,
    (u.raw_user_meta_data->>'company_name')::text,
    (u.raw_user_meta_data->>'family_name')::text,
    (u.raw_app_meta_data->>'provider')::text,
    u.created_at,
    u.last_sign_in_at
  from auth.users u
  where exists (
    select 1 from auth.users me
    where me.id = auth.uid()
      and coalesce((me.raw_app_meta_data->>'budgetwise_admin')::boolean, false)
  )
  order by u.created_at desc;
$function$;
revoke all on function public.get_admin_users() from public, anon;
grant execute on function public.get_admin_users() to authenticated;
