-- A retry after a lost response must confirm the original edit, never the
-- revision from an unrelated later write. Keep the receipt with the edit.
create or replace function public.edit_work_order_once(
  p_org uuid, p_key uuid, p_body jsonb, p_merge jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  job uuid := (p_body->>'job')::uuid;
  baseline timestamptz := (p_body->>'version')::timestamptz;
  expected timestamptz := coalesce((p_merge->>'version')::timestamptz,baseline);
  patch jsonb := coalesce(p_merge->'patch',p_body->'patch');
  original public.work_orders;
  edited public.work_orders;
  saved timestamptz;
  receipt jsonb;
begin
  -- The operation identity stays fixed even when a disjoint edit needs a
  -- second compare-and-set. Only a subset of the original patch can be merged.
  if maintenance.previous(p_org,'order-details',p_key,p_body) is not null then
    select revisions into strict receipt from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='order-details' and request_id=p_key;
    return receipt;
  end if;
  if baseline is null or jsonb_typeof(patch) is distinct from 'object'
     or (patch <@ (p_body->'patch')) is not true then
    raise exception 'Review the work order details before saving.';
  end if;
  select * into original from public.work_orders
    where organization_id=p_org and id=job for update;
  if not found or original.updated_at is distinct from expected then return null; end if;
  edited:=jsonb_populate_record(original, patch);
  update public.work_orders set title=edited.title,description=edited.description,priority=edited.priority,
    due_date=edited.due_date,due_date_has_time=edited.due_date_has_time,
    estimated_hours=edited.estimated_hours,has_pm=edited.has_pm
    where organization_id=p_org and id=job and updated_at=expected
    returning updated_at into saved;
  if not found then return null; end if;
  receipt:=jsonb_build_object('id',job,'updated_at',saved,'advance',expected=baseline);
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'order-details',p_key,md5(p_body::text),job,receipt);
  return receipt;
end $$;

revoke all on function public.edit_work_order_once(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: edit_work_order_once
-- rpc-allowlist: invokerClientRpc
grant execute on function public.edit_work_order_once(uuid,uuid,jsonb,jsonb) to authenticated;
