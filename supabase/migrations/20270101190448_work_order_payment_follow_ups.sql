-- Payment follow-up is an internal reminder and verification log. It cannot
-- send an invoice, contact a customer, post a payment or change a balance.
create table if not exists repair_desk.payment_follow_up_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  work_order_id uuid not null,
  delivery_key text not null,
  action text not null check (action in ('schedule','clear_check','settle','undo_settlement','retract_delivery','restore_delivery')),
  note text check (length(note) between 1 and 300),
  next_check_at timestamptz check (isfinite(next_check_at)),
  actor_id uuid not null,
  actor_name text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key (work_order_id,organization_id) references public.work_orders(id,organization_id) on delete cascade,
  check ((action in ('schedule','settle','retract_delivery')) = (note is not null)),
  check ((action='schedule') = (next_check_at is not null))
);
alter table repair_desk.payment_follow_up_events enable row level security;
revoke all on repair_desk.payment_follow_up_events from public,anon,authenticated,service_role;
revoke all on sequence repair_desk.payment_follow_up_events_id_seq from public,anon,authenticated,service_role;
create index if not exists payment_follow_up_latest
  on repair_desk.payment_follow_up_events(organization_id,work_order_id,delivery_key,id desc);

-- Record whether a handoff was independent of a QuickBooks invoice. The
-- office's version key alone can't reconstruct this after a later export.
alter table repair_desk.office_review_events add column if not exists standalone_delivery boolean;
create or replace function repair_desk.capture_manual_delivery_source() returns trigger
language plpgsql set search_path = '' as $$
begin
  select nullif(btrim(w.quickbooks_invoice_id),'') is null into strict new.standalone_delivery
  from public.work_orders w where w.organization_id=new.organization_id and w.id=new.work_order_id;
  return new;
end;
$$;
revoke all on function repair_desk.capture_manual_delivery_source() from public,anon,authenticated,service_role;
create or replace trigger capture_manual_delivery_source before insert on repair_desk.office_review_events
  for each row when (new.action='sent_elsewhere') execute function repair_desk.capture_manual_delivery_source();

-- Existing manual events have either the original unlinked key or the
-- current unlinked key left by a deletion. Do not adopt a deleted invoice's
-- own linked copy as an independent delivery.
update repair_desk.office_review_events ev
set standalone_delivery = ev.delivery_key=md5(jsonb_build_array(w.id,null,null,null,null,null,false,null)::text)
  or (nullif(btrim(w.quickbooks_invoice_id),'') is null and ev.delivery_key=md5(jsonb_build_array(
    w.id,null,null,w.quickbooks_realm_id,w.quickbooks_invoice_id,w.quickbooks_invoice_environment,
    coalesce(w.invoice_status='voided',false),extract(epoch from w.invoice_last_synced_at))::text))
from public.work_orders w
where ev.organization_id=w.organization_id and ev.work_order_id=w.id and ev.action='sent_elsewhere'
  and ev.standalone_delivery is null;

-- Read one shop at a time for the queue, or one locked job for a correction.
-- A delivered invoice survives a reopened job and a change of completion.
create or replace function repair_desk.payment_follow_up_context(p_org uuid,p_job uuid)
returns table (
  work_order_id uuid, title text, equipment_name text, has_pm boolean, paperwork_id uuid,
  quickbooks_invoice_id text, quickbooks_invoice_environment text, invoice_status text,
  invoice_balance_cents integer, invoice_due_date date, invoice_last_checked_at timestamptz,
  invoice_sync_failed boolean, manual_delivery boolean, delivery_reference text,
  delivery_at timestamptz, delivery_estimated boolean, verify_first boolean, payment_confirmed boolean,
  can_settle boolean, settlement_reference text, settled_at timestamptz, settled_by_name text,
  next_check_at timestamptz, check_note text, check_recorded_at timestamptz, check_by_name text,
  payment_key text, delivery_key text, can_retract boolean, retraction_reason text,
  retracted_at timestamptz, retracted_by_name text
)
language sql stable security definer set search_path = '' rows 100 as $$
  with latest as (
    -- Only an actual correction in the same office review can retract a
    -- manual delivery. A new completion or review doesn't settle the old one.
    select distinct on (x.work_order_id,x.completion_key,x.delivery_key)
      x.work_order_id,x.completion_key,x.delivery_key,x.action,x.id,x.note,x.acted_at,x.standalone_delivery
    from repair_desk.office_review_events x
    where x.organization_id=p_org and (p_job is null or x.work_order_id=p_job)
      and (select public.is_org_admin(auth.uid(),p_org))
    order by x.work_order_id,x.completion_key,x.delivery_key,x.id desc
  ), manual as (
    select x.*,lower(regexp_replace(x.note,'[[:space:]]+',' ','g')) as reference_key
    from latest x where x.action='sent_elsewhere'
  ), jobs as (
    select w.id,w.title,e.name,w.has_pm,w.created_date,w.completed_date,w.status,w.quickbooks_sync_excluded,
      s.id as paperwork_id,w.quickbooks_invoice_id,w.quickbooks_invoice_environment,w.quickbooks_realm_id,
      w.invoice_status,w.invoice_balance_cents,w.invoice_due_date,w.invoice_sent_at,w.invoice_paid_at,
      w.invoice_last_synced_at,coalesce(w.invoice_last_checked_at,w.invoice_last_synced_at) as checked_at,
      -- The mirror records the attempt and successful check a few clock
      -- ticks apart. A later failed attempt invalidates the last good read.
      w.invoice_sync_error is not null or coalesce(w.invoice_last_attempt_at >
        coalesce(w.invoice_last_checked_at,w.invoice_last_synced_at) + interval '1 second',false) as invoice_sync_failed,
      (s.id is null or (s.state='posted' and s.receipt->>'id'=w.quickbooks_invoice_id
        and s.receipt->>'realmId'=w.quickbooks_realm_id
        and s.receipt->>'environment'=w.quickbooks_invoice_environment)) as paper_matches,
      md5(jsonb_build_array(w.id,s.id,s.state,w.quickbooks_realm_id,w.quickbooks_invoice_id,
        w.quickbooks_invoice_environment,coalesce(w.invoice_status='voided',false),
        case when w.quickbooks_invoice_id is null then extract(epoch from w.invoice_last_synced_at) end)::text) as invoice_key
    from public.work_orders w
    join public.equipment e on e.id=w.equipment_id and e.organization_id=w.organization_id
    left join repair_desk.slips s on s.organization_id=w.organization_id and s.reserved_job=w.id
    where w.organization_id=p_org and (p_job is null or w.id=p_job)
      and (select public.is_org_admin(auth.uid(),p_org))
      and (nullif(btrim(w.quickbooks_invoice_id),'') is not null or w.id in (select work_order_id from manual))
  ), independent as (
    -- Same job and reference across completions represents one delivery.
    -- Preserve the earliest handoff and its checks, not a second obligation.
    select distinct on (m.work_order_id,m.reference_key) m.work_order_id,m.id,m.note,m.acted_at,m.delivery_key,
      bool_or(j.status='completed' and not j.quickbooks_sync_excluded and m.delivery_key=j.invoice_key
        and m.completion_key=md5(jsonb_build_array(j.id,h.id,h.transitions)::text))
        over (partition by m.work_order_id,m.reference_key) as on_current_review
    from manual m
    join jobs j on j.id=m.work_order_id
    left join lateral (
      select x.id,count(*) over () as transitions
      from public.work_order_status_history x
      where x.work_order_id=m.work_order_id and x.old_status is distinct from x.new_status
        and (x.new_status='completed' or x.old_status='completed')
      order by x.changed_at desc,x.id desc limit 1
    ) h on true
    where m.standalone_delivery
    order by m.work_order_id,m.reference_key,m.id
  ), linked_copies as (
    select distinct on (m.work_order_id,m.delivery_key) m.work_order_id,m.delivery_key,m.id,m.note,m.acted_at
    from manual m where not m.standalone_delivery
    order by m.work_order_id,m.delivery_key,m.id desc
  ), delivered as (
    -- A hand-delivered copy of the same linked invoice counts just once.
    select j.id,j.title,j.name,j.has_pm,j.paperwork_id,j.quickbooks_invoice_id,j.quickbooks_invoice_environment,
      j.quickbooks_realm_id,j.invoice_status,j.invoice_balance_cents,j.invoice_due_date,j.invoice_sent_at,j.invoice_paid_at,
      j.invoice_last_synced_at,j.checked_at,j.invoice_sync_failed,j.paper_matches,true as linked,
      m.id is not null as manual_delivery,m.note as delivery_reference,
      coalesce(m.acted_at,j.invoice_sent_at,case when j.invoice_status='paid' then j.invoice_paid_at end,
        j.invoice_last_synced_at,j.completed_date,j.created_date) as delivery_at,
      m.id is null and j.invoice_sent_at is null as delivery_estimated,
      md5(jsonb_build_array(j.invoice_key,null)::text) as delivery_key,false as retractable,m.id as manual_id
    from jobs j
    left join linked_copies m on m.work_order_id=j.id and m.delivery_key=j.invoice_key
    where nullif(btrim(j.quickbooks_invoice_id),'') is not null and j.invoice_status is distinct from 'voided'
      and (m.id is not null or j.invoice_status in ('sent','viewed','paid')
        or (j.invoice_status in ('partially_paid','overdue') and j.invoice_sent_at is not null))
    union all
    -- A later export must never attach its balance, dates or payment to an
    -- earlier independent invoice. Each standalone reference can be settled.
    select j.id,j.title,j.name,j.has_pm,null,null,null,null,null,null,null,null,null,null,null,false,false,false,
      true,m.note,m.acted_at,false,md5(jsonb_build_array(m.delivery_key,m.id)::text),not m.on_current_review,m.id
    from jobs j join independent m on m.work_order_id=j.id
  ), evidence as (
    select d.*,
      (d.linked and nullif(btrim(d.quickbooks_realm_id),'') is not null and d.paper_matches
        and not d.invoice_sync_failed and d.invoice_last_synced_at is not null
        and d.invoice_last_synced_at<=d.checked_at and d.checked_at between d.delivery_at and statement_timestamp()
        and (d.invoice_sent_at is null or d.invoice_sent_at<=d.checked_at)
      ) is true as verified
    from delivered d
  ), status as (
    select v.*,
      -- Paid invoices leave the provider's polling schedule. A successful
      -- final read stands until contradicted, but never predates delivery.
      (v.verified and v.invoice_status='paid' and v.invoice_balance_cents=0
        and v.invoice_last_synced_at>=v.delivery_at
        and (v.invoice_paid_at is null or v.invoice_paid_at between v.delivery_at and v.checked_at)
      ) is true as payment_confirmed,
      v.verified and v.checked_at >= now()-interval '24 hours' as current_read
    from evidence v
  ), decisions as (
    select s.*,ev.id as revision,ev.action,ev.note,ev.next_check_at,ev.recorded_at,ev.actor_name,
      (not s.linked or (s.current_read and s.invoice_balance_cents=0
        and s.invoice_status in ('sent','viewed','partially_paid','overdue','draft'))) is true as manual_allowed,
      -- A saved verification doesn't expire with the open-invoice poll.
      -- A changed mirror must stand on its own evidence before settling.
      (ev.action='settle' and (not s.linked or s.payment_confirmed or
        (s.verified and s.invoice_balance_cents=0 and s.invoice_last_synced_at<=ev.recorded_at))) is true as settled,
      not s.payment_confirmed and (s.manual_delivery or not s.current_read
        or coalesce(s.invoice_balance_cents,0)<=0 or s.invoice_status='paid') as verify_first
    from status s
    left join lateral (
      select x.id,x.action,x.note,x.next_check_at,x.recorded_at,x.actor_name
      from repair_desk.payment_follow_up_events x
      where x.organization_id=p_org and x.work_order_id=s.id and x.delivery_key=s.delivery_key
      order by x.id desc limit 1
    ) ev on true
  )
  select a.id,repair_desk.service_text(a.title),repair_desk.service_text(a.name),
    (a.has_pm or starts_with(a.title,'[PM request] ') or exists (
      select from public.preventative_maintenance pm where pm.organization_id=p_org and pm.work_order_id=a.id
    )),a.paperwork_id,a.quickbooks_invoice_id,a.quickbooks_invoice_environment,a.invoice_status,
    case when a.linked then a.invoice_balance_cents end,
    case when a.linked then a.invoice_due_date end,a.checked_at,a.invoice_sync_failed,
    a.manual_delivery,a.delivery_reference,a.delivery_at,a.delivery_estimated,a.verify_first,a.payment_confirmed,
    a.manual_allowed and not a.settled and a.action is distinct from 'retract_delivery',
    case when a.settled then a.note end,
    case when a.settled then a.recorded_at end,
    case when a.settled then a.actor_name end,
    case when a.action='schedule' and not a.payment_confirmed then a.next_check_at end,
    case when a.action='schedule' and not a.payment_confirmed then a.note end,
    case when a.action='schedule' and not a.payment_confirmed then a.recorded_at end,
    case when a.action='schedule' and not a.payment_confirmed then a.actor_name end,
    md5(jsonb_build_array(a.delivery_key,a.revision,a.manual_id,a.retractable,a.invoice_status,a.invoice_balance_cents,a.invoice_due_date,
      a.invoice_sync_failed,a.payment_confirmed,a.current_read,a.manual_allowed,
      extract(epoch from a.checked_at),extract(epoch from a.invoice_last_synced_at))::text),
    a.delivery_key,a.retractable and not a.settled and a.action is distinct from 'retract_delivery',
    case when a.action='retract_delivery' then a.note end,
    case when a.action='retract_delivery' then a.recorded_at end,
    case when a.action='retract_delivery' then a.actor_name end
  from decisions a
$$;

revoke all on function repair_desk.payment_follow_up_context(uuid,uuid) from public,anon,authenticated,service_role;
-- rpc-authenticated-grant-allowed: payment_follow_up_context
-- rpc-allowlist: authenticatedPublicRpc
grant execute on function repair_desk.payment_follow_up_context(uuid,uuid) to authenticated;

-- Invoice due dates are calendar dates. Compare and order at midnight UTC,
-- never using a work order deadline or turning a date into proof of delivery.
create or replace view public.work_order_payment_follow_ups with (security_invoker = true) as
select om.organization_id,c.work_order_id as id,c.title,c.equipment_name,c.has_pm,c.paperwork_id,
  c.quickbooks_invoice_id,c.quickbooks_invoice_environment,c.invoice_status,c.invoice_balance_cents,
  c.invoice_due_date,c.invoice_last_checked_at,c.invoice_sync_failed,c.manual_delivery,c.delivery_reference,
  c.delivery_at,c.delivery_estimated,c.verify_first,
  r.pending and coalesce(c.invoice_due_date < r.today,false) as overdue,
  r.pending and coalesce(c.invoice_due_date = r.today,false) as due_today,
  c.payment_confirmed,c.can_settle,c.settlement_reference,c.settled_at,c.settled_by_name,
  c.next_check_at,c.check_note,c.check_recorded_at,c.check_by_name,
  r.pending as needs_attention,r.pending and r.sort_at <= now() as needs_check,r.sort_at,c.payment_key,
  count(*) filter (where r.pending and r.sort_at<=now()) over (partition by om.organization_id) as check_count,
  count(*) filter (where r.pending and c.invoice_due_date<r.today) over (partition by om.organization_id) as overdue_count,
  count(*) filter (where r.pending and c.verify_first) over (partition by om.organization_id) as verify_count,
  c.delivery_key as follow_up_id,c.can_retract,c.retraction_reason,c.retracted_at,c.retracted_by_name,
  row_number() over (partition by om.organization_id,c.work_order_id order by c.delivery_at,c.delivery_key) as delivery_number,
  count(*) over (partition by om.organization_id,c.work_order_id) as delivery_count
from public.organization_members om
cross join lateral repair_desk.payment_follow_up_context(om.organization_id,null) c
cross join lateral (
  select not c.payment_confirmed and c.settlement_reference is null and c.retraction_reason is null as pending,
    (now() at time zone 'UTC')::date as today,
    coalesce(c.next_check_at,
      case when not c.verify_first then c.invoice_due_date::timestamp at time zone 'UTC' end,
      least(c.delivery_at,now())) as sort_at
) r
where om.user_id=(select auth.uid()) and om.status='active' and om.role in ('owner','admin')
order by r.sort_at,c.work_order_id,c.delivery_key;

revoke all on public.work_order_payment_follow_ups from public,anon,authenticated,service_role;
grant select on public.work_order_payment_follow_ups to authenticated;

create or replace function repair_desk.record_work_order_payment_follow_up(
  p_organization_id uuid,p_work_order_id uuid,p_payment_key text,p_action text,
  p_note text default null,p_next_check_at timestamptz default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  who text;
  item record;
  evidence text := regexp_replace(p_note,'^[[:space:]]+|[[:space:]]+$','','g');
begin
  if not public.is_org_admin(actor,p_organization_id) then
    raise exception 'Payment follow-up unavailable' using errcode='42501';
  end if;
  -- Serialize with office decisions, paperwork and provider observations.
  perform from repair_desk.slips s
    where s.organization_id=p_organization_id and s.reserved_job=p_work_order_id for share;
  perform from public.work_orders w
    where w.organization_id=p_organization_id and w.id=p_work_order_id for update;
  if not found then
    raise exception 'Payment follow-up unavailable' using errcode='42501';
  end if;
  select * into item from repair_desk.payment_follow_up_context(p_organization_id,p_work_order_id) c
  where c.payment_key=p_payment_key;
  if not found then
    raise exception 'Payment follow-up changed. Refresh and try again.' using errcode='40001';
  end if;
  if p_action is null or p_action not in ('schedule','clear_check','settle','undo_settlement','retract_delivery','restore_delivery')
    or (p_action='schedule')<>(p_next_check_at is not null)
    or not isfinite(p_next_check_at) or p_next_check_at<=clock_timestamp()
    or (p_action in ('schedule','settle','retract_delivery'))<>(p_note is not null)
    or char_length(evidence) not between 1 and 300 then
    raise exception 'Check the action, reference and future date' using errcode='22023';
  end if;
  if p_action='retract_delivery' and not item.can_retract then
    raise exception 'Check delivery in the current office review' using errcode='22023';
  end if;
  if p_action='settle' and not item.can_settle then
    raise exception 'Check the existing invoice balance before recording settlement' using errcode='22023';
  end if;
  if p_action='schedule' and (item.payment_confirmed or item.settlement_reference is not null or item.retraction_reason is not null) then
    raise exception 'This invoice is already settled' using errcode='22023';
  end if;
  if (p_action='clear_check' and item.next_check_at is null)
    or (p_action='restore_delivery' and item.retraction_reason is null)
    or (p_action='undo_settlement' and item.settlement_reference is null)
    or (p_action='schedule' and item.next_check_at=p_next_check_at and item.check_note=evidence) then
    return false;
  end if;
  select coalesce(nullif(btrim(p.name),''),'Office reviewer') into strict who from public.profiles p where p.id=actor;
  insert into repair_desk.payment_follow_up_events(organization_id,work_order_id,delivery_key,
    action,note,next_check_at,actor_id,actor_name)
  values (p_organization_id,p_work_order_id,item.delivery_key,p_action,evidence,p_next_check_at,actor,who);
  return true;
end;
$$;

create or replace function public.record_work_order_payment_follow_up(
  p_organization_id uuid,p_work_order_id uuid,p_payment_key text,p_action text,
  p_note text default null,p_next_check_at timestamptz default null
) returns boolean language sql set search_path = '' as $$
  select repair_desk.record_work_order_payment_follow_up(
    p_organization_id,p_work_order_id,p_payment_key,p_action,p_note,p_next_check_at)
$$;

revoke all on function repair_desk.record_work_order_payment_follow_up(uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.record_work_order_payment_follow_up(uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated,service_role;
-- rpc-authenticated-grant-allowed: record_work_order_payment_follow_up
-- rpc-allowlist: authenticatedPublicRpc
grant execute on function repair_desk.record_work_order_payment_follow_up(uuid,uuid,text,text,text,timestamptz) to authenticated;
-- rpc-authenticated-grant-allowed: record_work_order_payment_follow_up
-- rpc-allowlist: invokerClientRpc
grant execute on function public.record_work_order_payment_follow_up(uuid,uuid,text,text,text,timestamptz) to authenticated;

notify pgrst, 'reload schema';
