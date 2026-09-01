-- Bottle elapsed time is optional and independent from interval-style events.
-- Keep sync_care_event_v2 intact for old clients; v3 delegates exactly once
-- and writes the additive detail only after the bounded LWW core applies.

alter table public.feeding_details
  add column if not exists duration_seconds integer;

alter table public.feeding_details
  drop constraint if exists feeding_details_bottle_duration_check;
alter table public.feeding_details
  add constraint feeding_details_bottle_duration_check check (
    duration_seconds is null
    or (method = 'BOTTLE' and duration_seconds between 1 and 21600)
  );

create or replace function public.sync_care_event_v3(p_payload jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
  event_payload jsonb := p_payload -> 'event';
  feeding_payload jsonb := p_payload -> 'feeding';
  v_event_id uuid := (event_payload ->> 'id')::uuid;
begin
  result := public.sync_care_event_v2(p_payload, p_expected_version);
  if result ->> '_syncOutcome' <> 'APPLIED' then
    return result;
  end if;

  if event_payload ->> 'deletedAt' is not null then
    return result;
  end if;

  if event_payload ->> 'eventType' = 'FEEDING' and feeding_payload is not null then
    if feeding_payload ->> 'method' = 'BREAST' then
      update public.feeding_details
      set duration_seconds = null
      where event_id = v_event_id;
    elsif feeding_payload ->> 'method' = 'BOTTLE' and feeding_payload ? 'durationSeconds' then
      update public.feeding_details
      set duration_seconds = nullif(feeding_payload ->> 'durationSeconds', '')::integer
      where event_id = v_event_id;
    end if;
  end if;

  return result;
end;
$$;

revoke all on function public.sync_care_event_v3(jsonb, integer) from public, anon;
grant execute on function public.sync_care_event_v3(jsonb, integer) to authenticated;
alter function public.sync_care_event_v3(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_care_event_v3(jsonb, integer) set lock_timeout = '2s';
