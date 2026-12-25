-- ID-010. Both export and reconciliation write a single versioned snapshot.
alter table public.work_orders add column quickbooks_sync_token bigint,
  add column quickbooks_modified_at timestamptz;

create function public.reflect_invoice(p_org uuid,p_realm text,p_invoice text,p_order uuid,p_data jsonb)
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
      invoice_due_date=(p_data->>'due')::date,invoice_last_synced_at=now(),invoice_sync_error=null,
      invoice_sent_at=coalesce(invoice_sent_at,(p_data->>'sent')::timestamptz),
      invoice_paid_at=coalesce(invoice_paid_at,(p_data->>'paid')::timestamptz),
      quickbooks_sync_token=revision,quickbooks_modified_at=coalesce(modified,quickbooks_modified_at)
    where id=w.id;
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
revoke all on function public.reflect_invoice(uuid,text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.reflect_invoice(uuid,text,text,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
