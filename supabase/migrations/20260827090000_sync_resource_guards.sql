-- A client bug or a pathological payload must not monopolize a database worker.
-- Client-side backoff and batching are the first line of defense; these are the
-- final database-side execution limits for the two public write RPCs.

alter function public.sync_baby(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_baby(jsonb, integer) set lock_timeout = '2s';
alter function public.sync_care_event(jsonb, integer) set statement_timeout = '5s';
alter function public.sync_care_event(jsonb, integer) set lock_timeout = '2s';
