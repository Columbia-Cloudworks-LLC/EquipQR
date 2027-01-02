create index receipt_returns on warehouse.events(job,lot) where action='return';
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
  IF NOT from_receipt AND p_work_order_id IS NULL
     AND EXISTS (SELECT FROM warehouse.units u WHERE u.item=p_item_id) THEN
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

-- Use the same free balance as the inventory list and alternate cards.
-- Stock predating Receiving is offered separately, never as a verified lot.
create function warehouse.pick_sources(org uuid, part_id uuid) returns jsonb
language sql stable set search_path='' as $$
 with source as (
   select b.lot,b.bin,b.free,b.qty,l.job,l.tag,j.title,l.approved_at
   from warehouse.shop_positions(org,part_id) b join warehouse.lots l on l.id=b.lot join warehouse.jobs j on j.id=l.job
 ), choices as (
   select lot,bin,free,job,tag,title,approved_at from source where free>0
   union all
   select null,coalesce(nullif(i.location,''),'Unassigned'),
     i.quantity_on_hand-coalesce((select sum(qty) from source),0),null,'Opening balance',null,null
   from public.inventory_items i where i.id=part_id and i.organization_id=org
 )
 select jsonb_build_object('unit',u.unit,'sku',i.sku,'bins',coalesce((
   select jsonb_agg(code order by code) from warehouse.bins where organization_id=org),'[]'),
   'sources',coalesce((select jsonb_agg(to_jsonb(c)-'approved_at' order by approved_at,lot,bin)
     from choices c where free>0),'[]'))
 from public.inventory_items i left join warehouse.units u on u.item=i.id
 where i.id=part_id and i.organization_id=org
$$;

create function warehouse.pick_stock(org uuid,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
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
 if public.can_manage_inventory(org,actor) is not true or request is null then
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
      is distinct from (org,actor,part_id,-total,note,null::uuid) then raise exception 'Inventory request id reused'; end if;
   return jsonb_build_object('replayed',true);
 end if;
 -- Recheck after locking. A reservation, transfer or replacement label
 -- may have changed since the picker opened the dialog.
 perform 1 from warehouse.lots l join warehouse.positions b on b.lot=l.id
   where l.organization_id=org and l.item=part_id order by l.id,b.bin for update of l,b;
 options:=warehouse.pick_sources(org,part_id);
 if options->>'unit' is null then raise exception 'Choose a tracked part'; end if;
 for line in select s.*,c.free,c.job from jsonb_to_recordset(selected) s(lot uuid,bin text,qty int)
   left join jsonb_to_recordset(options->'sources') c(lot uuid,bin text,free int,job uuid)
     on c.lot is not distinct from s.lot and c.bin=s.bin
 loop
   if line.free is null or line.qty>line.free then raise exception 'Check available units at % and refresh the pick',line.bin; end if;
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
 perform warehouse.post_adjustment(org,request,part_id,-total,note,null,true);
 return jsonb_build_object('saved',true);
end $$;
revoke all on function warehouse.pick_sources(uuid,uuid),warehouse.pick_stock(uuid,jsonb) from public,anon,authenticated;

-- A find or return starts a regular one-container receipt. No balance is
-- credited until the normal inspection, approval and placement steps.
create function warehouse.open_intake(org uuid, ref uuid, kind text, part_id uuid, u text,
  amount int, dest text, reason text, details jsonb) returns void
language plpgsql set search_path='' as $$
declare
 code text:=kind||'-'||upper(left(ref::text,8));
begin
 if amount is null or amount<1 or nullif(btrim(reason),'') is null or length(reason)>500
    or not exists(select from warehouse.bins b where b.organization_id=org and b.code=dest)
    then raise exception 'Enter a positive count, registered bin and reason'; end if;
 perform warehouse.post_receipt(org,'create',jsonb_build_object('job',ref,'request',gen_random_uuid(),
   'containers',jsonb_build_array(kind),'title',left(code||' · '||coalesce(nullif(details->>'sku',''),details->>'name',dest),140)),'{}',null);
 perform warehouse.post_receipt(org,'receive',jsonb_build_object('job',ref,'request',gen_random_uuid(),
    'id',ref,'source',kind,'version',0,'tag',code,'bin',dest,'item',part_id,'unit',u,'qty',amount,
    'data',details||jsonb_build_object('quantity',amount::text,'pack','1','condition','untested',
       'notes',reason,'delivery',code,'measure',case u when 'ea' then 'each' when 'in' then 'inches'
         when 'mm' then 'millimetres' when 'g' then 'grams' else 'millilitres' end)),'{}',null);
end $$;
revoke all on function warehouse.open_intake(uuid,uuid,text,uuid,text,int,text,text,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION "warehouse"."clear_stickers"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
 -- Splitting off the unallocated balance cannot invalidate unchanged
 -- destinations. Recounts still retire every copy, including pending tags.
 if new.qty is distinct from old.qty then
   if old.approved_at is not null and new.approved_at=old.approved_at
      and new.qty<old.qty and new.decision is not distinct from old.decision
      and new.bin=old.bin and new.sale_status=old.sale_status then
     select coalesce(jsonb_agg(s order by ord),'[]') into new.stickers
       from jsonb_array_elements(old.stickers) with ordinality x(s,ord)
       where s->>'purpose'<>'HOLD';
     new.label:=case
       when warehouse.labels_missing(warehouse.label_groups(new),new.stickers) then 'pending'
       when new.stickers @> '[{"state":"printed"}]' then 'printed'
       when new.stickers @> '[{"state":"applied"}]' then 'applied'
       else 'verified' end;
     return new;
   end if;
   new.stickers:='[]';
   if new.approved_at is not null and warehouse.label_groups(new)<>'[]'::jsonb then
     new.label:='pending';
   end if;
 elsif new.label='pending' and new.stickers=old.stickers and not (old.label='pending' and old.approved_at is not null
     and old.decision is not distinct from new.decision and old.sale_status=new.sale_status) then
   new.stickers:='[]';
 end if;
 return new;
end $$;

CREATE OR REPLACE FUNCTION "warehouse"."check_claim"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
 ref text:=warehouse.delivery_ref(new.data->>'delivery');
 prior_tag text;
 serial_key text:=public.inventory_number(new.data->>'serial');
 duplicate record;
begin
 -- The command holds the organization lock for offline and batch writes too.
 if tg_op='UPDATE' and (old.approved_at is not null or
     (new.approved_at is null and (old.data,old.item,old.qty) is not distinct from (new.data,new.item,new.qty)))
   then return new; end if;
 -- Delivery references never distinguish two copies of one serialized unit.
 -- apply_receipt takes the organization transaction lock before these writes.
 if nullif(btrim(new.data->>'serial'),'') is not null and new.qty is distinct from 0 then
   if serial_key is null then raise exception 'Check the serial number'; end if;
   select l.tag,l.bin,j.title into duplicate from warehouse.lots l
   join warehouse.jobs j on j.id=l.job and j.organization_id=new.organization_id
   where l.organization_id=new.organization_id and l.id<>new.id
     -- The returned unit's active claim moves to its linked receipt.
     -- Preserve the original serial in shipment history.
     and not (l.sale_status='shipped' and exists(select from warehouse.events e
       where e.job=l.job and e.lot=l.id and e.action='return'))
     and public.inventory_number(l.data->>'serial')=serial_key and l.qty is distinct from 0
     and case when l.item is not null and new.item is not null then l.item=new.item
              else warehouse.lot_numbers(l.data) && warehouse.lot_numbers(new.data)
                or cardinality(warehouse.lot_numbers(new.data))=0
                or cardinality(warehouse.lot_numbers(l.data))=0 end
   order by l.claimed_at,l.id limit 1;
   if found then
     if public.can_manage_inventory(new.organization_id,auth.uid()) is not true then
       raise exception 'Duplicate serial. Ask a manager to check the original lot';
     end if;
     raise exception 'Duplicate serial. Review the original lot % on % in % for a recount, move or return.',
       duplicate.tag,duplicate.title,duplicate.bin;
   end if;
 end if;
 if tg_op='INSERT' then new.claimed_at:=clock_timestamp(); end if;
 if nullif(btrim(new.data->>'delivery'),'') is not null and (ref is null or length(ref)>120) then
   raise exception 'Enter the actual delivery reference (3 to 120 letters or digits)';
 end if;
 if tg_op='INSERT' and new.split_from is null and ref is not null
    or tg_op='UPDATE' and (old.data->>'delivery') is distinct from (new.data->>'delivery') then
   if public.can_manage_inventory(new.organization_id,auth.uid()) is not true then
     raise exception 'Ask a manager to confirm the delivery reference';
   end if;
 end if;
 select l.tag into prior_tag from warehouse.lots l
 where l.organization_id=new.organization_id and l.job<>new.job
   and (coalesce(public.inventory_number(l.tag),upper(trim(l.tag)))=
        coalesce(public.inventory_number(new.tag),upper(trim(new.tag)))
     or (warehouse.restricted(l) and (l.item=new.item or warehouse.lot_numbers(l.data) && warehouse.lot_numbers(new.data))))
   -- A separately documented later delivery never blocks the original.
   and (l.claimed_at<=new.claimed_at or warehouse.delivery_ref(l.data->>'delivery') is null)
   and (ref is null or ref=warehouse.delivery_ref(l.data->>'delivery'))
 limit 1;
 if found then
   raise exception 'Check tag % on another receipt. Resume that lot or enter a distinct delivery reference for separate stock.',prior_tag;
 end if;
 return new;
end $$;

CREATE OR REPLACE FUNCTION "warehouse"."receipt_matches"("org" "uuid", "terms" "text"[], "part" "uuid", "trace" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
 -- Only trace searches show the context of a matching alternate group.
 -- Group membership is never a direct identity or an opening-stock claim.
 with members as (
   select m.group_id,array_remove(array[public.inventory_number(i.sku),
      public.inventory_number(n.raw_value)],null) as marks
   from public.part_alternate_group_members m
   join public.part_alternate_groups g on g.id=m.group_id and g.organization_id=org
   left join public.part_identifiers n on n.id=m.part_identifier_id and n.organization_id=org
   left join public.inventory_items i on i.id=coalesce(m.inventory_item_id,n.inventory_item_id) and i.organization_id=org
   where nullif(trace,'') is not null and g.status<>'deprecated'
 ), related as (
   select array(select distinct unnest(m.marks) from members m
     where m.group_id in (select group_id from members where trace=any(marks))) as numbers
 )
 select coalesce(jsonb_agg(to_jsonb(hit) order by hit.tag),'[]') from (
   select l.id, l.job, j.title, l.tag, l.container, l.bin, l.data->>'sku' sku, l.data->>'name' name,
     l.data->>'barcode' barcode,
     coalesce(warehouse.lot_numbers(l.data) && related.numbers,false) as related,
     coalesce(l.item=part or warehouse.lot_numbers(l.data) && terms
       or public.inventory_number(l.tag)=trace or public.inventory_number(l.data->>'serial')=trace,false) as direct,
     (select coalesce(sum((e.payload->>'qty')::int),0) from warehouse.events e
       where e.job=l.job and e.lot=l.id and e.action='return') as returned,
     l.qty,l.unit,l.sale_status,warehouse.restricted(l) as restricted,
     warehouse.label_groups(l) as destinations, l.label,
     case when public.inventory_number(l.tag)=trace then 'Lot tag'
       when public.inventory_number(l.data->>'serial')=trace then 'Serial' end as trace,
     case when public.inventory_number(l.data->>'serial')=trace then l.data->>'serial' end as serial,
     exists(select from warehouse.positions pos where pos.lot=l.id
       and warehouse.placed_units(l,pos.bin,pos.qty)<pos.qty) as awaiting,
     case
       when l.data->>'condition'='damaged' then 'Damage'
       when l.expected is not null and l.expected is distinct from l.qty then 'Count variance'
       when l.qty is null then 'Awaiting count'
       when l.item is null or (nullif(l.decision->>'identityEvidence','') is null
         and (l.approved_at is null or l.qty>coalesce((l.decision->>'keep')::int,0)+
           coalesce((l.decision->>'planned')::int,0)+coalesce((l.decision->>'spares')::int,0))
         and warehouse.needs_identity_review(l)) then 'Unresolved marking'
       else 'Other hold' end as "holdReason",
     coalesce(r.planned,0) planned,coalesce(r.spares,0) spares,
     case when l.sale_status in ('cancelled','returned') then 0 else coalesce((l.decision->>'sell')::int,0) end sale,
     coalesce((l.decision->>'keep')::int,0)+coalesce((l.decision->>'planned')::int,0)
       +coalesce((l.decision->>'spares')::int,0) shop,coalesce((l.decision->>'scrap')::int,0) scrap
   from warehouse.lots l join warehouse.jobs j on j.id=l.job and j.organization_id=org
   left join warehouse.reservations r on r.lot=l.id
   cross join related
   where l.organization_id=org and (l.item=part or warehouse.lot_numbers(l.data) && terms
       or (warehouse.lot_numbers(l.data) && related.numbers and warehouse.restricted(l))
       or public.inventory_number(l.tag)=trace or public.inventory_number(l.data->>'serial')=trace)
 ) hit
$$;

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
       'returnOf',(select jsonb_build_object('job',e.job,'lot',e.lot,'tag',parent.tag)
         from warehouse.events e join warehouse.lots parent on e.lot=parent.id
         where e.action='return' and e.id=l.id and parent.organization_id=org),
       'returns',coalesce((select jsonb_agg(jsonb_build_object('receipt',e.id,'at',e.occurred,
          'qty',(e.payload->>'qty')::int,'refund',(e.payload->>'refund')::numeric,
          'cost',(e.payload->>'cost')::numeric,'bin',e.payload->>'bin','inspection',e.payload->>'inspection') order by e.occurred)
         from warehouse.events e where e.job=target and e.lot=l.id and e.action='return'),'[]'),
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

CREATE OR REPLACE FUNCTION "warehouse"."post_receipt"("org" "uuid", "op" "text", "p" "jsonb", "checked" "jsonb", "prior_approval" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
declare
 actor uuid:=auth.uid();
 manager boolean:=public.can_manage_inventory(org,actor) is true;
 target uuid:=(p->>'job')::uuid;
 request uuid:=(p->>'request')::uuid;
 device uuid:=(p->>'device')::uuid;
 lid uuid:=(p->>'id')::uuid;
 j warehouse.jobs;
 l warehouse.lots;
 prior jsonb;
 old_event warehouse.events;
 previous_version timestamptz;
 held integer;
 dest text:=upper(btrim(p->>'bin'));
 source text:=p->>'source';
 amount int:=(p->>'qty')::int;
 info jsonb:=p->'data';
 next_state text:=p->>'state';
 code text:=upper(btrim(p->>'tag'));
 person uuid:=(p->>'counter')::uuid;
begin
 if actor is null or public.is_organization_member(actor,org) is not true then raise exception 'Membership required' using errcode='42501'; end if;
 if op='read' then
   if target is not null and not exists(select from warehouse.jobs where id=target and organization_id=org and (manager or actor=any(counters)))
     then raise exception 'Job unavailable' using errcode='42501'; end if;
   return warehouse.snapshot(org,target,actor,manager);
 end if;
 if request is null or target is null or op is null or (not manager and op not in ('start','finish','count','label')) then
   raise exception 'Receiving permission required' using errcode='42501';
 end if;
 if op='create' then
   insert into warehouse.jobs(id,organization_id,title,containers,created_by)
     values(target,org,p->>'title',array(select distinct upper(trim(v)) from jsonb_array_elements_text(p->'containers') v where trim(v)<>'' order by 1),actor)
     on conflict(id) do nothing;
 end if;
 -- Serialize receipt edits while allowing stock issues to reference this job in the event log.
 select * into j from warehouse.jobs where id=target and organization_id=org and (manager or actor=any(counters)) for no key update;
 if not found then raise exception 'Job unavailable' using errcode='42501'; end if;
 select * into old_event from warehouse.events where id=request;
 if found then
   if (old_event.actor,old_event.job,old_event.action,old_event.payload) is distinct from (actor,target,op,p)
     then raise exception 'Request already used for different data'; end if;
   return jsonb_build_object('replayed',true);
 end if;
 if op='create' then
   if exists(select from warehouse.events where job=target) then raise exception 'Job already exists'; end if;
 elsif op='assign' then
   if person is null or public.is_organization_member(person,org) is not true then raise exception 'Choose an active member'; end if;
   if person=any(j.counters) then
     if exists(select from warehouse.devices dev where job=target and dev.actor=person) then raise exception 'Finish counts first'; end if;
     update warehouse.jobs set counters=array_remove(counters,person) where id=target;
   else update warehouse.jobs set counters=array_append(counters,person) where id=target; end if;
 elsif op='bin' then
   insert into warehouse.bins values(org,dest) on conflict do nothing;
 elsif op='start' then
   insert into warehouse.devices values(target,actor,device) on conflict do nothing;
 elsif op='finish' then
   delete from warehouse.devices d where d.job=target and d.actor=auth.uid() and d.device=(p->>'device')::uuid;
 elsif op in ('close','reopen') then
   if source is null or not source=any(j.containers) then raise exception 'Choose a container'; end if;
   if op='close' then
     if exists(select from warehouse.devices where job=target) then raise exception 'All devices must finish syncing and sign off'; end if;
     if not exists(select from warehouse.lots where job=target and container=source) or
        exists(select from warehouse.lots where job=target and container=source and (approved_at is null or label<>'verified'))
       then raise exception 'Approve and verify every lot before closing'; end if;
     update warehouse.jobs set closed=array_append(closed,source) where id=target and not source=any(closed);
   else
     update warehouse.jobs set closed=array_remove(closed,source) where id=target;
     update warehouse.lots set label='pending',version=version+1 where job=target and container=source
       and label='verified' and stickers='[]';
   end if;
 else
   select * into l from warehouse.lots where id=lid and job=target and organization_id=org for update;
   if l.id is null and op<>'receive' and op<>'count' then raise exception 'Lot unavailable'; end if;
   if coalesce(l.version,0) is distinct from (p->>'version')::integer then raise exception 'Lot changed. Reload and recount before retrying' using errcode='PT409'; end if;
   prior:=to_jsonb(l);
   if op in ('receive','count') then
     if op='receive' and l.id is not null and nullif(btrim(p->>'reason'),'') is null
       then raise exception 'Enter a correction reason'; end if;
     if l.approved_at is not null or (l.id is not null and (l.container<>source or l.tag<>code))
       or source is null or not source=any(j.containers) or source=any(j.closed)
       or jsonb_typeof(info) is distinct from 'object' or octet_length(info::text)>30000
       then raise exception 'Check container, lot and receiving details'; end if;
     if exists(select from jsonb_each(info) e where jsonb_typeof(e.value)<>'string')
        or (op='count' and amount is null) or (l.qty is not null and amount is null)
        then raise exception 'Provide valid receipt fields and a count'; end if;
     if exists(select from unnest(string_to_array(info->>'photos','|')) f
       where (split_part(f,'/',1)<>org::text or split_part(f,'/',2)<>target::text or
         (split_part(f,'/',3)<>actor::text and not coalesce(f=any(string_to_array(l.data->>'photos','|')),false))))
       then raise exception 'Check receipt photo source'; end if;
     if op='count' and (device is null or not exists(select from warehouse.devices d where d.job=target and d.actor=auth.uid() and d.device=(p->>'device')::uuid))
       then raise exception 'Start this counting device first'; end if;
     if not manager and l.id is not null and l.counted_by is not null and l.counted_by<>actor then raise exception 'Ask a manager to reconcile this count'; end if;
     if nullif(info->>'serial','') is not null and amount>1 then raise exception 'Use one tag per serial number'; end if;
     if l.id is not null and amount is distinct from l.qty and l.qty is not null and nullif(btrim(p->>'reason'),'') is null
       then raise exception 'Enter a recount reason'; end if;
     if manager then
       l.expected:=(p->>'expected')::int;
       l.item:=(p->>'item')::uuid;
       if l.item is not null then
         select updated_at into strict l.stock_version from public.inventory_items where id=l.item and organization_id=org;
       end if;
     end if;
     if l.id is null then
       insert into warehouse.lots(id,organization_id,job,container,tag,bin,data,qty,unit,expected,item,stock_version,counted_by,counted_at)
         values(lid,org,target,source,code,dest,info,amount,p->>'unit',l.expected,l.item,l.stock_version,
           case when amount is not null then actor end,case when amount is not null then now() end);
     else
       update warehouse.lots set data=info,bin=dest,qty=amount,unit=p->>'unit',expected=l.expected,item=l.item,
          stock_version=l.stock_version,counted_by=case when amount is distinct from l.qty then actor else l.counted_by end,
          counted_at=case when amount is distinct from l.qty then now() else l.counted_at end,
          label='pending',proposal=null,proposed_by=null,version=version+1 where id=lid;
     end if;
   elsif op='label' then
     if (l.approved_at is not null and not manager) or (l.container=any(j.closed)
       and (not manager or coalesce(p->>'label','') not in ('replace_range','applied','verified','place')
         or (p->>'label'='replace_range' and nullif(btrim(p->>'reason'),'') is null)))
       then raise exception 'Reopen the container or ask a manager'; end if;
     -- A single SHOP lot sticker can shrink after a pick without changing
     -- its destination. mark_label also checks the live position below.
     if p->>'label'='replace_range' and p ? 'remaining' then
       held:=(p->>'first')::int-1;
       info:=l.stickers->held;
       if (p->>'copies')::int is distinct from 1 or held is null or held<0 or
          info->>'purpose' is distinct from 'SHOP' or info->>'mode' is distinct from 'lot'
          or (info->>'needed')::int is distinct from 1 or coalesce((p->>'remaining')::int,0)<1 then
         raise exception 'Refresh and select one lot label';
       end if;
       l.stickers:=jsonb_set(l.stickers,array[held::text,'qty'],to_jsonb((p->>'remaining')::int));
     end if;
     perform warehouse.mark_label(l,p);
   elsif op='propose' then
     if l.approved_at is not null or l.container=any(j.closed) or jsonb_typeof(p->'decision') is distinct from 'object'
         or octet_length((p->'decision')::text)>30000 then raise exception 'Review an open lot before proposing'; end if;
     update warehouse.lots set version=version+1,proposal=(p->'decision')-array['rechecked','balanceVersion','variance','loss'],proposed_by=actor where id=lid;
   elsif op='approve' then
     if coalesce((p#>>'{decision,sell}')::integer,0)>0 and not public.is_org_admin(actor,org)
       then raise exception 'Owner or administrator approval required for sale stock' using errcode='42501'; end if;
     if l.container=any(j.closed) or jsonb_typeof(p->'decision') is distinct from 'object' then raise exception 'Check the decision and container'; end if;
     perform warehouse.check_decision(l,p->'decision',actor);
     -- A successful stock posting keeps the item locked for this transaction.
     -- Only later lots counted against that same opening version may follow it.
     -- The event's prior snapshot and the lot's stored count version stay intact.
     if l.item is not null and l.stock_version is not null
        and (checked->>l.item::text)::timestamptz=l.stock_version then
       select updated_at into strict l.stock_version from public.inventory_items
        where id=l.item and organization_id=org;
     elsif prior_approval is not null and l.item is not null and l.stock_version is not null then
       -- Across transactions the earlier item lock is gone. Recover the
       -- posting time only from this manager's matching receipt event.
       -- Both approved_at and the inventory update trigger use now().
       -- release_stock locks the item and rejects any intervening movement.
       select earlier.approved_at into previous_version
         from warehouse.events e join warehouse.lots earlier on earlier.id=e.lot
         where e.id=prior_approval and e.job=target and e.actor=auth.uid() and e.action='approve'
           and earlier.organization_id=org and earlier.job=target and earlier.approved_by=auth.uid()
           and earlier.item=l.item and earlier.stock_version=l.stock_version
           and not coalesce((earlier.decision->>'rechecked')::boolean,false)
           and exists(select from warehouse.positions pos where pos.lot=earlier.id);
       if previous_version is not null then l.stock_version:=previous_version; end if;
     end if;
     l:=warehouse.release_stock(l,p->'decision',actor,request);
     if coalesce((l.decision->>'planned')::int,0)+coalesce((l.decision->>'spares')::int,0)>0 then
       insert into warehouse.reservations(lot,planned,spares,work_order)
       values(lid,coalesce((l.decision->>'planned')::int,0),coalesce((l.decision->>'spares')::int,0),
         case when (l.decision->>'planned')::int>0 then (l.decision->>'workOrder')::uuid end);
     end if;
     update warehouse.lots set version=version+1,item=l.item,proposal=null,proposed_by=null,approved_by=actor,approved_at=l.approved_at,decision=l.decision,sale_status=l.sale_status,
        label=case when warehouse.label_groups(l) <> jsonb_build_array(jsonb_build_object('purpose','HOLD','bin',l.bin,'qty',l.qty))
                   then 'pending' else label end where id=lid;
   elsif op='issue_plan' then
     perform warehouse.issue_plan(l,request,actor);
     update warehouse.lots set version=version+1 where id=lid;
   elsif op='release_reserve' then
     if nullif(trim(p->>'reason'),'') is null then raise exception 'Record a reservation release reason'; end if;
     perform 1 from public.inventory_items where id=l.item and organization_id=org for update;
     delete from warehouse.reservations where lot=lid;
     if not found then raise exception 'No reservation to release'; end if;
     update warehouse.lots set version=version+1 where id=lid;
   elsif op='split_hold' then
     -- Split only the unallocated balance. Issued shop units stay allocated
     -- to the original lot even after its current positions have decreased.
     if l.approved_at is null or l.container=any(j.closed) or nullif(btrim(p->>'reason'),'') is null
        or nullif(code,'') is null or nullif(l.data->>'serial','') is not null
       then raise exception 'Reopen the container and provide a new tag and reason for an approved lot'; end if;
     held:=l.qty-coalesce((l.decision->>'keep')::int,0)-coalesce((l.decision->>'planned')::int,0)
       -coalesce((l.decision->>'spares')::int,0)-coalesce((l.decision->>'scrap')::int,0)
       -case when l.sale_status in ('returned','cancelled') then 0 else coalesce((l.decision->>'sell')::int,0) end;
     if held<=0 or held>=l.qty or amount is distinct from held then raise exception 'Check the remaining hold balance'; end if;
     if exists(select from warehouse.lots where job=target and tag=code) then raise exception 'Choose an unused tag'; end if;
     -- Reset package counts to stock units so a recount never restores the original pack size.
     info:=l.data||jsonb_build_object('pack','1','measure',case l.unit when 'ea' then 'each' when 'in' then 'inches'
        when 'mm' then 'millimetres' when 'g' then 'grams' else 'millilitres' end);
     insert into warehouse.lots(id,organization_id,job,container,tag,bin,data,qty,unit,expected,item,
        stock_version,counted_by,counted_at,split_from)
       values(request,org,target,l.container,code,l.bin,
         info||jsonb_build_object('condition','untested','quantity',held::text),held,l.unit,
         case when l.expected is not null then least(held,l.expected) end,l.item,
         (select updated_at from public.inventory_items where id=l.item and organization_id=org),
         l.counted_by,l.counted_at,l.tag);
     update warehouse.lots set version=version+1,qty=l.qty-held,
       original_qty=coalesce(l.original_qty,l.qty),original_expected=case when l.original_qty is null then l.expected else l.original_expected end,
       expected=case when l.expected is not null then greatest(l.expected-held,0) end,
       data=info||jsonb_build_object('quantity',(l.qty-held)::text),
       label=case when exists(select from warehouse.positions where lot=lid) or l.sale_status in ('reserved','listed','sold','picked')
          then 'pending' else label end
       where id=lid;
   elsif op='reverse' then
     if l.sale_status<>'none' and not public.is_org_admin(actor,org)
       then raise exception 'Owner or administrator approval required to reverse sale stock' using errcode='42501'; end if;
     if l.container=any(j.closed) or l.approved_at is null or l.sale_status not in ('reserved','none','cancelled','returned')
       or nullif(trim(p->>'reason'),'') is null then raise exception 'Reopen the container, clear any listing and supply a reason'; end if;
     amount:=coalesce((l.decision->>'keep')::int,0)+coalesce((l.decision->>'planned')::int,0)+coalesce((l.decision->>'spares')::int,0);
     if amount>0 then
       perform 1 from public.inventory_items where id=l.item and organization_id=org for update;
       if (select coalesce(sum(qty),0) from warehouse.positions where lot=lid)<>amount then raise exception 'Some stock was already issued'; end if;
       delete from warehouse.reservations where lot=lid;
       delete from warehouse.positions where lot=lid;
       perform warehouse.post_adjustment(org,request,l.item,-amount,'Reverse receipt '||l.tag||' · '||(p->>'reason'),null,true);
     end if;
     update warehouse.lots set version=version+1,decision=null,approved_at=null,approved_by=null,sale_status='none',listing=null,proceeds=null,label='pending' where id=lid;
   elsif op='transfer' then
     if l.container=any(j.closed) then raise exception 'Reopen the container before moving stock'; end if;
     perform 1 from public.inventory_items where id=l.item and organization_id=org for update;
     if dest=source or amount is null or amount<=0 or not exists(select from warehouse.bins b where b.organization_id=org and b.code=dest)
       then raise exception 'Choose a different registered bin and positive quantity'; end if;
     perform 1 from warehouse.positions where lot=lid and bin=source and qty>=amount for update;
     if not found then raise exception 'Insufficient stock in this bin'; end if;
     delete from warehouse.positions where lot=lid and bin=source and qty=amount;
     update warehouse.positions set qty=qty-amount where lot=lid and bin=source;
     insert into warehouse.positions values(lid,dest,amount) on conflict(lot,bin) do update set qty=warehouse.positions.qty+excluded.qty;
     update warehouse.lots set version=version+1,label='pending',
       stickers=coalesce((select jsonb_agg(s order by (s->>'copy')::int)
         from jsonb_array_elements(l.stickers) s where l.label in ('verified','pending')
         and s->>'state'='verified' and (s->>'purpose'<>'SHOP' or s->>'bin' not in (source,dest))),'[]')
       where id=lid;
   elsif op='return' then
     if not public.is_org_admin(actor,org) then raise exception 'Owner or administrator approval required' using errcode='42501'; end if;
     if l.sale_status<>'shipped' or amount is null or amount<=0
        or amount+(select coalesce(sum((e.payload->>'qty')::int),0) from warehouse.events e
          where e.job=target and e.lot=lid and e.action='return')>coalesce((l.decision->>'sell')::int,0)
        or coalesce(p->>'refund','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
        or coalesce(p->>'cost','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
        or nullif(trim(p->>'inspection'),'') is null or p->>'confirmed' is distinct from 'yes'
       then raise exception 'Confirm the received units, inspection, refund and return costs'; end if;
     -- The event is the link to a separate receipt. Its ID and the child
     -- receipt are committed together, leaving the original closeout intact.
     insert into warehouse.events(id,job,lot,actor,action,payload,prior)
       values(request,target,lid,actor,op,p,prior);
     perform warehouse.open_intake(org,request,'RETURN',l.item,l.unit,amount,dest,p->>'inspection',
       jsonb_strip_nulls(jsonb_build_object('sku',l.data->>'sku','name',l.data->>'name',
         'barcode',l.data->>'barcode','mpn',l.data->>'mpn','manufacturer',l.data->>'manufacturer',
         'serial',l.data->>'serial')));
     update warehouse.lots set version=version+1 where id=lid;
     return jsonb_build_object('saved',true);
   elsif op='sale' then
     if not public.is_org_admin(actor,org) then raise exception 'Owner or administrator approval required' using errcode='42501'; end if;
     if l.label<>'verified' and next_state<>'cancelled' then raise exception 'Verify the current tag first'; end if;
     if next_state is null or (l.sale_status||'>'||next_state) not in ('reserved>listed','reserved>cancelled','listed>sold','listed>cancelled','sold>picked','sold>cancelled','picked>shipped','picked>cancelled')
       then raise exception 'Invalid listing transition'; end if;
     if next_state='listed' and nullif(trim(p->>'listing'),'') is null then raise exception 'Enter a listing ID'; end if;
     if next_state='listed' and p->>'photoReviewed' is distinct from 'true'
       then raise exception 'Confirm the markings and condition in the selected photos'; end if;
     if next_state='listed' and (nullif(trim(l.data->>'dimensions'),'') is null or nullif(trim(l.data->>'weight'),'') is null
       or nullif(trim(l.decision->>'test'),'') is null or not exists(
         select from storage.objects o where o.bucket_id='receipt-evidence' and o.name=any(string_to_array(l.data->>'photos','|'))
          and o.name=any(string_to_array(p->>'sharedPhotos','|')) and split_part(o.name,'/',1)=org::text and split_part(o.name,'/',2)=target::text))
       then raise exception 'Select a verified product photo and provide dimensions, weight and inspection evidence'; end if;
     if next_state='sold' and coalesce(p->>'proceeds','') !~ '^-?[0-9]+(\.[0-9]{1,2})?$' then raise exception 'Enter actual net proceeds'; end if;
     update warehouse.lots set version=version+1,sale_status=next_state,
        label=case when next_state='cancelled' then 'pending' else label end,
        listing=case when next_state='listed' then p->>'listing' else listing end,
        proceeds=case when next_state='sold' then (p->>'proceeds')::numeric when next_state='cancelled' then null else proceeds end
       where id=lid;
   else raise exception 'Unknown receiving operation'; end if;
 end if;
 insert into warehouse.events(id,job,lot,actor,action,payload,prior) values(request,target,lid,actor,op,p,prior);
 return jsonb_build_object('saved',true);
end $_$;

CREATE OR REPLACE FUNCTION "warehouse"."apply_receipt"("org" "uuid", "op" "text", "p" "jsonb", "checked" "jsonb", "prior_approval" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
declare
 actor uuid:=auth.uid();
 manager boolean:=public.can_manage_inventory(org,actor) is true;
 target uuid:=(p->>'job')::uuid;
 request uuid:=(p->>'request')::uuid;
 j warehouse.jobs;
 l warehouse.lots;
 old_event warehouse.events;
 result jsonb;
 sheet warehouse.manifests;
 stock public.inventory_items;
 member record;
 current_lot warehouse.lots;
 outcomes jsonb:=coalesce(p->'outcomes','[]');
 counter_name text;
 previous jsonb:='[]';
 media text;
 code text;
begin
 if actor is null or public.is_organization_member(actor,org) is not true then
   raise exception 'Membership required' using errcode='42501';
 end if;
 -- Lock before taking any job/stock row locks. A batch may include
 -- multiple parts that a second receipt is also about to reconcile.
 if op in ('receive','count','approve','identify','split_hold','pick','found','return') then
   perform pg_advisory_xact_lock(hashtextextended(org::text,1902));
 end if;
 if op='read' then
   result:=warehouse.post_receipt(org,op,p,checked,prior_approval);
   if manager and target is not null then
     select * into sheet from warehouse.manifests m where m.job=target and m.actor=auth.uid();
     result:=result||jsonb_build_object('draft',sheet.draft,'remaining',coalesce(sheet.remaining,0),'revision',sheet.revision,
       'handoff',sheet.handoff,
       'sheets',warehouse.sheet_overview(target),
       'priorLots',(select coalesce(jsonb_agg(jsonb_build_object(
           'id',a.id,'job',a.job,'tag',a.tag,'title',b.title,'delivery',a.data->>'delivery',
           'bin',a.bin,'serial',case when a.qty is distinct from 0 and not exists(
             select from warehouse.events e where e.job=a.job and e.lot=a.id and e.action='return')
             then a.data->>'serial' end,
           'claimed',a.claimed_at,'item',a.item,'restricted',warehouse.restricted(a),'keys',warehouse.lot_numbers(a.data))),'[]')
           from warehouse.lots a join warehouse.jobs b on b.id=a.job
           where a.organization_id=org and a.job<>target),
       'otherPending',(select coalesce(sum(remaining),0) from warehouse.manifests m
         where m.job=target and m.actor<>auth.uid()));
   end if;
   return result;
 end if;
 if op in ('pick_sources','pick','found') then
   if not manager or request is null then raise exception 'Manager required' using errcode='42501'; end if;
   if op='pick_sources' then return warehouse.pick_sources(org,(p->>'item')::uuid); end if;
   if op='pick' then return warehouse.pick_stock(org,p); end if;
   select * into old_event from warehouse.events where id=request;
   if found then
     if (old_event.actor,old_event.job,old_event.action,old_event.payload) is distinct from (actor,request,op,p)
       or not exists(select from warehouse.jobs where id=request and organization_id=org)
       then raise exception 'Request already used for different data'; end if;
     return jsonb_build_object('replayed',true);
   end if;
   select * into strict stock from public.inventory_items where organization_id=org and id=(p->>'item')::uuid;
   select u.unit into strict code from warehouse.units u where u.item=stock.id;
   perform warehouse.open_intake(org,request,'FOUND',stock.id,code,(p->>'qty')::int,p->>'bin',p->>'reason',
     jsonb_strip_nulls(jsonb_build_object('sku',stock.sku,'name',stock.name,'serial',nullif(trim(p->>'serial'),''))));
   insert into warehouse.events(id,job,lot,actor,action,payload) values(request,request,request,actor,op,p);
   return jsonb_build_object('saved',true);
 end if;
 if op='find' then
   if not manager then raise exception 'Receiving permission required' using errcode='42501'; end if;
   return warehouse.receipt_matches(org,array(select public.inventory_number(value)
       from jsonb_array_elements_text(p->'numbers')
       union select public.inventory_number(n) from unnest(warehouse.item_numbers(org,(p->>'item')::uuid)) n),
       (p->>'item')::uuid,public.inventory_number(p->>'trace'));
 end if;
 if op is null or op not in ('manifest','handoff','identify','packet','quotes','approve','close') then
   return warehouse.post_receipt(org,op,p,checked,prior_approval);
 end if;
 if not manager or request is null then raise exception 'Receiving permission required' using errcode='42501'; end if;
 select * into j from warehouse.jobs where id=target and organization_id=org for no key update;
 if not found then raise exception 'Job unavailable' using errcode='42501'; end if;
 select * into old_event from warehouse.events where id=request;
 if found then
   if (old_event.actor,old_event.job,old_event.action,old_event.payload) is distinct from (actor,target,op,p)
     then raise exception 'Request already used for different data'; end if;
   return jsonb_build_object('replayed',true);
 end if;
 if op='manifest' then
   select * into sheet from warehouse.manifests m where m.job=target and m.actor=auth.uid();
   if sheet.revision=request then return jsonb_build_object('saved',true,'sheets',warehouse.sheet_overview(target)); end if;
   if sheet.revision is distinct from (p->>'base')::uuid then
     raise exception 'Manifest changed elsewhere. Copy your local edits before loading the saved manifest.' using errcode='PT409';
   end if;
   if jsonb_typeof(p->'draft') is distinct from 'object' or octet_length((p->'draft')::text)>4000000
     or (p->>'remaining')::int>0 and j.containers <@ j.closed then raise exception 'Check manifest size and open containers'; end if;
   -- Every saved sheet must be readable by the receiving workspace.
   if (p->'draft' ? 'sheetId' and jsonb_typeof(p#>'{draft,sheetId}')<>'string') or
     jsonb_typeof(p#>'{draft,text}') is distinct from 'string' or
     jsonb_typeof(p#>'{draft,errors}') is distinct from 'array' or
     exists(select from unnest(array['mapping','accepted','posted','reasons']) k
            where jsonb_typeof(p->'draft'->k) is distinct from 'object') then
     raise exception 'Incomplete manifest draft';
   end if;
   if exists(select from jsonb_array_elements(p#>'{draft,errors}') e where jsonb_typeof(e)<>'string')
     or exists(select from unnest(array['mapping','accepted','posted','reasons']) k
       cross join lateral jsonb_each(p->'draft'->k) e where jsonb_typeof(e.value)<>'string') then
     raise exception 'Invalid manifest entry';
   end if;
   if p ? 'outcomes' and (jsonb_typeof(outcomes) is distinct from 'array' or octet_length(outcomes::text)>4000000
     or exists(select from jsonb_array_elements(outcomes) e where
       jsonb_typeof(e->'row') is distinct from 'number' or jsonb_typeof(e->'tag') is distinct from 'string'
       or jsonb_typeof(e->'source') is distinct from 'string' or jsonb_typeof(e->'reason') is distinct from 'string'
       or coalesce(e->>'state','') not in ('posted','pending','failed','skipped'))
     or (select count(*) from jsonb_array_elements(outcomes) e where e->>'state' in ('pending','failed'))
        is distinct from (p->>'remaining')::int) then raise exception 'Check manifest row outcomes'; end if;
   previous:=coalesce(sheet.history,'[]');
   if sheet.outcomes<>'[]' and sheet.draft->>'sheetId' is distinct from p#>>'{draft,sheetId}' then
     -- The operator confirmed replacing this sheet. Retain the trace of
     -- discarded rows without keeping the private draft or blocking closure.
     select coalesce(jsonb_agg(case when e->>'state' in ('pending','failed') then
       e||jsonb_build_object('state','superseded','reason','Sheet replaced · '||(e->>'reason')) else e end),'[]')
       into sheet.outcomes from jsonb_array_elements(sheet.outcomes) e;
     sheet.remaining:=0;
     previous:=previous||jsonb_build_array(warehouse.sheet_summary(sheet)||jsonb_build_object('archived',true));
   end if;
   -- Attribution belongs to the saved row, not the last person to touch the
   -- sheet. Only the server assigns it. A new sheet starts a fresh chain.
   if sheet.draft->>'sheetId' is distinct from p#>>'{draft,sheetId}' then
     sheet.outcomes:='[]';
     sheet.handoff:=null;
   end if;
   select name into counter_name from public.profiles where id=actor and deleted_at is null;
   if exists(select from jsonb_array_elements(outcomes) e where e ? 'rowId'
        group by e->>'rowId' having count(*)>1 or nullif(e->>'rowId','') is null)
     then raise exception 'Duplicate or empty manifest row identity'; end if;
   -- Stable draft IDs survive a tag correction and reordering. For sheets
   -- from older clients, match the original tag and line on first save.
   with prior as (
     select a,coalesce(a->>'rowId',a->>'row'||':'||(a->>'tag')) k
       from jsonb_array_elements(sheet.outcomes) a
   )
   select coalesce(jsonb_agg((e-array['origin','editor','originalTag']) ||
     jsonb_build_object('origin',coalesce(a->>'origin',counter_name,'Former counter'),
       'originalTag',coalesce(a->>'originalTag',a->>'tag',e->>'tag'),
       'editor',case when (a-array['origin','editor','originalTag','row']) is not distinct from
         (e-array['origin','editor','originalTag','row']) then coalesce(a->>'editor',a->>'origin',counter_name)
         else coalesce(counter_name,'Former counter') end)
     order by ord),'[]') into outcomes
   from jsonb_array_elements(outcomes) with ordinality as incoming(e,ord)
   left join prior on prior.k=coalesce(e->>'rowId',e->>'row'||':'||(e->>'tag'))
     or (not (a ? 'rowId') and e ? 'rowId' and a->>'tag'=e->>'tag' and a->>'row'=e->>'row');
   insert into warehouse.manifests(job,actor,revision,draft,remaining,outcomes,history,saved_at,handoff)
     values(target,actor,request,p->'draft',(p->>'remaining')::integer,outcomes,previous,clock_timestamp(),sheet.handoff)
     on conflict on constraint manifests_pkey do update set revision=excluded.revision,draft=excluded.draft,
       remaining=excluded.remaining,outcomes=excluded.outcomes,history=excluded.history,saved_at=excluded.saved_at,handoff=excluded.handoff;
   return jsonb_build_object('saved',true,'sheets',warehouse.sheet_overview(target));
 elsif op='handoff' then
   if nullif(btrim(p->>'reason'),'') is null or nullif(p->>'from','')::uuid=actor then
     raise exception 'Select another counter and record the reason for taking over';
   end if;
   -- The job lock serializes both saves and handoffs. Never overwrite an
   -- unposted sheet or accept a handoff based on a stale review.
   select * into sheet from warehouse.manifests m where m.job=target and m.actor=auth.uid();
   if sheet.remaining>0 or sheet.revision is distinct from (p->>'base')::uuid then
     raise exception 'Finish your own sheet and refresh before taking over';
   end if;
   if sheet.revision is not null then
     previous:=sheet.history || case when sheet.outcomes='[]' then '[]'::jsonb
         else jsonb_build_array(warehouse.sheet_summary(sheet)) end;
     delete from warehouse.manifests m where m.job=target and m.actor=auth.uid();
   end if;
   update warehouse.manifests m set actor=auth.uid(),revision=request,saved_at=clock_timestamp(),
     outcomes=(select coalesce(jsonb_agg(e||jsonb_build_object('origin',coalesce(e->>'origin',
       (select name from public.profiles where id=m.actor and deleted_at is null),'Former counter')) order by ord),'[]')
       from jsonb_array_elements(m.outcomes) with ordinality as incoming(e,ord)),
     handoff=request,history=previous||m.history where m.job=target and m.actor=(p->>'from')::uuid
     and m.remaining>0 and m.revision=(p->>'revision')::uuid;
   if not found then raise exception 'Manifest changed elsewhere. Refresh before taking over.' using errcode='PT409'; end if;
 elsif op='close' then
   if exists(select from warehouse.manifests m where m.job=target and m.remaining>0) then
     raise exception 'Resolve or explicitly skip every manifest row before sign-off';
   end if;
   return warehouse.post_receipt(org,op,p,checked,prior_approval);
 elsif op='approve' then
   select * into l from warehouse.lots where job=target and id=(p->>'id')::uuid;
   if coalesce((p#>>'{decision,keep}')::int,0)+coalesce((p#>>'{decision,planned}')::int,0)+
      coalesce((p#>>'{decision,spares}')::int,0)+coalesce((p#>>'{decision,sell}')::int,0)>0
      and warehouse.needs_identity_review(l) then
     if warehouse.verified_identity(l,p->'decision') is not true
       then raise exception 'Verify the manufacturer and physical number. Do not register alternate markings as aliases.'; end if;
   end if;
   return warehouse.post_receipt(org,op,p,checked,prior_approval);
 elsif op='identify' then
   -- Assign one catalog identity, retaining each physical lot and count.
   code:=public.inventory_number(p->>'sku');
   if code is null or jsonb_typeof(p->'versions') is distinct from 'object'
     or (select count(*) from jsonb_object_keys(p->'versions'))<2 then raise exception 'Choose matching lots'; end if;
   if nullif(p->>'item','') is not null then
     select * into strict stock from public.inventory_items where organization_id=org and id=(p->>'item')::uuid
       and public.inventory_number(sku)=code for share;
   else
     if exists(select from public.inventory_items where organization_id=org and public.inventory_number(sku)=code)
       then raise exception 'Select the existing catalog part'; end if;
     stock:=public.create_inventory_item_once(org,gen_random_uuid(),jsonb_build_object('name',p->>'name','sku',p->>'sku',
       'quantity_on_hand',0,'low_stock_threshold',0),'{}','[]');
   end if;
   for member in select * from jsonb_each_text(p->'versions') loop
     select * into strict current_lot from warehouse.lots where job=target and id=member.key::uuid for update;
     if (l.unit is not null and l.unit<>current_lot.unit) or current_lot.version is distinct from member.value::int or current_lot.item is not null
       or current_lot.approved_at is not null or current_lot.proposal is not null or current_lot.container=any(j.closed)
       or nullif(btrim(current_lot.data->>'serial'),'') is not null
       or public.inventory_number(current_lot.data->>'sku') is distinct from code then
         raise exception 'Check the open lots and SKU before linking';
     end if;
     l.unit:=current_lot.unit;
     update warehouse.lots set version=version+1,item=stock.id,stock_version=stock.updated_at where id=current_lot.id;
   end loop;
 elsif op='quotes' then
   if jsonb_typeof(p->'prices') is distinct from 'object' or nullif(btrim(p->>'source'),'') is null
      or nullif(p->>'asof','')::date is null then raise exception 'Check replacement quote source and date'; end if;
   for member in select * from jsonb_each_text(p->'prices') loop
     select * into strict current_lot from warehouse.lots where job=target and id=member.key::uuid for update;
     if current_lot.version is distinct from (p->'versions'->>member.key)::int or current_lot.approved_at is null
       or coalesce((current_lot.decision->>'keep')::int,0)+coalesce((current_lot.decision->>'planned')::int,0)+
         coalesce((current_lot.decision->>'spares')::int,0)<=0 or coalesce(member.value,'') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
       then raise exception 'Check lot, price and current version'; end if;
     update warehouse.lots set version=version+1,decision=decision||jsonb_build_object(
       'replacement',member.value,'quoteSource',p->>'source','quoteDate',p->>'asof') where id=current_lot.id;
   end loop;
 elsif op='packet' then
   select * into strict l from warehouse.lots where job=target and id=(p->>'id')::uuid for update;
   if l.version is distinct from (p->>'version')::int or l.sale_status not in ('reserved','listed') then
     raise exception 'Refresh and select an active sale';
   end if;
   -- An existing listing may predate the identity review. Only its buyer
   -- identifiers can change without reopening the sale.
   if l.sale_status='listed' and p ?| array['dimensions','weight','photo'] then
     raise exception 'Only brand and MPN can change once listed';
   end if;
   if l.sale_status='reserved' and
      (nullif(btrim(p->>'dimensions'),'') is null or nullif(btrim(p->>'weight'),'') is null) then
     raise exception 'Check the reserved lot, dimensions and weight';
   end if;
   media:=nullif(p->>'photo','');
   if media is not null and (split_part(media,'/',1)<>org::text or split_part(media,'/',2)<>target::text
     or split_part(media,'/',3)<>actor::text or position('|' in media)>0 or not exists(
       select from storage.objects where bucket_id='receipt-evidence' and name=media))
     then raise exception 'Check product photo'; end if;
   if nullif(p->>'checkedPhoto','') is not null and (p->>'checkedPhoto' is distinct from media
     and not coalesce((p->>'checkedPhoto')=any(string_to_array(l.data->>'photos','|')),false))
     then raise exception 'Choose a product photo from this receipt'; end if;
   -- Buyer copy is separate from physical markings. Editing a listing must
   -- never change what the receipt matches or which part it stocked.
   update warehouse.lots set version=version+1,
     decision=decision||jsonb_build_object(
       'checkedPhoto',coalesce(nullif(p->>'checkedPhoto',''),decision->>'checkedPhoto',''),
       'listingBrand',coalesce(p->>'listingBrand',decision->>'listingBrand',data->>'manufacturer',''),
       'listingMpn',coalesce(p->>'listingMpn',decision->>'listingMpn',data->>'mpn',''),
       'unbranded',coalesce(p->>'unbranded',decision->>'unbranded','false'),
       'noMpnReason',coalesce(p->>'noMpnReason',decision->>'noMpnReason','')),
     data=case when l.sale_status='listed' then data else data||jsonb_build_object(
       'dimensions',p->>'dimensions','weight',p->>'weight','photos',concat_ws('|',nullif(data->>'photos',''),media)) end
     where id=l.id;
 end if;
 insert into warehouse.events(id,job,lot,actor,action,payload,prior) values(request,target,l.id,actor,op,p,to_jsonb(l));
 return jsonb_build_object('saved',true);
end $_$;
