-- A receipt is not issueable inventory. Post only the shop allocation to the existing ledger.
create schema warehouse;
revoke all on schema warehouse from public, anon;
grant usage on schema warehouse to authenticated;

create table warehouse.jobs (
 id uuid primary key, organization_id uuid not null references public.organizations on delete cascade,
 title text not null check (length(btrim(title)) between 1 and 140),
 containers text[] not null check (cardinality(containers) between 1 and 100),
 counters uuid[] not null default '{}', closed text[] not null default '{}',
 created_by uuid not null, created_at timestamptz not null default now(),
 unique (organization_id,id)
);
create table warehouse.bins (
 organization_id uuid not null references public.organizations on delete cascade,
 code text not null check (code ~ '^[A-Z0-9][A-Z0-9._-]{0,47}$'), primary key(organization_id,code)
);
create table warehouse.devices (
 job uuid references warehouse.jobs on delete cascade, actor uuid, device uuid,
 started timestamptz not null default now(), primary key(job,actor,device)
);
create table warehouse.lots (
 id uuid primary key, organization_id uuid not null, job uuid not null,
 container text not null, tag text not null check(length(btrim(tag)) between 1 and 80),
 bin text not null, data jsonb not null, qty integer check (qty>=0),
 unit text not null check (unit in ('ea','in','mm','g','ml')),
 expected integer check (expected>=0), counted_by uuid, counted_at timestamptz,
 item uuid references public.inventory_items(id) on delete restrict,
 stock_version timestamptz, version int not null default 1,
 label text not null default 'pending' check(label in ('pending','printed','applied','verified','void')),
 copies int not null default 0, proposal jsonb, proposed_by uuid, decision jsonb, approved_by uuid, approved_at timestamptz,
 sale_status text not null default 'none', listing text, proceeds numeric(14,2),
 split_from text, original_qty integer, original_expected integer,
 foreign key (organization_id,job) references warehouse.jobs(organization_id,id) on delete cascade,
 foreign key (organization_id,bin) references warehouse.bins,
 unique(job,tag)
);
create index on warehouse.lots(organization_id,item);
create table warehouse.events (
 id uuid primary key, job uuid not null references warehouse.jobs on delete cascade,
 lot uuid, actor uuid not null, action text not null, occurred timestamptz not null default clock_timestamp(),
 payload jsonb not null, prior jsonb
);
create index on warehouse.events(job,occurred);
create table warehouse.units (
 item uuid primary key references public.inventory_items on delete cascade, unit text not null
);
-- Immutable receipts, mutable positions. Work-order consumption draws the oldest released stock first.
create table warehouse.positions (
 lot uuid references warehouse.lots on delete cascade, bin text, qty integer not null check(qty>0),
 primary key(lot,bin)
);
alter table warehouse.jobs enable row level security;
alter table warehouse.bins enable row level security;
alter table warehouse.devices enable row level security;
alter table warehouse.lots enable row level security;
alter table warehouse.events enable row level security;
alter table warehouse.units enable row level security;
alter table warehouse.positions enable row level security;
revoke all on all tables in schema warehouse from public,anon,authenticated;

create function warehouse.consume_shop_stock() returns trigger language plpgsql security definer set search_path='' as $$
declare
  pos record;
  remaining integer:=old.quantity_on_hand-new.quantity_on_hand;
  used integer;
begin
  select least(remaining,greatest(0,coalesce(sum(p.qty),0)-greatest(0,new.quantity_on_hand))) into remaining
    from warehouse.positions p join warehouse.lots l on p.lot=l.id where l.item=new.id and l.organization_id=new.organization_id;
  for pos in select p.*,l.job from warehouse.positions p join warehouse.lots l on p.lot=l.id
    where l.organization_id=new.organization_id and l.item=new.id
    order by l.approved_at,p.lot,p.bin for update of p
  loop
    exit when remaining<=0;
    used:=least(remaining,pos.qty);
    if used=pos.qty then delete from warehouse.positions where lot=pos.lot and bin=pos.bin;
    else update warehouse.positions set qty=qty-used where lot=pos.lot and bin=pos.bin; end if;
    insert into warehouse.events(id,job,lot,actor,action,payload)
      values(gen_random_uuid(),pos.job,pos.lot,coalesce(auth.uid(),new.created_by,(select approved_by from warehouse.lots where id=pos.lot)),'issue',
        jsonb_build_object('bin',pos.bin,'qty',used));
    remaining:=remaining-used;
  end loop;
  return new;
end $$;
revoke all on function warehouse.consume_shop_stock() from public,anon,authenticated;
create trigger warehouse_issue after update of quantity_on_hand on public.inventory_items
 for each row when (new.quantity_on_hand < old.quantity_on_hand) execute function warehouse.consume_shop_stock();

-- A private job bucket keeps counter evidence separate from listing copy.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('receipt-evidence','receipt-evidence',false,5242880,array['image/jpeg','image/png','image/webp']);
create function warehouse.photo_access(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from warehouse.jobs j where j.organization_id::text=split_part(path,'/',1)
   and j.id::text=split_part(path,'/',2) and public.is_organization_member(auth.uid(),j.organization_id)
   and (public.can_manage_inventory(j.organization_id,auth.uid()) or
      (auth.uid()=any(j.counters) and auth.uid()::text=split_part(path,'/',3))))
$$;
revoke all on function warehouse.photo_access(text) from public,anon;
-- rpc-authenticated-grant-allowed: photo_access
-- rpc-allowlist: rlsPredicateHelpers
GRANT EXECUTE ON FUNCTION warehouse.photo_access(text) TO authenticated;
create policy receiving_access on storage.objects as restrictive for all to authenticated
 using (bucket_id<>'receipt-evidence' or warehouse.photo_access(name))
 with check (bucket_id<>'receipt-evidence' or (warehouse.photo_access(name) and split_part(name,'/',3)=auth.uid()::text));
create policy receiving_no_anon on storage.objects as restrictive for all to anon
 using(bucket_id<>'receipt-evidence') with check(bucket_id<>'receipt-evidence');
create policy receiving_read on storage.objects for select to authenticated
 using(bucket_id='receipt-evidence' and warehouse.photo_access(name));
create policy receiving_insert on storage.objects for insert to authenticated
 with check(bucket_id='receipt-evidence' and warehouse.photo_access(name));
create policy receiving_no_replace on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'receipt-evidence') with check(bucket_id<>'receipt-evidence');
create policy receiving_no_delete on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'receipt-evidence');

create function warehouse.snapshot(org uuid, target uuid, actor uuid, manager boolean)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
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
       'balance_qty',(select i.quantity_on_hand from public.inventory_items i where i.id=l.item and i.organization_id=org),
       'balance_version',(select i.updated_at from public.inventory_items i where i.id=l.item and i.organization_id=org),
       'positions',coalesce((select jsonb_object_agg(p.bin,p.qty) from warehouse.positions p where p.lot=l.id),'{}'))
     else to_jsonb(l)-array['decision','proposal','proposed_by','proceeds','listing','expected','original_expected','stock_version'] end order by l.tag)
     from warehouse.lots l where l.organization_id=org and l.job=target),'[]'),
  'events',case when manager then coalesce((select jsonb_agg(e order by occurred desc) from
    (select lot,actor,action,occurred,payload->>'reason' as reason, payload->>'qty' as qty,
      payload->>'bin' as bin from warehouse.events where job=target order by occurred desc limit 250) e),'[]') else '[]'::jsonb end
 )
$$;
revoke all on function warehouse.snapshot(uuid,uuid,uuid,boolean) from public,anon,authenticated;

create function warehouse.release_stock(l warehouse.lots, d jsonb, actor uuid, request uuid)
returns warehouse.lots language plpgsql set search_path='' as $$
declare
  use_now integer:=coalesce((d->>'keep')::int,0);
  planned integer:=coalesce((d->>'planned')::int,0);
  spares integer:=coalesce((d->>'spares')::int,0);
  sale integer:=coalesce((d->>'sell')::int,0);
  scrap integer:=coalesce((d->>'scrap')::int,0);
  shop int:=use_now+planned+spares;
  stock public.inventory_items;
  code text:=nullif(btrim(l.data->>'sku'),'');
  mark record;
begin
  if l.approved_at is not null or l.qty is null or l.label<>'verified' or
    least(use_now,planned,spares,sale,scrap)<0 or shop+sale+scrap>l.qty or
    nullif(btrim(d->>'reason'),'') is null then raise exception 'Verify the label, allocation and reason before approval'; end if;
  if l.expected is not null and l.qty<>l.expected and not coalesce((d->>'variance')::boolean,false)
    then raise exception 'Approve the count variance first'; end if;
  if shop+sale>0 and (coalesce(l.data->>'condition','') not in ('sealed','serviceable','opened')
    or nullif(btrim(d->>'test'),'') is null or (nullif(l.data->>'expiry','')::date < current_date)
    or (l.item is null and code is null))
    then raise exception 'Identify, inspect and release usable stock first'; end if;
  if exists(select from jsonb_each_text(d) e where e.key in ('cost','replacement','price','floor','shipping','packing','labour','fees')
      and e.value !~ '^[0-9]+(\.[0-9]{1,2})?$') then raise exception 'Enter nonnegative dollar amounts with at most two decimals'; end if;
  if sale>0 and coalesce((d->>'price')::numeric,0)<=coalesce((d->>'fees')::numeric,0)+coalesce((d->>'shipping')::numeric,0)+
     coalesce((d->>'packing')::numeric,0)+coalesce((d->>'labour')::numeric,0) and not coalesce((d->>'loss')::boolean,false)
     then raise exception 'Review the projected loss first'; end if;
  if sale>0 and (nullif(btrim(d->>'comparison'),'') is null or nullif(d->>'asof','')::date is null or coalesce((d->>'price')::numeric,0)<=0
    or coalesce((d->>'price')::numeric,0)<coalesce((d->>'floor')::numeric,0))
    then raise exception 'Check the sales evidence, price and floor'; end if;
  if shop>0 then
    if nullif(btrim(d->>'fit'),'') is null then raise exception 'Record the fleet or shop need'; end if;
    if l.item is null then
      if not coalesce((d->>'create')::boolean,false) or nullif(btrim(l.data->>'name'),'') is null then
        raise exception 'Choose an existing item or explicitly approve a new part';
      end if;
      stock:=public.create_inventory_item_once(l.organization_id,gen_random_uuid(),
        jsonb_build_object('name',l.data->>'name','sku',code,'location',l.bin,
          'external_id',nullif(l.data->>'barcode',''),'quantity_on_hand',0,
          'low_stock_threshold',case when (d->>'replenish')::boolean then 5 else 0 end,
          'description','Received in '||l.unit||' · '||l.tag,
          'default_unit_cost',nullif(d->>'cost','')::numeric),'{}','[]');
      l.item:=stock.id;
    else
      select * into strict stock from public.inventory_items where organization_id=l.organization_id and id=l.item for update;
      if stock.updated_at is distinct from l.stock_version and (not coalesce((d->>'rechecked')::boolean,false)
          or nullif(d->>'balanceVersion','')::timestamptz is distinct from stock.updated_at)
        then raise exception 'Stock changed since counting. Check movements and acknowledge before posting'; end if;
    end if;
    -- A manager must opt in. A conflicting marking never reassigns another part.
    if coalesce((d->>'register')::boolean,false) then
      for mark in
        select field,kind::public.part_identifier_type as kind,btrim(l.data->>field) as raw
        from (values ('barcode','upc'),('mpn','mpn'),('oem','oem'),('aftermarket','aftermarket'),
          ('alias','cross_ref'),('casting','cross_ref')) m(field,kind)
        where nullif(btrim(l.data->>field),'') is not null
      loop
        insert into public.part_identifiers(organization_id,identifier_type,raw_value,norm_value,inventory_item_id,manufacturer,notes,created_by)
          values(l.organization_id,mark.kind,mark.raw,lower(mark.raw),l.item,l.data->>'manufacturer','Confirmed '||mark.field||' on receipt '||l.tag,actor)
          on conflict(organization_id,identifier_type,norm_value) do nothing;
        if not exists(select from public.part_identifiers i where i.organization_id=l.organization_id and i.inventory_item_id=l.item
          and i.identifier_type=mark.kind and i.norm_value=lower(mark.raw))
          then raise exception 'Marking % is already registered. Review it before linking any identifiers',mark.raw; end if;
      end loop;
    end if;
    insert into warehouse.units values(l.item,l.unit) on conflict do nothing;
    if not exists(select from warehouse.units where item=l.item and unit=l.unit)
      then raise exception 'Stock units differ for this part'; end if;
    perform public.adjust_inventory_quantity_once(l.organization_id,request,l.item,shop,'Receipt '||l.tag||' · '||(d->>'reason'));
    insert into warehouse.positions values(l.id,l.bin,shop);
  end if;
  l.approved_at:=now(); l.approved_by:=actor; l.decision:=d;
  l.sale_status:=case when sale>0 then 'reserved' else 'none' end;
  return l;
end $$;
revoke all on function warehouse.release_stock(warehouse.lots,jsonb,uuid,uuid) from public,anon,authenticated;
-- Serialize changes per job. Replay receipts are scoped to actor, job and exact payload.
create function warehouse.receiving_command(org uuid, op text, p jsonb) returns jsonb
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
 label_state text:=p->>'label';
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
   else update warehouse.jobs set closed=array_remove(closed,source) where id=target; end if;
 else
   select * into l from warehouse.lots where id=lid and job=target and organization_id=org for update;
   if l.id is null and op<>'receive' and op<>'count' then raise exception 'Lot unavailable'; end if;
   if coalesce(l.version,0) is distinct from (p->>'version')::integer then raise exception 'Lot changed. Reload and recount before retrying' using errcode='PT409'; end if;
   prior:=to_jsonb(l);
   if op in ('receive','count') then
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
     if (l.approved_at is not null and not manager) or l.container=any(j.closed) or label_state is null or not (label_state in ('printed','void')
       or (label_state='applied' and l.label='printed')
       or (label_state='verified' and l.label='applied' and (dest is not distinct from l.bin or exists(select from warehouse.positions wp where wp.lot=lid and wp.bin=dest)) and (p->>'copy')::int is not distinct from l.copies and (p->>'scan') is not distinct from lid::text))
       then raise exception 'Check the lot tag, label sequence and destination bin'; end if;
     update warehouse.lots set label=label_state,version=version+1,
       copies=copies+case when label_state='printed' then least(999,greatest(1,(p->>'copies')::int)) else 0 end where id=lid;
   elsif op='propose' then
     if l.approved_at is not null or l.container=any(j.closed) or jsonb_typeof(p->'decision') is distinct from 'object'
         or octet_length((p->'decision')::text)>30000 then raise exception 'Review an open lot before proposing'; end if;
     update warehouse.lots set version=version+1,proposal=(p->'decision')-array['rechecked','balanceVersion','variance','loss'],proposed_by=actor where id=lid;
   elsif op='approve' then
     if coalesce((p#>>'{decision,sell}')::integer,0)>0 and not public.is_org_admin(actor,org)
       then raise exception 'Owner or administrator approval required for sale stock' using errcode='42501'; end if;
     if l.container=any(j.closed) or jsonb_typeof(p->'decision') is distinct from 'object' then raise exception 'Check the decision and container'; end if;
     l:=warehouse.release_stock(l,p->'decision',actor,request);
     update warehouse.lots set version=version+1,item=l.item,proposal=null,proposed_by=null,approved_by=actor,approved_at=l.approved_at,decision=l.decision,sale_status=l.sale_status where id=lid;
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
       delete from warehouse.positions where lot=lid;
       perform public.adjust_inventory_quantity_once(org,request,l.item,-amount,'Reverse receipt '||l.tag||' · '||(p->>'reason'));
     end if;
     update warehouse.lots set version=version+1,decision=null,approved_at=null,approved_by=null,sale_status='none',listing=null,proceeds=null,label='pending' where id=lid;
   elsif op='transfer' then
     if dest=source or amount is null or amount<=0 or not exists(select from warehouse.bins b where b.organization_id=org and b.code=dest)
       then raise exception 'Choose a different registered bin and positive quantity'; end if;
     perform 1 from warehouse.positions where lot=lid and bin=source and qty>=amount for update;
     if not found then raise exception 'Insufficient stock in this bin'; end if;
     delete from warehouse.positions where lot=lid and bin=source and qty=amount;
     update warehouse.positions set qty=qty-amount where lot=lid and bin=source;
     insert into warehouse.positions values(lid,dest,amount) on conflict(lot,bin) do update set qty=warehouse.positions.qty+excluded.qty;
     update warehouse.lots set version=version+1 where id=lid;
   elsif op='sale' then
     if not public.is_org_admin(actor,org) then raise exception 'Owner or administrator approval required' using errcode='42501'; end if;
     if l.label<>'verified' and next_state not in ('returned','cancelled') then raise exception 'Verify the current tag first'; end if;
     if next_state is null or (l.sale_status||'>'||next_state) not in ('reserved>listed','reserved>cancelled','listed>sold','listed>cancelled','sold>picked','sold>cancelled','picked>shipped','picked>cancelled','shipped>returned')
       then raise exception 'Invalid listing transition'; end if;
     if next_state='listed' and nullif(trim(p->>'listing'),'') is null then raise exception 'Enter a listing ID'; end if;
     if next_state='sold' and coalesce(p->>'proceeds','') !~ '^-?[0-9]+(\.[0-9]{1,2})?$' then raise exception 'Enter actual net proceeds'; end if;
     update warehouse.lots set version=version+1,sale_status=next_state,
        listing=case when next_state='listed' then p->>'listing' else listing end,
        proceeds=case when next_state='sold' then (p->>'proceeds')::numeric when next_state in ('returned','cancelled') then null else proceeds end
       where id=lid;
   else raise exception 'Unknown receiving operation'; end if;
 end if;
 insert into warehouse.events(id,job,lot,actor,action,payload,prior) values(request,target,lid,actor,op,p,prior);
 return jsonb_build_object('saved',true);
end $$;
revoke all on function warehouse.receiving_command(uuid,text,jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: receiving_command
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION warehouse.receiving_command(uuid,text,jsonb) TO authenticated;

create function public.receive_inventory(p_org uuid,p_action text,p_params jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select warehouse.receiving_command(p_org,p_action,p_params)
$$;
revoke all on function public.receive_inventory(uuid,text,jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: receive_inventory
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.receive_inventory(uuid,text,jsonb) TO authenticated;
alter table public.inventory_items drop constraint inventory_items_low_stock_threshold_check,
 add constraint inventory_items_low_stock_threshold_check check(low_stock_threshold>=0);
comment on column public.inventory_items.low_stock_threshold is '0 disables replenishment for one-time stock';

create function public.inventory_number(value text) returns text language sql immutable strict parallel safe security invoker set search_path='' as $$
 select nullif(regexp_replace(lower(value),'[^a-z0-9]','','g'),'')
$$;
revoke all on function public.inventory_number(text) from public,anon;
-- rpc-authenticated-grant-allowed: inventory_number
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.inventory_number(text) TO authenticated;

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
    with eligible as (
      select id,name,quantity_on_hand as qty,low_stock_threshold as threshold,
        quantity_on_hand*default_unit_cost as known_cost,
        case when quantity_on_hand<0 then 0 when quantity_on_hand=0 then 1
             when quantity_on_hand<=low_stock_threshold then 2 else 3 end status,
        coalesce(btrim(location),'')='' missing_location,default_unit_cost is null missing_cost,
        coalesce(btrim(sku),'')='' missing_sku,
        coalesce(g.links,0) alternate_groups,t.adjusted last_adjusted_at
      from public.inventory_items i
      left join (select m.inventory_item_id,count(*) as links from public.part_alternate_group_members m
        join public.part_alternate_groups g on g.id=m.group_id where g.organization_id=$1 group by m.inventory_item_id) g
        on g.inventory_item_id=i.id
      left join (select inventory_item_id,max(created_at) as adjusted from public.inventory_transactions
        where organization_id=$1 and created_at>=current_timestamp-interval '30 days' group by inventory_item_id) t
        on t.inventory_item_id=i.id
      where organization_id=$1
        and (not coalesce(($2->>'lowStockOnly')::boolean,false) or (low_stock_threshold>0 and quantity_on_hand<=low_stock_threshold))
        and (nullif($2->>'location','') is null or location=$2->>'location')
        and (nullif($2->>'search','') is null or name ilike $5 or sku ilike $5 or external_id ilike $5 or location ilike $5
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
        'isLowStock',i.low_stock_threshold>0 and i.quantity_on_hand<=i.low_stock_threshold,'groups',p.alternate_groups,'adjusted',p.last_adjusted_at)
        order by p.%1$I %2$s,p.name %2$s,p.id %2$s),'[]'::jsonb) from page p join public.inventory_items i on i.id=p.id))
  $query$,sort_key,direction) into result using p_org,p_filters,least(500,greatest(1,p_take)),greatest(0,p_skip),
    '%'||btrim(p_filters->>'search')||'%',coalesce(p_filters->'quick','[]'::jsonb),p_filters->>'afterName',(p_filters->>'afterId')::uuid;
  return result;
end $$;

CREATE OR REPLACE FUNCTION public.get_alternates_for_part_number(
  p_organization_id UUID,
  p_part_number TEXT
)
RETURNS TABLE (
  group_id UUID,
  group_name TEXT,
  group_status public.verification_status,
  group_verified BOOLEAN,
  group_notes TEXT,
  identifier_id UUID,
  identifier_type public.part_identifier_type,
  identifier_value TEXT,
  identifier_manufacturer TEXT,
  inventory_item_id UUID,
  inventory_name TEXT,
  inventory_sku TEXT,
  quantity_on_hand INTEGER,
  low_stock_threshold INTEGER,
  default_unit_cost NUMERIC,
  location TEXT,
  image_url TEXT,
  is_in_stock BOOLEAN,
  is_low_stock BOOLEAN,
  is_primary BOOLEAN,
  is_matching_input BOOLEAN
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_norm_value TEXT;
  v_search_pattern TEXT;
BEGIN
  PERFORM public.assert_inventory_read_access(p_organization_id);

  v_norm_value := lower(trim(p_part_number));
  v_search_pattern := v_norm_value || '%';

  IF v_norm_value IS NULL OR v_norm_value = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH matching_identifiers AS (
    SELECT pi.id AS matched_id,pi.inventory_item_id AS linked_item
    FROM public.part_identifiers pi
    WHERE pi.organization_id = p_organization_id
      AND (pi.norm_value = v_norm_value OR pi.norm_value ILIKE v_search_pattern OR public.inventory_number(pi.norm_value) like '%'||public.inventory_number(v_norm_value)||'%')
  ),
  matching_groups AS (
    SELECT DISTINCT pagm.group_id
    FROM public.part_alternate_group_members pagm
    INNER JOIN matching_identifiers mi ON pagm.part_identifier_id = mi.matched_id

    UNION

    SELECT DISTINCT pagm.group_id
    FROM public.part_alternate_group_members pagm
    INNER JOIN public.inventory_items ii ON pagm.inventory_item_id = ii.id
    WHERE ii.organization_id = p_organization_id
      AND (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR lower(trim(ii.sku)) = v_norm_value
        OR lower(trim(ii.sku)) ILIKE v_search_pattern OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.external_id)) = v_norm_value
        OR lower(trim(ii.external_id)) ILIKE v_search_pattern OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'
      )
  ),
  group_results AS (
    SELECT
      pag.id AS group_id,
      pag.name AS group_name,
      pag.status AS group_status,
      (pag.status = 'verified') AS group_verified,
      pag.notes AS group_notes,
      pi.id AS identifier_id,
      pi.identifier_type,
      pi.raw_value AS identifier_value,
      pi.manufacturer AS identifier_manufacturer,
      ii.id AS inventory_item_id,
      ii.name AS inventory_name,
      ii.sku AS inventory_sku,
      COALESCE(ii.quantity_on_hand, 0) AS quantity_on_hand,
      COALESCE(ii.low_stock_threshold, 5) AS low_stock_threshold,
      ii.default_unit_cost,
      ii.location,
      ii.image_url,
      (COALESCE(ii.quantity_on_hand, 0) > 0) AS is_in_stock,
      (coalesce(ii.low_stock_threshold,5)>0 and COALESCE(ii.quantity_on_hand, 0) <= COALESCE(ii.low_stock_threshold, 5)) AS is_low_stock,
      pagm.is_primary,
      (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR (pi.norm_value IS NOT NULL AND (pi.norm_value = v_norm_value OR pi.norm_value ILIKE v_search_pattern OR public.inventory_number(pi.norm_value) like '%'||public.inventory_number(v_norm_value)||'%'))
        OR (ii.sku IS NOT NULL AND (lower(trim(ii.sku)) = v_norm_value OR lower(trim(ii.sku)) ILIKE v_search_pattern OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'))
        OR (ii.external_id IS NOT NULL AND (lower(trim(ii.external_id)) = v_norm_value OR lower(trim(ii.external_id)) ILIKE v_search_pattern OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'))
      ) AS is_matching_input
    FROM matching_groups mg
    INNER JOIN public.part_alternate_groups pag ON pag.id = mg.group_id
    INNER JOIN public.part_alternate_group_members pagm ON pagm.group_id = pag.id
    LEFT JOIN public.part_identifiers pi ON pi.id = pagm.part_identifier_id
    LEFT JOIN public.inventory_items ii ON ii.id = COALESCE(pagm.inventory_item_id, pi.inventory_item_id)
    WHERE pag.organization_id = p_organization_id
  ),
  direct_inventory_matches AS (
    SELECT
      NULL::UUID AS group_id,
      'Direct Match (No Alternates Defined)'::TEXT AS group_name,
      'unverified'::public.verification_status AS group_status,
      FALSE AS group_verified,
      NULL::TEXT AS group_notes,
      NULL::UUID AS identifier_id,
      NULL::public.part_identifier_type AS identifier_type,
      NULL::TEXT AS identifier_value,
      NULL::TEXT AS identifier_manufacturer,
      ii.id AS inventory_item_id,
      ii.name AS inventory_name,
      ii.sku AS inventory_sku,
      COALESCE(ii.quantity_on_hand, 0) AS quantity_on_hand,
      COALESCE(ii.low_stock_threshold, 5) AS low_stock_threshold,
      ii.default_unit_cost,
      ii.location,
      ii.image_url,
      (COALESCE(ii.quantity_on_hand, 0) > 0) AS is_in_stock,
      (coalesce(ii.low_stock_threshold,5)>0 and COALESCE(ii.quantity_on_hand, 0) <= COALESCE(ii.low_stock_threshold, 5)) AS is_low_stock,
      TRUE AS is_primary,
      TRUE AS is_matching_input
    FROM public.inventory_items ii
    WHERE ii.organization_id = p_organization_id
      AND (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR lower(trim(ii.sku)) = v_norm_value
        OR lower(trim(ii.sku)) ILIKE v_search_pattern OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.external_id)) = v_norm_value
        OR lower(trim(ii.external_id)) ILIKE v_search_pattern OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.name)) ILIKE v_search_pattern
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.part_alternate_group_members pagm
        WHERE pagm.inventory_item_id = ii.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.part_identifiers pi
        INNER JOIN public.part_alternate_group_members pagm ON pagm.part_identifier_id = pi.id
        WHERE pi.inventory_item_id = ii.id
      )
  ),
  combined_results AS (
    SELECT * FROM group_results
    UNION ALL
    SELECT * FROM direct_inventory_matches
  )
  SELECT * FROM combined_results cr
  ORDER BY
    cr.group_name NULLS LAST,
    cr.is_primary DESC,
    cr.is_in_stock DESC,
    cr.default_unit_cost ASC NULLS LAST,
    cr.inventory_name NULLS LAST;
END;
$$;
