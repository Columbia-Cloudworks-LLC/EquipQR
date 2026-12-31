-- Catalog and receipt identifiers share inventory_number, including leading zeros.
create function warehouse.lot_numbers(data jsonb) returns text[]
language sql immutable parallel safe set search_path='' as $$
 select array_remove(array[
   public.inventory_number(data->>'sku'), public.inventory_number(data->>'barcode'),
   public.inventory_number(data->>'mpn'), public.inventory_number(data->>'oem'),
   public.inventory_number(data->>'alias'), public.inventory_number(data->>'casting'),
   public.inventory_number(data->>'aftermarket')],null)
$$;
revoke all on function warehouse.lot_numbers(jsonb) from public,anon,authenticated;
create index warehouse_markings on warehouse.lots using gin (warehouse.lot_numbers(data));

-- Opening balances cannot bypass a receipt allocation through Add Item, a direct
-- insert or an offline replay. A genuinely separate delivery needs its own lot.
create function warehouse.guard_opening() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.quantity_on_hand > 0 and exists (
   select from warehouse.lots l where l.organization_id=new.organization_id and
     warehouse.lot_numbers(l.data) && array_remove(array[public.inventory_number(new.sku),
       public.inventory_number(new.external_id)],null)
 ) then
   raise exception 'Matching receipt found. Open the lot in Receiving or record a separate delivery there. New catalog items must start at zero.';
 end if;
 return new;
end $$;
revoke all on function warehouse.guard_opening() from public,anon,authenticated;
create trigger guard_receipt_opening before insert on public.inventory_items
 for each row execute function warehouse.guard_opening();

-- A direct SKU cannot hide a different number that maps to a substitute.
create function warehouse.needs_identity_review(l warehouse.lots) returns boolean
language sql stable set search_path='' as $$
 with marks as (select unnest(warehouse.lot_numbers(l.data)) n),
 direct as (
   select id,public.inventory_number(sku) n from public.inventory_items where organization_id=l.organization_id
   union all select id,public.inventory_number(external_id) from public.inventory_items where organization_id=l.organization_id
   union all select inventory_item_id,public.inventory_number(norm_value) from public.part_identifiers
     where organization_id=l.organization_id and inventory_item_id is not null
 ), members as (
   select g.id,coalesce(m.inventory_item_id,i.inventory_item_id) part,public.inventory_number(i.raw_value) n,
          m.is_primary,g.replaces_primary
   from public.part_alternate_groups g join public.part_alternate_group_members m on m.group_id=g.id
   left join public.part_identifiers i on i.id=m.part_identifier_id and i.organization_id=l.organization_id
   where g.organization_id=l.organization_id and g.status<>'deprecated'
 )
 select exists(select from direct join marks using(n) where direct.id is distinct from l.item)
   or exists(select from members a join members b using(id) join marks on marks.n=b.n
     where (l.item is null or a.part=l.item) and a.part is not null and a.part is distinct from b.part
       and (not a.replaces_primary or (b.is_primary and not a.is_primary))
       and not exists(select from direct where direct.id=l.item and direct.n=marks.n))
$$;
revoke all on function warehouse.needs_identity_review(warehouse.lots) from public,anon,authenticated;

-- A private revision per counter prevents another tab from silently replacing a sheet.
create table warehouse.manifests (
  job uuid references warehouse.jobs on delete cascade,
  actor uuid not null, revision uuid not null, draft jsonb not null,
  remaining int not null check (remaining >= 0),
  primary key(job,actor)
);
alter table warehouse.manifests enable row level security;
revoke all on table warehouse.manifests from public,anon,authenticated;

create function warehouse.receipt_matches(org uuid, terms text[]) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(hit) order by hit.tag),'[]') from (
   select l.id, l.job, j.title, l.tag, l.container, l.bin, l.data->>'sku' sku, l.data->>'name' name,
     l.qty,l.unit,l.sale_status,
     case when l.sale_status in ('cancelled','returned') then 0 else coalesce((l.decision->>'sell')::int,0) end sale,
     coalesce((l.decision->>'keep')::int,0)+coalesce((l.decision->>'planned')::int,0)
       +coalesce((l.decision->>'spares')::int,0) shop,coalesce((l.decision->>'scrap')::int,0) scrap
   from warehouse.lots l join warehouse.jobs j on j.id=l.job and j.organization_id=org
   where l.organization_id=org and warehouse.lot_numbers(l.data) && terms
 ) hit
$$;
revoke all on function warehouse.receipt_matches(uuid,text[]) from public,anon,authenticated;

-- Preserve the existing per-row locks, permission checks and stock ledger.
alter function warehouse.apply_receipt(uuid,text,jsonb,jsonb,uuid) rename to post_receipt;
create function warehouse.apply_receipt(org uuid, op text, p jsonb, checked jsonb, prior_approval uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
 media text;
 code text;
begin
 if actor is null or public.is_organization_member(actor,org) is not true then
   raise exception 'Membership required' using errcode='42501';
 end if;
 if op='read' then
   result:=warehouse.post_receipt(org,op,p,checked,prior_approval);
   if manager and target is not null then
     select * into sheet from warehouse.manifests m where m.job=target and m.actor=auth.uid();
     result:=result||jsonb_build_object('draft',sheet.draft,'remaining',coalesce(sheet.remaining,0),'revision',sheet.revision,
       'otherPending',(select coalesce(sum(remaining),0) from warehouse.manifests m
         where m.job=target and m.actor<>auth.uid()));
   end if;
   return result;
 end if;
 if op='find' then
   if not manager then raise exception 'Receiving permission required' using errcode='42501'; end if;
   return warehouse.receipt_matches(org,array(select public.inventory_number(value)
       from jsonb_array_elements_text(p->'numbers') limit 2));
 end if;
 if op is null or op not in ('manifest','identify','packet','quotes','approve','close') then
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
   if sheet.revision=request then return jsonb_build_object('saved',true); end if;
   if sheet.revision is distinct from (p->>'base')::uuid then
     raise exception 'Manifest changed elsewhere. Copy your local edits before loading the saved manifest.' using errcode='PT409';
   end if;
   if jsonb_typeof(p->'draft') is distinct from 'object' or octet_length((p->'draft')::text)>4000000
     or (p->>'remaining')::int>0 and j.containers <@ j.closed then raise exception 'Check manifest size and open containers'; end if;
   -- Every saved sheet must be readable by the receiving workspace.
   if jsonb_typeof(p#>'{draft,text}') is distinct from 'string' or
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
   insert into warehouse.manifests values(target,actor,request,p->'draft',(p->>'remaining')::integer)
     on conflict on constraint manifests_pkey do update
       set revision=excluded.revision,draft=excluded.draft,remaining=excluded.remaining;
   return jsonb_build_object('saved',true);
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
     if nullif(btrim(p#>>'{decision,identityEvidence}'),'') is null or coalesce((p#>>'{decision,register}')::boolean,false)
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
end $$;
revoke all on function warehouse.apply_receipt(uuid,text,jsonb,jsonb,uuid) from public,anon,authenticated;

-- Preserve partial discovery and one-way group selection, but mark only exact numbers.
CREATE OR REPLACE FUNCTION "public"."get_alternates_for_part_number"("p_organization_id" "uuid", "p_part_number" "text") RETURNS TABLE("group_id" "uuid", "group_name" "text", "group_status" "public"."verification_status", "group_verified" boolean, "group_notes" "text", "identifier_id" "uuid", "identifier_type" "public"."part_identifier_type", "identifier_value" "text", "identifier_manufacturer" "text", "inventory_item_id" "uuid", "inventory_name" "text", "inventory_sku" "text", "quantity_on_hand" integer, "low_stock_threshold" integer, "default_unit_cost" numeric, "location" "text", "image_url" "text", "is_in_stock" boolean, "is_low_stock" boolean, "is_primary" boolean, "is_matching_input" boolean)
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
  v_norm_value TEXT;
  v_search_pattern TEXT;
BEGIN
  PERFORM public.assert_inventory_read_access(p_organization_id);

  v_norm_value := lower(trim(p_part_number));
  v_search_pattern := v_norm_value || '%';

  IF public.inventory_number(v_norm_value) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH exact_identifiers AS (
    SELECT p.id,p.inventory_item_id FROM public.part_identifiers p
     WHERE p.organization_id=p_organization_id AND public.inventory_number(p.norm_value)=public.inventory_number(v_norm_value)
  ), exact_items AS (
    SELECT i.id FROM public.inventory_items i WHERE i.organization_id=p_organization_id AND (
      public.inventory_number(v_norm_value) IN (public.inventory_number(i.sku),public.inventory_number(i.external_id))
      OR i.id IN (SELECT e.inventory_item_id FROM exact_identifiers e))
  ), matching_identifiers AS (
    SELECT pi.id AS matched_id,pi.inventory_item_id AS linked_item
    FROM public.part_identifiers pi
    WHERE pi.organization_id = p_organization_id
      AND (public.inventory_number(pi.norm_value) like '%'||public.inventory_number(v_norm_value)||'%')
  ),
  matching_items AS (
    SELECT ii.id AS matched_item FROM public.inventory_items ii
    WHERE ii.organization_id = p_organization_id
      AND (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR lower(trim(ii.sku)) = v_norm_value
        OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.external_id)) = v_norm_value
        OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'
      )
  ),
  -- Use exactly the same input matches for direction, badges and direct hits.
  matching_groups AS (
    SELECT m.group_id, bool_or(m.is_primary) AS primary_matched
    FROM public.part_alternate_group_members m
    LEFT JOIN public.part_identifiers pi ON pi.id=m.part_identifier_id AND pi.organization_id=p_organization_id
    WHERE m.part_identifier_id IN (SELECT matched_id FROM matching_identifiers)
       OR coalesce(m.inventory_item_id,pi.inventory_item_id) IN (SELECT matched_item FROM matching_items)
    GROUP BY m.group_id
  ),
  group_results AS (
    SELECT
      pag.id AS group_id,
      pag.name AS group_name,
      pag.status AS group_status,
      (pag.status = 'verified') AS group_verified,
      concat_ws(' · ',case when pag.replaces_primary then 'Replaces primary only' end,pag.description,pag.notes) AS group_notes,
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
      coalesce(ii.id IN (SELECT id FROM exact_items) OR pi.id IN (SELECT id FROM exact_identifiers), false) AS is_matching_input
    FROM matching_groups mg
    INNER JOIN public.part_alternate_groups pag ON pag.id = mg.group_id
    INNER JOIN public.part_alternate_group_members pagm ON pagm.group_id = pag.id
    LEFT JOIN public.part_identifiers pi ON pi.id = pagm.part_identifier_id
    LEFT JOIN public.inventory_items ii ON ii.id = COALESCE(pagm.inventory_item_id, pi.inventory_item_id)
    WHERE pag.organization_id = p_organization_id and pag.status<>'deprecated'
      and (not pag.replaces_primary or mg.primary_matched)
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
      ii.id IN (SELECT id FROM exact_items) AS is_matching_input
    FROM public.inventory_items ii
    WHERE ii.organization_id = p_organization_id
      AND (
        ii.id IN (SELECT matched_item FROM matching_items)
        OR lower(trim(ii.name)) ILIKE v_search_pattern
      )
      AND NOT EXISTS (select from group_results r where r.inventory_item_id=ii.id)
  ),
  combined_results AS (
    SELECT * FROM group_results
    UNION ALL
    SELECT * FROM direct_inventory_matches
  )
  SELECT * FROM combined_results cr
  ORDER BY
    cr.is_matching_input DESC,
    cr.group_name NULLS LAST,
    cr.is_primary DESC,
    cr.is_in_stock DESC,
    cr.default_unit_cost ASC NULLS LAST,
    cr.inventory_name NULLS LAST;
END;
$$;
