-- Rename the implementations in place so their owners, grants and settings survive.
-- Keep invoker wrappers for deployed clients and application rollbacks.
set local lock_timeout = '2s';

alter function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) rename to bebestat_ai_build_turn_facts;
create function public.haruwa_ai_build_turn_facts(
  p_user_id uuid,
  p_turn_id uuid,
  p_plan jsonb
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_build_turn_facts($1, $2, $3); $$;
revoke all on function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_build_turn_facts(uuid, uuid, jsonb) to service_role;

alter function public.haruwa_ai_cancel_turn(uuid, uuid) rename to bebestat_ai_cancel_turn;
create function public.haruwa_ai_cancel_turn(p_user_id uuid, p_turn_id uuid)
returns text
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_cancel_turn($1, $2); $$;
revoke all on function public.haruwa_ai_cancel_turn(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_cancel_turn(uuid, uuid) to service_role;

alter function public.haruwa_ai_cleanup_expired(integer) rename to bebestat_ai_cleanup_expired;
create function public.haruwa_ai_cleanup_expired(p_limit integer default 100)
returns integer
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_cleanup_expired($1); $$;
revoke all on function public.haruwa_ai_cleanup_expired(integer) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_cleanup_expired(integer) to service_role;

alter function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb) rename to bebestat_ai_complete_turn;
create function public.haruwa_ai_complete_turn(
  p_user_id uuid,
  p_turn_id uuid,
  p_assistant_content text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_microusd bigint,
  p_evidence_claims jsonb
)
returns text
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_complete_turn($1, $2, $3, $4, $5, $6, $7); $$;
revoke all on function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_complete_turn(uuid, uuid, text, integer, integer, bigint, jsonb) to service_role;

alter function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) rename to bebestat_ai_create_thread;
create function public.haruwa_ai_create_thread(
  p_user_id uuid,
  p_family_id uuid,
  p_scope text,
  p_baby_id uuid,
  p_consent_version text
)
returns table (thread_id uuid, scope text, baby_id uuid, created_at timestamptz)
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_create_thread($1, $2, $3, $4, $5); $$;
revoke all on function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) to service_role;

alter function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) rename to bebestat_ai_create_thread_v2;
create function public.haruwa_ai_create_thread_v2(
  p_user_id uuid,
  p_family_id uuid,
  p_scope text,
  p_baby_id uuid,
  p_consent_version text
)
returns table (thread_id uuid, scope text, baby_id uuid, created_at timestamptz)
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_create_thread_v2($1, $2, $3, $4, $5); $$;
revoke all on function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_create_thread_v2(uuid, uuid, text, uuid, text) to service_role;

alter function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) rename to bebestat_ai_create_turn;
create function public.haruwa_ai_create_turn(
  p_user_id uuid,
  p_thread_id uuid,
  p_client_turn_id uuid,
  p_user_text text,
  p_locale text,
  p_consent_version text
)
returns table (turn_id uuid, status text, created boolean)
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_create_turn($1, $2, $3, $4, $5, $6); $$;
revoke all on function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) to service_role;

alter function public.haruwa_ai_delete_thread(uuid, uuid) rename to bebestat_ai_delete_thread;
create function public.haruwa_ai_delete_thread(p_user_id uuid, p_thread_id uuid)
returns boolean
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_delete_thread($1, $2); $$;
revoke all on function public.haruwa_ai_delete_thread(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_delete_thread(uuid, uuid) to service_role;

alter function public.haruwa_ai_delete_user_data(uuid) rename to bebestat_ai_delete_user_data;
create function public.haruwa_ai_delete_user_data(p_user_id uuid)
returns bigint
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_delete_user_data($1); $$;
revoke all on function public.haruwa_ai_delete_user_data(uuid) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_delete_user_data(uuid) to service_role;

alter function public.haruwa_ai_fail_turn(uuid, uuid, text) rename to bebestat_ai_fail_turn;
create function public.haruwa_ai_fail_turn(
  p_user_id uuid,
  p_turn_id uuid,
  p_error_code text
)
returns text
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_fail_turn($1, $2, $3); $$;
revoke all on function public.haruwa_ai_fail_turn(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_fail_turn(uuid, uuid, text) to service_role;

alter function public.haruwa_ai_prepare_general_turn(uuid, uuid) rename to bebestat_ai_prepare_general_turn;
create function public.haruwa_ai_prepare_general_turn(p_user_id uuid, p_turn_id uuid)
returns text
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_prepare_general_turn($1, $2); $$;
revoke all on function public.haruwa_ai_prepare_general_turn(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_prepare_general_turn(uuid, uuid) to service_role;

alter function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint) rename to bebestat_ai_reserve_provider_cost;
create function public.haruwa_ai_reserve_provider_cost(
  p_user_id uuid,
  p_turn_id uuid,
  p_stage text,
  p_provider_key text,
  p_model_key text,
  p_reserved_cost_microusd bigint
)
returns bigint
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_reserve_provider_cost($1, $2, $3, $4, $5, $6); $$;
revoke all on function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_reserve_provider_cost(uuid, uuid, text, text, text, bigint) to service_role;

alter function public.haruwa_ai_revoke_consent(uuid, text) rename to bebestat_ai_revoke_consent;
create function public.haruwa_ai_revoke_consent(p_user_id uuid, p_consent_version text)
returns boolean
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_revoke_consent($1, $2); $$;
revoke all on function public.haruwa_ai_revoke_consent(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_revoke_consent(uuid, text) to service_role;

alter function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) rename to bebestat_ai_set_thread_archived;
create function public.haruwa_ai_set_thread_archived(
  p_user_id uuid,
  p_thread_id uuid,
  p_archived boolean
)
returns timestamptz
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_set_thread_archived($1, $2, $3); $$;
revoke all on function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_set_thread_archived(uuid, uuid, boolean) to service_role;

alter function public.haruwa_ai_set_thread_title(uuid, uuid, text) rename to bebestat_ai_set_thread_title;
create function public.haruwa_ai_set_thread_title(
  p_user_id uuid,
  p_thread_id uuid,
  p_title text
)
returns text
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_set_thread_title($1, $2, $3); $$;
revoke all on function public.haruwa_ai_set_thread_title(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_set_thread_title(uuid, uuid, text) to service_role;

alter function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint) rename to bebestat_ai_settle_provider_cost;
create function public.haruwa_ai_settle_provider_cost(
  p_user_id uuid,
  p_turn_id uuid,
  p_stage text,
  p_provider_key text,
  p_model_key text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_actual_cost_microusd bigint
)
returns bigint
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_settle_provider_cost($1, $2, $3, $4, $5, $6, $7, $8); $$;
revoke all on function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_settle_provider_cost(uuid, uuid, text, text, text, integer, integer, bigint) to service_role;

alter function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) rename to bebestat_ai_start_turn_generation;
create function public.haruwa_ai_start_turn_generation(
  p_user_id uuid,
  p_turn_id uuid,
  p_provider_key text,
  p_model_key text
)
returns text
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_start_turn_generation($1, $2, $3, $4); $$;
revoke all on function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_start_turn_generation(uuid, uuid, text, text) to service_role;

alter function public.haruwa_ai_thread_context(uuid, uuid) rename to bebestat_ai_thread_context;
create function public.haruwa_ai_thread_context(p_user_id uuid, p_thread_id uuid)
returns table ( thread_id uuid, family_id uuid, scope text, baby_id uuid, timezone text, archived_at timestamptz, baby_archived_at timestamptz )
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_thread_context($1, $2); $$;
revoke all on function public.haruwa_ai_thread_context(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_thread_context(uuid, uuid) to service_role;

alter function public.haruwa_ai_upsert_consent(uuid, text, text) rename to bebestat_ai_upsert_consent;
create function public.haruwa_ai_upsert_consent(
  p_user_id uuid,
  p_consent_version text,
  p_locale text
)
returns table (consent_version text, locale text, accepted_at timestamptz, revoked_at timestamptz)
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_upsert_consent($1, $2, $3); $$;
revoke all on function public.haruwa_ai_upsert_consent(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_upsert_consent(uuid, text, text) to service_role;

alter function public.haruwa_ai_validate_fact_plan(jsonb) rename to bebestat_ai_validate_fact_plan;
create function public.haruwa_ai_validate_fact_plan(p_plan jsonb)
returns jsonb
language sql
immutable
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_ai_validate_fact_plan($1); $$;
revoke all on function public.haruwa_ai_validate_fact_plan(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_ai_validate_fact_plan(jsonb) to service_role;

alter function public.haruwa_health() rename to bebestat_health;
create function public.haruwa_health()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_health(); $$;
revoke all on function public.haruwa_health() from public, anon, authenticated, service_role;
grant execute on function public.haruwa_health() to anon, authenticated, service_role;

alter function public.haruwa_member_for_email(text) rename to bebestat_member_for_email;
create function public.haruwa_member_for_email(p_email text)
returns table (user_id uuid, member_role text)
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_member_for_email($1); $$;
revoke all on function public.haruwa_member_for_email(text) from public, anon, authenticated, service_role;
grant execute on function public.haruwa_member_for_email(text) to service_role;

alter function public.haruwa_server_time() rename to bebestat_server_time;
create function public.haruwa_server_time()
returns timestamptz
language sql
security invoker
set search_path = pg_catalog
as $$ select * from public.bebestat_server_time(); $$;
revoke all on function public.haruwa_server_time() from public, anon, authenticated, service_role;
grant execute on function public.haruwa_server_time() to authenticated, service_role;

alter function public.pull_haruwa_records(uuid, timestamptz, uuid, bigint) rename to pull_bebestat_records;
create function public.pull_haruwa_records(
  p_family_id uuid,
  p_updated_at timestamptz,
  p_event_id uuid,
  p_extra_sequence bigint
)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select * from public.pull_bebestat_records($1, $2, $3, $4); $$;
revoke all on function public.pull_haruwa_records(uuid, timestamptz, uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.pull_haruwa_records(uuid, timestamptz, uuid, bigint) to authenticated, service_role;

alter function public.pull_haruwa_records_for_version(uuid, timestamptz, uuid, bigint, boolean) rename to pull_bebestat_records_for_version;
create function public.pull_haruwa_records_for_version(
  p_family_id uuid,
  p_updated_at timestamptz,
  p_event_id uuid,
  p_extra_sequence bigint,
  p_include_solids boolean
)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select * from public.pull_bebestat_records_for_version($1, $2, $3, $4, $5); $$;
revoke all on function public.pull_haruwa_records_for_version(uuid, timestamptz, uuid, bigint, boolean) from public, anon, authenticated, service_role;
grant execute on function public.pull_haruwa_records_for_version(uuid, timestamptz, uuid, bigint, boolean) to service_role;

alter function public.pull_haruwa_records_v2(uuid, timestamptz, uuid, bigint) rename to pull_bebestat_records_v2;
create function public.pull_haruwa_records_v2(
  p_family_id uuid,
  p_updated_at timestamptz,
  p_event_id uuid,
  p_extra_sequence bigint
)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select * from public.pull_bebestat_records_v2($1, $2, $3, $4); $$;
revoke all on function public.pull_haruwa_records_v2(uuid, timestamptz, uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.pull_haruwa_records_v2(uuid, timestamptz, uuid, bigint) to authenticated, service_role;

-- The hosted scheduler reads this URL at request time. Keep the secret name
-- and change only an existing value for the retired production origin.
do $$
begin
  perform vault.update_secret(id, 'https://bebestat.vercel.app')
  from vault.decrypted_secrets
  where name = 'haruwa_app_url' and rtrim(decrypted_secret, '/') = 'https://haruwa.vercel.app';
end;
$$;

notify pgrst, 'reload schema';
