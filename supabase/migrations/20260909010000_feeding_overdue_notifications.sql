create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  user_id uuid not null,
  endpoint text not null unique check (char_length(endpoint) between 1 and 2048 and endpoint like 'https://%'),
  p256dh text not null check (char_length(p256dh) between 1 and 256),
  auth text not null check (char_length(auth) between 1 and 256),
  locale text not null check (locale in ('ko', 'ja')),
  enabled_at timestamptz not null default now(),
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (family_id, user_id) references public.family_members(family_id, user_id) on delete cascade
);

create index push_subscriptions_active_family_idx
  on public.push_subscriptions(family_id)
  where disabled_at is null;

create table public.feeding_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  care_event_id uuid not null references public.care_events(id) on delete cascade,
  notify_at timestamptz not null,
  claimed_at timestamptz not null default now(),
  accepted_at timestamptz,
  status text not null default 'CLAIMED' check (status in ('CLAIMED', 'ACCEPTED', 'FAILED')),
  status_code integer,
  unique (subscription_id, care_event_id)
);

create index feeding_notification_deliveries_claimed_idx
  on public.feeding_notification_deliveries(claimed_at);

alter table public.push_subscriptions enable row level security;
alter table public.feeding_notification_deliveries enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.feeding_notification_deliveries from anon, authenticated;

create trigger push_subscriptions_set_updated_at
before update on public.push_subscriptions
for each row execute function public.set_updated_at();

create or replace function public.claim_due_feeding_notifications(
  p_limit integer default 25,
  p_now timestamptz default now()
)
returns table (
  delivery_id uuid,
  subscription_id uuid,
  care_event_id uuid,
  baby_id uuid,
  baby_name text,
  endpoint text,
  p256dh text,
  auth text,
  locale text,
  notify_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  with latest_feeding as (
    select distinct on (event.baby_id)
      event.id as care_event_id,
      event.baby_id,
      baby.family_id,
      baby.display_name as baby_name,
      event.occurred_at,
      event.ended_at,
      detail.method,
      detail.milk_type,
      event.occurred_at + case
        when detail.method = 'BOTTLE' and detail.milk_type = 'FORMULA' then interval '3 hours 30 minutes'
        else interval '3 hours'
      end as notify_at
    from public.care_events event
    join public.feeding_details detail on detail.event_id = event.id
    join public.babies baby on baby.id = event.baby_id and baby.archived_at is null
    where event.event_type = 'FEEDING'
      and event.deleted_at is null
      and event.occurred_at <= p_now
      and (
        detail.method = 'BREAST'
        or (detail.method = 'BOTTLE' and detail.milk_type in ('FORMULA', 'EXPRESSED_BREAST_MILK'))
      )
    order by event.baby_id, event.occurred_at desc, event.id desc
  ), candidates as (
    select
      subscription.id as subscription_id,
      subscription.endpoint,
      subscription.p256dh,
      subscription.auth,
      subscription.locale,
      latest.*
    from latest_feeding latest
    join public.push_subscriptions subscription
      on subscription.family_id = latest.family_id
      and subscription.disabled_at is null
      and subscription.enabled_at <= latest.notify_at
    where latest.notify_at > p_now - interval '1 hour'
      and latest.notify_at <= p_now
      and not (latest.method = 'BREAST' and latest.ended_at is null)
      and not exists (
        select 1
        from public.feeding_notification_deliveries delivery
        where delivery.subscription_id = subscription.id
          and delivery.care_event_id = latest.care_event_id
      )
    order by latest.notify_at, subscription.id
    limit greatest(0, least(p_limit, 100))
  ), claimed as (
    insert into public.feeding_notification_deliveries (
      subscription_id, care_event_id, notify_at, claimed_at
    )
    select candidate.subscription_id, candidate.care_event_id, candidate.notify_at, p_now
    from candidates candidate
    on conflict (subscription_id, care_event_id) do nothing
    returning id, subscription_id, care_event_id, notify_at
  )
  select
    claimed.id,
    claimed.subscription_id,
    claimed.care_event_id,
    candidate.baby_id,
    candidate.baby_name,
    candidate.endpoint,
    candidate.p256dh,
    candidate.auth,
    candidate.locale,
    claimed.notify_at
  from claimed
  join candidates candidate
    on candidate.subscription_id = claimed.subscription_id
    and candidate.care_event_id = claimed.care_event_id;
$$;

create or replace function public.cleanup_feeding_notification_data(
  p_limit integer default 500,
  p_now timestamptz default now()
)
returns table (deliveries_deleted integer, subscriptions_deleted integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  delivery_count integer;
  subscription_count integer;
begin
  with expired as (
    select id
    from public.feeding_notification_deliveries
    where claimed_at < p_now - interval '14 days'
    order by claimed_at
    limit greatest(0, least(p_limit, 500))
  )
  delete from public.feeding_notification_deliveries delivery
  using expired
  where delivery.id = expired.id;
  get diagnostics delivery_count = row_count;

  with expired as (
    select subscription.id
    from public.push_subscriptions subscription
    where subscription.disabled_at < p_now - interval '14 days'
      and not exists (
        select 1 from public.feeding_notification_deliveries delivery
        where delivery.subscription_id = subscription.id
      )
    order by subscription.disabled_at
    limit greatest(0, least(p_limit, 500))
  )
  delete from public.push_subscriptions subscription
  using expired
  where subscription.id = expired.id;
  get diagnostics subscription_count = row_count;

  return query select delivery_count, subscription_count;
end;
$$;

revoke all on function public.claim_due_feeding_notifications(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.cleanup_feeding_notification_data(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_feeding_notifications(integer, timestamptz) to service_role;
grant execute on function public.cleanup_feeding_notification_data(integer, timestamptz) to service_role;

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
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'haruwa_app_url';
  select decrypted_secret into cron_secret from vault.decrypted_secrets where name = 'haruwa_notification_cron_secret';
  if app_url is null or cron_secret is null then
    raise exception 'HARUWA_NOTIFICATION_SECRETS_MISSING';
  end if;

  for job in select jobid from cron.job where jobname in ('haruwa-feeding-notifications', 'haruwa-feeding-notification-cleanup') loop
    perform cron.unschedule(job.jobid);
  end loop;

  perform cron.schedule(
    'haruwa-feeding-notifications',
    '* * * * *',
    $job$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'haruwa_app_url'), '/') || '/api/internal/feeding-notifications',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'haruwa_notification_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000
      )
    $job$
  );
  perform cron.schedule(
    'haruwa-feeding-notification-cleanup',
    '17 3 * * *',
    $job$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'haruwa_app_url'), '/') || '/api/internal/feeding-notifications?cleanup=1',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'haruwa_notification_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000
      )
    $job$
  );
end;
$$;

revoke all on function public.configure_feeding_notification_jobs() from public, anon, authenticated;
grant execute on function public.configure_feeding_notification_jobs() to service_role;
