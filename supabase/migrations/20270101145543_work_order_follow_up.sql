-- A receipt is a deliberate shop update. Keep the same requestor audience,
-- notification preferences, actor exclusion and per-order write lock.
alter table public.work_order_milestones drop constraint if exists work_order_milestones_milestone_check;
alter table public.work_order_milestones add constraint work_order_milestones_milestone_check
  check (milestone in ('viewed','accepted','scheduled','part_ordered','waiting_for_part','parts_received'));

create or replace function repair_desk.notify_work_order(
  job uuid, actor uuid, events text[], milestone text default null
) returns void language sql set search_path = '' as $$
  with ticket as (
    select w.id, w.organization_id, w.created_by, w.assignee_id, w.title,
      (w.has_pm or starts_with(w.title, '[PM request] ')) as is_pm,
      e.team_id, e.name as machine
    from public.work_orders w
    join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
    where w.id = job and not w.is_historical and service_passport.is_live_equipment(e.id)
  )
  insert into public.notifications(organization_id, user_id, type, title, message, data)
  select w.organization_id, om.user_id,
    case when milestone is null then 'work_order_' || chosen.event else 'work_order_request' end,
    case when w.is_pm then 'PM request' else 'Work order' end || ' ' ||
      case milestone
        when 'viewed' then 'viewed by the shop'
        when 'scheduled' then 'scheduled'
        when 'part_ordered' then '· Part ordered'
        when 'waiting_for_part' then '· Waiting for a part'
        when 'parts_received' then '· Parts received'
        else case
          when 'accepted' = any(events) and 'assigned' = any(events) then 'accepted and assigned'
          when chosen.event = 'assigned' and om.user_id = w.assignee_id then 'assigned to you'
          else replace(chosen.event, '_', ' ') end
      end,
    repair_desk.service_text(w.title || ' — ' || w.machine),
    jsonb_build_object('work_order_id', w.id, 'team_id', w.team_id, 'has_pm', w.is_pm)
      || case when milestone is null then '{}'::jsonb else jsonb_build_object('milestone', milestone) end
  from ticket w
  join public.organization_members om on om.organization_id = w.organization_id and om.status = 'active'
  left join public.team_members tm on tm.team_id = w.team_id and tm.user_id = om.user_id
  left join public.notification_settings ns on ns.organization_id = w.organization_id
    and ns.team_id = w.team_id and ns.user_id = om.user_id
  cross join lateral (
    select event from unnest(events) with ordinality as candidates(event, priority)
    where case
      when ns.id is not null then ns.enabled and ns.statuses @> to_jsonb(array[event])
      else om.user_id = w.created_by
        or (event = 'submitted' and (om.role in ('owner','admin') or tm.role = 'manager'))
        or (event = 'assigned' and om.user_id = w.assignee_id)
      end
    order by priority limit 1
  ) chosen
  where actor is not null and om.user_id <> actor
    and (om.role in ('owner','admin') or tm.role in ('manager','technician')
      or (tm.role = 'requestor' and om.user_id = w.created_by))
    and (milestone is null or om.user_id = w.created_by);
$$;

create or replace function repair_desk.record_work_order_milestone(
  p_organization_id uuid, p_work_order_id uuid, p_milestone text, p_scheduled_for timestamptz
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  author uuid;
  awaiting_acceptance boolean;
  previous public.work_order_milestones;
begin
  select w.created_by, w.status = 'submitted' into author, awaiting_acceptance
  from public.work_orders w
  join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
  where w.id = p_work_order_id and w.organization_id = p_organization_id
    and w.status not in ('completed','cancelled') and not w.is_historical
    and service_passport.is_live_equipment(e.id)
    and exists (
      select 1 from public.organization_members om
      left join public.team_members tm on tm.team_id = e.team_id and tm.user_id = om.user_id
      where om.user_id = actor and om.organization_id = w.organization_id and om.status = 'active'
        and (om.role in ('owner','admin') or tm.role in ('manager','technician'))
    )
  for update of w;
  if not found then
    raise exception 'Work order unavailable' using errcode = '42501';
  end if;

  if p_milestone is null or p_milestone not in ('viewed','scheduled','part_ordered','waiting_for_part','parts_received')
    or (p_milestone = 'scheduled') <> (p_scheduled_for is not null)
    or not isfinite(p_scheduled_for) or p_scheduled_for <= clock_timestamp() then
    raise exception 'Invalid work order update' using errcode = '22023';
  end if;
  if awaiting_acceptance and p_milestone <> 'viewed' then
    raise exception 'Accept or assign this request before sharing an update' using errcode = '22023';
  end if;
  if p_milestone = 'viewed' and actor = author then
    return false;
  end if;

  select m.* into previous from public.work_order_milestones m
  where m.organization_id = p_organization_id and m.work_order_id = p_work_order_id
    and (m.milestone = p_milestone or
      (m.milestone in ('part_ordered','waiting_for_part','parts_received') and p_milestone in ('part_ordered','waiting_for_part','parts_received')))
  order by m.created_at desc,m.id desc limit 1;
  if previous.milestone = p_milestone and previous.scheduled_for is not distinct from p_scheduled_for then
    return false;
  end if;

  -- A second confirmation is a harmless retry above. With no earlier
  -- parts order or wait there is nothing to receive.
  if p_milestone='parts_received' and previous.id is null then
    raise exception 'Record a parts order or wait before confirming receipt' using errcode='22023';
  end if;

  insert into public.work_order_milestones(organization_id, work_order_id, milestone, scheduled_for)
  values (p_organization_id, p_work_order_id, p_milestone, p_scheduled_for);

  perform repair_desk.notify_work_order(p_work_order_id, actor, array['updates'], p_milestone);
  return true;
end;
$$;

-- Dispatchers may plan a private check. This table never feeds the customer
-- timeline, the work order update trigger or the notification queue.
create table if not exists repair_desk.work_order_follow_up_checks (
  work_order_id uuid not null,
  organization_id uuid not null,
  episode text not null,
  revision uuid not null default gen_random_uuid(),
  next_check_at timestamptz check (isfinite(next_check_at)),
  primary key (work_order_id, organization_id),
  foreign key (work_order_id, organization_id) references public.work_orders(id, organization_id) on delete cascade
);

alter table repair_desk.work_order_follow_up_checks enable row level security;
revoke all on repair_desk.work_order_follow_up_checks from public, anon, authenticated, service_role;
grant select on repair_desk.work_order_follow_up_checks to authenticated;

drop policy if exists read_dispatch_checks on repair_desk.work_order_follow_up_checks;
create policy read_dispatch_checks on repair_desk.work_order_follow_up_checks for select to authenticated
using (exists (
  select 1 from public.work_orders w
  cross join lateral repair_desk.planning_labels(w.organization_id,w.equipment_id,w.title) labels
  where w.organization_id=work_order_follow_up_checks.organization_id
    and w.id=work_order_follow_up_checks.work_order_id and not w.is_historical
    and w.status in ('accepted','assigned','in_progress','on_hold')
));

-- The hold and the parts wait are independent. Only a receipt ends the
-- current run of parts notices. Visits and unrelated updates never reset it.
create or replace view public.work_orders_needing_follow_up
with (security_invoker = true) as
with active as (
  select w.organization_id, e.team_id, w.id, labels.title, labels.equipment_name, w.assignee_id,
    (w.has_pm or starts_with(w.title,'[PM request] ')) as has_pm,
    w.status='on_hold' as on_hold,
    -- Keep open waits across holds. A prior hold's receipt belongs only in history.
    case when parts.milestone='parts_received' and parts.created_at < held.changed_at
      then null else parts.milestone end as parts_state,
    least(parts.opened_at, case when w.status='on_hold' then coalesce(held.changed_at,w.created_date) end) as since_at,
    w.status='on_hold' and held.id is null as since_estimated,
    -- Keep the count after resuming so a parts-only date from before a
    -- hold cannot come back. It also distinguishes holds with tied times.
    concat_ws(':',w.id,e.id,coalesce(e.team_id::text,'-'),
      case when w.status='on_hold' then coalesce(held.id::text,'initial') else '-' end,
      coalesce(held.occurrences,0),coalesce(parts.id::text,'-')) as episode
  from public.work_orders w
  join public.equipment e on e.id=w.equipment_id and e.organization_id=w.organization_id
  cross join lateral repair_desk.planning_labels(w.organization_id,e.id,w.title) labels
  left join lateral (
    select h.id,h.changed_at,count(*) over () as occurrences
    from public.work_order_status_history h
    where h.work_order_id=w.id and h.new_status='on_hold'
    order by h.changed_at desc,h.id desc limit 1
  ) held on true
  left join lateral (
    select p.id,p.milestone,p.created_at,min(p.created_at) filter (where p.receipts=0) over () as opened_at
    from (
      select m.id,m.milestone,m.created_at,
        count(*) filter (where m.milestone='parts_received') over (order by m.created_at desc,m.id desc) as receipts
      from public.work_order_milestones m
      where m.organization_id=w.organization_id and m.work_order_id=w.id
        and m.milestone in ('part_ordered','waiting_for_part','parts_received')
    ) p
    order by p.created_at desc,p.id desc limit 1
  ) parts on true
  where not w.is_historical and w.status in ('accepted','assigned','in_progress','on_hold')
    and (w.status='on_hold' or parts.milestone in ('part_ordered','waiting_for_part'))
), checks as (
  select a.organization_id, a.team_id, a.id, a.title, a.equipment_name, a.assignee_id, a.has_pm,
    a.on_hold, a.parts_state, a.since_at, a.since_estimated, c.next_check_at,
    c.next_check_at is null or c.next_check_at <= now() as needs_check,
    coalesce(c.next_check_at,a.since_at) as sort_at,
    a.episode || '|' || coalesce(c.revision::text,'new') as follow_up_key
  from active a
  left join repair_desk.work_order_follow_up_checks c
    on c.work_order_id=a.id and c.organization_id=a.organization_id and c.episode=a.episode
)
select checks.*, count(*) filter (where needs_check) over (partition by organization_id) as due_count
from checks
order by sort_at,id;

revoke all on public.work_orders_needing_follow_up from public, anon, authenticated, service_role;
grant select on public.work_orders_needing_follow_up to authenticated;

-- Serialize alongside status writes and milestone recording. A key belongs
-- to one job, one set of active reasons and one saved revision. Reject a stale
-- screen instead of moving a newer wait out of the due count.
create or replace function repair_desk.set_work_order_follow_up(
  p_organization_id uuid, p_work_order_id uuid, p_follow_up_key text, p_next_check_at timestamptz
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_key text;
  current_check timestamptz;
begin
  perform 1 from public.work_orders w
  cross join lateral repair_desk.planning_labels(w.organization_id,w.equipment_id,w.title) labels
  where w.organization_id=p_organization_id and w.id=p_work_order_id and not w.is_historical
  for update of w;
  if not found then
    raise exception 'Work order unavailable' using errcode='42501';
  end if;
  select f.follow_up_key,f.next_check_at into current_key,current_check
  from public.work_orders_needing_follow_up f
  where f.organization_id=p_organization_id and f.id=p_work_order_id;
  if not found or current_key is distinct from p_follow_up_key then
    raise exception 'Follow-up changed. Refresh and try again.' using errcode='40001';
  end if;
  if p_next_check_at is not null and (not isfinite(p_next_check_at) or p_next_check_at <= clock_timestamp()) then
    raise exception 'Choose a future check time' using errcode='22023';
  end if;
  if current_check is not distinct from p_next_check_at then
    return false;
  end if;
  insert into repair_desk.work_order_follow_up_checks(work_order_id,organization_id,episode,next_check_at)
  values (p_work_order_id,p_organization_id,split_part(current_key,'|',1),p_next_check_at)
  on conflict (work_order_id, organization_id) do update set
    episode=excluded.episode, next_check_at=excluded.next_check_at, revision=excluded.revision;
  return true;
end;
$$;

create or replace function public.set_work_order_follow_up(
  p_organization_id uuid, p_work_order_id uuid, p_follow_up_key text, p_next_check_at timestamptz default null
) returns boolean language sql set search_path = '' as $$
  select repair_desk.set_work_order_follow_up(p_organization_id,p_work_order_id,p_follow_up_key,p_next_check_at)
$$;

revoke all on function repair_desk.set_work_order_follow_up(uuid,uuid,text,timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.set_work_order_follow_up(uuid,uuid,text,timestamptz) from public, anon, authenticated, service_role;
-- rpc-authenticated-grant-allowed: set_work_order_follow_up
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.set_work_order_follow_up(uuid,uuid,text,timestamptz) TO authenticated;
-- rpc-authenticated-grant-allowed: set_work_order_follow_up
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.set_work_order_follow_up(uuid,uuid,text,timestamptz) TO authenticated;

notify pgrst, 'reload schema';
