begin;

select set_config(
  'request.jwt.claim.sub',
  (select user_id::text from public.family_members where role = 'owner' order by joined_at limit 1),
  true
);
set local role authenticated;

do $$
declare
  v_family_id uuid := (
    select family_id from public.family_members
    where user_id = auth.uid() and role = 'owner'
    order by joined_at limit 1
  );
  v_baby_id uuid := gen_random_uuid();
  v_event_id uuid := gen_random_uuid();
  v_observation_event_id uuid := gen_random_uuid();
  v_device_id uuid := gen_random_uuid();
  v_created_at timestamptz := now() - interval '3 minutes';
  v_result jsonb;
  v_measurement_count integer;
  v_observation_count integer;
begin
  if v_family_id is null then raise exception 'SMOKE_TEST_OWNER_FAMILY_NOT_FOUND'; end if;

  v_result := public.sync_baby(jsonb_build_object(
    'id', v_baby_id, 'scopeId', v_family_id, 'displayName', 'v0.2 smoke test',
    'birthDate', current_date, 'birthTime', null, 'birthTimezone', 'Asia/Tokyo',
    'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at,
    'archivedAt', null, 'deviceId', v_device_id, 'editId', gen_random_uuid()
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'V02_BABY_CREATE_FAILED: %', v_result; end if;

  v_result := public.sync_care_event_v2(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'MEASUREMENT',
      'occurredAt', v_created_at, 'endedAt', null, 'note', null,
      'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at, 'deletedAt', null
    ),
    'feeding', null, 'segments', jsonb_build_array(), 'diaper', null,
    'measurement', jsonb_build_object('kind', 'TEMPERATURE', 'value', 37.2, 'unit', 'CELSIUS', 'measuredAtFacility', false),
    'observations', jsonb_build_array(), 'deviceId', v_device_id, 'editId', gen_random_uuid()
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'V02_MEASUREMENT_CREATE_FAILED: %', v_result; end if;

  v_result := public.sync_care_event_v2(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_observation_event_id, 'babyId', v_baby_id, 'eventType', 'OBSERVATION',
      'occurredAt', v_created_at, 'endedAt', null, 'note', 'cheek',
      'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at, 'deletedAt', null
    ),
    'feeding', null, 'segments', jsonb_build_array(), 'diaper', null, 'measurement', null,
    'observations', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'code', 'RASH', 'value', 'PRESENT')),
    'deviceId', v_device_id, 'editId', gen_random_uuid()
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'V02_OBSERVATION_CREATE_FAILED: %', v_result; end if;

  select count(*) into v_measurement_count from public.measurement_details where event_id = v_event_id;
  select count(*) into v_observation_count from public.health_observation_items where event_id = v_observation_event_id;
  if v_measurement_count <> 1 or v_observation_count <> 1 then
    raise exception 'V02_DETAIL_COUNTS_FAILED: measurement %, observation %', v_measurement_count, v_observation_count;
  end if;
end;
$$;

rollback;
