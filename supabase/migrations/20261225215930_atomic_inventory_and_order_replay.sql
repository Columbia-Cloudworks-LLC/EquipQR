-- Charge DML and its stock movement must commit together. The row operation
-- provides the lock. Stale REST updates match zero rows and never run this trigger.
create function public.sync_cost_inventory() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  delta numeric;
begin
  if tg_op = 'UPDATE' and (new.work_order_id, new.inventory_item_id) is distinct from
     (old.work_order_id, old.inventory_item_id) then
    if pg_trigger_depth() > 1 and new.inventory_item_id is null then return new; end if;
    raise exception 'Cannot reassign a charge';
  end if;
  if old.inventory_item_id is null then return null; end if;
  delta := old.quantity - case when tg_op='DELETE' then 0 else new.quantity end;
  if delta = 0 then return null; end if;
  if delta <> trunc(delta) then raise exception 'Parts require whole quantities'; end if;
  select organization_id into org from public.work_orders where id=old.work_order_id;
  if not found then return null; end if; -- Parent removal is not a part return.
  perform public.adjust_inventory_quantity_once(org, gen_random_uuid(), old.inventory_item_id, delta::integer,
    case when tg_op='DELETE' then 'Restored from deleted work order cost'
      when delta>0 then 'Returned from work order cost quantity reduction'
      else 'Used in work order cost quantity increase' end, old.work_order_id);
  return null;
end;
$$;
revoke execute on function public.sync_cost_inventory() from public,anon,authenticated;
create trigger sync_cost_inventory after update or delete on public.work_order_costs
  for each row execute function public.sync_cost_inventory();

-- An absolute grid edit has one version and one transaction, including metadata.
create function public.save_inventory_grid_row(
  p_organization_id uuid, p_item_id uuid, p_version timestamptz, p_changes jsonb, p_request_id uuid
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  item public.inventory_items;
  edited public.inventory_items;
  previous public.inventory_transactions;
  target integer;
begin
  if auth.uid() is null or public.can_manage_inventory(p_organization_id,auth.uid()) is not true then
    raise exception 'Inventory access denied' using errcode='42501';
  end if;
  select * into strict item from public.inventory_items
   where organization_id=p_organization_id and id=p_item_id for update;
  edited := jsonb_populate_record(item,p_changes);
  target := edited.quantity_on_hand;
  if p_version is distinct from item.updated_at then
    select * into previous from public.inventory_transactions where id=p_request_id
      and inventory_item_id=p_item_id and user_id=auth.uid() and new_quantity=target;
    if found then return previous.new_quantity; end if;
    raise exception 'Inventory changed. Refresh before editing.' using errcode='PT409';
  end if;
  if target <> item.quantity_on_hand then
    perform public.adjust_inventory_quantity_once(p_organization_id,p_request_id,p_item_id,
      target-item.quantity_on_hand,'Bulk inventory grid adjustment');
  end if;
  if (p_changes - 'quantity_on_hand') <> '{}'::jsonb then
    update public.inventory_items set name=edited.name,sku=edited.sku,external_id=edited.external_id,
      location=edited.location,low_stock_threshold=edited.low_stock_threshold,default_unit_cost=edited.default_unit_cost
      where id=p_item_id;
  end if;
  return target;
end;
$$;
revoke all on function public.save_inventory_grid_row(uuid,uuid,timestamptz,jsonb,uuid) from public,anon;
-- rpc-authenticated-grant-allowed: save_inventory_grid_row
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.save_inventory_grid_row(uuid,uuid,timestamptz,jsonb,uuid) TO authenticated;

-- Keep a receipt even for zero-stock items. Never repeat the initial movement
-- or replace newer compatibility rules after a lost create response.
create function public.create_inventory_item_once(
  p_organization_id uuid, p_item_id uuid, p_item jsonb, p_equipment_ids uuid[], p_rules jsonb
) returns public.inventory_items language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  requested public.inventory_items;
  item public.inventory_items;
  prior public.mutation_receipts;
  digest text := md5(jsonb_build_array(p_item,p_equipment_ids,p_rules)::text);
begin
  if actor is null or public.can_manage_inventory(p_organization_id,actor) is not true then
    raise exception 'Inventory access denied' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inventory-create:'||p_item_id,0));
  select * into prior from public.mutation_receipts where kind='inventory-create'
    and scope_id=p_organization_id and actor_id=actor and request_key=p_item_id::text;
  if found then
    if prior.fingerprint <> digest then raise exception 'Item ID reused' using errcode='PT409'; end if;
    select * into strict item from public.inventory_items where id=p_item_id and organization_id=p_organization_id;
    return item;
  end if;
  requested := jsonb_populate_record(null::public.inventory_items,p_item);
  if requested.quantity_on_hand < 0 then raise exception 'Negative opening stock'; end if;
  -- Older queues may already have inserted the parent without any children.
  -- Repair only an untouched parent belonging to this exact creator and tenant.
  select * into item from public.inventory_items where id=p_item_id for update;
  if found then
    if item.organization_id is distinct from p_organization_id or item.created_by is distinct from actor
       or item.updated_at is distinct from item.created_at or item.name is distinct from requested.name
       or item.quantity_on_hand is distinct from coalesce(requested.quantity_on_hand,0)
       or exists(select from public.inventory_transactions where inventory_item_id=p_item_id and transaction_type<>'initial') then
      raise exception 'Existing inventory item changed. Review before replay.' using errcode='PT409';
    end if;
  else
  insert into public.inventory_items(id,organization_id,name,description,sku,external_id,quantity_on_hand,
    low_stock_threshold,location,location_address,location_city,location_state,location_country,location_lat,
    location_lng,default_unit_cost,created_by)
  values(p_item_id,p_organization_id,requested.name,requested.description,requested.sku,requested.external_id,
    coalesce(requested.quantity_on_hand,0),coalesce(requested.low_stock_threshold,5),requested.location,
    requested.location_address,requested.location_city,requested.location_state,requested.location_country,
    requested.location_lat,requested.location_lng,requested.default_unit_cost,actor)
  returning * into item;
  end if;
  if item.quantity_on_hand>0 and not exists(select from public.inventory_transactions
    where inventory_item_id=p_item_id and transaction_type='initial') then
    insert into public.inventory_transactions(inventory_item_id,organization_id,user_id,previous_quantity,
      new_quantity,change_amount,transaction_type,notes)
    values(p_item_id,p_organization_id,actor,0,item.quantity_on_hand,item.quantity_on_hand,'initial','Initial stock');
  end if;
  if exists(select 1 from unnest(p_equipment_ids) eid where not exists
    (select from public.equipment where id=eid and organization_id=p_organization_id)) then
    raise exception 'Equipment outside organization' using errcode='42501';
  end if;
  insert into public.equipment_part_compatibility(equipment_id,inventory_item_id)
    select distinct eid,p_item_id from unnest(p_equipment_ids) eid on conflict do nothing;
  if jsonb_array_length(p_rules)>0 and not exists(select from public.part_compatibility_rules
    where inventory_item_id=p_item_id) then
    perform public.bulk_set_compatibility_rules(p_organization_id,p_item_id,p_rules);
  end if;
  insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
    values('inventory-create',p_organization_id,actor,p_item_id::text,digest);
  return item;
end;
$$;
revoke all on function public.create_inventory_item_once(uuid,uuid,jsonb,uuid[],jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: create_inventory_item_once
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION public.create_inventory_item_once(uuid,uuid,jsonb,uuid[],jsonb) TO authenticated;

-- Remember successful work order creation independently of subsequent edits
-- or deletion. Run as invoker so the original insert and read policies apply.
create function public.create_work_order_once(p_order jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v public.work_orders;
  existing public.work_orders;
begin
  v := jsonb_populate_record(null::public.work_orders,p_order);
  if auth.uid() is null or v.created_by is distinct from auth.uid() or v.id is null then
    raise exception 'Invalid work order author or ID' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('work-order:'||v.id,0));
  select * into existing from public.work_orders where id=v.id;
  if found then
    if (existing.organization_id,existing.created_by,existing.equipment_id) is distinct from
       (v.organization_id,v.created_by,v.equipment_id) then raise exception 'Work order ID reused'; end if;
    return existing.id;
  end if;
  insert into public.work_orders(id,organization_id,title,description,equipment_id,priority,status,
    assignee_id,due_date,due_date_has_time,estimated_hours,created_by,is_historical,historical_start_date,
    historical_notes,has_pm)
  values(v.id,v.organization_id,v.title,v.description,v.equipment_id,v.priority,v.status,
    v.assignee_id,v.due_date,v.due_date_has_time,v.estimated_hours,v.created_by,v.is_historical,
    v.historical_start_date,v.historical_notes,v.has_pm);
  return v.id;
end;
$$;
revoke all on function public.create_work_order_once(jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: create_work_order_once
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.create_work_order_once(jsonb) TO authenticated;

create function public.remember_work_order_id() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
    values('work-order',new.organization_id,new.created_by,new.id::text,'');
  return new;
end;
$$;
revoke all on function public.remember_work_order_id() from public,anon,authenticated;
create trigger remember_work_order_id after insert on public.work_orders
  for each row execute function public.remember_work_order_id();

notify pgrst, 'reload schema';
