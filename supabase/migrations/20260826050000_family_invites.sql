create table public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  invited_email_hmac text not null check (char_length(invited_email_hmac) = 64),
  code_hash text not null check (char_length(code_hash) = 64),
  expires_at timestamptz not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  accepted_by uuid references public.profiles(id),
  accepted_at timestamptz,
  revoked_at timestamptz,
  constraint family_invite_acceptance_pair check (
    (accepted_by is null and accepted_at is null) or
    (accepted_by is not null and accepted_at is not null)
  )
);

create index family_invites_active_email_idx
  on public.family_invites(invited_email_hmac, expires_at desc)
  where accepted_at is null and revoked_at is null;
create index family_invites_family_created_idx on public.family_invites(family_id, created_at desc);

alter table public.family_invites enable row level security;
revoke all on public.family_invites from anon, authenticated;

create or replace function public.create_family_with_owner(p_name text default '우리 가족', p_timezone text default 'Asia/Tokyo')
returns table (family_id uuid, member_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_family_id uuid := gen_random_uuid();
  current_user_id uuid := (select auth.uid());
  onboarding_role text := coalesce((select auth.jwt() -> 'app_metadata' ->> 'haruwa_onboarding'), '');
begin
  if current_user_id is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if exists (select 1 from public.family_members where user_id = current_user_id) then
    return query select fm.family_id, fm.role from public.family_members fm where fm.user_id = current_user_id order by fm.joined_at limit 1;
    return;
  end if;
  if onboarding_role <> 'OWNER' then raise exception 'OWNER_ONBOARDING_REQUIRED' using errcode = '42501'; end if;
  insert into public.profiles (id) values (current_user_id) on conflict (id) do nothing;
  insert into public.families (id, name, timezone, created_by) values (next_family_id, nullif(trim(p_name), ''), p_timezone, current_user_id);
  insert into public.family_members (family_id, user_id, role) values (next_family_id, current_user_id, 'owner');
  return query select next_family_id, 'owner'::text;
end;
$$;

create or replace function public.accept_family_invite(p_invited_email_hmac text, p_code_hash text)
returns table (family_id uuid, member_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target_invite public.family_invites%rowtype;
  existing_family_id uuid;
begin
  if current_user_id is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;

  select * into target_invite
  from public.family_invites
  where invited_email_hmac = p_invited_email_hmac
    and code_hash = p_code_hash
    and accepted_at is null
    and revoked_at is null
    and expires_at > now()
  order by created_at desc
  limit 1
  for update;

  if target_invite.id is null then
    raise exception 'INVITE_INVALID_OR_EXPIRED' using errcode = '22023';
  end if;

  select fm.family_id into existing_family_id
  from public.family_members fm
  where fm.user_id = current_user_id
  order by fm.joined_at
  limit 1;

  if existing_family_id is not null and existing_family_id <> target_invite.family_id then
    raise exception 'ALREADY_IN_ANOTHER_FAMILY' using errcode = '23505';
  end if;

  perform 1 from public.families where id = target_invite.family_id for update;
  if exists (
    select 1 from public.family_members fm
    where fm.family_id = target_invite.family_id
      and fm.role = 'parent'
      and fm.user_id <> current_user_id
  ) then
    raise exception 'FAMILY_FULL' using errcode = '23505';
  end if;

  insert into public.profiles (id) values (current_user_id) on conflict (id) do nothing;
  insert into public.family_members (family_id, user_id, role)
  values (target_invite.family_id, current_user_id, 'parent')
  on conflict (family_id, user_id) do nothing;

  update public.family_invites
  set accepted_by = current_user_id, accepted_at = now()
  where id = target_invite.id;

  return query select target_invite.family_id, 'parent'::text;
end;
$$;

revoke all on function public.create_family_with_owner(text, text) from public, anon;
revoke all on function public.accept_family_invite(text, text) from public, anon;
grant execute on function public.create_family_with_owner(text, text), public.accept_family_invite(text, text) to authenticated;
