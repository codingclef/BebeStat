begin;
set local search_path = extensions, public, auth;
select plan(16);
create temporary table tap_results (result text) on commit drop;
grant insert, select on tap_results to authenticated;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parent-a@example.com', '', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parent-b@example.com', '', now(), now(), now()),
  ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'invited-parent@example.com', '', now(), now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","app_metadata":{"haruwa_onboarding":"OWNER"}}';
insert into tap_results select throws_ok(
  $$select public.create_family_with_owner('A 가족', 'Asia/Tokyo')$$,
  '42501',
  'OWNER_ONBOARDING_REQUIRED',
  'a retired claim does not authorize a new family'
);
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","app_metadata":{"bebestat_onboarding":"OWNER"}}';

insert into tap_results select results_eq(
  $$select member_role from public.create_family_with_owner('A 가족', 'Asia/Tokyo')$$,
  array['owner'::text],
  'first authenticated user becomes owner'
);

insert into tap_results select is((select count(*) from public.families), 1::bigint, 'owner can read own family');
insert into tap_results select is((select count(*) from public.family_members), 1::bigint, 'owner can read own membership');

insert into tap_results select lives_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '하루', 'birthDate', '2026-08-01', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'version', 1, 'createdAt', now(), 'updatedAt', clock_timestamp(),
    'deviceId', gen_random_uuid(), 'editId', gen_random_uuid(), 'archivedAt', null
  ), null)$$,
  'member can create a baby through sync RPC'
);

insert into tap_results select lives_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '아기 2', 'birthDate', '2026-08-02', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'version', 1, 'createdAt', now(), 'updatedAt', clock_timestamp(),
    'deviceId', gen_random_uuid(), 'editId', gen_random_uuid(), 'archivedAt', null
  ), null)$$,
  'member can create a second baby'
);

insert into tap_results select is((select count(*) from public.babies), 2::bigint, 'member can read own babies');

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","app_metadata":{"bebestat_onboarding":"OWNER"}}';

insert into tap_results select is((select count(*) from public.families), 0::bigint, 'unrelated user cannot read family');
insert into tap_results select is((select count(*) from public.babies), 0::bigint, 'unrelated user cannot read baby');
insert into tap_results select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'scopeId', (select family_id from public.family_members where user_id = '11111111-1111-4111-8111-111111111111'),
    'displayName', '침입', 'birthDate', '2026-08-01', 'birthTimezone', 'Asia/Tokyo', 'version', 1
  ), null)$$,
  '42501',
  'FAMILY_ACCESS_DENIED',
  'unrelated user cannot sync into another family'
);

insert into tap_results select results_eq(
  $$select member_role from public.create_family_with_owner('B 가족', 'Asia/Tokyo')$$,
  array['owner'::text],
  'second user can create an isolated family'
);

insert into tap_results select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members where user_id = '22222222-2222-4222-8222-222222222222'),
    'displayName', '충돌 시도', 'birthDate', '2026-08-01', 'birthTimezone', 'Asia/Tokyo', 'version', 1
  ), null)$$,
  '42501',
  'FAMILY_ACCESS_DENIED',
  'an existing UUID from another family cannot be reused'
);

reset role;
insert into public.family_invites (family_id, invited_email_hmac, code_hash, expires_at, created_by)
select family_id, repeat('a', 64), repeat('b', 64), now() + interval '1 hour', '11111111-1111-4111-8111-111111111111'
from public.family_members
where user_id = '11111111-1111-4111-8111-111111111111';

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","app_metadata":{"bebestat_onboarding":"INVITED_PARENT"}}';

insert into tap_results select results_eq(
  $$select member_role from public.accept_family_invite(repeat('a', 64), repeat('b', 64))$$,
  array['parent'::text],
  'invited parent can accept a matching active invite'
);

insert into tap_results select is((select count(*) from public.family_members), 2::bigint, 'accepted parent joins the owner family');

insert into tap_results select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '하루', 'birthDate', '2026-08-01', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'version', 2, 'createdAt', now(), 'updatedAt', clock_timestamp() + interval '1 second',
    'deviceId', gen_random_uuid(), 'editId', gen_random_uuid(), 'archivedAt', clock_timestamp()
  ), 1)$$,
  '42501',
  'OWNER_REQUIRED',
  'parent cannot archive a baby'
);

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","app_metadata":{"bebestat_onboarding":"OWNER"}}';

insert into tap_results select lives_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '하루', 'birthDate', '2026-08-01', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'version', 2, 'createdAt', now(), 'updatedAt', clock_timestamp() + interval '2 seconds',
    'deviceId', gen_random_uuid(), 'editId', gen_random_uuid(), 'archivedAt', clock_timestamp()
  ), 1)$$,
  'owner can archive a baby while another active baby remains'
);

insert into tap_results select * from finish();
select * from tap_results;
rollback;
