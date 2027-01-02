-- A request stays visible in the work order even when the submitter or the shop
-- opts out of alerts. A due date, a status change or an inventory movement does
-- not establish that somebody opened the request, booked a visit or ordered a part.
create table if not exists public.work_order_milestones (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  work_order_id uuid not null,
  milestone text not null check (milestone in ('viewed','accepted','scheduled','part_ordered','waiting_for_part')),
  scheduled_for timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (work_order_id, organization_id) references public.work_orders(id, organization_id) on delete cascade,
  check ((milestone = 'scheduled') = (scheduled_for is not null)),
  check (isfinite(scheduled_for))
);

create unique index if not exists work_order_first_milestones
  on public.work_order_milestones(work_order_id, milestone) where milestone in ('viewed','accepted');
create index if not exists work_order_milestones_timeline
  on public.work_order_milestones(work_order_id, organization_id, created_at desc);

alter table public.work_order_milestones enable row level security;
revoke all on public.work_order_milestones from public, anon, authenticated;
grant select on public.work_order_milestones to authenticated;

-- The parent query applies equipment visibility as well as the organization
-- check. Other requestors and viewers on the same team do not share a timeline.
drop policy if exists read_work_order_milestones on public.work_order_milestones;
create policy read_work_order_milestones on public.work_order_milestones
  for select to authenticated using (exists (
    select 1 from public.work_orders w
    where w.id = work_order_milestones.work_order_id
      and w.organization_id = work_order_milestones.organization_id
      and (w.created_by = (select auth.uid())
        or public.can_access_work_order_costs(w.id, (select auth.uid())))
  ));

-- Settings must describe the same default audience as delivery. A technician
-- who is also the shop owner receives the owner's submission alerts.
create or replace function public.get_user_teams_for_notifications(user_uuid uuid)
returns table(organization_id uuid, organization_name text, team_id uuid, team_name text, user_role text, has_access boolean)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, t.id, t.name,
    case when om.role in ('owner','admin') then om.role else tm.role::text end, true
  from public.organization_members om
  join public.organizations o on o.id = om.organization_id
  join public.teams t on t.organization_id = o.id
  left join public.team_members tm on tm.team_id = t.id and tm.user_id = om.user_id
  where om.user_id = user_uuid and user_uuid = auth.uid() and om.status = 'active'
    and (om.role in ('owner','admin') or tm.role in ('manager','technician','requestor'))
  order by o.name, t.name;
$$;

-- One status write can both accept and assign a job. Pick at most one matching
-- event per recipient. A saved team preference always overrides the defaults.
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
revoke all on function repair_desk.notify_work_order(uuid, uuid, text[], text) from public, anon, authenticated;

-- Keep the service-only single-status entry point and the trigger on the same
-- recipient rules.
create or replace function public.create_work_order_notifications(
  work_order_uuid uuid, new_status text, changed_by_user_id uuid
) returns void language sql security definer set search_path = '' as $$
  select repair_desk.notify_work_order(work_order_uuid, changed_by_user_id, array[new_status])
$$;

create or replace function public.log_work_order_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  events text[] := '{}';
begin
  if current_setting('equipqr.skip_work_order_status_log', true) = 'true' then
    return new;
  end if;

  -- Creation is already represented by created_date. Preserve the existing
  -- status history and historical timeline behavior on changes.
  if tg_op = 'UPDATE' and old.status is distinct from new.status then
    if not exists (
      select 1 from public.work_order_status_history
      where work_order_id = new.id and old_status is null and new_status = new.status
    ) then
      insert into public.work_order_status_history(work_order_id, old_status, new_status, changed_by, reason)
      values (new.id, old.status, new.status, actor, 'Status updated');
    end if;
  end if;

  if actor is null or new.is_historical
     or (tg_op = 'INSERT' and new.status in ('completed','cancelled')) then
    return new;
  end if;

  if tg_op = 'INSERT' or old.status is distinct from new.status then
    events := array[new.status::text];
  end if;
  if new.assignee_id is not null and new.status not in ('completed','cancelled')
     and not ('assigned' = any(events))
     and (tg_op = 'INSERT' or old.assignee_id is distinct from new.assignee_id) then
    events := array_append(events, 'assigned');
  end if;
  -- The editable acceptance_date can be restamped or cleared on reassignment.
  -- Keep the first transition even when acceptance and assignment are one action.
  if tg_op = 'UPDATE' and old.status = 'submitted'
     and (new.status in ('accepted','assigned') or (new.status = 'in_progress' and new.acceptance_date is not null)) then
    insert into public.work_order_milestones(organization_id, work_order_id, milestone)
    values (new.organization_id, new.id, 'accepted')
    on conflict do nothing;
    if new.status <> 'accepted' then
      events := array_append(events, 'accepted');
    end if;
  end if;

  if cardinality(events) > 0 then
    perform repair_desk.notify_work_order(new.id, actor, events);
  end if;
  return new;
end;
$$;

create or replace trigger work_order_status_change_trigger
after insert or update of status, assignee_id on public.work_orders
for each row execute function public.log_work_order_status_change();

-- An open detail screen can retry or be visible in two tabs. Serialize on the
-- ticket and ignore the same view, appointment or parts update twice. A new
-- appointment or changed parts situation remains a separate historical fact.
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

  if p_milestone is null or p_milestone not in ('viewed','scheduled','part_ordered','waiting_for_part')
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
      (m.milestone in ('part_ordered','waiting_for_part') and p_milestone in ('part_ordered','waiting_for_part')))
  order by m.created_at desc limit 1;
  if previous.milestone = p_milestone and previous.scheduled_for is not distinct from p_scheduled_for then
    return false;
  end if;

  insert into public.work_order_milestones(organization_id, work_order_id, milestone, scheduled_for)
  values (p_organization_id, p_work_order_id, p_milestone, p_scheduled_for);

  perform repair_desk.notify_work_order(p_work_order_id, actor, array['updates'], p_milestone);
  return true;
end;
$$;

create or replace function public.record_work_order_milestone(
  p_organization_id uuid, p_work_order_id uuid, p_milestone text, p_scheduled_for timestamptz default null
) returns boolean language sql set search_path = '' as $$
  select repair_desk.record_work_order_milestone(p_organization_id, p_work_order_id, p_milestone, p_scheduled_for)
$$;

revoke all on function repair_desk.record_work_order_milestone(uuid,uuid,text,timestamptz) from public, anon;
revoke all on function public.record_work_order_milestone(uuid,uuid,text,timestamptz) from public, anon;
-- rpc-authenticated-grant-allowed: record_work_order_milestone
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.record_work_order_milestone(uuid,uuid,text,timestamptz) TO authenticated;
-- rpc-authenticated-grant-allowed: record_work_order_milestone
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.record_work_order_milestone(uuid,uuid,text,timestamptz) TO authenticated;
notify pgrst, 'reload schema';
