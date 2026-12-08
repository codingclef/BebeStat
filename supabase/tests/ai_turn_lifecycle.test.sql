begin;
set local search_path = extensions, public, auth;
select no_plan();

select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_complete_turn(uuid,uuid,text,integer,integer,bigint,jsonb)',
    'execute'
  ),
  'browser role cannot complete an AI turn directly'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.bebestat_ai_complete_turn(uuid,uuid,text,integer,integer,bigint,jsonb)',
    'execute'
  ),
  'service role can use the bounded completion RPC'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('e1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'runtime-a@example.com', '', now(), now(), now()),
  ('e1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'runtime-b@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('fe000000-0000-4000-8000-000000000001', 'Runtime family', 'Asia/Tokyo', 'e1000000-0000-4000-8000-000000000001');

insert into public.family_members (family_id, user_id, role)
values
  ('fe000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'owner'),
  ('fe000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 'parent');

insert into public.babies (id, family_id, display_name, birth_date, created_by, updated_by)
values (
  'be000000-0000-4000-8000-000000000001',
  'fe000000-0000-4000-8000-000000000001',
  'Runtime baby',
  '2026-08-01',
  'e1000000-0000-4000-8000-000000000001',
  'e1000000-0000-4000-8000-000000000001'
);

create temporary table ai_runtime_ids (label text primary key, id uuid not null) on commit drop;
grant select, insert on ai_runtime_ids to service_role;

set local role service_role;

select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent(
    'e1000000-0000-4000-8000-000000000001', 'family-beta-v1', 'ko-KR'
  )$$,
  'runtime user accepts consent'
);

insert into ai_runtime_ids
select 'general-thread', thread_id
from public.bebestat_ai_create_thread_v2(
  'e1000000-0000-4000-8000-000000000001',
  'fe000000-0000-4000-8000-000000000001',
  'GENERAL', null, 'family-beta-v1'
);

insert into ai_runtime_ids
select 'child-thread', thread_id
from public.bebestat_ai_create_thread_v2(
  'e1000000-0000-4000-8000-000000000001',
  'fe000000-0000-4000-8000-000000000001',
  'CHILD', 'be000000-0000-4000-8000-000000000001', 'family-beta-v1'
);

insert into ai_runtime_ids
select 'general-turn', turn_id
from public.bebestat_ai_create_turn(
  'e1000000-0000-4000-8000-000000000001',
  (select id from ai_runtime_ids where label = 'general-thread'),
  'ee000000-0000-4000-8000-000000000001',
  '일반 질문', 'ko-KR', 'family-beta-v1'
);

select is(
  public.bebestat_ai_prepare_general_turn(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'general-turn')
  ),
  'CONTEXT_READY',
  'GENERAL turn explicitly enters CONTEXT_READY without child facts'
);
select is(
  public.bebestat_ai_start_turn_generation(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'general-turn'),
    'mock', 'mock-safe-v1'
  ),
  'GENERATING',
  'mock generation starts only after context is ready'
);
select is(
  public.bebestat_ai_complete_turn(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'general-turn'),
    '검증 완료 mock 응답', 0, 0, 0, '[]'::jsonb
  ),
  'COMPLETED',
  'assistant message and terminal status commit atomically'
);
select is(
  (select count(*) from public.ai_messages
   where turn_id = (select id from ai_runtime_ids where label = 'general-turn')
     and role = 'ASSISTANT'),
  1::bigint,
  'a completed turn stores exactly one assistant message'
);
select is(
  public.bebestat_ai_complete_turn(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'general-turn'),
    '재호출 응답은 저장되지 않음', 0, 0, 0, '[]'::jsonb
  ),
  'COMPLETED',
  'completion retry is terminal and idempotent'
);
select is(
  (select count(*) from public.ai_messages
   where turn_id = (select id from ai_runtime_ids where label = 'general-turn')
     and role = 'ASSISTANT'),
  1::bigint,
  'completion retry cannot create a second assistant message'
);

insert into ai_runtime_ids
select 'child-turn', turn_id
from public.bebestat_ai_create_turn(
  'e1000000-0000-4000-8000-000000000001',
  (select id from ai_runtime_ids where label = 'child-thread'),
  'ee000000-0000-4000-8000-000000000002',
  '아이 기록 질문', 'ko-KR', 'family-beta-v1'
);

select lives_ok(
  $$select public.bebestat_ai_build_turn_facts(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'child-turn'),
    '{"windows":[],"metrics":[],"timeline_event_types":[],"timeline_limit":0,"guide_topics":[]}'::jsonb
  )$$,
  'CHILD turn builds one valid empty immutable fact bundle'
);
select is(
  public.bebestat_ai_start_turn_generation(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'child-turn'),
    'mock', 'mock-safe-v1'
  ),
  'GENERATING',
  'CHILD generation starts from the saved fact bundle'
);

delete from public.family_members
where family_id = 'fe000000-0000-4000-8000-000000000001'
  and user_id = 'e1000000-0000-4000-8000-000000000001';

select throws_ok(
  $$select public.bebestat_ai_complete_turn(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'child-turn'),
    '권한 철회 후 응답', 0, 0, 0, '[]'::jsonb
  )$$,
  '42501',
  'AI_TURN_ACCESS_DENIED',
  'current membership is rechecked before an answer can be committed'
);
select is(
  public.bebestat_ai_fail_turn(
    'e1000000-0000-4000-8000-000000000001',
    (select id from ai_runtime_ids where label = 'child-turn'),
    'AI_ACCESS_DENIED'
  ),
  'FAILED',
  'internal failure cleanup releases a slot even after membership revocation'
);
select is(
  (select count(*) from public.ai_messages
   where turn_id = (select id from ai_runtime_ids where label = 'child-turn')
     and role = 'ASSISTANT'),
  0::bigint,
  'failed turn stores no partial assistant text'
);

select throws_ok(
  $$select public.bebestat_ai_prepare_general_turn(
    'e1000000-0000-4000-8000-000000000002',
    (select id from ai_runtime_ids where label = 'general-turn')
  )$$,
  '42501',
  'AI_TURN_ACCESS_DENIED',
  'another parent cannot drive the owner turn state machine'
);

select * from finish();
rollback;
