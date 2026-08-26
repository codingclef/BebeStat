-- VERSION_CONFLICT is an application-level optimistic concurrency error.
-- Do not use SQLSTATE 40001 (serialization_failure), because infrastructure
-- layers may treat it as a transient transaction failure and retry it.
-- Preserve the latest function bodies from previous migrations and only
-- replace the conflict SQLSTATE with the generic PL/pgSQL application error.

do $$
declare
  function_definition text;
begin
  select pg_get_functiondef('public.sync_baby(jsonb, integer)'::regprocedure)
  into function_definition;

  function_definition := replace(function_definition, '''40001''', '''P0001''');
  execute function_definition;

  select pg_get_functiondef('public.sync_care_event(jsonb, integer)'::regprocedure)
  into function_definition;

  function_definition := replace(function_definition, '''40001''', '''P0001''');
  execute function_definition;
end;
$$;
