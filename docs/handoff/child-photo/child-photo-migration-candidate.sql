
begin;

-- Creation via SQL is documented by Supabase. Never modify Storage object rows directly.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bebestat-child-photos', 'bebestat-child-photos', false, 98304, array['image/jpeg']);

-- No browser Storage operation for this bucket, including signing. Remains
-- blocked even if a broad permissive policy for another bucket is added.
create policy bebestat_child_photos_server_only
on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'bebestat-child-photos')
with check (bucket_id <> 'bebestat-child-photos');

create table public.bebestat_child_photo_assets (
  revision uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  baby_id uuid not null,
  editor_id uuid,
  expected_generation bigint not null default 0,
  state text not null default 'pending' check (state in ('pending','active','retired')),
  created_at timestamptz not null default clock_timestamp(),
  purge_after timestamptz,
  check ((state = 'active') = (purge_after is null))
);
-- Intentionally no FK cascade: existing archived/deleted family and child rows
-- must not remove the solely server-owned cleanup record for the asset.
create unique index bebestat_child_photo_active
on public.bebestat_child_photo_assets(family_id, baby_id) where state = 'active';
create index bebestat_child_photo_assets_child
on public.bebestat_child_photo_assets(family_id,baby_id);
create index bebestat_child_photo_due
on public.bebestat_child_photo_assets(purge_after) where purge_after is not null;

-- Changed on every published save, remove (even empty), and archive.
-- Keeps a separate write fence while old photo asset rows are purged.
create table public.bebestat_child_photo_generations (
  family_id uuid not null,
  baby_id uuid not null,
  generation bigint not null default 1 check (generation > 0),
  primary key(family_id,baby_id)
);
alter table public.bebestat_child_photo_generations enable row level security;
revoke all on public.bebestat_child_photo_generations from public,anon,authenticated;
grant select,insert,update on public.bebestat_child_photo_generations to service_role;

create function public.bebestat_child_photo_advance(p_family uuid,p_baby uuid)
returns void language sql security invoker set search_path=''
as $$
  insert into public.bebestat_child_photo_generations (family_id,baby_id)
  values (p_family,p_baby)
  on conflict(family_id,baby_id) do update set generation = bebestat_child_photo_generations.generation + 1;
$$;

alter table public.bebestat_child_photo_assets enable row level security;
revoke all on public.bebestat_child_photo_assets from public, anon, authenticated;
grant select, insert, update, delete on public.bebestat_child_photo_assets to service_role;

create function public.bebestat_child_photo_view(
  p_user uuid, p_family uuid, p_baby uuid
) returns table (revision uuid, can_edit boolean, generation text)
language sql stable security invoker set search_path = '' set statement_timeout = '3s'
as $$
  select asset.revision, member.role = 'owner', coalesce(fence.generation,0)::text
  from public.babies baby
  join public.family_members member on member.family_id = baby.family_id and member.user_id = p_user
  left join public.bebestat_child_photo_generations fence on fence.family_id=baby.family_id and fence.baby_id=baby.id
  left join public.bebestat_child_photo_assets asset
    on asset.family_id = baby.family_id and asset.baby_id = baby.id and asset.state = 'active'
  where baby.id = p_baby and baby.family_id = p_family and baby.archived_at is null;
$$;

create function public.bebestat_child_photo_lock_editor(p_user uuid, p_family uuid, p_baby uuid)
returns void
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
begin
  perform 1 from public.babies baby
  where baby.id = p_baby and baby.family_id = p_family and baby.archived_at is null
  for update;
  if not found then raise exception 'PHOTO_FORBIDDEN'; end if;
  perform 1 from public.family_members member
  where member.family_id = p_family and member.user_id = p_user and member.role = 'owner'
  for share;
  if not found then raise exception 'PHOTO_FORBIDDEN'; end if;
end
$$;

create function public.bebestat_child_photo_reserve(p_user uuid, p_family uuid, p_baby uuid, p_generation text)
returns uuid
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
declare current_generation bigint;
declare reserved_revision uuid;
begin
  perform public.bebestat_child_photo_lock_editor(p_user,p_family,p_baby);
  if (select count(*) from public.bebestat_child_photo_assets
      where family_id=p_family and baby_id=p_baby) >= 5 then
    raise exception 'PHOTO_BUSY';
  end if;
  select f.generation into current_generation from public.bebestat_child_photo_generations f
  where f.family_id=p_family and f.baby_id=p_baby;
  if p_generation is distinct from coalesce(current_generation,0)::text then raise exception 'PHOTO_CONFLICT'; end if;
  insert into public.bebestat_child_photo_assets (family_id,baby_id,editor_id,expected_generation,purge_after)
  values (p_family,p_baby,p_user,coalesce(current_generation,0),clock_timestamp() + interval '15 minutes')
  returning revision into reserved_revision;
  return reserved_revision;
end
$$;

create function public.bebestat_child_photo_publish(
  p_user uuid, p_family uuid, p_baby uuid, p_revision uuid
) returns void
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
declare current_generation bigint;
declare reserved public.bebestat_child_photo_assets%rowtype;
begin
  perform public.bebestat_child_photo_lock_editor(p_user,p_family,p_baby);
  select a.* into reserved from public.bebestat_child_photo_assets a
  where a.revision=p_revision and a.family_id=p_family and a.baby_id=p_baby and a.editor_id=p_user
    and a.state='pending' and a.created_at > clock_timestamp() - interval '1 minute'
  for update;
  if not found then raise exception 'PHOTO_CONFLICT'; end if;
  select f.generation into current_generation from public.bebestat_child_photo_generations f
  where f.family_id=p_family and f.baby_id=p_baby;
  if coalesce(current_generation,0) <> reserved.expected_generation then raise exception 'PHOTO_CONFLICT'; end if;
  update public.bebestat_child_photo_assets
    set state='retired', editor_id=null, expected_generation=0, purge_after=clock_timestamp()
    where family_id=p_family and baby_id=p_baby and state='active';
  update public.bebestat_child_photo_assets
    set state='active', editor_id=null, expected_generation=0, purge_after=null
    where revision=p_revision;
  perform public.bebestat_child_photo_advance(p_family,p_baby);
end
$$;

create function public.bebestat_child_photo_clear(p_user uuid, p_family uuid, p_baby uuid, p_generation text)
returns void
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
declare current_generation bigint;
begin
  perform public.bebestat_child_photo_lock_editor(p_user,p_family,p_baby);
  select f.generation into current_generation from public.bebestat_child_photo_generations f
  where f.family_id=p_family and f.baby_id=p_baby;
  if p_generation is distinct from coalesce(current_generation,0)::text then raise exception 'PHOTO_CONFLICT'; end if;
  update public.bebestat_child_photo_assets
    set state='retired', editor_id=null, expected_generation=0, purge_after=coalesce(purge_after,clock_timestamp())
  where family_id=p_family and baby_id=p_baby and state in ('active','pending');
  perform public.bebestat_child_photo_advance(p_family,p_baby);
end
$$;

create function public.bebestat_child_photo_retire_on_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if TG_OP = 'UPDATE' then
    if new.archived_at is null or old.archived_at is not null then return null; end if;
  end if;
  update public.bebestat_child_photo_assets
    set state='retired', editor_id=null, expected_generation=0, purge_after=coalesce(purge_after,clock_timestamp())
  where family_id=old.family_id and baby_id=old.id and state in ('active','pending');
  perform public.bebestat_child_photo_advance(old.family_id,old.id);
  return null;
end
$$;

create trigger bebestat_child_photo_retire
after update of archived_at or delete on public.babies
for each row execute function public.bebestat_child_photo_retire_on_archive();

-- Every expired asset is already unpublishable (pending publication window
-- 60s; cleanup grace 15 minutes). A crash never re-exposes an old key. An
-- asset UUID is never reused. A worker may only ack once Storage API removal
-- confirms success; repeated cleanup removes that immutable old revision.
create function public.bebestat_child_photo_purge_candidates()
returns table (family_id uuid, baby_id uuid, revision uuid)
language sql stable security invoker set search_path = '' set statement_timeout = '3s'
as $$
  select a.family_id,a.baby_id,a.revision from public.bebestat_child_photo_assets a
  where a.purge_after <= now() and a.state <> 'active'
  order by a.purge_after,a.revision limit 16;
$$;

revoke execute on function
  public.bebestat_child_photo_view(uuid,uuid,uuid),
  public.bebestat_child_photo_advance(uuid,uuid),
  public.bebestat_child_photo_lock_editor(uuid,uuid,uuid),
  public.bebestat_child_photo_reserve(uuid,uuid,uuid,text),
  public.bebestat_child_photo_publish(uuid,uuid,uuid,uuid),
  public.bebestat_child_photo_clear(uuid,uuid,uuid,text),
  public.bebestat_child_photo_purge_candidates(),
  public.bebestat_child_photo_retire_on_archive()
from public, anon, authenticated;
grant execute on function
  public.bebestat_child_photo_view(uuid,uuid,uuid),
  public.bebestat_child_photo_advance(uuid,uuid),
  public.bebestat_child_photo_lock_editor(uuid,uuid,uuid),
  public.bebestat_child_photo_reserve(uuid,uuid,uuid,text),
  public.bebestat_child_photo_publish(uuid,uuid,uuid,uuid),
  public.bebestat_child_photo_clear(uuid,uuid,uuid,text),
  public.bebestat_child_photo_purge_candidates()
to service_role;

commit;

