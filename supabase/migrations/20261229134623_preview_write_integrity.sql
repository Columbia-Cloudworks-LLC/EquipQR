-- Equipment deletion and related records share one commit. Storage runs after commit.
create table public.pending_file_removals (
  bucket text not null check(bucket in ('work-order-images','equipment-note-images','equipment-manuals')),
  path text not null,
  queued_at timestamptz not null default now(),
  primary key(bucket,path)
);
alter table public.pending_file_removals enable row level security;
revoke all on public.pending_file_removals from public, anon, authenticated;
grant select, update, delete on public.pending_file_removals to service_role;
create index pending_file_removals_queue on public.pending_file_removals(queued_at);

create or replace function public.delete_work_order_cascade(p_work_order_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
  select organization_id into org from public.work_orders where id=p_work_order_id for update;
  if not found or auth.uid() is null or public.is_org_admin(auth.uid(),org) is not true then
    return jsonb_build_object('success',false,'error','Work order unavailable');
  end if;
  insert into public.pending_file_removals(bucket,path)
    select o.bucket_id,o.name from public.work_order_images i join storage.objects o
      on o.bucket_id='work-order-images' and o.name=i.file_url
      where i.work_order_id=p_work_order_id and split_part(o.name,'/',2)=p_work_order_id::text
    on conflict do nothing;
  update public.work_orders set primary_image_id=null where id=p_work_order_id;
  delete from public.work_order_images where work_order_id=p_work_order_id;
  delete from public.preventative_maintenance where work_order_id=p_work_order_id;
  delete from public.work_order_notes where work_order_id=p_work_order_id;
  delete from public.work_order_costs where work_order_id=p_work_order_id;
  delete from public.work_order_status_history where work_order_id=p_work_order_id;
  delete from public.work_order_equipment where work_order_id=p_work_order_id;
  delete from public.quickbooks_export_logs where work_order_id=p_work_order_id;
  delete from public.work_orders where id=p_work_order_id;
  if not found then raise exception 'Order retained'; end if;
  return jsonb_build_object('success',true,'work_order_id',p_work_order_id,'organization_id',org);
exception when others then
  return jsonb_build_object('success',false,'error','Deletion failed');
end $$;

create function public.delete_equipment_atomic(p_org uuid,p_equipment uuid)
returns void language plpgsql security definer set search_path='' as $$
declare job uuid;
begin
  if auth.uid() is null or public.is_org_admin(auth.uid(),p_org) is not true then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  perform from public.equipment where id=p_equipment and organization_id=p_org for update;
  if not found then raise exception 'Equipment unavailable'; end if;
  -- All callers, including those blocked by a deferred custody FK, roll back as a unit.
  for job in select id from public.work_orders where equipment_id=p_equipment and organization_id=p_org order by id for update loop
    if (public.delete_work_order_cascade(job)->>'success') is distinct from 'true' then
      raise exception 'A work order must be retained';
    end if;
  end loop;
  insert into public.pending_file_removals(bucket,path)
    select o.bucket_id,o.name from storage.objects o
    where (o.bucket_id='equipment-manuals' and o.name like p_org::text||'/'||p_equipment::text||'/%')
       or (o.bucket_id='equipment-note-images' and split_part(o.name,'/',2)=p_equipment::text
           and exists(select from public.equipment_note_images i join public.equipment_notes n
             on n.id=i.equipment_note_id where n.equipment_id=p_equipment and i.file_url=o.name))
    on conflict do nothing;
  delete from public.equipment_notes where equipment_id=p_equipment and organization_id=p_org;
  delete from public.scans where equipment_id=p_equipment;
  delete from public.equipment where id=p_equipment and organization_id=p_org;
  if not found then raise exception 'Equipment retained'; end if;
end $$;

-- Use a real parent relationship for the scoped invoice notes embed.
-- Legacy orphan records are preserved. Validate when the existing dataset is clean.
alter table public.work_order_notes add constraint work_order_notes_work_order_id_fkey
  foreign key(work_order_id) references public.work_orders(id) on delete cascade not valid;
do $$ begin
  if not exists(select from public.work_order_notes n where not exists
     (select from public.work_orders w where w.id=n.work_order_id)) then
    alter table public.work_order_notes validate constraint work_order_notes_work_order_id_fkey;
  end if;
end $$;

-- Record the prior meter under the same lock used to append its history.
-- Preserve the current RPC owner, permissions and all existing checks.
do $$
declare original text:=pg_get_functiondef('public.update_equipment_working_hours(uuid,numeric,text,uuid,text)'::regprocedure);
  patched text;
begin
  patched:=regexp_replace(original,'(SELECT working_hours, organization_id INTO current_hours, org_id\s+FROM equipment\s+WHERE id = p_equipment_id);','\1 FOR UPDATE;', 'i');
  if patched=original then raise exception 'Unrecognized meter function'; end if;
  execute patched;
end $$;

-- Receipt rows are private to the actor and never contain the submitted content.
create schema if not exists maintenance;
revoke all on schema maintenance from public,anon;
grant usage on schema maintenance to authenticated;
create table maintenance.completed_operations(
  actor uuid not null default auth.uid(), org uuid not null, kind text not null,
  request_id uuid not null, fingerprint text not null, result uuid not null,
  primary key(actor,org,kind,request_id)
);
alter table maintenance.completed_operations enable row level security;
create policy operation_owner on maintenance.completed_operations to authenticated
  using(actor=(select auth.uid())) with check(actor=(select auth.uid()));
grant select, insert on maintenance.completed_operations to authenticated;
create function maintenance.previous(p_org uuid,p_kind text,p_key uuid,p_body jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare prior maintenance.completed_operations;
begin
  if auth.uid() is null or p_key is null or public.is_org_member(auth.uid(),p_org) is not true then
    raise exception 'Active membership and operation ID required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_kind||':'||auth.uid()||':'||p_key,0));
  select * into prior from maintenance.completed_operations
    where actor=auth.uid() and org=p_org and kind=p_kind and request_id=p_key;
  if found and prior.fingerprint is distinct from md5(p_body::text) then
    raise exception 'Operation ID reused for different data';
  end if;
  return prior.result;
end $$;
revoke all on function maintenance.previous(uuid,text,uuid,jsonb) from public,anon;
-- The client RPCs call this invoker as the authenticated user under receipt RLS.
-- rpc-authenticated-grant-allowed: previous
-- rpc-allowlist: invokerClientRpc
grant execute on function maintenance.previous(uuid,text,uuid,jsonb) to authenticated;

create function public.record_meter_once(p_org uuid,p_key uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare eq uuid:=(p_body->>'equipmentId')::uuid; reading numeric; outcome jsonb;
begin
  if maintenance.previous(p_org,'meter',p_key,p_body) is not null then return '{"success":true}'::jsonb; end if;
  select working_hours into reading from public.equipment where id=eq and organization_id=p_org for update;
  if not found then raise exception 'Equipment unavailable'; end if;
  if p_body ? 'expectedHours' and reading is distinct from (p_body->>'expectedHours')::numeric then
    raise exception 'Meter changed. Review the latest reading.';
  end if;
  outcome:= public.update_equipment_working_hours(eq,(p_body->>'newHours')::numeric,
    coalesce(p_body->>'updateSource','manual'),(p_body->>'workOrderId')::uuid,p_body->>'notes');
  if outcome->>'success' is distinct from 'true' then raise exception 'Reading rejected'; end if;
  insert into maintenance.completed_operations values(auth.uid(),p_org,'meter',p_key,md5(p_body::text),eq);
  return outcome;
end $$;

create function public.record_historical_once(p_org uuid,p_key uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job uuid:=maintenance.previous(p_org,'history',p_key,p_body); answer jsonb; pm uuid;
begin
  if job is not null then
    select id into pm from public.preventative_maintenance where work_order_id=job and organization_id=p_org order by created_at limit 1;
    return jsonb_build_object('success',true,'work_order_id',job,'pm_id',pm);
  end if;
  answer:=public.create_historical_work_order_with_pm(p_org,(p_body->>'p_equipment_id')::uuid,
    p_body->>'p_title',p_body->>'p_description',(p_body->>'p_priority')::public.work_order_priority,
    (p_body->>'p_status')::public.work_order_status,(p_body->>'p_historical_start_date')::timestamptz,
    p_body->>'p_historical_notes',(p_body->>'p_assignee_id')::uuid,(p_body->>'p_due_date')::timestamptz,
    (p_body->>'p_completed_date')::timestamptz,(p_body->>'p_has_pm')::boolean,p_body->>'p_pm_status',
    (p_body->>'p_pm_completion_date')::timestamptz,p_body->>'p_pm_notes',p_body->'p_pm_checklist_data',p_body->'p_timeline_events');
  if answer->>'success' is distinct from 'true' then return answer; end if;
  job:=(answer->>'work_order_id')::uuid;
  pm:=(answer->>'pm_id')::uuid;
  if p_body->>'timed'='true' then
    update public.work_orders set due_date_has_time=true where organization_id=p_org and id=job;
    if not found then raise exception 'Could not save due time'; end if;
  end if;
  if pm is not null and p_body->>'template' is not null then
    update public.preventative_maintenance set template_id=(p_body->>'template')::uuid
      where id=pm and work_order_id=job and organization_id=p_org;
    if not found then raise exception 'Could not link template'; end if;
  end if;
  insert into maintenance.completed_operations values(auth.uid(),p_org,'history',p_key,md5(p_body::text),job);
  return answer;
end $$;

-- The same operation is used online and on replay. The row locks and receipt
-- include a template replacement, new inspection or reviewed removal.
create function public.edit_order_pm(p_org uuid,p_key uuid,p_body jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare job uuid:=(p_body->>'job')::uuid; op jsonb:=p_body->'pm';
  row_before public.work_orders; edited public.work_orders;
  unit uuid:=(op->>'equipmentId')::uuid; target uuid:=(op->>'id')::uuid;
begin
  if maintenance.previous(p_org,'edit-pm',p_key,p_body) is not null then return job; end if;
  select * into strict row_before from public.work_orders where id=job and organization_id=p_org for update;
  if row_before.updated_at is distinct from (p_body->>'version')::timestamptz then
    raise exception 'Work order changed. Review before editing the inspection.';
  end if;
  edited:=jsonb_populate_record(row_before,p_body->'patch');
  if op->>'action'='remove' then
    delete from public.preventative_maintenance where organization_id=p_org and work_order_id=job and id=target
      and updated_at=(op->>'version')::timestamptz and status=op->>'status';
    if not found then raise exception 'Inspection changed. Review before removing.'; end if;
  elsif op->>'action' in ('create','replace') then
    if jsonb_array_length(op->'items') is not distinct from 0 or op->'items' is null then raise exception 'Checklist required'; end if;
    if op->>'action'='replace' then
      update public.preventative_maintenance set template_id=(op->>'templateId')::uuid,checklist_data=op->'items',
        status='pending', completed_by=null, completed_at=null
        where id=target and work_order_id=job and organization_id=p_org
          and updated_at=(op->>'version')::timestamptz and status=op->>'status';
      if not found then raise exception 'Inspection changed. Review before replacing.'; end if;
    else
      if unit is distinct from row_before.equipment_id or exists(select from public.preventative_maintenance
         where organization_id=p_org and work_order_id=job and equipment_id=unit) then
        raise exception 'Equipment or inspection changed';
      end if;
      insert into public.preventative_maintenance(work_order_id,equipment_id,organization_id,created_by,
        template_id,checklist_data,status)
      values(job,unit,p_org,auth.uid(),(op->>'templateId')::uuid,op->'items','pending');
    end if;
  else raise exception 'Unknown inspection change'; end if;
  update public.work_orders set title=edited.title,description=edited.description,priority=edited.priority,
    due_date=edited.due_date,due_date_has_time=edited.due_date_has_time,estimated_hours=edited.estimated_hours,
    has_pm=exists(select from public.preventative_maintenance where organization_id=p_org and work_order_id=job)
    where id=job and organization_id=p_org;
  if not found then raise exception 'Work order not saved'; end if;
  insert into maintenance.completed_operations values(auth.uid(),p_org,'edit-pm',p_key,md5(p_body::text),job);
  return job;
end $$;

create function public.edit_inventory_item(p_org uuid,p_key uuid,p_body jsonb)
returns public.inventory_items language plpgsql security invoker set search_path='' as $$
declare item uuid:=(p_body->>'item')::uuid; old_item public.inventory_items;
  next_item public.inventory_items; links uuid[]; n integer;
begin
  if maintenance.previous(p_org,'inventory-edit',p_key,p_body) is not null then
    select * into strict next_item from public.inventory_items where id=item and organization_id=p_org;
    return next_item;
  end if;
  select * into strict old_item from public.inventory_items where id=item and organization_id=p_org for update;
  if old_item.updated_at is distinct from (p_body->>'version')::timestamptz then
    raise exception 'Inventory changed. Reload this part.';
  end if;
  next_item:=jsonb_populate_record(old_item,p_body->'patch');
  update public.inventory_items set name=next_item.name,description=next_item.description,sku=next_item.sku,
    external_id=next_item.external_id,low_stock_threshold=next_item.low_stock_threshold,location=next_item.location,
    location_address=next_item.location_address,location_city=next_item.location_city,location_state=next_item.location_state,
    location_country=next_item.location_country,location_lat=next_item.location_lat,location_lng=next_item.location_lng,
    default_unit_cost=next_item.default_unit_cost,updated_at=clock_timestamp()
    where id=item and organization_id=p_org returning * into strict next_item;
  if p_body ? 'links' then
    links:=array(select distinct value::uuid from jsonb_array_elements_text(p_body->'links'));
    if exists(select from unnest(links) eid where not exists
      (select from public.equipment where id=eid and organization_id=p_org)) then
      raise exception 'Equipment unavailable';
    end if;
    insert into public.equipment_part_compatibility(equipment_id,inventory_item_id)
      select eid,item from unnest(links) eid on conflict do nothing;
    delete from public.equipment_part_compatibility where inventory_item_id=item and not(equipment_id=any(links));
    select count(*) into n from public.equipment_part_compatibility where inventory_item_id=item;
    if n<>cardinality(links) then raise exception 'Equipment links not saved'; end if;
  end if;
  if p_body ? 'rules' then perform public.bulk_set_compatibility_rules(p_org,item,p_body->'rules'); end if;
  insert into maintenance.completed_operations values(auth.uid(),p_org,'inventory-edit',p_key,md5(p_body::text),item);
  return next_item;
end $$;

revoke all on function public.delete_equipment_atomic(uuid,uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: delete_equipment_atomic
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION public.delete_equipment_atomic(uuid,uuid) TO authenticated;

revoke all on function public.record_meter_once(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: record_meter_once
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.record_meter_once(uuid,uuid,jsonb) TO authenticated;

revoke all on function public.record_historical_once(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: record_historical_once
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.record_historical_once(uuid,uuid,jsonb) TO authenticated;

revoke all on function public.edit_order_pm(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: edit_order_pm
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.edit_order_pm(uuid,uuid,jsonb) TO authenticated;

revoke all on function public.edit_inventory_item(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: edit_inventory_item
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.edit_inventory_item(uuid,uuid,jsonb) TO authenticated;

-- A single statement snapshot avoids offset drift and the Data API row cap.
create function public.invoice_snapshot(p_org uuid,p_job uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'costs', coalesce((select jsonb_agg(c order by c.id) from (
      select id,description,quantity,unit_price_cents,total_price_cents,inventory_item_id
      from public.work_order_costs where work_order_id=w.id) c),'[]'),
    'notes', coalesce((select jsonb_agg(n order by n.created_at,n.id) from (
      select id,content,is_private,author_name,created_at,hours_worked,machine_hours
      from public.work_order_notes where work_order_id=w.id) n),'[]'),
    'statusHistory', coalesce((select jsonb_agg(s order by s.changed_at,s.id) from (
      select id,old_status,new_status,changed_at,reason
      from public.work_order_status_history where work_order_id=w.id) s),'[]'),
    'pmRow', (select jsonb_build_object('id',p.id,'checklist_data',p.checklist_data,'notes',p.notes,
      'completed_by_name',p.completed_by_name,'pm_checklist_templates',jsonb_build_object('name',t.name))
      from public.preventative_maintenance p left join public.pm_checklist_templates t on t.id=p.template_id
      where p.work_order_id=w.id and p.organization_id=w.organization_id order by p.created_at desc,p.id limit 1))
  from public.work_orders w where w.id=p_job and w.organization_id=p_org
$$;
revoke all on function public.invoice_snapshot(uuid,uuid) from public,anon,authenticated;
grant execute on function public.invoice_snapshot(uuid,uuid) to service_role;

-- A confirmed external write is durable before reflection. Reconciliation
-- replays only this local operation, never a QuickBooks create or update.
create index qbo_mirror_retries on public.mutation_receipts(created_at)
  where kind='qbo' and result->>'state'='confirmed';
create function public.finish_invoice_mirror(p_org uuid,p_job uuid,p_key text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare receipt jsonb; doc jsonb; realm text; invoice text; details jsonb;
begin
  select result into strict receipt from public.mutation_receipts
    where kind='qbo' and scope_id=p_org and actor_id=p_job and request_key=p_key for update;
  if receipt->>'state' is distinct from 'confirmed' then return false; end if;
  doc:=receipt->'data';
  realm:=receipt->>'realm';
  invoice:=receipt->>'invoiceId';
  details:=doc->'details';
  if (details->'qb_line_ids'->>'__invoice_id') is distinct from invoice
    or (details->'qb_line_ids'->>'__realm_id') is distinct from realm then
    raise exception 'Missing invoice associations';
  end if;
  perform public.reflect_invoice(p_org,realm,invoice,p_job,doc);
  if not exists(select from public.work_orders where organization_id=p_org and id=p_job
      and quickbooks_realm_id=realm and quickbooks_invoice_id=invoice) then
    raise exception 'Invoice confirmation pending';
  end if;
  -- An event can win the race to reflect this revision without its line map.
  insert into public.work_order_invoice_details(work_order_id,organization_id,invoice_date,due_date,payment_term_id,service_dates,qb_line_ids)
    values(p_job,p_org,(details->>'invoice_date')::date,(details->>'due_date')::date,
      details->>'payment_term_id',details->'service_dates',details->'qb_line_ids')
    on conflict(work_order_id) do update set qb_line_ids=excluded.qb_line_ids
      where public.work_order_invoice_details.organization_id=p_org;
  if not found then raise exception 'Could not record invoice lines'; end if;
  update public.quickbooks_export_logs set quickbooks_invoice_id=invoice,
      quickbooks_invoice_number=receipt->>'invoiceNumber',quickbooks_environment=doc->>'environment',
      status='success',exported_at=now(),intuit_tid=receipt->>'intuitTid'
    where id=(receipt->>'log')::uuid and organization_id=p_org and work_order_id=p_job and realm_id=realm and status='pending';
  if not found then raise exception 'Invoice log unavailable'; end if;
  update public.mutation_receipts set result=receipt-array['data','state','log','realm','intuitTid']
    where kind='qbo' and scope_id=p_org and actor_id=p_job and request_key=p_key;
  return true;
end $$;
revoke all on function public.finish_invoice_mirror(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_invoice_mirror(uuid,uuid,text) to service_role;
