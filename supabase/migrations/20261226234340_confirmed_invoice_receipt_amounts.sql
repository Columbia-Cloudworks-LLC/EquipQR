-- Keep verified provider observations separate from the original receipt.
-- No backfill: balance alone cannot establish the invoice total or its tax.
create table repair_desk.invoice_amount_checks (
  work_order_id uuid primary key references public.work_orders(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  realm_id text not null,
  invoice_id text not null,
  invoice_number text not null,
  environment text not null,
  revision bigint,
  modified timestamptz,
  checked_at timestamptz not null,
  total_cents integer not null check (total_cents>=0),
  tax_cents integer not null check (tax_cents between 0 and total_cents)
);
alter table repair_desk.invoice_amount_checks enable row level security;
revoke all on repair_desk.invoice_amount_checks from public,anon,authenticated,service_role;

-- Called only from the successful paths of the service-only mirror, with its
-- order row locked. A new check with incomplete amounts invalidates the pair.
create function repair_desk.observe_invoice_amounts(
  org uuid, job uuid, realm text, invoice text, snapshot jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.work_orders;
  original jsonb;
  gross numeric;
  tax numeric;
begin
  select s.receipt into original from repair_desk.slips s
    where s.organization_id=org and s.job_id=job and s.state='posted';
  if not found then return; end if;
  select * into w from public.work_orders
    where id=job and organization_id=org and quickbooks_realm_id=realm and quickbooks_invoice_id=invoice;
  if not found then return; end if;
  if jsonb_typeof(snapshot->'totalCents')='number' and jsonb_typeof(snapshot->'taxCents')='number' then
    gross:=(snapshot->>'totalCents')::numeric;
    tax:=(snapshot->>'taxCents')::numeric;
  end if;
  if (original->>'id'=invoice and original->>'realmId'=realm
      and original->>'number'=snapshot->>'number' and w.quickbooks_invoice_number=snapshot->>'number'
      and original->>'environment'=snapshot->>'environment' and w.quickbooks_invoice_environment=snapshot->>'environment'
      and (snapshot->>'revision' is not null or snapshot->>'modified' is not null)
      and w.invoice_last_checked_at is not null and w.invoice_sync_error is null
      and gross between 0 and 2147483647 and tax between 0 and gross
      and gross=trunc(gross) and tax=trunc(tax)
      and w.invoice_balance_cents between 0 and gross) is not true then
    delete from repair_desk.invoice_amount_checks where organization_id=org and work_order_id=job;
    return;
  end if;
  insert into repair_desk.invoice_amount_checks
    (work_order_id,organization_id,realm_id,invoice_id,invoice_number,environment,
     revision,modified,checked_at,total_cents,tax_cents)
    values(job,org,realm,invoice,w.quickbooks_invoice_number,w.quickbooks_invoice_environment,
      w.quickbooks_sync_token,w.quickbooks_modified_at,w.invoice_last_checked_at,gross::integer,tax::integer)
    on conflict(work_order_id) do update set realm_id=excluded.realm_id,invoice_id=excluded.invoice_id,
      invoice_number=excluded.invoice_number,environment=excluded.environment,revision=excluded.revision,
      modified=excluded.modified,checked_at=excluded.checked_at,total_cents=excluded.total_cents,tax_cents=excluded.tax_cents;
end $$;

-- The existing invoker remains a service-only RPC. Schema lookup gives no
-- access to the private tables. Grant only this one write helper.
grant usage on schema repair_desk to service_role;
revoke all on function repair_desk.observe_invoice_amounts(uuid,uuid,text,text,jsonb)
  from public,anon,authenticated;
grant execute on function repair_desk.observe_invoice_amounts(uuid,uuid,text,text,jsonb) to service_role;

create or replace function public.reflect_invoice(p_org uuid,p_realm text,p_invoice text,p_order uuid,p_data jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  w public.work_orders;
  revision bigint := (p_data->>'revision')::bigint;
  modified timestamptz := (p_data->>'modified')::timestamptz;
  details jsonb := p_data->'details';
  n integer := 0;
  event_time timestamptz;
begin
  if p_invoice is null or p_realm is null then raise exception 'Missing invoice identity'; end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice:'||p_org||':'||p_realm||':'||p_invoice,0));
  if p_data->>'event' is not null then
    select e.event_time into strict event_time from public.quickbooks_invoice_status_events e
      where e.id=(p_data->>'event')::uuid and e.organization_id=p_org and e.realm_id=p_realm;
  end if;
  if p_data->>'deleted'='true' then
    if exists(select from public.work_orders where organization_id=p_org and quickbooks_realm_id=p_realm
      and quickbooks_invoice_id=p_invoice and quickbooks_modified_at>event_time) then return 0; end if;
    insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
      values('invoice-deleted',p_org,p_org,p_realm||':'||p_invoice,'') on conflict do nothing;
    update public.quickbooks_export_logs set status='error',error_message='Invoice was deleted in QuickBooks'
      where organization_id=p_org and realm_id=p_realm and quickbooks_invoice_id=p_invoice and status='success'
        and (p_order is null or work_order_id=p_order);
    update public.work_orders set quickbooks_invoice_id=null,quickbooks_invoice_number=null,
      quickbooks_invoice_environment=null,invoice_status=null,invoice_balance_cents=null,invoice_due_date=null,
      invoice_sent_at=null,invoice_paid_at=null,invoice_sync_error=null,invoice_last_synced_at=now(),
      invoice_last_attempt_at=clock_timestamp(),invoice_last_checked_at=clock_timestamp(),
      quickbooks_sync_token=null,quickbooks_modified_at=null
      where organization_id=p_org and quickbooks_realm_id=p_realm and quickbooks_invoice_id=p_invoice
        and (p_order is null or id=p_order);
    get diagnostics n=row_count;
    return n;
  end if;
  if exists(select from public.mutation_receipts where kind='invoice-deleted' and scope_id=p_org
    and actor_id=p_org and request_key=p_realm||':'||p_invoice) then return 0; end if;
  for w in select * from public.work_orders where organization_id=p_org
      and (p_order is null or id=p_order)
      and ((quickbooks_realm_id=p_realm and quickbooks_invoice_id=p_invoice)
        or (p_order is not null and quickbooks_invoice_id is null))
      order by id for update loop
    if w.quickbooks_invoice_id is not null then
      if w.quickbooks_sync_token is not null and (revision is null or revision<w.quickbooks_sync_token)
        or w.quickbooks_modified_at is not null and modified<w.quickbooks_modified_at then continue; end if;
      if revision is not distinct from w.quickbooks_sync_token and w.invoice_status is not null then
        -- Even an unchanged revision is a successful read. Do not bump
        -- invoice_last_synced_at or overwrite charges, terms or line IDs.
        if (revision is not null or (modified is not null and modified=w.quickbooks_modified_at))
          and (p_data->>'balance')::integer is not distinct from w.invoice_balance_cents
          and (p_data->>'status'=w.invoice_status or
            (w.invoice_status='overdue' and p_data->>'status' in ('draft','sent','viewed'))) then
          update public.work_orders set invoice_last_checked_at=clock_timestamp(),
            invoice_last_attempt_at=clock_timestamp(),invoice_sync_error=null where id=w.id;
          perform repair_desk.observe_invoice_amounts(p_org,w.id,p_realm,p_invoice,p_data);
          continue;
        end if;
        if revision is null and (modified is null or modified<=w.quickbooks_modified_at) then continue; end if;
        if revision is not null and not (p_data->>'status'='overdue' and w.invoice_status in ('draft','sent','viewed')) then
          continue;
        end if;
      end if;
    end if;
    update public.work_orders set
      quickbooks_invoice_id=p_invoice,quickbooks_realm_id=p_realm,
      quickbooks_invoice_number=p_data->>'number',quickbooks_invoice_environment=p_data->>'environment',
      invoice_status=p_data->>'status',invoice_balance_cents=(p_data->>'balance')::integer,
      invoice_due_date=(p_data->>'due')::date,invoice_last_synced_at=now(),
      invoice_last_attempt_at=clock_timestamp(),invoice_last_checked_at=clock_timestamp(),invoice_sync_error=null,
      invoice_sent_at=coalesce(invoice_sent_at,(p_data->>'sent')::timestamptz),
      invoice_paid_at=coalesce(invoice_paid_at,(p_data->>'paid')::timestamptz),
      quickbooks_sync_token=revision,quickbooks_modified_at=coalesce(modified,quickbooks_modified_at)
    where id=w.id;
    perform repair_desk.observe_invoice_amounts(p_org,w.id,p_realm,p_invoice,p_data);
    if jsonb_typeof(details)='object' then
      insert into public.work_order_invoice_details(work_order_id,organization_id,invoice_date,due_date,payment_term_id,service_dates,qb_line_ids)
      values(w.id,p_org,(details->>'invoice_date')::date,(details->>'due_date')::date,
        details->>'payment_term_id',details->'service_dates',details->'qb_line_ids')
      on conflict(work_order_id) do update set invoice_date=excluded.invoice_date,due_date=excluded.due_date,
        payment_term_id=excluded.payment_term_id,service_dates=excluded.service_dates,qb_line_ids=excluded.qb_line_ids;
    end if;
    n:=n+1;
  end loop;
  return n;
end;
$$;

-- Expose no raw provider payload or claim. The stored taxable-line flag is
-- evidence of the original request, independent of subsequent provider edits.
create or replace function repair_desk.paper_summary(s repair_desk.slips)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',s.id,'revision',s.revision,'state',s.state,'workOrderId',s.job_id,
    'totalCents',s.total_cents,'moves',s.moves,'invoice',
      (s.receipt-array['hasTaxableLines','currentTotalCents','currentTaxCents','amountsCheckedAt','amountsChanged','syncIssue'])
      || jsonb_build_object('payer',s.claim->>'payer','hasTaxableLines',
          case when jsonb_typeof(s.claim#>'{expected,hasTaxableLines}')='boolean'
            then s.claim#>'{expected,hasTaxableLines}' end)
      || coalesce((select jsonb_build_object(
          'status',w.invoice_status,'balanceCents',w.invoice_balance_cents,
          'lastCheck',w.invoice_last_checked_at,'lastChange',w.invoice_last_synced_at,
          'sentAt',w.invoice_sent_at,'paidAt',w.invoice_paid_at,
          'currentTotalCents',a.total_cents,'currentTaxCents',a.tax_cents,'amountsCheckedAt',a.checked_at,
          'amountsChanged',case when a.checked_at is not null then
            (a.total_cents,a.tax_cents) is distinct from
              ((s.receipt->>'totalCents')::integer,(s.receipt->>'taxCents')::integer) end,
          'syncIssue',w.invoice_sync_error is not null or
            (a.checked_at is null and w.invoice_last_checked_at>s.updated_at))
        from public.work_orders w left join repair_desk.invoice_amount_checks a
          on a.work_order_id=w.id and a.organization_id=w.organization_id
          and a.invoice_id=w.quickbooks_invoice_id and a.realm_id=w.quickbooks_realm_id
          and a.invoice_number=w.quickbooks_invoice_number and a.environment=w.quickbooks_invoice_environment
          and a.revision is not distinct from w.quickbooks_sync_token
          and a.modified is not distinct from w.quickbooks_modified_at
          and a.checked_at=w.invoice_last_checked_at and w.invoice_sync_error is null
        where w.organization_id=s.organization_id and w.id=s.job_id
          and w.quickbooks_invoice_id=s.receipt->>'id' and w.quickbooks_realm_id=s.receipt->>'realmId'
          and w.quickbooks_invoice_number=s.receipt->>'number' and w.quickbooks_invoice_environment=s.receipt->>'environment'),
        '{"syncIssue":true}'::jsonb),
    'owner',s.owner_label,'failure',s.failure,
    'updatedAt',s.updated_at)) || jsonb_build_object('paper',s.paper,'corrections',coalesce((
      select jsonb_agg(jsonb_build_object('at',e.happened_at,'reason',e.evidence->>'reason',
        'moves',e.evidence->'moves') order by e.id)
      from repair_desk.paper_events e where e.organization_id=s.organization_id and e.slip_id=s.id
        and e.action='reverse'),'[]'::jsonb))
$$;

notify pgrst,'reload schema';
