-- Remember the version produced by an inventory edit alongside its existing receipt.
-- Other operations and pre-upgrade receipts have no inventory version.
alter table maintenance.completed_operations
  add column if not exists inventory_revision timestamptz;

create or replace function public.edit_inventory_item(p_org uuid,p_key uuid,p_body jsonb)
returns public.inventory_items language plpgsql security invoker set search_path='' as $$
declare item uuid:=(p_body->>'item')::uuid; old_item public.inventory_items;
  next_item public.inventory_items; links uuid[]; n integer;
begin
  if maintenance.previous(p_org,'inventory-edit',p_key,p_body) is not null then
    select * into strict next_item from public.inventory_items where id=item and organization_id=p_org;
    -- A lost response may be retried after someone else edited the part.
    -- Never give the next offline edit a baseline it has not reviewed.
    if not exists (
      select 1 from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='inventory-edit'
        and request_id=p_key and inventory_revision=next_item.updated_at
    ) then
      raise exception 'Inventory changed. Reload this part.';
    end if;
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
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,inventory_revision)
    values(auth.uid(),p_org,'inventory-edit',p_key,md5(p_body::text),item,next_item.updated_at);
  return next_item;
end $$;
