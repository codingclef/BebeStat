-- A malformed local measurement must not poison the rest of a device queue.
-- Keep the database range aligned with the client and allow an invalid legacy
-- measurement to be deleted without re-inserting its detail row.

alter table public.measurement_details
  drop constraint if exists measurement_details_value_check;
alter table public.measurement_details
  drop constraint if exists measurement_details_kind_value_check;
alter table public.measurement_details
  add constraint measurement_details_kind_value_check check (
    (kind = 'WEIGHT' and value between 100 and 99999) or
    (kind = 'TEMPERATURE' and value between 30 and 45)
  );

create or replace function public.sync_care_event_v2(p_payload jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
  event_payload jsonb := p_payload -> 'event';
  measurement_payload jsonb := p_payload -> 'measurement';
  observations_payload jsonb := coalesce(p_payload -> 'observations', '[]'::jsonb);
  v_event_id uuid := (event_payload ->> 'id')::uuid;
  v_event_type text := event_payload ->> 'eventType';
  observation jsonb;
begin
  result := public.sync_care_event(p_payload, p_expected_version);
  if result ->> '_syncOutcome' <> 'APPLIED' then
    return result;
  end if;

  if event_payload ->> 'deletedAt' is not null then
    delete from public.measurement_details where event_id = v_event_id;
    delete from public.health_observation_items where event_id = v_event_id;
    return result;
  end if;

  if v_event_type = 'MEASUREMENT' then
    if measurement_payload is null then
      raise exception 'MEASUREMENT_DETAIL_REQUIRED' using errcode = '23514';
    end if;
    insert into public.measurement_details (event_id, kind, value, unit, measured_at_facility)
    values (
      v_event_id,
      measurement_payload ->> 'kind',
      (measurement_payload ->> 'value')::numeric,
      measurement_payload ->> 'unit',
      nullif(measurement_payload ->> 'measuredAtFacility', '')::boolean
    ) on conflict (event_id) do update set
      kind = excluded.kind,
      value = excluded.value,
      unit = excluded.unit,
      measured_at_facility = excluded.measured_at_facility;
    delete from public.health_observation_items where event_id = v_event_id;
  elsif v_event_type = 'OBSERVATION' then
    if jsonb_array_length(observations_payload) = 0 then
      raise exception 'OBSERVATION_ITEM_REQUIRED' using errcode = '23514';
    end if;
    delete from public.health_observation_items where event_id = v_event_id;
    for observation in select value from jsonb_array_elements(observations_payload) loop
      insert into public.health_observation_items (id, event_id, code, value)
      values (
        (observation ->> 'id')::uuid,
        v_event_id,
        observation ->> 'code',
        observation ->> 'value'
      );
    end loop;
    delete from public.measurement_details where event_id = v_event_id;
  else
    delete from public.measurement_details where event_id = v_event_id;
    delete from public.health_observation_items where event_id = v_event_id;
  end if;

  return result;
end;
$$;

revoke all on function public.sync_care_event_v2(jsonb, integer) from public, anon;
grant execute on function public.sync_care_event_v2(jsonb, integer) to authenticated;
alter function public.sync_care_event_v2(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_care_event_v2(jsonb, integer) set lock_timeout = '2s';
