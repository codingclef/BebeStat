alter table public.care_events
  add column sleep_kind text,
  add column sleep_kind_edited_at timestamptz,
  add column sleep_kind_edit_id uuid,
  add constraint care_events_sleep_kind_check check (
    (sleep_kind is null and sleep_kind_edited_at is null and sleep_kind_edit_id is null)
    or (event_type = 'SLEEP' and (sleep_kind is null or sleep_kind in ('NAP', 'NIGHT'))
      and sleep_kind_edited_at is not null and sleep_kind_edit_id is not null)
  );

-- Legacy interval writes can begin before a category write releases its row lock.
-- Keep that row visible to a device that pulled between the two commits.
create function public.keep_sleep_pull_cursor_increasing()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

create trigger care_events_sleep_pull_cursor
before update of updated_at on public.care_events
for each row when (old.event_type = 'SLEEP' and new.updated_at <= old.updated_at)
execute function public.keep_sleep_pull_cursor_increasing();

revoke all on function public.keep_sleep_pull_cursor_increasing() from public, anon, authenticated;

create function public.sync_care_sleep_event(p_payload jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
set lock_timeout = '2s'
as $$
declare
  v_event jsonb := p_payload -> 'event';
  v_edit jsonb := p_payload -> 'sleepKindEdit';
  v_event_id uuid := (v_event ->> 'id')::uuid;
  v_actor uuid := (select auth.uid());
  v_kind text := v_edit ->> 'kind';
  v_edited_at timestamptz := (v_edit ->> 'editedAt')::timestamptz;
  v_edit_id uuid := (v_edit ->> 'id')::uuid;
  v_category_only boolean;
  v_result jsonb;
  v_interval_applied boolean;
  v_row public.care_events;
begin
  if v_event ->> 'eventType' is distinct from 'SLEEP'
    or jsonb_typeof(v_edit -> 'only') is distinct from 'boolean'
    or jsonb_typeof(v_edit -> 'id') is distinct from 'string'
    or jsonb_typeof(v_edit -> 'editedAt') is distinct from 'string'
    or not coalesce(jsonb_typeof(v_edit -> 'kind') = 'null' or v_kind in ('NAP', 'NIGHT'), false)
    or v_edit_id is null or v_edited_at is null or not isfinite(v_edited_at)
  then
    raise exception 'INVALID_SLEEP_KIND_EDIT' using errcode = '22023';
  end if;
  v_category_only := (v_edit ->> 'only')::boolean;
  if v_edited_at > now() + interval '5 minutes' then
    v_edited_at := now();
  end if;

  if not v_category_only then
    v_result := public.sync_care_event(p_payload - 'sleepKindEdit', p_expected_version);
  end if;
  v_interval_applied := coalesce(v_result ->> '_syncOutcome' = 'APPLIED', false);

  select e.* into v_row
  from public.care_events e
  join public.babies b on b.id = e.baby_id
  where e.id = v_event_id and e.event_type = 'SLEEP' and public.is_family_member(b.family_id)
  for update of e;
  if not found or v_actor is null then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if v_row.sleep_kind_edit_id = v_edit_id then
    return coalesce(v_result, to_jsonb(v_row) || jsonb_build_object('_syncOutcome', 'DUPLICATE'));
  end if;
  if v_row.deleted_at is not null and not v_interval_applied then
    return coalesce(v_result, to_jsonb(v_row) || jsonb_build_object('_syncOutcome', 'STALE_IGNORED'));
  end if;
  if v_category_only then
    delete from public.record_revision_history
    where id in (select id from public.record_revision_history where expires_at <= now() order by expires_at limit 100);
  end if;

  if (v_edited_at, v_edit_id) < (v_row.sleep_kind_edited_at, v_row.sleep_kind_edit_id) then
    insert into public.record_revision_history (
      family_id, entity_type, entity_id, entity_version, edit_id, edited_at, edited_by, reason, payload
    ) values (
      public.baby_family_id(v_row.baby_id), 'CARE_EVENT', v_event_id, v_row.version, v_edit_id,
      v_edited_at, v_actor, 'STALE_IGNORED',
      jsonb_set(public.care_event_sync_snapshot(v_event_id), '{event,sleep_kind}', v_edit -> 'kind')
        || jsonb_build_object('sleepKindOnly', true)
    );
    return coalesce(v_result, to_jsonb(v_row) || jsonb_build_object('_syncOutcome', 'STALE_IGNORED'));
  end if;

  if not v_interval_applied then
    insert into public.record_revision_history (
      family_id, entity_type, entity_id, entity_version, edit_id, edited_at, edited_by, reason, payload
    ) values (
      public.baby_family_id(v_row.baby_id), 'CARE_EVENT', v_event_id, v_row.version, v_row.sleep_kind_edit_id,
      coalesce(v_row.sleep_kind_edited_at, v_row.client_edited_at), v_row.updated_by, 'REPLACED',
      public.care_event_sync_snapshot(v_event_id) || jsonb_build_object('sleepKindOnly', true)
    );
  end if;
  update public.care_events set
    sleep_kind = v_kind,
    sleep_kind_edited_at = v_edited_at,
    sleep_kind_edit_id = v_edit_id,
    version = version + case when v_interval_applied then 0 else 1 end,
    updated_at = clock_timestamp(),
    updated_by = v_actor
  where id = v_event_id
  returning * into v_row;

  return to_jsonb(v_row) || jsonb_build_object('_syncOutcome', 'APPLIED');
end;
$$;

revoke all on function public.sync_care_sleep_event(jsonb, integer) from public, anon;
grant execute on function public.sync_care_sleep_event(jsonb, integer) to authenticated;
