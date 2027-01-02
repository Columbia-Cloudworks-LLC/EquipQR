-- Use the existing atomic charge for both ordinary stock and selected lots.
-- Keep the movement's own version transition for dependent offline edits.
create or replace function public.record_part_use_once(p_org uuid,p_params jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  cost_id uuid := (p_params->>'request')::uuid;
  job uuid := (p_params->>'work')::uuid;
  part uuid := (p_params->>'item')::uuid;
  previous_revision timestamptz;
  saved_revision timestamptz;
  replay boolean;
  receipt jsonb;
begin
  if part is null then raise exception 'Choose a part'; end if;
  replay:=maintenance.previous(p_org,'part-use',cost_id,p_params) is not null;
  -- Match add_service_line and post_pick lock order. A user with permission
  -- only to consume parts can still charge them through the existing RPC.
  perform 1 from public.work_orders where organization_id=p_org and id=job for share;
  perform pg_advisory_xact_lock(hashtextextended(cost_id::text,0));
  if p_params ? 'sources' then
    perform pg_advisory_xact_lock(hashtextextended(p_org::text,1902));
  end if;
  if not replay then
    select updated_at into previous_revision from public.inventory_items
      where organization_id=p_org and id=part for update;
  end if;
  -- Revalidate access and the cost identity even on a duplicate request.
  if p_params ? 'sources' then
    perform public.receive_inventory(p_org,'work_pick',p_params);
  else
    perform public.record_work_order_charge(p_org,cost_id,job,p_params->>'description',
      (p_params->>'qty')::numeric,(p_params->>'price')::integer,part);
  end if;
  if replay then
    select revisions into strict receipt from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='part-use' and request_id=cost_id;
    return receipt;
  end if;
  receipt:=jsonb_build_object('saved',true);
  select updated_at into saved_revision from public.inventory_items
    where organization_id=p_org and id=part;
  -- A charge already processed by an older client has no known transition.
  if saved_revision<>previous_revision then
    receipt:=receipt || jsonb_build_object('previousRevision',previous_revision,'savedRevision',saved_revision);
  end if;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'part-use',cost_id,md5(p_params::text),part,receipt);
  return receipt;
end $$;

revoke all on function public.record_part_use_once(uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: record_part_use_once
-- rpc-allowlist: invokerClientRpc
grant execute on function public.record_part_use_once(uuid,jsonb) to authenticated;
