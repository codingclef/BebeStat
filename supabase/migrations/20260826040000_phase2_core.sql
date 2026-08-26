create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 80),
  preferred_locale text not null default 'ko-KR' check (preferred_locale in ('ko-KR', 'ja-JP')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text check (name is null or char_length(name) between 1 and 80),
  timezone text not null default 'Asia/Tokyo',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'parent')),
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id)
);

create unique index family_one_owner_idx on public.family_members(family_id) where role = 'owner';
create index family_members_user_family_idx on public.family_members(user_id, family_id);

create table public.babies (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  birth_date date not null,
  birth_time time,
  birth_timezone text not null default 'Asia/Tokyo',
  gestational_age_days smallint check (gestational_age_days is null or gestational_age_days between 140 and 320),
  birth_weight_g numeric(6,1) check (birth_weight_g is null or birth_weight_g > 0),
  birth_height_cm numeric(4,1) check (birth_height_cm is null or birth_height_cm > 0),
  birth_head_circumference_cm numeric(4,1) check (birth_head_circumference_cm is null or birth_head_circumference_cm > 0),
  feeding_method text not null default 'unknown' check (feeding_method in ('breast', 'formula', 'mixed', 'unknown')),
  version integer not null default 1 check (version >= 1),
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.care_events (
  id uuid primary key,
  baby_id uuid not null references public.babies(id),
  event_type text not null check (event_type in ('FEEDING', 'DIAPER')),
  occurred_at timestamptz not null,
  ended_at timestamptz,
  note text check (note is null or char_length(note) <= 2000),
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  source_device_id uuid not null,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint care_events_time_order check (ended_at is null or ended_at >= occurred_at)
);

create table public.feeding_details (
  event_id uuid primary key references public.care_events(id) on delete cascade,
  method text not null check (method in ('BREAST', 'BOTTLE')),
  milk_type text check (milk_type is null or milk_type in ('FORMULA', 'EXPRESSED_BREAST_MILK')),
  offered_ml numeric(5,1) check (offered_ml is null or offered_ml >= 0),
  consumed_ml numeric(5,1) check (consumed_ml is null or consumed_ml >= 0),
  amount_known boolean not null default false,
  constraint feeding_method_values check (
    (method = 'BREAST' and milk_type is null and offered_ml is null and consumed_ml is null and amount_known = false)
    or
    (method = 'BOTTLE' and milk_type is not null and (amount_known = false or consumed_ml is not null))
  )
);

create table public.feeding_segments (
  id uuid primary key,
  event_id uuid not null references public.care_events(id) on delete cascade,
  side text not null check (side in ('LEFT', 'RIGHT')),
  started_at timestamptz not null,
  ended_at timestamptz,
  sequence smallint not null check (sequence > 0),
  constraint feeding_segments_time_order check (ended_at is null or ended_at >= started_at),
  unique (event_id, sequence)
);

create table public.diaper_details (
  event_id uuid primary key references public.care_events(id) on delete cascade,
  has_urine boolean not null,
  has_stool boolean not null,
  urine_amount text check (urine_amount is null or urine_amount in ('SMALL', 'MEDIUM', 'LARGE')),
  stool_amount text check (stool_amount is null or stool_amount in ('SMALL', 'MEDIUM', 'LARGE')),
  stool_color text check (stool_color is null or stool_color in ('MECONIUM_BLACK', 'DARK_GREEN', 'GREEN', 'YELLOW', 'BROWN', 'RED', 'PALE_WHITE', 'OTHER', 'UNKNOWN')),
  stool_consistency text check (stool_consistency is null or stool_consistency in ('WATERY', 'LOOSE', 'SOFT', 'FORMED', 'HARD', 'UNKNOWN')),
  constraint diaper_has_observation check (has_urine or has_stool),
  constraint diaper_urine_values check (has_urine or urine_amount is null),
  constraint diaper_stool_values check (has_stool or (stool_amount is null and stool_color is null and stool_consistency is null))
);

create index babies_family_idx on public.babies(family_id);
create index care_events_baby_occurred_idx on public.care_events(baby_id, occurred_at desc) where deleted_at is null;
create index care_events_baby_updated_idx on public.care_events(baby_id, updated_at, id);
create index care_events_baby_type_occurred_idx on public.care_events(baby_id, event_type, occurred_at desc) where deleted_at is null;
create index care_events_source_updated_idx on public.care_events(source_device_id, updated_at);
create index feeding_segments_event_sequence_idx on public.feeding_segments(event_id, sequence);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger families_set_updated_at before update on public.families for each row execute function public.set_updated_at();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, preferred_locale)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''), 'ko-KR')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_auth_user();

create or replace function public.is_family_member(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.family_members
    where family_id = target_family_id and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_family_owner(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.family_members
    where family_id = target_family_id and user_id = (select auth.uid()) and role = 'owner'
  );
$$;

create or replace function public.baby_family_id(target_baby_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select family_id from public.babies where id = target_baby_id;
$$;

create or replace function public.care_event_family_id(target_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.family_id
  from public.care_events e
  join public.babies b on b.id = e.baby_id
  where e.id = target_event_id;
$$;

create or replace function public.create_family_with_owner(p_name text default '우리 가족', p_timezone text default 'Asia/Tokyo')
returns table (family_id uuid, member_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_family_id uuid := gen_random_uuid();
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if exists (select 1 from public.family_members where user_id = current_user_id) then
    return query select fm.family_id, fm.role from public.family_members fm where fm.user_id = current_user_id order by fm.joined_at limit 1;
    return;
  end if;
  insert into public.profiles (id) values (current_user_id) on conflict (id) do nothing;
  insert into public.families (id, name, timezone, created_by) values (next_family_id, nullif(trim(p_name), ''), p_timezone, current_user_id);
  insert into public.family_members (family_id, user_id, role) values (next_family_id, current_user_id, 'owner');
  return query select next_family_id, 'owner'::text;
end;
$$;

create or replace function public.sync_baby(p_baby jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  v_baby_id uuid := (p_baby ->> 'id')::uuid;
  v_family_id uuid := (p_baby ->> 'scopeId')::uuid;
  requested_version integer := coalesce((p_baby ->> 'version')::integer, 1);
  current_version integer;
  existing_family_id uuid;
  result_row public.babies;
begin
  if current_user_id is null or not public.is_family_member(v_family_id) then raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501'; end if;
  select version, family_id into current_version, existing_family_id from public.babies where id = v_baby_id;
  if existing_family_id is not null and existing_family_id <> v_family_id then raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501'; end if;
  if p_expected_version is not null and requested_version <= p_expected_version then raise exception 'INVALID_VERSION' using errcode = '22023'; end if;
  if current_version is null then
    if p_expected_version is not null then raise exception 'VERSION_CONFLICT' using errcode = '40001'; end if;
    insert into public.babies (id, family_id, display_name, birth_date, birth_time, birth_timezone, version, created_by, updated_by, created_at, updated_at, archived_at)
    values (v_baby_id, v_family_id, p_baby ->> 'displayName', (p_baby ->> 'birthDate')::date, nullif(p_baby ->> 'birthTime', '')::time,
      coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'), requested_version, current_user_id, current_user_id,
      coalesce((p_baby ->> 'createdAt')::timestamptz, now()), now(), nullif(p_baby ->> 'archivedAt', '')::timestamptz)
    returning * into result_row;
  elsif current_version = requested_version then
    select * into result_row from public.babies where id = v_baby_id;
  else
    update public.babies set
      display_name = p_baby ->> 'displayName', birth_date = (p_baby ->> 'birthDate')::date,
      birth_time = nullif(p_baby ->> 'birthTime', '')::time, birth_timezone = coalesce(nullif(p_baby ->> 'birthTimezone', ''), 'Asia/Tokyo'),
      archived_at = nullif(p_baby ->> 'archivedAt', '')::timestamptz, version = requested_version, updated_by = current_user_id
    where id = v_baby_id and family_id = v_family_id and version = p_expected_version
    returning * into result_row;
    if result_row.id is null then raise exception 'VERSION_CONFLICT' using errcode = '40001'; end if;
  end if;
  return to_jsonb(result_row);
end;
$$;

create or replace function public.sync_care_event(p_payload jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_payload jsonb := p_payload -> 'event';
  feeding_payload jsonb := p_payload -> 'feeding';
  diaper_payload jsonb := p_payload -> 'diaper';
  segments_payload jsonb := coalesce(p_payload -> 'segments', '[]'::jsonb);
  current_user_id uuid := (select auth.uid());
  v_event_id uuid := (event_payload ->> 'id')::uuid;
  v_baby_id uuid := (event_payload ->> 'babyId')::uuid;
  v_family_id uuid := public.baby_family_id(v_baby_id);
  requested_version integer := coalesce((event_payload ->> 'version')::integer, 1);
  current_version integer;
  existing_family_id uuid;
  v_device_id uuid := (p_payload ->> 'deviceId')::uuid;
  result_row public.care_events;
  segment jsonb;
begin
  if current_user_id is null or v_family_id is null or not public.is_family_member(v_family_id) then raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501'; end if;
  select e.version, b.family_id into current_version, existing_family_id
  from public.care_events e join public.babies b on b.id = e.baby_id where e.id = v_event_id;
  if existing_family_id is not null and existing_family_id <> v_family_id then raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501'; end if;
  if p_expected_version is not null and requested_version <= p_expected_version then raise exception 'INVALID_VERSION' using errcode = '22023'; end if;
  if current_version is null then
    if p_expected_version is not null then raise exception 'VERSION_CONFLICT' using errcode = '40001'; end if;
    insert into public.care_events (id, baby_id, event_type, occurred_at, ended_at, note, created_by, updated_by, source_device_id, version, created_at, updated_at, deleted_at)
    values (v_event_id, v_baby_id, event_payload ->> 'eventType', (event_payload ->> 'occurredAt')::timestamptz,
      nullif(event_payload ->> 'endedAt', '')::timestamptz, nullif(event_payload ->> 'note', ''), current_user_id, current_user_id, v_device_id,
      requested_version, coalesce((event_payload ->> 'createdAt')::timestamptz, now()), now(), nullif(event_payload ->> 'deletedAt', '')::timestamptz)
    returning * into result_row;
  elsif current_version = requested_version then
    select * into result_row from public.care_events where id = v_event_id;
    return to_jsonb(result_row);
  else
    update public.care_events set
      baby_id = v_baby_id, occurred_at = (event_payload ->> 'occurredAt')::timestamptz,
      ended_at = nullif(event_payload ->> 'endedAt', '')::timestamptz, note = nullif(event_payload ->> 'note', ''),
      updated_by = current_user_id, source_device_id = v_device_id, version = requested_version,
      deleted_at = nullif(event_payload ->> 'deletedAt', '')::timestamptz
    where id = v_event_id and version = p_expected_version
    returning * into result_row;
    if result_row.id is null then raise exception 'VERSION_CONFLICT' using errcode = '40001'; end if;
  end if;

  if result_row.event_type = 'FEEDING' and feeding_payload is not null then
    insert into public.feeding_details (event_id, method, milk_type, offered_ml, consumed_ml, amount_known)
    values (v_event_id, feeding_payload ->> 'method', nullif(feeding_payload ->> 'milkType', ''),
      nullif(feeding_payload ->> 'offeredMl', '')::numeric, nullif(feeding_payload ->> 'consumedMl', '')::numeric,
      coalesce((feeding_payload ->> 'amountKnown')::boolean, false))
    on conflict (event_id) do update set method = excluded.method, milk_type = excluded.milk_type,
      offered_ml = excluded.offered_ml, consumed_ml = excluded.consumed_ml, amount_known = excluded.amount_known;
    delete from public.diaper_details where event_id = v_event_id;
    for segment in select value from jsonb_array_elements(segments_payload) loop
      if exists (select 1 from public.feeding_segments fs where fs.id = (segment ->> 'id')::uuid and fs.event_id <> v_event_id) then
        raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
      end if;
      insert into public.feeding_segments (id, event_id, side, started_at, ended_at, sequence)
      values ((segment ->> 'id')::uuid, v_event_id, segment ->> 'side', (segment ->> 'startedAt')::timestamptz,
        nullif(segment ->> 'endedAt', '')::timestamptz, (segment ->> 'sequence')::smallint)
      on conflict (id) do update set side = excluded.side, started_at = excluded.started_at, ended_at = excluded.ended_at, sequence = excluded.sequence;
    end loop;
    delete from public.feeding_segments fs where fs.event_id = v_event_id
      and not exists (select 1 from jsonb_array_elements(segments_payload) item where (item ->> 'id')::uuid = fs.id);
  elsif result_row.event_type = 'DIAPER' and diaper_payload is not null then
    insert into public.diaper_details (event_id, has_urine, has_stool, urine_amount, stool_amount, stool_color, stool_consistency)
    values (v_event_id, (diaper_payload ->> 'hasUrine')::boolean, (diaper_payload ->> 'hasStool')::boolean,
      nullif(diaper_payload ->> 'urineAmount', ''), nullif(diaper_payload ->> 'stoolAmount', ''),
      nullif(diaper_payload ->> 'stoolColor', ''), nullif(diaper_payload ->> 'stoolConsistency', ''))
    on conflict (event_id) do update set has_urine = excluded.has_urine, has_stool = excluded.has_stool,
      urine_amount = excluded.urine_amount, stool_amount = excluded.stool_amount, stool_color = excluded.stool_color,
      stool_consistency = excluded.stool_consistency;
    delete from public.feeding_details where event_id = v_event_id;
    delete from public.feeding_segments where event_id = v_event_id;
  end if;
  return to_jsonb(result_row);
end;
$$;

alter table public.profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.babies enable row level security;
alter table public.care_events enable row level security;
alter table public.feeding_details enable row level security;
alter table public.feeding_segments enable row level security;
alter table public.diaper_details enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.families to authenticated;
grant select on public.family_members to authenticated;
grant select on public.babies, public.care_events, public.feeding_details, public.feeding_segments, public.diaper_details to authenticated;

create policy profiles_select_self on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_self on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy families_select_member on public.families for select to authenticated using (public.is_family_member(id));
create policy families_update_owner on public.families for update to authenticated using (public.is_family_owner(id)) with check (public.is_family_owner(id));
create policy family_members_select_member on public.family_members for select to authenticated using (public.is_family_member(family_id));
create policy babies_select_member on public.babies for select to authenticated using (public.is_family_member(family_id));
create policy care_events_select_member on public.care_events for select to authenticated using (public.is_family_member(public.baby_family_id(baby_id)));
create policy feeding_details_select_member on public.feeding_details for select to authenticated using (public.is_family_member(public.care_event_family_id(event_id)));
create policy feeding_segments_select_member on public.feeding_segments for select to authenticated using (public.is_family_member(public.care_event_family_id(event_id)));
create policy diaper_details_select_member on public.diaper_details for select to authenticated using (public.is_family_member(public.care_event_family_id(event_id)));

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.is_family_member(uuid) from public, anon;
revoke all on function public.is_family_owner(uuid) from public, anon;
revoke all on function public.baby_family_id(uuid) from public, anon;
revoke all on function public.care_event_family_id(uuid) from public, anon;
revoke all on function public.create_family_with_owner(text, text) from public, anon;
revoke all on function public.sync_baby(jsonb, integer) from public, anon;
revoke all on function public.sync_care_event(jsonb, integer) from public, anon;
grant execute on function public.is_family_member(uuid), public.is_family_owner(uuid), public.baby_family_id(uuid), public.care_event_family_id(uuid) to authenticated;
grant execute on function public.create_family_with_owner(text, text), public.sync_baby(jsonb, integer), public.sync_care_event(jsonb, integer) to authenticated;
