begin;
set local search_path = extensions, public, auth;
select no_plan();

select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_build_turn_facts(uuid,uuid,jsonb)',
    'execute'
  ),
  'browser role cannot build raw AI fact snapshots'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.bebestat_ai_build_turn_facts(uuid,uuid,jsonb)',
    'execute'
  ),
  'service role can build a bounded AI fact snapshot'
);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at
)
values
  ('e1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fact-owner@example.com', '', now(), now(), now()),
  ('e1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fact-parent@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values (
  'e2000000-0000-4000-8000-000000000001',
  'AI fact family',
  'Asia/Tokyo',
  'e1000000-0000-4000-8000-000000000001'
);

insert into public.family_members (family_id, user_id, role)
values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'owner'),
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 'parent');

insert into public.babies (
  id, family_id, display_name, birth_date, created_by, updated_by
)
values (
  'e3000000-0000-4000-8000-000000000001',
  'e2000000-0000-4000-8000-000000000001',
  'Fact baby private name',
  '2026-08-01',
  'e1000000-0000-4000-8000-000000000001',
  'e1000000-0000-4000-8000-000000000001'
);

create temporary table ai_fact_test_ids (
  label text primary key,
  id uuid not null
) on commit drop;
grant select, insert on ai_fact_test_ids to service_role;

set local role service_role;

select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent(
    'e1000000-0000-4000-8000-000000000001', 'family-beta-v1', 'ko-KR'
  )$$,
  'fact owner accepts AI consent'
);
select lives_ok(
  $$insert into ai_fact_test_ids
    select 'child-thread', thread_id
    from public.bebestat_ai_create_thread(
      'e1000000-0000-4000-8000-000000000001',
      'e2000000-0000-4000-8000-000000000001',
      'CHILD',
      'e3000000-0000-4000-8000-000000000001',
      'family-beta-v1'
    )$$,
  'owner creates a CHILD thread'
);
select lives_ok(
  $$insert into ai_fact_test_ids
    select 'child-turn', turn_id
    from public.bebestat_ai_create_turn(
      'e1000000-0000-4000-8000-000000000001',
      (select id from ai_fact_test_ids where label = 'child-thread'),
      'e4000000-0000-4000-8000-000000000001',
      '최근 24시간 기록을 알려줘',
      'ko-KR',
      'family-beta-v1'
    )$$,
  'owner creates a RECEIVED CHILD turn'
);

reset role;

insert into public.care_events (
  id, baby_id, event_type, occurred_at, ended_at, note,
  created_by, updated_by, source_device_id, version
)
values
  (
    'e5000000-0000-4000-8000-000000000001',
    'e3000000-0000-4000-8000-000000000001', 'FEEDING',
    (select as_of - interval '1 hour' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    (select as_of - interval '50 minutes' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    'private note must never enter the bundle',
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000002',
    'e3000000-0000-4000-8000-000000000001', 'FEEDING',
    (select as_of - interval '2 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null, null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000003',
    'e3000000-0000-4000-8000-000000000001', 'DIAPER',
    (select as_of - interval '3 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null, null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000004',
    'e3000000-0000-4000-8000-000000000001', 'SLEEP',
    (select as_of - interval '5 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    (select as_of - interval '4 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000005',
    'e3000000-0000-4000-8000-000000000001', 'MEASUREMENT',
    (select as_of - interval '6 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null, null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000006',
    'e3000000-0000-4000-8000-000000000001', 'MEASUREMENT',
    (select as_of - interval '7 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null, null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000007',
    'e3000000-0000-4000-8000-000000000001', 'OBSERVATION',
    (select as_of - interval '12 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    (select as_of - interval '11 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  ),
  (
    'e5000000-0000-4000-8000-000000000008',
    'e3000000-0000-4000-8000-000000000001', 'FEEDING',
    (select as_of - interval '30 hours' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
    null, null,
    'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
    'e6000000-0000-4000-8000-000000000001', 1
  );

insert into public.feeding_details (
  event_id, method, milk_type, offered_ml, consumed_ml, amount_known
)
values
  ('e5000000-0000-4000-8000-000000000001', 'BREAST', null, null, null, false),
  ('e5000000-0000-4000-8000-000000000002', 'BOTTLE', 'FORMULA', 60, 60, true),
  ('e5000000-0000-4000-8000-000000000008', 'BOTTLE', 'FORMULA', 80, 80, true);

insert into public.feeding_segments (
  id, event_id, side, started_at, ended_at, sequence
)
values (
  'e7000000-0000-4000-8000-000000000001',
  'e5000000-0000-4000-8000-000000000001',
  'LEFT',
  (select as_of - interval '1 hour' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
  (select as_of - interval '50 minutes' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
  1
);

insert into public.diaper_details (
  event_id, has_urine, has_stool, urine_amount, stool_amount, stool_color, stool_consistency
)
values (
  'e5000000-0000-4000-8000-000000000003', true, true,
  'MEDIUM', 'SMALL', 'YELLOW', 'SOFT'
);

insert into public.measurement_details (
  event_id, kind, value, unit, measured_at_facility
)
values
  ('e5000000-0000-4000-8000-000000000005', 'WEIGHT', 3200, 'G', true),
  ('e5000000-0000-4000-8000-000000000006', 'TEMPERATURE', 37.2, 'CELSIUS', false);

insert into public.health_observation_items (id, event_id, code, value)
values (
  'e8000000-0000-4000-8000-000000000001',
  'e5000000-0000-4000-8000-000000000007',
  'RECORDING_INCOMPLETE',
  'USER_MARKED'
);

create temporary table ai_fact_test_bundle (
  label text primary key,
  bundle jsonb not null
) on commit drop;
grant select, insert on ai_fact_test_bundle to service_role;

set local role service_role;

select throws_ok(
  $$select public.bebestat_ai_build_turn_facts(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_fact_test_ids where label = 'child-turn'),
    '{"windows":["ROLLING_24H"],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[],"baby_id":"e3000000-0000-4000-8000-000000000001"}'::jsonb
  )$$,
  '22023',
  'AI_FACT_PLAN_UNKNOWN_FIELD',
  'DB validation rejects a model-supplied baby ID'
);

select throws_ok(
  $$select public.bebestat_ai_build_turn_facts(
    'e1000000-0000-4000-8000-000000000002',
    (select id from ai_fact_test_ids where label = 'child-turn'),
    '{"windows":[],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[]}'::jsonb
  )$$,
  '42501',
  'AI_TURN_ACCESS_DENIED',
  'a same-family parent cannot build another parent turn facts'
);

select lives_ok(
  $$insert into ai_fact_test_bundle
    select 'first', public.bebestat_ai_build_turn_facts(
      'e1000000-0000-4000-8000-000000000001',
      (select id from ai_fact_test_ids where label = 'child-turn'),
      '{
        "windows":["ROLLING_24H","TODAY_LOCAL","LAST_7_COMPLETE_DAYS"],
        "metrics":["FEEDING_COUNT","BREAST_COUNT","BOTTLE_COUNT","BOTTLE_ML","BREASTFEEDING_SECONDS","URINE_COUNT","STOOL_COUNT","SLEEP_SECONDS","TEMPERATURE_RANGE","LATEST_WEIGHT"],
        "timeline_event_types":["FEEDING","DIAPER","SLEEP","MEASUREMENT"],
        "timeline_limit":3,
        "guide_topics":["FEEDING"]
      }'::jsonb
    )$$,
  'one service RPC builds and stores the bounded fact bundle'
);

select is(
  (select bundle #>> '{windows,0,facts,0,source_type}' from ai_fact_test_bundle where label = 'first'),
  'BEBESTAT_RECORD',
  'a fresh fact uses the BebeStat record source'
);

select is(
  (select status from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
  'CONTEXT_READY',
  'fact creation advances RECEIVED to CONTEXT_READY'
);
select is(
  (select count(*) from public.ai_turn_facts where turn_id = (select id from ai_fact_test_ids where label = 'child-turn')),
  1::bigint,
  'one turn stores exactly one immutable bundle'
);
select is(
  (select facts.as_of = turn.as_of
    from public.ai_turn_facts facts
    join public.ai_turns turn on turn.id = facts.turn_id
    where facts.turn_id = (select id from ai_fact_test_ids where label = 'child-turn')),
  true,
  'stored bundle reuses the exact turn snapshot timestamp'
);
select is(
  (select bundle -> 'windows' -> 0 ->> 'record_completeness' from ai_fact_test_bundle where label = 'first'),
  'USER_MARKED_INCOMPLETE',
  'overlapping user marker is reported without claiming data completeness'
);
select is(
  (select (bundle -> 'windows' -> 1 ->> 'start')::timestamptz
    from ai_fact_test_bundle where label = 'first'),
  (select date_trunc('day', turn.as_of at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo'
    from public.ai_turns turn where turn.id = (select id from ai_fact_test_ids where label = 'child-turn')),
  'TODAY_LOCAL starts at the family timezone local midnight'
);
select is(
  (select (bundle -> 'windows' -> 2 ->> 'end')::timestamptz
    from ai_fact_test_bundle where label = 'first'),
  (select (bundle -> 'windows' -> 1 ->> 'start')::timestamptz
    from ai_fact_test_bundle where label = 'first'),
  'LAST_7_COMPLETE_DAYS ends at the current local midnight'
);
select is(
  (select
      (bundle -> 'windows' -> 2 ->> 'end')::timestamptz
      - (bundle -> 'windows' -> 2 ->> 'start')::timestamptz
    from ai_fact_test_bundle where label = 'first'),
  interval '7 days',
  'LAST_7_COMPLETE_DAYS contains seven completed local calendar days'
);
select is(
  (select (fact ->> 'value_count')::bigint
    from ai_fact_test_bundle bundle,
      jsonb_array_elements(bundle.bundle -> 'windows' -> 0 -> 'facts') fact
    where bundle.label = 'first' and fact ->> 'metric_key' = 'FEEDING_COUNT'),
  2::bigint,
  'rolling 24 hours excludes an older feeding record'
);
select is(
  (select (fact ->> 'value_ml')::numeric
    from ai_fact_test_bundle bundle,
      jsonb_array_elements(bundle.bundle -> 'windows' -> 0 -> 'facts') fact
    where bundle.label = 'first' and fact ->> 'metric_key' = 'BOTTLE_ML'),
  60::numeric,
  'known bottle amount is derived server-side'
);
select is(
  (select (fact ->> 'value_seconds')::bigint
    from ai_fact_test_bundle bundle,
      jsonb_array_elements(bundle.bundle -> 'windows' -> 0 -> 'facts') fact
    where bundle.label = 'first' and fact ->> 'metric_key' = 'BREASTFEEDING_SECONDS'),
  600::bigint,
  'breastfeeding duration is derived from bounded segments'
);
select is(
  (select (fact ->> 'value_seconds')::bigint
    from ai_fact_test_bundle bundle,
      jsonb_array_elements(bundle.bundle -> 'windows' -> 0 -> 'facts') fact
    where bundle.label = 'first' and fact ->> 'metric_key' = 'SLEEP_SECONDS'),
  3600::bigint,
  'sleep overlap is derived inside the same bundle statement'
);
select is(
  (select (fact ->> 'value_g')::numeric
    from ai_fact_test_bundle bundle,
      jsonb_array_elements(bundle.bundle -> 'windows' -> 0 -> 'facts') fact
    where bundle.label = 'first' and fact ->> 'metric_key' = 'LATEST_WEIGHT'),
  3200::numeric,
  'latest weight is limited to the requested window'
);
select is(
  (select jsonb_array_length(bundle -> 'timeline') from ai_fact_test_bundle where label = 'first'),
  3,
  'timeline hard limit is enforced by the database'
);
select ok(
  (select bundle::text not like '%private note%'
      and bundle::text not like '%Fact baby private name%'
      and bundle::text not like '%baby_id%'
      and bundle::text not like '%created_by%'
      and bundle::text not like '%source_device_id%'
    from ai_fact_test_bundle where label = 'first'),
  'bundle excludes free notes, names, binding IDs, authors, and device IDs'
);

reset role;
insert into public.care_events (
  id, baby_id, event_type, occurred_at, ended_at, note,
  created_by, updated_by, source_device_id, version
)
values (
  'e5000000-0000-4000-8000-000000000009',
  'e3000000-0000-4000-8000-000000000001', 'DIAPER',
  (select as_of - interval '10 minutes' from public.ai_turns where id = (select id from ai_fact_test_ids where label = 'child-turn')),
  null, null,
  'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
  'e6000000-0000-4000-8000-000000000001', 1
);
insert into public.diaper_details (event_id, has_urine, has_stool)
values ('e5000000-0000-4000-8000-000000000009', true, false);

set local role service_role;
select is(
  public.bebestat_ai_build_turn_facts(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_fact_test_ids where label = 'child-turn'),
    '{"windows":[],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[]}'::jsonb
  ),
  (select bundle from ai_fact_test_bundle where label = 'first'),
  'retry reuses the stored immutable bundle even when records and plan later change'
);

reset role;
update public.ai_turns
set status = 'GENERATING'
where id = (select id from ai_fact_test_ids where label = 'child-turn');
update public.ai_turns
set status = 'COMPLETED'
where id = (select id from ai_fact_test_ids where label = 'child-turn');

set local role service_role;
select lives_ok(
  $$insert into ai_fact_test_ids
    select 'general-thread', thread_id
    from public.bebestat_ai_create_thread(
      'e1000000-0000-4000-8000-000000000001',
      'e2000000-0000-4000-8000-000000000001',
      'GENERAL', null, 'family-beta-v1'
    )$$,
  'owner creates a separate GENERAL thread'
);
select lives_ok(
  $$insert into ai_fact_test_ids
    select 'general-turn', turn_id
    from public.bebestat_ai_create_turn(
      'e1000000-0000-4000-8000-000000000001',
      (select id from ai_fact_test_ids where label = 'general-thread'),
      'e4000000-0000-4000-8000-000000000002',
      '일반적인 육아 질문', 'ko-KR', 'family-beta-v1'
    )$$,
  'owner creates a separate GENERAL turn'
);
select throws_ok(
  $$select public.bebestat_ai_build_turn_facts(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_fact_test_ids where label = 'general-turn'),
    '{"windows":[],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[]}'::jsonb
  )$$,
  '22023',
  'AI_FACTS_CHILD_SCOPE_REQUIRED',
  'GENERAL turns have no child fact path even for an empty plan'
);

reset role;
delete from public.family_members
where family_id = 'e2000000-0000-4000-8000-000000000001'
  and user_id = 'e1000000-0000-4000-8000-000000000001';

set local role service_role;
select throws_ok(
  $$select public.bebestat_ai_build_turn_facts(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_fact_test_ids where label = 'child-turn'),
    '{"windows":[],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[]}'::jsonb
  )$$,
  '42501',
  'AI_TURN_ACCESS_DENIED',
  'current membership is rechecked even when an immutable bundle already exists'
);

reset role;
select * from finish();
rollback;
