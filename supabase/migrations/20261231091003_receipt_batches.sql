create or replace function warehouse.apply_receipt(org uuid, op text, p jsonb, checked jsonb, prior_approval uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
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
     update warehouse.lots set version=version+1,label='pending',
       stickers=coalesce((select jsonb_agg(s order by (s->>'copy')::int)
         from jsonb_array_elements(l.stickers) s where l.label in ('verified','pending')
         and s->>'state'='verified' and (s->>'purpose'<>'SHOP' or s->>'bin' not in (source,dest))),'[]')
       where id=lid;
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
revoke all on function warehouse.apply_receipt(uuid,text,jsonb,jsonb,uuid) from public,anon,authenticated;

create or replace function warehouse.receiving_command(org uuid, op text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 target uuid:=(p->>'job')::uuid;
 checked jsonb:='{}';
 entry jsonb;
 results jsonb:='[]';
 outcome jsonb;
begin
 if actor is null or public.is_organization_member(actor,org) is not true then raise exception 'Membership required' using errcode='42501'; end if;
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
