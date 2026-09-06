-- Server-only AI provider cost ledger and atomic monthly budget guard.
-- This does not enable the OpenAI provider or expose AI UI in production.

create table public.ai_provider_usage (
  id uuid primary key default gen_random_uuid(),
  turn_id uuid not null,
  stage text not null check (stage in ('PLANNER', 'ANSWER')),
  provider_key text not null check (char_length(provider_key) between 1 and 80),
  model_key text not null check (char_length(model_key) between 1 and 120),
  reserved_cost_microusd bigint not null check (reserved_cost_microusd between 1 and 1000000),
  actual_cost_microusd bigint check (actual_cost_microusd between 0 and 15000000),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint ai_provider_usage_turn_stage_unique unique (turn_id, stage),
  constraint ai_provider_usage_settlement_check check (
    (settled_at is null and actual_cost_microusd is null and input_tokens is null and output_tokens is null)
    or
    (settled_at is not null and actual_cost_microusd is not null and input_tokens is not null and output_tokens is not null)
  ),
  constraint ai_provider_usage_settlement_order check (settled_at is null or settled_at >= created_at)
);

-- Deliberately no turn foreign key: deleting a conversation must not reset the
-- current month's app-wide provider budget.
create index ai_provider_usage_created_idx on public.ai_provider_usage(created_at);

create table public.ai_cost_alerts (
  month_start date not null,
  threshold_microusd bigint not null check (threshold_microusd in (5000000, 10000000)),
  created_at timestamptz not null default now(),
  primary key (month_start, threshold_microusd)
);

alter table public.ai_provider_usage enable row level security;
alter table public.ai_cost_alerts enable row level security;

revoke all on table public.ai_provider_usage from public, anon, authenticated;
revoke all on table public.ai_cost_alerts from public, anon, authenticated;
grant select on table public.ai_provider_usage to service_role;
grant select on table public.ai_cost_alerts to service_role;

create function public.haruwa_ai_reserve_provider_cost(
  p_user_id uuid,
  p_turn_id uuid,
  p_stage text,
  p_provider_key text,
  p_model_key text,
  p_reserved_cost_microusd bigint
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_context record;
  existing_usage record;
  month_start_at timestamptz := date_trunc('month', clock_timestamp() at time zone 'UTC') at time zone 'UTC';
  current_total bigint;
begin
  if p_stage is null or p_stage not in ('PLANNER', 'ANSWER')
    or char_length(coalesce(p_provider_key, '')) not between 1 and 80
    or char_length(coalesce(p_model_key, '')) not between 1 and 120
    or coalesce(p_reserved_cost_microusd, 0) not between 1 and 1000000 then
    raise exception 'AI_COST_RESERVATION_INVALID' using errcode = '22023';
  end if;

  select turn.status, thread.scope, thread.archived_at, baby.archived_at as baby_archived_at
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

  if not found
    or turn_context.archived_at is not null
    or (turn_context.scope = 'CHILD' and turn_context.baby_archived_at is not null) then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if (p_stage = 'PLANNER' and (turn_context.scope <> 'CHILD' or turn_context.status <> 'RECEIVED'))
    or (p_stage = 'ANSWER' and turn_context.status <> 'GENERATING') then
    raise exception 'AI_COST_RESERVATION_INVALID_STATE' using errcode = '55000';
  end if;

  -- ponytail: one lock matches the one app-wide budget; shard only if billing traffic grows materially.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('haruwa-ai-monthly-cost-v1', 0));

  select provider_key, model_key, reserved_cost_microusd
  into existing_usage
  from public.ai_provider_usage
  where turn_id = p_turn_id and stage = p_stage;

  if found then
    if existing_usage.provider_key <> p_provider_key
      or existing_usage.model_key <> p_model_key
      or existing_usage.reserved_cost_microusd <> p_reserved_cost_microusd then
      raise exception 'AI_COST_RESERVATION_MISMATCH' using errcode = '22023';
    end if;
  else
    select coalesce(sum(coalesce(actual_cost_microusd, reserved_cost_microusd)), 0)::bigint
    into current_total
    from public.ai_provider_usage
    where created_at >= month_start_at
      and created_at < month_start_at + interval '1 month';

    if current_total + p_reserved_cost_microusd > 15000000 then
      raise exception 'AI_MONTHLY_COST_LIMIT' using errcode = '54000';
    end if;

    insert into public.ai_provider_usage (
      turn_id, stage, provider_key, model_key, reserved_cost_microusd
    ) values (
      p_turn_id, p_stage, p_provider_key, p_model_key, p_reserved_cost_microusd
    );
  end if;

  select coalesce(sum(coalesce(actual_cost_microusd, reserved_cost_microusd)), 0)::bigint
  into current_total
  from public.ai_provider_usage
  where created_at >= month_start_at
    and created_at < month_start_at + interval '1 month';
  return current_total;
end;
$$;

create function public.haruwa_ai_settle_provider_cost(
  p_user_id uuid,
  p_turn_id uuid,
  p_stage text,
  p_provider_key text,
  p_model_key text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_actual_cost_microusd bigint
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn_context record;
  existing_usage record;
  month_start_at timestamptz := date_trunc('month', clock_timestamp() at time zone 'UTC') at time zone 'UTC';
  month_start_date date := date_trunc('month', clock_timestamp() at time zone 'UTC')::date;
  current_total bigint;
begin
  if p_stage is null or p_stage not in ('PLANNER', 'ANSWER')
    or char_length(coalesce(p_provider_key, '')) not between 1 and 80
    or char_length(coalesce(p_model_key, '')) not between 1 and 120
    or coalesce(p_input_tokens, -1) < 0
    or coalesce(p_output_tokens, -1) < 0
    or coalesce(p_actual_cost_microusd, -1) not between 0 and 15000000 then
    raise exception 'AI_COST_SETTLEMENT_INVALID' using errcode = '22023';
  end if;

  select turn.status, thread.scope, thread.archived_at, baby.archived_at as baby_archived_at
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

  if not found
    or turn_context.archived_at is not null
    or (turn_context.scope = 'CHILD' and turn_context.baby_archived_at is not null) then
    raise exception 'AI_TURN_ACCESS_DENIED' using errcode = '42501';
  end if;
  if (p_stage = 'PLANNER' and (turn_context.scope <> 'CHILD' or turn_context.status <> 'RECEIVED'))
    or (p_stage = 'ANSWER' and turn_context.status <> 'GENERATING') then
    raise exception 'AI_COST_SETTLEMENT_INVALID_STATE' using errcode = '55000';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('haruwa-ai-monthly-cost-v1', 0));

  select provider_key, model_key, actual_cost_microusd, input_tokens, output_tokens, settled_at
  into existing_usage
  from public.ai_provider_usage
  where turn_id = p_turn_id and stage = p_stage
  for update;

  if not found
    or existing_usage.provider_key <> p_provider_key
    or existing_usage.model_key <> p_model_key then
    raise exception 'AI_COST_SETTLEMENT_MISMATCH' using errcode = '22023';
  end if;

  if existing_usage.settled_at is not null then
    if existing_usage.actual_cost_microusd <> p_actual_cost_microusd
      or existing_usage.input_tokens <> p_input_tokens
      or existing_usage.output_tokens <> p_output_tokens then
      raise exception 'AI_COST_SETTLEMENT_MISMATCH' using errcode = '22023';
    end if;
  else
    update public.ai_provider_usage
    set actual_cost_microusd = p_actual_cost_microusd,
        input_tokens = p_input_tokens,
        output_tokens = p_output_tokens,
        settled_at = clock_timestamp()
    where turn_id = p_turn_id and stage = p_stage;
  end if;

  select coalesce(sum(coalesce(actual_cost_microusd, reserved_cost_microusd)), 0)::bigint
  into current_total
  from public.ai_provider_usage
  where created_at >= month_start_at
    and created_at < month_start_at + interval '1 month';

  if current_total >= 5000000 then
    insert into public.ai_cost_alerts (month_start, threshold_microusd)
    values (month_start_date, 5000000)
    on conflict do nothing;
  end if;
  if current_total >= 10000000 then
    insert into public.ai_cost_alerts (month_start, threshold_microusd)
    values (month_start_date, 10000000)
    on conflict do nothing;
  end if;

  return current_total;
end;
$$;

revoke all on function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint)
  from public, anon, authenticated;
revoke all on function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint)
  from public, anon, authenticated;
grant execute on function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint)
  to service_role;
grant execute on function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint)
  to service_role;

alter function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint)
  set statement_timeout = '5s';
alter function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint)
  set lock_timeout = '2s';
alter function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint)
  set statement_timeout = '5s';
alter function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint)
  set lock_timeout = '2s';
