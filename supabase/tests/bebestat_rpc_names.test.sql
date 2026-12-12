begin;
set local search_path = extensions, public;
select plan(5);

create temporary table bebestat_rpc_contract (signature text, anon_allowed boolean, authenticated_allowed boolean);
insert into bebestat_rpc_contract values
  ('public.bebestat_ai_build_turn_facts(uuid, uuid, jsonb)', false, false),
  ('public.bebestat_ai_cancel_turn(uuid, uuid)', false, false),
  ('public.bebestat_ai_cleanup_expired(integer)', false, false),
  ('public.bebestat_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb)', false, false),
  ('public.bebestat_ai_create_thread(uuid, uuid, text, uuid, text)', false, false),
  ('public.bebestat_ai_create_thread_v2(uuid, uuid, text, uuid, text)', false, false),
  ('public.bebestat_ai_create_turn(uuid, uuid, uuid, text, text, text)', false, false),
  ('public.bebestat_ai_delete_thread(uuid, uuid)', false, false),
  ('public.bebestat_ai_delete_user_data(uuid)', false, false),
  ('public.bebestat_ai_fail_turn(uuid, uuid, text)', false, false),
  ('public.bebestat_ai_prepare_general_turn(uuid, uuid)', false, false),
  ('public.bebestat_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint)', false, false),
  ('public.bebestat_ai_revoke_consent(uuid, text)', false, false),
  ('public.bebestat_ai_set_thread_archived(uuid, uuid, boolean)', false, false),
  ('public.bebestat_ai_set_thread_title(uuid, uuid, text)', false, false),
  ('public.bebestat_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint)', false, false),
  ('public.bebestat_ai_start_turn_generation(uuid, uuid, text, text)', false, false),
  ('public.bebestat_ai_thread_context(uuid, uuid)', false, false),
  ('public.bebestat_ai_upsert_consent(uuid, text, text)', false, false),
  ('public.bebestat_health()', true, true),
  ('public.bebestat_member_for_email(text)', false, false),
  ('public.bebestat_server_time()', false, true),
  ('public.pull_bebestat_records(uuid, timestamptz, uuid, bigint)', false, true),
  ('public.pull_bebestat_records_v2(uuid, timestamptz, uuid, bigint)', false, true);

select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname ~ '^(haruwa_|pull_haruwa_)'),
  0::bigint, 'all retired RPC names are absent'
);
select is(
  (select count(*) from bebestat_rpc_contract where to_regprocedure(signature) is not null),
  24::bigint, 'every canonical replacement remains available'
);
select is(
  (select count(*) from bebestat_rpc_contract
    where has_function_privilege('anon', to_regprocedure(signature), 'execute') is distinct from anon_allowed
      or has_function_privilege('authenticated', to_regprocedure(signature), 'execute') is distinct from authenticated_allowed
      or has_function_privilege('service_role', to_regprocedure(signature), 'execute') is distinct from true),
  0::bigint, 'all canonical RPCs retain the expected caller roles'
);
select is(
  (select count(*) from bebestat_rpc_contract contract
    join pg_proc p on p.oid = to_regprocedure(contract.signature)
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) permission
    where permission.grantee = 0 and permission.privilege_type = 'EXECUTE'),
  0::bigint, 'the canonical RPCs do not grant execute to PUBLIC'
);
set local role anon;
select ok(public.bebestat_health() is not null, 'canonical health can be called as anon');
reset role;

select * from finish();
rollback;
