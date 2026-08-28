-- v0.2 adds observational event types without changing the bounded LWW core.
-- The wrapper delegates conflict/idempotency handling to sync_care_event and
-- writes details only when that core reports APPLIED.

alter table public.care_events drop constraint if exists care_events_event_type_check;
alter table public.care_events add constraint care_events_event_type_check
  check (event_type in ('FEEDING', 'DIAPER', 'SLEEP', 'MEASUREMENT', 'OBSERVATION'));

create table if not exists public.measurement_details (
  event_id uuid primary key references public.care_events(id) on delete cascade,
  kind text not null check (kind in ('WEIGHT', 'TEMPERATURE')),
  value numeric(7,2) not null check (value > 0),
  unit text not null check (
    (kind = 'WEIGHT' and unit = 'G') or
    (kind = 'TEMPERATURE' and unit = 'CELSIUS')
  ),
  measured_at_facility boolean
);

create table if not exists public.health_observation_items (
  id uuid primary key,
  event_id uuid not null references public.care_events(id) on delete cascade,
  code text not null check (code in (
    'ALERTNESS', 'FEEDING_BEHAVIOR', 'VOMITING', 'SKIN', 'BREATHING',
    'RASH', 'OTHER', 'RECORDING_INCOMPLETE'
  )),
  value text not null check (char_length(value) between 1 and 200)
);

create index if not exists health_observation_items_event_idx
  on public.health_observation_items(event_id);

alter table public.measurement_details enable row level security;
alter table public.health_observation_items enable row level security;

drop policy if exists measurement_details_select_member on public.measurement_details;
create policy measurement_details_select_member on public.measurement_details
  for select to authenticated
  using (public.is_family_member(public.care_event_family_id(event_id)));

drop policy if exists health_observation_items_select_member on public.health_observation_items;
create policy health_observation_items_select_member on public.health_observation_items
  for select to authenticated
  using (public.is_family_member(public.care_event_family_id(event_id)));

grant select on public.measurement_details, public.health_observation_items to authenticated;

create or replace function public.care_event_sync_snapshot(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'event', to_jsonb(e),
    'feeding', (select to_jsonb(f) from public.feeding_details f where f.event_id = e.id),
    'segments', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.sequence)
      from public.feeding_segments s where s.event_id = e.id
    ), '[]'::jsonb),
    'diaper', (select to_jsonb(d) from public.diaper_details d where d.event_id = e.id),
    'measurement', (select to_jsonb(m) from public.measurement_details m where m.event_id = e.id),
    'observations', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.id)
      from public.health_observation_items o where o.event_id = e.id
    ), '[]'::jsonb)
  )
  from public.care_events e
  where e.id = p_event_id;
$$;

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

revoke all on function public.care_event_sync_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.sync_care_event_v2(jsonb, integer) from public, anon;
grant execute on function public.sync_care_event_v2(jsonb, integer) to authenticated;
alter function public.sync_care_event_v2(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_care_event_v2(jsonb, integer) set lock_timeout = '2s';
