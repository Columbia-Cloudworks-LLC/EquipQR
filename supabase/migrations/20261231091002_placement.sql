create or replace function warehouse.mark_label(l warehouse.lots,p jsonb) returns void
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
   -- After a transfer only unchanged, verified destinations survive.
   if l.label='pending' and jsonb_array_length(l.stickers)>0 then
     select coalesce(jsonb_agg(g order by x.n),'[]') into groups
       from jsonb_array_elements(groups) with ordinality as x(g,n)
       where not exists(select from jsonb_array_elements(l.stickers) s
         where s->>'purpose'=g->>'purpose' and s->>'bin'=g->>'bin');
   else batch:='[]'; end if;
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
 elsif action in ('applied','verified','place') then
   if l.label='pending' then raise exception 'Print the changed destinations first'; end if;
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
 update warehouse.lots set stickers=batch,copies=total,label=state,version=version+1 where id=l.id;
end $$;
revoke all on function warehouse.mark_label(warehouse.lots,jsonb) from public,anon,authenticated;

-- A transfer explicitly supplies the subset still valid. All other resets void all copies.
create or replace function warehouse.clear_stickers() returns trigger language plpgsql set search_path='' as $$
begin
 -- A split or recount changes what the tag represents, even when a
 -- preceding transfer already put the source in the print queue.
 if new.qty is distinct from old.qty then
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
revoke all on function warehouse.clear_stickers() from public,anon,authenticated;
create or replace function warehouse.release_stock(l warehouse.lots, d jsonb, actor uuid, request uuid)
returns warehouse.lots language plpgsql set search_path='' as $$
declare
  use_now integer:=coalesce((d->>'keep')::int,0);
  planned integer:=coalesce((d->>'planned')::int,0);
  spares integer:=coalesce((d->>'spares')::int,0);
  sale integer:=coalesce((d->>'sell')::int,0);
  scrap integer:=coalesce((d->>'scrap')::int,0);
  shop int:=use_now+planned+spares;
  stock public.inventory_items;
  dest text:=coalesce(nullif(upper(trim(d->>'destination')),''),l.bin);
  code text:=nullif(btrim(l.data->>'sku'),'');
  mark record;
begin
  if l.approved_at is not null or l.qty is null or
    (l.label<>'verified' and not (l.label='pending' and coalesce(d->>'finalLabels','')='true')) or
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
    if not exists(select from warehouse.bins b where b.organization_id=l.organization_id and b.code=dest)
      then raise exception 'Choose a registered shop destination'; end if;
    if nullif(btrim(d->>'fit'),'') is null then raise exception 'Record the fleet or shop need'; end if;
    if l.item is null then
      if not coalesce((d->>'create')::boolean,false) or nullif(btrim(l.data->>'name'),'') is null then
        raise exception 'Choose an existing item or explicitly approve a new part';
      end if;
      stock:=public.create_inventory_item_once(l.organization_id,gen_random_uuid(),
        jsonb_build_object('name',l.data->>'name','sku',code,'location',dest,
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
    insert into warehouse.positions values(l.id,dest,shop);
  end if;
  l.approved_at:=now(); l.approved_by:=actor; l.decision:=d;
  l.sale_status:=case when sale>0 then 'reserved' else 'none' end;
  return l;
end $$;
revoke all on function warehouse.release_stock(warehouse.lots,jsonb,uuid,uuid) from public,anon,authenticated;
-- Serialize changes per job. Replay receipts are scoped to actor, job and exact payload.
