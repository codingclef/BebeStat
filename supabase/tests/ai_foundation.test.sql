begin;
set local search_path = extensions, public, auth;
select no_plan();

select has_table('public', 'ai_threads', 'AI threads table exists');
select has_table('public', 'ai_turns', 'AI turns table exists');
select has_table('public', 'ai_messages', 'AI messages table exists');
select has_table('public', 'ai_turn_facts', 'AI immutable fact table exists');
select has_table('public', 'ai_user_consents', 'per-user AI consent table exists');

select ok(has_table_privilege('authenticated', 'public.ai_threads', 'select'), 'authenticated can read only through thread RLS');
select ok(not has_table_privilege('authenticated', 'public.ai_threads', 'insert'), 'authenticated cannot insert AI threads directly');
select ok(not has_table_privilege('authenticated', 'public.ai_threads', 'update'), 'authenticated cannot mutate AI thread binding');
select ok(not has_table_privilege('authenticated', 'public.ai_turn_facts', 'select'), 'raw AI fact snapshots remain server-only');
select ok(not has_table_privilege('anon', 'public.ai_messages', 'select'), 'anonymous clients cannot read AI messages');
select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_create_thread(uuid,uuid,text,uuid,text)',
    'execute'
  ),
  'browser role cannot execute the server-only thread creation RPC'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.bebestat_ai_create_thread(uuid,uuid,text,uuid,text)',
    'execute'
  ),
  'service role can execute the bounded thread creation RPC'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ai-a@example.com', '', now(), now(), now()),
  ('b1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ai-b@example.com', '', now(), now(), now()),
  ('c1000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ai-c@example.com', '', now(), now(), now()),
  ('d1000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ai-d@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values
  ('fa000000-0000-4000-8000-000000000001', 'AI family A', 'Asia/Tokyo', 'a1000000-0000-4000-8000-000000000001'),
  ('fb000000-0000-4000-8000-000000000002', 'AI family B', 'Asia/Tokyo', 'c1000000-0000-4000-8000-000000000003');

insert into public.family_members (family_id, user_id, role)
values
  ('fa000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'owner'),
  ('fa000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'parent'),
  ('fa000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000004', 'parent'),
  ('fb000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000003', 'owner');

insert into public.babies (
  id, family_id, display_name, birth_date, created_by, updated_by
)
values
  ('ba000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-000000000001', 'A baby', '2026-08-01', 'a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001'),
  ('bb000000-0000-4000-8000-000000000002', 'fb000000-0000-4000-8000-000000000002', 'B baby', '2026-08-01', 'c1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000003');

create temporary table ai_test_ids (
  label text primary key,
  id uuid not null
) on commit drop;
grant select, insert, update on ai_test_ids to authenticated, service_role;

set local role service_role;

select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent('a1000000-0000-4000-8000-000000000001', 'family-beta-v1', 'ko-KR')$$,
  'first parent can accept the current AI consent'
);
select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent('b1000000-0000-4000-8000-000000000002', 'family-beta-v1', 'ja-JP')$$,
  'second parent has an independent AI consent'
);
select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent('c1000000-0000-4000-8000-000000000003', 'family-beta-v1', 'ko-KR')$$,
  'unrelated family owner can accept consent independently'
);

select lives_ok(
  $$insert into ai_test_ids
    select 'a-general', thread_id
    from public.bebestat_ai_create_thread(
      'a1000000-0000-4000-8000-000000000001',
      'fa000000-0000-4000-8000-000000000001',
      'GENERAL', null, 'family-beta-v1'
    )$$,
  'first parent can create a GENERAL thread after consent'
);
select lives_ok(
  $$insert into ai_test_ids
    select 'a-child', thread_id
    from public.bebestat_ai_create_thread(
      'a1000000-0000-4000-8000-000000000001',
      'fa000000-0000-4000-8000-000000000001',
      'CHILD', 'ba000000-0000-4000-8000-000000000001', 'family-beta-v1'
    )$$,
  'first parent can create a thread bound to one active baby'
);
select lives_ok(
  $$insert into ai_test_ids
    select 'b-child', thread_id
    from public.bebestat_ai_create_thread(
      'b1000000-0000-4000-8000-000000000002',
      'fa000000-0000-4000-8000-000000000001',
      'CHILD', 'ba000000-0000-4000-8000-000000000001', 'family-beta-v1'
    )$$,
  'second parent receives a separate child thread'
);
select lives_ok(
  $$insert into ai_test_ids
    select 'c-general', thread_id
    from public.bebestat_ai_create_thread(
      'c1000000-0000-4000-8000-000000000003',
      'fb000000-0000-4000-8000-000000000002',
      'GENERAL', null, 'family-beta-v1'
    )$$,
  'unrelated family receives an isolated GENERAL thread'
);

select throws_ok(
  $$select * from public.bebestat_ai_create_thread(
    'd1000000-0000-4000-8000-000000000004',
    'fa000000-0000-4000-8000-000000000001',
    'GENERAL', null, 'family-beta-v1'
  )$$,
  '42501',
  'AI_CONSENT_REQUIRED',
  'a family member without personal consent cannot create a thread'
);
select throws_ok(
  $$select * from public.bebestat_ai_create_thread(
    'a1000000-0000-4000-8000-000000000001',
    'fa000000-0000-4000-8000-000000000001',
    'CHILD', 'bb000000-0000-4000-8000-000000000002', 'family-beta-v1'
  )$$,
  '42501',
  'AI_BABY_ACCESS_DENIED',
  'a child thread cannot bind a baby from another family'
);
select throws_ok(
  $$select * from public.bebestat_ai_create_thread(
    'a1000000-0000-4000-8000-000000000001',
    'fa000000-0000-4000-8000-000000000001',
    null, null, 'family-beta-v1'
  )$$,
  '22023',
  'AI_THREAD_SCOPE_INVALID',
  'thread scope is required rather than delegated to a nullable SQL comparison'
);
select throws_ok(
  $$update public.ai_threads
    set baby_id = 'ba000000-0000-4000-8000-000000000001', scope = 'CHILD'
    where id = (select id from ai_test_ids where label = 'a-general')$$,
  '23514',
  'AI_THREAD_BINDING_IMMUTABLE',
  'service role cannot mutate an existing GENERAL thread into CHILD'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is((select count(*) from public.ai_threads), 2::bigint, 'first parent reads only their own two threads');
select is((select count(*) from public.ai_user_consents), 1::bigint, 'first parent reads only their own consent');

set local request.jwt.claims = '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.ai_threads), 1::bigint, 'same-family parent cannot read the first parent threads');

set local request.jwt.claims = '{"sub":"c1000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*) from public.ai_threads), 1::bigint, 'unrelated family reads only its own thread');

reset role;
delete from public.family_members
where family_id = 'fa000000-0000-4000-8000-000000000001'
  and user_id = 'b1000000-0000-4000-8000-000000000002';

set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.ai_threads), 0::bigint, 'removing family membership immediately revokes thread reads');

reset role;
set local role service_role;
select throws_ok(
  $$select * from public.bebestat_ai_thread_context(
    'b1000000-0000-4000-8000-000000000002',
    (select id from ai_test_ids where label = 'b-child')
  )$$,
  '42501',
  'AI_THREAD_ACCESS_DENIED',
  'server request context also rechecks current membership'
);

reset role;
insert into public.family_members (family_id, user_id, role)
values ('fa000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'parent');

set local role service_role;
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-child'),
    null,
    'client turn ID 없는 질문',
    'ko-KR',
    'family-beta-v1'
  )$$,
  '22023',
  'AI_CLIENT_TURN_ID_INVALID',
  'a client turn ID is required for idempotency'
);
select lives_ok(
  $$insert into ai_test_ids
    select 'a-turn', turn_id
    from public.bebestat_ai_create_turn(
      'a1000000-0000-4000-8000-000000000001',
      (select id from ai_test_ids where label = 'a-child'),
      'ca000000-0000-4000-8000-000000000001',
      '최근 24시간 수유 기록을 알려줘',
      'ko-KR',
      'family-beta-v1'
    )$$,
  'turn creation stores one RECEIVED turn and user message atomically'
);
select is(
  (select count(*) from public.ai_messages where turn_id = (select id from ai_test_ids where label = 'a-turn')),
  1::bigint,
  'new turn has exactly one user message'
);
select results_eq(
  $$select created from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-child'),
    'ca000000-0000-4000-8000-000000000001',
    '다른 문장으로 재전송되어도 기존 turn을 반환',
    'ko-KR',
    'family-beta-v1'
  )$$,
  array[false],
  'same client turn ID is idempotent and does not create a second provider request'
);
select is(
  (select count(*) from public.ai_turns where thread_id = (select id from ai_test_ids where label = 'a-child')),
  1::bigint,
  'idempotent retry leaves one turn row'
);
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-child'),
    'ca000000-0000-4000-8000-000000000002',
    '동시에 두 번째 turn',
    'ko-KR',
    'family-beta-v1'
  )$$,
  '55P03',
  'AI_TURN_IN_PROGRESS',
  'a thread cannot have two active turns'
);
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-general'),
    'ca000000-0000-4000-8000-000000000005',
    '다른 대화에서 동시에 질문',
    'ko-KR',
    'family-beta-v1'
  )$$,
  '55P03',
  'AI_USER_TURN_IN_PROGRESS',
  'one user cannot create concurrent turns across different threads'
);
select lives_ok(
  $$insert into ai_test_ids
    select 'b-turn', turn_id
    from public.bebestat_ai_create_turn(
      'b1000000-0000-4000-8000-000000000002',
      (select id from ai_test_ids where label = 'b-child'),
      'cb000000-0000-4000-8000-000000000001',
      '두 번째 부모의 동시 질문',
      'ja-JP',
      'family-beta-v1'
    )$$,
  'a second parent can hold the second active family turn'
);
select lives_ok(
  $$select * from public.bebestat_ai_upsert_consent(
    'd1000000-0000-4000-8000-000000000004',
    'family-beta-v1',
    'ko-KR'
  )$$,
  'third family member can accept consent independently'
);
select lives_ok(
  $$insert into ai_test_ids
    select 'd-general', thread_id
    from public.bebestat_ai_create_thread(
      'd1000000-0000-4000-8000-000000000004',
      'fa000000-0000-4000-8000-000000000001',
      'GENERAL', null, 'family-beta-v1'
    )$$,
  'third family member can create an isolated thread'
);
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'd1000000-0000-4000-8000-000000000004',
    (select id from ai_test_ids where label = 'd-general'),
    'cd000000-0000-4000-8000-000000000001',
    '가족 동시 실행 상한을 넘는 질문',
    'ko-KR',
    'family-beta-v1'
  )$$,
  '54000',
  'AI_FAMILY_TURN_LIMIT',
  'a family cannot hold more than two active turns'
);
select lives_ok(
  $$update public.ai_turns set status = 'CANCELLED'
    where id = (select id from ai_test_ids where label = 'b-turn')$$,
  'a cancelled second-parent turn releases an active family slot'
);
select throws_ok(
  $$update public.ai_turns set status = 'COMPLETED'
    where id = (select id from ai_test_ids where label = 'a-turn')$$,
  '23514',
  'AI_TURN_INVALID_TRANSITION',
  'turn cannot skip context and generation states'
);
select lives_ok(
  $$update public.ai_turns set status = 'CONTEXT_READY'
    where id = (select id from ai_test_ids where label = 'a-turn')$$,
  'RECEIVED can advance to CONTEXT_READY'
);
select lives_ok(
  $$update public.ai_turns set status = 'GENERATING', provider_key = 'mock', model_key = 'mock-safe'
    where id = (select id from ai_test_ids where label = 'a-turn')$$,
  'CONTEXT_READY can advance to GENERATING'
);
select lives_ok(
  $$update public.ai_turns set status = 'COMPLETED', input_tokens = 10, output_tokens = 10
    where id = (select id from ai_test_ids where label = 'a-turn')$$,
  'GENERATING can advance to COMPLETED'
);
select throws_ok(
  $$insert into public.ai_turns (
      thread_id, client_turn_id, status, as_of, locale
    ) values (
      (select id from ai_test_ids where label = 'a-general'),
      'ca000000-0000-4000-8000-000000000007',
      'COMPLETED', clock_timestamp(), 'ko-KR'
  )$$,
  '23514',
  'new row for relation "ai_turns" violates check constraint "ai_turns_status_completion_check"',
  'a terminal turn cannot be inserted without a completion timestamp'
);
insert into public.ai_turns (
  thread_id, client_turn_id, status, as_of, locale, completed_at
)
select
  (select id from ai_test_ids where label = 'a-general'),
  gen_random_uuid(),
  'COMPLETED',
  clock_timestamp(),
  'ko-KR',
  clock_timestamp()
from generate_series(1, 14);
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-general'),
    'ca000000-0000-4000-8000-000000000006',
    '사용자 일일 상한 이후 질문',
    'ko-KR',
    'family-beta-v1'
  )$$,
  '54000',
  'AI_USER_DAILY_LIMIT',
  'a user cannot exceed 15 turns in the family local day'
);
insert into public.ai_turns (
  thread_id, client_turn_id, status, as_of, locale, completed_at
)
select
  (select id from ai_test_ids where label = 'd-general'),
  gen_random_uuid(),
  'COMPLETED',
  clock_timestamp(),
  'ko-KR',
  clock_timestamp()
from generate_series(1, 9);
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'd1000000-0000-4000-8000-000000000004',
    (select id from ai_test_ids where label = 'd-general'),
    'cd000000-0000-4000-8000-000000000002',
    '가족 일일 상한 이후 질문',
    'ko-KR',
    'family-beta-v1'
  )$$,
  '54000',
  'AI_FAMILY_DAILY_LIMIT',
  'a family cannot exceed 25 turns in its local day'
);
select throws_ok(
  $$update public.ai_turns set output_tokens = 11
    where id = (select id from ai_test_ids where label = 'a-turn')$$,
  '23514',
  'AI_TURN_TERMINAL',
  'completed turn metadata cannot be changed later'
);
select throws_ok(
  $$update public.ai_messages set content = 'mutated'
    where turn_id = (select id from ai_test_ids where label = 'a-turn')$$,
  '23514',
  'AI_SNAPSHOT_IMMUTABLE',
  'stored message content is immutable'
);
select lives_ok(
  $$insert into public.ai_turn_facts (turn_id, schema_version, as_of, facts_json)
    select id, 1, as_of, '{"recorded_count":1}'::jsonb
    from public.ai_turns where id = (select id from ai_test_ids where label = 'a-turn')$$,
  'server can store one immutable fact snapshot for a turn'
);
select throws_ok(
  $$update public.ai_turn_facts set facts_json = '{"recorded_count":2}'::jsonb
    where turn_id = (select id from ai_test_ids where label = 'a-turn')$$,
  '23514',
  'AI_SNAPSHOT_IMMUTABLE',
  'turn fact snapshot cannot be rewritten'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(
  (select count(*) from public.ai_messages where turn_id = (select id from ai_test_ids where label = 'a-turn')),
  0::bigint,
  'second parent cannot read the first parent messages'
);
select is(
  (select count(*) from public.ai_turns where id = (select id from ai_test_ids where label = 'a-turn')),
  0::bigint,
  'second parent cannot read the first parent turns'
);

reset role;
set local role service_role;
update public.ai_threads set archived_at = clock_timestamp()
where id = (select id from ai_test_ids where label = 'a-general');
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-general'),
    'ca000000-0000-4000-8000-000000000003',
    '보관된 대화에 질문', 'ko-KR', 'family-beta-v1'
  )$$,
  '55000',
  'AI_THREAD_ARCHIVED',
  'archived thread is read-only'
);

select ok(
  public.bebestat_ai_revoke_consent(
    'a1000000-0000-4000-8000-000000000001',
    'family-beta-v1'
  ),
  'user can revoke the active consent through the server workflow'
);
select throws_ok(
  $$select * from public.bebestat_ai_create_turn(
    'a1000000-0000-4000-8000-000000000001',
    (select id from ai_test_ids where label = 'a-child'),
    'ca000000-0000-4000-8000-000000000004',
    '동의 철회 후 질문', 'ko-KR', 'family-beta-v1'
  )$$,
  '42501',
  'AI_CONSENT_REQUIRED',
  'revoked consent blocks new turns for that user'
);

insert into public.ai_turns (
  id, thread_id, client_turn_id, status, as_of, locale,
  created_at, completed_at, expires_at
)
values (
  'ce000000-0000-4000-8000-000000000001',
  (select id from ai_test_ids where label = 'c-general'),
  'cf000000-0000-4000-8000-000000000001',
  'COMPLETED',
  clock_timestamp() - interval '91 days',
  'ko-KR',
  clock_timestamp() - interval '91 days',
  clock_timestamp() - interval '91 days' + interval '1 second',
  clock_timestamp() - interval '1 day'
);
insert into public.ai_messages (
  thread_id, turn_id, role, content, created_at, expires_at
)
values (
  (select id from ai_test_ids where label = 'c-general'),
  'ce000000-0000-4000-8000-000000000001',
  'USER', 'expired', clock_timestamp() - interval '91 days', clock_timestamp() - interval '1 day'
);
insert into public.ai_turn_facts (
  turn_id, schema_version, as_of, facts_json, created_at, expires_at
)
select
  id,
  1,
  as_of,
  '{}'::jsonb,
  clock_timestamp() - interval '91 days',
  clock_timestamp() - interval '1 day'
from public.ai_turns
where id = 'ce000000-0000-4000-8000-000000000001';

select is(public.bebestat_ai_cleanup_expired(1), 1, 'bounded cleanup deletes one expired turn');
select is(
  (select count(*) from public.ai_messages where turn_id = 'ce000000-0000-4000-8000-000000000001'),
  0::bigint,
  'expired turn cleanup cascades to messages'
);
select is(
  (select count(*) from public.ai_turn_facts where turn_id = 'ce000000-0000-4000-8000-000000000001'),
  0::bigint,
  'expired turn cleanup cascades to fact snapshots'
);

select * from finish();
rollback;
