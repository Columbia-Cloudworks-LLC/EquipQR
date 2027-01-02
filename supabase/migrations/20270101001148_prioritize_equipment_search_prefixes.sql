-- Run all search branches with the caller's table privileges and existing RLS.
-- Both row counts and result snippets must respect the same team boundaries.
create or replace function shop_floor.search_shop(p_org uuid, p_query text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  term text := btrim(p_query);
  pattern text;
  prefix_pattern text;
  part_pattern text;
  admin boolean := public.is_org_admin(auth.uid(), p_org);
  results jsonb;
begin
  if term is null or length(term) > 80 or length(regexp_replace(term, '[*[:space:]]','','g')) < 2
     or public.is_org_member(auth.uid(),p_org) is not true then return '[]'::jsonb; end if;

  -- Only * is a wildcard. Keep SQL LIKE metacharacters literal.
  pattern := '%' || replace(replace(replace(replace(term, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_'), '*', '%') || '%';
  prefix_pattern := substr(pattern, 2);
  part_pattern := regexp_replace(pattern, '[-[:space:]]', '', 'g');
  if length(replace(part_pattern,'%','')) < 2 then part_pattern := null; end if;

  with machines as (
    select 'equipment' as kind, e.id, e.name as label,
      concat_ws(' · ', 'Unit ' || nullif(e.custom_attributes->>'unit_number',''),
        nullif(e.serial_number,''), concat_ws(' ', e.manufacturer, e.model)) as detail,
      -- Rank the full match set before the six-row cap. A search for CAT
      -- should surface CAT equipment even when six Bobcats sort ahead of it.
      case
        when lower(term) in (lower(e.serial_number),lower(e.custom_attributes->>'unit_number'),lower(e.name)) then 0
        when e.name ilike prefix_pattern or e.serial_number ilike prefix_pattern
          or e.custom_attributes->>'unit_number' ilike prefix_pattern
          or concat_ws(' ',e.manufacturer,e.model) ilike prefix_pattern then 1
        when e.name ilike '% ' || prefix_pattern then 2
        else 3
      end as rank
    from public.equipment e
    where e.organization_id=p_org and (
      e.name ilike pattern or e.serial_number ilike pattern
      or e.custom_attributes->>'unit_number' ilike pattern
      or 'Unit ' || (e.custom_attributes->>'unit_number') ilike pattern
      or concat_ws(' ',e.manufacturer,e.model) ilike pattern)
    order by rank,e.name,e.id limit 6
  ), jobs as (
    select 'work_order' as kind, w.id, w.title as label,
      concat_ws(' · ', e.name, replace(w.status::text,'_',' '),upper(right(w.id::text,8))) as detail,
      case when lower(w.title)=lower(term) then 0 else 1 end as rank
    from public.work_orders w join public.equipment e on e.id=w.equipment_id and e.organization_id=p_org
    where w.organization_id=p_org and (w.title ilike pattern or w.id::text ilike pattern)
    order by rank,w.created_date desc,w.id limit 6
  ), customers as (
    -- Customer accounts can also exist before a team is assigned. Only
    -- shop administrators get directory listings or contact details.
    select 'customer' as kind, c.id, c.name as label, concat_ws(' · ',nullif(c.phone,''),nullif(c.email,'')) as detail,
      case when lower(c.name)=lower(term) then 0 else 1 end as rank
    from public.customers c
    where admin and c.organization_id=p_org and c.name ilike pattern
    order by rank,c.name,c.id limit 6
  ), teams as (
    select 'team' as kind, t.id, t.name as label, coalesce(c.name,'') as detail,
      case when lower(t.name)=lower(term) then 0 else 1 end as rank
    from public.teams t
    left join public.customers c on c.id=t.customer_id and c.organization_id=p_org
    where t.organization_id=p_org and (t.name ilike pattern or c.name ilike pattern) and
      (admin or exists (select 1 from public.team_members m where m.team_id=t.id and m.user_id=auth.uid()))
    order by rank,t.name,t.id limit 6
  ), parts as (
    select 'part' as kind, i.id, i.name as label,
      concat_ws(' · ', nullif(i.sku,''),nullif(i.external_id,''),a.raw_value, i.quantity_on_hand || ' on hand') as detail,
      case when lower(term) in (lower(i.sku),lower(i.external_id),lower(a.raw_value)) then 0 else 1 end as rank
    from public.inventory_items i
    left join lateral (
      select x.raw_value from public.part_identifiers x
      where x.organization_id=p_org and x.inventory_item_id=i.id and
        (x.raw_value ilike pattern or regexp_replace(x.raw_value,'[-[:space:]]','','g') ilike part_pattern)
      order by lower(x.raw_value)=lower(term) desc, x.raw_value limit 1
    ) a on true
    where i.organization_id=p_org and public.can_access_inventory(p_org) and (
      i.name ilike pattern or i.sku ilike pattern or i.external_id ilike pattern or a.raw_value is not null
      or regexp_replace(i.sku,'[-[:space:]]','','g') ilike part_pattern
      or regexp_replace(i.external_id,'[-[:space:]]','','g') ilike part_pattern)
    order by rank,i.name,i.id limit 6
  )
  select jsonb_agg(to_jsonb(r) - 'rank' order by rank,kind,label,id) into results
  from (select * from machines union all select * from jobs union all select * from customers
        union all select * from teams union all select * from parts) r;
  return coalesce(results,'[]'::jsonb);
end $$;
