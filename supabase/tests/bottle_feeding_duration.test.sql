begin;
set local search_path = extensions, public, auth;
select plan(1);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bottle-duration@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('a1000000-0000-4000-8000-000000000002', 'bottle duration family', 'Asia/Tokyo', 'a1000000-0000-4000-8000-000000000001');

insert into public.family_members (family_id, user_id, role)
values ('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'owner');

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
set local role authenticated;

do $$
declare
  v_baby_id uuid := 'a1000000-0000-4000-8000-000000000003';
  v_event_id uuid := 'a1000000-0000-4000-8000-000000000004';
  v_device_id uuid := 'a1000000-0000-4000-8000-000000000005';
  v_created_at timestamptz := now() - interval '5 minutes';
  v_result jsonb;
  v_duration integer;
begin
  v_result := public.sync_baby(jsonb_build_object(
    'id', v_baby_id, 'scopeId', 'a1000000-0000-4000-8000-000000000002', 'displayName', 'duration test',
    'birthDate', current_date, 'birthTime', null, 'birthTimezone', 'Asia/Tokyo',
    'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at,
    'archivedAt', null, 'deviceId', v_device_id, 'editId', 'a1000000-0000-4000-8000-000000000006'
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'BOTTLE_DURATION_BABY_FAILED: %', v_result; end if;

  v_result := public.sync_care_event_v3(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'FEEDING',
      'occurredAt', v_created_at, 'endedAt', null, 'note', null,
      'version', 1, 'createdAt', v_created_at, 'updatedAt', v_created_at, 'deletedAt', null
    ),
    'feeding', jsonb_build_object(
      'eventId', v_event_id, 'method', 'BOTTLE', 'milkType', 'FORMULA',
      'offeredMl', 80, 'consumedMl', 70, 'amountKnown', true, 'durationSeconds', 630
    ),
    'segments', jsonb_build_array(), 'diaper', null, 'measurement', null,
    'observations', jsonb_build_array(), 'deviceId', v_device_id,
    'editId', 'a1000000-0000-4000-8000-000000000007'
  ), null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'BOTTLE_DURATION_CREATE_FAILED: %', v_result; end if;

  -- A pre-v3 client does not send the additive key. Its newer edit must not
  -- erase a duration that another device already stored.
  v_result := public.sync_care_event_v2(jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event_id, 'babyId', v_baby_id, 'eventType', 'FEEDING',
      'occurredAt', v_created_at, 'endedAt', null, 'note', 'old client edit',
      'version', 2, 'createdAt', v_created_at, 'updatedAt', v_created_at + interval '1 minute', 'deletedAt', null
    ),
    'feeding', jsonb_build_object(
      'eventId', v_event_id, 'method', 'BOTTLE', 'milkType', 'FORMULA',
      'offeredMl', 80, 'consumedMl', 70, 'amountKnown', true
    ),
    'segments', jsonb_build_array(), 'diaper', null, 'measurement', null,
    'observations', jsonb_build_array(), 'deviceId', v_device_id,
    'editId', 'a1000000-0000-4000-8000-000000000008'
  ), 1);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then raise exception 'BOTTLE_DURATION_OLD_CLIENT_EDIT_FAILED: %', v_result; end if;

  select duration_seconds into v_duration from public.feeding_details where event_id = v_event_id;
  if v_duration <> 630 then raise exception 'BOTTLE_DURATION_NOT_PRESERVED: %', v_duration; end if;
end;
$$;

reset role;
select pass('bottle duration persists and remains compatible with v2 clients');
select * from finish();
rollback;
