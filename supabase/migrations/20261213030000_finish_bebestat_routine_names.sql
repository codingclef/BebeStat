set local lock_timeout = '2s';

do $$
declare
  target record;
  definition text;
  cost_lock constant bigint := pg_catalog.hashtextextended('haruwa-ai-monthly-cost-v1', 0);
begin
  for target in select * from (values
    ('public.bebestat_ai_build_turn_facts(uuid,uuid,jsonb)',
      '''HARUWA_RECORD''', '''BEBESTAT_RECORD'''),
    ('public.bebestat_ai_reserve_provider_cost(uuid,uuid,text,text,text,bigint)',
      'pg_catalog.hashtextextended(''haruwa-ai-monthly-cost-v1'', 0)', format('%L::bigint', cost_lock)),
    ('public.bebestat_ai_settle_provider_cost(uuid,uuid,text,text,text,integer,integer,bigint)',
      'pg_catalog.hashtextextended(''haruwa-ai-monthly-cost-v1'', 0)', format('%L::bigint', cost_lock)),
    ('public.create_family_with_owner(text,text)',
      E'    (select auth.jwt() -> ''app_metadata'' ->> ''haruwa_onboarding''),\n', '')
  ) as routines(signature, old_text, new_text)
  loop
    definition := pg_catalog.pg_get_functiondef(target.signature::regprocedure);
    if strpos(definition, target.old_text) = 0 then
      raise exception 'Unexpected routine body for %', target.signature;
    end if;
    execute replace(definition, target.old_text, target.new_text);
  end loop;

  -- Retain both event locks until transactions from before this deployment drain.
  definition := pg_catalog.pg_get_functiondef('public.sync_extra_care_event_v2(jsonb)'::regprocedure);
  if strpos(definition, '''haruwa-extra:''') = 0 then
    raise exception 'Unexpected event lock';
  end if;
  execute replace(
    definition,
    '  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''haruwa-extra:'' || (v_event ->> ''id'')::uuid::text, 0));',
    E'  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''haruwa-extra:'' || (v_event ->> ''id'')::uuid::text, 0));\n'
      || '  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''bebestat-extra:'' || (v_event ->> ''id'')::uuid::text, 0));'
  );
end;
$$;

update auth.users
set raw_app_meta_data = (raw_app_meta_data - 'haruwa_onboarding') ||
  case when raw_app_meta_data ? 'bebestat_onboarding' then '{}'::jsonb
    else jsonb_build_object('bebestat_onboarding', raw_app_meta_data -> 'haruwa_onboarding')
  end
where raw_app_meta_data ? 'haruwa_onboarding';
