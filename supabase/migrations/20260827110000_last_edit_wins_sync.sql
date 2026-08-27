-- Resolve concurrent family edits as normal, deterministic outcomes. A stale
-- edit is retained for 30 days, returned as success, and must never become a
-- retry loop in the client.

alter table public.babies add column if not exists client_edited_at timestamptz;
alter table public.babies add column if not exists last_edit_id uuid;
alter table public.babies add column if not exists last_edit_device_id uuid;
update public.babies set client_edited_at = updated_at where client_edited_at is null;
alter table public.babies alter column client_edited_at set default now();
alter table public.babies alter column client_edited_at set not null;

alter table public.care_events add column if not exists client_edited_at timestamptz;
alter table public.care_events add column if not exists last_edit_id uuid;
update public.care_events set client_edited_at = updated_at where client_edited_at is null;
alter table public.care_events alter column client_edited_at set default now();
alter table public.care_events alter column client_edited_at set not null;

create table if not exists public.record_revision_history (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  entity_type text not null check (entity_type in ('BABY', 'CARE_EVENT')),
  entity_id uuid not null,
  entity_version integer not null,
  edit_id uuid,
  edited_at timestamptz not null,
  edited_by uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('REPLACED', 'STALE_IGNORED')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create index if not exists record_revision_history_family_created_idx
  on public.record_revision_history(family_id, created_at desc);
create index if not exists record_revision_history_expires_idx
  on public.record_revision_history(expires_at);

alter table public.record_revision_history enable row level security;
drop policy if exists record_revision_history_select_member on public.record_revision_history;
create policy record_revision_history_select_member on public.record_revision_history
  for select to authenticated
  using (expires_at > now() and public.is_family_member(family_id));
grant select on public.record_revision_history to authenticated;

create or replace function public.haruwa_server_time()
returns timestamptz
language sql
volatile
security invoker
set search_path = ''
as $$
  select clock_timestamp();
$$;

create or replace function public.care_event_sync_snapshot(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'event', to_jsonb(e),
    'feeding', (select to_jsonb(f) from public.feeding_details f where f.event_id = e.id),
    'segments', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.sequence)
      from public.feeding_segments s where s.event_id = e.id
    ), '[]'::jsonb),
    'diaper', (select to_jsonb(d) from public.diaper_details d where d.event_id = e.id)
  )
  from public.care_events e
  where e.id = p_event_id;
$$;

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
  existing_family_id uuid;
  result_row public.babies;
  incoming_is_newer boolean;
begin
  if current_user_id is null or not public.is_family_member(v_family_id) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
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
      id, family_id, display_name, birth_date, birth_time, birth_timezone, version,
      created_by, updated_by, created_at, updated_at, archived_at,
      client_edited_at, last_edit_id, last_edit_device_id
    ) values (
      v_baby_id, v_family_id, p_baby ->> 'displayName', (p_baby ->> 'birthDate')::date,
      nullif(p_baby ->> 'birthTime', '')::time,
      coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'), 1,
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
  v_device_id uuid := (p_payload ->> 'deviceId')::uuid;
  requested_edited_at timestamptz := coalesce(nullif(event_payload ->> 'updatedAt', '')::timestamptz, now());
  requested_edit_id uuid := coalesce(
    nullif(p_payload ->> 'editId', '')::uuid,
    md5(v_event_id::text || '|' || requested_edited_at::text || '|' || v_device_id::text)::uuid
  );
  requested_version integer := greatest(coalesce((event_payload ->> 'version')::integer, 1), 1);
  existing_family_id uuid;
  result_row public.care_events;
  incoming_is_newer boolean;
  current_snapshot jsonb;
  segment jsonb;
begin
  if current_user_id is null or v_family_id is null or not public.is_family_member(v_family_id) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if requested_edited_at > now() + interval '5 minutes' then
    requested_edited_at := now();
  end if;

  select e.* into result_row
  from public.care_events e where e.id = v_event_id for update;
  if result_row.id is not null then
    existing_family_id := public.baby_family_id(result_row.baby_id);
  end if;
  if existing_family_id is not null and existing_family_id <> v_family_id then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;

  if result_row.id is null then
    insert into public.care_events (
      id, baby_id, event_type, occurred_at, ended_at, note, created_by, updated_by,
      source_device_id, version, created_at, updated_at, deleted_at, client_edited_at, last_edit_id
    ) values (
      v_event_id, v_baby_id, event_payload ->> 'eventType', (event_payload ->> 'occurredAt')::timestamptz,
      nullif(event_payload ->> 'endedAt', '')::timestamptz, nullif(event_payload ->> 'note', ''),
      current_user_id, current_user_id, v_device_id, 1,
      coalesce((event_payload ->> 'createdAt')::timestamptz, now()), now(),
      nullif(event_payload ->> 'deletedAt', '')::timestamptz, requested_edited_at, requested_edit_id
    ) returning * into result_row;
  else
    if result_row.event_type <> event_payload ->> 'eventType' then
      raise exception 'EVENT_TYPE_IMMUTABLE' using errcode = '22023';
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
        v_family_id, 'CARE_EVENT', v_event_id, requested_version, requested_edit_id,
        requested_edited_at, current_user_id, 'STALE_IGNORED', p_payload
      );
      delete from public.record_revision_history where expires_at <= now();
      return to_jsonb(result_row) || jsonb_build_object('_syncOutcome', 'STALE_IGNORED');
    end if;

    current_snapshot := public.care_event_sync_snapshot(v_event_id);
    insert into public.record_revision_history (
      family_id, entity_type, entity_id, entity_version, edit_id, edited_at, edited_by, reason, payload
    ) values (
      v_family_id, 'CARE_EVENT', v_event_id, result_row.version, result_row.last_edit_id,
      result_row.client_edited_at, result_row.updated_by, 'REPLACED', current_snapshot
    );

    update public.care_events set
      baby_id = v_baby_id,
      occurred_at = (event_payload ->> 'occurredAt')::timestamptz,
      ended_at = nullif(event_payload ->> 'endedAt', '')::timestamptz,
      note = nullif(event_payload ->> 'note', ''),
      updated_by = current_user_id,
      source_device_id = v_device_id,
      version = result_row.version + 1,
      updated_at = now(),
      deleted_at = nullif(event_payload ->> 'deletedAt', '')::timestamptz,
      client_edited_at = requested_edited_at,
      last_edit_id = requested_edit_id
    where id = v_event_id
    returning * into result_row;
  end if;

  if result_row.event_type = 'FEEDING' and feeding_payload is not null then
    insert into public.feeding_details (event_id, method, milk_type, offered_ml, consumed_ml, amount_known)
    values (
      v_event_id, feeding_payload ->> 'method', nullif(feeding_payload ->> 'milkType', ''),
      nullif(feeding_payload ->> 'offeredMl', '')::numeric, nullif(feeding_payload ->> 'consumedMl', '')::numeric,
      coalesce((feeding_payload ->> 'amountKnown')::boolean, false)
    ) on conflict (event_id) do update set
      method = excluded.method, milk_type = excluded.milk_type, offered_ml = excluded.offered_ml,
      consumed_ml = excluded.consumed_ml, amount_known = excluded.amount_known;
    delete from public.diaper_details where event_id = v_event_id;
    for segment in select value from jsonb_array_elements(segments_payload) loop
      if exists (
        select 1 from public.feeding_segments fs
        where fs.id = (segment ->> 'id')::uuid and fs.event_id <> v_event_id
      ) then
        raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
      end if;
      insert into public.feeding_segments (id, event_id, side, started_at, ended_at, sequence)
      values (
        (segment ->> 'id')::uuid, v_event_id, segment ->> 'side', (segment ->> 'startedAt')::timestamptz,
        nullif(segment ->> 'endedAt', '')::timestamptz, (segment ->> 'sequence')::smallint
      ) on conflict (id) do update set
        side = excluded.side, started_at = excluded.started_at,
        ended_at = excluded.ended_at, sequence = excluded.sequence;
    end loop;
    delete from public.feeding_segments fs where fs.event_id = v_event_id
      and not exists (
        select 1 from jsonb_array_elements(segments_payload) item
        where (item ->> 'id')::uuid = fs.id
      );
  elsif result_row.event_type = 'DIAPER' and diaper_payload is not null then
    insert into public.diaper_details (
      event_id, has_urine, has_stool, urine_amount, stool_amount, stool_color, stool_consistency
    ) values (
      v_event_id, (diaper_payload ->> 'hasUrine')::boolean, (diaper_payload ->> 'hasStool')::boolean,
      nullif(diaper_payload ->> 'urineAmount', ''), nullif(diaper_payload ->> 'stoolAmount', ''),
      nullif(diaper_payload ->> 'stoolColor', ''), nullif(diaper_payload ->> 'stoolConsistency', '')
    ) on conflict (event_id) do update set
      has_urine = excluded.has_urine, has_stool = excluded.has_stool,
      urine_amount = excluded.urine_amount, stool_amount = excluded.stool_amount,
      stool_color = excluded.stool_color, stool_consistency = excluded.stool_consistency;
    delete from public.feeding_details where event_id = v_event_id;
    delete from public.feeding_segments where event_id = v_event_id;
  end if;

  delete from public.record_revision_history where expires_at <= now();
  return to_jsonb(result_row) || jsonb_build_object('_syncOutcome', 'APPLIED');
end;
$$;

revoke all on function public.haruwa_server_time() from public, anon;
revoke all on function public.care_event_sync_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.sync_baby(jsonb, integer) from public, anon;
revoke all on function public.sync_care_event(jsonb, integer) from public, anon;
grant execute on function public.haruwa_server_time() to authenticated;
grant execute on function public.sync_baby(jsonb, integer), public.sync_care_event(jsonb, integer) to authenticated;

alter function public.sync_baby(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_baby(jsonb, integer) set lock_timeout = '2s';
alter function public.sync_care_event(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_care_event(jsonb, integer) set lock_timeout = '2s';
