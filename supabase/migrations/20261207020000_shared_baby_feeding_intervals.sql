create table public.baby_feeding_intervals (
  baby_id uuid not null references public.babies (id) on delete cascade,
  kind text not null check (kind in ('BREAST_MILK', 'FORMULA')),
  minutes smallint not null check (minutes between 30 and 480
    and (minutes % 15 = 0 or (minutes >= 60 and minutes % 10 = 0))),
  edited_at timestamptz not null,
  edit_id uuid not null,
  primary key (baby_id, kind)
);

alter table public.baby_feeding_intervals enable row level security;
revoke all on public.baby_feeding_intervals from anon, authenticated;
grant select on public.baby_feeding_intervals to authenticated;
create policy baby_feeding_intervals_select_family on public.baby_feeding_intervals
  for select to authenticated using (public.is_family_member(public.baby_family_id(baby_id)));

create function public.set_baby_feeding_interval(
  p_family_id uuid,
  p_baby_id uuid,
  p_kind text,
  p_minutes integer,
  p_edited_at timestamptz,
  p_edit_id uuid,
  p_initialize_only boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
set lock_timeout = '2s'
as $$
declare
  result public.baby_feeding_intervals;
begin
  if (select auth.uid()) is null or not public.is_family_member(p_family_id) then
    raise exception 'FAMILY_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_kind is null or p_kind not in ('BREAST_MILK', 'FORMULA')
    or p_minutes is null or p_minutes not between 30 and 480 or p_initialize_only is null
    or not ((p_minutes >= 60 and p_minutes % 10 = 0) or (p_initialize_only and p_minutes % 15 = 0))
    or p_edit_id is null or p_edited_at is null or not isfinite(p_edited_at)
    or p_edited_at > now() + interval '5 minutes' then
    return jsonb_build_object('outcome', 'INVALID');
  end if;

  perform 1 from public.babies where id = p_baby_id and family_id = p_family_id and archived_at is null for share;
  if not found then
    return jsonb_build_object('outcome', 'MISSING');
  end if;

  insert into public.baby_feeding_intervals as saved (baby_id, kind, minutes, edited_at, edit_id)
  values (p_baby_id, p_kind, p_minutes, p_edited_at, p_edit_id)
  on conflict (baby_id, kind) do update set
    minutes = excluded.minutes,
    edited_at = excluded.edited_at,
    edit_id = excluded.edit_id
  where not p_initialize_only and excluded.edit_id <> saved.edit_id
    and (excluded.edited_at, excluded.edit_id) > (saved.edited_at, saved.edit_id)
  returning * into result;

  if not found then
    select * into result from public.baby_feeding_intervals where baby_id = p_baby_id and kind = p_kind;
  end if;
  return jsonb_build_object('outcome', 'SAVED', 'interval', to_jsonb(result));
end;
$$;

revoke all on function public.set_baby_feeding_interval(uuid, uuid, text, integer, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.set_baby_feeding_interval(uuid, uuid, text, integer, timestamptz, uuid, boolean) to authenticated;

-- Keep the old scheduler available until the new app is deployed.
create function public.claim_due_feeding_notifications_v2(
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
      case when detail.method = 'BOTTLE' and detail.milk_type = 'FORMULA'
        then 'FORMULA' else 'BREAST_MILK' end as kind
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
  ), scheduled_feeding as (
    select latest.*, latest.occurred_at + make_interval(mins => coalesce(
      settings.minutes,
      case when latest.kind = 'FORMULA' then 180 else 150 end
    )) as notify_at
    from latest_feeding latest
    left join public.baby_feeding_intervals settings on settings.baby_id = latest.baby_id and settings.kind = latest.kind
  ), candidates as (
    select
      subscription.id as subscription_id,
      subscription.endpoint,
      subscription.p256dh,
      subscription.auth,
      subscription.locale,
      latest.*
    from scheduled_feeding latest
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

revoke all on function public.claim_due_feeding_notifications_v2(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_feeding_notifications_v2(integer, timestamptz) to service_role;
