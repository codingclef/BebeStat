-- Server-only AI thread management. Production AI remains disabled by flags.

create or replace function public.haruwa_ai_set_thread_archived(
  p_user_id uuid,
  p_thread_id uuid,
  p_archived boolean
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_archived_at timestamptz;
begin
  perform 1
  from public.ai_threads thread
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  where thread.id = p_thread_id
    and thread.user_id = p_user_id
  for update of thread;

  if not found then
    raise exception 'AI_THREAD_ACCESS_DENIED' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.ai_turns turn
    where turn.thread_id = p_thread_id
      and turn.status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING')
  ) then
    raise exception 'AI_TURN_IN_PROGRESS' using errcode = '55P03';
  end if;

  update public.ai_threads
  set archived_at = case
    when p_archived then coalesce(archived_at, clock_timestamp())
    else null
  end
  where id = p_thread_id
  returning archived_at into next_archived_at;

  return next_archived_at;
end;
$$;

create or replace function public.haruwa_ai_delete_thread(
  p_user_id uuid,
  p_thread_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.ai_threads thread
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  where thread.id = p_thread_id
    and thread.user_id = p_user_id
  for update of thread;

  if not found then
    raise exception 'AI_THREAD_ACCESS_DENIED' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.ai_turns turn
    where turn.thread_id = p_thread_id
      and turn.status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING')
  ) then
    raise exception 'AI_TURN_IN_PROGRESS' using errcode = '55P03';
  end if;

  delete from public.ai_threads where id = p_thread_id;
  return true;
end;
$$;

revoke all on function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.haruwa_ai_delete_thread(uuid, uuid) from public, anon, authenticated;
grant execute on function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) to service_role;
grant execute on function public.haruwa_ai_delete_thread(uuid, uuid) to service_role;

alter function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) set statement_timeout = '5s';
alter function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) set lock_timeout = '2s';
alter function public.haruwa_ai_delete_thread(uuid, uuid) set statement_timeout = '5s';
alter function public.haruwa_ai_delete_thread(uuid, uuid) set lock_timeout = '2s';
