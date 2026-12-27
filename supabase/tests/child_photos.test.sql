begin;
set local search_path = extensions, public, auth;
select plan(22);

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photo-regression@example.com', now()),
  ('10000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photo-parent@example.com', now()),
  ('10000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000000',
   'authenticated', 'authenticated', 'photo-outsider@example.com', now());
insert into public.families (id, created_by)
values ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001');
insert into public.family_members (family_id, user_id, role)
values
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000006', 'parent');
insert into public.babies (id, family_id, display_name, birth_date, created_by, updated_by)
values ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'Fixture',
        '2026-09-01', '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001');

select is(has_function_privilege('authenticated', 'public.bebestat_child_photo_begin_upload(uuid,uuid,uuid,uuid)', 'execute'),
          false, 'browser role cannot authorize a Storage upload');

create temporary table photo_fixture on commit drop as
select label,
  public.bebestat_child_photo_reserve(
    '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003', '0'
  ) as revision
from unnest(array['active', 'late', 'unused', 'exhausted']) as label;

select throws_ok($$
  select public.bebestat_child_photo_publish('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
    (select revision from photo_fixture where label='unused'))
$$, 'P0001', 'PHOTO_CONFLICT', 'an upload cannot publish before the start transition');

do $$
begin
  perform public.bebestat_child_photo_begin_upload(
    '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003', revision
  ) from photo_fixture where label in ('active', 'late', 'exhausted');
end
$$;

select throws_ok($$
  select public.bebestat_child_photo_begin_upload('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
    (select revision from photo_fixture where label='late'))
$$, 'P0001', 'PHOTO_CONFLICT', 'the upload start transition is single-use');

do $$
begin
  perform public.bebestat_child_photo_publish(
    '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003', revision
  ) from photo_fixture where label='active';
end
$$;

update public.bebestat_child_photo_assets set purge_after=now()-interval '1 minute'
where revision in (select revision from photo_fixture where label <> 'active');
update public.bebestat_child_photo_assets set cleanup_attempts=5
where revision = (select revision from photo_fixture where label='exhausted');

select is((select count(*) from public.bebestat_child_photo_claim_cleanup('10000000-0000-4000-8000-000000000004')),
          3::bigint, 'only inactive rows are claimed');
select is((select cleanup_attempts from public.bebestat_child_photo_assets
  where revision=(select revision from photo_fixture where label='exhausted')), 6::smallint, 'a claim counts even if the worker crashes');
select throws_ok($$
  select public.bebestat_child_photo_begin_upload('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
    (select revision from photo_fixture where label='unused'))
$$, 'P0001', 'PHOTO_CONFLICT', 'a claimed reservation cannot start an upload');

select is(public.bebestat_child_photo_finish_cleanup('10000000-0000-4000-8000-000000000004', '{}'::uuid[],
    (select array_agg(revision) from photo_fixture)),
    1, 'only the never-started reservation is released after absence alone');
select is(public.bebestat_child_photo_finish_cleanup('10000000-0000-4000-8000-000000000004',
    (select array_agg(revision) from photo_fixture where label='late'), '{}'::uuid[]),
    0, 'positive removal evidence survives a missing absence result');
select is(public.bebestat_child_photo_finish_cleanup('10000000-0000-4000-8000-000000000004',
    '{}'::uuid[], (select array_agg(revision) from photo_fixture where label='late')),
    1, 'observed then absent objects can be acknowledged');
update public.bebestat_child_photo_assets set purge_after=now()-interval '1 minute'
where revision=(select revision from photo_fixture where label='exhausted');
select is((select count(*) from public.bebestat_child_photo_claim_cleanup('10000000-0000-4000-8000-000000000005')),
          0::bigint, 'an unresolved sixth claim is excluded from further automatic work');
select is(public.bebestat_child_photo_finish_cleanup('10000000-0000-4000-8000-000000000004',
    (select array_agg(revision) from photo_fixture where label='exhausted'),
    (select array_agg(revision) from photo_fixture where label='exhausted')),
    1, 'the sixth claim can still finish');

insert into public.bebestat_child_photo_assets (family_id,baby_id,created_at,purge_after,upload_started)
select '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
       now()-interval '30 minutes', now()-interval '1 minute', true
from generate_series(1,63);
select throws_ok($$
  select public.bebestat_child_photo_reserve('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','1')
$$, 'P0001', 'PHOTO_BUSY', '64 active or non-exhausted rows block new reservations');

update public.bebestat_child_photo_assets set cleanup_attempts=6 where state='pending';
select lives_ok($$
  select public.bebestat_child_photo_reserve('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','1')
  from generate_series(1,4)
$$, 'exhausted rows keep their keys without consuming upload capacity');
select throws_ok($$
  select public.bebestat_child_photo_reserve('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','1')
$$, 'P0001', 'PHOTO_BUSY', 'five current or recent photos still block another reservation');
select is((select count(*) from public.bebestat_child_photo_claim_cleanup('10000000-0000-4000-8000-000000000005')),
          0::bigint, 'a full quarantined history stays out of claims');

select is((select can_edit from public.bebestat_child_photo_view(
  '10000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003')), true, 'a parent family member can edit child photos');
select is((select count(*) from public.bebestat_child_photo_view(
  '10000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003')), 0::bigint, 'an outsider cannot view child photos');
select throws_ok($$
  select public.bebestat_child_photo_reserve('10000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', '1')
$$, 'P0001', 'PHOTO_FORBIDDEN', 'an outsider cannot reserve a child photo upload');

-- Parent member can replace the owner-uploaded photo and clear it afterwards.
delete from public.bebestat_child_photo_assets where state <> 'active';
select lives_ok($$
  do $parent_edit$
  declare parent_rev uuid;
  begin
    parent_rev := public.bebestat_child_photo_reserve(
      '10000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000003', '1'
    );
    perform public.bebestat_child_photo_begin_upload(
      '10000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000003', parent_rev
    );
    perform public.bebestat_child_photo_publish(
      '10000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000003', parent_rev
    );
  end
  $parent_edit$;
$$, 'a parent family member can replace an existing child photo');
select lives_ok($$
  select public.bebestat_child_photo_clear(
    '10000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003', '2'
  )
$$, 'a parent family member can clear a child photo');
select is((select revision from public.bebestat_child_photo_view(
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003')), null::uuid, 'clearing by a parent removes the active photo for all members');

update public.babies set archived_at=now() where id='10000000-0000-4000-8000-000000000003';
select throws_ok($$
  select public.bebestat_child_photo_begin_upload('10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
    (select revision from photo_fixture where label='active'))
$$, 'P0001', 'PHOTO_FORBIDDEN', 'an archived child cannot start an upload');

select * from finish();
rollback;
