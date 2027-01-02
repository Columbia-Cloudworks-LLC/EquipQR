-- Keep the exact versions produced by offline writes across lost acknowledgements.
alter table maintenance.completed_operations
  add column if not exists revisions jsonb;

create or replace function public.record_meter_once(p_org uuid,p_key uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  eq uuid:=(p_body->>'equipmentId')::uuid;
  reading numeric;
  before_revision timestamptz;
  receipt jsonb;
  outcome jsonb;
begin
  if maintenance.previous(p_org,'meter',p_key,p_body) is not null then
    select revisions into strict receipt from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='meter' and request_id=p_key;
    return jsonb_build_object('success',true) || coalesce(receipt,'{}'::jsonb);
  end if;
  select working_hours,updated_at into reading,before_revision
    from public.equipment where id=eq and organization_id=p_org for update;
  if not found then raise exception 'Equipment unavailable'; end if;
  if p_body ? 'expectedHours' and reading is distinct from (p_body->>'expectedHours')::numeric then
    raise exception 'Meter changed. Review the latest reading.';
  end if;
  outcome:=public.update_equipment_working_hours(eq,(p_body->>'newHours')::numeric,
    coalesce(p_body->>'updateSource','manual'),(p_body->>'workOrderId')::uuid,p_body->>'notes');
  if outcome->>'success' is distinct from 'true' then raise exception 'Reading rejected'; end if;
  select jsonb_build_object('previousRevision',before_revision,'savedRevision',updated_at,
                            'previousHours',reading,'savedHours',working_hours)
    into strict receipt from public.equipment where id=eq and organization_id=p_org;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'meter',p_key,md5(p_body::text),eq,receipt);
  return outcome || receipt;
end $$;

-- A later Start must use the version produced by selecting the first photo.
-- A replay returns the original version, even if a dispatcher has since edited the order.
create or replace function public.set_work_order_creation_image(
  p_org uuid,p_order uuid,p_image uuid,p_version timestamptz
) returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  body jsonb:=jsonb_build_object('order',p_order,'image',p_image,'version',p_version);
  saved timestamptz;
begin
  if maintenance.previous(p_org,'creation-photo',p_image,body) is not null then
    select (revisions->>'savedRevision')::timestamptz into strict saved
      from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='creation-photo' and request_id=p_image;
    return saved;
  end if;
  update public.work_orders w set primary_image_id=p_image
    where w.id=p_order and w.organization_id=p_org and w.created_by=auth.uid()
      and w.updated_at=p_version and w.primary_image_id is null
      and exists (select 1 from public.work_order_images i
                  where i.id=p_image and i.work_order_id=w.id and i.uploaded_by=auth.uid())
    returning w.updated_at into saved;
  if saved is null then raise exception 'Work order changed. Review the creation photo.'; end if;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'creation-photo',p_image,md5(body::text),p_order,
           jsonb_build_object('savedRevision',saved));
  return saved;
end $$;

revoke all on function public.set_work_order_creation_image(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: set_work_order_creation_image
-- rpc-allowlist: invokerClientRpc
grant execute on function public.set_work_order_creation_image(uuid,uuid,uuid,timestamptz) to authenticated;
