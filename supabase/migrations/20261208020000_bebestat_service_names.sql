-- Rename settings without placing secret values in migration text or replacing their IDs.
do $$
declare
  secret record;
  job record;
  canonical_name text;
begin
  for secret in select id, name from vault.secrets
    where name in ('haruwa_app_url', 'haruwa_notification_cron_secret')
  loop
    perform vault.update_secret(secret.id, new_name => replace(secret.name, 'haruwa_', 'bebestat_'));
  end loop;

  for job in select jobid, jobname, schedule, command, database, username, active
    from cron.job
    where jobname in ('haruwa-feeding-notifications', 'haruwa-feeding-notification-cleanup')
  loop
    canonical_name := replace(job.jobname, 'haruwa-', 'bebestat-');
    if exists (select 1 from cron.job existing where existing.jobname = canonical_name and existing.username = job.username) then
      raise exception 'BEBESTAT_NOTIFICATION_JOB_NAME_ALREADY_EXISTS';
    end if;
    perform cron.schedule_in_database(
      canonical_name,
      job.schedule,
      replace(replace(job.command, 'haruwa_app_url', 'bebestat_app_url'),
        'haruwa_notification_cron_secret', 'bebestat_notification_cron_secret'),
      job.database,
      case when job.username = current_user then null else job.username end,
      job.active
    );
    perform cron.unschedule(job.jobid);
  end loop;
end;
$$;

create or replace function public.configure_feeding_notification_jobs()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job record;
  app_url text;
  cron_secret text;
begin
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'bebestat_app_url';
  select decrypted_secret into cron_secret from vault.decrypted_secrets where name = 'bebestat_notification_cron_secret';
  if app_url is null or cron_secret is null then
    raise exception 'BEBESTAT_NOTIFICATION_SECRETS_MISSING';
  end if;

  for job in select jobid from cron.job where jobname in ('bebestat-feeding-notifications', 'bebestat-feeding-notification-cleanup') loop
    perform cron.unschedule(job.jobid);
  end loop;

  perform cron.schedule(
    'bebestat-feeding-notifications',
    '* * * * *',
    $job$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'bebestat_app_url'), '/') || '/api/internal/feeding-notifications',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bebestat_notification_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000
      )
    $job$
  );
  perform cron.schedule(
    'bebestat-feeding-notification-cleanup',
    '17 3 * * *',
    $job$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'bebestat_app_url'), '/') || '/api/internal/feeding-notifications?cleanup=1',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bebestat_notification_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000
      )
    $job$
  );
end;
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
  onboarding_role text := coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'bebestat_onboarding'),
    (select auth.jwt() -> 'app_metadata' ->> 'haruwa_onboarding'),
    ''
  );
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

-- Old signed sessions keep their claim until refresh. Preserve canonical metadata if it exists.
update auth.users
set raw_app_meta_data = (raw_app_meta_data - 'haruwa_onboarding') ||
  case when raw_app_meta_data ->> 'bebestat_onboarding' is not null then '{}'::jsonb
    else jsonb_build_object('bebestat_onboarding', raw_app_meta_data -> 'haruwa_onboarding')
  end
where raw_app_meta_data ? 'haruwa_onboarding';

notify pgrst, 'reload schema';
