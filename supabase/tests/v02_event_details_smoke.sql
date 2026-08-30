begin;
set local search_path = extensions, public, auth;
select plan(1);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('88888888-8888-4888-8888-888888888888', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v02-smoke@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('99999999-9999-4999-8999-999999999999', 'v0.2 smoke family', 'Asia/Tokyo', '88888888-8888-4888-8888-888888888888');

insert into public.family_members (family_id, user_id, role)
values ('99999999-9999-4999-8999-999999999999', '88888888-8888-4888-8888-888888888888', 'owner');

select set_config(
  'request.jwt.claim.sub',
  '88888888-8888-4888-8888-888888888888',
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
  v_deleted_measurement_event_id uuid := gen_random_uuid();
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
      'id', v_deleted_measurement_event_id, 'babyId', v_baby_id, 'eventType', 'MEASUREMENT',
      'occurredAt', v_created_at, 'endedAt', null, 'note', null,
      'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at, 'deletedAt', v_created_at
    ),
    'measurement', jsonb_build_object('kind', 'WEIGHT', 'value', 30230000, 'unit', 'G', 'measuredAtFacility', false),
    'observations', jsonb_build_array(), 'deviceId', v_device_id, 'editId', gen_random_uuid()
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'V02_INVALID_MEASUREMENT_DELETE_FAILED: %', v_result; end if;
  if exists (select 1 from public.measurement_details where event_id = v_deleted_measurement_event_id) then
    raise exception 'V02_INVALID_MEASUREMENT_DETAIL_REINSERTED';
  end if;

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

reset role;
select pass('v0.2 event details smoke test completed');
select * from finish();
rollback;
