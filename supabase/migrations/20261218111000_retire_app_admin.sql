-- The app's Admin page is gone; admin work happens on Insight (insight_* functions).
-- Old version kept in supabase/rollback/20261218_get_admin_users.sql.
drop function if exists public.get_admin_users();
