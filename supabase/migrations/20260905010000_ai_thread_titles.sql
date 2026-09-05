-- Optional user-defined labels for AI conversations. Titles are UI metadata
-- and are never part of the model context.

alter table public.ai_threads
  add column title text,
  add constraint ai_threads_title_check check (
    title is null
    or (
      title = btrim(title)
      and char_length(title) between 1 and 40
      and title !~ '[[:cntrl:]]'
    )
  );

create or replace function public.haruwa_ai_set_thread_title(
  p_user_id uuid,
  p_thread_id uuid,
  p_title text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_title text := btrim(p_title);
begin
  if next_title is null
    or char_length(next_title) not between 1 and 40
    or next_title ~ '[[:cntrl:]]' then
    raise exception 'AI_THREAD_TITLE_INVALID' using errcode = '22023';
  end if;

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

  update public.ai_threads
  set title = next_title
  where id = p_thread_id;

  return next_title;
end;
$$;

revoke all on function public.haruwa_ai_set_thread_title(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.haruwa_ai_set_thread_title(uuid, uuid, text) to service_role;

alter function public.haruwa_ai_set_thread_title(uuid, uuid, text) set statement_timeout = '5s';
alter function public.haruwa_ai_set_thread_title(uuid, uuid, text) set lock_timeout = '2s';
