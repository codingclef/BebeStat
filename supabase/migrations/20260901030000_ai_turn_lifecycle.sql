-- v0.4 AI mock runtime lifecycle. These RPCs are service-only and do not
-- activate an external provider or expose the AI UI.

create or replace function public.haruwa_ai_create_thread_v2(
  p_user_id uuid,
  p_family_id uuid,
  p_scope text,
  p_baby_id uuid,
  p_consent_version text
)
returns table (thread_id uuid, scope text, baby_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.family_members member
    where member.family_id = p_family_id
      and member.user_id = p_user_id
  ) then
    raise exception 'AI_FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;

  -- Serialize the bounded count with other v2 thread creations for this
  -- family. The original creation function still performs all permission,
  -- consent, scope and child checks.
  perform 1
  from public.families
  where id = p_family_id
  for update;

  if not found then
    raise exception 'AI_FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if (
    select count(*)
    from public.ai_threads thread
    where thread.user_id = p_user_id
      and thread.family_id = p_family_id
      and thread.archived_at is null
  ) >= 50 then
    raise exception 'AI_THREAD_LIMIT' using errcode = '54000';
  end if;

  return query
  select created.thread_id, created.scope, created.baby_id, created.created_at
  from public.haruwa_ai_create_thread(
    p_user_id,
    p_family_id,
    p_scope,
    p_baby_id,
    p_consent_version
  ) created;
end;
$$;

create or replace function public.haruwa_ai_prepare_general_turn(
  p_user_id uuid,
  p_turn_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_context record;
begin
  select turn.status, thread.scope, thread.archived_at
  into turn_context
  from public.ai_turns turn
  join public.ai_threads thread on thread.id = turn.thread_id
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  where turn.id = p_turn_id
    and thread.user_id = p_user_id
  for update of turn;

  if not found then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if turn_context.archived_at is not null then
    raise exception 'AI_THREAD_ARCHIVED' using errcode = '55000';
  end if;
  if turn_context.scope <> 'GENERAL' then
    raise exception 'AI_GENERAL_SCOPE_REQUIRED' using errcode = '22023';
  end if;
  if turn_context.status = 'CONTEXT_READY' then
    return turn_context.status;
  end if;
  if turn_context.status <> 'RECEIVED' then
    raise exception 'AI_TURN_CONTEXT_INVALID_STATE' using errcode = '55000';
  end if;

  update public.ai_turns
  set status = 'CONTEXT_READY'
  where id = p_turn_id;
  return 'CONTEXT_READY';
end;
$$;

create or replace function public.haruwa_ai_start_turn_generation(
  p_user_id uuid,
  p_turn_id uuid,
  p_provider_key text,
  p_model_key text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_context record;
begin
  if char_length(coalesce(p_provider_key, '')) not between 1 and 80
    or char_length(coalesce(p_model_key, '')) not between 1 and 120 then
    raise exception 'AI_PROVIDER_METADATA_INVALID' using errcode = '22023';
  end if;

  select turn.status, thread.archived_at, thread.scope, baby.archived_at as baby_archived_at
  into turn_context
  from public.ai_turns turn
  join public.ai_threads thread on thread.id = turn.thread_id
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  left join public.babies baby
    on baby.id = thread.baby_id
   and baby.family_id = thread.family_id
  where turn.id = p_turn_id
    and thread.user_id = p_user_id
  for update of turn;

  if not found then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if turn_context.archived_at is not null then
    raise exception 'AI_THREAD_ARCHIVED' using errcode = '55000';
  end if;
  if turn_context.scope = 'CHILD' and turn_context.baby_archived_at is not null then
    raise exception 'AI_BABY_ARCHIVED' using errcode = '55000';
  end if;
  if turn_context.status = 'GENERATING' then
    return turn_context.status;
  end if;
  if turn_context.status <> 'CONTEXT_READY' then
    raise exception 'AI_TURN_GENERATION_INVALID_STATE' using errcode = '55000';
  end if;

  update public.ai_turns
  set status = 'GENERATING',
      provider_key = p_provider_key,
      model_key = p_model_key
  where id = p_turn_id;
  return 'GENERATING';
end;
$$;

create or replace function public.haruwa_ai_complete_turn(
  p_user_id uuid,
  p_turn_id uuid,
  p_assistant_content text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_microusd bigint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_context record;
begin
  if char_length(btrim(coalesce(p_assistant_content, ''))) not between 1 and 20000
    or coalesce(p_input_tokens, -1) < 0
    or coalesce(p_output_tokens, -1) < 0
    or coalesce(p_cost_microusd, -1) < 0 then
    raise exception 'AI_COMPLETION_INVALID' using errcode = '22023';
  end if;

  select turn.status, turn.thread_id, turn.expires_at, thread.archived_at,
    thread.scope, baby.archived_at as baby_archived_at
  into turn_context
  from public.ai_turns turn
  join public.ai_threads thread on thread.id = turn.thread_id
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  left join public.babies baby
    on baby.id = thread.baby_id
   and baby.family_id = thread.family_id
  where turn.id = p_turn_id
    and thread.user_id = p_user_id
  for update of turn;

  if not found then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if turn_context.status = 'COMPLETED' then
    return turn_context.status;
  end if;
  if turn_context.archived_at is not null
    or (turn_context.scope = 'CHILD' and turn_context.baby_archived_at is not null) then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if turn_context.status <> 'GENERATING' then
    raise exception 'AI_TURN_COMPLETION_INVALID_STATE' using errcode = '55000';
  end if;

  insert into public.ai_messages (thread_id, turn_id, role, content, expires_at)
  values (
    turn_context.thread_id,
    p_turn_id,
    'ASSISTANT',
    p_assistant_content,
    turn_context.expires_at
  );

  update public.ai_turns
  set status = 'COMPLETED',
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      cost_microusd = p_cost_microusd,
      error_code = null
  where id = p_turn_id;
  return 'COMPLETED';
end;
$$;

create or replace function public.haruwa_ai_fail_turn(
  p_user_id uuid,
  p_turn_id uuid,
  p_error_code text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_status text;
begin
  if char_length(coalesce(p_error_code, '')) not between 1 and 80 then
    raise exception 'AI_ERROR_CODE_INVALID' using errcode = '22023';
  end if;

  -- Failure cleanup is allowed for the owning user even if membership was
  -- revoked during generation. It exposes no content and prevents an active
  -- turn from permanently holding the concurrency slot.
  select turn.status into turn_status
  from public.ai_turns turn
  join public.ai_threads thread on thread.id = turn.thread_id
  where turn.id = p_turn_id
    and thread.user_id = p_user_id
  for update of turn;

  if not found then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if turn_status in ('COMPLETED', 'FAILED', 'CANCELLED') then
    return turn_status;
  end if;

  update public.ai_turns
  set status = 'FAILED', error_code = p_error_code
  where id = p_turn_id;
  return 'FAILED';
end;
$$;

create or replace function public.haruwa_ai_cancel_turn(
  p_user_id uuid,
  p_turn_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_status text;
begin
  select turn.status into turn_status
  from public.ai_turns turn
  join public.ai_threads thread on thread.id = turn.thread_id
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  where turn.id = p_turn_id
    and thread.user_id = p_user_id
  for update of turn;

  if not found then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if turn_status in ('COMPLETED', 'FAILED', 'CANCELLED') then
    return turn_status;
  end if;

  update public.ai_turns
  set status = 'CANCELLED', error_code = null
  where id = p_turn_id;
  return 'CANCELLED';
end;
$$;

revoke all on function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_prepare_general_turn(uuid, uuid) from public, anon, authenticated;
revoke all on function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint) from public, anon, authenticated;
revoke all on function public.haruwa_ai_fail_turn(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_cancel_turn(uuid, uuid) from public, anon, authenticated;

grant execute on function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) to service_role;
grant execute on function public.haruwa_ai_prepare_general_turn(uuid, uuid) to service_role;
grant execute on function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) to service_role;
grant execute on function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint) to service_role;
grant execute on function public.haruwa_ai_fail_turn(uuid, uuid, text) to service_role;
grant execute on function public.haruwa_ai_cancel_turn(uuid, uuid) to service_role;

alter function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) set statement_timeout = '5s';
alter function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) set lock_timeout = '2s';
alter function public.haruwa_ai_prepare_general_turn(uuid, uuid) set statement_timeout = '5s';
alter function public.haruwa_ai_prepare_general_turn(uuid, uuid) set lock_timeout = '2s';
alter function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) set statement_timeout = '5s';
alter function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) set lock_timeout = '2s';
alter function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint) set statement_timeout = '5s';
alter function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint) set lock_timeout = '2s';
alter function public.haruwa_ai_fail_turn(uuid, uuid, text) set statement_timeout = '5s';
alter function public.haruwa_ai_fail_turn(uuid, uuid, text) set lock_timeout = '2s';
alter function public.haruwa_ai_cancel_turn(uuid, uuid) set statement_timeout = '5s';
alter function public.haruwa_ai_cancel_turn(uuid, uuid) set lock_timeout = '2s';
