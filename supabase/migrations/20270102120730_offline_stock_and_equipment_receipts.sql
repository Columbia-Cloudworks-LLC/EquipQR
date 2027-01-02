-- Return the versions observed around the actual adjustment, including on
-- replay. The existing stock function still enforces every movement rule.
create or replace function public.adjust_stock_with_receipt(p_org uuid,p_key uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  item uuid := (p_body->>'itemId')::uuid;
  change integer := (p_body->>'delta')::integer;
  prior timestamptz;
  saved timestamptz;
  qty integer;
  receipt jsonb;
begin
  if maintenance.previous(p_org,'stock-adjust',p_key,p_body) is not null then
    select revisions into strict receipt from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='stock-adjust' and request_id=p_key;
    return receipt;
  end if;
  -- Match the positive adjustment lock order used by warehouse.post_adjustment.
  if change>0 then perform pg_advisory_xact_lock(hashtextextended(p_org::text,1902)); end if;
  select updated_at into prior from public.inventory_items
    where organization_id=p_org and id=item for update;
  qty:=public.adjust_inventory_quantity_once(p_org,p_key,item,change,
    p_body->>'reason',(p_body->>'workOrderId')::uuid);
  select updated_at into saved from public.inventory_items where organization_id=p_org and id=item;
  receipt:=jsonb_build_object('quantity',qty);
  -- A pre-upgrade movement may already exist. Do not invent a transition.
  if prior is not null and saved<>prior then
    receipt:=receipt || jsonb_build_object('previousRevision',prior,'savedRevision',saved);
  end if;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'stock-adjust',p_key,md5(p_body::text),item,receipt);
  return receipt;
end $$;

revoke all on function public.adjust_stock_with_receipt(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: adjust_stock_with_receipt
-- rpc-allowlist: invokerClientRpc
grant execute on function public.adjust_stock_with_receipt(uuid,uuid,jsonb) to authenticated;

-- Only the revision is kept in the receipt. The current row must still be
-- visible to the caller and cannot supply the baseline for a dependent edit.
create or replace function public.edit_equipment_once(p_org uuid,p_key uuid,p_body jsonb)
returns table(equipment_row public.equipment,saved_revision timestamptz)
language plpgsql security invoker set search_path='' as $$
declare
  target uuid := (p_body->>'equipmentId')::uuid;
  expected timestamptz := (p_body->>'version')::timestamptz;
  patch jsonb := p_body->'patch';
  changes public.equipment;
  columns_to_set text;
  allowed constant text[] := array[
    'name','manufacturer','model','serial_number','status','location','installation_date',
    'warranty_expiration','last_maintenance','notes','image_url','custom_attributes',
    'last_known_location','team_id','working_hours','default_pm_template_id','import_id',
    'customer_id','last_maintenance_work_order_id','assigned_location_street','assigned_location_city',
    'assigned_location_state','assigned_location_country','assigned_location_lat','assigned_location_lng',
    'use_team_location','ownership_type','asset_classification','equipment_kind'
  ];
begin
  if maintenance.previous(p_org,'equipment-edit',p_key,p_body) is not null then
    return query select e,(r.revisions->>'savedRevision')::timestamptz
      from public.equipment e join maintenance.completed_operations r
        on r.org=e.organization_id and r.result=e.id
      where e.organization_id=p_org and e.id=target and r.actor=auth.uid()
        and r.kind='equipment-edit' and r.request_id=p_key;
    return;
  end if;
  if expected is null or jsonb_typeof(patch) is distinct from 'object' or patch='{}'::jsonb
     or (patch - allowed)<>'{}'::jsonb then
    raise exception 'Review the equipment details before saving.';
  end if;
  changes:=jsonb_populate_record(null::public.equipment,patch);
  -- Only mention columns the user changed so UPDATE OF triggers retain their
  -- existing semantics. Identifiers come from the fixed list, values are bound.
  select string_agg(format('%1$I=($1).%1$I',col),',') into columns_to_set
    from unnest(allowed) as col where patch ? col;
  execute format('update public.equipment set %s where organization_id=$2 and id=$3 and updated_at=$4 returning *',columns_to_set)
    into equipment_row using changes,p_org,target,expected;
  if equipment_row.id is null then return; end if;
  saved_revision:=equipment_row.updated_at;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'equipment-edit',p_key,md5(p_body::text),target,jsonb_build_object('savedRevision',saved_revision));
  return next;
end $$;

revoke all on function public.edit_equipment_once(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: edit_equipment_once
-- rpc-allowlist: invokerClientRpc
grant execute on function public.edit_equipment_once(uuid,uuid,jsonb) to authenticated;
