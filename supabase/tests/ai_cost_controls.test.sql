begin;
set local search_path = extensions, public, auth;
select no_plan();

select has_table('public', 'ai_provider_usage', 'server-only AI provider usage ledger exists');
select has_table('public', 'ai_cost_alerts', 'durable AI cost alert markers exist');
select ok(
  not has_table_privilege('authenticated', 'public.ai_provider_usage', 'select'),
  'browser role cannot read the provider cost ledger'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_reserve_provider_cost(uuid,uuid,text,text,text,bigint)',
    'execute'
  ),
  'browser role cannot reserve provider cost'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.bebestat_ai_reserve_provider_cost(uuid,uuid,text,text,text,bigint)',
    'execute'
  ),
  'service role can use the bounded reservation RPC'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values (
  'ec000000-0000-4000-8000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'cost@example.com', '', now(), now(), now()
);

insert into public.families (id, name, timezone, created_by)
values (
  'fc000000-0000-4000-8000-000000000001', 'Cost family', 'Asia/Tokyo',
  'ec000000-0000-4000-8000-000000000001'
);

insert into public.family_members (family_id, user_id, role)
values (
  'fc000000-0000-4000-8000-000000000001',
  'ec000000-0000-4000-8000-000000000001',
  'owner'
);

insert into public.babies (id, family_id, display_name, birth_date, created_by, updated_by)
values (
  'bc000000-0000-4000-8000-000000000001',
  'fc000000-0000-4000-8000-000000000001',
  'Cost baby', '2026-08-01',
  'ec000000-0000-4000-8000-000000000001',
  'ec000000-0000-4000-8000-000000000001'
);

create temporary table ai_cost_test_ids (label text primary key, id uuid not null) on commit drop;
grant select, insert on ai_cost_test_ids to service_role;

set local role service_role;

select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent(
    'ec000000-0000-4000-8000-000000000001', 'family-beta-v1', 'ko-KR'
  )$$,
  'cost test user accepts consent'
);

insert into ai_cost_test_ids
select 'thread', thread_id
from public.bebestat_ai_create_thread_v2(
  'ec000000-0000-4000-8000-000000000001',
  'fc000000-0000-4000-8000-000000000001',
  'CHILD', 'bc000000-0000-4000-8000-000000000001', 'family-beta-v1'
);

insert into ai_cost_test_ids
select 'turn', turn_id
from public.bebestat_ai_create_turn(
  'ec000000-0000-4000-8000-000000000001',
  (select id from ai_cost_test_ids where label = 'thread'),
  'ed000000-0000-4000-8000-000000000001',
  '최근 기록을 알려줘', 'ko-KR', 'family-beta-v1'
);

select is(
  public.bebestat_ai_reserve_provider_cost(
    'ec000000-0000-4000-8000-000000000001',
    (select id from ai_cost_test_ids where label = 'turn'),
    'PLANNER', 'openai', 'gpt-5.6-luna', 10000
  ),
  10000::bigint,
  'planner cost is reserved before the provider request'
);

select is(
  public.bebestat_ai_reserve_provider_cost(
    'ec000000-0000-4000-8000-000000000001',
    (select id from ai_cost_test_ids where label = 'turn'),
    'PLANNER', 'openai', 'gpt-5.6-luna', 10000
  ),
  10000::bigint,
  'the same reservation is idempotent'
);

select is(
  (select count(*) from public.ai_provider_usage
   where turn_id = (select id from ai_cost_test_ids where label = 'turn') and stage = 'PLANNER'),
  1::bigint,
  'an idempotent reservation cannot double count cost'
);

select is(
  public.bebestat_ai_settle_provider_cost(
    'ec000000-0000-4000-8000-000000000001',
    (select id from ai_cost_test_ids where label = 'turn'),
    'PLANNER', 'openai', 'gpt-5.6-luna', 100, 10, 5100000
  ),
  5100000::bigint,
  'actual provider usage replaces its reservation'
);

select is(
  (select count(*) from public.ai_cost_alerts where threshold_microusd = 5000000),
  1::bigint,
  'crossing five dollars creates one durable alert marker'
);

select lives_ok(
  $$select public.bebestat_ai_build_turn_facts(
    'ec000000-0000-4000-8000-000000000001',
    (select id from ai_cost_test_ids where label = 'turn'),
    '{"windows":[],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[]}'::jsonb
  )$$,
  'the CHILD turn enters CONTEXT_READY'
);

select is(
  public.bebestat_ai_start_turn_generation(
    'ec000000-0000-4000-8000-000000000001',
    (select id from ai_cost_test_ids where label = 'turn'),
    'openai', 'gpt-5.6-terra'
  ),
  'GENERATING',
  'the answer stage begins only after facts are ready'
);

reset role;
insert into public.ai_provider_usage (
  turn_id, stage, provider_key, model_key, reserved_cost_microusd,
  actual_cost_microusd, input_tokens, output_tokens, settled_at
) values (
  'ed000000-0000-4000-8000-000000000099', 'ANSWER', 'openai', 'fixture', 1,
  9800000, 0, 0, clock_timestamp()
);
set local role service_role;

select throws_ok(
  $$select public.bebestat_ai_reserve_provider_cost(
    'ec000000-0000-4000-8000-000000000001',
    (select id from ai_cost_test_ids where label = 'turn'),
    'ANSWER', 'openai', 'gpt-5.6-terra', 300000
  )$$,
  '54000',
  'AI_MONTHLY_COST_LIMIT',
  'an answer request cannot cross the app-wide fifteen dollar monthly cap'
);

reset role;
delete from public.ai_threads where id = (select id from ai_cost_test_ids where label = 'thread');
select is(
  (select count(*) from public.ai_provider_usage
   where turn_id = (select id from ai_cost_test_ids where label = 'turn')),
  1::bigint,
  'deleting conversation data does not reset incurred monthly cost'
);

select * from finish();
rollback;
