-- Older sync_care_event versions updated completion/deletion fields without
-- advancing care_events.updated_at. Incremental clients could therefore miss
-- an already completed timer that they had previously downloaded as active.
-- Touch only affected legacy rows so every existing client cursor sees them
-- once, while preserving the real client edit time for last-edit-wins order.

update public.care_events
set
  client_edited_at = greatest(client_edited_at, ended_at, deleted_at),
  updated_at = clock_timestamp()
where updated_at < greatest(ended_at, deleted_at);
