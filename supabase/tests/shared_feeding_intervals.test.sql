begin;
set local search_path = extensions, public, auth;
select plan(17);

select ok(not has_function_privilege('anon', 'public.set_baby_feeding_interval(uuid,uuid,text,integer,timestamptz,uuid,boolean)', 'execute'), 'anonymous users cannot set intervals');
select ok(has_function_privilege('service_role', 'public.claim_due_feeding_notifications_v2(integer,timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.claim_due_feeding_notifications_v2(integer,timestamptz)', 'execute'), 'only the notification server can claim alerts');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('e1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'interval-owner@example.com', '', now(), now(), now()),
  ('e1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'interval-parent@example.com', '', now(), now(), now()),
  ('e1000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'interval-outsider@example.com', '', now(), now(), now());
insert into public.families (id, name, created_by)
values ('e2000000-0000-4000-8000-000000000001', 'feeding interval family', 'e1000000-0000-4000-8000-000000000001');
insert into public.family_members (family_id, user_id, role)
values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'owner'),
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 'parent');
insert into public.babies (id, family_id, display_name, birth_date, created_by, updated_by)
values
  ('e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'First baby', '2026-08-01', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'Second baby', '2026-08-01', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001');
insert into public.care_events (id, baby_id, event_type, occurred_at, created_by, updated_by, source_device_id)
values
  ('e4000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001', 'FEEDING', '2026-09-09 09:00:00+00', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000001'),
  ('e4000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000002', 'FEEDING', '2026-09-09 09:00:00+00', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000001'),
  ('e4000000-0000-4000-8000-000000000003', 'e3000000-0000-4000-8000-000000000001', 'FEEDING', '2026-09-09 13:05:00+00', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000001');
insert into public.feeding_details (event_id, method, milk_type, amount_known)
values
  ('e4000000-0000-4000-8000-000000000001', 'BOTTLE', 'FORMULA', false),
  ('e4000000-0000-4000-8000-000000000002', 'BOTTLE', 'FORMULA', false),
  ('e4000000-0000-4000-8000-000000000003', 'BOTTLE', 'EXPRESSED_BREAST_MILK', false);
insert into public.push_subscriptions (family_id, user_id, endpoint, p256dh, auth, locale, enabled_at)
values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'https://push.example/interval-one', 'key', 'auth', 'ko', '2026-09-09 00:00:00+00'),
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 'https://push.example/interval-two', 'key', 'auth', 'ja', '2026-09-09 00:00:00+00');

create function pg_temp.save_interval(kind text, minutes integer, edited_at timestamptz, edit_id uuid, initialize_only boolean default false)
returns jsonb language sql as $$
  select public.set_baby_feeding_interval('e2000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001',
    kind, minutes, edited_at, edit_id, initialize_only);
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'e1000000-0000-4000-8000-000000000001', true);
select is((pg_temp.save_interval('FORMULA', 220, '2026-09-08 09:00:00+00', 'e6000000-0000-4000-8000-000000000001') -> 'interval' ->> 'minutes')::integer, 220, 'the first parent can save a formula interval');
select set_config('request.jwt.claim.sub', 'e1000000-0000-4000-8000-000000000002', true);
select results_eq($$select baby_id, minutes from public.baby_feeding_intervals$$,
  $$values ('e3000000-0000-4000-8000-000000000001'::uuid, 220::smallint)$$, 'the other parent sees the same value only on that child');
select is((pg_temp.save_interval('FORMULA', 240, '2026-09-08 09:01:00+00', 'e6000000-0000-4000-8000-000000000002') -> 'interval' ->> 'minutes')::integer, 240, 'the other parent can edit the shared value');
select set_config('request.jwt.claim.sub', 'e1000000-0000-4000-8000-000000000001', true);
select is((pg_temp.save_interval('FORMULA', 220, '2026-09-08 09:00:00+00', 'e6000000-0000-4000-8000-000000000001') -> 'interval' ->> 'minutes')::integer, 240, 'replaying the first write after a lost response returns the newer winner');
select is((pg_temp.save_interval('FORMULA', 195, '2026-09-08 09:02:00+00', gen_random_uuid(), true) -> 'interval' ->> 'minutes')::integer, 240, 'an old device setting cannot overwrite a previously shared value');
select is((pg_temp.save_interval('BREAST_MILK', 165, '2026-09-08 09:02:00+00', gen_random_uuid(), true) -> 'interval' ->> 'minutes')::integer, 165, 'the legacy breast milk interval keeps its precision independently of formula');
select is(pg_temp.save_interval('FORMULA', 225, '2026-09-08 09:02:00+00', gen_random_uuid()) ->> 'outcome', 'INVALID', 'new values must use the current picker range and step');
select is(pg_temp.save_interval('FORMULA', 260, now() + interval '6 minutes', gen_random_uuid()) ->> 'outcome', 'INVALID', 'a far-future edit is rejected without creating a replayable clamped write');
select set_config('request.jwt.claim.sub', 'e1000000-0000-4000-8000-000000000003', true);
select is_empty($$select * from public.baby_feeding_intervals$$, 'an unrelated account cannot read the settings');
select throws_ok($$select pg_temp.save_interval('FORMULA', 260, now(), gen_random_uuid())$$, '42501', 'FAMILY_ACCESS_DENIED', 'an unrelated account cannot write the settings');

set local role service_role;
select results_eq(
  $$select baby_name, notify_at from public.claim_due_feeding_notifications_v2(25, '2026-09-09 12:00:00+00') order by endpoint$$,
  $$values ('Second baby'::text, '2026-09-09 12:00:00+00'::timestamptz), ('Second baby', '2026-09-09 12:00:00+00')$$,
  'both devices use the default formula interval for the unconfigured child'
);
select is_empty($$select * from public.claim_due_feeding_notifications_v2(25, '2026-09-09 12:59:59+00')$$, 'neither device is due before the first child reaches the configured time');
select results_eq(
  $$select baby_name, notify_at from public.claim_due_feeding_notifications_v2(25, '2026-09-09 13:00:00+00') order by endpoint$$,
  $$values ('First baby'::text, '2026-09-09 13:00:00+00'::timestamptz), ('First baby', '2026-09-09 13:00:00+00')$$,
  'both devices are due exactly four hours after the first child was fed'
);
select results_eq(
  $$select care_event_id, notify_at from public.claim_due_feeding_notifications_v2(25, '2026-09-09 15:50:00+00') order by endpoint$$,
  $$values ('e4000000-0000-4000-8000-000000000003'::uuid, '2026-09-09 15:50:00+00'::timestamptz), ('e4000000-0000-4000-8000-000000000003', '2026-09-09 15:50:00+00')$$,
  'the expressed milk feed uses the shared breast milk interval for both devices'
);
select is_empty($$select * from public.claim_due_feeding_notifications_v2(25, '2026-09-09 15:51:00+00')$$, 'claimed alerts cannot be sent twice');

select * from finish();
rollback;
