-- v0.4 AI foundation. This migration creates only the server-owned
-- conversation boundary. It does not call an external model or enable AI UI.

alter table public.babies
  add constraint babies_family_id_id_unique unique (family_id, id);

create table public.ai_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  scope text not null check (scope in ('GENERAL', 'CHILD')),
  baby_id uuid,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint ai_threads_scope_baby_check check (
    (scope = 'GENERAL' and baby_id is null)
    or (scope = 'CHILD' and baby_id is not null)
  ),
  constraint ai_threads_baby_family_fk
    foreign key (family_id, baby_id)
    references public.babies(family_id, id)
    on delete cascade
);

create table public.ai_turns (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.ai_threads(id) on delete cascade,
  client_turn_id uuid not null,
  status text not null check (
    status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING', 'COMPLETED', 'FAILED', 'CANCELLED')
  ),
  as_of timestamptz not null,
  locale text not null check (locale in ('ko-KR', 'ja-JP')),
  provider_key text check (provider_key is null or char_length(provider_key) between 1 and 80),
  model_key text check (model_key is null or char_length(model_key) between 1 and 120),
  error_code text check (error_code is null or char_length(error_code) between 1 and 80),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  cost_microusd bigint check (cost_microusd is null or cost_microusd >= 0),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '90 days'),
  constraint ai_turns_client_id_unique unique (thread_id, client_turn_id),
  constraint ai_turns_id_thread_unique unique (id, thread_id),
  constraint ai_turns_id_as_of_unique unique (id, as_of),
  constraint ai_turns_expiry_order check (expires_at >= created_at),
  constraint ai_turns_completion_order check (completed_at is null or completed_at >= created_at),
  constraint ai_turns_status_completion_check check (
    (status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING') and completed_at is null)
    or (status in ('COMPLETED', 'FAILED', 'CANCELLED') and completed_at is not null)
  )
);

create unique index ai_turns_one_active_per_thread_idx
  on public.ai_turns(thread_id)
  where status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING');

create index ai_turns_thread_created_idx
  on public.ai_turns(thread_id, created_at desc);
create index ai_turns_expiry_idx
  on public.ai_turns(expires_at, id);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.ai_threads(id) on delete cascade,
  turn_id uuid not null,
  role text not null check (role in ('USER', 'ASSISTANT')),
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days'),
  constraint ai_messages_turn_thread_fk
    foreign key (turn_id, thread_id)
    references public.ai_turns(id, thread_id)
    on delete cascade,
  constraint ai_messages_one_role_per_turn unique (turn_id, role),
  constraint ai_messages_expiry_order check (expires_at >= created_at)
);

create index ai_messages_thread_created_idx
  on public.ai_messages(thread_id, created_at, id);

create table public.ai_turn_facts (
  turn_id uuid primary key,
  schema_version integer not null check (schema_version >= 1),
  as_of timestamptz not null,
  facts_json jsonb not null check (jsonb_typeof(facts_json) = 'object'),
  used_content_versions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(used_content_versions) = 'array'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days'),
  constraint ai_turn_facts_turn_as_of_fk
    foreign key (turn_id, as_of)
    references public.ai_turns(id, as_of)
    on delete cascade,
  constraint ai_turn_facts_expiry_order check (expires_at >= created_at)
);

create table public.ai_user_consents (
  user_id uuid not null references public.profiles(id) on delete cascade,
  consent_version text not null check (char_length(consent_version) between 1 and 80),
  locale text not null check (locale in ('ko-KR', 'ja-JP')),
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, consent_version),
  constraint ai_user_consents_revoke_order check (revoked_at is null or revoked_at >= accepted_at)
);

create index ai_threads_user_created_idx
  on public.ai_threads(user_id, created_at desc);
create index ai_threads_family_user_idx
  on public.ai_threads(family_id, user_id);

create or replace function public.reject_ai_thread_binding_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
    or new.family_id is distinct from old.family_id
    or new.scope is distinct from old.scope
    or new.baby_id is distinct from old.baby_id
    or new.created_at is distinct from old.created_at then
    raise exception 'AI_THREAD_BINDING_IMMUTABLE' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger ai_threads_reject_binding_update
before update on public.ai_threads
for each row execute function public.reject_ai_thread_binding_update();

create or replace function public.enforce_ai_turn_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.thread_id is distinct from old.thread_id
    or new.client_turn_id is distinct from old.client_turn_id
    or new.as_of is distinct from old.as_of
    or new.locale is distinct from old.locale
    or new.created_at is distinct from old.created_at
    or new.expires_at is distinct from old.expires_at then
    raise exception 'AI_TURN_BINDING_IMMUTABLE' using errcode = '23514';
  end if;

  if old.status in ('COMPLETED', 'FAILED', 'CANCELLED') then
    raise exception 'AI_TURN_TERMINAL' using errcode = '23514';
  end if;

  if old.status is distinct from new.status and not (
    (old.status = 'RECEIVED' and new.status in ('CONTEXT_READY', 'FAILED', 'CANCELLED'))
    or (old.status = 'CONTEXT_READY' and new.status in ('GENERATING', 'FAILED', 'CANCELLED'))
    or (old.status = 'GENERATING' and new.status in ('COMPLETED', 'FAILED', 'CANCELLED'))
  ) then
    raise exception 'AI_TURN_INVALID_TRANSITION' using errcode = '23514';
  end if;

  if new.status in ('COMPLETED', 'FAILED', 'CANCELLED') then
    new.completed_at := coalesce(new.completed_at, clock_timestamp());
  elsif new.completed_at is not null then
    raise exception 'AI_TURN_ACTIVE_WITH_COMPLETED_AT' using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger ai_turns_enforce_update
before update on public.ai_turns
for each row execute function public.enforce_ai_turn_update();

create or replace function public.reject_ai_snapshot_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'AI_SNAPSHOT_IMMUTABLE' using errcode = '23514';
end;
$$;

create trigger ai_messages_reject_update
before update on public.ai_messages
for each row execute function public.reject_ai_snapshot_update();

create trigger ai_turn_facts_reject_update
before update on public.ai_turn_facts
for each row execute function public.reject_ai_snapshot_update();

create or replace function public.is_ai_thread_reader(target_thread_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ai_threads thread
    join public.family_members member
      on member.family_id = thread.family_id
     and member.user_id = (select auth.uid())
    where thread.id = target_thread_id
      and thread.user_id = (select auth.uid())
  );
$$;

create or replace function public.haruwa_ai_upsert_consent(
  p_user_id uuid,
  p_consent_version text,
  p_locale text
)
returns table (consent_version text, locale text, accepted_at timestamptz, revoked_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null
    or not exists (select 1 from public.family_members where user_id = p_user_id) then
    raise exception 'AI_USER_NOT_ACTIVE_MEMBER' using errcode = '42501';
  end if;
  if char_length(coalesce(p_consent_version, '')) not between 1 and 80 then
    raise exception 'AI_CONSENT_VERSION_INVALID' using errcode = '22023';
  end if;
  if p_locale not in ('ko-KR', 'ja-JP') then
    raise exception 'AI_LOCALE_INVALID' using errcode = '22023';
  end if;

  insert into public.ai_user_consents as consent (
    user_id, consent_version, locale, accepted_at, revoked_at
  ) values (
    p_user_id, p_consent_version, p_locale, clock_timestamp(), null
  )
  on conflict on constraint ai_user_consents_pkey do update set
    locale = excluded.locale,
    accepted_at = excluded.accepted_at,
    revoked_at = null;

  return query
  select consent.consent_version, consent.locale, consent.accepted_at, consent.revoked_at
  from public.ai_user_consents consent
  where consent.user_id = p_user_id
    and consent.consent_version = p_consent_version;
end;
$$;

create or replace function public.haruwa_ai_revoke_consent(
  p_user_id uuid,
  p_consent_version text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  update public.ai_user_consents
  set revoked_at = clock_timestamp()
  where user_id = p_user_id
    and consent_version = p_consent_version
    and revoked_at is null;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

create or replace function public.haruwa_ai_create_thread(
  p_user_id uuid,
  p_family_id uuid,
  p_scope text,
  p_baby_id uuid,
  p_consent_version text
)
returns table (thread_id uuid, scope text, baby_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_thread public.ai_threads;
begin
  if not exists (
    select 1 from public.family_members
    where family_id = p_family_id and user_id = p_user_id
  ) then
    raise exception 'AI_FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.ai_user_consents
    where user_id = p_user_id
      and consent_version = p_consent_version
      and revoked_at is null
  ) then
    raise exception 'AI_CONSENT_REQUIRED' using errcode = '42501';
  end if;
  if p_scope is null
    or (p_scope = 'GENERAL' and p_baby_id is not null)
    or (p_scope = 'CHILD' and p_baby_id is null)
    or p_scope not in ('GENERAL', 'CHILD') then
    raise exception 'AI_THREAD_SCOPE_INVALID' using errcode = '22023';
  end if;
  if p_scope = 'CHILD' and not exists (
    select 1 from public.babies
    where id = p_baby_id
      and family_id = p_family_id
      and archived_at is null
  ) then
    raise exception 'AI_BABY_ACCESS_DENIED' using errcode = '42501';
  end if;

  insert into public.ai_threads (user_id, family_id, scope, baby_id)
  values (p_user_id, p_family_id, p_scope, p_baby_id)
  returning * into next_thread;

  return query select next_thread.id, next_thread.scope, next_thread.baby_id, next_thread.created_at;
end;
$$;

create or replace function public.haruwa_ai_thread_context(
  p_user_id uuid,
  p_thread_id uuid
)
returns table (
  thread_id uuid,
  family_id uuid,
  scope text,
  baby_id uuid,
  timezone text,
  archived_at timestamptz,
  baby_archived_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select thread.id, thread.family_id, thread.scope, thread.baby_id,
    family.timezone, thread.archived_at, baby.archived_at
  from public.ai_threads thread
  join public.families family on family.id = thread.family_id
  join public.family_members member
    on member.family_id = thread.family_id
   and member.user_id = p_user_id
  left join public.babies baby
    on baby.id = thread.baby_id
   and baby.family_id = thread.family_id
  where thread.id = p_thread_id
    and thread.user_id = p_user_id;

  if not found then
    raise exception 'AI_THREAD_ACCESS_DENIED' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.haruwa_ai_create_turn(
  p_user_id uuid,
  p_thread_id uuid,
  p_client_turn_id uuid,
  p_user_text text,
  p_locale text,
  p_consent_version text
)
returns table (turn_id uuid, status text, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  context_row record;
  next_turn_id uuid;
  inserted boolean := false;
  turn_expiry timestamptz;
  local_day_start timestamptz;
begin
  if p_client_turn_id is null then
    raise exception 'AI_CLIENT_TURN_ID_INVALID' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_user_text, ''))) not between 1 and 1500 then
    raise exception 'AI_MESSAGE_LENGTH_INVALID' using errcode = '22023';
  end if;
  if p_locale not in ('ko-KR', 'ja-JP') then
    raise exception 'AI_LOCALE_INVALID' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.ai_user_consents
    where user_id = p_user_id
      and consent_version = p_consent_version
      and revoked_at is null
  ) then
    raise exception 'AI_CONSENT_REQUIRED' using errcode = '42501';
  end if;

  select * into context_row
  from public.haruwa_ai_thread_context(p_user_id, p_thread_id);

  if context_row.archived_at is not null then
    raise exception 'AI_THREAD_ARCHIVED' using errcode = '55000';
  end if;
  if context_row.scope = 'CHILD' and context_row.baby_archived_at is not null then
    raise exception 'AI_BABY_ARCHIVED' using errcode = '55000';
  end if;

  select id into next_turn_id
  from public.ai_turns
  where thread_id = p_thread_id
    and client_turn_id = p_client_turn_id;
  if next_turn_id is not null then
    return query
    select next_turn_id, turn.status, false
    from public.ai_turns turn
    where turn.id = next_turn_id;
    return;
  end if;

  -- Serialize only the short admission transaction for this family. The lock
  -- is released before any provider work starts, so AI cannot hold a family
  -- row while generating a response.
  perform 1
  from public.families
  where id = context_row.family_id
  for update;

  select id into next_turn_id
  from public.ai_turns
  where thread_id = p_thread_id
    and client_turn_id = p_client_turn_id;
  if next_turn_id is not null then
    return query
    select next_turn_id, turn.status, false
    from public.ai_turns turn
    where turn.id = next_turn_id;
    return;
  end if;

  local_day_start := date_trunc(
    'day',
    clock_timestamp() at time zone context_row.timezone
  ) at time zone context_row.timezone;

  if (
    select count(*)
    from public.ai_turns turn
    join public.ai_threads thread on thread.id = turn.thread_id
    where thread.family_id = context_row.family_id
      and thread.user_id = p_user_id
      and turn.created_at >= local_day_start
  ) >= 15 then
    raise exception 'AI_USER_DAILY_LIMIT' using errcode = '54000';
  end if;
  if (
    select count(*)
    from public.ai_turns turn
    join public.ai_threads thread on thread.id = turn.thread_id
    where thread.family_id = context_row.family_id
      and turn.created_at >= local_day_start
  ) >= 25 then
    raise exception 'AI_FAMILY_DAILY_LIMIT' using errcode = '54000';
  end if;

  if exists (
    select 1 from public.ai_turns turn
    where turn.thread_id = p_thread_id
      and turn.status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING')
  ) then
    raise exception 'AI_TURN_IN_PROGRESS' using errcode = '55P03';
  end if;
  if exists (
    select 1
    from public.ai_turns turn
    join public.ai_threads thread on thread.id = turn.thread_id
    where thread.user_id = p_user_id
      and turn.status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING')
  ) then
    raise exception 'AI_USER_TURN_IN_PROGRESS' using errcode = '55P03';
  end if;
  if (
    select count(*)
    from public.ai_turns turn
    join public.ai_threads thread on thread.id = turn.thread_id
    where thread.family_id = context_row.family_id
      and turn.status in ('RECEIVED', 'CONTEXT_READY', 'GENERATING')
  ) >= 2 then
    raise exception 'AI_FAMILY_TURN_LIMIT' using errcode = '54000';
  end if;

  begin
    insert into public.ai_turns (
      thread_id, client_turn_id, status, as_of, locale
    ) values (
      p_thread_id, p_client_turn_id, 'RECEIVED', clock_timestamp(), p_locale
    )
    on conflict (thread_id, client_turn_id) do nothing
    returning id, expires_at into next_turn_id, turn_expiry;
  exception when unique_violation then
    raise exception 'AI_TURN_IN_PROGRESS' using errcode = '55P03';
  end;

  if next_turn_id is null then
    select id into next_turn_id
    from public.ai_turns
    where thread_id = p_thread_id
      and client_turn_id = p_client_turn_id;
  else
    inserted := true;
    insert into public.ai_messages (thread_id, turn_id, role, content, expires_at)
    values (p_thread_id, next_turn_id, 'USER', p_user_text, turn_expiry);
  end if;

  return query
  select next_turn_id, turn.status, inserted
  from public.ai_turns turn
  where turn.id = next_turn_id;
end;
$$;

create or replace function public.haruwa_ai_cleanup_expired(p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_count integer;
  bounded_limit integer := least(greatest(coalesce(p_limit, 100), 1), 1000);
begin
  with candidates as (
    select id
    from public.ai_turns
    where expires_at <= clock_timestamp()
    order by expires_at, id
    limit bounded_limit
    for update skip locked
  ), deleted as (
    delete from public.ai_turns turn
    using candidates
    where turn.id = candidates.id
    returning turn.id
  )
  select count(*)::integer into deleted_count from deleted;
  return deleted_count;
end;
$$;

alter table public.ai_threads enable row level security;
alter table public.ai_turns enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_turn_facts enable row level security;
alter table public.ai_user_consents enable row level security;

revoke all on table public.ai_threads from anon, authenticated;
revoke all on table public.ai_turns from anon, authenticated;
revoke all on table public.ai_messages from anon, authenticated;
revoke all on table public.ai_turn_facts from anon, authenticated;
revoke all on table public.ai_user_consents from anon, authenticated;

grant select on table public.ai_threads to authenticated;
grant select on table public.ai_turns to authenticated;
grant select on table public.ai_messages to authenticated;
grant select on table public.ai_user_consents to authenticated;
grant all privileges on table public.ai_threads to service_role;
grant all privileges on table public.ai_turns to service_role;
grant all privileges on table public.ai_messages to service_role;
grant all privileges on table public.ai_turn_facts to service_role;
grant all privileges on table public.ai_user_consents to service_role;

create policy ai_threads_select_owner_member on public.ai_threads
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_family_member(family_id)
  );

create policy ai_turns_select_thread_reader on public.ai_turns
  for select to authenticated
  using (public.is_ai_thread_reader(thread_id));

create policy ai_messages_select_thread_reader on public.ai_messages
  for select to authenticated
  using (public.is_ai_thread_reader(thread_id));

create policy ai_user_consents_select_self on public.ai_user_consents
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on function public.reject_ai_thread_binding_update() from public, anon, authenticated;
revoke all on function public.enforce_ai_turn_update() from public, anon, authenticated;
revoke all on function public.reject_ai_snapshot_update() from public, anon, authenticated;
revoke all on function public.is_ai_thread_reader(uuid) from public, anon;
grant execute on function public.is_ai_thread_reader(uuid) to authenticated;

revoke all on function public.haruwa_ai_upsert_consent(uuid, text, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_revoke_consent(uuid, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_thread_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.haruwa_ai_cleanup_expired(integer) from public, anon, authenticated;

grant execute on function public.haruwa_ai_upsert_consent(uuid, text, text) to service_role;
grant execute on function public.haruwa_ai_revoke_consent(uuid, text) to service_role;
grant execute on function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) to service_role;
grant execute on function public.haruwa_ai_thread_context(uuid, uuid) to service_role;
grant execute on function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) to service_role;
grant execute on function public.haruwa_ai_cleanup_expired(integer) to service_role;

alter function public.haruwa_ai_upsert_consent(uuid, text, text) set statement_timeout = '5s';
alter function public.haruwa_ai_upsert_consent(uuid, text, text) set lock_timeout = '2s';
alter function public.haruwa_ai_revoke_consent(uuid, text) set statement_timeout = '5s';
alter function public.haruwa_ai_revoke_consent(uuid, text) set lock_timeout = '2s';
alter function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) set statement_timeout = '5s';
alter function public.haruwa_ai_create_thread(uuid, uuid, text, uuid, text) set lock_timeout = '2s';
alter function public.haruwa_ai_thread_context(uuid, uuid) set statement_timeout = '5s';
alter function public.haruwa_ai_thread_context(uuid, uuid) set lock_timeout = '2s';
alter function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) set statement_timeout = '5s';
alter function public.haruwa_ai_create_turn(uuid, uuid, uuid, text, text, text) set lock_timeout = '2s';
alter function public.haruwa_ai_cleanup_expired(integer) set statement_timeout = '5s';
alter function public.haruwa_ai_cleanup_expired(integer) set lock_timeout = '2s';
