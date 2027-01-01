-- Append corrections rather than overwriting the office's evidence. No direct
-- client access, financial fields, work order writes or notification triggers.
create table if not exists repair_desk.office_review_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  work_order_id uuid not null,
  completion_key text not null,
  delivery_key text not null,
  action text not null check (action in ('reviewed','no_invoice','sent_elsewhere','clear_decision','reopen_review')),
  note text check (length(note) between 1 and 300),
  actor_id uuid not null,
  actor_name text not null,
  acted_at timestamptz not null,
  reviewed_at timestamptz,
  reviewed_by_name text,
  foreign key (work_order_id,organization_id) references public.work_orders(id,organization_id) on delete cascade,
  check ((action in ('no_invoice','sent_elsewhere')) = (note is not null)),
  check ((action='reopen_review') = (reviewed_at is null)),
  check ((reviewed_at is null) = (reviewed_by_name is null))
);
alter table repair_desk.office_review_events enable row level security;
revoke all on repair_desk.office_review_events from public, anon, authenticated, service_role;
revoke all on sequence repair_desk.office_review_events_id_seq from public, anon, authenticated, service_role;
create index if not exists office_review_latest
  on repair_desk.office_review_events(organization_id,work_order_id,completion_key,id desc);

-- The caller must be an active owner/admin even when using this private
-- helper directly. Inspect the slip and current review without granting
-- access to the underlying papers, charges, sync errors or event journal.
create or replace function repair_desk.office_review_context(p_org uuid, p_job uuid)
returns table (
  title text, equipment_name text, has_pm boolean, completed_at timestamptz, completion_estimated boolean,
  paperwork_id uuid, paperwork_state text, quickbooks_invoice_id text, quickbooks_invoice_environment text,
  invoice_linked boolean, invoice_status text, invoice_sync_failed boolean, delivery_confirmed boolean,
  reviewed_at timestamptz, reviewed_by_name text, decision text, decision_note text,
  decision_at timestamptz, decision_by_name text, review_key text, completion_key text, delivery_key text, work_order_id uuid
)
language sql stable security definer set search_path = '' rows 100 as $$
  with jobs as (
    select w.id, w.organization_id, repair_desk.service_text(w.title) as title,
      repair_desk.service_text(e.name) as equipment_name,
      (w.has_pm or starts_with(w.title,'[PM request] ') or exists (
        select from public.preventative_maintenance pm
        where pm.organization_id=w.organization_id and pm.work_order_id=w.id
      )) as has_pm,
      coalesce(w.completed_date,h.finished_at,w.created_date) as completed_at,
      w.completed_date is null and h.finished_at is null as completion_estimated,
      coalesce(h.finished_at,w.completed_date,w.created_date) as proof_since,
      s.id as paperwork_id, s.state as paperwork_state, s.revision as paper_revision,
      w.quickbooks_invoice_id, w.quickbooks_invoice_environment, w.quickbooks_realm_id,
      nullif(btrim(w.quickbooks_invoice_id),'') is not null as invoice_linked,
      w.invoice_status, w.invoice_sync_error is not null as invoice_sync_failed,
      w.invoice_last_synced_at, w.invoice_sent_at, w.invoice_paid_at, w.updated_at,
      -- Posted means a draft was created. Only its own matching mirror can
      -- prove delivery. An earlier reservation has no invoice to send yet.
      (s.id is null or (s.state='posted' and s.receipt->>'id'=w.quickbooks_invoice_id
        and s.receipt->>'realmId'=w.quickbooks_realm_id
        and s.receipt->>'environment'=w.quickbooks_invoice_environment)) as matching_invoice,
      -- Include transitions out of Completed for older timelines whose
      -- initial completion can suppress a duplicate entry on recompletion.
      md5(jsonb_build_array(w.id,h.id,h.transitions)::text) as completion_key,
      -- A removed, voided or replaced invoice must not inherit an earlier
      -- decision. Deletion leaves a sync timestamp on the unlinked job.
      md5(jsonb_build_array(w.id,s.id,s.state,w.quickbooks_realm_id,w.quickbooks_invoice_id,
        w.quickbooks_invoice_environment,coalesce(w.invoice_status='voided',false),
        case when w.quickbooks_invoice_id is null then extract(epoch from w.invoice_last_synced_at) end)::text) as delivery_key
    from public.work_orders w
    join public.equipment e on e.id=w.equipment_id and e.organization_id=w.organization_id
    left join repair_desk.slips s on s.organization_id=w.organization_id and s.reserved_job=w.id
    left join lateral (
      select x.id, count(*) over () as transitions,
        max(x.changed_at) filter (where x.new_status='completed') over () as finished_at
      from public.work_order_status_history x
      where x.work_order_id=w.id and x.old_status is distinct from x.new_status
        and (x.new_status='completed' or x.old_status='completed')
      order by x.changed_at desc,x.id desc limit 1
    ) h on true
    where w.organization_id=p_org and (p_job is null or w.id=p_job) and w.status='completed'
      and (select public.is_org_admin(auth.uid(),p_org))
      -- Historical Only defaults to excluded, but Log Completed can
      -- opt back into billing. Finished Paperwork sets the same exclusion
      -- flag while it manages a job, including work recorded from paper.
      and (s.state is null or s.state not in ('internal','billed'))
      and (not w.quickbooks_sync_excluded or s.id is not null)
  ), evidence as (
    select j.*, ev.id as revision, ev.reviewed_at, ev.reviewed_by_name, ev.note, ev.actor_name, ev.acted_at,
      case when ev.delivery_key=j.delivery_key and ev.action in ('no_invoice','sent_elsewhere')
        then ev.action end as decision,
      (j.invoice_linked and nullif(btrim(j.quickbooks_realm_id),'') is not null
        and j.matching_invoice and not j.invoice_sync_failed
        and j.invoice_last_synced_at between j.proof_since and statement_timestamp()
        and (j.invoice_sent_at is null or j.invoice_sent_at between j.proof_since and j.invoice_last_synced_at)
        and (j.invoice_paid_at is null or j.invoice_paid_at >= j.proof_since)
        and (j.invoice_status in ('sent','viewed','paid') or
          (j.invoice_status in ('partially_paid','overdue') and j.invoice_sent_at is not null))
      ) is true as delivery_confirmed
    from jobs j
    left join lateral (
      select r.id,r.action,r.delivery_key,r.note,r.actor_name,r.acted_at,r.reviewed_at,r.reviewed_by_name
      from repair_desk.office_review_events r
      where r.organization_id=j.organization_id and r.work_order_id=j.id and r.completion_key=j.completion_key
      order by r.id desc limit 1
    ) ev on true
  )
  select a.title,a.equipment_name,a.has_pm,a.completed_at,a.completion_estimated,
    a.paperwork_id,a.paperwork_state,a.quickbooks_invoice_id,a.quickbooks_invoice_environment,
    a.invoice_linked,a.invoice_status,a.invoice_sync_failed,a.delivery_confirmed,
    a.reviewed_at,a.reviewed_by_name,a.decision,
    case when a.decision is not null then a.note end,
    case when a.decision is not null then a.acted_at end,
    case when a.decision is not null then a.actor_name end,
    md5(jsonb_build_array(a.completion_key,a.delivery_key,a.revision,a.paper_revision,a.invoice_status,
      a.invoice_sync_failed,a.delivery_confirmed,extract(epoch from a.updated_at))::text),
    a.completion_key,a.delivery_key,a.id
  from evidence a
$$;

revoke all on function repair_desk.office_review_context(uuid,uuid) from public, anon, authenticated, service_role;
-- rpc-authenticated-grant-allowed: office_review_context
-- rpc-allowlist: authenticatedPublicRpc
grant execute on function repair_desk.office_review_context(uuid,uuid) to authenticated;

-- The same narrow read supports correcting a resolved job from its detail
-- page and paging pending work without losing either office-wide count.
create or replace view public.work_order_office_reviews with (security_invoker = true) as
select om.organization_id,c.work_order_id as id,c.title,c.equipment_name,c.has_pm,c.completed_at,c.completion_estimated,
    c.paperwork_id,c.paperwork_state,c.quickbooks_invoice_id,c.quickbooks_invoice_environment,
    c.invoice_linked,c.invoice_status,c.invoice_sync_failed,c.delivery_confirmed,
    c.reviewed_at,c.reviewed_by_name,c.decision,c.decision_note,c.decision_at,c.decision_by_name,c.review_key,
    r.needs_review,r.needs_delivery,r.needs_review or r.needs_delivery as needs_attention,
    count(*) filter (where r.needs_review) over (partition by om.organization_id) as needs_review_count,
    count(*) filter (where r.needs_delivery) over (partition by om.organization_id) as needs_delivery_count
-- Membership RLS scopes the call to one active shop. The helper independently
-- verifies the same admin role and matches each job to equipment in that shop.
from public.organization_members om
cross join lateral repair_desk.office_review_context(om.organization_id,null) c
cross join lateral (
  select c.reviewed_at is null as needs_review, c.decision is null and not c.delivery_confirmed as needs_delivery
) r
where om.user_id=(select auth.uid()) and om.status='active' and om.role in ('owner','admin')
order by c.completed_at,c.work_order_id;

revoke all on public.work_order_office_reviews from public, anon, authenticated, service_role;
grant select on public.work_order_office_reviews to authenticated;

create or replace function repair_desk.record_work_order_office_review(
  p_organization_id uuid,p_work_order_id uuid,p_review_key text,p_action text,p_note text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  who text;
  current_review record;
  evidence text := regexp_replace(p_note,'^[[:space:]]+|[[:space:]]+$','','g');
  stamp timestamptz;
begin
  if not public.is_org_admin(actor,p_organization_id) then
    raise exception 'Work order unavailable' using errcode='42501';
  end if;
  -- Match the paperwork lock order. A new paper also locks its job
  -- before reserving it. Concurrent reviewers serialize on that same job.
  perform from repair_desk.slips s
    where s.organization_id=p_organization_id and s.reserved_job=p_work_order_id for share;
  perform from public.work_orders w
    where w.organization_id=p_organization_id and w.id=p_work_order_id for update;
  select * into current_review from repair_desk.office_review_context(p_organization_id,p_work_order_id);
  if not found then
    raise exception 'Work order unavailable' using errcode='42501';
  end if;
  if current_review.review_key is distinct from p_review_key then
    raise exception 'Office review changed. Refresh and try again.' using errcode='40001';
  end if;
  if p_action is null or p_action not in ('reviewed','no_invoice','sent_elsewhere','clear_decision','reopen_review') then
    raise exception 'Invalid office action' using errcode='22023';
  end if;
  if p_action in ('no_invoice','sent_elsewhere') then
    if evidence is null or char_length(evidence) not between 1 and 300 then
      raise exception 'Enter a reason or reference of 1 to 300 characters' using errcode='22023';
    end if;
    if current_review.delivery_confirmed then
      raise exception 'QuickBooks already confirms delivery' using errcode='22023';
    end if;
    if current_review.paperwork_id is not null and
      (p_action <> 'sent_elsewhere' or current_review.paperwork_state <> 'posted'
        or not current_review.invoice_linked or current_review.invoice_status='voided') then
      raise exception 'Finish this job in Finished Paperwork' using errcode='22023';
    end if;
  elsif p_note is not null then
    raise exception 'Unexpected office note' using errcode='22023';
  end if;
  if (p_action='reviewed' and current_review.reviewed_at is not null)
    or (p_action='clear_decision' and current_review.decision is null)
    or (p_action='reopen_review' and current_review.reviewed_at is null)
    or (p_action=current_review.decision and evidence=current_review.decision_note) then
    return false;
  end if;
  select coalesce(nullif(btrim(p.name),''),'Office reviewer') into strict who from public.profiles p where p.id=actor;
  stamp := clock_timestamp();
  insert into repair_desk.office_review_events(organization_id,work_order_id,completion_key,delivery_key,
    action,note,actor_id,actor_name,acted_at,reviewed_at,reviewed_by_name)
  values (p_organization_id,p_work_order_id,current_review.completion_key,current_review.delivery_key,
    p_action,evidence,actor,who,stamp,
    case when p_action <> 'reopen_review' then coalesce(current_review.reviewed_at,stamp) end,
    case when p_action <> 'reopen_review' then coalesce(current_review.reviewed_by_name,who) end);
  return true;
end;
$$;

create or replace function public.record_work_order_office_review(
  p_organization_id uuid,p_work_order_id uuid,p_review_key text,p_action text,p_note text default null
) returns boolean language sql set search_path = '' as $$
  select repair_desk.record_work_order_office_review(p_organization_id,p_work_order_id,p_review_key,p_action,p_note)
$$;

revoke all on function repair_desk.record_work_order_office_review(uuid,uuid,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.record_work_order_office_review(uuid,uuid,text,text,text) from public, anon, authenticated, service_role;
-- rpc-authenticated-grant-allowed: record_work_order_office_review
-- rpc-allowlist: authenticatedPublicRpc
grant execute on function repair_desk.record_work_order_office_review(uuid,uuid,text,text,text) to authenticated;
-- rpc-authenticated-grant-allowed: record_work_order_office_review
-- rpc-allowlist: invokerClientRpc
grant execute on function public.record_work_order_office_review(uuid,uuid,text,text,text) to authenticated;

notify pgrst, 'reload schema';
