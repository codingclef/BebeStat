begin;
set local search_path = extensions, public, auth;
select plan(8);
create temporary table tap_results (result text) on commit drop;
grant insert, select on tap_results to authenticated;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sex-a@example.com', '', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sex-b@example.com', '', now(), now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","app_metadata":{"bebestat_onboarding":"OWNER"}}';
select public.create_family_with_owner('A 가족', 'Asia/Tokyo');

insert into tap_results select is(
  (select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '태하', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', 'MALE', 'version', 1,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '10 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000001',
    'archivedAt', null
  ), null) ->> 'sex'),
  'MALE',
  'sync_baby stores MALE on insert'
);

insert into tap_results select is(
  (select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '태하2', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'version', 2,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '8 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000002',
    'archivedAt', null
  ), 1) ->> 'sex'),
  'MALE',
  'older client omitting sex key preserves existing sex'
);

insert into tap_results select is(
  (select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '태하2', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', 'FEMALE', 'version', 3,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '6 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000003',
    'archivedAt', null
  ), 2) ->> 'sex'),
  'FEMALE',
  'sync_baby updates sex to FEMALE'
);

insert into tap_results select is(
  (select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '태하2', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', null, 'version', 4,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '4 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000004',
    'archivedAt', null
  ), 3) ->> 'sex'),
  null,
  'explicit null sex clears stored sex'
);

insert into tap_results select is(
  (select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '태하2', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', null, 'version', 4,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '4 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000004',
    'archivedAt', null
  ), 3) ->> '_syncOutcome'),
  'DUPLICATE',
  'replaying the same editId returns DUPLICATE'
);

insert into tap_results select is(
  (select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '오래된수정', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', 'MALE', 'version', 2,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '9 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000005',
    'archivedAt', null
  ), 1) ->> '_syncOutcome'),
  'STALE_IGNORED',
  'older edit timestamp returns STALE_IGNORED without overwriting'
);

insert into tap_results select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '태하2', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', 'OTHER', 'version', 5,
    'createdAt', now() - interval '10 seconds', 'updatedAt', now() - interval '2 seconds',
    'deviceId', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'editId', 'eeeeeeee-eeee-4eee-8eee-000000000006',
    'archivedAt', null
  ), 4)$$,
  '23514',
  'BABY_SEX_INVALID',
  'invalid sex value is rejected'
);

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","app_metadata":{"bebestat_onboarding":"OWNER"}}';
select public.create_family_with_owner('B 가족', 'Asia/Tokyo');

insert into tap_results select throws_ok(
  $$select public.sync_baby(jsonb_build_object(
    'id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'scopeId', (select family_id from public.family_members limit 1),
    'displayName', '침입', 'birthDate', '2026-08-21', 'birthTime', null,
    'birthTimezone', 'Asia/Tokyo', 'sex', 'MALE', 'version', 5,
    'createdAt', now(), 'updatedAt', now(),
    'deviceId', gen_random_uuid(), 'editId', gen_random_uuid(), 'archivedAt', null
  ), null)$$,
  '42501',
  'FAMILY_ACCESS_DENIED',
  'unrelated family cannot overwrite another family baby sex'
);

reset role;
select result from tap_results;
select * from finish();
rollback;
