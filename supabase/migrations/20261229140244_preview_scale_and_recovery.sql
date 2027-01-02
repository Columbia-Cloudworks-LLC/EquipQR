-- Preserve old rows and enforce these limits on future edits. Validate
-- immediately in clean shops. Existing outliers require an explicit review.
alter table public.work_orders add constraint work_order_title_length check (char_length(title) between 1 and 100) not valid;
alter table public.inventory_items add constraint inventory_name_length check (char_length(name) between 1 and 255) not valid;
alter table public.work_order_images add constraint work_order_images_work_order_id_fkey
  foreign key(work_order_id) references public.work_orders(id) on delete cascade not valid;
do $$ begin
  if not exists(select from public.work_orders where char_length(title) not between 1 and 100) then
    alter table public.work_orders validate constraint work_order_title_length;
  end if;
  if not exists(select from public.inventory_items where char_length(name) not between 1 and 255) then
    alter table public.inventory_items validate constraint inventory_name_length;
  end if;
  if not exists(select from public.work_order_images i where not exists(select from public.work_orders w where w.id=i.work_order_id)) then
    alter table public.work_order_images validate constraint work_order_images_work_order_id_fkey;
  end if;
end $$;

create function public.equipment_delete_impact(p_equipment uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with jobs as materialized (select id from public.work_orders where equipment_id=p_equipment)
  select jsonb_build_object(
    'workOrders',(select count(*) from jobs),
    'pmCount',(select count(*) from public.preventative_maintenance join jobs on work_order_id=jobs.id),
    'workOrderImages',(select count(*) from public.work_order_images join jobs on work_order_id=jobs.id),
    'equipmentNoteImages',(select count(*) from public.equipment_note_images i
      join public.equipment_notes n on n.id=i.equipment_note_id where n.equipment_id=p_equipment))
  from public.equipment where id=p_equipment
$$;
create function public.create_team_with_manager(p_team jsonb)
returns public.teams language plpgsql security invoker set search_path='' as $$
declare t public.teams:=jsonb_populate_record(null::public.teams,p_team); saved public.teams;
begin
  if maintenance.previous(t.organization_id,'team',t.id,p_team) is not null then
    select * into strict saved from public.teams where id=t.id and organization_id=t.organization_id;
    return saved;
  end if;
  insert into public.teams(id,organization_id,name,description,customer_id,team_lead_id,location_address,location_city,
      location_state,location_country,location_lat,location_lng,image_url,override_equipment_location)
    values(t.id,t.organization_id,t.name,t.description,t.customer_id,t.team_lead_id,t.location_address,t.location_city,
      t.location_state,t.location_country,t.location_lat,t.location_lng,t.image_url,coalesce(t.override_equipment_location,false))
    returning * into saved;
  insert into public.team_members(team_id,user_id,role) values(saved.id,auth.uid(),'manager');
  insert into maintenance.completed_operations values(auth.uid(),t.organization_id,'team',t.id,md5(p_team::text),saved.id);
  return saved;
end $$;

create index on public.inventory_items(organization_id,name,id);
create index on public.inventory_items(organization_id,name,id) where quantity_on_hand<=low_stock_threshold;
create index on public.inventory_transactions(organization_id,created_at desc,inventory_item_id);
create index on public.equipment_working_hours_history(equipment_id,created_at desc,id);
create index on public.work_orders(organization_id,created_date desc,id);
create index on public.work_orders(invoice_last_attempt_at asc nulls first,id)
  where quickbooks_invoice_id is not null and quickbooks_realm_id is not null
    and (invoice_status is null or invoice_status in ('draft','sent','viewed','partially_paid','overdue'));
CREATE INDEX ON public.equipment_operator_checkin_settings (token_rotated_by);
CREATE INDEX ON public.member_removal_audit (organization_id);
CREATE INDEX ON public.operator_checkin_submissions (settings_id);
CREATE INDEX ON public.operator_checklist_templates (created_by);
CREATE INDEX ON public.operator_checklist_templates (updated_by);
CREATE INDEX ON public.parts_consumers (assigned_by);
CREATE INDEX ON public.pm_interval_policies (created_by);
CREATE INDEX ON public.pm_interval_policies (pm_template_id);
CREATE INDEX ON public.pm_interval_policies (updated_by);
CREATE INDEX ON public.quick_forms (created_by);
CREATE INDEX ON public.quick_forms (token_rotated_by);
CREATE INDEX ON public.quick_forms (updated_by);
CREATE INDEX ON repair_desk.invoice_amount_checks (organization_id);
CREATE INDEX ON service_passport.custody (organization_id);
CREATE INDEX ON service_passport.requests (equipment_id);
CREATE INDEX ON service_passport.verifications (equipment_id);
CREATE INDEX ON public.support_access_events (organization_id);
CREATE INDEX ON public.work_order_notes (last_modified_by);
CREATE INDEX ON public.notifications (organization_id,user_id,read,created_at DESC) WHERE is_global=false;
CREATE INDEX ON public.notifications (user_id,read,created_at DESC) WHERE is_global=true;

create function public.part_activity(p_org uuid,p_since timestamptz,p_after uuid default null)
returns table(item uuid,changed timestamptz,memberships bigint)
language sql stable security invoker set search_path='' as $$
  with recent as (
    select inventory_item_id id,max(created_at) as last_change from public.inventory_transactions
    where organization_id=p_org and created_at>=p_since and (p_after is null or inventory_item_id>p_after)
    group by inventory_item_id
  ), groups as (
    select m.inventory_item_id id,count(*) as links from public.part_alternate_group_members m
    join public.part_alternate_groups g on g.id=m.group_id
    where g.organization_id=p_org and m.inventory_item_id is not null and (p_after is null or m.inventory_item_id>p_after)
    group by m.inventory_item_id
  )
  select id,last_change,coalesce(links,0) from recent full join groups using(id) order by id limit 500
$$;
-- Return one window. The counts cover all matching rows, including rows
-- beyond this window. Only the requested items need their editing fields.
create function public.inventory_window(p_org uuid,p_filters jsonb,p_skip integer,p_take integer)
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
        and (not coalesce(($2->>'lowStockOnly')::boolean,false) or quantity_on_hand<=low_stock_threshold)
        and (nullif($2->>'location','') is null or location=$2->>'location')
        and (nullif($2->>'search','') is null or name ilike $5 or sku ilike $5 or external_id ilike $5)
    ), categories as materialized (
      select *,missing_location or missing_cost or missing_sku as missing_data,
        case status when 0 then 4 when 1 then 3 when 2 then 2 when 3 then case when qty<=threshold*1.5 then 1 else 0 end end reorder_priority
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
      'counts',(select jsonb_build_object('negative-stock',count(*) filter(where status=0),
        'out-of-stock',count(*) filter(where status=1),'low-stock',count(*) filter(where status=2),
        'has-alternates',count(*) filter(where alternate_groups>0),'recently-adjusted',count(last_adjusted_at),
        'reorder-needed',count(*) filter(where reorder_priority>=2),'missing-data',count(*) filter(where missing_data)) from categories),
      'rows',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object(
        'isLowStock',i.quantity_on_hand<=i.low_stock_threshold,'groups',p.alternate_groups,'adjusted',p.last_adjusted_at)
        order by p.%1$I %2$s,p.name %2$s,p.id %2$s),'[]'::jsonb) from page p join public.inventory_items i on i.id=p.id))
  $query$,sort_key,direction) into result using p_org,p_filters,least(500,greatest(1,p_take)),greatest(0,p_skip),
    '%'||btrim(p_filters->>'search')||'%',coalesce(p_filters->'quick','[]'::jsonb),p_filters->>'afterName',(p_filters->>'afterId')::uuid;
  return result;
end $$;

revoke all on function public.create_team_with_manager(jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: create_team_with_manager
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.create_team_with_manager(jsonb) TO authenticated;

revoke all on function public.equipment_delete_impact(uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: equipment_delete_impact
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.equipment_delete_impact(uuid) TO authenticated;

revoke all on function public.part_activity(uuid,timestamptz,uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: part_activity
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.part_activity(uuid,timestamptz,uuid) TO authenticated;

revoke all on function public.inventory_window(uuid,jsonb,integer,integer) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: inventory_window
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.inventory_window(uuid,jsonb,integer,integer) TO authenticated;
