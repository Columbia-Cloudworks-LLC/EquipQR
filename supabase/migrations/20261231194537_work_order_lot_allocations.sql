-- Keep issue evidence with the inventory transaction, even after cost deletion.
-- Only the charge RPC and correction trigger can write this private record.
create table warehouse.charge_allocations (
  cost uuid primary key,
  submitted jsonb,
  outstanding jsonb not null,
  -- Earlier charges may lack even a matching inventory transaction. A
  -- quantity-only entry can be reconciled into a hold, never onto a shelf.
  issue uuid references public.inventory_transactions(id) on delete cascade,
  constraint charge_allocation_origin check (
    (issue is null and submitted is null) or
    (issue is not null and issue=cost and submitted is not null)
  )
);
alter table warehouse.charge_allocations enable row level security;
revoke all on warehouse.charge_allocations from public, anon, authenticated;

CREATE OR REPLACE FUNCTION "warehouse"."post_adjustment"("p_organization_id" "uuid", "p_request_id" "uuid", "p_item_id" "uuid", "p_delta" integer, "p_reason" "text", "p_work_order_id" "uuid", "from_receipt" boolean) RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
  actor uuid := auth.uid();
  before_count integer;
  after_count integer;
  prior public.inventory_transactions;
BEGIN
  IF actor IS NULL OR public.can_access_inventory(p_organization_id, actor) IS NOT TRUE
     OR (p_work_order_id IS NULL AND public.can_manage_inventory(p_organization_id, actor) IS NOT TRUE)
     OR (p_work_order_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.work_orders w WHERE w.id = p_work_order_id
       AND w.organization_id = p_organization_id AND public.can_access_work_order_costs(w.id, actor)
     )) THEN
    RAISE EXCEPTION 'Inventory change not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Request id and nonzero quantity required' USING ERRCODE = '22023';
  END IF;

  IF p_delta>0 AND NOT from_receipt THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text,1902));
  END IF;
  SELECT quantity_on_hand INTO before_count FROM public.inventory_items
    WHERE id = p_item_id AND organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO prior FROM public.inventory_transactions WHERE id = p_request_id;
  IF FOUND THEN
    IF ROW(prior.organization_id, prior.user_id, prior.inventory_item_id,
           prior.change_amount, prior.work_order_id, prior.notes) IS DISTINCT FROM
       ROW(p_organization_id, actor, p_item_id, p_delta, p_work_order_id, p_reason) THEN
      RAISE EXCEPTION 'Inventory request id reused' USING ERRCODE = '22023';
    END IF;
    RETURN prior.new_quantity;
  END IF;

  -- A receipt release calls this private helper directly. Neither a reason
  -- string nor an inventory adjustment supplied by a client can opt in.
  IF p_delta>0 AND NOT from_receipt AND EXISTS (
    SELECT FROM warehouse.lots l WHERE l.organization_id=p_organization_id AND warehouse.restricted(l)
      AND (l.item=p_item_id OR warehouse.lot_numbers(l.data) && ARRAY(
        SELECT public.inventory_number(n) FROM unnest(warehouse.item_numbers(p_organization_id,p_item_id)) n))
  ) AND (p_work_order_id IS NULL OR p_delta>(
    SELECT -coalesce(sum(change_amount),0) FROM public.inventory_transactions
    WHERE organization_id=p_organization_id AND inventory_item_id=p_item_id AND work_order_id=p_work_order_id
  )) THEN
    RAISE EXCEPTION 'Check active receipt stock. Release the existing lot in Receiving or document a separate delivery.';
  END IF;

  -- A receipt-tracked part must enter through Receiving. A stale client
  -- cannot silently issue another shelf when a pick has multiple sources.
  IF NOT from_receipt AND EXISTS (SELECT FROM warehouse.units u WHERE u.item=p_item_id) THEN
    IF p_work_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'Choose inventory sources on the work order before changing tracked stock';
    END IF;
    IF p_delta>0 THEN RAISE EXCEPTION 'Receive found units into a bin and verify placement first'; END IF;
    IF (SELECT count(*) + CASE WHEN coalesce(sum(qty),0)<before_count THEN 1 ELSE 0 END
          FROM warehouse.shop_positions(p_organization_id,p_item_id))>1 THEN
      RAISE EXCEPTION 'Choose the source bin and lot before taking stock';
    END IF;
  END IF;
  after_count := before_count + p_delta;
  IF after_count < 0 THEN
    RAISE EXCEPTION 'Insufficient stock: requested % units, but only % available', abs(p_delta), before_count;
  END IF;
  UPDATE public.inventory_items SET quantity_on_hand = after_count, updated_at = now()
    WHERE id = p_item_id AND organization_id = p_organization_id;
  INSERT INTO public.inventory_transactions (
    id, inventory_item_id, organization_id, user_id, previous_quantity, new_quantity,
    change_amount, transaction_type, work_order_id, notes
  ) VALUES (
    p_request_id, p_item_id, p_organization_id, actor, before_count, after_count, p_delta,
    (CASE WHEN p_work_order_id IS NOT NULL THEN 'work_order'
          WHEN p_delta < 0 THEN 'usage' ELSE 'restock' END)::public.inventory_transaction_type,
    p_work_order_id, p_reason
  );
  RETURN after_count;
END;
$$;

CREATE OR REPLACE FUNCTION "warehouse"."issue_plan"("l" "warehouse"."lots", "request" "uuid", "actor" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
 r warehouse.reservations;
 pos record;
 remaining integer;
 used integer;
begin
 perform 1 from public.inventory_items where id=l.item and organization_id=l.organization_id for update;
 select * into r from warehouse.reservations where lot=l.id for update;
 if not found or r.planned<=0  then raise exception 'Verify the planned stock first'; end if;
 perform 1 from public.work_orders w where w.id=r.work_order and w.organization_id=l.organization_id
   and w.status not in ('completed','cancelled') and not w.is_historical and public.can_access_work_order_costs(w.id,actor) for share;
 if not found then raise exception 'Work order unavailable'; end if;
 remaining:=r.planned;
 for pos in select p.*,warehouse.placed_units(l,p.bin,p.qty) placed from warehouse.positions p where p.lot=l.id order by p.bin desc for update loop
   exit when remaining=0;
   used:=least(remaining,pos.qty);
   if used>pos.placed then raise exception 'Verify the planned stock first'; end if;
   if used=pos.qty then delete from warehouse.positions where lot=l.id and bin=pos.bin;
   else update warehouse.positions set qty=qty-used where lot=l.id and bin=pos.bin; end if;
   remaining:=remaining-used;
 end loop;
 if remaining>0 then raise exception 'Reconcile missing reserved units'; end if;
 if r.spares=0 then delete from warehouse.reservations where lot=l.id;
 else update warehouse.reservations set planned=0,work_order=null where lot=l.id; end if;
 perform warehouse.post_adjustment(l.organization_id,request,l.item,-r.planned,'Issue reserved parts '||l.tag,r.work_order,true);
end $$;

CREATE OR REPLACE FUNCTION "warehouse"."pick_sources"("org" "uuid", "part_id" "uuid") RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
 with source as (
   select b.lot,b.bin,b.free,b.qty,l.job,l.tag,j.title,l.approved_at,
     (select coalesce(jsonb_agg((s->>'copy')::int),'[]') from jsonb_array_elements(l.stickers) s
      where s->>'purpose'='SHOP' and s->>'state'='verified' and s->>'bin'=b.bin) copies
   from warehouse.shop_positions(org,part_id) b join warehouse.lots l on l.id=b.lot join warehouse.jobs j on j.id=l.job
 ), choices as (
   select lot,bin,free,job,tag,title,approved_at,copies from source where free>0
   union all
   select null,coalesce(nullif(i.location,''),'Unassigned'),
     i.quantity_on_hand-coalesce((select sum(qty) from source),0),null,'Opening balance',null,null,'[]'::jsonb
   from public.inventory_items i where i.id=part_id and i.organization_id=org
 )
 select jsonb_build_object('unit',u.unit,'sku',i.sku,'bins',coalesce((
   select jsonb_agg(code order by code) from warehouse.bins where organization_id=org),'[]'),
   'sources',coalesce((select jsonb_agg(to_jsonb(c)-'approved_at' order by approved_at,lot,bin)
     from choices c where free>0),'[]'))
 from public.inventory_items i left join warehouse.units u on u.item=i.id
 where i.id=part_id and i.organization_id=org
$$;

CREATE OR REPLACE FUNCTION warehouse.post_pick(org uuid, p jsonb, work_id uuid) RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
declare
 part_id uuid:=(p->>'item')::uuid;
 request uuid:=(p->>'request')::uuid;
 actor uuid:=auth.uid();
 selected jsonb:=p->'sources';
 options jsonb;
 line record;
 total int;
 note text;
 prior public.inventory_transactions;
begin
 if (work_id is null and public.can_manage_inventory(org,actor) is not true) or request is null then
   raise exception 'Inventory change not permitted' using errcode='42501';
 end if;
 if jsonb_typeof(selected) is distinct from 'array' or jsonb_array_length(selected) not between 1 and 250
    or exists(select from jsonb_array_elements(selected) e
       where nullif(e->>'bin','') is null or coalesce(e->>'qty','') !~ '^[1-9][0-9]*$')
    or exists(select from jsonb_to_recordset(selected) s(lot uuid,bin text)
       group by lot,bin having count(*)>1) then raise exception 'Check the pick quantities and bins'; end if;
 perform 1 from public.inventory_items where organization_id=org and id=part_id for update;
 if not found then raise exception 'Part unavailable'; end if;
 select sum(s.qty),concat_ws(' · ',nullif(trim(p->>'reason'),''),'Picked '||
   string_agg(concat(s.bin,' / ',coalesce(l.tag,'Opening balance'),' × ',s.qty,' [',s.lot,']'),', ' order by s.lot,s.bin))
 into total,note from jsonb_to_recordset(selected) s(lot uuid,bin text,qty int)
 left join warehouse.lots l on l.id=s.lot and l.item=part_id and l.organization_id=org;
 select * into prior from public.inventory_transactions where id=request;
 if found then
   if (prior.organization_id,prior.user_id,prior.inventory_item_id,prior.change_amount,prior.notes,prior.work_order_id)
      is distinct from (org,actor,part_id,-total,note,work_id) then raise exception 'Inventory request id reused'; end if;
   return jsonb_build_object('replayed',true);
 end if;
 -- Recheck after locking. A reservation, transfer or replacement label
 -- may have changed since the picker opened the dialog.
 perform 1 from warehouse.lots l join warehouse.positions b on b.lot=l.id
   where l.organization_id=org and l.item=part_id order by l.id,b.bin for update of l,b;
 options:=warehouse.pick_sources(org,part_id);
 if options->>'unit' is null then raise exception 'Choose a tracked part'; end if;
 for line in select s.*,c.free,c.job,c.copies from jsonb_to_recordset(selected) s(lot uuid,bin text,qty int,copy int)
   left join jsonb_to_recordset(options->'sources') c(lot uuid,bin text,free int,job uuid,copies jsonb)
     on c.lot is not distinct from s.lot and c.bin=s.bin
 loop
   if line.free is null or line.qty>line.free then raise exception 'Check available units at % and refresh the pick',line.bin; end if;
   if line.copy is not null and not (line.copies @> jsonb_build_array(line.copy)) then
     raise exception 'Sticker replaced or not yet verified. Scan a current shop sticker.';
   end if;
   if line.lot is null then continue; end if;
   delete from warehouse.positions where lot=line.lot and bin=line.bin and qty=line.qty;
   if not found then
     update warehouse.positions set qty=qty-line.qty where lot=line.lot and bin=line.bin;
   end if;
   insert into warehouse.events(id,job,lot,actor,action,payload)
     values(gen_random_uuid(),line.job,line.lot,actor,'issue',
       jsonb_build_object('request',request,'bin',line.bin,'qty',line.qty,'reason',p->>'reason'));
 end loop;
 -- Positions now reconcile to the new total. The stock trigger has no
 -- residual issue to allocate. All rows roll back together on failure.
 perform warehouse.post_adjustment(org,request,part_id,-total,note,work_id,true);
 if work_id is not null then
   insert into warehouse.charge_allocations(cost,issue,submitted,outstanding)
     select request,request,selected,jsonb_agg(jsonb_build_object('lot',s.lot,'bin',s.bin,'qty',s.qty,
       'tag',coalesce(l.tag,'Opening balance'),'job',l.job) order by x.ord)
     from jsonb_array_elements(selected) with ordinality x(v,ord)
     cross join lateral jsonb_to_record(x.v) s(lot uuid,bin text,qty integer)
     left join warehouse.lots l on l.id=s.lot and l.organization_id=org and l.item=part_id;
 end if;
 return jsonb_build_object('saved',true);
end $_$;
revoke all on function warehouse.post_pick(uuid,jsonb,uuid) from public,anon,authenticated;

create or replace function warehouse.pick_stock(org uuid,p jsonb) returns jsonb
language sql set search_path='' as $$
  select warehouse.post_pick(org,p,null)
$$;

-- The existing charge entry point still handles labor and non-warehouse
-- stock. Work-order picks share pricing, team checks, replay and posting.
CREATE OR REPLACE FUNCTION "repair_desk"."add_service_line"("p_organization_id" "uuid", "p_cost_id" "uuid", "p_work_order_id" "uuid", "p_description" "text", "p_quantity" numeric, "p_unit_price_cents" integer, "p_item_id" "uuid", p_sources jsonb) RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  actor uuid := auth.uid();
  job_status text;
  office boolean:=public.is_org_admin(actor,p_organization_id);
  base_cents numeric;
  markup integer;
  prior public.work_order_costs;
BEGIN
  SELECT w.status::text INTO job_status FROM public.work_orders w
    join public.equipment e on e.id=w.equipment_id and e.organization_id=w.organization_id
    WHERE w.id=p_work_order_id AND w.organization_id=p_organization_id
      and service_passport.service_tag_team_access(w.organization_id,e.team_id,e.id) FOR SHARE OF w;
  IF NOT FOUND OR actor IS NULL OR public.can_access_work_order_costs(p_work_order_id, actor) IS NOT TRUE THEN
    RAISE EXCEPTION 'Work order unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_cost_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0 OR p_quantity = 'NaN'::numeric
     OR p_quantity <> round(p_quantity, 2)
     OR (p_item_id IS NOT NULL AND p_quantity <> trunc(p_quantity)) THEN
    RAISE EXCEPTION 'Invalid charge' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_cost_id::text, 0));
  SELECT * INTO prior FROM public.work_order_costs WHERE id = p_cost_id;
  IF FOUND THEN
    IF p_sources IS DISTINCT FROM (select submitted from warehouse.charge_allocations where cost=p_cost_id) THEN
      RAISE EXCEPTION 'Charge id reused' USING ERRCODE = '22023';
    END IF;
    IF ROW(prior.created_by, prior.work_order_id, prior.inventory_item_id, prior.description,
           prior.quantity, prior.unit_price_cents) IS DISTINCT FROM
       ROW(actor, p_work_order_id, p_item_id, p_description, p_quantity, case when office then p_unit_price_cents else prior.unit_price_cents end) THEN
      RAISE EXCEPTION 'Charge id reused' USING ERRCODE = '22023';
    END IF;
    RETURN p_cost_id;
  END IF;
  IF job_status IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'Work order is closed';
  END IF;
  -- Clients outside the office submit quantities only. Never use a supplied
  -- field price, including offline replays created before a rate changed.
  if not coalesce(office,false) then
    if p_item_id is not null then
      if not public.can_access_inventory(p_organization_id,actor) then
        raise exception 'Inventory access required' using errcode='42501'; end if;
      select round(i.default_unit_cost*100) into base_cents from public.inventory_items i
        where i.organization_id=p_organization_id and i.id=p_item_id;
      select (t->>'bps')::integer into markup from repair_desk.pricing r,
        lateral jsonb_array_elements(r.tiers) t where r.organization_id=p_organization_id
        and (t->>'from')::numeric<=base_cents order by (t->>'from')::numeric desc limit 1;
      p_unit_price_cents:=coalesce(round(base_cents*(10000+coalesce(markup,0))/10000),0)::integer;
    else
      select (settings->>'laborCents')::integer into p_unit_price_cents from repair_desk.paper_settings
        where organization_id=p_organization_id and settings->>'enabled'='true';
      p_unit_price_cents:=coalesce(p_unit_price_cents,0);
    end if;
  end if;
  IF p_item_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE id = p_cost_id) THEN
      RAISE EXCEPTION 'Previous charge changed. Check the work order before retrying.';
    END IF;
    IF p_sources IS NOT NULL THEN
      IF (select sum(s.qty) from jsonb_to_recordset(p_sources) s(qty integer)) is distinct from p_quantity THEN
        RAISE EXCEPTION 'The selected sources must cover the charge';
      END IF;
      perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text,1902));
      perform warehouse.post_pick(p_organization_id,jsonb_build_object('request',p_cost_id,'item',p_item_id,
        'reason','Used in work order '||p_work_order_id,'sources',p_sources),p_work_order_id);
    ELSE
      PERFORM public.adjust_inventory_quantity_once(p_organization_id, p_cost_id, p_item_id,
        -p_quantity::integer, 'Used in work order ' || p_work_order_id, p_work_order_id);
    END IF;
  ELSIF p_sources IS NOT NULL THEN
    RAISE EXCEPTION 'Pick a part from inventory';
  END IF;
  INSERT INTO public.work_order_costs (
    id, created_by, work_order_id, description, quantity, unit_price_cents, inventory_item_id, original_quantity
  ) VALUES (
    p_cost_id, actor, p_work_order_id, p_description, p_quantity, p_unit_price_cents,
    p_item_id, CASE WHEN p_item_id IS NOT NULL THEN p_quantity END
  );
  RETURN p_cost_id;
END;
$$;
revoke all on function repair_desk.add_service_line(uuid,uuid,uuid,text,numeric,integer,uuid,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION "repair_desk"."add_service_line"("p_organization_id" "uuid", "p_cost_id" "uuid", "p_work_order_id" "uuid", "p_description" "text", "p_quantity" numeric, "p_unit_price_cents" integer, "p_item_id" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  return repair_desk.add_service_line(p_organization_id,p_cost_id,p_work_order_id,p_description,
    p_quantity,p_unit_price_cents,p_item_id,null);
end;
$$;

-- A partial correction unwinds the last selected source first. A real
-- return follows the same order but enters inspection instead of stock.
create or replace function warehouse.reduce_charge(org uuid, charge public.work_order_costs,
  amount integer, intake uuid default null) returns void
language plpgsql set search_path='' as $$
declare
  a warehouse.charge_allocations;
  src jsonb;
  kept jsonb:='[]';
  remaining integer:=amount;
  portion integer;
  request uuid:=coalesce(intake,gen_random_uuid());
  note text:=case when intake is null then 'Corrected charge ' else 'Returned to receiving ' end||charge.id;
begin
  if amount is null or amount<1 or amount>charge.quantity then raise exception 'Check the correction quantity'; end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,1902));
  perform 1 from public.inventory_items where id=charge.inventory_item_id and organization_id=org for update;
  if not found then raise exception 'Part unavailable'; end if;
  if intake is not null then
    -- Record the unresolved quantity only on the first explicit reconciliation.
    -- The work order and its stock item are both locked by this point.
    insert into warehouse.charge_allocations(cost,outstanding)
      values(charge.id,jsonb_build_array(jsonb_build_object('qty',charge.quantity::integer)))
      on conflict(cost) do nothing;
  end if;
  select * into strict a from warehouse.charge_allocations where cost=charge.id for update;
  if a.issue is null and intake is null then
    raise exception 'Original bin unknown. Use Reconcile in Receiving on the charge.';
  end if;
  if (select sum(qty) from jsonb_to_recordset(a.outstanding) s(qty int)) is distinct from charge.quantity then
    raise exception 'Refresh the charge before correcting stock';
  end if;
  for src in select v from jsonb_array_elements(a.outstanding) with ordinality x(v,n) order by n desc loop
    portion:=least(remaining,(src->>'qty')::int);
    if portion>0 then
      if src->>'lot' is not null then
        perform 1 from warehouse.lots l where l.organization_id=org and l.item=charge.inventory_item_id
          and l.id=(src->>'lot')::uuid and l.job=(src->>'job')::uuid for update;
        if not found then raise exception 'Original lot unavailable. Reconcile in Receiving.'; end if;
        if intake is null then
          insert into warehouse.positions(lot,bin,qty) values((src->>'lot')::uuid,src->>'bin',portion)
          on conflict(lot,bin) do update set qty=warehouse.positions.qty+excluded.qty;
        end if;
        insert into warehouse.events(id,job,lot,actor,action,payload)
          values(gen_random_uuid(),(src->>'job')::uuid,(src->>'lot')::uuid,auth.uid(),
            case when intake is null then 'correct_issue' else 'job_return' end,
            jsonb_build_object('cost',charge.id,'request',request,'bin',src->>'bin','qty',portion));
      elsif intake is null and (src->>'bin') is distinct from
         (select coalesce(nullif(location,''),'Unassigned') from public.inventory_items where id=charge.inventory_item_id) then
        raise exception 'Opening balance moved. Reconcile the bin before restoring stock.';
      end if;
      note:=note||format(' · %s / %s × %s',src->>'bin',src->>'tag',portion);
      remaining:=remaining-portion;
    end if;
    if (src->>'qty')::int>portion then
      kept:=jsonb_build_array(src||jsonb_build_object('qty',(src->>'qty')::int-portion))||kept;
    end if;
  end loop;
  update warehouse.charge_allocations set outstanding=kept where cost=charge.id;
  if intake is null then
    perform warehouse.post_adjustment(org,request,charge.inventory_item_id,amount,note,charge.work_order_id,true);
  end if;
end $$;
revoke all on function warehouse.reduce_charge(uuid,public.work_order_costs,integer,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION "public"."sync_cost_inventory"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  org uuid;
  delta numeric;
begin
  if tg_op='UPDATE' and new.id is distinct from old.id then raise exception 'Cannot reassign a charge'; end if;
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
  if exists(select from warehouse.charge_allocations where cost=old.id) then
    if delta<0 then raise exception 'Use Add from inventory to select sources for additional units'; end if;
    -- A physical return has already reduced the private allocation in
    -- this transaction and created its own unverified receipt.
    if (select coalesce(sum(s.qty),0) from warehouse.charge_allocations a,
         lateral jsonb_to_recordset(a.outstanding) s(qty int) where a.cost=old.id)=old.quantity-delta then
      return null;
    end if;
    perform warehouse.reduce_charge(org,old,delta::int);
    return null;
  end if;
  perform public.adjust_inventory_quantity_once(org, gen_random_uuid(), old.inventory_item_id, delta::integer,
    case when tg_op='DELETE' then 'Restored from deleted work order cost'
      when delta>0 then 'Returned from work order cost quantity reduction'
      else 'Used in work order cost quantity increase' end, old.work_order_id);
  return null;
end;
$$;

-- A physical return reduces the bill, but never credits the shelf until
-- Receiving has inspected, approved and verified its placement.
create or replace function warehouse.return_charge(org uuid,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  ref uuid:=(p->>'request')::uuid;
  charge public.work_order_costs;
  stock public.inventory_items;
  u text;
  amount integer:=(p->>'qty')::integer;
  prior warehouse.events;
begin
  if public.is_org_admin(auth.uid(),org) is not true or public.can_manage_inventory(org,auth.uid()) is not true
     or ref is null then raise exception 'Office and receiving access required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(ref::text,0));
  select * into prior from warehouse.events where id=ref;
  if found then
    if (prior.actor,prior.job,prior.action,prior.payload) is distinct from (auth.uid(),ref,'work_return',p)
       or not exists(select from warehouse.jobs where id=ref and organization_id=org)
       then raise exception 'Request already used for different data'; end if;
    return jsonb_build_object('replayed',true);
  end if;
  select c.* into charge from public.work_order_costs c
    join public.work_orders w on w.id=c.work_order_id and w.organization_id=org
    join warehouse.units u on u.item=c.inventory_item_id
    where c.id=(p->>'cost')::uuid and c.work_order_id=(p->>'work')::uuid
      and c.updated_at=(p->>'updated')::timestamptz and public.can_access_work_order_costs(w.id,auth.uid())
      and w.status not in ('completed','cancelled') for update of c;
  if not found then raise exception 'Charge changed or no longer editable. Refresh the order.' using errcode='PT409'; end if;
  select * into strict stock from public.inventory_items where id=charge.inventory_item_id and organization_id=org;
  select unit into strict u from warehouse.units where item=stock.id;
  perform warehouse.reduce_charge(org,charge,amount,ref);
  perform warehouse.open_intake(org,ref,'JOB',stock.id,u,amount,p->>'bin',p->>'reason',
    jsonb_strip_nulls(jsonb_build_object('sku',stock.sku,'name',stock.name,
      'workOrder',charge.work_order_id,'workCharge',charge.id)));
  if amount=charge.quantity then delete from public.work_order_costs where id=charge.id;
  else update public.work_order_costs set quantity=quantity-amount where id=charge.id; end if;
  insert into warehouse.events(id,job,lot,actor,action,payload) values(ref,ref,ref,auth.uid(),'work_return',p);
  return jsonb_build_object('saved',true);
end $$;
revoke all on function warehouse.return_charge(uuid,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION "warehouse"."receiving_command"("org" "uuid", "op" "text", "p" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
 actor uuid:=auth.uid();
 target uuid:=(p->>'job')::uuid;
 checked jsonb:='{}';
 entry jsonb;
 results jsonb:='[]';
 outcome jsonb;
begin
 if actor is null or public.is_organization_member(actor,org) is not true then raise exception 'Membership required' using errcode='42501'; end if;
 -- A crew member can see verified sources for parts they can consume,
 -- without granting them access to receipt decisions, prices or holds.
 if op='work_sources' then
   if public.can_access_inventory(org,actor) is not true then raise exception 'Inventory access required' using errcode='42501'; end if;
   return warehouse.pick_sources(org,(p->>'item')::uuid)-'sku'||jsonb_build_object('bins','[]'::jsonb);
 end if;
 if op='work_pick' then
   if p->'sources' is null then raise exception 'Select the source bin and lot'; end if;
   perform repair_desk.add_service_line(org,(p->>'request')::uuid,(p->>'work')::uuid,
     p->>'description',(p->>'qty')::numeric,(p->>'price')::int,(p->>'item')::uuid,p->'sources');
   return jsonb_build_object('saved',true);
 end if;
 if op='work_allocations' then
   if public.is_org_admin(actor,org) is not true or not exists (
     select from public.work_orders w where w.id=(p->>'work')::uuid and w.organization_id=org
       and public.can_access_work_order_costs(w.id,actor)) then raise exception 'Work order unavailable' using errcode='42501'; end if;
   -- Empty sources identify tracked charges with no reliable pick history.
   return jsonb_build_object('lines',coalesce((select jsonb_object_agg(c.id,
       case when a.issue is null then '[]'::jsonb else a.outstanding end)
     from public.work_order_costs c join warehouse.units u on u.item=c.inventory_item_id
     left join warehouse.charge_allocations a on a.cost=c.id
     where c.work_order_id=(p->>'work')::uuid),'{}'),
     'bins',coalesce((select jsonb_agg(code order by code) from warehouse.bins where organization_id=org),'[]'));
 end if;
 if op='work_return' then return warehouse.return_charge(org,p); end if;
 -- Only the existing row handlers mutate stock. The same job lock, version,
 -- role, replay key and event history apply to every row, including retries.
 if op='batch' then
   if target is null or jsonb_typeof(p->'rows') is distinct from 'array'
       or jsonb_array_length(p->'rows') not between 1 and 250 then raise exception 'Choose 1 to 250 receipt rows'; end if;
   for entry in select value from jsonb_array_elements(p->'rows') loop
     begin
       if coalesce(entry->>'action','') not in ('receive','count','approve','transfer','label') or
          jsonb_typeof(entry->'params') is distinct from 'object' then raise exception 'Invalid batch operation'; end if;
       outcome:=warehouse.apply_receipt(org,entry->>'action',(entry->'params')||jsonb_build_object('job',target),
           checked,(entry->>'priorApproval')::uuid);
       if entry->>'action'='approve' and outcome ? 'saved'
          and not coalesce((entry#>>'{params,decision,rechecked}')::boolean,false) then
         select checked||coalesce(jsonb_object_agg(l.item::text,l.stock_version),'{}') into checked
           from warehouse.lots l join warehouse.positions s on s.lot=l.id
           where l.id=(entry#>>'{params,id}')::uuid and l.organization_id=org and l.job=target
             and l.stock_version is not null and l.item is not null;
       end if;
     exception when others then
       -- A single PDF may only be downloaded if all its codes are current.
       if p->>'atomic'='true' then raise; end if;
       outcome:=jsonb_build_object('error',sqlerrm);
     end;
     results:=results||jsonb_build_array(outcome);
   end loop;
   return results;
 end if;
 return warehouse.apply_receipt(org,op,p,'{}',null);
end $$;

CREATE OR REPLACE FUNCTION "warehouse"."snapshot"("org" "uuid", "target" "uuid", "actor" "uuid", "manager" boolean) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $_$
 with live as (
   select s.lot,sum(s.free) as available,sum(s.qty-s.placed) as pending
   from warehouse.shop_positions(org,null) s join warehouse.lots l on l.id=s.lot
   where manager and l.job=target group by s.lot
 )
 select jsonb_build_object(
  'asOf',statement_timestamp(),
  'people',case when manager then coalesce((select jsonb_object_agg(p.id::text,p.name)
    from public.profiles p join public.organization_members m on m.user_id=p.id
    where m.organization_id=org and p.deleted_at is null and p.id in (select e.actor from warehouse.events e where e.job=target)),'{}') else '{}'::jsonb end,
  'manager',manager, 'canReleaseSale',manager and public.is_org_admin(actor,org),
  'jobs',coalesce((select jsonb_agg(to_jsonb(j) order by j.created_at desc) from warehouse.jobs j
     where organization_id=org and (manager or actor=any(counters))),'[]'),
  'bins',coalesce((select jsonb_agg(code order by code) from warehouse.bins b where organization_id=org
    and (manager or exists(select from warehouse.jobs j where j.organization_id=org and actor=any(j.counters)))),'[]'),
  'devices',coalesce((select jsonb_agg(d.device) from warehouse.devices d where d.job=target),'[]'),
  'mine',coalesce((select jsonb_agg(d.device) from warehouse.devices d where d.job=target and d.actor=$3),'[]'),
  'aliases',case when manager then coalesce((
    select jsonb_agg(distinct jsonb_strip_nulls(jsonb_build_object('item',l.item,'sku',l.data->>'sku',
      'barcode',l.data->>'barcode','oem',l.data->>'oem','mpn',l.data->>'mpn','alias',l.data->>'alias',
      'casting',l.data->>'casting','aftermarket',l.data->>'aftermarket')))
    from warehouse.lots l where l.organization_id=org and l.item is not null and l.approved_at is not null and l.job<>target
  ),'[]') else '[]'::jsonb end,
  'lots',coalesce((select jsonb_agg(case when manager then to_jsonb(l)||jsonb_build_object(
       'available',coalesce(b.available,0),'awaitingLabels',coalesce(b.pending,0),
       'returnOf',(select jsonb_build_object('job',e.job,'lot',e.lot,'tag',parent.tag,'title',pj.title)
         from warehouse.events e join warehouse.lots parent on e.lot=parent.id join warehouse.jobs pj on pj.id=parent.job
         where e.action='return' and e.id=l.id and parent.organization_id=org),
       'returns',coalesce((select jsonb_agg(jsonb_build_object('receipt',e.id,'tag',child.tag,'title',cj.title,'at',e.occurred,
          'qty',(e.payload->>'qty')::int,'refund',(e.payload->>'refund')::numeric,
          'cost',(e.payload->>'cost')::numeric,'bin',e.payload->>'bin','inspection',e.payload->>'inspection') order by e.occurred)
         from warehouse.events e join warehouse.lots child on child.id=e.id and child.organization_id=org
         join warehouse.jobs cj on cj.id=child.job where e.job=target and e.lot=l.id and e.action='return'),'[]'),
       'plannedReady',not exists(
         select from (
           select p.qty,warehouse.placed_units(l,p.bin,p.qty) placed,
             r.planned-sum(p.qty) over(order by p.bin desc)+p.qty outstanding
           from warehouse.positions p join warehouse.reservations r on r.lot=p.lot
           where p.lot=l.id
         ) plan where least(plan.outstanding,plan.qty)>plan.placed),
       'reservation',(select jsonb_build_object('planned',r.planned,'spares',r.spares,'workOrder',r.work_order)
         from warehouse.reservations r where r.lot=l.id),
       'destinations',warehouse.label_groups(l),
       'balance_qty',(select i.quantity_on_hand from public.inventory_items i where i.id=l.item and i.organization_id=org),
       'balance_version',(select i.updated_at from public.inventory_items i where i.id=l.item and i.organization_id=org),
       'positions',coalesce((select jsonb_object_agg(p.bin,p.qty) from warehouse.positions p where p.lot=l.id),'{}'))
     else to_jsonb(l)-array['decision','proposal','proposed_by','proceeds','listing','expected','original_expected','stock_version'] end order by l.tag)
     from warehouse.lots l left join live b on b.lot=l.id where l.organization_id=org and l.job=target),'[]'),
  'events',case when manager then coalesce((select jsonb_agg(e order by occurred desc) from
    (select lot,actor,action,occurred,payload->>'source' as source,payload->>'reason' as reason, payload->>'qty' as qty,
      payload->>'bin' as bin from warehouse.events where job=target order by occurred desc limit 250) e),'[]') else '[]'::jsonb end
 )
$_$;
