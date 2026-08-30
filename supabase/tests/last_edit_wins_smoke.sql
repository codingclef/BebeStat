begin;
set local search_path = extensions, public, auth;
select plan(1);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('66666666-6666-4666-8666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lww-smoke@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('77777777-7777-4777-8777-777777777777', 'LWW smoke family', 'Asia/Tokyo', '66666666-6666-4666-8666-666666666666');

insert into public.family_members (family_id, user_id, role)
values ('77777777-7777-4777-8777-777777777777', '66666666-6666-4666-8666-666666666666', 'owner');

select set_config(
  'request.jwt.claim.sub',
  '66666666-6666-4666-8666-666666666666',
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
  v_device_id uuid := gen_random_uuid();
  v_create_edit_id uuid := gen_random_uuid();
  v_newer_edit_id uuid := gen_random_uuid();
  v_stale_edit_id uuid := gen_random_uuid();
  v_created_at timestamptz := now() - interval '3 minutes';
  v_newer_at timestamptz := now() - interval '1 minute';
  v_stale_at timestamptz := now() - interval '2 minutes';
  v_result jsonb;
  v_note text;
  v_history_count integer;
begin
  if v_family_id is null then
    raise exception 'SMOKE_TEST_OWNER_FAMILY_NOT_FOUND';
  end if;

  v_result := public.sync_baby(jsonb_build_object(
    'id', v_baby_id,
    'scopeId', v_family_id,
    'displayName', 'LWW smoke test',
    'birthDate', current_date,
    'birthTime', null,
    'birthTimezone', 'Asia/Tokyo',
    'version', 1,
    'createdAt', v_created_at,
    'updatedAt', v_created_at,
    'archivedAt', null,
    'deviceId', v_device_id,
    'editId', gen_random_uuid()
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then
    raise exception 'SMOKE_TEST_BABY_CREATE_FAILED: %', v_result;
  end if;

  v_result := public.sync_care_event(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'DIAPER',
      'occurredAt', v_created_at, 'endedAt', null, 'note', 'created',
      'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at, 'deletedAt', null
    ),
    'feeding', null,
    'segments', jsonb_build_array(),
    'diaper', jsonb_build_object('hasUrine', true, 'hasStool', false),
    'deviceId', v_device_id,
    'editId', v_create_edit_id
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then
    raise exception 'SMOKE_TEST_EVENT_CREATE_FAILED: %', v_result;
  end if;

  v_result := public.sync_care_event(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'DIAPER',
      'occurredAt', v_created_at, 'endedAt', null, 'note', 'newer',
      'version', 2, 'createdAt', v_created_at, 'updatedAt', v_newer_at, 'deletedAt', null
    ),
    'feeding', null,
    'segments', jsonb_build_array(),
    'diaper', jsonb_build_object('hasUrine', true, 'hasStool', true),
    'deviceId', v_device_id,
    'editId', v_newer_edit_id
  ), 1);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then
    raise exception 'SMOKE_TEST_NEWER_EDIT_FAILED: %', v_result;
  end if;

  v_result := public.sync_care_event(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'DIAPER',
      'occurredAt', v_created_at, 'endedAt', null, 'note', 'stale',
      'version', 2, 'createdAt', v_created_at, 'updatedAt', v_stale_at, 'deletedAt', null
    ),
    'feeding', null,
    'segments', jsonb_build_array(),
    'diaper', jsonb_build_object('hasUrine', false, 'hasStool', true),
    'deviceId', v_device_id,
    'editId', v_stale_edit_id
  ), 1);
  if v_result ->> '_syncOutcome' <> 'STALE_IGNORED' then
    raise exception 'SMOKE_TEST_STALE_EDIT_NOT_IGNORED: %', v_result;
  end if;

  v_result := public.sync_care_event(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'DIAPER',
      'occurredAt', v_created_at, 'endedAt', null, 'note', 'newer',
      'version', 2, 'createdAt', v_created_at, 'updatedAt', v_newer_at, 'deletedAt', null
    ),
    'feeding', null,
    'segments', jsonb_build_array(),
    'diaper', jsonb_build_object('hasUrine', true, 'hasStool', true),
    'deviceId', v_device_id,
    'editId', v_newer_edit_id
  ), 1);
  if v_result ->> '_syncOutcome' <> 'DUPLICATE' then
    raise exception 'SMOKE_TEST_DUPLICATE_NOT_IDEMPOTENT: %', v_result;
  end if;

  select note into v_note from public.care_events where id = v_event_id;
  select count(*) into v_history_count from public.record_revision_history where entity_id = v_event_id;
  if v_note <> 'newer' or v_history_count <> 2 then
    raise exception 'SMOKE_TEST_FINAL_STATE_FAILED: note %, history %', v_note, v_history_count;
  end if;
end;
$$;

reset role;
select pass('last-edit-wins sync smoke test completed');
select * from finish();
rollback;
