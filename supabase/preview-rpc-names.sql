-- Local preview databases have the old migration history. Hosted schemas already provide these names.
do $$
declare
  source record;
  canonical_name text;
  canonical_signature text;
  arguments text;
  caller_role name;
begin
  for source in
    select proc.* from pg_catalog.pg_proc proc
    join pg_catalog.pg_namespace schema on schema.oid = proc.pronamespace
    where schema.nspname = 'public' and proc.proname in (
      'haruwa_ai_build_turn_facts',
      'haruwa_ai_cancel_turn',
      'haruwa_ai_cleanup_expired',
      'haruwa_ai_complete_turn',
      'haruwa_ai_create_thread',
      'haruwa_ai_create_thread_v2',
      'haruwa_ai_create_turn',
      'haruwa_ai_delete_thread',
      'haruwa_ai_delete_user_data',
      'haruwa_ai_fail_turn',
      'haruwa_ai_prepare_general_turn',
      'haruwa_ai_reserve_provider_cost',
      'haruwa_ai_revoke_consent',
      'haruwa_ai_set_thread_archived',
      'haruwa_ai_set_thread_title',
      'haruwa_ai_settle_provider_cost',
      'haruwa_ai_start_turn_generation',
      'haruwa_ai_thread_context',
      'haruwa_ai_upsert_consent',
      'haruwa_health',
      'haruwa_member_for_email',
      'haruwa_server_time',
      'pull_haruwa_records',
      'pull_haruwa_records_v2'
    )
  loop
    canonical_name := replace(source.proname, 'haruwa_', 'bebestat_');
    canonical_signature := format('public.%I(%s)', canonical_name, pg_catalog.oidvectortypes(source.proargtypes));
    if to_regprocedure(canonical_signature) is not null then
      continue;
    end if;

    select coalesce(string_agg('$' || argument, ', ' order by argument), '') into arguments
      from generate_series(1, source.pronargs) as argument;

    execute format(
      'create function public.%I(%s) returns %s language sql %s security invoker set search_path = pg_catalog as %L',
      canonical_name,
      pg_catalog.pg_get_function_arguments(source.oid),
      pg_catalog.pg_get_function_result(source.oid),
      case source.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
      format('select * from public.%I(%s)', source.proname, arguments)
    );
    execute format('revoke all on function %s from public, anon, authenticated, service_role', canonical_signature);
    foreach caller_role in array array['anon', 'authenticated', 'service_role']::name[]
    loop
      if has_function_privilege(caller_role, source.oid, 'execute') then
        execute format('grant execute on function %s to %I', canonical_signature, caller_role);
      end if;
    end loop;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
