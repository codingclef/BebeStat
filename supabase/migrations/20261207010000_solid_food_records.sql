-- Existing clients only receive event and preset kinds they can read.
alter table public.care_events drop constraint care_events_event_type_check;
alter table public.care_events add constraint care_events_event_type_check
  check (event_type in ('FEEDING', 'DIAPER', 'SLEEP', 'MEASUREMENT', 'OBSERVATION', 'SUPPLEMENT', 'GROWTH', 'SOLID_FOOD'));

alter policy care_events_select_member on public.care_events using (
  event_type not in ('SUPPLEMENT', 'GROWTH', 'SOLID_FOOD') and public.is_family_member(public.baby_family_id(baby_id))
);
alter policy record_revision_history_select_member on public.record_revision_history using (
  expires_at > now() and public.is_family_member(family_id)
  and coalesce(payload #>> '{event,event_type}', payload #>> '{event,eventType}', '') not in ('SUPPLEMENT', 'GROWTH', 'SOLID_FOOD')
);

alter table public.supplement_presets add column kind text not null default 'SUPPLEMENT'
  check (kind in ('SUPPLEMENT', 'SOLID_FOOD'));
drop index public.active_supplement_name;
create unique index active_named_record_preset
  on public.supplement_presets(baby_id, kind, lower(name)) where archived_at is null;

create function public.sync_extra_care_event_v2(p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
declare
  v_event jsonb := p_payload -> 'event';
  v_detail jsonb := v_event -> 'extra';
  v_kind text := v_event ->> 'eventType';
  v_at timestamptz;
  v_note text;
  v_existing_baby uuid;
  v_result jsonb;
  v_family uuid := public.baby_family_id((v_event ->> 'babyId')::uuid);
  v_deleting boolean := v_event ->> 'deletedAt' is not null;
  v_valid_detail boolean;
begin
  if auth.uid() is null or v_family is null or not public.is_family_member(v_family) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if not coalesce(v_kind in ('SUPPLEMENT', 'GROWTH', 'SOLID_FOOD'), false) or v_event ->> 'id' is null then
    raise exception 'EXTRA_RECORD_INVALID' using errcode = '23514';
  end if;

  -- A delete and a create for the same ID cannot pass the missing-row check
  -- in separate transactions. Valid deletes still publish a tombstone.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('haruwa-extra:' || (v_event ->> 'id')::uuid::text, 0));
  if v_deleting then
    select e.occurred_at, d.detail, e.baby_id, e.note into v_at, v_detail, v_existing_baby, v_note
    from public.extra_record_details d join public.care_events e on e.id = d.event_id
    where d.event_id = (v_event ->> 'id')::uuid and d.family_id = v_family and e.event_type = v_kind
    for update of e;
    if found then
      v_event := v_event || jsonb_build_object('occurredAt', v_at, 'endedAt', null, 'extra', v_detail, 'babyId', v_existing_baby);
      if v_kind = 'SOLID_FOOD' then
        v_event := v_event || jsonb_build_object('note', v_note);
      end if;
    else
      v_detail := v_event -> 'extra';
    end if;
  end if;
  if v_existing_baby is null then
    begin
      v_at := (v_event ->> 'occurredAt')::timestamptz;
    exception when invalid_datetime_format or datetime_field_overflow then
      v_at := null;
    end;
  end if;

  if v_kind in ('SUPPLEMENT', 'SOLID_FOOD') then
    v_valid_detail := jsonb_typeof(v_detail -> 'name') = 'string'
      and public.extra_supplement_name_valid(v_detail ->> 'name');
  else
    v_valid_detail :=
      case jsonb_typeof(v_detail -> 'heightMm')
        when 'null' then true
        when 'number' then v_detail ->> 'heightMm' ~ '^[0-9]{1,4}$' and (v_detail ->> 'heightMm')::numeric between 100 and 2500
        else false end
      and case jsonb_typeof(v_detail -> 'weightG')
        when 'null' then true
        when 'number' then v_detail ->> 'weightG' ~ '^[0-9]{1,5}$' and (v_detail ->> 'weightG')::numeric between 100 and 99999
        else false end
      and (v_detail ->> 'heightMm' is not null or v_detail ->> 'weightG' is not null);
  end if;
  if v_kind = 'SOLID_FOOD' then
    v_note := v_event ->> 'note';
    -- JavaScript's limit counts UTF-16 code units. Astral characters count twice.
    v_valid_detail := v_valid_detail and coalesce(jsonb_typeof(v_event -> 'note') in ('string', 'null'), true)
      and (v_note is null or char_length(v_note) + regexp_count(v_note collate "C", U&'[\+010000-\+10FFFF]') <= 2000);
  end if;
  if v_detail ->> 'kind' is distinct from v_kind or not coalesce(v_valid_detail, false)
    or v_at is null or not isfinite(v_at) or v_at > now() + interval '5 minutes'
    or v_event ->> 'endedAt' is not null then
    -- Invalid drafts that never reached the server can still be deleted
    -- locally and undone without retaining an unsendable tombstone.
    if v_deleting and v_existing_baby is null then return jsonb_build_object('_syncOutcome', 'DUPLICATE'); end if;
    raise exception 'EXTRA_RECORD_INVALID' using errcode = '23514';
  end if;
  v_detail := case when v_kind in ('SUPPLEMENT', 'SOLID_FOOD')
    then jsonb_build_object('kind', v_kind, 'name', v_detail ->> 'name')
    else jsonb_build_object('kind', v_kind, 'heightMm', v_detail -> 'heightMm', 'weightG', v_detail -> 'weightG') end;
  p_payload := jsonb_set(p_payload, '{event}', v_event || jsonb_build_object('extra', v_detail));

  v_result := public.sync_care_event_core(p_payload, null);
  if v_result ->> '_syncOutcome' <> 'APPLIED' then return v_result; end if;
  v_family := public.baby_family_id((v_result ->> 'baby_id')::uuid);
  insert into public.extra_record_details (event_id, family_id, sequence, detail)
  values ((v_result ->> 'id')::uuid, v_family, public.next_extra_record_sequence(v_family), v_detail)
  on conflict (event_id) do update set sequence = excluded.sequence, detail = excluded.detail;
  return v_result;
end;
$$;
revoke all on function public.sync_extra_care_event_v2(jsonb) from public, anon;
grant execute on function public.sync_extra_care_event_v2(jsonb) to authenticated;

create or replace function public.sync_extra_care_event(p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
begin
  if not coalesce(p_payload #>> '{event,eventType}' in ('SUPPLEMENT', 'GROWTH'), false) then
    raise exception 'EXTRA_RECORD_INVALID' using errcode = '23514';
  end if;
  return public.sync_extra_care_event_v2(p_payload);
end;
$$;

create function public.sync_named_record_preset(p_preset jsonb, p_edit_id uuid, p_kind text)
returns jsonb language plpgsql security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
declare
  v_id uuid := (p_preset ->> 'id')::uuid;
  v_baby uuid := (p_preset ->> 'babyId')::uuid;
  v_family uuid := public.baby_family_id(v_baby);
  v_name text := p_preset ->> 'name';
  v_archived timestamptz := (p_preset ->> 'archivedAt')::timestamptz;
  v_edited timestamptz := least((p_preset ->> 'updatedAt')::timestamptz, clock_timestamp() + interval '5 minutes');
  v_sequence bigint;
  v_row public.supplement_presets;
begin
  if auth.uid() is null or v_family is null or not public.is_family_member(v_family) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if v_id is null or p_edit_id is null or not coalesce(
    jsonb_typeof(p_preset -> 'name') = 'string' and public.extra_supplement_name_valid(v_name), false
  ) then raise exception 'SUPPLEMENT_NAME_INVALID' using errcode = '23514'; end if;

  -- Serialize preset decisions for an ENTIRE family, including UUID inserts
  -- and active name uniqueness. The allocated sequence publishes at commit.
  v_sequence := public.next_extra_record_sequence(v_family);
  select * into v_row from public.supplement_presets where id = v_id;
  if found then
    if v_row.baby_id <> v_baby or v_row.kind <> p_kind then raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501'; end if;
    if v_row.last_edit_id = p_edit_id or v_row.archived_at is not null
      or (v_edited, p_edit_id) <= (v_row.client_edited_at, v_row.last_edit_id) then
      return to_jsonb(v_row) - 'last_edit_id';
    end if;
    update public.supplement_presets set name = v_name, archived_at = v_archived,
      version = version + 1, client_edited_at = v_edited, last_edit_id = p_edit_id, sequence = v_sequence
    where id = v_id returning * into v_row;
  else
    insert into public.supplement_presets (id, baby_id, family_id, name, version, created_at, client_edited_at, last_edit_id, archived_at, sequence, kind)
    values (v_id, v_baby, v_family, v_name, 1, clock_timestamp(), v_edited, p_edit_id, v_archived, v_sequence, p_kind)
    returning * into v_row;
  end if;
  return to_jsonb(v_row) - 'last_edit_id';
exception when unique_violation then
  raise exception 'SUPPLEMENT_NAME_TAKEN' using errcode = '23505';
end;
$$;
revoke all on function public.sync_named_record_preset(jsonb, uuid, text) from public, anon, authenticated;

create or replace function public.sync_supplement_preset(p_preset jsonb, p_edit_id uuid)
returns jsonb language sql security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
  select public.sync_named_record_preset(p_preset, p_edit_id, 'SUPPLEMENT') - 'kind';
$$;

create function public.sync_solid_food_preset(p_preset jsonb, p_edit_id uuid)
returns jsonb language sql security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
  select public.sync_named_record_preset(p_preset, p_edit_id, 'SOLID_FOOD');
$$;
revoke all on function public.sync_solid_food_preset(jsonb, uuid) from public, anon;
grant execute on function public.sync_solid_food_preset(jsonb, uuid) to authenticated;

create function public.pull_haruwa_records_for_version(p_family_id uuid, p_updated_at timestamptz, p_event_id uuid, p_extra_sequence bigint, p_include_solids boolean)
returns jsonb language plpgsql stable security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
declare
  v_events jsonb;
  v_extras jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_family_member(p_family_id), false) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(legacy) order by legacy.updated_at, legacy.id), '[]'::jsonb) into v_events
  from (
    select e.*,
      (select to_jsonb(f) from public.feeding_details f where f.event_id = e.id) as feeding_details,
      (select to_jsonb(d) from public.diaper_details d where d.event_id = e.id) as diaper_details,
      (select jsonb_agg(to_jsonb(s) order by s.sequence) from public.feeding_segments s where s.event_id = e.id) as feeding_segments,
      (select to_jsonb(m) from public.measurement_details m where m.event_id = e.id) as measurement_details,
      (select jsonb_agg(to_jsonb(o)) from public.health_observation_items o where o.event_id = e.id) as health_observation_items
    from public.care_events e join public.babies b on b.id = e.baby_id
    where b.family_id = p_family_id and e.event_type not in ('SUPPLEMENT', 'GROWTH', 'SOLID_FOOD')
      and (e.updated_at, e.id) > (p_updated_at, p_event_id)
    order by e.updated_at, e.id limit 900
  ) legacy;
  select coalesce(jsonb_agg(jsonb_build_object(
    'sequence', candidate.sequence::text, 'kind', candidate.kind, 'row', candidate.row
  ) order by candidate.sequence), '[]'::jsonb) into v_extras
  from (
    select * from (
      (select d.sequence, 'event'::text as kind, to_jsonb(e) || jsonb_build_object('extra', d.detail) as row
        from public.extra_record_details d join public.care_events e on e.id = d.event_id
        where d.family_id = p_family_id and d.sequence > p_extra_sequence
          and (p_include_solids or e.event_type <> 'SOLID_FOOD') order by d.sequence limit 100)
      union all
      (select p.sequence, 'preset'::text, to_jsonb(p) - 'last_edit_id' - case when p_include_solids then '' else 'kind' end
        from public.supplement_presets p
        where p.family_id = p_family_id and p.sequence > p_extra_sequence
          and (p_include_solids or p.kind = 'SUPPLEMENT') order by p.sequence limit 100)
    ) streams order by sequence limit 100
  ) candidate;
  return jsonb_build_object('legacy', v_events, 'extras', v_extras);
end;
$$;
revoke all on function public.pull_haruwa_records_for_version(uuid, timestamptz, uuid, bigint, boolean) from public, anon, authenticated;

create or replace function public.pull_haruwa_records(p_family_id uuid, p_updated_at timestamptz, p_event_id uuid, p_extra_sequence bigint)
returns jsonb language sql stable security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
  select public.pull_haruwa_records_for_version(p_family_id, p_updated_at, p_event_id, p_extra_sequence, false);
$$;

create function public.pull_haruwa_records_v2(p_family_id uuid, p_updated_at timestamptz, p_event_id uuid, p_extra_sequence bigint)
returns jsonb language sql stable security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
  select public.pull_haruwa_records_for_version(p_family_id, p_updated_at, p_event_id, p_extra_sequence, true);
$$;
revoke all on function public.pull_haruwa_records_v2(uuid, timestamptz, uuid, bigint) from public, anon;
grant execute on function public.pull_haruwa_records_v2(uuid, timestamptz, uuid, bigint) to authenticated;

create or replace function public.list_care_revisions(p_family_id uuid, p_limit integer)
returns setof public.record_revision_history language sql stable security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
  select r.* from public.record_revision_history r
  where r.family_id = p_family_id and r.entity_type = 'CARE_EVENT' and r.expires_at > now()
    and auth.uid() is not null and public.is_family_member(p_family_id)
    and coalesce(r.payload #>> '{event,event_type}', r.payload #>> '{event,eventType}', '') <> 'SOLID_FOOD'
  order by r.created_at desc limit least(30, greatest(1, coalesce(p_limit, 30)));
$$;

create function public.list_care_revisions_v2(p_family_id uuid, p_limit integer)
returns setof public.record_revision_history language sql stable security definer
set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s' as $$
  select r.* from public.record_revision_history r
  where r.family_id = p_family_id and r.entity_type = 'CARE_EVENT' and r.expires_at > now()
    and auth.uid() is not null and public.is_family_member(p_family_id)
  order by r.created_at desc limit least(30, greatest(1, coalesce(p_limit, 30)));
$$;
revoke all on function public.list_care_revisions_v2(uuid, integer) from public, anon;
grant execute on function public.list_care_revisions_v2(uuid, integer) to authenticated;
