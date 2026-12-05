create function public.preserve_completed_sleep_end()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.ended_at := old.ended_at;
  -- An open copy can propose a start after the actual wake time.
  if new.occurred_at > old.ended_at then
    new.occurred_at := old.occurred_at;
  end if;
  return new;
end;
$$;

create trigger care_events_preserve_completed_sleep_end
before update of ended_at on public.care_events
for each row when (old.event_type = 'SLEEP' and old.ended_at is not null and new.ended_at is null)
execute function public.preserve_completed_sleep_end();

revoke all on function public.preserve_completed_sleep_end() from public, anon, authenticated;
