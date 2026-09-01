-- v0.4 AI fact planning and immutable CHILD turn snapshots.
-- This migration does not enable AI UI or call an external provider.

create or replace function public.haruwa_ai_validate_fact_plan(p_plan jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  timeline_limit integer;
begin
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' then
    raise exception 'AI_FACT_PLAN_INVALID_SHAPE' using errcode = '22023';
  end if;
  if octet_length(p_plan::text) > 4096 then
    raise exception 'AI_FACT_PLAN_TOO_LARGE' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_object_keys(p_plan) as field(key)
    where field.key not in (
      'windows', 'metrics', 'timeline_event_types', 'timeline_limit', 'guide_topics'
    )
  ) then
    raise exception 'AI_FACT_PLAN_UNKNOWN_FIELD' using errcode = '22023';
  end if;
  if not p_plan ?& array[
    'windows', 'metrics', 'timeline_event_types', 'timeline_limit', 'guide_topics'
  ] then
    raise exception 'AI_FACT_PLAN_INVALID_SHAPE' using errcode = '22023';
  end if;
  if jsonb_typeof(p_plan -> 'windows') <> 'array'
    or jsonb_typeof(p_plan -> 'metrics') <> 'array'
    or jsonb_typeof(p_plan -> 'timeline_event_types') <> 'array'
    or jsonb_typeof(p_plan -> 'timeline_limit') <> 'number'
    or jsonb_typeof(p_plan -> 'guide_topics') <> 'array' then
    raise exception 'AI_FACT_PLAN_INVALID_SHAPE' using errcode = '22023';
  end if;

  if jsonb_array_length(p_plan -> 'windows') > 4
    or jsonb_array_length(p_plan -> 'metrics') > 10
    or jsonb_array_length(p_plan -> 'timeline_event_types') > 4
    or jsonb_array_length(p_plan -> 'guide_topics') > 5 then
    raise exception 'AI_FACT_PLAN_LIMIT_EXCEEDED' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_plan -> 'windows') item
    where jsonb_typeof(item) <> 'string'
      or item #>> '{}' not in (
        'TODAY_LOCAL', 'ROLLING_24H', 'ROLLING_72H', 'LAST_7_COMPLETE_DAYS'
      )
  ) then
    raise exception 'AI_FACT_PLAN_INVALID_WINDOW' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_plan -> 'metrics') item
    where jsonb_typeof(item) <> 'string'
      or item #>> '{}' not in (
        'FEEDING_COUNT', 'BREAST_COUNT', 'BOTTLE_COUNT', 'BOTTLE_ML',
        'BREASTFEEDING_SECONDS', 'URINE_COUNT', 'STOOL_COUNT', 'SLEEP_SECONDS',
        'TEMPERATURE_RANGE', 'LATEST_WEIGHT'
      )
  ) then
    raise exception 'AI_FACT_PLAN_INVALID_METRIC' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_plan -> 'timeline_event_types') item
    where jsonb_typeof(item) <> 'string'
      or item #>> '{}' not in ('FEEDING', 'DIAPER', 'SLEEP', 'MEASUREMENT')
  ) then
    raise exception 'AI_FACT_PLAN_INVALID_TIMELINE_TYPE' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_plan -> 'guide_topics') item
    where jsonb_typeof(item) <> 'string'
      or item #>> '{}' not in ('FEEDING', 'DIAPER', 'SLEEP', 'WEIGHT', 'TEMPERATURE')
  ) then
    raise exception 'AI_FACT_PLAN_INVALID_GUIDE_TOPIC' using errcode = '22023';
  end if;

  if exists (
    select 1
    from (
      select item #>> '{}' as value, count(*)
      from jsonb_array_elements(p_plan -> 'windows') item
      group by item #>> '{}'
      having count(*) > 1
      union all
      select item #>> '{}', count(*)
      from jsonb_array_elements(p_plan -> 'metrics') item
      group by item #>> '{}'
      having count(*) > 1
      union all
      select item #>> '{}', count(*)
      from jsonb_array_elements(p_plan -> 'timeline_event_types') item
      group by item #>> '{}'
      having count(*) > 1
      union all
      select item #>> '{}', count(*)
      from jsonb_array_elements(p_plan -> 'guide_topics') item
      group by item #>> '{}'
      having count(*) > 1
    ) duplicate
  ) then
    raise exception 'AI_FACT_PLAN_DUPLICATE_VALUE' using errcode = '22023';
  end if;

  if (p_plan ->> 'timeline_limit') !~ '^[0-9]+$'
    or char_length(p_plan ->> 'timeline_limit') > 2 then
    raise exception 'AI_FACT_PLAN_TIMELINE_LIMIT_INVALID' using errcode = '22023';
  end if;
  timeline_limit := (p_plan ->> 'timeline_limit')::integer;
  if timeline_limit < 0 or timeline_limit > 20
    or (jsonb_array_length(p_plan -> 'timeline_event_types') = 0 and timeline_limit <> 0)
    or (jsonb_array_length(p_plan -> 'timeline_event_types') > 0 and timeline_limit = 0) then
    raise exception 'AI_FACT_PLAN_TIMELINE_LIMIT_INVALID' using errcode = '22023';
  end if;
  if jsonb_array_length(p_plan -> 'windows') = 0
    and (
      jsonb_array_length(p_plan -> 'metrics') > 0
      or jsonb_array_length(p_plan -> 'timeline_event_types') > 0
    ) then
    raise exception 'AI_FACT_PLAN_WINDOW_REQUIRED' using errcode = '22023';
  end if;

  return p_plan;
end;
$$;

create or replace function public.haruwa_ai_build_turn_facts(
  p_user_id uuid,
  p_turn_id uuid,
  p_plan jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  validated_plan jsonb;
  turn_context record;
  existing_bundle jsonb;
  next_bundle jsonb;
begin
  validated_plan := public.haruwa_ai_validate_fact_plan(p_plan);

  select
    turn.id as turn_id,
    turn.status,
    turn.as_of,
    turn.expires_at,
    thread.id as thread_id,
    thread.scope,
    thread.baby_id,
    thread.archived_at,
    family.timezone,
    baby.archived_at as baby_archived_at
  into turn_context
  from public.ai_turns turn
  join public.ai_threads thread on thread.id = turn.thread_id
  join public.families family on family.id = thread.family_id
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
  if turn_context.scope <> 'CHILD' or turn_context.baby_id is null then
    raise exception 'AI_FACTS_CHILD_SCOPE_REQUIRED' using errcode = '22023';
  end if;
  if turn_context.archived_at is not null then
    raise exception 'AI_THREAD_ARCHIVED' using errcode = '55000';
  end if;
  if turn_context.baby_archived_at is not null then
    raise exception 'AI_BABY_ARCHIVED' using errcode = '55000';
  end if;

  select facts.facts_json into existing_bundle
  from public.ai_turn_facts facts
  where facts.turn_id = p_turn_id;
  if found then
    return existing_bundle;
  end if;
  if turn_context.status <> 'RECEIVED' then
    raise exception 'AI_TURN_FACTS_INVALID_STATE' using errcode = '55000';
  end if;

  -- All health-record reads below are performed by this single INSERT
  -- statement. PostgreSQL therefore evaluates every metric and timeline row
  -- against one statement snapshot before the immutable bundle is stored.
  with requested_windows as (
    select window_key, ordinal
    from jsonb_array_elements_text(validated_plan -> 'windows')
      with ordinality requested(window_key, ordinal)
  ), windows as (
    select
      requested.window_key,
      requested.ordinal,
      case requested.window_key
        when 'TODAY_LOCAL' then
          date_trunc('day', turn_context.as_of at time zone turn_context.timezone)
            at time zone turn_context.timezone
        when 'ROLLING_24H' then turn_context.as_of - interval '24 hours'
        when 'ROLLING_72H' then turn_context.as_of - interval '72 hours'
        when 'LAST_7_COMPLETE_DAYS' then
          (date_trunc('day', turn_context.as_of at time zone turn_context.timezone) - interval '7 days')
            at time zone turn_context.timezone
      end as start_at,
      case requested.window_key
        when 'LAST_7_COMPLETE_DAYS' then
          date_trunc('day', turn_context.as_of at time zone turn_context.timezone)
            at time zone turn_context.timezone
        else turn_context.as_of
      end as end_at
    from requested_windows requested
  ), window_metadata as (
    select
      win.window_key,
      win.ordinal,
      win.start_at,
      win.end_at,
      case when exists (
        select 1
        from public.care_events event
        join public.health_observation_items observation
          on observation.event_id = event.id
         and observation.code = 'RECORDING_INCOMPLETE'
        where event.baby_id = turn_context.baby_id
          and event.event_type = 'OBSERVATION'
          and event.deleted_at is null
          and (
            (event.ended_at is not null
              and event.occurred_at < win.end_at
              and event.ended_at > win.start_at)
            or (event.ended_at is null
              and event.occurred_at > win.start_at
              and event.occurred_at - interval '24 hours' < win.end_at)
          )
      ) then 'USER_MARKED_INCOMPLETE' else 'UNKNOWN' end as record_completeness
    from windows win
  ), window_facts as (
    select
      win.ordinal,
      jsonb_build_object(
        'window_key', win.window_key,
        'start', win.start_at,
        'end', win.end_at,
        'timezone', turn_context.timezone,
        'as_of', turn_context.as_of,
        'record_completeness', win.record_completeness,
        'facts', coalesce((
          select jsonb_agg(metric.fact order by metric.metric_order)
          from (
            select 1 as metric_order, jsonb_build_object(
              'fact_id', win.window_key || ':FEEDING_COUNT',
              'metric_key', 'FEEDING_COUNT',
              'recorded_count', count(*),
              'value_count', count(*),
              'source_type', 'HARUWA_RECORD'
            ) as fact
            from public.care_events event
            where validated_plan -> 'metrics' ? 'FEEDING_COUNT'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'FEEDING'
              and event.deleted_at is null
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'FEEDING_COUNT'

            union all
            select 2, jsonb_build_object(
              'fact_id', win.window_key || ':BREAST_COUNT',
              'metric_key', 'BREAST_COUNT',
              'recorded_count', count(*),
              'value_count', count(*),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.feeding_details feeding on feeding.event_id = event.id
            where validated_plan -> 'metrics' ? 'BREAST_COUNT'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'FEEDING'
              and event.deleted_at is null
              and feeding.method = 'BREAST'
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'BREAST_COUNT'

            union all
            select 3, jsonb_build_object(
              'fact_id', win.window_key || ':BOTTLE_COUNT',
              'metric_key', 'BOTTLE_COUNT',
              'recorded_count', count(*),
              'value_count', count(*),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.feeding_details feeding on feeding.event_id = event.id
            where validated_plan -> 'metrics' ? 'BOTTLE_COUNT'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'FEEDING'
              and event.deleted_at is null
              and feeding.method = 'BOTTLE'
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'BOTTLE_COUNT'

            union all
            select 4, jsonb_build_object(
              'fact_id', win.window_key || ':BOTTLE_ML',
              'metric_key', 'BOTTLE_ML',
              'recorded_count', count(*),
              'known_amount_count', count(*) filter (where feeding.amount_known),
              'unknown_amount_count', count(*) filter (where not feeding.amount_known),
              'value_ml', coalesce(sum(feeding.consumed_ml) filter (where feeding.amount_known), 0),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.feeding_details feeding on feeding.event_id = event.id
            where validated_plan -> 'metrics' ? 'BOTTLE_ML'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'FEEDING'
              and event.deleted_at is null
              and feeding.method = 'BOTTLE'
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'BOTTLE_ML'

            union all
            select 5, jsonb_build_object(
              'fact_id', win.window_key || ':BREASTFEEDING_SECONDS',
              'metric_key', 'BREASTFEEDING_SECONDS',
              'recorded_count', count(distinct event.id),
              'value_seconds', coalesce(sum(greatest(
                0,
                extract(epoch from (
                  least(coalesce(segment.ended_at, win.end_at), win.end_at)
                  - greatest(segment.started_at, win.start_at)
                ))
              )), 0)::bigint,
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.feeding_details feeding on feeding.event_id = event.id
            join public.feeding_segments segment on segment.event_id = event.id
            where validated_plan -> 'metrics' ? 'BREASTFEEDING_SECONDS'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'FEEDING'
              and event.deleted_at is null
              and feeding.method = 'BREAST'
              and segment.started_at < win.end_at
              and coalesce(segment.ended_at, win.end_at) > win.start_at
            having validated_plan -> 'metrics' ? 'BREASTFEEDING_SECONDS'

            union all
            select 6, jsonb_build_object(
              'fact_id', win.window_key || ':URINE_COUNT',
              'metric_key', 'URINE_COUNT',
              'recorded_count', count(*),
              'value_count', count(*),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.diaper_details diaper on diaper.event_id = event.id
            where validated_plan -> 'metrics' ? 'URINE_COUNT'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'DIAPER'
              and event.deleted_at is null
              and diaper.has_urine
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'URINE_COUNT'

            union all
            select 7, jsonb_build_object(
              'fact_id', win.window_key || ':STOOL_COUNT',
              'metric_key', 'STOOL_COUNT',
              'recorded_count', count(*),
              'value_count', count(*),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.diaper_details diaper on diaper.event_id = event.id
            where validated_plan -> 'metrics' ? 'STOOL_COUNT'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'DIAPER'
              and event.deleted_at is null
              and diaper.has_stool
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'STOOL_COUNT'

            union all
            select 8, jsonb_build_object(
              'fact_id', win.window_key || ':SLEEP_SECONDS',
              'metric_key', 'SLEEP_SECONDS',
              'recorded_count', count(*),
              'value_seconds', coalesce(sum(greatest(
                0,
                extract(epoch from (
                  least(coalesce(event.ended_at, win.end_at), win.end_at)
                  - greatest(event.occurred_at, win.start_at)
                ))
              )), 0)::bigint,
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            where validated_plan -> 'metrics' ? 'SLEEP_SECONDS'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'SLEEP'
              and event.deleted_at is null
              and event.occurred_at < win.end_at
              and coalesce(event.ended_at, win.end_at) > win.start_at
            having validated_plan -> 'metrics' ? 'SLEEP_SECONDS'

            union all
            select 9, jsonb_build_object(
              'fact_id', win.window_key || ':TEMPERATURE_RANGE',
              'metric_key', 'TEMPERATURE_RANGE',
              'recorded_count', count(*),
              'minimum_celsius', min(measurement.value),
              'maximum_celsius', max(measurement.value),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.measurement_details measurement on measurement.event_id = event.id
            where validated_plan -> 'metrics' ? 'TEMPERATURE_RANGE'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'MEASUREMENT'
              and event.deleted_at is null
              and measurement.kind = 'TEMPERATURE'
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'TEMPERATURE_RANGE'

            union all
            select 10, jsonb_build_object(
              'fact_id', win.window_key || ':LATEST_WEIGHT',
              'metric_key', 'LATEST_WEIGHT',
              'recorded_count', count(*),
              'value_g', (
                select latest.value
                from public.care_events latest_event
                join public.measurement_details latest on latest.event_id = latest_event.id
                where latest_event.baby_id = turn_context.baby_id
                  and latest_event.event_type = 'MEASUREMENT'
                  and latest_event.deleted_at is null
                  and latest.kind = 'WEIGHT'
                  and latest_event.occurred_at >= win.start_at
                  and latest_event.occurred_at < win.end_at
                order by latest_event.occurred_at desc, latest_event.id desc
                limit 1
              ),
              'recorded_at', (
                select latest_event.occurred_at
                from public.care_events latest_event
                join public.measurement_details latest on latest.event_id = latest_event.id
                where latest_event.baby_id = turn_context.baby_id
                  and latest_event.event_type = 'MEASUREMENT'
                  and latest_event.deleted_at is null
                  and latest.kind = 'WEIGHT'
                  and latest_event.occurred_at >= win.start_at
                  and latest_event.occurred_at < win.end_at
                order by latest_event.occurred_at desc, latest_event.id desc
                limit 1
              ),
              'source_type', 'HARUWA_RECORD'
            )
            from public.care_events event
            join public.measurement_details measurement on measurement.event_id = event.id
            where validated_plan -> 'metrics' ? 'LATEST_WEIGHT'
              and event.baby_id = turn_context.baby_id
              and event.event_type = 'MEASUREMENT'
              and event.deleted_at is null
              and measurement.kind = 'WEIGHT'
              and event.occurred_at >= win.start_at
              and event.occurred_at < win.end_at
            having validated_plan -> 'metrics' ? 'LATEST_WEIGHT'
          ) metric
        ), '[]'::jsonb)
      ) as window_json
    from window_metadata win
  ), timeline_candidates as (
    select event.*
    from public.care_events event
    where event.baby_id = turn_context.baby_id
      and event.deleted_at is null
      and validated_plan -> 'timeline_event_types' ? event.event_type
      and exists (
        select 1
        from windows win
        where (
          event.event_type = 'SLEEP'
          and event.occurred_at < win.end_at
          and coalesce(event.ended_at, win.end_at) > win.start_at
        ) or (
          event.event_type <> 'SLEEP'
          and event.occurred_at >= win.start_at
          and event.occurred_at < win.end_at
        )
      )
    order by event.occurred_at desc, event.id desc
    limit (validated_plan ->> 'timeline_limit')::integer
  ), timeline as (
    select coalesce(jsonb_agg(
      jsonb_strip_nulls(jsonb_build_object(
        'fact_id', 'event:' || event.id,
        'source_type', 'HARUWA_RECORD',
        'event_type', event.event_type,
        'occurred_at', event.occurred_at,
        'ended_at', event.ended_at,
        'details', case event.event_type
          when 'FEEDING' then (
            select jsonb_strip_nulls(jsonb_build_object(
              'method', feeding.method,
              'milk_type', feeding.milk_type,
              'amount_known', feeding.amount_known,
              'consumed_ml', feeding.consumed_ml
            ))
            from public.feeding_details feeding where feeding.event_id = event.id
          )
          when 'DIAPER' then (
            select jsonb_strip_nulls(jsonb_build_object(
              'has_urine', diaper.has_urine,
              'has_stool', diaper.has_stool,
              'urine_amount', diaper.urine_amount,
              'stool_amount', diaper.stool_amount,
              'stool_color', diaper.stool_color,
              'stool_consistency', diaper.stool_consistency
            ))
            from public.diaper_details diaper where diaper.event_id = event.id
          )
          when 'MEASUREMENT' then (
            select jsonb_build_object(
              'kind', measurement.kind,
              'value', measurement.value,
              'unit', measurement.unit,
              'measured_at_facility', measurement.measured_at_facility
            )
            from public.measurement_details measurement where measurement.event_id = event.id
          )
          else '{}'::jsonb
        end
      )) order by event.occurred_at desc, event.id desc
    ), '[]'::jsonb) as timeline_json
    from timeline_candidates event
  ), bundle as (
    select jsonb_build_object(
      'schema_version', 1,
      'as_of', turn_context.as_of,
      'timezone', turn_context.timezone,
      'plan', validated_plan,
      'windows', coalesce((
        select jsonb_agg(window_facts.window_json order by window_facts.ordinal)
        from window_facts
      ), '[]'::jsonb),
      'timeline', timeline.timeline_json,
      'limitations', jsonb_build_array(
        'ABSENCE_OF_RECORD_IS_NOT_ABSENCE_OF_EVENT',
        'FREE_TEXT_NOT_INCLUDED'
      )
    ) as facts_json
    from timeline
  )
  insert into public.ai_turn_facts (
    turn_id, schema_version, as_of, facts_json, used_content_versions, expires_at
  )
  select
    turn_context.turn_id,
    1,
    turn_context.as_of,
    bundle.facts_json,
    '[]'::jsonb,
    turn_context.expires_at
  from bundle
  returning facts_json into next_bundle;

  update public.ai_turns
  set status = 'CONTEXT_READY'
  where id = turn_context.turn_id;

  return next_bundle;
end;
$$;

revoke all on function public.haruwa_ai_validate_fact_plan(jsonb) from public, anon, authenticated;
revoke all on function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.haruwa_ai_validate_fact_plan(jsonb) to service_role;
grant execute on function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) to service_role;

alter function public.haruwa_ai_validate_fact_plan(jsonb) set statement_timeout = '5s';
alter function public.haruwa_ai_validate_fact_plan(jsonb) set lock_timeout = '2s';
alter function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) set statement_timeout = '5s';
alter function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) set lock_timeout = '2s';
