begin;

create or replace function public.bebestat_child_photo_view(
  p_user uuid, p_family uuid, p_baby uuid
) returns table (revision uuid, can_edit boolean, generation text)
language sql stable security invoker set search_path = '' set statement_timeout = '3s'
as $$
  select asset.revision, member.role in ('owner', 'parent'), coalesce(fence.generation, 0)::text
  from public.babies baby
  join public.family_members member on member.family_id = baby.family_id and member.user_id = p_user
  left join public.bebestat_child_photo_generations fence on fence.family_id = baby.family_id and fence.baby_id = baby.id
  left join public.bebestat_child_photo_assets asset
    on asset.family_id = baby.family_id and asset.baby_id = baby.id and asset.state = 'active'
  where baby.id = p_baby and baby.family_id = p_family and baby.archived_at is null;
$$;

create or replace function public.bebestat_child_photo_lock_editor(p_user uuid, p_family uuid, p_baby uuid)
returns void
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
begin
  perform 1 from public.babies baby
  where baby.id = p_baby and baby.family_id = p_family and baby.archived_at is null
  for update;
  if not found then raise exception 'PHOTO_FORBIDDEN'; end if;
  perform 1 from public.family_members member
  where member.family_id = p_family and member.user_id = p_user and member.role in ('owner', 'parent')
  for share;
  if not found then raise exception 'PHOTO_FORBIDDEN'; end if;
end
$$;

revoke execute on function
  public.bebestat_child_photo_view(uuid, uuid, uuid),
  public.bebestat_child_photo_lock_editor(uuid, uuid, uuid)
from public, anon, authenticated;
grant execute on function
  public.bebestat_child_photo_view(uuid, uuid, uuid),
  public.bebestat_child_photo_lock_editor(uuid, uuid, uuid)
to service_role;

commit;
