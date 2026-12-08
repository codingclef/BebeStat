begin;
set local search_path = extensions, public, auth;
select no_plan();

select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_delete_user_data(uuid)',
    'execute'
  ),
  'browser role cannot delete all AI user data directly'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_set_thread_title(uuid,uuid,text)',
    'execute'
  ),
  'browser role cannot rename AI threads directly'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_set_thread_archived(uuid,uuid,boolean)',
    'execute'
  ),
  'browser role cannot archive AI threads directly'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.bebestat_ai_delete_thread(uuid,uuid)',
    'execute'
  ),
  'browser role cannot delete AI threads directly'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.bebestat_ai_delete_thread(uuid,uuid)',
    'execute'
  ),
  'service role can execute the guarded delete workflow'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('91000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'thread-a@example.com', '', now(), now(), now()),
  ('92000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'thread-b@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('93000000-0000-4000-8000-000000000003', 'Thread management family', 'Asia/Tokyo', '91000000-0000-4000-8000-000000000001');

insert into public.family_members (family_id, user_id, role)
values
  ('93000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000001', 'owner'),
  ('93000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000002', 'parent');

set local role service_role;
select * from public.bebestat_ai_upsert_consent(
  '91000000-0000-4000-8000-000000000001', 'family-beta-v1', 'ko-KR'
);

create temporary table ai_thread_management_ids (thread_id uuid, turn_id uuid) on commit drop;
grant select, insert, update on ai_thread_management_ids to service_role;

insert into ai_thread_management_ids (thread_id)
select thread_id from public.bebestat_ai_create_thread_v2(
  '91000000-0000-4000-8000-000000000001',
  '93000000-0000-4000-8000-000000000003',
  'GENERAL', null, 'family-beta-v1'
);

select is(
  public.bebestat_ai_set_thread_title(
    '91000000-0000-4000-8000-000000000001',
    (select thread_id from ai_thread_management_ids),
    '  밤중 수유 질문  '
  ),
  '밤중 수유 질문',
  'thread owner can set a trimmed title'
);
select is(
  (select title from public.ai_threads where id = (select thread_id from ai_thread_management_ids)),
  '밤중 수유 질문',
  'the custom title is stored on the thread'
);
select throws_ok(
  $$select public.bebestat_ai_set_thread_title(
    '92000000-0000-4000-8000-000000000002',
    (select thread_id from ai_thread_management_ids),
    '다른 부모의 제목'
  )$$,
  '42501',
  'AI_THREAD_ACCESS_DENIED',
  'another parent cannot rename the first parent thread'
);
select throws_ok(
  $$select public.bebestat_ai_set_thread_title(
    '91000000-0000-4000-8000-000000000001',
    (select thread_id from ai_thread_management_ids),
    repeat('a', 41)
  )$$,
  '22023',
  'AI_THREAD_TITLE_INVALID',
  'titles longer than 40 characters are rejected'
);

select throws_ok(
  $$select public.bebestat_ai_set_thread_archived(
    '92000000-0000-4000-8000-000000000002',
    (select thread_id from ai_thread_management_ids),
    true
  )$$,
  '42501',
  'AI_THREAD_ACCESS_DENIED',
  'another parent cannot archive the first parent thread'
);

select isnt(
  public.bebestat_ai_set_thread_archived(
    '91000000-0000-4000-8000-000000000001',
    (select thread_id from ai_thread_management_ids),
    true
  ),
  null::timestamptz,
  'thread owner can archive their thread'
);
select is(
  public.bebestat_ai_set_thread_archived(
    '91000000-0000-4000-8000-000000000001',
    (select thread_id from ai_thread_management_ids),
    false
  ),
  null::timestamptz,
  'thread owner can restore their thread'
);

update ai_thread_management_ids
set turn_id = created.turn_id
from public.bebestat_ai_create_turn(
  '91000000-0000-4000-8000-000000000001',
  (select thread_id from ai_thread_management_ids),
  '94000000-0000-4000-8000-000000000004',
  '관리 중인 대화', 'ko-KR', 'family-beta-v1'
) created;

select throws_ok(
  $$select public.bebestat_ai_delete_thread(
    '91000000-0000-4000-8000-000000000001',
    (select thread_id from ai_thread_management_ids)
  )$$,
  '55P03',
  'AI_TURN_IN_PROGRESS',
  'an active turn blocks thread deletion'
);

select is(
  public.bebestat_ai_cancel_turn(
    '91000000-0000-4000-8000-000000000001',
    (select turn_id from ai_thread_management_ids)
  ),
  'CANCELLED',
  'active turn can be cancelled before deletion'
);
select ok(
  public.bebestat_ai_delete_thread(
    '91000000-0000-4000-8000-000000000001',
    (select thread_id from ai_thread_management_ids)
  ),
  'thread owner can delete their thread'
);
select is(
  (select count(*) from public.ai_messages
   where turn_id = (select turn_id from ai_thread_management_ids)),
  0::bigint,
  'thread deletion cascades to its messages'
);

select * from public.bebestat_ai_upsert_consent(
  '92000000-0000-4000-8000-000000000002', 'family-beta-v1', 'ko-KR'
);

create temporary table ai_user_delete_ids (
  label text primary key,
  thread_id uuid not null,
  turn_id uuid
) on commit drop;
grant select, insert, update on ai_user_delete_ids to service_role;

insert into ai_user_delete_ids (label, thread_id)
select 'first-parent', thread_id from public.bebestat_ai_create_thread_v2(
  '91000000-0000-4000-8000-000000000001',
  '93000000-0000-4000-8000-000000000003',
  'GENERAL', null, 'family-beta-v1'
);
insert into ai_user_delete_ids (label, thread_id)
select 'second-parent', thread_id from public.bebestat_ai_create_thread_v2(
  '92000000-0000-4000-8000-000000000002',
  '93000000-0000-4000-8000-000000000003',
  'GENERAL', null, 'family-beta-v1'
);
update ai_user_delete_ids
set turn_id = created.turn_id
from public.bebestat_ai_create_turn(
  '91000000-0000-4000-8000-000000000001',
  (select thread_id from ai_user_delete_ids where label = 'first-parent'),
  '95000000-0000-4000-8000-000000000005',
  '삭제할 대화', 'ko-KR', 'family-beta-v1'
) created
where label = 'first-parent';

select is(
  public.bebestat_ai_delete_user_data('91000000-0000-4000-8000-000000000001'),
  1::bigint,
  'user-wide deletion removes every thread owned by that user'
);
select is(
  (select count(*) from public.ai_turns
   where id = (select turn_id from ai_user_delete_ids where label = 'first-parent')),
  0::bigint,
  'user-wide deletion cascades through active turns and messages'
);
select is(
  (select count(*) from public.ai_threads
   where id = (select thread_id from ai_user_delete_ids where label = 'second-parent')),
  1::bigint,
  'user-wide deletion does not remove another parent conversation'
);
select is(
  (select count(*) from public.ai_user_consents
   where user_id = '91000000-0000-4000-8000-000000000001'),
  1::bigint,
  'deleting conversations does not withdraw AI consent'
);

select * from finish();
rollback;
