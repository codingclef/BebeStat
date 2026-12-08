begin;
set local search_path = extensions, public, auth;
select plan(1);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('91111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'solid-food@example.invalid', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('92222222-2222-4222-8222-222222222222', 'Solid food test', 'Asia/Tokyo', '91111111-1111-4111-8111-111111111111');

insert into public.family_members (family_id, user_id, role)
values ('92222222-2222-4222-8222-222222222222', '91111111-1111-4111-8111-111111111111', 'owner');

select set_config('request.jwt.claim.sub', '91111111-1111-4111-8111-111111111111', true);
set local role authenticated;

do $$
declare
  family uuid := '92222222-2222-4222-8222-222222222222';
  baby uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  device uuid := gen_random_uuid();
  empty_cursor uuid := '00000000-0000-0000-0000-000000000000';
  at_time timestamptz := now() - interval '2 minutes';
  event jsonb;
  write jsonb;
  old_delta jsonb;
  new_delta jsonb;
  preset jsonb;
begin
  perform public.sync_baby(jsonb_build_object(
    'id', baby, 'scopeId', family, 'displayName', 'Test baby', 'birthDate', current_date,
    'birthTimezone', 'Asia/Tokyo', 'version', 1, 'createdAt', at_time, 'updatedAt', at_time,
    'deviceId', device, 'editId', gen_random_uuid()
  ), null);
  preset := jsonb_build_object('id', gen_random_uuid(), 'babyId', baby, 'name', '쌀미음', 'updatedAt', at_time);
  perform public.sync_solid_food_preset(preset, gen_random_uuid());
  begin
    perform public.sync_supplement_preset(preset, gen_random_uuid());
    raise exception 'the old preset writer accepted a solid-food ID';
  exception when insufficient_privilege then null;
  end;

  event := jsonb_build_object('id', event_id, 'babyId', baby, 'eventType', 'SOLID_FOOD',
    'extra', jsonb_build_object('kind', 'SOLID_FOOD', 'name', '쌀미음'), 'note', '두 숟가락',
    'occurredAt', at_time, 'updatedAt', at_time, 'createdAt', at_time, 'version', 1);
  write := jsonb_build_object('event', event, 'deviceId', device, 'editId', gen_random_uuid());
  begin
    perform public.sync_extra_care_event(write);
    raise exception 'the old event writer accepted solid food';
  exception when check_violation then null;
  end;
  begin
    perform public.sync_extra_care_event_v2(jsonb_set(write, '{event,note}', to_jsonb(123)));
    raise exception 'the solid-food writer coerced a non-string memo';
  exception when check_violation then null;
  end;
  begin
    perform public.sync_extra_care_event_v2(jsonb_set(write, '{event,note}', to_jsonb(repeat('🥣', 1001))));
    raise exception 'the solid-food writer exceeded the UTF-16 memo limit';
  exception when check_violation then null;
  end;
  if (public.sync_extra_care_event_v2(write) ->> '_syncOutcome') is distinct from 'APPLIED'
    or (public.sync_extra_care_event_v2(write) ->> '_syncOutcome') is distinct from 'DUPLICATE' then
    raise exception 'solid-food creation was missing or applied twice';
  end if;

  perform public.sync_supplement_preset(preset || jsonb_build_object('id', gen_random_uuid()), gen_random_uuid());
  old_delta := public.pull_bebestat_records(family, '-infinity', empty_cursor, 0);
  new_delta := public.pull_bebestat_records_v2(family, '-infinity', empty_cursor, 0);
  if jsonb_array_length(old_delta -> 'legacy') <> 0 or jsonb_array_length(old_delta -> 'extras') <> 1
    or jsonb_array_length(new_delta -> 'legacy') <> 0 or jsonb_array_length(new_delta -> 'extras') <> 3
    or new_delta #>> '{extras,0,row,kind}' is distinct from 'SOLID_FOOD'
    or new_delta #>> '{extras,1,row,note}' is distinct from '두 숟가락'
    or exists (select 1 from public.care_events where id = event_id) then
    raise exception 'food record or preset leaked to the old projection or was absent from the new one';
  end if;

  event := event || jsonb_build_object('note', '세 숟가락', 'updatedAt', at_time + interval '1 second');
  perform public.sync_extra_care_event_v2(write || jsonb_build_object('event', event, 'editId', gen_random_uuid()));
  event := event || jsonb_build_object('note', '오래된 메모', 'updatedAt', now(), 'deletedAt', now());
  perform public.sync_extra_care_event_v2(write || jsonb_build_object('event', event, 'editId', gen_random_uuid()));
  new_delta := public.pull_bebestat_records_v2(family, '-infinity', empty_cursor, 0);
  if new_delta #>> '{extras,2,row,note}' is distinct from '세 숟가락'
    or new_delta #>> '{extras,2,row,deleted_at}' is null
    or exists (select 1 from public.list_care_revisions(family, 30) where entity_id = event_id)
    or not exists (select 1 from public.list_care_revisions_v2(family, 30)
      where entity_id = event_id and payload #>> '{event,note}' = '두 숟가락')
    or exists (select 1 from public.record_revision_history where entity_id = event_id) then
    raise exception 'solid-food deletion or revision lost the note or leaked to an old reader';
  end if;
  begin
    perform public.pull_bebestat_records_v2(gen_random_uuid(), '-infinity', empty_cursor, 0);
    raise exception 'unrelated family reads were accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select pass('Solid food is isolated by protocol and preserves its memo and history');
select * from finish();
rollback;
