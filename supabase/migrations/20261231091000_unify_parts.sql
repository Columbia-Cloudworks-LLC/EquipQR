-- A review applies to the specific membership and evidence reviewed at the time.
alter table public.part_alternate_groups add column replaces_primary boolean not null default false;

create table warehouse.alternate_reviews(
 id bigint generated always as identity primary key,
 organization_id uuid not null,
 group_id uuid not null,
 reviewer uuid not null,
 reviewed_at timestamptz not null,
 evidence text not null,
 fit text not null,
 evidence_url text,
 replaces_primary boolean not null,
 members jsonb not null
);
alter table warehouse.alternate_reviews enable row level security;
revoke all on warehouse.alternate_reviews from public,anon,authenticated;

create function warehouse.review_group() returns trigger
language plpgsql set search_path='' as $$
declare n int; primaries int;
begin
 -- The SQL seed loader restores pre-reviewed demo records before their children.
 if current_user='postgres' and auth.uid() is null and tg_op='INSERT' then return new; end if;
 if new.status='verified' then
   if tg_op='INSERT' then raise exception 'Add members and evidence before verification'; end if;
   select count(*),count(*) filter(where is_primary) into n,primaries
     from public.part_alternate_group_members where group_id=new.id;
   if n<2 or auth.uid() is null or nullif(btrim(new.notes),'') is null or nullif(btrim(new.description),'') is null then
     raise exception 'Verification requires two members, fit specifications and supporting evidence';
   end if;
   if new.replaces_primary and primaries<>1 then raise exception 'One-way substitution requires one primary part'; end if;
   new.verified_by:=auth.uid();
   new.verified_at:=clock_timestamp();
   new.verified_by_name:=(select name from public.profiles where id=auth.uid());
 else
   new.verified_by:=null;
   new.verified_at:=null;
   new.verified_by_name:=null;
 end if;
 return new;
end $$;
revoke all on function warehouse.review_group() from public,anon,authenticated;
create trigger review_alternate_group before insert or update on public.part_alternate_groups
 for each row execute function warehouse.review_group();

create function warehouse.record_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into warehouse.alternate_reviews(organization_id,group_id,reviewer,reviewed_at,evidence,fit,evidence_url,replaces_primary,members)
 select new.organization_id,new.id,new.verified_by,new.verified_at,new.notes,new.description,new.evidence_url,new.replaces_primary,
   jsonb_agg(jsonb_build_object('item',m.inventory_item_id,'identifier',m.part_identifier_id,'sku',i.sku,
      'number',p.raw_value,'manufacturer',p.manufacturer,'primary',m.is_primary) order by m.id)
   from public.part_alternate_group_members m
   left join public.inventory_items i on i.id=m.inventory_item_id and i.organization_id=new.organization_id
   left join public.part_identifiers p on p.id=m.part_identifier_id and p.organization_id=new.organization_id
   where m.group_id=new.id having count(*)>=2;
 return new;
end $$;
revoke all on function warehouse.record_review() from public,anon,authenticated;
create trigger record_alternate_review after update on public.part_alternate_groups
 for each row when (new.status='verified') execute function warehouse.record_review();

-- Preserve credible pre-migration reviews. Incomplete ones need an explicit sign-off.
insert into warehouse.alternate_reviews(organization_id,group_id,reviewer,reviewed_at,evidence,fit,evidence_url,replaces_primary,members)
select g.organization_id,g.id,g.verified_by,g.verified_at,g.notes,g.description,g.evidence_url,false,jsonb_agg(to_jsonb(m) order by m.id)
 from public.part_alternate_groups g join public.part_alternate_group_members m on m.group_id=g.id
 where g.status='verified' and g.verified_at is not null and g.verified_by is not null
 and nullif(trim(g.notes),'') is not null and nullif(trim(g.description),'') is not null
 group by g.id having count(*)>=2;
update public.part_alternate_groups g set status='unverified'
 where status='verified' and not exists(select from warehouse.alternate_reviews a where a.group_id=g.id);

create function warehouse.require_new_review() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_table_name='part_alternate_group_members' then
   if tg_op='INSERT' and current_user='postgres' and auth.uid() is null then return null; end if;
   update public.part_alternate_groups set status='unverified'
     where id in (old.group_id,new.group_id) and status='verified';
 elsif tg_table_name='part_identifiers' then
   update public.part_alternate_groups g set status='unverified'
    where g.organization_id=new.organization_id and g.status='verified'
      and exists(select from public.part_alternate_group_members where group_id=g.id and part_identifier_id=new.id);
 else
   update public.part_alternate_groups g set status='unverified'
    where g.organization_id=new.organization_id and g.status='verified'
      and exists(select from public.part_alternate_group_members where group_id=g.id and inventory_item_id=new.id);
 end if;
 return null;
end $$;
revoke all on function warehouse.require_new_review() from public,anon,authenticated;
create trigger recheck_group_members after insert or delete or update on public.part_alternate_group_members
 for each row execute function warehouse.require_new_review();
create trigger recheck_group_number after update of raw_value,manufacturer,identifier_type,inventory_item_id on public.part_identifiers
 for each row execute function warehouse.require_new_review();
create trigger recheck_group_sku after update of sku,external_id on public.inventory_items
 for each row when ((old.sku,old.external_id) is distinct from (new.sku,new.external_id)) execute function warehouse.require_new_review();

-- Allocate holds from the far end of the same bin order used by ordinary picks.
-- A held unit that still needs a label is excluded from free stock only once.
create function warehouse.bin_balances(org uuid)
returns table(part uuid,bin text,units bigint,held bigint,pending bigint,free bigint)
language sql stable security definer set search_path='' as $$
 with positions as (
   select l.item,p.bin,p.qty,l.label,coalesce(r.planned+r.spares,0) as committed,
     sum(p.qty) over (partition by l.id order by p.bin desc) running
    from warehouse.lots l join warehouse.positions p on p.lot=l.id
    left join warehouse.reservations r on r.lot=l.id
    where l.organization_id=org and l.item is not null
      and (public.can_access_inventory(org,auth.uid()) or (select auth.jwt()->>'role')='service_role')
 ), balances as (
   select *,greatest(0,least(qty, running-committed)) as unreserved from positions
 )
 select item,bin,sum(qty),sum(qty-unreserved)::bigint,
    sum(case when label='verified' then 0 else qty end),
    sum(case when label='verified' then unreserved else 0 end)::bigint
 from balances group by item,bin
$$;
revoke all on function warehouse.bin_balances(uuid) from public,anon;
-- rpc-authenticated-grant-allowed: bin_balances
-- rpc-allowlist: authenticatedPublicRpc
grant execute on function warehouse.bin_balances(uuid) to authenticated;
grant execute on function warehouse.bin_balances(uuid) to service_role;

create or replace function warehouse.pick_locations(org uuid)
returns table(part uuid,bins jsonb,placed bigint,reserved bigint,unverified bigint,blocked bigint)
language sql stable security definer set search_path='' as $$
 select part,jsonb_object_agg(bin,units),sum(units)::bigint,sum(held)::bigint,sum(pending)::bigint,
   sum(units-free)::bigint from warehouse.bin_balances(org) group by part
$$;

create or replace function warehouse.issue_plan(l warehouse.lots, request uuid, actor uuid) returns void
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
 for pos in select * from warehouse.positions where lot=l.id order by bin desc for update loop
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
    with live as materialized (
      select part,jsonb_object_agg(bin,units) bins,jsonb_object_agg(bin,free) pickable,sum(units) placed,sum(held) reserved,
         sum(pending) unverified,sum(units-free) blocked from warehouse.bin_balances($1) group by part
    ), members as materialized (
      select g.id, g.name,g.status,g.replaces_primary,m.is_primary,coalesce(m.inventory_item_id,p.inventory_item_id) part,
             array[p.raw_value,i.sku,i.external_id] || array(
               select linked.norm_value from public.part_identifiers linked
               where linked.organization_id=$1 and linked.inventory_item_id=i.id
             ) as numbers
      from public.part_alternate_groups g join public.part_alternate_group_members m on m.group_id=g.id
      left join public.part_identifiers p on p.id=m.part_identifier_id and p.organization_id=$1
      left join public.inventory_items i on i.id=coalesce(m.inventory_item_id,p.inventory_item_id) and i.organization_id=$1
      where g.organization_id=$1 and g.status<>'deprecated'
    ), cross_refs as materialized (
      select distinct a.part,public.inventory_number(mark) as number,b.name,b.status
      from members a join members b on a.id=b.id
      cross join lateral unnest(b.numbers) mark
      where a.part is not null and a.part is distinct from b.part and nullif(public.inventory_number(mark),'') is not null
        and (not a.replaces_primary or (b.is_primary and not a.is_primary))
    ), eligible as (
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
        and (not ($2 ? 'itemIds') or ($2->'itemIds') ? i.id::text)
        and (nullif($2->>'itemId','') is null or i.id=($2->>'itemId')::uuid)
        and (nullif($2->>'locationContains','') is null
          or ((b.placed is null or b.placed<i.quantity_on_hand) and location ilike '%%'||($2->>'locationContains')||'%%')
          or exists(select from jsonb_object_keys(b.bins) k where k ilike '%%'||($2->>'locationContains')||'%%'))
        and (nullif($2->>'location','') is null or ((b.placed is null or b.placed<i.quantity_on_hand) and location=$2->>'location') or b.bins ? ($2->>'location'))
        and (nullif($2->>'search','') is null or name ilike $5 or sku ilike $5 or external_id ilike $5 or ((b.placed is null or b.placed<i.quantity_on_hand) and location ilike $5)
          or exists(select from jsonb_object_keys(b.bins) k where k ilike $5 or public.inventory_number(k) like '%%'||public.inventory_number($2->>'search')||'%%')
          or public.inventory_number(sku) like '%%'||public.inventory_number($2->>'search')||'%%'
          or public.inventory_number(external_id) like '%%'||public.inventory_number($2->>'search')||'%%'
          or (public.inventory_number($2->>'search')<>'' and i.id in (select part from cross_refs where number like '%%'||public.inventory_number($2->>'search')||'%%'))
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
        'pickableBins',coalesce(b.pickable,'{}'),
        'crossReferences',coalesce((select jsonb_agg(jsonb_build_object('number',r.number,'group',r.name,'verified',r.status='verified'))
          from cross_refs r where r.part=i.id),'[]'),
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
