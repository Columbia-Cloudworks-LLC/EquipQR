-- Keep the dispatch scope and the existing columns. A confirmed visit is
-- due at its start. In-shop work gets 24 elapsed hours from the last switch
-- into the shop. Neither a deadline nor another kind of update moves it.
create or replace view public.work_orders_needing_planning
with (security_invoker = true) as
with plans as (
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
    e.team_id,
    coalesce(visit.milestone = 'in_shop', false) as in_shop,
    case
      when visit.scheduled_for <= now() then visit.scheduled_for
      when visit.milestone = 'in_shop' and visit.created_at <= now() - interval '24 hours'
        then visit.created_at + interval '24 hours'
    end as start_check_at,
    case when visit.milestone = 'in_shop' then visit.created_at end as in_shop_since
  from public.work_orders w
  join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
  cross join lateral repair_desk.planning_labels(w.organization_id, e.id, w.title) labels
  left join lateral (
    select m.scheduled_for, m.milestone, m.created_at
    from public.work_order_milestones m
    where m.work_order_id = w.id and m.organization_id = w.organization_id and m.milestone in ('scheduled','in_shop')
    order by m.created_at desc, m.id desc
    limit 1
  ) visit on true
  where w.status in ('accepted', 'assigned') and not w.is_historical
)
select organization_id, id, title, equipment_name, assignee_id, scheduled_for,
  visit_passed, created_date, has_pm, team_id, in_shop, start_check_at,
  count(start_check_at) over (partition by organization_id) as start_check_count,
  in_shop_since
from plans
where assignee_id is null or (not in_shop and scheduled_for is null) or start_check_at is not null
order by start_check_at asc nulls last, created_date, id;

notify pgrst, 'reload schema';
