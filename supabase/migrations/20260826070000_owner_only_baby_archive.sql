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
      raise exception 'VERSION_CONFLICT' using errcode = '40001';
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
      raise exception 'VERSION_CONFLICT' using errcode = '40001';
    end if;
  end if;

  return to_jsonb(result_row);
end;
$$;

revoke all on function public.sync_baby(jsonb, integer) from public, anon;
grant execute on function public.sync_baby(jsonb, integer) to authenticated;
