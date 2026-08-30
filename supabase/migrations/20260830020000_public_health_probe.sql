create or replace function public.haruwa_health()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select true;
$$;

revoke all on function public.haruwa_health() from public;
grant execute on function public.haruwa_health() to anon, authenticated, service_role;

comment on function public.haruwa_health() is
  'Side-effect-free production health probe. It intentionally returns no application data.';
