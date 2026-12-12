begin;
set local search_path = extensions, public;
select plan(7);

create temporary table rpc_name_pairs as
select legacy.oid as legacy_id, canonical.oid as canonical_id, legacy.proname as legacy_name
from pg_proc as legacy
join pg_namespace as schema on schema.oid = legacy.pronamespace and schema.nspname = 'public'
join pg_proc as canonical
  on canonical.pronamespace = legacy.pronamespace
  and canonical.proname = replace(legacy.proname, 'haruwa', 'bebestat')
  and canonical.proargtypes = legacy.proargtypes
where legacy.proname ~ '^(haruwa_|pull_haruwa_)';

select is((select count(*) from rpc_name_pairs), 24::bigint, 'routines used by earlier clients retain their old signatures');
select is(to_regprocedure('public.haruwa_ai_validate_fact_plan(jsonb)'), null, 'the old internal AI validator is retired');
select is(to_regprocedure('public.pull_haruwa_records_for_version(uuid,timestamptz,uuid,bigint,boolean)'), null, 'the old internal pull helper is retired');
select is(
  (select count(*) from rpc_name_pairs
    where pg_get_function_result(legacy_id) <> pg_get_function_result(canonical_id)
      or pg_get_function_arguments(legacy_id) <> pg_get_function_arguments(canonical_id)),
  0::bigint, 'legacy wrappers retain argument names, defaults and return types'
);
select is(
  (select count(*) from rpc_name_pairs
    cross join (values ('anon'), ('authenticated'), ('service_role')) as roles(role_name)
    where has_function_privilege(role_name::name, legacy_id, 'execute')
      <> has_function_privilege(role_name::name, canonical_id, 'execute')),
  0::bigint, 'the old and new names allow the same API roles'
);
select is(
  (select count(*) from rpc_name_pairs as pair join pg_proc as legacy on legacy.oid = pair.legacy_id where legacy.prosecdef),
  0::bigint, 'compatibility wrappers are all security invokers'
);
set local role anon;
select is(public.haruwa_health(), public.bebestat_health(), 'the old and new public health endpoints both work');
reset role;

select * from finish();
rollback;
