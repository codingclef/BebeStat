set local lock_timeout = '2s';

alter table public.babies
  add column if not exists sex text
  check (sex is null or sex in ('MALE', 'FEMALE'));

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
  requested_archived_at timestamptz := nullif(p_baby ->> 'archivedAt', '')::timestamptz;
  requested_edited_at timestamptz := coalesce(nullif(p_baby ->> 'updatedAt', '')::timestamptz, now());
  requested_device_id uuid := nullif(p_baby ->> 'deviceId', '')::uuid;
  requested_edit_id uuid := coalesce(
    nullif(p_baby ->> 'editId', '')::uuid,
    md5(v_baby_id::text || '|' || requested_edited_at::text || '|' || coalesce(requested_device_id::text, ''))::uuid
  );
  requested_version integer := greatest(coalesce((p_baby ->> 'version')::integer, 1), 1);
  has_sex boolean := p_baby ? 'sex';
  requested_sex text := nullif(p_baby ->> 'sex', '');
  existing_family_id uuid;
  result_row public.babies;
  incoming_is_newer boolean;
begin
  if current_user_id is null or not public.is_family_member(v_family_id) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;

  if has_sex and requested_sex is not null and requested_sex not in ('MALE', 'FEMALE') then
    raise exception 'BABY_SEX_INVALID' using errcode = '23514';
  end if;

  -- A device clock far in the future must not dominate every later edit.
  if requested_edited_at > now() + interval '5 minutes' then
    requested_edited_at := now();
  end if;

  select * into result_row from public.babies where id = v_baby_id for update;
  existing_family_id := result_row.family_id;
  if existing_family_id is not null and existing_family_id <> v_family_id then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;

  if result_row.id is null then
    if requested_archived_at is not null and not public.is_family_owner(v_family_id) then
      raise exception 'OWNER_REQUIRED' using errcode = '42501';
    end if;
    insert into public.babies (
      id, family_id, display_name, birth_date, birth_time, birth_timezone, sex, version,
      created_by, updated_by, created_at, updated_at, archived_at,
      client_edited_at, last_edit_id, last_edit_device_id
    ) values (
      v_baby_id, v_family_id, p_baby ->> 'displayName', (p_baby ->> 'birthDate')::date,
      nullif(p_baby ->> 'birthTime', '')::time,
      coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'),
      case when has_sex then requested_sex else null end,
      1,
      current_user_id, current_user_id, coalesce((p_baby ->> 'createdAt')::timestamptz, now()), now(), requested_archived_at,
      requested_edited_at, requested_edit_id, requested_device_id
    ) returning * into result_row;
    return to_jsonb(result_row) || jsonb_build_object('_syncOutcome', 'APPLIED');
  end if;

  if result_row.last_edit_id = requested_edit_id then
    return to_jsonb(result_row) || jsonb_build_object('_syncOutcome', 'DUPLICATE');
  end if;

  incoming_is_newer := requested_edited_at > result_row.client_edited_at
    or (requested_edited_at = result_row.client_edited_at
      and requested_edit_id::text > coalesce(result_row.last_edit_id::text, ''));

  if not incoming_is_newer then
    insert into public.record_revision_history (
      family_id, entity_type, entity_id, entity_version, edit_id, edited_at, edited_by, reason, payload
    ) values (
      v_family_id, 'BABY', v_baby_id, requested_version, requested_edit_id,
      requested_edited_at, current_user_id, 'STALE_IGNORED', p_baby
    );
    delete from public.record_revision_history where expires_at <= now();
    return to_jsonb(result_row) || jsonb_build_object('_syncOutcome', 'STALE_IGNORED');
  end if;

  if result_row.archived_at is distinct from requested_archived_at then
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
        select 1 from public.care_events e
        join public.feeding_details f on f.event_id = e.id
        where e.baby_id = v_baby_id and e.deleted_at is null and e.ended_at is null and f.method = 'BREAST'
      ) then
        raise exception 'ACTIVE_FEEDING_TIMER' using errcode = '23514';
      end if;
    end if;
  end if;

  insert into public.record_revision_history (
    family_id, entity_type, entity_id, entity_version, edit_id, edited_at, edited_by, reason, payload
  ) values (
    v_family_id, 'BABY', v_baby_id, result_row.version, result_row.last_edit_id,
    result_row.client_edited_at, result_row.updated_by, 'REPLACED', to_jsonb(result_row)
  );

  update public.babies set
    display_name = p_baby ->> 'displayName',
    birth_date = (p_baby ->> 'birthDate')::date,
    birth_time = nullif(p_baby ->> 'birthTime', '')::time,
    birth_timezone = coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'),
    sex = case when has_sex then requested_sex else result_row.sex end,
    archived_at = requested_archived_at,
    version = result_row.version + 1,
    updated_by = current_user_id,
    updated_at = now(),
    client_edited_at = requested_edited_at,
    last_edit_id = requested_edit_id,
    last_edit_device_id = requested_device_id
  where id = v_baby_id and family_id = v_family_id
  returning * into result_row;

  delete from public.record_revision_history where expires_at <= now();
  return to_jsonb(result_row) || jsonb_build_object('_syncOutcome', 'APPLIED');
end;
$$;

revoke all on function public.sync_baby(jsonb, integer) from public, anon;
grant execute on function public.sync_baby(jsonb, integer) to authenticated;
alter function public.sync_baby(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_baby(jsonb, integer) set lock_timeout = '2s';

notify pgrst, 'reload schema';
