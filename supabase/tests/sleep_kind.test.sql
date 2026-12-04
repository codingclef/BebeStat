begin;
set local search_path = extensions, public, auth;
select plan(1);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('91919191-9191-4191-8191-919191919191', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'sleep-kind@example.com', '', now(), now(), now());
insert into public.families (id, name, created_by)
values ('92929292-9292-4292-8292-929292929292', 'Sleep fixture', '91919191-9191-4191-8191-919191919191');
insert into public.family_members (family_id, user_id, role)
values ('92929292-9292-4292-8292-929292929292', '91919191-9191-4191-8191-919191919191', 'owner');
insert into public.babies (id, family_id, display_name, birth_date, created_by, updated_by)
values ('93939393-9393-4393-8393-939393939393', '92929292-9292-4292-8292-929292929292', 'Sleep fixture',
  now()::date, '91919191-9191-4191-8191-919191919191', '91919191-9191-4191-8191-919191919191');

select set_config('request.jwt.claim.sub', '91919191-9191-4191-8191-919191919191', true);
set local role authenticated;

do $$
declare
  v_event_id uuid := gen_random_uuid();
  v_started_at timestamptz := now() - interval '12 hours';
  v_ended_at timestamptz := now() - interval '1 hour';
  v_corrected_start timestamptz := v_started_at - interval '15 minutes';
  v_corrected_end timestamptz := v_ended_at + interval '5 minutes';
  v_open jsonb := jsonb_build_object('id', v_event_id, 'babyId', '93939393-9393-4393-8393-939393939393',
    'eventType', 'SLEEP', 'occurredAt', v_started_at, 'createdAt', v_started_at, 'updatedAt', v_started_at);
  v_finish jsonb := v_open || jsonb_build_object('endedAt', v_ended_at, 'updatedAt', v_ended_at);
  v_base jsonb := jsonb_build_object('deviceId', gen_random_uuid(), 'event', v_open);
  v_label jsonb := jsonb_build_object('kind', 'NIGHT', 'id', gen_random_uuid(), 'editedAt', now() - interval '20 minutes', 'only', true);
  v_result jsonb;
  v_cursor timestamptz;
begin
  perform public.sync_care_event_v2(v_base || jsonb_build_object('editId', gen_random_uuid()));
  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit', v_label));
  if v_result ->> 'sleep_kind' is distinct from 'NIGHT'
    or (v_result ->> 'client_edited_at')::timestamptz is distinct from v_started_at
  then raise exception 'category edit changed interval clock: %', v_result; end if;
  if not exists (select 1 from public.record_revision_history
    where entity_id = v_event_id and payload ->> 'sleepKindOnly' = 'true'
      and payload #> '{event,sleep_kind}' = 'null'::jsonb and payload #> '{event,ended_at}' = 'null'::jsonb)
  then raise exception 'active category history did not preserve a narrow recovery'; end if;
  v_cursor := (v_result ->> 'updated_at')::timestamptz;
  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit', v_label));
  if v_result ->> '_syncOutcome' is distinct from 'DUPLICATE'
  then raise exception 'category replay was applied: %', v_result; end if;

  v_result := public.sync_care_event_v2(v_base || jsonb_build_object('event', v_finish, 'editId', gen_random_uuid()));
  if v_result ->> 'sleep_kind' is distinct from 'NIGHT'
    or (v_result ->> 'ended_at')::timestamptz is distinct from v_ended_at
    or (v_result ->> 'updated_at')::timestamptz <= v_cursor
  then raise exception 'older legacy finish lost or skipped by cursor: %', v_result; end if;

  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit',
    v_label || jsonb_build_object('kind', 'NAP', 'id', gen_random_uuid(), 'editedAt', now() - interval '10 minutes')));
  if v_result ->> 'sleep_kind' is distinct from 'NAP'
    or (v_result ->> 'ended_at')::timestamptz is distinct from v_ended_at
  then raise exception 'label on stale open copy reopened a sleep: %', v_result; end if;

  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('editId', gen_random_uuid(), 'sleepKindEdit',
    v_label || jsonb_build_object('kind', null, 'id', gen_random_uuid(), 'editedAt', now() - interval '5 minutes', 'only', false)));
  if v_result ->> 'sleep_kind' is not null or v_result ->> 'sleep_kind_edit_id' is null
    or (v_result ->> 'ended_at')::timestamptz is distinct from v_ended_at
  then raise exception 'stale interval prevented explicit category clear or lost duration: %', v_result; end if;
  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit', v_label));
  if v_result ->> '_syncOutcome' is distinct from 'STALE_IGNORED'
  then raise exception 'stale category replaced explicit clear: %', v_result; end if;

  begin
    perform public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit',
      v_label || jsonb_build_object('kind', 'INVALID', 'only', false)));
    raise exception 'invalid category accepted';
  exception when invalid_parameter_value then null;
  end;

  v_result := public.sync_care_event_v2(v_base || jsonb_build_object('editId', gen_random_uuid(),
    'event', v_open || jsonb_build_object('occurredAt', v_corrected_start, 'updatedAt', now() - interval '4 minutes')));
  if v_result ->> '_syncOutcome' is distinct from 'APPLIED'
    or (v_result ->> 'occurred_at')::timestamptz is distinct from v_corrected_start
    or (v_result ->> 'ended_at')::timestamptz is distinct from v_ended_at
  then raise exception 'an open-copy start correction lost the synced end: %', v_result; end if;

  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('editId', gen_random_uuid(),
    'event', v_open || jsonb_build_object('occurredAt', v_corrected_end, 'updatedAt', now() - interval '3 minutes'),
    'sleepKindEdit', v_label || jsonb_build_object('kind', 'NAP', 'id', gen_random_uuid(), 'editedAt', now() - interval '3 minutes', 'only', false)));
  if v_result ->> '_syncOutcome' is distinct from 'APPLIED'
    or (v_result ->> 'occurred_at')::timestamptz is distinct from v_corrected_start
    or (v_result ->> 'ended_at')::timestamptz is distinct from v_ended_at
    or v_result ->> 'sleep_kind' is distinct from 'NAP'
  then raise exception 'invalid open-copy start changed the saved interval or lost the category: %', v_result; end if;

  v_result := public.sync_care_event_v2(v_base || jsonb_build_object('editId', gen_random_uuid(),
    'event', v_finish || jsonb_build_object('occurredAt', v_corrected_start, 'endedAt', v_corrected_end, 'updatedAt', now() - interval '2 minutes')));
  if (v_result ->> 'ended_at')::timestamptz is distinct from v_corrected_end
  then raise exception 'explicit end correction was lost: %', v_result; end if;

  perform set_config('request.jwt.claim.sub', '94949494-9494-4494-8494-949494949494', true);
  begin
    perform public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit', v_label));
    raise exception 'nonmember category edit accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '91919191-9191-4191-8191-919191919191', true);

  v_result := public.sync_care_event_v2(v_base || jsonb_build_object(
    'event', v_open || jsonb_build_object('endedAt', null, 'deletedAt', now(), 'updatedAt', now()), 'editId', gen_random_uuid()));
  v_result := public.sync_care_sleep_event(v_base || jsonb_build_object('sleepKindEdit',
    v_label || jsonb_build_object('id', gen_random_uuid(), 'editedAt', now())));
  if v_result ->> 'deleted_at' is null or v_result ->> 'sleep_kind' is distinct from 'NAP'
    or (v_result ->> 'ended_at')::timestamptz is distinct from v_corrected_end
  then raise exception 'category edit changed a tombstoned sleep: %', v_result; end if;
end;
$$;

reset role;
select pass('sleep edits preserve a synced end, independent classification, and cursor ordering');
select * from finish();
rollback;
