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

create policy bebestat_child_photo_bucket_server_only
on storage.buckets as restrictive for all to anon, authenticated
using (id <> 'bebestat-child-photos')
with check (id <> 'bebestat-child-photos');

create table public.bebestat_child_photo_assets (
  revision uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  baby_id uuid not null,
  editor_id uuid,
  expected_generation bigint not null default 0,
  state text not null default 'pending' check (state in ('pending','active','retired')),
  created_at timestamptz not null default clock_timestamp(),
  purge_after timestamptz,
  upload_started boolean not null default false,
  upload_confirmed boolean not null default false,
  cleanup_attempts smallint not null default 0 check (cleanup_attempts between 0 and 6),
  cleanup_claim uuid,
  check ((state = 'active') = (purge_after is null))
);
-- Intentionally no FK cascade: existing archived/deleted family and child rows
-- must not remove the solely server-owned cleanup record for the asset.
create unique index bebestat_child_photo_active
on public.bebestat_child_photo_assets(family_id, baby_id) where state = 'active';
create index bebestat_child_photo_assets_child
on public.bebestat_child_photo_assets(family_id,baby_id);
create index bebestat_child_photo_admission
on public.bebestat_child_photo_assets(family_id,baby_id) where cleanup_attempts < 6;
create index bebestat_child_photo_due
on public.bebestat_child_photo_assets(purge_after) where purge_after is not null and cleanup_attempts < 6;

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
  if exists (
    select 1
    from public.bebestat_child_photo_assets
    where family_id=p_family and baby_id=p_baby and cleanup_attempts < 6
    having count(*) >= 64 or count(*) filter (
      where upload_confirmed or created_at > clock_timestamp() - interval '1 minute'
    ) >= 5
  ) then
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

-- Authorization to send bytes is single-use. A reservation that never
-- advanced to this state cannot have started a Storage operation.
create function public.bebestat_child_photo_begin_upload(
  p_user uuid, p_family uuid, p_baby uuid, p_revision uuid
) returns void
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
begin
  perform public.bebestat_child_photo_lock_editor(p_user,p_family,p_baby);
  update public.bebestat_child_photo_assets a
  set upload_started = true
  where a.revision=p_revision and a.family_id=p_family and a.baby_id=p_baby and a.editor_id=p_user
    and a.state='pending' and not a.upload_started and a.cleanup_claim is null
    and a.created_at > clock_timestamp() - interval '1 minute' and a.purge_after > clock_timestamp()
    and a.expected_generation=coalesce((
      select f.generation from public.bebestat_child_photo_generations f where f.family_id=p_family and f.baby_id=p_baby
    ),0);
  if not found then raise exception 'PHOTO_CONFLICT'; end if;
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
    and a.state='pending' and a.upload_started and a.cleanup_claim is null
    and a.created_at > clock_timestamp() - interval '1 minute'
  for update;
  if not found then raise exception 'PHOTO_CONFLICT'; end if;
  select f.generation into current_generation from public.bebestat_child_photo_generations f
  where f.family_id=p_family and f.baby_id=p_baby;
  if coalesce(current_generation,0) <> reserved.expected_generation then raise exception 'PHOTO_CONFLICT'; end if;
  update public.bebestat_child_photo_assets
    set state='retired', editor_id=null, expected_generation=0, purge_after=clock_timestamp()
    where family_id=p_family and baby_id=p_baby and state='active';
  update public.bebestat_child_photo_assets
    set state='active', editor_id=null, expected_generation=0, purge_after=null, upload_confirmed=true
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

-- A pending upload can no longer publish after one minute. Give it at least
-- 15 minutes before cleanup begins. Keep ambiguous rows after the final
-- claim so an operator can recover them without recurring automatic probes.
create function public.bebestat_child_photo_claim_cleanup(p_claim uuid)
returns table (family_id uuid, baby_id uuid, revision uuid)
language sql volatile security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
  with candidates as (
    select a.revision from public.bebestat_child_photo_assets a
    where p_claim is not null and a.purge_after <= now() and a.state <> 'active' and a.cleanup_attempts < 6
    order by a.purge_after, a.revision
    limit 8
    for update skip locked
  )
  update public.bebestat_child_photo_assets a
  set cleanup_claim=p_claim, cleanup_attempts=a.cleanup_attempts + 1,
      purge_after=now() + case when a.upload_started and not a.upload_confirmed then interval '1 hour' else interval '5 minutes' end
  from candidates c where a.revision=c.revision
  returning a.family_id, a.baby_id, a.revision;
$$;

create function public.bebestat_child_photo_finish_cleanup(p_claim uuid, p_observed uuid[], p_absent uuid[])
returns integer
language plpgsql security invoker set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
declare removed_count integer;
begin
  if p_claim is null or p_observed is null or p_absent is null
    or cardinality(p_observed) > 8 or cardinality(p_absent) > 8 then
    raise exception 'PHOTO_CLEANUP_BAD_CLAIM';
  end if;

  -- Preserve a positive Storage observation even if the absence probe
  -- timed out. Only observations matching this bounded claim are recorded.
  update public.bebestat_child_photo_assets a
  set upload_confirmed=true
  where a.cleanup_claim=p_claim and a.state <> 'active' and a.upload_started
    and a.revision=any(p_observed);

  delete from public.bebestat_child_photo_assets a
  where a.cleanup_claim=p_claim and a.state <> 'active' and a.revision=any(p_absent)
    and (not a.upload_started or a.upload_confirmed);
  get diagnostics removed_count = row_count;
  return removed_count;
end;
$$;

-- Provision explicitly after the clean-up route and secret exist. The
-- migration itself does not create a scheduled job.
create function public.configure_bebestat_child_photo_cleanup()
returns void
language plpgsql security definer set search_path = '' set statement_timeout = '5s' set lock_timeout = '2s'
as $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets
    where name='bebestat_app_url' and decrypted_secret in ('https://bebestat.vercel.app', 'https://bebestat.vercel.app/')
  ) or not exists (
    select 1 from vault.decrypted_secrets
    where name='bebestat_child_photo_cleanup_secret' and length(decrypted_secret) between 32 and 1000
  ) then
    raise exception 'PHOTO_CLEANUP_CONFIG_MISSING';
  end if;

  perform cron.schedule(
    'bebestat-child-photo-cleanup',
    '*/5 * * * *',
    $job$
      select net.http_post(
        url := 'https://bebestat.vercel.app/api/internal/child-photo-cleanup',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='bebestat_child_photo_cleanup_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 18000
      )
    $job$
  );
end;
$$;

revoke execute on function
  public.bebestat_child_photo_view(uuid,uuid,uuid),
  public.bebestat_child_photo_advance(uuid,uuid),
  public.bebestat_child_photo_lock_editor(uuid,uuid,uuid),
  public.bebestat_child_photo_reserve(uuid,uuid,uuid,text),
  public.bebestat_child_photo_begin_upload(uuid,uuid,uuid,uuid),
  public.bebestat_child_photo_publish(uuid,uuid,uuid,uuid),
  public.bebestat_child_photo_clear(uuid,uuid,uuid,text),
  public.bebestat_child_photo_claim_cleanup(uuid),
  public.bebestat_child_photo_finish_cleanup(uuid,uuid[],uuid[]),
  public.configure_bebestat_child_photo_cleanup(),
  public.bebestat_child_photo_retire_on_archive()
from public, anon, authenticated;
grant execute on function
  public.bebestat_child_photo_view(uuid,uuid,uuid),
  public.bebestat_child_photo_advance(uuid,uuid),
  public.bebestat_child_photo_lock_editor(uuid,uuid,uuid),
  public.bebestat_child_photo_reserve(uuid,uuid,uuid,text),
  public.bebestat_child_photo_begin_upload(uuid,uuid,uuid,uuid),
  public.bebestat_child_photo_publish(uuid,uuid,uuid,uuid),
  public.bebestat_child_photo_clear(uuid,uuid,uuid,text),
  public.bebestat_child_photo_claim_cleanup(uuid),
  public.bebestat_child_photo_finish_cleanup(uuid,uuid[],uuid[]),
  public.configure_bebestat_child_photo_cleanup()
to service_role;

commit;
