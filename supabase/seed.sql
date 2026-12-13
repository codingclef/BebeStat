
-- Local preview databases may still use the pre-cutover onboarding predicate.
do $$
declare
  definition text := pg_catalog.pg_get_functiondef('public.create_family_with_owner(text,text)'::regprocedure);
  old_claim constant text := 'auth.jwt() -> ''app_metadata'' ->> ''haruwa_onboarding''';
  new_claim constant text := 'auth.jwt() -> ''app_metadata'' ->> ''bebestat_onboarding''';
begin
  if strpos(definition, old_claim) > 0 and strpos(definition, new_claim) = 0 then
    execute replace(definition, old_claim, format('coalesce(%s, %s)',new_claim,old_claim));
  end if;
end;
$$;
