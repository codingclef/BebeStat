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
      and not (latest.method = 'BREAST' and (latest.ended_at is null or latest.ended_at >= latest.notify_at))
      and not exists (
        select 1
        from public.feeding_notification_deliveries delivery
        where delivery.subscription_id = subscription.id
          and delivery.care_event_id = latest.care_event_id
      )
    order by latest.notify_at, subscription.id
    limit greatest(0, least(coalesce(p_limit, 0), 100))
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
    limit greatest(0, least(coalesce(p_limit, 0), 500))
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
    limit greatest(0, least(coalesce(p_limit, 0), 500))
  )
  delete from public.push_subscriptions subscription
  using expired
  where subscription.id = expired.id;
  get diagnostics subscription_count = row_count;

  return query select delivery_count, subscription_count;
end;
$$;
