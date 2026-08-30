-- Allow the server-only OTP route to recognize an already accepted family
-- member without keeping an invite active or listing every Auth user.
create or replace function public.haruwa_member_for_email(p_email text)
returns table (user_id uuid, member_role text)
language sql
stable
security definer
set search_path = ''
as $$
  select auth_user.id, member.role
  from auth.users auth_user
  join public.family_members member on member.user_id = auth_user.id
  where lower(auth_user.email) = lower(trim(p_email))
  order by member.joined_at
  limit 1;
$$;

revoke all on function public.haruwa_member_for_email(text) from public, anon, authenticated;
grant execute on function public.haruwa_member_for_email(text) to service_role;

-- Later migrations inherited broader default table grants than the phase 2
-- core. These detail/history tables are read-only to signed-in clients; all
-- writes continue to go through bounded security-definer RPCs.
revoke all on table public.measurement_details from anon, authenticated;
revoke all on table public.health_observation_items from anon, authenticated;
revoke all on table public.record_revision_history from anon, authenticated;

grant select on table public.measurement_details to authenticated;
grant select on table public.health_observation_items to authenticated;
grant select on table public.record_revision_history to authenticated;
