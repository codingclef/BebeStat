alter table public.ai_messages
  add column evidence_claims jsonb not null default '[]'::jsonb
  check (jsonb_typeof(evidence_claims) = 'array' and jsonb_array_length(evidence_claims) <= 20);

drop function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint);

create function public.haruwa_ai_complete_turn(
  p_user_id uuid,
  p_turn_id uuid,
  p_assistant_content text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_microusd bigint,
  p_evidence_claims jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_context record;
  claim jsonb;
  referenced_fact_id text;
begin
  if char_length(btrim(coalesce(p_assistant_content, ''))) not between 1 and 20000
    or coalesce(p_input_tokens, -1) < 0
    or coalesce(p_output_tokens, -1) < 0
    or coalesce(p_cost_microusd, -1) < 0
    or p_evidence_claims is null
    or jsonb_typeof(p_evidence_claims) <> 'array'
    or jsonb_array_length(p_evidence_claims) > 20 then
    raise exception 'AI_COMPLETION_INVALID' using errcode = '22023';
  end if;

  for claim in select value from jsonb_array_elements(p_evidence_claims)
  loop
    if jsonb_typeof(claim) <> 'object'
      or jsonb_typeof(claim -> 'quote') <> 'string'
      or char_length(claim ->> 'quote') not between 1 and 500
      or jsonb_typeof(claim -> 'factIds') <> 'array'
      or jsonb_array_length(claim -> 'factIds') not between 1 and 8 then
      raise exception 'AI_EVIDENCE_INVALID' using errcode = '22023';
    end if;
  end loop;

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
  if turn_context.scope = 'GENERAL' and jsonb_array_length(p_evidence_claims) > 0 then
    raise exception 'AI_EVIDENCE_INVALID' using errcode = '22023';
  end if;

  for referenced_fact_id in
    select jsonb_array_elements_text(claim_item.value -> 'factIds')
    from jsonb_array_elements(p_evidence_claims) claim_item(value)
  loop
    if not exists (
      select 1
      from public.ai_turn_facts turn_facts
      where turn_facts.turn_id = p_turn_id
        and (
          exists (
            select 1
            from jsonb_array_elements(coalesce(turn_facts.facts_json -> 'windows', '[]'::jsonb)) window_item(value)
            cross join lateral jsonb_array_elements(coalesce(window_item.value -> 'facts', '[]'::jsonb)) fact_item(value)
            where fact_item.value ->> 'fact_id' = referenced_fact_id
          )
          or exists (
            select 1
            from jsonb_array_elements(coalesce(turn_facts.facts_json -> 'timeline', '[]'::jsonb)) fact_item(value)
            where fact_item.value ->> 'fact_id' = referenced_fact_id
          )
        )
    ) then
      raise exception 'AI_EVIDENCE_INVALID' using errcode = '22023';
    end if;
  end loop;

  insert into public.ai_messages (thread_id, turn_id, role, content, expires_at, evidence_claims)
  values (
    turn_context.thread_id,
    p_turn_id,
    'ASSISTANT',
    p_assistant_content,
    turn_context.expires_at,
    p_evidence_claims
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

revoke all on function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb)
  to service_role;
alter function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb)
  set statement_timeout = '5s';
alter function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb)
  set lock_timeout = '2s';
