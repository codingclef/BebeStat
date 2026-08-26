-- A version mismatch is an application-level conflict, not a PostgreSQL
-- serialization failure. Using 40001 made the previous client treat a
-- permanent conflict as retryable work.

create or replace function public.sync_baby(p_baby jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  v_baby_id uuid := (p_baby ->> 'id')::uuid;
  v_family_id uuid := (p_baby ->> 'scopeId')::uuid;
  requested_version integer := coalesce((p_baby ->> 'version')::integer, 1);
  requested_archived_at timestamptz := nullif(p_baby ->> 'archivedAt', '')::timestamptz;
  current_version integer;
  current_archived_at timestamptz;
  existing_family_id uuid;
  result_row public.babies;
begin
  if current_user_id is null or not public.is_family_member(v_family_id) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;

  select version, family_id, archived_at
  into current_version, existing_family_id, current_archived_at
  from public.babies
  where id = v_baby_id;

  if existing_family_id is not null and existing_family_id <> v_family_id then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_expected_version is not null and requested_version <= p_expected_version then
    raise exception 'INVALID_VERSION' using errcode = '22023';
  end if;

  if current_version is null then
    if p_expected_version is not null then
      raise exception 'SYNC_CONFLICT' using errcode = 'P0001';
    end if;
    if requested_archived_at is not null then
      raise exception 'CANNOT_CREATE_ARCHIVED_BABY' using errcode = '22023';
    end if;
    insert into public.babies (id, family_id, display_name, birth_date, birth_time, birth_timezone, version, created_by, updated_by, created_at, updated_at, archived_at)
    values (v_baby_id, v_family_id, p_baby ->> 'displayName', (p_baby ->> 'birthDate')::date, nullif(p_baby ->> 'birthTime', '')::time,
      coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'), requested_version, current_user_id, current_user_id,
      coalesce((p_baby ->> 'createdAt')::timestamptz, now()), now(), null)
    returning * into result_row;
  elsif current_version = requested_version then
    select * into result_row from public.babies where id = v_baby_id;
  else
    if current_archived_at is distinct from requested_archived_at then
      if not public.is_family_owner(v_family_id) then
        raise exception 'OWNER_REQUIRED' using errcode = '42501';
      end if;

      perform 1 from public.families where id = v_family_id for update;
      if requested_archived_at is not null then
        if not exists (
          select 1 from public.babies
          where family_id = v_family_id and archived_at is null and id <> v_baby_id
        ) then
          raise exception 'LAST_ACTIVE_BABY' using errcode = '23514';
        end if;
        if exists (
          select 1
          from public.care_events e
          join public.feeding_details f on f.event_id = e.id
          where e.baby_id = v_baby_id and e.deleted_at is null and e.ended_at is null and f.method = 'BREAST'
        ) then
          raise exception 'ACTIVE_FEEDING_TIMER' using errcode = '23514';
        end if;
      end if;
    end if;

    update public.babies set
      display_name = p_baby ->> 'displayName',
      birth_date = (p_baby ->> 'birthDate')::date,
      birth_time = nullif(p_baby ->> 'birthTime', '')::time,
      birth_timezone = coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'),
      archived_at = requested_archived_at,
      version = requested_version,
      updated_by = current_user_id,
      updated_at = now()
    where id = v_baby_id and family_id = v_family_id and version = p_expected_version
    returning * into result_row;
    if result_row.id is null then
      raise exception 'SYNC_CONFLICT' using errcode = 'P0001';
    end if;
  end if;

  return to_jsonb(result_row);
end;
$$;

create or replace function public.sync_care_event(p_payload jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_payload jsonb := p_payload -> 'event';
  feeding_payload jsonb := p_payload -> 'feeding';
  diaper_payload jsonb := p_payload -> 'diaper';
  segments_payload jsonb := coalesce(p_payload -> 'segments', '[]'::jsonb);
  current_user_id uuid := (select auth.uid());
  v_event_id uuid := (event_payload ->> 'id')::uuid;
  v_baby_id uuid := (event_payload ->> 'babyId')::uuid;
  v_family_id uuid := public.baby_family_id(v_baby_id);
  requested_version integer := coalesce((event_payload ->> 'version')::integer, 1);
  current_version integer;
  existing_family_id uuid;
  v_device_id uuid := (p_payload ->> 'deviceId')::uuid;
  result_row public.care_events;
  segment jsonb;
begin
  if current_user_id is null or v_family_id is null or not public.is_family_member(v_family_id) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  select e.version, b.family_id into current_version, existing_family_id
  from public.care_events e join public.babies b on b.id = e.baby_id where e.id = v_event_id;
  if existing_family_id is not null and existing_family_id <> v_family_id then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_expected_version is not null and requested_version <= p_expected_version then
    raise exception 'INVALID_VERSION' using errcode = '22023';
  end if;
  if current_version is null then
    if p_expected_version is not null then
      raise exception 'SYNC_CONFLICT' using errcode = 'P0001';
    end if;
    insert into public.care_events (id, baby_id, event_type, occurred_at, ended_at, note, created_by, updated_by, source_device_id, version, created_at, updated_at, deleted_at)
    values (v_event_id, v_baby_id, event_payload ->> 'eventType', (event_payload ->> 'occurredAt')::timestamptz,
      nullif(event_payload ->> 'endedAt', '')::timestamptz, nullif(event_payload ->> 'note', ''), current_user_id, current_user_id, v_device_id,
      requested_version, coalesce((event_payload ->> 'createdAt')::timestamptz, now()), now(), nullif(event_payload ->> 'deletedAt', '')::timestamptz)
    returning * into result_row;
  elsif current_version = requested_version then
    select * into result_row from public.care_events where id = v_event_id;
    return to_jsonb(result_row);
  else
    update public.care_events set
      baby_id = v_baby_id, occurred_at = (event_payload ->> 'occurredAt')::timestamptz,
      ended_at = nullif(event_payload ->> 'endedAt', '')::timestamptz, note = nullif(event_payload ->> 'note', ''),
      updated_by = current_user_id, source_device_id = v_device_id, version = requested_version,
      deleted_at = nullif(event_payload ->> 'deletedAt', '')::timestamptz
    where id = v_event_id and version = p_expected_version
    returning * into result_row;
    if result_row.id is null then
      raise exception 'SYNC_CONFLICT' using errcode = 'P0001';
    end if;
  end if;

  if result_row.event_type = 'FEEDING' and feeding_payload is not null then
    insert into public.feeding_details (event_id, method, milk_type, offered_ml, consumed_ml, amount_known)
    values (v_event_id, feeding_payload ->> 'method', nullif(feeding_payload ->> 'milkType', ''),
      nullif(feeding_payload ->> 'offeredMl', '')::numeric, nullif(feeding_payload ->> 'consumedMl', '')::numeric,
      coalesce((feeding_payload ->> 'amountKnown')::boolean, false))
    on conflict (event_id) do update set method = excluded.method, milk_type = excluded.milk_type,
      offered_ml = excluded.offered_ml, consumed_ml = excluded.consumed_ml, amount_known = excluded.amount_known;
    delete from public.diaper_details where event_id = v_event_id;
    for segment in select value from jsonb_array_elements(segments_payload) loop
      if exists (select 1 from public.feeding_segments fs where fs.id = (segment ->> 'id')::uuid and fs.event_id <> v_event_id) then
        raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
      end if;
      insert into public.feeding_segments (id, event_id, side, started_at, ended_at, sequence)
      values ((segment ->> 'id')::uuid, v_event_id, segment ->> 'side', (segment ->> 'startedAt')::timestamptz,
        nullif(segment ->> 'endedAt', '')::timestamptz, (segment ->> 'sequence')::smallint)
      on conflict (id) do update set side = excluded.side, started_at = excluded.started_at, ended_at = excluded.ended_at, sequence = excluded.sequence;
    end loop;
    delete from public.feeding_segments fs where fs.event_id = v_event_id
      and not exists (select 1 from jsonb_array_elements(segments_payload) item where (item ->> 'id')::uuid = fs.id);
  elsif result_row.event_type = 'DIAPER' and diaper_payload is not null then
    insert into public.diaper_details (event_id, has_urine, has_stool, urine_amount, stool_amount, stool_color, stool_consistency)
    values (v_event_id, (diaper_payload ->> 'hasUrine')::boolean, (diaper_payload ->> 'hasStool')::boolean,
      nullif(diaper_payload ->> 'urineAmount', ''), nullif(diaper_payload ->> 'stoolAmount', ''),
      nullif(diaper_payload ->> 'stoolColor', ''), nullif(diaper_payload ->> 'stoolConsistency', ''))
    on conflict (event_id) do update set has_urine = excluded.has_urine, has_stool = excluded.has_stool,
      urine_amount = excluded.urine_amount, stool_amount = excluded.stool_amount, stool_color = excluded.stool_color,
      stool_consistency = excluded.stool_consistency;
    delete from public.feeding_details where event_id = v_event_id;
    delete from public.feeding_segments where event_id = v_event_id;
  end if;
  return to_jsonb(result_row);
end;
$$;

revoke all on function public.sync_baby(jsonb, integer) from public, anon;
revoke all on function public.sync_care_event(jsonb, integer) from public, anon;
grant execute on function public.sync_baby(jsonb, integer), public.sync_care_event(jsonb, integer) to authenticated;
