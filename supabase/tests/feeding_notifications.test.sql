begin;
set local search_path = extensions, public, auth;
select plan(10);

select ok(not has_table_privilege('anon', 'public.push_subscriptions', 'select'), 'anonymous clients cannot read push endpoints');
select ok(not has_table_privilege('authenticated', 'public.push_subscriptions', 'select'), 'authenticated clients cannot read push endpoints');
select ok(has_function_privilege('service_role', 'public.claim_due_feeding_notifications(integer,timestamp with time zone)', 'execute'), 'only the server can claim alerts');
select ok(has_table_privilege('service_role', 'public.push_subscriptions', 'insert'), 'the server can register push subscriptions');
select ok(has_table_privilege('service_role', 'public.feeding_notification_deliveries', 'update'), 'the server can record push outcomes');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'push@example.com', '', now(), now(), now());
insert into public.families (id, name, timezone, created_by)
values ('b1000000-0000-4000-8000-000000000002', 'push family', 'Asia/Tokyo', 'b1000000-0000-4000-8000-000000000001');
insert into public.family_members (family_id, user_id, role)
values ('b1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'owner');
insert into public.babies (id, family_id, display_name, birth_date, created_by, updated_by)
values
  ('b1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000002', '분유 아기', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000002', '직수 아기', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000005', 'b1000000-0000-4000-8000-000000000002', '진행 중', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000002', '오래된 기록', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000007', 'b1000000-0000-4000-8000-000000000002', '늦게 종료', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000008', 'b1000000-0000-4000-8000-000000000002', '유축 모유 아기', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000009', 'b1000000-0000-4000-8000-000000000002', '새 수유 기록', '2026-08-01', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001');
insert into public.care_events (id, baby_id, event_type, occurred_at, ended_at, created_by, updated_by, source_device_id)
values
  ('b2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000003', 'FEEDING', '2026-09-09 08:30:00+00', null, 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000004', 'FEEDING', '2026-09-09 09:00:00+00', '2026-09-09 09:15:00+00', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000005', 'FEEDING', '2026-09-09 09:00:00+00', null, 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000006', 'FEEDING', '2026-09-09 06:00:00+00', null, 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000005', 'b1000000-0000-4000-8000-000000000007', 'FEEDING', '2026-09-09 09:00:00+00', '2026-09-09 12:05:00+00', 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000008', 'FEEDING', '2026-09-09 09:00:00+00', null, 'b1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001');

-- A newer classified feed replaces its old candidate. A newer event without a detail does not.
insert into public.care_events (id, baby_id, event_type, occurred_at, created_by, updated_by, source_device_id)
select fixture.id::uuid, fixture.baby_id::uuid, event.event_type, fixture.occurred_at::timestamptz,
       event.created_by, event.updated_by, event.source_device_id
from public.care_events event
cross join (values
  ('b2000000-0000-4000-8000-000000000007', 'b1000000-0000-4000-8000-000000000009', '2026-09-09 08:30:00+00'),
  ('b2000000-0000-4000-8000-000000000008', 'b1000000-0000-4000-8000-000000000009', '2026-09-09 11:00:00+00'),
  ('b2000000-0000-4000-8000-000000000009', 'b1000000-0000-4000-8000-000000000003', '2026-09-09 11:30:00+00'),
  ('b2000000-0000-4000-8000-000000000000', 'b1000000-0000-4000-8000-000000000003', '2026-09-09 08:30:00+00')
) as fixture(id, baby_id, occurred_at)
where event.id = 'b2000000-0000-4000-8000-000000000001';

insert into public.feeding_details (event_id, method, milk_type, amount_known)
values
  ('b2000000-0000-4000-8000-000000000001', 'BOTTLE', 'FORMULA', false),
  ('b2000000-0000-4000-8000-000000000002', 'BREAST', null, false),
  ('b2000000-0000-4000-8000-000000000003', 'BREAST', null, false),
  ('b2000000-0000-4000-8000-000000000004', 'BOTTLE', 'EXPRESSED_BREAST_MILK', false),
  ('b2000000-0000-4000-8000-000000000005', 'BREAST', null, false),
  ('b2000000-0000-4000-8000-000000000006', 'BOTTLE', 'EXPRESSED_BREAST_MILK', false),
  ('b2000000-0000-4000-8000-000000000007', 'BOTTLE', 'FORMULA', false),
  ('b2000000-0000-4000-8000-000000000008', 'BOTTLE', 'FORMULA', false),
  ('b2000000-0000-4000-8000-000000000000', 'BOTTLE', 'EXPRESSED_BREAST_MILK', false);
insert into public.push_subscriptions (id, family_id, user_id, endpoint, p256dh, auth, locale, enabled_at)
values ('b4000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'https://push.example/one', 'key', 'auth', 'ko', '2026-09-09 00:00:00+00');

set local role service_role;
select is_empty(
  $$select * from public.claim_due_feeding_notifications(25, '2026-09-09 11:59:59+00')$$,
  'no feeding alert is claimed before its due time'
);
select results_eq(
  $$select baby_name, notify_at from public.claim_due_feeding_notifications(25, '2026-09-09 12:00:00+00') order by baby_id$$,
  $$values ('분유 아기'::text, '2026-09-09 12:00:00+00'::timestamptz),
           ('직수 아기', '2026-09-09 12:00:00+00'::timestamptz),
           ('유축 모유 아기', '2026-09-09 12:00:00+00'::timestamptz)$$,
  'only the latest classified feeding per baby is claimed at its exact due time'
);
select is_empty(
  $$select * from public.claim_due_feeding_notifications(25, '2026-09-09 12:10:00+00')$$,
  'the same care event is never claimed twice for one device'
);
select is((select count(*)::integer from public.feeding_notification_deliveries), 3, 'active, overdue-running, and stale feedings create no delivery rows');

insert into public.push_subscriptions (id, family_id, user_id, endpoint, p256dh, auth, locale, enabled_at, disabled_at)
values ('b4000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'https://push.example/old', 'key', 'auth', 'ko', '2026-08-01', '2026-08-20');
do $$ begin perform * from public.cleanup_feeding_notification_data(500, '2026-09-09 12:00:00+00'); end $$;
select is((select count(*)::integer from public.push_subscriptions where id = 'b4000000-0000-4000-8000-000000000002'), 0, 'inactive subscriptions are deleted after 14 days');

select * from finish();
rollback;
