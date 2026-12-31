-- One serial identifies a physical unit of a part even across containers,
-- deliveries and different spellings of the same part number. Keep historical
-- duplicates readable and recheck on receipt, recount, identity and approval.
CREATE INDEX receipt_serial ON warehouse.lots
 (organization_id, public.inventory_number(data->>'serial'))
 WHERE public.inventory_number(data->>'serial') IS NOT NULL;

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

-- A receipt may still need a HOLD or SALE sticker after its SHOP stock
-- has been verified. An issue consumes verified units, so subtract outstanding
-- stickers from live quantities rather than summing historical verifications.
create function warehouse.placed_units(l warehouse.lots, dest text, units integer)
returns integer language sql immutable set search_path='' as $$
 select case when l.label='verified' then units
   when count(*)=0 then 0
   when max(s->>'mode') in ('piece','pack') then
     greatest(0, units::bigint - greatest(0,max((s->>'needed')::int) -
       count(*) filter(where s->>'state'='verified')) * max((s->>'qty')::int))::int
   when bool_and(s->>'state'='verified') and count(*)>=coalesce(max((s->>'needed')::int),1) then units
   else 0 end
 from jsonb_array_elements(l.stickers) s
 where s->>'purpose'='SHOP' and s->>'bin'=dest
$$;

-- Reserve planned and spare units in descending bin order, exactly as
-- issue_plan picks them. Both the catalog and actual deductions use this set.
create function warehouse.shop_positions(org uuid, target uuid)
returns table(lot uuid,part uuid,bin text,qty integer,placed integer,held integer,free integer)
language sql stable set search_path='' as $$
 with positions as (
   select l.id,l.item,p.bin,p.qty,warehouse.placed_units(l,p.bin,p.qty) placed,
     coalesce(r.planned+r.spares,0) as committed,
     sum(p.qty) over (partition by l.id order by p.bin desc) running
   from warehouse.lots l join warehouse.positions p on p.lot=l.id
   left join warehouse.reservations r on r.lot=l.id
   where l.organization_id=org and l.item is not null and (target is null or l.item=target)
 ), balances as (
   select *,qty-greatest(0,least(qty,running-committed))::int reserved from positions
 )
 select id,item,bin,qty,placed,reserved,greatest(0,placed-reserved) from balances
$$;
revoke all on function warehouse.placed_units(warehouse.lots,text,integer),
 warehouse.shop_positions(uuid,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION "warehouse"."bin_balances"("org" "uuid") RETURNS TABLE("part" "uuid", "bin" "text", "units" bigint, "held" bigint, "pending" bigint, "free" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
 select p.part,p.bin,sum(p.qty),sum(p.held),sum(p.qty-p.placed),sum(p.free)
 from warehouse.shop_positions(org,null) p
 where public.can_access_inventory(org,auth.uid()) or (select auth.jwt()->>'role')='service_role'
 group by p.part,p.bin
$$;

CREATE OR REPLACE FUNCTION "warehouse"."consume_shop_stock"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
 pos record;
 remaining integer;
 used integer;
begin
 select greatest(0,coalesce(sum(p.qty),0)-greatest(0,new.quantity_on_hand)) into remaining
   from warehouse.positions p join warehouse.lots l on p.lot=l.id where l.item=new.id and l.organization_id=new.organization_id;
 remaining:=least(remaining,old.quantity_on_hand-new.quantity_on_hand);
 if remaining=0 then return new; end if;
 for pos in select p.*,l.job,l.approved_by,b.free
   from warehouse.shop_positions(new.organization_id,new.id) b
   join warehouse.positions p on p.lot=b.lot and p.bin=b.bin
   join warehouse.lots l on l.id=p.lot
   where b.free>0 order by l.approved_at,p.lot,p.bin for update of p
 loop
   exit when remaining<=0;
   used:=least(remaining,pos.free);
   if used=pos.qty then delete from warehouse.positions where lot=pos.lot and bin=pos.bin;
   else update warehouse.positions set qty=qty-used where lot=pos.lot and bin=pos.bin; end if;
   insert into warehouse.events(id,job,lot,actor,action,payload)
     values(gen_random_uuid(),pos.job,pos.lot,coalesce(auth.uid(),new.created_by,pos.approved_by),'issue',
       jsonb_build_object('bin',pos.bin,'qty',used));
   remaining:=remaining-used;
 end loop;
 if remaining>0 then raise exception 'Stock reserved or awaiting label verification. Check receiving before issuing.'; end if;
 return new;
end $$;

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
 perform public.adjust_inventory_quantity_once(l.organization_id,request,l.item,-r.planned,'Issue reserved parts '||l.tag,r.work_order);
end $$;

CREATE OR REPLACE FUNCTION "warehouse"."snapshot"("org" "uuid", "target" "uuid", "actor" "uuid", "manager" boolean) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $_$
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
     from warehouse.lots l where l.organization_id=org and l.job=target),'[]'),
  'events',case when manager then coalesce((select jsonb_agg(e order by occurred desc) from
    (select lot,actor,action,occurred,payload->>'source' as source,payload->>'reason' as reason, payload->>'qty' as qty,
      payload->>'bin' as bin from warehouse.events where job=target order by occurred desc limit 250) e),'[]') else '[]'::jsonb end
 )
$_$;

CREATE OR REPLACE FUNCTION "warehouse"."receipt_matches"("org" "uuid", "terms" "text"[], "part" "uuid", trace text) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
 select coalesce(jsonb_agg(to_jsonb(hit) order by hit.tag),'[]') from (
   select l.id, l.job, j.title, l.tag, l.container, l.bin, l.data->>'sku' sku, l.data->>'name' name,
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
   where l.organization_id=org and (l.item=part or warehouse.lot_numbers(l.data) && terms
       or public.inventory_number(l.tag)=trace or public.inventory_number(l.data->>'serial')=trace)
 ) hit
$$;

revoke all on function warehouse.receipt_matches(uuid,text[],uuid,text) from public,anon,authenticated;
drop function warehouse.receipt_matches(uuid,text[],uuid);

CREATE OR REPLACE FUNCTION "warehouse"."mark_label"("l" "warehouse"."lots", "p" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
declare
 action text:=p->>'label';
 mode text:=coalesce(p->>'mode','lot');
 repeats int:=coalesce((p->>'repeats')::int,1);
 seq int:=(p->>'copy')::int;
 groups jsonb:=warehouse.label_groups(l);
 batch jsonb:=l.stickers;
 entry jsonb;
 units int;
 n int;
 total int:=l.copies;
 idx int;
 state text;
 issued int;
 needed int;
 remaining int:=(p->>'copies')::int;
 resume_mode text;
 replace_copies boolean:=coalesce((p->>'replace')::boolean,l.label<>'pending');
 selected jsonb;
begin
 if action='replace_range' then
   -- Address positions in the reviewed list. Preserve both the list order
   -- and the other physical labels, issuing fresh QR numbers only for these.
   idx:=(p->>'first')::integer;
   if idx is null or idx<1 or remaining is null or remaining not between 1 and 1000
     or idx+remaining-1>jsonb_array_length(batch)
     or (p->>'nextCopy')::int is distinct from total+1 then
     raise exception 'Refresh and choose a current sticker range';
   end if;
   if exists(
     select from jsonb_array_elements(batch) with ordinality a(s,ord)
     where ord between idx and idx+remaining-1 and not exists(
       select from jsonb_array_elements(groups) g
       where g->>'purpose'=s->>'purpose' and g->>'bin'=s->>'bin'
         and (g->>'qty')::bigint is not distinct from
           (s->>'qty')::bigint * case when s->>'mode' in ('piece','pack') then (s->>'needed')::int else 1 end
     )) then raise exception 'Quantity changed. Reprint the current destination instead'; end if;
   select jsonb_agg(case when ord between idx and idx+remaining-1
       then s||jsonb_build_object('copy',total+ord-idx+1,'state','printed') else s end order by ord)
     into batch from jsonb_array_elements(batch) with ordinality a(s,ord);
   total:=total+remaining;
   state:='printed';
 elsif action='printed' then
   if mode not in ('lot','pack','piece') or repeats not between 1 and 999
      or remaining is null or remaining not between 1 and 1000 or
      (p ? 'nextCopy' and (p->>'nextCopy')::int is distinct from l.copies+1) then
     raise exception 'Refresh the label quantities and destinations';
   end if;
   -- Select only live groups, in server order. Reject invented, duplicate,
   -- stale and reordered groups before superseding *any* codes.
   select coalesce(jsonb_agg(g order by x.ord),'[]') into selected
     from jsonb_array_elements(groups) with ordinality as x(g,ord)
     where (not (p ? 'groups') or p->'groups' @> jsonb_build_array(g))
       and (replace_copies or warehouse.labels_missing(jsonb_build_array(g),batch));
   if selected='[]' or (p ? 'groups' and p->'groups' is distinct from selected) then
     raise exception 'Refresh the label quantities and destinations';
   end if;
   if replace_copies then
     select coalesce(jsonb_agg(s order by (s->>'copy')::int),'[]') into batch
       from jsonb_array_elements(batch) s where not exists(select from jsonb_array_elements(selected) g
         where g->>'purpose'=s->>'purpose' and g->>'bin'=s->>'bin');
   end if;
   if mode='piece' then
     if l.unit<>'ea' then raise exception 'Use piece labels only for individual units'; end if;
     units:=1;
   elsif mode='pack' then
     if coalesce(l.data->>'quantity','') !~ '^[0-9]+(\.0+)?$' or (l.data->>'quantity')::numeric<=0 or
       l.qty is null or l.qty<=0 or l.qty % (l.data->>'quantity')::numeric<>0
       then raise exception 'Choose a whole number of packs'; end if;
     units:=l.qty/(l.data->>'quantity')::numeric;
   end if;
   for entry in select value from jsonb_array_elements(selected) loop
     n:=repeats;
     if units is not null then
       if coalesce((entry->>'qty')::int,0)<=0 or (entry->>'qty')::int % units<>0
         then raise exception 'A split pack needs piece or lot labels'; end if;
       n:=(entry->>'qty')::int/units;
       entry:=entry||jsonb_build_object('qty',units);
     end if;
     select count(*),max((s->>'needed')::int),max(s->>'mode') into issued,needed,resume_mode
       from jsonb_array_elements(batch) s where entry->>'bin'=s->>'bin' and entry->>'purpose'=s->>'purpose';
     if issued>0 and (needed is distinct from n or resume_mode is distinct from mode)
       then raise exception 'Resume with the original label quantity'; end if;
     if remaining=0 or n<=issued then raise exception 'Check label count'; end if;
     entry:=entry||jsonb_build_object('state','printed','needed',n,'mode',mode);
     n:=least(n-issued,remaining);
     select batch||jsonb_agg(entry||jsonb_build_object('copy',total+i) order by i)
       into batch from generate_series(1,n) i;
     total:=total+n;
     remaining:=remaining-n;
   end loop;
   if remaining<>0 then raise exception 'Check label count'; end if;
   state:='printed';
 elsif action='void' then
   batch:='[]';
   state:='void';
 elsif action in ('applied','verified','place') then
   select x.n-1 into idx from jsonb_array_elements(batch) with ordinality as x(sticker,n)
     where (sticker->>'copy')::int=seq;
   if idx is null or idx<0 or idx>=jsonb_array_length(batch) or (batch->idx->>'copy')::int is distinct from seq
     then raise exception 'Scan a current sticker'; end if;
   entry:=batch->idx;
   if action='place' then
     if entry->>'state' not in ('printed','applied') or p->>'scan' is distinct from l.id::text
        or p->>'bin' is distinct from entry->>'bin' then raise exception 'Check the sticker sequence and destination bin'; end if;
     action:='verified';
     entry:=entry||jsonb_build_object('state','applied');
   end if;
   if (action='applied' and entry->>'state'<>'printed') or
      (action='verified' and (entry->>'state'<>'applied' or p->>'scan' is distinct from l.id::text or
        p->>'bin' is distinct from entry->>'bin'))
     then raise exception 'Check the sticker sequence and destination bin'; end if;
   batch:=jsonb_set(batch,array[idx::text,'state'],to_jsonb(action));
   state:=case when batch @> '[{"state":"printed"}]' then 'printed'
          when batch @> '[{"state":"applied"}]' then 'applied' else 'verified' end;
 else raise exception 'Unknown label action'; end if;
 if action<>'void' and (action='printed' or l.label='pending') and warehouse.labels_missing(groups,batch)
   then state:='pending'; end if;
 update warehouse.lots set stickers=batch,copies=total,label=state,version=version+1 where id=l.id;
end $_$;

-- Keep the listing gate on the transition, including clients that bypass
-- the packet editor. An absent MPN requires a private review note.
create function warehouse.check_listing_identity() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.sale_status='listed' and (old.sale_status is distinct from 'listed' or
    (new.decision->'listingBrand',new.decision->'listingMpn',new.decision->'unbranded',new.decision->'noMpnReason')
    is distinct from
    (old.decision->'listingBrand',old.decision->'listingMpn',old.decision->'unbranded',old.decision->'noMpnReason')) then
   if coalesce(new.decision->>'unbranded','false')<>'true' and
     nullif(btrim(coalesce(new.decision->>'listingBrand',new.data->>'manufacturer')),'') is null then
     raise exception 'Enter a brand or confirm that the part is unbranded';
   end if;
   if nullif(btrim(coalesce(new.decision->>'listingMpn',new.data->>'mpn')),'') is null
      and nullif(btrim(new.decision->>'noMpnReason'),'') is null then
     raise exception 'Enter the manufacturer part number or explain why it does not apply';
   end if;
 end if;
 return new;
end $$;
revoke all on function warehouse.check_listing_identity() from public,anon,authenticated;
create trigger receipt_listing_identity before update of sale_status,decision on warehouse.lots
 for each row execute function warehouse.check_listing_identity();

CREATE OR REPLACE FUNCTION "warehouse"."sheet_summary"("m" "warehouse"."manifests") RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
 select jsonb_build_object('actor',m.actor,'revision',m.revision,'saved',m.saved_at,
    'name',coalesce((select p.name from public.profiles p where p.id=m.actor and p.deleted_at is null),'Former counter'),
    'remaining',m.remaining,'rows',m.outcomes,
    'handoffAt',e.occurred,'handoffReason',e.payload->>'reason',
    'fromName',coalesce(p.name,'Former counter'))
 from (select 1) seed
 left join warehouse.events e on e.job=m.job and e.id=m.handoff and e.action='handoff'
 left join public.profiles p on p.id=(e.payload->>'from')::uuid and p.deleted_at is null
$$;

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
 if op in ('receive','count','approve','identify','split_hold') then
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
           'bin',a.bin,'serial',case when a.qty is distinct from 0 then a.data->>'serial' end,
           'claimed',a.claimed_at,'item',a.item,'restricted',warehouse.restricted(a),'keys',warehouse.lot_numbers(a.data))),'[]')
           from warehouse.lots a join warehouse.jobs b on b.id=a.job
           where a.organization_id=org and a.job<>target),
       'otherPending',(select coalesce(sum(remaining),0) from warehouse.manifests m
         where m.job=target and m.actor<>auth.uid()));
   end if;
   return result;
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
   with prior as (
     select distinct on (row->>'tag',row->>'row') row->>'tag' tag,row->>'row' num,row->>'origin' origin
     from jsonb_array_elements(sheet.outcomes) row
   )
   select coalesce(jsonb_agg(e || jsonb_build_object('origin',coalesce(prior.origin,counter_name,'Former counter'))
     order by ord),'[]') into outcomes
   from jsonb_array_elements(outcomes) with ordinality as incoming(e,ord)
   left join prior on prior.tag=e->>'tag' and prior.num=e->>'row';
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
   -- Buyer copy is separate from physical markings. Editing a listing must
   -- never change what the receipt matches or which part it stocked.
   update warehouse.lots set version=version+1,
     decision=decision||jsonb_build_object(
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
