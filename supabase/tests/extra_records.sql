begin;
set local search_path = extensions, public, auth;
select plan(1);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('81111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'extra-record@example.invalid', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('82222222-2222-4222-8222-222222222222', 'Extra records smoke test', 'Asia/Tokyo', '81111111-1111-4111-8111-111111111111');

insert into public.family_members (family_id, user_id, role)
values ('82222222-2222-4222-8222-222222222222', '81111111-1111-4111-8111-111111111111', 'owner');

select set_config('request.jwt.claim.sub', '81111111-1111-4111-8111-111111111111', true);
set local role authenticated;

do $$
declare
  family uuid := '82222222-2222-4222-8222-222222222222';
  baby uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  device uuid := gen_random_uuid();
  preset_id uuid := gen_random_uuid();
  at_time timestamptz := now() - interval '2 minutes';
  event jsonb;
  write jsonb;
  delta jsonb;
  preset jsonb;
begin
  perform public.sync_baby(jsonb_build_object(
    'id', baby, 'scopeId', family, 'displayName', 'Test baby', 'birthDate', current_date,
    'birthTimezone', 'Asia/Tokyo', 'version', 1, 'createdAt', at_time, 'updatedAt', at_time,
    'deviceId', device, 'editId', gen_random_uuid()
  ), null);
  preset := jsonb_build_object('id', preset_id, 'babyId', baby, 'name', 'Vitamin D', 'updatedAt', at_time);
  perform public.sync_supplement_preset(preset, gen_random_uuid());
  begin
    perform public.sync_supplement_preset(
      preset || jsonb_build_object('name', chr(160) || 'Vitamin D'), gen_random_uuid()
    );
    raise exception 'preset accepted Unicode boundary space';
  exception when check_violation then null;
  end;
  event := jsonb_build_object('id', event_id, 'babyId', baby, 'eventType', 'SUPPLEMENT',
    'extra', jsonb_build_object('kind', 'SUPPLEMENT', 'name', 'Vitamin D'),
    'occurredAt', at_time, 'updatedAt', at_time, 'createdAt', at_time, 'version', 1);
  write := jsonb_build_object('event', event, 'deviceId', device, 'editId', gen_random_uuid());
  begin
    perform public.sync_extra_care_event(jsonb_set(write, '{event,extra,name}', to_jsonb('e' || chr(769))));
    raise exception 'supplement accepted non-NFC record name';
  exception when check_violation then null;
  end;
  if (public.sync_extra_care_event(write) ->> '_syncOutcome') is distinct from 'APPLIED'
    or exists (select 1 from public.care_events where id = event_id) then
    raise exception 'extra record was not applied or leaked into legacy reads';
  end if;
  if (public.sync_extra_care_event(write) ->> '_syncOutcome') is distinct from 'DUPLICATE' then
    raise exception 'duplicate event edit was not idempotent';
  end if;
  begin
    perform public.sync_care_event_v3(write, null);
    raise exception 'legacy RPC accepted a new type';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sync_care_event_v2(jsonb_set(write, '{event}', event - 'eventType'), null);
    raise exception 'legacy RPC accepted a missing event type';
  exception when invalid_parameter_value then null;
  end;
  perform public.sync_supplement_preset(
    preset || jsonb_build_object('name', 'New name', 'updatedAt', now(), 'archivedAt', now()), gen_random_uuid()
  );
  event := event || jsonb_build_object('occurredAt', at_time + interval '10 seconds', 'updatedAt', now());
  perform public.sync_extra_care_event(write || jsonb_build_object('event', event, 'editId', gen_random_uuid()));
  if exists (select 1 from public.record_revision_history where entity_id = event_id)
    or not exists (select 1 from public.list_care_revisions(family, 30) where entity_id = event_id and payload #>> '{extra,name}' = 'Vitamin D') then
    raise exception 'revision failed legacy visibility or detail preservation';
  end if;
  delta := public.pull_bebestat_records(family, '-infinity', '00000000-0000-0000-0000-000000000000', 0);
  if jsonb_array_length(delta -> 'legacy') <> 0
    or jsonb_array_length(delta -> 'extras') <> 2
    or delta #>> '{extras,1,row,extra,name}' is distinct from 'Vitamin D' then
    raise exception 'unexpected scoped delta or retroactive name edit';
  end if;
  if jsonb_array_length(public.pull_bebestat_records(family, '-infinity', '00000000-0000-0000-0000-000000000000', (delta #>> '{extras,1,sequence}')::bigint) -> 'extras') <> 0 then
    raise exception 'delta did not advance';
  end if;
  event := event || jsonb_build_object(
    'occurredAt', now() + interval '1 hour', 'updatedAt', now() + interval '1 second', 'deletedAt', now()
  );
  if (public.sync_extra_care_event(write || jsonb_build_object('event', event, 'editId', gen_random_uuid())) ->> '_syncOutcome') is distinct from 'APPLIED' then
    raise exception 'deletion must use canonical time of the existing record';
  end if;
  event := event || jsonb_build_object('id', gen_random_uuid());
  if (public.sync_extra_care_event(write || jsonb_build_object('event', event, 'editId', gen_random_uuid())) ->> '_syncOutcome') is distinct from 'DUPLICATE' then
    raise exception 'deletion of an unaccepted draft must drain the queue';
  end if;
  event := event || jsonb_build_object('occurredAt', at_time);
  if (public.sync_extra_care_event(write || jsonb_build_object('event', event, 'editId', gen_random_uuid())) ->> '_syncOutcome') is distinct from 'APPLIED' then
    raise exception 'a valid deletion must publish a tombstone before a delayed create';
  end if;
  event := (event - 'deletedAt') || jsonb_build_object('updatedAt', at_time);
  if (public.sync_extra_care_event(write || jsonb_build_object('event', event, 'editId', gen_random_uuid())) ->> '_syncOutcome') is distinct from 'STALE_IGNORED' then
    raise exception 'a delayed create must not undo the deletion';
  end if;

  begin
    perform public.pull_bebestat_records(gen_random_uuid(), '-infinity', '00000000-0000-0000-0000-000000000000', 0);
    raise exception 'unrelated family read was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select pass('Extra records retain history and share only through the versioned family boundary');
select * from finish();
rollback;
