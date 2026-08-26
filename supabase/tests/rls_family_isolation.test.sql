begin;
select plan(10);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parent-a@example.com', '', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parent-b@example.com', '', now(), now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select results_eq(
  $$select member_role from public.create_family_with_owner('A 가족', 'Asia/Tokyo')$$,
  array['owner'::text],
  'first authenticated user becomes owner'
);

select is((select count(*) from public.families), 1::bigint, 'owner can read own family');
select is((select count(*) from public.family_members), 1::bigint, 'owner can read own membership');

select lives_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '하루', 'birthDate', '2026-08-01', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'version', 1, 'createdAt', now(), 'archivedAt', null
  ), null)$$,
  'member can create a baby through sync RPC'
);

select is((select count(*) from public.babies), 1::bigint, 'member can read own baby');

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is((select count(*) from public.families), 0::bigint, 'unrelated user cannot read family');
select is((select count(*) from public.babies), 0::bigint, 'unrelated user cannot read baby');
select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'scopeId', (select family_id from public.family_members where user_id = '11111111-1111-4111-8111-111111111111'),
    'displayName', '침입', 'birthDate', '2026-08-01', 'birthTimezone', 'Asia/Tokyo', 'version', 1
  ), null)$$,
  '42501',
  'FAMILY_ACCESS_DENIED',
  'unrelated user cannot sync into another family'
);

select results_eq(
  $$select member_role from public.create_family_with_owner('B 가족', 'Asia/Tokyo')$$,
  array['owner'::text],
  'second user can create an isolated family'
);

select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members where user_id = '22222222-2222-4222-8222-222222222222'),
    'displayName', '충돌 시도', 'birthDate', '2026-08-01', 'birthTimezone', 'Asia/Tokyo', 'version', 1
  ), null)$$,
  '42501',
  'FAMILY_ACCESS_DENIED',
  'an existing UUID from another family cannot be reused'
);

select * from finish();
rollback;
