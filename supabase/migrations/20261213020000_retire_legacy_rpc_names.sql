set local lock_timeout = '2s';

do $$
declare
  legacy_signatures constant text[] := array[
    'public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb)',
    'public.haruwa_ai_cancel_turn(uuid, uuid)',
    'public.haruwa_ai_cleanup_expired(integer)',
    'public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb)',
    'public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text)',
    'public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text)',
    'public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text)',
    'public.haruwa_ai_delete_thread(uuid, uuid)',
    'public.haruwa_ai_delete_user_data(uuid)',
    'public.haruwa_ai_fail_turn(uuid, uuid, text)',
    'public.haruwa_ai_prepare_general_turn(uuid, uuid)',
    'public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint)',
    'public.haruwa_ai_revoke_consent(uuid, text)',
    'public.haruwa_ai_set_thread_archived(uuid, uuid, boolean)',
    'public.haruwa_ai_set_thread_title(uuid, uuid, text)',
    'public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint)',
    'public.haruwa_ai_start_turn_generation(uuid, uuid, text, text)',
    'public.haruwa_ai_thread_context(uuid, uuid)',
    'public.haruwa_ai_upsert_consent(uuid, text, text)',
    'public.haruwa_health()',
    'public.haruwa_member_for_email(text)',
    'public.haruwa_server_time()',
    'public.pull_haruwa_records(uuid, timestamptz, uuid, bigint)',
    'public.pull_haruwa_records_v2(uuid, timestamptz, uuid, bigint)'
  ];
  caller record;
  definition text;
  signature text;
  legacy_oid oid;
  canonical_oid oid;
begin
  for caller in select * from (values
    ('public.bebestat_ai_create_thread_v2(uuid,uuid,text,uuid,text)',
      'public.haruwa_ai_create_thread(', 'public.bebestat_ai_create_thread('),
    ('public.bebestat_ai_create_turn(uuid,uuid,uuid,text,text,text)',
      'public.haruwa_ai_thread_context(', 'public.bebestat_ai_thread_context(')
  ) as callers(signature, old_call, new_call)
  loop
    definition := pg_catalog.pg_get_functiondef(caller.signature::regprocedure);
    if strpos(definition, caller.old_call) = 0 then
      raise exception 'Unexpected helper call in %', caller.signature;
    end if;
    execute replace(definition, caller.old_call, caller.new_call);
  end loop;

  foreach signature in array legacy_signatures
  loop
    legacy_oid := to_regprocedure(signature);
    canonical_oid := to_regprocedure(replace(signature, 'haruwa_', 'bebestat_'));
    if legacy_oid is null or canonical_oid is null or exists (
      select 1 from pg_catalog.pg_proc where oid = legacy_oid and prosecdef
    ) then
      raise exception 'Unexpected RPC pair for %', signature;
    end if;

    if exists (
      select 1 from pg_catalog.pg_proc caller_proc
      cross join pg_catalog.pg_proc legacy_proc
      where legacy_proc.oid = legacy_oid
        and caller_proc.prosrc ~ ('\m' || legacy_proc.proname || '\M')
    ) or exists (
      select 1 from cron.job job
      cross join pg_catalog.pg_proc legacy_proc
      where legacy_proc.oid = legacy_oid
        and job.command ~ ('\m' || legacy_proc.proname || '\M')
    ) then
      raise exception 'A routine or scheduled job still calls %', signature;
    end if;

    execute 'drop function ' || signature;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
