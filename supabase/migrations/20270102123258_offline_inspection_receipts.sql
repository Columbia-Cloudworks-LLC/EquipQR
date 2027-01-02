-- Record the versions of the rows changed by an atomic order and checklist edit.
create or replace function public.edit_order_pm(p_org uuid,p_key uuid,p_body jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare job uuid:=(p_body->>'job')::uuid; op jsonb:=p_body->'pm';
  row_before public.work_orders; edited public.work_orders;
  saved timestamptz; inspection_saved timestamptz;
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
          and updated_at=(op->>'version')::timestamptz and status=op->>'status'
        returning updated_at into inspection_saved;
      if not found then raise exception 'Inspection changed. Review before replacing.'; end if;
    else
      if unit is distinct from row_before.equipment_id or exists(select from public.preventative_maintenance
         where organization_id=p_org and work_order_id=job and equipment_id=unit) then
        raise exception 'Equipment or inspection changed';
      end if;
      insert into public.preventative_maintenance(work_order_id,equipment_id,organization_id,created_by,
        template_id,checklist_data,status)
      values(job,unit,p_org,auth.uid(),(op->>'templateId')::uuid,op->'items','pending')
        returning id,updated_at into target,inspection_saved;
    end if;
  else raise exception 'Unknown inspection change'; end if;
  update public.work_orders set title=edited.title,description=edited.description,priority=edited.priority,
    due_date=edited.due_date,due_date_has_time=edited.due_date_has_time,estimated_hours=edited.estimated_hours,
    has_pm=exists(select from public.preventative_maintenance where organization_id=p_org and work_order_id=job)
    where id=job and organization_id=p_org returning updated_at into saved;
  if not found then raise exception 'Work order not saved'; end if;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'edit-pm',p_key,md5(p_body::text),job,
      jsonb_build_object('id',job,'updated_at',saved,'pmId',target,'pmRevision',inspection_saved));
  return job;
end $$;

-- Keep the UUID result for existing clients. New clients also receive the
-- versions written in the same transaction, including on duplicate delivery.
create or replace function public.edit_order_inspection(p_org uuid,p_key uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  job uuid;
  receipt jsonb;
begin
  job:=public.edit_order_pm(p_org,p_key,p_body);
  select revisions into strict receipt from maintenance.completed_operations
    where actor=auth.uid() and org=p_org and kind='edit-pm' and request_id=p_key;
  -- Older receipts prove success only. Never adopt a later writer's revision.
  return coalesce(receipt,jsonb_build_object('id',job));
end $$;

revoke all on function public.edit_order_inspection(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: edit_order_inspection
-- rpc-allowlist: invokerClientRpc
grant execute on function public.edit_order_inspection(uuid,uuid,jsonb) to authenticated;
