begin;
set local search_path = extensions, public, auth;
select plan(17);

select ok(
  has_function_privilege('anon', 'public.bebestat_health()', 'execute'),
  'anonymous clients can run the side-effect-free health probe'
);
select ok(
  has_function_privilege('authenticated', 'public.bebestat_health()', 'execute'),
  'authenticated clients can run the side-effect-free health probe'
);
set local role anon;
select results_eq(
  $$select public.bebestat_health()$$,
  array[true],
  'the public health probe returns true without reading application data'
);
reset role;

select ok(
  not has_function_privilege('anon', 'public.bebestat_member_for_email(text)', 'execute'),
  'anonymous clients cannot call the server-only member lookup'
);
select ok(
  not has_function_privilege('authenticated', 'public.bebestat_member_for_email(text)', 'execute'),
  'authenticated clients cannot enumerate membership by email'
);
select ok(
  has_function_privilege('service_role', 'public.bebestat_member_for_email(text)', 'execute'),
  'the server service role can perform the member lookup'
);

select ok(not has_table_privilege('anon', 'public.measurement_details', 'truncate'), 'anon cannot truncate measurements');
select ok(not has_table_privilege('authenticated', 'public.measurement_details', 'truncate'), 'authenticated cannot truncate measurements');
select ok(not has_table_privilege('anon', 'public.health_observation_items', 'trigger'), 'anon cannot create observation triggers');
select ok(not has_table_privilege('authenticated', 'public.health_observation_items', 'trigger'), 'authenticated cannot create observation triggers');
select ok(not has_table_privilege('anon', 'public.record_revision_history', 'references'), 'anon cannot reference revision history');
select ok(not has_table_privilege('authenticated', 'public.record_revision_history', 'references'), 'authenticated cannot reference revision history');
select ok(has_table_privilege('authenticated', 'public.measurement_details', 'select'), 'authenticated retains measurement read access');
select ok(has_table_privilege('authenticated', 'public.health_observation_items', 'select'), 'authenticated retains observation read access');
select ok(has_table_privilege('authenticated', 'public.record_revision_history', 'select'), 'authenticated retains revision history read access');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'accepted-parent@example.com', '', now(), now(), now());

insert into public.families (id, name, timezone, created_by)
values ('55555555-5555-4555-8555-555555555555', 'relogin test', 'Asia/Tokyo', '44444444-4444-4444-8444-444444444444');
insert into public.family_members (family_id, user_id, role)
values ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444', 'parent');

set local role service_role;
select results_eq(
  $$select member_role from public.bebestat_member_for_email(' Accepted-Parent@Example.com ')$$,
  array['parent'::text],
  'accepted parent is recognized after the one-time invite is consumed'
);
select is_empty(
  $$select member_role from public.bebestat_member_for_email('unrelated@example.com')$$,
  'unrelated email is not authorized'
);

select * from finish();
rollback;
