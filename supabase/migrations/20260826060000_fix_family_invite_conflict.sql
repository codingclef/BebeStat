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
  on conflict on constraint family_members_pkey do nothing;

  update public.family_invites
  set accepted_by = current_user_id, accepted_at = now()
  where id = target_invite.id;

  return query select target_invite.family_id, 'parent'::text;
end;
$$;

revoke all on function public.accept_family_invite(text, text) from public, anon;
grant execute on function public.accept_family_invite(text, text) to authenticated;
