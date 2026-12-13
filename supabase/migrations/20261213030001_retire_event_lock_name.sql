set local lock_timeout = '2s';

do $$
declare
  definition text := pg_catalog.pg_get_functiondef('public.sync_extra_care_event_v2(jsonb)'::regprocedure);
  retired_lock constant text := E'  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''haruwa-extra:'' || (v_event ->> ''id'')::uuid::text, 0));\n';
  bridge_transaction xid;
begin
  select xmin into bridge_transaction from pg_catalog.pg_proc
    where oid = 'public.sync_extra_care_event_v2(jsonb)'::regprocedure;
  if strpos(definition, retired_lock) = 0 or strpos(definition, '''bebestat-extra:''') = 0 then
    raise exception 'The event lock bridge must be deployed first';
  end if;
  if bridge_transaction = pg_catalog.pg_current_xact_id()::xid then
    raise exception 'The event lock bridge must commit in a separate transaction';
  end if;
  if not pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'USAGE') then
    raise exception 'The migration role cannot inspect all active transactions';
  end if;
  perform pg_catalog.pg_stat_clear_snapshot();
  if exists (
    select 1 from pg_catalog.pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()
      and xact_start < statement_timestamp()
  ) then
    raise exception 'Other transactions started before the event lock cutover';
  end if;
  if exists (select 1 from pg_catalog.pg_prepared_xacts where database = current_database()) then
    raise exception 'Prepared transactions must finish before the event lock cutover';
  end if;
  execute replace(definition, retired_lock, '');
end;
$$;
