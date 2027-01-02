-- Find the matching lot IDs before joining receipt details. A single OR across
-- item, trace and array lookups made the generic plan visit every lot in a shop.
-- Keep the existing invoker, search path and execution grants.
CREATE OR REPLACE FUNCTION "warehouse"."receipt_matches"("org" "uuid", "terms" "text"[], "part" "uuid", "trace" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
begin
 -- Empty shops need no catalog work. PL/pgSQL can reuse the search plan
 -- across repeated lookups on the same connection.
 if not exists (select from warehouse.lots l where l.organization_id=org) then
   return '[]'::jsonb;
 end if;
 return (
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
 ), matching_lots as (
   -- Match item and trace keys separately from array overlap searches.
   -- UNION keeps each lot once even when several identifiers match.
   select l.id from warehouse.lots l
   where l.organization_id=org and (l.item=part
       or (coalesce(public.inventory_number(l.tag),upper(trim(l.tag)))=trace
           and public.inventory_number(l.tag) is not null)
       or public.inventory_number(l.data->>'serial')=trace)
   union
   select l.id from warehouse.lots l
   where l.organization_id=org and cardinality(terms)>0
     and warehouse.lot_numbers(l.data) && terms
   union
   select l.id from warehouse.lots l cross join related
   where l.organization_id=org and cardinality(related.numbers)>0
     and warehouse.lot_numbers(l.data) && related.numbers and warehouse.restricted(l)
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
   from matching_lots m
   join warehouse.lots l on l.id=m.id and l.organization_id=org
   join warehouse.jobs j on j.id=l.job and j.organization_id=org
   left join warehouse.reservations r on r.lot=l.id
   cross join related
 ) hit
 );
end;
$$;
