-- One physical claim across receipts. Previous imports have no precedence
-- over each other, so a legacy conflict must be reconciled before release.
alter table warehouse.lots add column claimed_at timestamptz not null default '-infinity';
alter table warehouse.lots alter column claimed_at set default clock_timestamp();
create index warehouse_tag on warehouse.lots (organization_id, (coalesce(public.inventory_number(tag),upper(trim(tag)))));

create function warehouse.restricted(l warehouse.lots) returns boolean
language sql stable set search_path='' as $$
 select l.qty is null or (l.qty>0 and (l.approved_at is null
   or exists(select from warehouse.reservations r where r.lot=l.id and (r.spares>0 or r.planned>0))
   or l.sale_status in ('reserved','listed','sold','picked','cancelled','returned')
   or l.qty>coalesce((l.decision->>'keep')::int,0)+coalesce((l.decision->>'planned')::int,0)
      +coalesce((l.decision->>'spares')::int,0)+coalesce((l.decision->>'sell')::int,0)
      +coalesce((l.decision->>'scrap')::int,0)
   or (l.label<>'verified' and coalesce((l.decision->>'scrap')::int,0)<l.qty)))
$$;

create function warehouse.delivery_ref(value text) returns text
language sql immutable set search_path='' as $$
 select n from (select public.inventory_number(value) n) ref
 where length(n)>=3 and n not in ('none','unknown','tbd','unsure','missing','notknown','notapplicable','unverified')
$$;

create function warehouse.check_claim() returns trigger
language plpgsql set search_path='' as $$
declare
 ref text:=warehouse.delivery_ref(new.data->>'delivery');
 prior_tag text;
begin
 -- The command holds the organization lock for offline and batch writes too.
 if tg_op='UPDATE' and (old.approved_at is not null or
     (new.approved_at is null and (old.data,old.item,old.qty) is not distinct from (new.data,new.item,new.qty)))
   then return new; end if;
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

create trigger check_physical_claim before insert or update of data,qty,item,approved_at on warehouse.lots
 for each row execute function warehouse.check_claim();

-- Catalog numbers owned by this item. A substitute group's number is
-- evidence for inspection, never proof of the identity of this item.
create function warehouse.item_numbers(org uuid, part uuid) returns text[]
language sql stable set search_path='' as $$
 select array_remove(array[i.sku,i.external_id] || array(
   select x.raw_value from public.part_identifiers x
   where x.organization_id=org and x.inventory_item_id=i.id),null)
 from public.inventory_items i where i.organization_id=org and i.id=part
$$;

create function warehouse.verified_identity(l warehouse.lots,d jsonb) returns boolean
language sql stable set search_path='' as $$
 with mark as (select public.inventory_number(d->>'identityManufacturer') maker,
                       public.inventory_number(d->>'identityEvidence') num)
 select l.item is not null and length(maker)>=2 and maker ~ '[a-z]'
   and maker not in ('na','none','unknown','tbd','unsure','unverified','missing','notknown','notapplicable')
   and num not in ('na','none','unknown','tbd','unsure','unverified','missing')
   and num in (select public.inventory_number(n) from unnest(warehouse.item_numbers(l.organization_id,l.item)) n)
   and coalesce(public.inventory_number(l.data->>'manufacturer'),maker)=maker
   and not exists(select from public.part_identifiers i where i.organization_id=l.organization_id
     and i.inventory_item_id=l.item and public.inventory_number(i.raw_value)=num
     and public.inventory_number(i.manufacturer)<>maker)
   and not coalesce((d->>'register')::boolean,false) from mark
$$;



CREATE OR REPLACE FUNCTION warehouse.post_adjustment("p_organization_id" "uuid", "p_request_id" "uuid", "p_item_id" "uuid", "p_delta" integer, "p_reason" "text", "p_work_order_id" "uuid", from_receipt boolean) RETURNS integer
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


CREATE OR REPLACE FUNCTION "public"."adjust_inventory_quantity_once"("p_organization_id" "uuid", "p_request_id" "uuid", "p_item_id" "uuid", "p_delta" integer, "p_reason" "text", "p_work_order_id" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET search_path=''
    AS $$
begin
 return warehouse.post_adjustment(p_organization_id,p_request_id,p_item_id,p_delta,p_reason,p_work_order_id,false);
end $$;

CREATE OR REPLACE FUNCTION "warehouse"."release_stock"("l" "warehouse"."lots", "d" "jsonb", "actor" "uuid", "request" "uuid") RETURNS "warehouse"."lots"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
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
    perform warehouse.post_adjustment(l.organization_id,request,l.item,shop,'Receipt '||l.tag||' · '||(d->>'reason'),null,true);
    insert into warehouse.positions values(l.id,dest,shop);
  end if;
  l.approved_at:=now(); l.approved_by:=actor; l.decision:=d;
  l.sale_status:=case when sale>0 then 'reserved' else 'none' end;
  return l;
end $_$;




CREATE OR REPLACE FUNCTION "warehouse"."receipt_matches"("org" "uuid", "terms" "text"[], part uuid) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
 select coalesce(jsonb_agg(to_jsonb(hit) order by hit.tag),'[]') from (
   select l.id, l.job, j.title, l.tag, l.container, l.bin, l.data->>'sku' sku, l.data->>'name' name,
     l.qty,l.unit,l.sale_status,warehouse.restricted(l) as restricted,
     warehouse.label_groups(l) as destinations, l.label,
     coalesce(r.planned,0) planned,coalesce(r.spares,0) spares,
     case when l.sale_status in ('cancelled','returned') then 0 else coalesce((l.decision->>'sell')::int,0) end sale,
     coalesce((l.decision->>'keep')::int,0)+coalesce((l.decision->>'planned')::int,0)
       +coalesce((l.decision->>'spares')::int,0) shop,coalesce((l.decision->>'scrap')::int,0) scrap
   from warehouse.lots l join warehouse.jobs j on j.id=l.job and j.organization_id=org
   left join warehouse.reservations r on r.lot=l.id
   where l.organization_id=org and (l.item=part or warehouse.lot_numbers(l.data) && terms)
 ) hit
$$;


drop function warehouse.receipt_matches(uuid,text[]);



-- A PDF is one commit. Ranges belong to their destination and retain
-- monotonically increasing copy numbers even when other bins are reprinted.
create function warehouse.labels_missing(groups jsonb, stickers jsonb) returns boolean
language sql immutable set search_path='' as $$
 select exists(
   select from jsonb_array_elements(groups) g
   left join jsonb_array_elements(stickers) s on s->>'bin'=g->>'bin' and s->>'purpose'=g->>'purpose'
   group by g having count(s)<coalesce(max((s->>'needed')::int),1))
$$;
revoke all on function warehouse.labels_missing(jsonb,jsonb) from public,anon,authenticated;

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
 if action='printed' then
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


-- Keep source rows separate from posted physical quantities. Only the
-- owner of the active draft can edit it, using its last saved revision.
alter table warehouse.manifests
 add column outcomes jsonb not null default '[]',
 add column history jsonb not null default '[]',
 add column saved_at timestamptz,
 add column handoff uuid;

create function warehouse.sheet_summary(m warehouse.manifests) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('actor',m.actor,'revision',m.revision,'saved',m.saved_at,
    'name',coalesce((select p.name from public.profiles p where p.id=m.actor and p.deleted_at is null),'Former counter'),
    'remaining',m.remaining,'rows',m.outcomes)
$$;
revoke all on function warehouse.sheet_summary(warehouse.manifests) from public,anon,authenticated;

create function warehouse.sheet_overview(target uuid) returns jsonb
language sql stable set search_path='' as $$
 select coalesce((select jsonb_agg(warehouse.sheet_summary(m) order by m.actor)
         from warehouse.manifests m where m.job=target),'[]') ||
         coalesce((select jsonb_agg(h) from warehouse.manifests m
           cross join lateral jsonb_array_elements(m.history) h where m.job=target),'[]')
$$;
revoke all on function warehouse.sheet_overview(uuid) from public,anon,authenticated;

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
       (p->>'item')::uuid);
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
       e||jsonb_build_object('state','skipped','reason','Sheet replaced · '||(e->>'reason')) else e end),'[]')
       into sheet.outcomes from jsonb_array_elements(sheet.outcomes) e;
     sheet.remaining:=0;
     previous:=previous||jsonb_build_array(warehouse.sheet_summary(sheet));
   end if;
   insert into warehouse.manifests(job,actor,revision,draft,remaining,outcomes,history,saved_at)
     values(target,actor,request,p->'draft',(p->>'remaining')::integer,outcomes,previous,clock_timestamp())
     on conflict on constraint manifests_pkey do update set revision=excluded.revision,draft=excluded.draft,
       remaining=excluded.remaining,outcomes=excluded.outcomes,history=excluded.history,saved_at=excluded.saved_at;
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
   if l.version is distinct from (p->>'version')::int or l.sale_status<>'reserved'
     or nullif(btrim(p->>'dimensions'),'') is null or nullif(btrim(p->>'weight'),'') is null then
     raise exception 'Check the reserved lot, dimensions and weight';
   end if;
   media:=nullif(p->>'photo','');
   if media is not null and (split_part(media,'/',1)<>org::text or split_part(media,'/',2)<>target::text
     or split_part(media,'/',3)<>actor::text or position('|' in media)>0 or not exists(
       select from storage.objects where bucket_id='receipt-evidence' and name=media))
     then raise exception 'Check product photo'; end if;
   update warehouse.lots set version=version+1,data=data||jsonb_build_object(
     'dimensions',p->>'dimensions','weight',p->>'weight','photos',concat_ws('|',nullif(data->>'photos',''),media))
     where id=l.id;
 end if;
 insert into warehouse.events(id,job,lot,actor,action,payload,prior) values(request,target,l.id,actor,op,p,to_jsonb(l));
 return jsonb_build_object('saved',true);
end $_$;


revoke all on function warehouse.restricted(warehouse.lots), warehouse.delivery_ref(text), warehouse.check_claim(),
 warehouse.item_numbers(uuid,uuid), warehouse.verified_identity(warehouse.lots,jsonb),
 warehouse.post_adjustment(uuid,uuid,uuid,integer,text,uuid,boolean),
 warehouse.receipt_matches(uuid,text[],uuid) from public,anon,authenticated;
