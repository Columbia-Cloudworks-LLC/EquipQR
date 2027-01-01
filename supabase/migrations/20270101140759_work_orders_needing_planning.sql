-- A manager can read only the equipment they manage. Admin RLS also allows
-- historical records, so check custody even for owners. Keep the underlying
-- custody reader and price scrubber private. This helper never reads a job.
create or replace function repair_desk.planning_labels(p_org uuid, p_equipment uuid, p_title text)
returns table (title text, equipment_name text)
language sql stable security definer
set search_path = ''
rows 1
as $$
  select repair_desk.service_text(p_title), repair_desk.service_text(e.name)
  from public.equipment e
  where e.id = p_equipment and e.organization_id = p_org
    and e.service_released_at is null and service_passport.is_live_equipment(e.id)
    and exists (
      select 1 from public.organization_members om
      where om.organization_id = e.organization_id and om.user_id = (select auth.uid())
        and om.status = 'active'
        and (om.role in ('owner', 'admin') or exists (
          select 1 from public.team_members tm
          join public.teams t on t.id = tm.team_id and t.organization_id = om.organization_id
          where tm.user_id = om.user_id and tm.team_id = e.team_id and tm.role = 'manager'
        ))
    )
$$;

revoke all on function repair_desk.planning_labels(uuid, uuid, text) from public, anon, authenticated, service_role;
-- rpc-authenticated-grant-allowed: planning_labels
-- rpc-allowlist: authenticatedPublicRpc
grant execute on function repair_desk.planning_labels(uuid, uuid, text) to authenticated;

-- Use caller RLS for orders, equipment and milestones. A new booking can
-- move a visit earlier, so use the last confirmation, not the latest date.
create or replace view public.work_orders_needing_planning
with (security_invoker = true) as
select
  w.organization_id,
  w.id,
  labels.title,
  labels.equipment_name,
  w.assignee_id,
  visit.scheduled_for,
  coalesce(visit.scheduled_for <= now(), false) as visit_passed,
  w.created_date,
  (w.has_pm or starts_with(w.title, '[PM request] ')) as has_pm,
  e.team_id
from public.work_orders w
join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
cross join lateral repair_desk.planning_labels(w.organization_id, e.id, w.title) labels
left join lateral (
  select m.scheduled_for
  from public.work_order_milestones m
  where m.work_order_id = w.id and m.organization_id = w.organization_id and m.milestone = 'scheduled'
  order by m.created_at desc, m.id desc
  limit 1
) visit on true
where w.status in ('accepted', 'assigned') and not w.is_historical
  and (w.assignee_id is null or visit.scheduled_for is null or visit.scheduled_for <= now())
order by w.created_date, w.id;

revoke all on table public.work_orders_needing_planning from public, anon, authenticated, service_role;
grant select on table public.work_orders_needing_planning to authenticated;
