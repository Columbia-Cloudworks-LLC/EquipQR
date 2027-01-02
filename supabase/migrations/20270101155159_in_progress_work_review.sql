-- Keep the existing security-invoker view, dispatch permissions, relationship
-- columns and column order. A long-running job gets one more reason to appear.
create or replace view public.work_orders_needing_follow_up
with (security_invoker = true) as
with active as (
  select w.organization_id, e.team_id, w.id, labels.title, labels.equipment_name, w.assignee_id,
    (w.has_pm or starts_with(w.title,'[PM request] ')) as has_pm,
    w.status='on_hold' as on_hold,
    -- A receipt is relevant only during its hold. It ends the parts wait
    -- without resetting the clock for an uninterrupted run of work.
    case when parts.milestone='parts_received' and (w.status<>'on_hold' or parts.created_at < held.changed_at)
      then null else parts.milestone end as parts_state,
    least(parts.opened_at, progress.review_since,
      case when w.status='on_hold' then coalesce(held.changed_at,w.created_date) end) as since_at,
    (w.status='on_hold' and held.id is null)
      or (progress.review_since is not null and started.id is null) as since_estimated,
    progress.review_since is not null as progress_review,
    -- The key changes at a real start or resume, never at the 24-hour
    -- threshold. Counts distinguish repeated transitions at tied timestamps.
    concat_ws(':',w.id,e.id,coalesce(e.team_id::text,'-'),
      case when w.status='on_hold' then coalesce(held.id::text,'initial') else '-' end,
      coalesce(held.occurrences,0),coalesce(parts.id::text,'-'),
      case when w.status='in_progress' then
        concat_ws(':','run',coalesce(started.id::text,'initial'),coalesce(started.occurrences,0)) end) as episode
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
    select h.id,h.changed_at,count(*) over () as occurrences
    from public.work_order_status_history h
    where w.status='in_progress' and h.work_order_id=w.id
      and h.new_status='in_progress' and h.old_status is distinct from h.new_status
    order by h.changed_at desc,h.id desc limit 1
  ) started on true
  cross join lateral (
    -- Use elapsed hours across daylight-saving changes, not calendar dates.
    select case when w.status='in_progress'
      and coalesce(started.changed_at,w.created_date) <= now()-interval '24 hours'
      then coalesce(started.changed_at,w.created_date) end as review_since
  ) progress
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
    and (w.status='on_hold' or parts.milestone in ('part_ordered','waiting_for_part') or progress.review_since is not null)
), checks as (
  select a.*, c.next_check_at,
    c.next_check_at is null or c.next_check_at <= now() as needs_check,
    coalesce(c.next_check_at,a.since_at) as sort_at,
    a.episode || '|' || coalesce(c.revision::text,'new') as follow_up_key
  from active a
  left join repair_desk.work_order_follow_up_checks c
    on c.work_order_id=a.id and c.organization_id=a.organization_id and c.episode=a.episode
)
select organization_id, team_id, id, title, equipment_name, assignee_id, has_pm,
  on_hold, parts_state, since_at, since_estimated, next_check_at, needs_check, sort_at, follow_up_key,
  count(*) filter (where needs_check) over (partition by organization_id) as due_count, progress_review
from checks
order by sort_at,id;

-- Existing parts checks on running jobs used a six-component key. Preserve
-- the original identity, date and revision, attaching the current run once.
-- Hold checks and already migrated keys remain untouched.
update repair_desk.work_order_follow_up_checks c
set episode=concat_ws(':',c.episode,'run',coalesce(started.id::text,'initial'),coalesce(started.occurrences,0))
from public.work_orders w
left join lateral (
  select h.id,count(*) over () as occurrences
  from public.work_order_status_history h
  where h.work_order_id=w.id and h.new_status='in_progress' and h.old_status is distinct from h.new_status
  order by h.changed_at desc,h.id desc limit 1
) started on true
where w.id=c.work_order_id and w.organization_id=c.organization_id and w.status='in_progress' and not w.is_historical
  and split_part(c.episode,':',4)='-' and split_part(c.episode,':',7)='';

notify pgrst, 'reload schema';
