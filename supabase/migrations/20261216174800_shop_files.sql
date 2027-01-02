-- A page is read under a fresh owner check. Only explicit business columns
-- leave the database, even if new secrets or integration fields are added.
create function shop_floor.export_shop_page(p_org uuid,p_section text,p_after jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  batch jsonb;
begin
  if not exists (select 1 from public.organization_members
    where user_id = auth.uid() and organization_id = p_org and role = 'owner' and status = 'active')
  then raise exception 'Active owner required'; end if;

  case p_section
    when 'organizations' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.created_at, t.updated_at, t.inventory_default_location_name,
               t.inventory_default_location_address, t.inventory_default_location_city,
               t.inventory_default_location_state, t.inventory_default_location_country,
               t.note_author_edit_window_hours
        from public.organizations t
        where t.id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'customers' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.status, t.created_at, t.email, t.phone, t.billing_address, t.shipping_address,
               t.account_owner_id, t.updated_at, t.notes, t.is_tax_exempt
        from public.customers t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'customer_sites' then
      select jsonb_agg(r) into batch from (
        select t.id, t.customer_id, t.name, t.address, t.created_at
        from public.customer_sites t
        where exists (select 1 from public.customers a where a.id=t.customer_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'customer_contacts' then
      select jsonb_agg(r) into batch from (
        select t.customer_id, t.user_id, t.role, t.created_at
        from public.customer_contacts t
        where exists (select 1 from public.customers a where a.id=t.customer_id and a.organization_id=p_org)
          and (p_after is null or (t.customer_id,t.user_id) > ((p_after->>'customer_id')::uuid,(p_after->>'user_id')::uuid))
        order by t.customer_id,t.user_id limit 250
      ) r;
    when 'external_customer_contacts' then
      select jsonb_agg(r) into batch from (
        select t.id, t.customer_id, t.name, t.email, t.phone, t.role, t.notes, t.created_at,
               t.updated_at
        from public.external_customer_contacts t
        where exists (select 1 from public.customers a where a.id=t.customer_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'teams' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.description, t.team_lead_id, t.customer_id, t.location_address, t.location_city,
               t.location_state, t.location_country, t.created_at, t.updated_at
        from public.teams t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'team_members' then
      select jsonb_agg(r) into batch from (
        select t.id, t.team_id, t.user_id, t.role, t.joined_date
        from public.team_members t
        where exists (select 1 from public.teams a where a.id=t.team_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'equipment' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.manufacturer, t.model, t.serial_number, t.status, t.location,
               t.installation_date, t.warranty_expiration, t.last_maintenance, t.notes, t.custom_attributes,
               t.created_at, t.updated_at, t.team_id, t.working_hours, t.default_pm_template_id, t.customer_id,
               t.last_maintenance_work_order_id, t.assigned_location_street, t.assigned_location_city,
               t.assigned_location_state, t.assigned_location_country, t.use_team_location
        from public.equipment t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'equipment_notes' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.content, t.author_id, t.hours_worked, t.machine_hours, t.created_at,
               t.updated_at
        from public.equipment_notes t
        where t.organization_id=p_org
          and t.is_private is false
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'equipment_status_history' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.old_status, t.new_status, t.changed_at,
               t.changed_by
        from public.equipment_status_history t
        where exists (select 1 from public.equipment a where a.id=t.equipment_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'equipment_working_hours_history' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.old_hours, t.new_hours, t.hours_added, t.updated_by, t.update_source,
               t.work_order_id, t.notes, t.created_at
        from public.equipment_working_hours_history t
        where exists (select 1 from public.equipment a where a.id=t.equipment_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'work_orders' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.title, t.description, t.priority, t.status, t.assignee_id, t.created_by,
               t.created_date, t.due_date, t.estimated_hours, t.completed_date, t.updated_at,
               t.acceptance_date, t.has_pm, t.pm_required, t.is_historical, t.historical_start_date,
               t.historical_notes, t.equipment_working_hours_at_creation, t.invoice_status, t.invoice_sent_at,
               t.invoice_paid_at, t.invoice_balance_cents, t.invoice_due_date,
               t.due_date_has_time
        from public.work_orders t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'work_order_equipment' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.equipment_id, t.is_primary, t.created_at
        from public.work_order_equipment t
        where exists (select 1 from public.work_orders a where a.id=t.work_order_id and a.organization_id=p_org)
          and exists (select 1 from public.equipment a where a.id=t.equipment_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'work_order_notes' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.author_id, t.content, t.hours_worked, t.machine_hours, t.created_at,
               t.updated_at
        from public.work_order_notes t
        where exists (select 1 from public.work_orders a where a.id=t.work_order_id and a.organization_id=p_org)
          and t.is_private is false
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'work_order_status_history' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.old_status, t.new_status, t.changed_by, t.changed_at, t.reason,
               t.created_at
        from public.work_order_status_history t
        where exists (select 1 from public.work_orders a where a.id=t.work_order_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'work_order_costs' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.description, t.quantity, t.unit_price_cents, t.total_price_cents,
               t.created_by, t.created_at, t.updated_at, t.inventory_item_id,
               t.original_quantity
        from public.work_order_costs t
        where exists (select 1 from public.work_orders a where a.id=t.work_order_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'work_order_invoice_details' then
      select jsonb_agg(r) into batch from (
        select t.work_order_id, t.invoice_date, t.due_date, t.service_dates, t.created_at,
               t.updated_at
        from public.work_order_invoice_details t
        where t.organization_id=p_org
          and (p_after is null or (t.work_order_id) > ((p_after->>'work_order_id')::uuid))
        order by t.work_order_id limit 250
      ) r;
    when 'inventory_items' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.description, t.sku, t.external_id, t.quantity_on_hand, t.low_stock_threshold,
               t.location, t.created_by, t.default_unit_cost, t.created_at, t.updated_at, t.location_address,
               t.location_city, t.location_state, t.location_country
        from public.inventory_items t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'inventory_transactions' then
      select jsonb_agg(r) into batch from (
        select t.id, t.inventory_item_id, t.user_id, t.previous_quantity, t.new_quantity, t.change_amount,
               t.transaction_type, t.work_order_id, t.notes, t.created_at
        from public.inventory_transactions t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'equipment_part_compatibility' then
      select jsonb_agg(r) into batch from (
        select t.equipment_id, t.inventory_item_id
        from public.equipment_part_compatibility t
        where exists (select 1 from public.equipment a where a.id=t.equipment_id and a.organization_id=p_org)
          and exists (select 1 from public.inventory_items a where a.id=t.inventory_item_id and a.organization_id=p_org)
          and (p_after is null or (t.equipment_id,t.inventory_item_id) > ((p_after->>'equipment_id')::uuid,(p_after->>'inventory_item_id')::uuid))
        order by t.equipment_id,t.inventory_item_id limit 250
      ) r;
    when 'part_identifiers' then
      select jsonb_agg(r) into batch from (
        select t.id, t.identifier_type, t.raw_value, t.inventory_item_id, t.manufacturer, t.notes,
               t.created_by, t.created_at
        from public.part_identifiers t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'part_compatibility_rules' then
      select jsonb_agg(r) into batch from (
        select t.id, t.inventory_item_id, t.manufacturer, t.model, t.match_type, t.model_pattern_raw, t.status,
               t.notes, t.created_by, t.verified_by, t.verified_at, t.updated_at
        from public.part_compatibility_rules t
        where exists (select 1 from public.inventory_items a where a.id=t.inventory_item_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'part_alternate_groups' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.description, t.status, t.notes, t.created_by, t.verified_by, t.verified_at,
               t.created_at, t.updated_at
        from public.part_alternate_groups t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'part_alternate_group_members' then
      select jsonb_agg(r) into batch from (
        select t.id, t.group_id, t.part_identifier_id, t.inventory_item_id, t.is_primary, t.notes,
               t.created_at
        from public.part_alternate_group_members t
        where exists (select 1 from public.part_alternate_groups a where a.id=t.group_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'preventative_maintenance' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.equipment_id, t.created_by, t.created_at, t.updated_at, t.completed_at,
               t.completed_by, t.status, t.checklist_data, t.notes, t.is_historical,
               t.historical_completion_date, t.historical_notes, t.template_id,
               t.equipment_working_hours_at_completion
        from public.preventative_maintenance t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'pm_checklist_templates' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.description, t.template_data, t.created_by, t.updated_by, t.created_at,
               t.updated_at, t.interval_value, t.interval_type
        from public.pm_checklist_templates t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'pm_interval_policies' then
      select jsonb_agg(r) into batch from (
        select t.id, t.scope_type, t.equipment_id, t.team_id, t.pm_template_id, t.policy_slot, t.schedule_mode,
               t.interval_value, t.interval_type, t.created_by, t.updated_by, t.created_at,
               t.updated_at
        from public.pm_interval_policies t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'pm_status_history' then
      select jsonb_agg(r) into batch from (
        select t.id, t.pm_id, t.old_status, t.new_status, t.changed_by, t.changed_at, t.reason,
               t.created_at
        from public.pm_status_history t
        where exists (select 1 from public.preventative_maintenance a where a.id=t.pm_id and a.organization_id=p_org)
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'pm_template_compatibility_rules' then
      select jsonb_agg(r) into batch from (
        select t.id, t.pm_template_id, t.manufacturer, t.model, t.created_at
        from public.pm_template_compatibility_rules t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'pm_settings' then
      select jsonb_agg(r) into batch from (
        select t.equipment_id, t.template_id, t.configured_by, t.configured_at, t.paused, t.baseline_date,
               t.baseline_hours, t.baseline_pm_id, t.extra_type, t.extra_value
        from shop_floor.pm_settings t
        where t.organization_id=p_org
          and (p_after is null or (t.equipment_id) > ((p_after->>'equipment_id')::uuid))
        order by t.equipment_id limit 250
      ) r;
    when 'pm_drafts' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.template_id, t.cycle, t.created_at, t.title, t.description,
               t.work_order_id
        from shop_floor.pm_drafts t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'estimates' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.revision, t.shop, t.scope, t.lines, t.total, t.issued_by, t.issued_at,
               t.expires_at, t.state, t.signer, t.decided_at, t.withdrawn_by
        from repair_desk.estimates t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'cores' then
      select jsonb_agg(r) into batch from (
        select t.id, t.work_order_id, t.part, t.vendor, t.cents, t.due, t.stage, t.changed_at,
               t.changed_by
        from repair_desk.cores t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'pricing' then
      select jsonb_agg(r) into batch from (
        select t.organization_id, t.tiers, t.changed_by
        from repair_desk.pricing t
        where t.organization_id=p_org
          and (p_after is null or (t.organization_id) > ((p_after->>'organization_id')::uuid))
        order by t.organization_id limit 250
      ) r;
    when 'custody' then
      select jsonb_agg(r) into batch from (
        select t.equipment_id, t.tracked_since, t.start_hours, t.scheduled_at, t.released_at, t.chapter,
               t.abandoned_at
        from service_passport.custody t
        where t.organization_id=p_org
          and (p_after is null or (t.equipment_id) > ((p_after->>'equipment_id')::uuid))
        order by t.equipment_id limit 250
      ) r;
    when 'operator_checklist_templates' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.description, t.template_data, t.is_active, t.created_by, t.updated_by,
               t.created_at, t.updated_at
        from public.operator_checklist_templates t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'equipment_operator_checkin_settings' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.template_id, t.enabled, t.created_at,
               t.updated_at
        from public.equipment_operator_checkin_settings t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'operator_checkin_submissions' then
      select jsonb_agg(r) into batch from (
        select t.id, t.equipment_id, t.template_id, t.settings_id, t.submitted_at, t.template_snapshot,
               t.operator_field_values, t.client_field_values, t.equipment_field_values, t.checklist_answers,
               t.is_complete, t.required_item_count, t.answered_required_count,
               t.created_at
        from public.operator_checkin_submissions t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'quick_forms' then
      select jsonb_agg(r) into batch from (
        select t.id, t.name, t.description, t.form_data, t.is_active, t.created_by, t.updated_by, t.created_at,
               t.updated_at
        from public.quick_forms t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    when 'quick_form_submissions' then
      select jsonb_agg(r) into batch from (
        select t.id, t.quick_form_id, t.submitted_at, t.form_snapshot, t.field_values,
               t.created_at
        from public.quick_form_submissions t
        where t.organization_id=p_org
          and (p_after is null or (t.id) > ((p_after->>'id')::uuid))
        order by t.id limit 250
      ) r;
    else raise exception 'Unknown shop section';
  end case;
  return coalesce(batch, '[]'::jsonb);
end $$;

create function public.export_shop_page(p_org uuid,p_section text,p_after jsonb default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select shop_floor.export_shop_page(p_org,p_section,p_after)
$$;


-- Keep each file atomic. The lock also covers two tabs submitting the same
-- import together. Opening stock needs the protected transaction ledger.
create function shop_floor.import_shop_rows(p_org uuid,p_kind text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  label text;
  mail text;
  code text;
  external_code text;
  qty integer;
  threshold integer;
  cost numeric;
  part uuid;
  inserted integer := 0;
begin
  if public.is_org_admin(auth.uid(),p_org) is not true then raise exception 'Shop administrator required'; end if;
  if p_kind is null or p_kind not in ('customers','parts') or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_array_length(p_rows) not between 1 and 500 or pg_column_size(p_rows)>4000000
  then raise exception 'Invalid import'; end if;
  if (p_kind='parts' and public.can_manage_inventory(p_org) is not true)
    or (p_kind='customers' and public.is_org_operational_admin(auth.uid(),p_org) is not true)
  then raise exception 'Import unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('import:'||p_org::text||p_kind,0));
  for item in select value from jsonb_array_elements(p_rows) loop
    label := nullif(btrim(item->>'name'),'');
    if label is null or jsonb_typeof(item->'name') <> 'string' or length(label)>200 or exists (
      select from jsonb_each(item) f where jsonb_typeof(f.value) not in ('null','number','string') or length(f.value#>>'{}')>4000
    ) then raise exception 'Invalid import row'; end if;
    if p_kind='customers' then
      mail := nullif(lower(btrim(item->>'email')),'');
      if mail is not null and (length(mail)>254 or mail !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
        then raise exception 'Invalid email'; end if;
      if exists (select from public.customers c where c.organization_id=p_org
        and (lower(btrim(c.name))=lower(label) or lower(btrim(c.email))=mail))
      then continue; end if;
      insert into public.customers (organization_id,name,email,phone,notes)
        values (p_org,label,mail,nullif(btrim(item->>'phone'),''),nullif(btrim(item->>'notes'),''));
    else
      code := nullif(btrim(item->>'sku'),'');
      external_code := nullif(btrim(item->>'external_id'),'');
      qty := coalesce((item->>'quantity_on_hand')::integer,0);
      threshold := coalesce((item->>'low_stock_threshold')::integer,5);
      cost := (item->>'default_unit_cost')::numeric;
      if qty<0 or threshold<0 or cost<0 or cost>=100000000 or cost<>round(cost,2)
        then raise exception 'Invalid stock or cost'; end if;
      if exists (select from public.inventory_items i where i.organization_id=p_org and (
          lower(btrim(i.sku))=lower(code) or lower(btrim(i.external_id))=lower(external_code)
          or (code is null and external_code is null and lower(btrim(i.name))=lower(label))))
      then continue; end if;
      insert into public.inventory_items
        (organization_id,name,description,sku,external_id,location,quantity_on_hand,low_stock_threshold,default_unit_cost,created_by)
        values (p_org,label,nullif(btrim(item->>'description'),''),code,external_code,
                nullif(btrim(item->>'location'),''),qty,threshold,cost,auth.uid()) returning id into part;
      if qty>0 then
        insert into public.inventory_transactions
          (organization_id,inventory_item_id,user_id,previous_quantity,new_quantity,change_amount,transaction_type,notes)
          values (p_org,part,auth.uid(),0,qty,qty,'initial','Initial stock from CSV');
      end if;
    end if;
    inserted := inserted+1;
  end loop;
  return jsonb_build_object('inserted',inserted,'skipped',jsonb_array_length(p_rows)-inserted);
end $$;

-- The printable version deliberately has no customers, prices, photos, notes
-- or work descriptions. Item labels are present only on a specific ticket.
create function shop_floor.service_file(p_org uuid,p_equipment uuid,p_ticket uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  machine jsonb;
  jobs jsonb;
begin
  if public.is_org_admin(auth.uid(),p_org) is not true then raise exception 'Shop administrator required'; end if;
  select jsonb_build_object('make',e.manufacturer,'model',e.model,'ending',right(e.serial_number,4),'shop',o.name)
    into machine from public.equipment e join public.organizations o on o.id=e.organization_id
    where e.id=p_equipment and e.organization_id=p_org;
  if machine is null then raise exception 'Machine unavailable'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'reference',right(w.id::text,8),'date',w.completed_date,
    'opened',coalesce(w.historical_start_date,w.created_date),'priority',w.priority,
    'labor',case when p_ticket is not null then (
      select sum(c.quantity) from public.work_order_costs c
      where c.work_order_id=w.id and c.inventory_item_id is null and btrim(c.description) ~* '^labor([[:space:]]|-|$)'
    ) end,
    'pm',w.has_pm,'inspected',pm.id is not null,'checkedAt',pm.completed_at,
    'hours',coalesce(pm.equipment_working_hours_at_completion,
                     case when w.equipment_id=p_equipment then w.equipment_working_hours_at_creation end),
    'checklist',case when p_ticket is not null and pm.id is not null then (
      select coalesce(jsonb_agg(jsonb_build_object('title',c->>'title','section',c->>'section','condition',c->>'condition')
                        order by pos),'[]'::jsonb)
      from jsonb_array_elements(case jsonb_typeof(pm.checklist_data)
        when 'array' then pm.checklist_data
        when 'string' then (pm.checklist_data#>>'{}')::jsonb else '[]'::jsonb end)
        with ordinality as checklist(c,pos)
    ) end,
    'shared',multi.shared,
    'parts',case when not multi.shared then (
      select jsonb_agg(jsonb_build_object('sku',i.sku,'quantity',c.quantity) order by i.sku,c.id)
        from public.work_order_costs c join public.inventory_items i on i.id=c.inventory_item_id
        where c.work_order_id=w.id and i.organization_id=p_org and nullif(btrim(i.sku),'') is not null
    ) end
  ) order by w.completed_date desc nulls last,w.id),'[]'::jsonb) into jobs
  from public.work_orders w
  left join lateral (
    select p.id,p.completed_at,p.equipment_working_hours_at_completion,p.checklist_data
      from public.preventative_maintenance p
      where p.organization_id=p_org and p.work_order_id=w.id and p.equipment_id=p_equipment and p.status='completed'
      order by p.completed_at desc nulls last,p.id limit 1
  ) pm on true
  cross join lateral (
    select w.equipment_id is distinct from p_equipment or exists (
      select from public.work_order_equipment x where x.work_order_id=w.id and x.equipment_id<>p_equipment
    ) as shared
  ) multi
  where w.organization_id=p_org and w.status='completed' and (p_ticket is null or w.id=p_ticket)
    and (w.equipment_id=p_equipment or exists (
      select from public.work_order_equipment x where x.work_order_id=w.id and x.equipment_id=p_equipment
    ));
  if p_ticket is not null and jsonb_array_length(jobs)<>1 then raise exception 'Completed order unavailable'; end if;
  return machine || jsonb_build_object('jobs',jobs);
end $$;

create function public.import_shop_rows(p_org uuid,p_kind text,p_rows jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select shop_floor.import_shop_rows(p_org,p_kind,p_rows)
$$;
create function public.service_file(p_org uuid,p_equipment uuid,p_ticket uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select shop_floor.service_file(p_org,p_equipment,p_ticket)
$$;

-- rpc-authenticated-grant-allowed: import_shop_rows
-- rpc-authenticated-grant-allowed: service_file
-- rpc-authenticated-grant-allowed: export_shop_page
revoke execute on function shop_floor.export_shop_page(uuid,text,jsonb),
  shop_floor.import_shop_rows(uuid,text,jsonb),shop_floor.service_file(uuid,uuid,uuid),
  public.export_shop_page(uuid,text,jsonb),public.import_shop_rows(uuid,text,jsonb),
  public.service_file(uuid,uuid,uuid) from public,anon,authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION shop_floor.import_shop_rows(uuid,text,jsonb) TO authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION shop_floor.service_file(uuid,uuid,uuid) TO authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION shop_floor.export_shop_page(uuid,text,jsonb) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.export_shop_page(uuid,text,jsonb) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.import_shop_rows(uuid,text,jsonb) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.service_file(uuid,uuid,uuid) TO authenticated;
