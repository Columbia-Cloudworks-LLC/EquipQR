-- Each active sticker has a monotonically increasing copy number. Superseded
-- batches stay in the event history, never in the current verification set.
alter table warehouse.lots add column stickers jsonb not null default '[]';
-- Legacy labels have no independently verifiable carton identity. Retain closed
-- history but require fresh stickers on open receipts and after reopening.
update warehouse.lots l set label='pending',version=version+1
 from warehouse.jobs j where j.id=l.job and not l.container=any(j.closed)
   and l.label in ('printed','applied','verified');

create function warehouse.label_groups(l warehouse.lots) returns jsonb
language plpgsql stable set search_path='' as $$
declare
 shop integer:=coalesce((l.decision->>'keep')::int,0)+coalesce((l.decision->>'planned')::int,0)+coalesce((l.decision->>'spares')::int,0);
 sale integer:=case when l.sale_status in ('cancelled','returned') then 0 else coalesce((l.decision->>'sell')::int,0) end;
 scrap integer:=coalesce((l.decision->>'scrap')::int,0);
 result jsonb;
begin
 if l.approved_at is null or l.qty=0 then
   return jsonb_build_array(jsonb_build_object('purpose','HOLD','bin',l.bin,'qty',l.qty));
 end if;
 -- A consumed unit may not be reprinted as a hold. Use the approved shop
 -- allocation for reconciliation and only live positions for shop labels.
 select coalesce(jsonb_agg(jsonb_build_object('purpose',purpose,'bin',bin,'qty',qty)
    order by purpose,bin),'[]') into result from (
   select 'SHOP' as purpose,p.bin,p.qty from warehouse.positions p where p.lot=l.id
   union all select 'SALE',l.bin,sale where l.sale_status in ('reserved','listed','sold','picked')
   union all select 'HOLD',l.bin,l.qty-shop-sale-scrap
   union all select 'SCRAP',l.bin,scrap
 ) g where qty>0;
 return result;
end $$;
revoke all on function warehouse.label_groups(warehouse.lots) from public,anon,authenticated;

create function warehouse.mark_label(l warehouse.lots,p jsonb) returns void
language plpgsql set search_path='' as $$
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
begin
 if action='printed' then
   if mode not in ('lot','pack','piece') or repeats not between 1 and 999 or
      (p ? 'groups' and p->'groups' is distinct from groups) or jsonb_array_length(groups)=0
      then raise exception 'Refresh the label quantities and destinations'; end if;
   if mode='piece' then
     if l.unit<>'ea' then raise exception 'Use piece labels only for individual units'; end if;
     units:=1;
   elsif mode='pack' then
     if coalesce(l.data->>'quantity','') !~ '^[0-9]+(\.0+)?$' or (l.data->>'quantity')::numeric<=0 or
       l.qty is null or l.qty<=0 or l.qty % (l.data->>'quantity')::numeric<>0
       then raise exception 'Choose a whole number of packs'; end if;
     units:=l.qty/(l.data->>'quantity')::numeric;
   end if;
   batch:='[]';
   for entry in select value from jsonb_array_elements(groups) loop
     n:=repeats;
     if units is not null then
       if coalesce((entry->>'qty')::int,0)<=0 or (entry->>'qty')::int % units<>0
         then raise exception 'A split pack needs piece or lot labels'; end if;
       n:=(entry->>'qty')::int/units;
       entry:=entry||jsonb_build_object('qty',units);
     end if;
     if n not between 1 and 999 or total-l.copies+n>999 then raise exception 'Print up to 999 labels per lot'; end if;
     select batch||jsonb_agg(entry||jsonb_build_object('state','printed','copy',total+i) order by i)
       into batch from generate_series(1,n) i;
     total:=total+n;
   end loop;
   if total-l.copies is distinct from (p->>'copies')::int then raise exception 'Check label count'; end if;
   state:='printed';
 elsif action='void' then
   batch:='[]';
   state:='void';
 elsif action in ('applied','verified') then
   idx:=seq-l.copies+jsonb_array_length(batch)-1;
   if idx is null or idx<0 or idx>=jsonb_array_length(batch) or (batch->idx->>'copy')::int is distinct from seq
     then raise exception 'Scan a current sticker'; end if;
   entry:=batch->idx;
   if (action='applied' and entry->>'state'<>'printed') or
      (action='verified' and (entry->>'state'<>'applied' or p->>'scan' is distinct from l.id::text or
        p->>'bin' is distinct from entry->>'bin'))
     then raise exception 'Check the sticker sequence and destination bin'; end if;
   batch:=jsonb_set(batch,array[idx::text,'state'],to_jsonb(action));
   state:=case when batch @> '[{"state":"printed"}]' then 'printed'
          when batch @> '[{"state":"applied"}]' then 'applied' else 'verified' end;
 else raise exception 'Unknown label action'; end if;
 update warehouse.lots set stickers=batch,copies=total,label=state,version=version+1 where id=l.id;
end $$;
revoke all on function warehouse.mark_label(warehouse.lots,jsonb) from public,anon,authenticated;

-- Clear stale scans on recount, approval, reversal, separation and transfer.
create function warehouse.clear_stickers() returns trigger language plpgsql set search_path='' as $$
begin
 if new.label='pending' then new.stickers:='[]'; end if;
 return new;
end $$;
revoke all on function warehouse.clear_stickers() from public,anon,authenticated;
create trigger clear_receipt_labels before update of label on warehouse.lots
 for each row execute function warehouse.clear_stickers();

-- Reservations are attached to a specific approved lot. A normal adjustment
-- must never consume critical spares or stock promised to a work order.
create table warehouse.reservations (
 lot uuid primary key references warehouse.lots on delete cascade,
 work_order uuid references public.work_orders on delete restrict,
 planned integer not null check (planned>=0),
 spares integer not null check (spares>=0),
 check (planned=0 or work_order is not null)
);
create index on warehouse.reservations(work_order);
alter table warehouse.reservations enable row level security;
revoke all on warehouse.reservations from public,anon,authenticated;

create or replace function warehouse.consume_shop_stock() returns trigger language plpgsql security definer set search_path='' as $$
declare
 pos record;
 remaining integer;
 used integer;
 free integer;
 last_lot uuid;
begin
 select greatest(0,coalesce(sum(p.qty),0)-greatest(0,new.quantity_on_hand)) into remaining
   from warehouse.positions p join warehouse.lots l on p.lot=l.id where l.item=new.id and l.organization_id=new.organization_id;
 remaining:=least(remaining,old.quantity_on_hand-new.quantity_on_hand);
 if remaining=0 then return new; end if;
 for pos in select p.*,l.job,l.approved_by,coalesce(r.planned+r.spares,0) as held
    from warehouse.positions p join warehouse.lots l on p.lot=l.id
    left join warehouse.reservations r on r.lot=l.id
    where l.organization_id=new.organization_id and l.item=new.id and l.label='verified'
    order by l.approved_at,p.lot,p.bin for update of p
 loop
   exit when remaining<=0;
   if last_lot is distinct from pos.lot then
     select sum(qty)-pos.held into free from warehouse.positions where lot=pos.lot;
     last_lot:=pos.lot;
   end if;
   if free<=0 then continue; end if;
   used:=least(remaining,pos.qty,free);
   if used=pos.qty then delete from warehouse.positions where lot=pos.lot and bin=pos.bin;
   else update warehouse.positions set qty=qty-used where lot=pos.lot and bin=pos.bin; end if;
   insert into warehouse.events(id,job,lot,actor,action,payload)
     values(gen_random_uuid(),pos.job,pos.lot,coalesce(auth.uid(),new.created_by,pos.approved_by),'issue',
       jsonb_build_object('bin',pos.bin,'qty',used));
   remaining:=remaining-used;
   free:=free-used;
 end loop;
 if remaining>0 then raise exception 'Stock reserved or awaiting label verification. Check receiving before issuing.'; end if;
 return new;
end $$;

create function warehouse.check_decision(l warehouse.lots,d jsonb,actor uuid) returns void
language plpgsql set search_path='' as $$
begin
 if coalesce((d->>'sell')::int,0)>0 and exists(
   select from unnest(array['fees','shipping','packing','labour']) k where nullif(trim(d->>k),'') is null)
   then raise exception 'Complete all expenses. Enter zero for confirmed no cost'; end if;
 if coalesce((d->>'keep')::int,0)+coalesce((d->>'planned')::int,0)+coalesce((d->>'spares')::int,0)>0
   and not coalesce((d->>'fitConfirmed')::boolean,false)
   then raise exception 'Verify the fit or general shop use first'; end if;
 if coalesce((d->>'planned')::int,0)>0 then
   perform 1 from public.work_orders w where w.id=nullif(d->>'workOrder','')::uuid
     and w.organization_id=l.organization_id and w.status not in ('completed','cancelled')
     and not w.is_historical and public.can_access_work_order_costs(w.id,actor) for share;
   if not found then raise exception 'Select an accessible open work order for this organization'; end if;
 end if;
end $$;
revoke all on function warehouse.check_decision(warehouse.lots,jsonb,uuid) from public,anon,authenticated;

create function warehouse.issue_plan(l warehouse.lots, request uuid, actor uuid) returns void
language plpgsql set search_path='' as $$
declare
 r warehouse.reservations;
 pos record;
 remaining integer;
 used integer;
begin
 perform 1 from public.inventory_items where id=l.item and organization_id=l.organization_id for update;
 select * into r from warehouse.reservations where lot=l.id for update;
 if not found or r.planned<=0 or l.label<>'verified' then raise exception 'Verify the planned stock first'; end if;
 perform 1 from public.work_orders w where w.id=r.work_order and w.organization_id=l.organization_id
   and w.status not in ('completed','cancelled') and not w.is_historical and public.can_access_work_order_costs(w.id,actor) for share;
 if not found then raise exception 'Work order unavailable'; end if;
 remaining:=r.planned;
 for pos in select * from warehouse.positions where lot=l.id order by bin for update loop
   exit when remaining=0;
   used:=least(remaining,pos.qty);
   if used=pos.qty then delete from warehouse.positions where lot=l.id and bin=pos.bin;
   else update warehouse.positions set qty=qty-used where lot=l.id and bin=pos.bin; end if;
   remaining:=remaining-used;
 end loop;
 if remaining>0 then raise exception 'Reconcile missing reserved units'; end if;
 if r.spares=0 then delete from warehouse.reservations where lot=l.id;
 else update warehouse.reservations set planned=0,work_order=null where lot=l.id; end if;
 perform public.adjust_inventory_quantity_once(l.organization_id,request,l.item,-r.planned,'Issue reserved parts '||l.tag,r.work_order);
end $$;
revoke all on function warehouse.issue_plan(warehouse.lots,uuid,uuid) from public,anon,authenticated;

create or replace function warehouse.snapshot(org uuid, target uuid, actor uuid, manager boolean)
returns jsonb language sql stable set search_path='' as $$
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
$$;


create or replace function warehouse.receiving_command(org uuid, op text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
     if (l.approved_at is not null and not manager) or l.container=any(j.closed)
       then raise exception 'Reopen the container or ask a manager'; end if;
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
       perform public.adjust_inventory_quantity_once(org,request,l.item,-amount,'Reverse receipt '||l.tag||' · '||(p->>'reason'));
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
     update warehouse.lots set version=version+1,label='pending' where id=lid;
   elsif op='sale' then
     if not public.is_org_admin(actor,org) then raise exception 'Owner or administrator approval required' using errcode='42501'; end if;
     if l.label<>'verified' and next_state not in ('returned','cancelled') then raise exception 'Verify the current tag first'; end if;
     if next_state is null or (l.sale_status||'>'||next_state) not in ('reserved>listed','reserved>cancelled','listed>sold','listed>cancelled','sold>picked','sold>cancelled','picked>shipped','picked>cancelled','shipped>returned')
       then raise exception 'Invalid listing transition'; end if;
     if next_state='listed' and nullif(trim(p->>'listing'),'') is null then raise exception 'Enter a listing ID'; end if;
     if next_state='listed' and (nullif(trim(l.data->>'dimensions'),'') is null or nullif(trim(l.data->>'weight'),'') is null
       or nullif(trim(l.decision->>'test'),'') is null or not exists(
         select from storage.objects o where o.bucket_id='receipt-evidence' and o.name=any(string_to_array(l.data->>'photos','|'))
          and o.name=any(string_to_array(p->>'sharedPhotos','|')) and split_part(o.name,'/',1)=org::text and split_part(o.name,'/',2)=target::text))
       then raise exception 'Select a verified product photo and provide dimensions, weight and inspection evidence'; end if;
     if next_state='sold' and coalesce(p->>'proceeds','') !~ '^-?[0-9]+(\.[0-9]{1,2})?$' then raise exception 'Enter actual net proceeds'; end if;
     update warehouse.lots set version=version+1,sale_status=next_state,
        label=case when next_state in ('cancelled','returned') then 'pending' else label end,
        listing=case when next_state='listed' then p->>'listing' else listing end,
        proceeds=case when next_state='sold' then (p->>'proceeds')::numeric when next_state in ('returned','cancelled') then null else proceeds end
       where id=lid;
   else raise exception 'Unknown receiving operation'; end if;
 end if;
 insert into warehouse.events(id,job,lot,actor,action,payload,prior) values(request,target,lid,actor,op,p,prior);
 return jsonb_build_object('saved',true);
end $$;


-- Expose aggregate shop balances only, respecting the same access as Parts.
-- No receipt, cost, seller, or work-order details cross this boundary.
create function warehouse.pick_locations(org uuid)
returns table(part uuid,bins jsonb,placed bigint,reserved bigint,unverified bigint,blocked bigint)
language sql stable security definer set search_path='' as $$
 with positioned as (
   select l.item,l.id,p.bin,p.qty,l.label,
     row_number() over (partition by l.id order by p.bin) as ordinal
   from warehouse.lots l join warehouse.positions p on p.lot=l.id
   where l.organization_id=org and l.item is not null and (public.can_access_inventory(org,auth.uid()) or (select auth.jwt()->>'role')='service_role')
 ), totals as (
   select item,bin,sum(qty) as units,sum(case when ordinal=1 then coalesce(r.planned+r.spares,0) else 0 end) as held,
     sum(case when label<>'verified' then qty else 0 end) as pending,
     sum(case when label<>'verified' then qty when ordinal=1 then coalesce(r.planned+r.spares,0) else 0 end) as locked
   from positioned p left join warehouse.reservations r on r.lot=p.id
   group by item,bin
 )
 select item,jsonb_object_agg(bin,units),sum(units)::bigint,sum(held)::bigint,sum(pending)::bigint,sum(locked)::bigint from totals group by item
$$;
revoke all on function warehouse.pick_locations(uuid) from public,anon;
-- rpc-authenticated-grant-allowed: pick_locations
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION warehouse.pick_locations(uuid) TO authenticated;
-- The existing queued inventory report worker also reads the scoped window.
grant usage on schema warehouse to service_role;
grant execute on function warehouse.pick_locations(uuid) to service_role;
grant execute on function public.inventory_window(uuid,jsonb,integer,integer) to service_role;

create or replace function public.inventory_window(p_org uuid,p_filters jsonb,p_skip integer,p_take integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  sort_key text:=coalesce(p_filters->>'sortBy','name');
  direction text:=case when p_filters->>'sortOrder'='desc' then 'desc' else 'asc' end;
  result jsonb;
begin
  if sort_key not in ('name','sku','external_id','quantity_on_hand','low_stock_threshold','location','default_unit_cost',
    'created_at','updated_at','status','alternate_groups','inventory_value','reorder_priority','missing_data','last_adjusted_at')
    then raise exception 'Unknown inventory sort'; end if;
  execute format($query$
    with live as materialized (select * from warehouse.pick_locations($1)), eligible as (
      select id,name,quantity_on_hand as qty,low_stock_threshold as threshold,
        quantity_on_hand*default_unit_cost as known_cost,
        case when quantity_on_hand<0 then 0 when quantity_on_hand=0 then 1
             when quantity_on_hand<=low_stock_threshold then 2 else 3 end status,
        (coalesce(btrim(location),'')='' and b.bins is null) missing_location,default_unit_cost is null missing_cost,
        coalesce(btrim(sku),'')='' missing_sku,
        coalesce(g.links,0) alternate_groups,t.adjusted last_adjusted_at
      from public.inventory_items i left join live b on b.part=i.id
      left join (select m.inventory_item_id,count(*) as links from public.part_alternate_group_members m
        join public.part_alternate_groups g on g.id=m.group_id where g.organization_id=$1 group by m.inventory_item_id) g
        on g.inventory_item_id=i.id
      left join (select inventory_item_id,max(created_at) as adjusted from public.inventory_transactions
        where organization_id=$1 and created_at>=current_timestamp-interval '30 days' group by inventory_item_id) t
        on t.inventory_item_id=i.id
      where organization_id=$1
        and (not coalesce(($2->>'lowStockOnly')::boolean,false) or (low_stock_threshold>0 and quantity_on_hand<=low_stock_threshold))
        and (nullif($2->>'itemId','') is null or i.id=($2->>'itemId')::uuid)
        and (nullif($2->>'locationContains','') is null
          or ((b.placed is null or b.placed<i.quantity_on_hand) and location ilike '%%'||($2->>'locationContains')||'%%')
          or exists(select from jsonb_object_keys(b.bins) k where k ilike '%%'||($2->>'locationContains')||'%%'))
        and (nullif($2->>'location','') is null or ((b.placed is null or b.placed<i.quantity_on_hand) and location=$2->>'location') or b.bins ? ($2->>'location'))
        and (nullif($2->>'search','') is null or name ilike $5 or sku ilike $5 or external_id ilike $5 or ((b.placed is null or b.placed<i.quantity_on_hand) and location ilike $5)
          or exists(select from jsonb_object_keys(b.bins) k where k ilike $5 or public.inventory_number(k) like '%%'||public.inventory_number($2->>'search')||'%%')
          or public.inventory_number(sku) like '%%'||public.inventory_number($2->>'search')||'%%'
          or public.inventory_number(external_id) like '%%'||public.inventory_number($2->>'search')||'%%'
          or i.id in (select pi.inventory_item_id from public.part_identifiers pi where pi.organization_id=$1
            and public.inventory_number(pi.norm_value) like '%%'||public.inventory_number($2->>'search')||'%%'))
    ), categories as materialized (
      select *,missing_location or missing_cost or missing_sku as missing_data,
        case when threshold=0 then 0 else case status when 0 then 4 when 1 then 3 when 2 then 2 when 3 then case when qty<=threshold*1.5 then 1 else 0 end end end reorder_priority
      from eligible
    ), matches as materialized (
      select c.* from categories c where
        (not ($6 ?| array['negative-stock','out-of-stock','low-stock']) or $6 ? (array['negative-stock','out-of-stock','low-stock','healthy'])[status+1])
        and (not ($6 ? 'has-alternates') or alternate_groups>0)
        and (not ($6 ? 'recently-adjusted') or last_adjusted_at is not null)
        and (not ($6 ? 'reorder-needed') or reorder_priority>=2)
        and (not ($6 ? 'missing-data') or missing_data)
        and (not ($6 ? 'missing-location') or missing_location)
        and (not ($6 ? 'missing-unit-cost') or missing_cost)
        and (not ($6 ? 'missing-sku') or missing_sku)
    ), page as (
      select i.id,i.name,i.sku,i.external_id,i.created_at,i.updated_at,i.quantity_on_hand,i.low_stock_threshold,
             i.location,i.default_unit_cost,c.status,c.alternate_groups,c.last_adjusted_at,c.missing_data,c.reorder_priority,
             i.quantity_on_hand*coalesce(i.default_unit_cost,0) inventory_value
        from matches c join public.inventory_items i on i.id=c.id and i.organization_id=$1
        where $7 is null or (i.name,i.id)>($7,$8)
        order by %1$I %2$s,name %2$s,id %2$s
        limit $3 offset $4
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'priced',(select count(known_cost) from matches),
      'knownCost',(select coalesce(sum(known_cost),0) from matches),
      'counts',(select jsonb_build_object('negative-stock',count(*) filter(where status=0),
        'out-of-stock',count(*) filter(where status=1),'low-stock',count(*) filter(where status=2),
        'has-alternates',count(*) filter(where alternate_groups>0),'recently-adjusted',count(last_adjusted_at),
        'reorder-needed',count(*) filter(where reorder_priority>=2),'missing-data',count(*) filter(where missing_data)) from categories),
      'rows',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object(
        'shopBins',coalesce(b.bins,'{}'),'reservedUnits',coalesce(b.reserved,0),
        'pendingLabelUnits',coalesce(b.unverified,0),'availableUnits',greatest(0,i.quantity_on_hand-coalesce(b.blocked,0)),
        'part_identifiers',coalesce((select jsonb_agg(jsonb_build_object('norm_value',m.norm_value))
          from public.part_identifiers m where m.inventory_item_id=i.id and m.organization_id=$1),'[]'),
        'isLowStock',i.low_stock_threshold>0 and i.quantity_on_hand<=i.low_stock_threshold,'groups',p.alternate_groups,'adjusted',p.last_adjusted_at)
        order by p.%1$I %2$s,p.name %2$s,p.id %2$s),'[]'::jsonb) from page p join public.inventory_items i on i.id=p.id left join live b on b.part=i.id))
  $query$,sort_key,direction) into result using p_org,p_filters,least(500,greatest(1,p_take)),greatest(0,p_skip),
    '%'||btrim(p_filters->>'search')||'%',coalesce(p_filters->'quick','[]'::jsonb),p_filters->>'afterName',(p_filters->>'afterId')::uuid;
  return result;
end $$;

CREATE OR REPLACE FUNCTION public.get_inventory_list_metadata(p_organization_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_result JSON;
BEGIN
  PERFORM public.assert_inventory_read_access(p_organization_id);

  WITH live AS MATERIALIZED (select * from warehouse.pick_locations(p_organization_id))
  SELECT json_build_object(
    'uniqueLocations', COALESCE((
      SELECT json_agg(location ORDER BY location)
      FROM (
        SELECT DISTINCT trim(location) AS location
        FROM public.inventory_items i left join live b on b.part=i.id
        WHERE (b.placed is null or b.placed<i.quantity_on_hand) AND organization_id = p_organization_id
          AND location IS NOT NULL
          AND trim(location) <> ''
        UNION SELECT jsonb_object_keys(bins) FROM live
      ) locations
    ), '[]'::json),
    'totalCount', COALESCE(COUNT(*)::int, 0),
    'negativeStockCount', COALESCE(COUNT(*) FILTER (WHERE quantity_on_hand < 0)::int, 0),
    'outOfStockCount', COALESCE(COUNT(*) FILTER (WHERE quantity_on_hand = 0)::int, 0),
    'lowStockCount', COALESCE(
      COUNT(*) FILTER (
        WHERE quantity_on_hand > 0
          AND quantity_on_hand <= low_stock_threshold
      )::int,
      0
    ),
    'healthyCount', COALESCE(COUNT(*) FILTER (WHERE quantity_on_hand > low_stock_threshold)::int, 0),
    'missingLocationCount', COALESCE(
      COUNT(*) FILTER (WHERE (location IS NULL OR trim(location) = '') AND id NOT IN (SELECT part FROM live))::int,
      0
    ),
    'missingUnitCostCount', COALESCE(COUNT(*) FILTER (WHERE default_unit_cost IS NULL)::int, 0),
    'missingSkuCount', COALESCE(COUNT(*) FILTER (WHERE sku IS NULL OR trim(sku) = '')::int, 0),
    'estimatedInventoryValue', COALESCE(SUM(
      CASE
        WHEN default_unit_cost IS NOT NULL AND quantity_on_hand IS NOT NULL
          THEN default_unit_cost * quantity_on_hand
        ELSE 0
      END
    ), 0)
  )
  INTO v_result
  FROM public.inventory_items
  WHERE organization_id = p_organization_id;

  RETURN COALESCE(
    v_result,
    json_build_object(
      'uniqueLocations', '[]'::json,
      'totalCount', 0,
      'negativeStockCount', 0,
      'outOfStockCount', 0,
      'lowStockCount', 0,
      'healthyCount', 0,
      'missingLocationCount', 0,
      'missingUnitCostCount', 0,
      'missingSkuCount', 0,
      'estimatedInventoryValue', 0
    )
  );
END;
$$;
