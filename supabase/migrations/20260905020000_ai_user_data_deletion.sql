-- Delete one authenticated user's AI conversations without touching care records,
-- another parent's conversations, or consent history.

create or replace function public.haruwa_ai_delete_user_data(p_user_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_threads bigint;
begin
  delete from public.ai_threads
  where user_id = p_user_id;

  get diagnostics deleted_threads = row_count;
  return deleted_threads;
end;
$$;

revoke all on function public.haruwa_ai_delete_user_data(uuid) from public, anon, authenticated;
grant execute on function public.haruwa_ai_delete_user_data(uuid) to service_role;

alter function public.haruwa_ai_delete_user_data(uuid) set statement_timeout = '5s';
alter function public.haruwa_ai_delete_user_data(uuid) set lock_timeout = '2s';
