set local lock_timeout = '2s';

do $$
declare
  caller record;
  definition text;
begin
  for caller in select * from (values
    ('public.bebestat_ai_build_turn_facts(uuid,uuid,jsonb)',
      'public.haruwa_ai_validate_fact_plan(', 'public.bebestat_ai_validate_fact_plan('),
    ('public.pull_bebestat_records(uuid,timestamptz,uuid,bigint)',
      'public.pull_haruwa_records_for_version(', 'public.pull_bebestat_records_for_version('),
    ('public.pull_bebestat_records_v2(uuid,timestamptz,uuid,bigint)',
      'public.pull_haruwa_records_for_version(', 'public.pull_bebestat_records_for_version(')
  ) as callers(signature, old_call, new_call)
  loop
    definition := pg_catalog.pg_get_functiondef(caller.signature::regprocedure);
    if strpos(definition, caller.old_call) = 0 then
      raise exception 'Unexpected helper call in %', caller.signature;
    end if;
    execute replace(definition, caller.old_call, caller.new_call);
  end loop;

  if exists (
    select 1 from pg_catalog.pg_proc
    where prosrc ~ '(haruwa_ai_validate_fact_plan|pull_haruwa_records_for_version)[(]'
  ) or exists (
    select 1 from cron.job
    where command ~ '(haruwa_ai_validate_fact_plan|pull_haruwa_records_for_version)'
  ) then
    raise exception 'A live routine or cron job still references a retired BebeStat helper';
  end if;
end;
$$;

drop function public.haruwa_ai_validate_fact_plan(jsonb);
drop function public.pull_haruwa_records_for_version(uuid, timestamptz, uuid, bigint, boolean);

notify pgrst, 'reload schema';
