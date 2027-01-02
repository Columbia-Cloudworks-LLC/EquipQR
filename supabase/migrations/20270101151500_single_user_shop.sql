-- Keep existing roles, function signatures and execute grants. A shop can
-- record service without creating a user, and plan a job without a site visit.
CREATE OR REPLACE FUNCTION "public"."create_historical_work_order_with_pm"("p_organization_id" "uuid", "p_equipment_id" "uuid", "p_title" "text", "p_description" "text", "p_priority" "public"."work_order_priority", "p_status" "public"."work_order_status", "p_historical_start_date" timestamp with time zone, "p_historical_notes" "text" DEFAULT NULL::"text", "p_assignee_id" "uuid" DEFAULT NULL::"uuid", "p_due_date" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_completed_date" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_has_pm" boolean DEFAULT false, "p_pm_status" "text" DEFAULT 'pending'::"text", "p_pm_completion_date" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_pm_notes" "text" DEFAULT NULL::"text", "p_pm_checklist_data" "jsonb" DEFAULT '[]'::"jsonb", "p_timeline_events" "jsonb" DEFAULT NULL::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  work_order_id uuid;
  pm_id uuid;
  result jsonb;
  default_checklist jsonb;
  v_timeline_events jsonb;
  v_replace_result jsonb;
  v_performer text;
BEGIN
  IF NOT public.is_org_operational_admin(auth.uid(), p_organization_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Permission denied');
  END IF;

  v_timeline_events := COALESCE(
    p_timeline_events,
    public.synthesize_historical_timeline_events(
      p_historical_start_date,
      p_completed_date,
      p_status,
      p_assignee_id
    )
  );

  -- A single service record can name a person without giving them an account.
  -- Never fabricate the intermediate assignment or credit the recording user.
  IF v_timeline_events->0 ? 'reported_performer' THEN
    v_performer := btrim(v_timeline_events->0->>'reported_performer');
    IF jsonb_typeof(v_timeline_events->0->'reported_performer') IS DISTINCT FROM 'string'
       OR length(v_performer) NOT BETWEEN 1 AND 100 OR v_performer ~ '[[:cntrl:]]'
       OR jsonb_array_length(v_timeline_events) <> 1
       OR v_timeline_events->0->>'new_status' IS DISTINCT FROM 'completed'
       OR v_timeline_events->0->>'old_status' IS NOT NULL
       OR v_timeline_events->0->>'assignee_id' IS NOT NULL
       OR p_status IS DISTINCT FROM 'completed' OR p_assignee_id IS NOT NULL
       OR p_completed_date IS NULL OR NOT isfinite(p_completed_date)
       OR p_historical_start_date IS DISTINCT FROM p_completed_date
       OR (p_has_pm AND (p_pm_status IS DISTINCT FROM 'completed'
           OR p_pm_completion_date IS DISTINCT FROM p_completed_date
           OR coalesce(jsonb_array_length(p_pm_checklist_data), 0) = 0)) THEN
      RETURN jsonb_build_object('success', false, 'error', 'Invalid reported service record');
    END IF;
    PERFORM 1 FROM public.equipment e
     WHERE e.id = p_equipment_id AND e.organization_id = p_organization_id
       AND service_passport.is_live_equipment(e.id) FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', 'Equipment unavailable');
    END IF;
  END IF;

  INSERT INTO public.work_orders (
    organization_id,
    equipment_id,
    title,
    description,
    priority,
    status,
    assignee_id,
    due_date,
    completed_date,
    has_pm,
    is_historical,
    historical_start_date,
    historical_notes,
    created_by_admin,
    created_by,
    created_date
  ) VALUES (
    p_organization_id,
    p_equipment_id,
    p_title,
    p_description,
    p_priority,
    p_status,
    p_assignee_id,
    p_due_date,
    p_completed_date,
    p_has_pm,
    true,
    p_historical_start_date,
    p_historical_notes,
    auth.uid(),
    auth.uid(),
    p_historical_start_date
  ) RETURNING id INTO work_order_id;

  IF p_has_pm THEN
    IF p_pm_checklist_data IS NULL OR jsonb_array_length(p_pm_checklist_data) = 0 THEN
      default_checklist := '[
        {"id": "visual_001", "title": "Mast and Forks", "description": "Check mast for damage, cracks, or bent components. Inspect forks for cracks, bends, or excessive wear.", "condition": "good", "required": true, "section": "Visual Inspection", "completed": false},
        {"id": "visual_002", "title": "Hydraulic System", "description": "Check for hydraulic fluid leaks around cylinders, hoses, and fittings.", "condition": "good", "required": true, "section": "Visual Inspection", "completed": false},
        {"id": "visual_003", "title": "Tires and Wheels", "description": "Inspect tires for wear, cuts, or embedded objects. Check wheel bolts for tightness.", "condition": "good", "required": true, "section": "Visual Inspection", "completed": false},
        {"id": "visual_004", "title": "Overhead Guard", "description": "Check overhead guard for damage, cracks, or loose bolts.", "condition": "good", "required": true, "section": "Visual Inspection", "completed": false},
        {"id": "visual_005", "title": "Load Backrest", "description": "Inspect load backrest for damage and proper attachment.", "condition": "good", "required": true, "section": "Visual Inspection", "completed": false},
        {"id": "engine_001", "title": "Engine Oil Level", "description": "Check engine oil level and top off if necessary. Look for leaks.", "condition": "good", "required": true, "section": "Engine Compartment", "completed": false},
        {"id": "engine_002", "title": "Coolant Level", "description": "Check radiator coolant level and condition. Look for leaks.", "condition": "good", "required": true, "section": "Engine Compartment", "completed": false},
        {"id": "engine_003", "title": "Air Filter", "description": "Inspect air filter for dirt and debris. Replace if necessary.", "condition": "good", "required": true, "section": "Engine Compartment", "completed": false},
        {"id": "engine_004", "title": "Belt Condition", "description": "Check drive belts for proper tension, cracks, or fraying.", "condition": "good", "required": true, "section": "Engine Compartment", "completed": false},
        {"id": "engine_005", "title": "Battery", "description": "Check battery terminals for corrosion and ensure secure connections.", "condition": "good", "required": true, "section": "Engine Compartment", "completed": false},
        {"id": "electrical_001", "title": "Warning Lights", "description": "Test all warning lights and indicators on the dashboard.", "condition": "good", "required": true, "section": "Electrical Inspection", "completed": false},
        {"id": "electrical_002", "title": "Horn", "description": "Test horn operation for proper sound and function.", "condition": "good", "required": true, "section": "Electrical Inspection", "completed": false},
        {"id": "electrical_003", "title": "Work Lights", "description": "Test all work lights for proper operation.", "condition": "good", "required": true, "section": "Electrical Inspection", "completed": false},
        {"id": "operational_001", "title": "Steering", "description": "Test steering for smooth operation and proper response.", "condition": "good", "required": true, "section": "Operational Check", "completed": false},
        {"id": "operational_002", "title": "Brakes", "description": "Test service and parking brake operation.", "condition": "good", "required": true, "section": "Operational Check", "completed": false},
        {"id": "operational_003", "title": "Hydraulic Functions", "description": "Test lift, lower, tilt, and side shift functions for smooth operation.", "condition": "good", "required": true, "section": "Operational Check", "completed": false},
        {"id": "operational_004", "title": "Transmission", "description": "Test forward and reverse operation for smooth engagement.", "condition": "good", "required": true, "section": "Operational Check", "completed": false},
        {"id": "safety_001", "title": "Seat Belt", "description": "Check seat belt for proper operation and condition.", "condition": "good", "required": true, "section": "Safety Features", "completed": false},
        {"id": "safety_002", "title": "Dead Man Switch", "description": "Test operator presence system and dead man switch.", "condition": "good", "required": true, "section": "Safety Features", "completed": false},
        {"id": "safety_003", "title": "Load Capacity Plate", "description": "Verify load capacity plate is visible and legible.", "condition": "good", "required": true, "section": "Safety Features", "completed": false}
      ]'::jsonb;
    ELSE
      default_checklist := p_pm_checklist_data;
    END IF;

    INSERT INTO public.preventative_maintenance (
      work_order_id,
      equipment_id,
      organization_id,
      status,
      completed_at,
      completed_by,
      notes,
      checklist_data,
      is_historical,
      historical_completion_date,
      historical_notes,
      created_by
    ) VALUES (
      work_order_id,
      p_equipment_id,
      p_organization_id,
      p_pm_status,
      CASE WHEN p_pm_status = 'completed' THEN COALESCE(p_pm_completion_date, p_completed_date) ELSE NULL END,
      CASE WHEN p_pm_status = 'completed' AND v_performer IS NULL THEN auth.uid() ELSE NULL END,
      p_pm_notes,
      default_checklist,
      true,
      p_pm_completion_date,
      CONCAT('Historical PM - ', p_pm_notes),
      auth.uid()
    ) RETURNING id INTO pm_id;
  END IF;

  IF v_performer IS NOT NULL THEN
    INSERT INTO public.work_order_status_history (
      work_order_id, new_status, changed_by, changed_at, reason, metadata, is_historical_creation
    ) VALUES (
      work_order_id, 'completed', auth.uid(), p_completed_date, 'Service recorded',
      jsonb_build_object('reported_performer', v_performer), true
    );
    IF p_has_pm THEN
      UPDATE public.equipment e
         SET last_maintenance = p_completed_date::date,
             last_maintenance_work_order_id = work_order_id
       WHERE e.id = p_equipment_id AND e.organization_id = p_organization_id
         AND (e.last_maintenance IS NULL OR p_completed_date::date > e.last_maintenance);
    END IF;
  ELSE
    v_replace_result := public.replace_historical_work_order_timeline(
      work_order_id,
      p_organization_id,
      v_timeline_events,
      true
    );

    IF COALESCE((v_replace_result ->> 'success')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Failed to initialize historical timeline: %', COALESCE(v_replace_result ->> 'error', 'unknown error');
    END IF;
  END IF;

  result := jsonb_build_object(
    'success', true,
    'work_order_id', work_order_id,
    'pm_id', pm_id,
    'has_pm', p_has_pm
  );

  RETURN result;

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'success', false,
    'error', 'Failed to create historical work order: ' || SQLERRM
  );
END;
$$;

alter table public.work_order_milestones
  drop constraint work_order_milestones_milestone_check,
  add constraint work_order_milestones_milestone_check
    check (milestone in ('viewed','accepted','scheduled','in_shop','part_ordered','waiting_for_part','parts_received'));

CREATE OR REPLACE FUNCTION "repair_desk"."record_work_order_milestone"("p_organization_id" "uuid", "p_work_order_id" "uuid", "p_milestone" "text", "p_scheduled_for" timestamp with time zone) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  actor uuid := auth.uid();
  author uuid;
  awaiting_acceptance boolean;
  previous public.work_order_milestones;
begin
  select w.created_by, w.status = 'submitted' into author, awaiting_acceptance
  from public.work_orders w
  join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
  where w.id = p_work_order_id and w.organization_id = p_organization_id
    and w.status not in ('completed','cancelled') and not w.is_historical
    and service_passport.is_live_equipment(e.id)
    and exists (
      select 1 from public.organization_members om
      left join public.team_members tm on tm.team_id = e.team_id and tm.user_id = om.user_id
      where om.user_id = actor and om.organization_id = w.organization_id and om.status = 'active'
        and (om.role in ('owner','admin') or tm.role in ('manager','technician'))
    )
  for update of w;
  if not found then
    raise exception 'Work order unavailable' using errcode = '42501';
  end if;

  if p_milestone is null or p_milestone not in ('viewed','scheduled','in_shop','part_ordered','waiting_for_part','parts_received')
    or (p_milestone = 'scheduled') <> (p_scheduled_for is not null)
    or not isfinite(p_scheduled_for) or p_scheduled_for <= clock_timestamp() then
    raise exception 'Invalid work order update' using errcode = '22023';
  end if;
  if awaiting_acceptance and p_milestone <> 'viewed' then
    raise exception 'Accept or assign this request before sharing an update' using errcode = '22023';
  end if;
  if p_milestone = 'viewed' and actor = author then
    return false;
  end if;

  select m.* into previous from public.work_order_milestones m
  where m.organization_id = p_organization_id and m.work_order_id = p_work_order_id
    and (m.milestone = p_milestone or
      (m.milestone in ('scheduled','in_shop') and p_milestone in ('scheduled','in_shop')) or
      (m.milestone in ('part_ordered','waiting_for_part','parts_received') and p_milestone in ('part_ordered','waiting_for_part','parts_received')))
  order by m.created_at desc,m.id desc limit 1;
  if previous.milestone = p_milestone and previous.scheduled_for is not distinct from p_scheduled_for then
    return false;
  end if;

  -- A second confirmation is a harmless retry above. With no earlier
  -- parts order or wait there is nothing to receive.
  if p_milestone='parts_received' and previous.id is null then
    raise exception 'Record a parts order or wait before confirming receipt' using errcode='22023';
  end if;

  insert into public.work_order_milestones(organization_id, work_order_id, milestone, scheduled_for)
  values (p_organization_id, p_work_order_id, p_milestone, p_scheduled_for);

  perform repair_desk.notify_work_order(p_work_order_id, actor, array['updates'], p_milestone);
  return true;
end;
$$;

CREATE OR REPLACE FUNCTION "repair_desk"."notify_work_order"("job" "uuid", "actor" "uuid", "events" "text"[], "milestone" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  with ticket as (
    select w.id, w.organization_id, w.created_by, w.assignee_id, w.title,
      (w.has_pm or starts_with(w.title, '[PM request] ')) as is_pm,
      e.team_id, e.name as machine
    from public.work_orders w
    join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
    where w.id = job and not w.is_historical and service_passport.is_live_equipment(e.id)
  )
  insert into public.notifications(organization_id, user_id, type, title, message, data)
  select w.organization_id, om.user_id,
    case when milestone is null then 'work_order_' || chosen.event else 'work_order_request' end,
    case when w.is_pm then 'PM request' else 'Work order' end || ' ' ||
      case milestone
        when 'viewed' then 'viewed by the shop'
        when 'scheduled' then 'scheduled'
        when 'in_shop' then '· In-shop work'
        when 'part_ordered' then '· Part ordered'
        when 'waiting_for_part' then '· Waiting for a part'
        when 'parts_received' then '· Parts received'
        else case
          when 'accepted' = any(events) and 'assigned' = any(events) then 'accepted and assigned'
          when chosen.event = 'assigned' and om.user_id = w.assignee_id then 'assigned to you'
          else replace(chosen.event, '_', ' ') end
      end,
    repair_desk.service_text(w.title || ' — ' || w.machine),
    jsonb_build_object('work_order_id', w.id, 'team_id', w.team_id, 'has_pm', w.is_pm)
      || case when milestone is null then '{}'::jsonb else jsonb_build_object('milestone', milestone) end
  from ticket w
  join public.organization_members om on om.organization_id = w.organization_id and om.status = 'active'
  left join public.team_members tm on tm.team_id = w.team_id and tm.user_id = om.user_id
  left join public.notification_settings ns on ns.organization_id = w.organization_id
    and ns.team_id = w.team_id and ns.user_id = om.user_id
  cross join lateral (
    select event from unnest(events) with ordinality as candidates(event, priority)
    where case
      when ns.id is not null then ns.enabled and ns.statuses @> to_jsonb(array[event])
      else om.user_id = w.created_by
        or (event = 'submitted' and (om.role in ('owner','admin') or tm.role = 'manager'))
        or (event = 'assigned' and om.user_id = w.assignee_id)
      end
    order by priority limit 1
  ) chosen
  where actor is not null and om.user_id <> actor
    and (om.role in ('owner','admin') or tm.role in ('manager','technician')
      or (tm.role = 'requestor' and om.user_id = w.created_by))
    and (milestone is null or om.user_id = w.created_by);
$$;

create or replace view public.work_orders_needing_planning
with (security_invoker = true) as
select
  w.organization_id,
  w.id,
  labels.title,
  labels.equipment_name,
  w.assignee_id,
  visit.scheduled_for,
  coalesce(visit.scheduled_for <= now(), false) as visit_passed,
  w.created_date,
  (w.has_pm or starts_with(w.title, '[PM request] ')) as has_pm,
  e.team_id,
  coalesce(visit.milestone = 'in_shop', false) as in_shop
from public.work_orders w
join public.equipment e on e.id = w.equipment_id and e.organization_id = w.organization_id
cross join lateral repair_desk.planning_labels(w.organization_id, e.id, w.title) labels
left join lateral (
  select m.scheduled_for, m.milestone
  from public.work_order_milestones m
  where m.work_order_id = w.id and m.organization_id = w.organization_id and m.milestone in ('scheduled','in_shop')
  order by m.created_at desc, m.id desc
  limit 1
) visit on true
where w.status in ('accepted', 'assigned') and not w.is_historical
  and (w.assignee_id is null or (visit.milestone is distinct from 'in_shop'
    and (visit.scheduled_for is null or visit.scheduled_for <= now())))
order by w.created_date, w.id;

-- Keep the performer written on a finished paper separate from the account
-- entering it. The name freezes with the original visit and stock issue.
CREATE OR REPLACE FUNCTION "repair_desk"."save_paper"("org" "uuid", "actor" "uuid", "rights" "jsonb", "config" "jsonb", "params" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
declare
  doc jsonb := '{"reference":"","customer":"","equipment":"","serial":"","serviceDate":"","author":"","notes":""}'::jsonb
    || (params->'paper');
  target uuid := (params->>'id')::uuid;
  team uuid := nullif(doc->>'teamId','')::uuid;
  prior repair_desk.slips;
  saved repair_desk.slips;
  held boolean;
  changed_hold boolean;
  destination jsonb;
begin
  if target is null or jsonb_typeof(doc) is distinct from 'object' or length(doc::text)>200000
    or jsonb_typeof(doc->'holds') is distinct from 'array' or jsonb_typeof(doc->'lines') is distinct from 'array'
    or coalesce(doc->>'disposition','') not in ('invoice','billed','internal')
    or coalesce(length(doc->>'reference'),0)>160 then raise exception 'Check the paper fields.'; end if;
  if jsonb_array_length(doc->'lines')>250 or exists(select from jsonb_array_elements(doc->'holds') reason
      where jsonb_typeof(reason)<>'string' or btrim(reason#>>'{}')='') then raise exception 'Check the lines or holds.'; end if;
  -- Drafts accept blank values but never an incompatible shape. A malformed
  -- draft must not prevent everyone on that team from loading their desk.
  if exists(select from unnest(array['reference','customer','equipment','serial','serviceDate','author','notes',
      'teamId','equipmentId','workOrderId','performerId','performerName','po','related','invoiceDate','dueDate','reviewNote','newVisitReason','matchEvidence']) k
      where doc ? k and jsonb_typeof(doc->k)<>'string')
    or exists(select from unnest(array['approvedCents','ceilingCents']) k
      where doc ? k and (jsonb_typeof(doc->k)<>'number' or doc->>k !~ '^-?[0-9]{1,10}$'))
    or (doc ? 'ceilingIncludesTax' and jsonb_typeof(doc->'ceilingIncludesTax')<>'boolean')
    or (doc ? 'taxTreatment' and coalesce(doc->>'taxTreatment','') not in ('taxable','exempt'))
    or exists(select from unnest(array['source','holdDetails']) k where doc ? k and jsonb_typeof(doc->k)<>'object')
    or (doc ? 'performerName' and (length(doc->>'performerName') > 100
        or doc->>'performerName' ~ '[[:cntrl:]]' or nullif(doc->>'performerId','') is not null))
    or (doc ? 'meter' and jsonb_typeof(doc->'meter')<>'number')
    or (doc ? 'approximate' and jsonb_typeof(doc->'approximate')<>'boolean')
    or (doc ? 'newEquipment' and exists(select from unnest(array['name','serial','manufacturer','model','location']) k
      where jsonb_typeof(doc->'newEquipment'->k) is distinct from 'string')) then
    raise exception 'Check the paper fields.';
  end if;
  if exists(select from jsonb_each(doc->'source') v where jsonb_typeof(v.value)<>'string')
    or exists(select from jsonb_each(doc->'holdDetails') v where jsonb_typeof(v.value)<>'string') then
    raise exception 'Keep source and hold details as written text.';
  end if;
  if exists(select from jsonb_array_elements(doc->'lines') l
      where coalesce(l->>'kind','') not in ('labor','travel','mileage','part','supply','fee','credit')
        or coalesce(l->>'usage','') not in ('stock','prior','outside','none','restock')
        or exists(select from unnest(array['id','description','unit','priceSource']) k where jsonb_typeof(l->k) is distinct from 'string')
        or exists(select from unnest(array['itemId','source','priorId','evidence','includedPieces']) k where l ? k and jsonb_typeof(l->k)<>'string')
        or jsonb_typeof(l->'quantity') is distinct from 'number'
        or exists(select from unnest(array['waived','priorRequired','needsReview']) k
          where l ? k and jsonb_typeof(l->k)<>'boolean')
        or (l ? 'base' and coalesce(l->>'base','') not in ('labor','materials','subtotal'))
        or exists(select from unnest(array['priceCents','stockQuantity','costCents','markupBps','percentBps']) k
          where l ? k and not (k='priceCents' and l->k='null'::jsonb)
            and (jsonb_typeof(l->k)<>'number' or l->>k !~ '^-?[0-9]{1,10}$'))) then
    raise exception 'Check the line fields.';
  end if;
  if team is not null and not (rights->'teamIds' ? team::text) then raise exception 'Team unavailable.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('paper:'||target,0));
  select * into prior from repair_desk.slips s where s.id=target and s.organization_id=org for update;
  if found then
    if not repair_desk.can_read_paper(prior,actor,rights) then raise exception 'Paper unavailable.' using errcode='42501'; end if;
    if prior.paper ? 'source' and prior.paper->'source' is distinct from doc->'source' then
      raise exception 'Keep the original imported paper unchanged. Record corrections as evidence.';
    end if;
    if prior.paper=doc then return repair_desk.paper_summary(prior); end if;
    -- A provider rejection leaves the completed visit in ready. The only permitted
    -- change is an explicit reconfirmation of the current payer at this revision.
    if prior.state = 'ready' then
      if rights->>'invoice' is distinct from 'true' or prior.claim is not null or prior.receipt is not null
          or prior.job_id is null or prior.team_id is distinct from team
          or prior.paper->>'disposition' is distinct from 'invoice' then
        raise exception 'Invoice access and an unclaimed recorded visit are required.' using errcode='42501';
      end if;
      if prior.revision is distinct from (params->>'revision')::integer
          or (prior.paper - 'matchEvidence') is distinct from (doc - 'matchEvidence') then
        raise exception 'Only the payer can be reconfirmed on a recorded visit. Reload the latest paper.';
      end if;
      destination:=repair_desk.paper_destination(org,team);
      if nullif(btrim(destination->>'customerId'),'') is null or nullif(btrim(destination->>'payer'),'') is null
        or doc->>'matchEvidence' is distinct from concat_ws(E'\n',nullif(prior.paper->>'matchEvidence',''),
          'QuickBooks payer reconfirmed · '||translate(destination->>'payer',E'\r\n','  ')||' · revision '||prior.revision)
        or (not repair_desk.paper_customer_matches(org,team,doc->>'customer',config)
          and not exists(select from jsonb_array_elements(config->'confirmations') c
            where c->>'_id'=target::text and c->>'reference'=doc->>'reference'
              and c->>'_team'=team::text and c->>'_customer'=doc->>'customer'
              and c->'_destination'=destination)) then
        raise exception 'Verify the current QuickBooks payer and customer match before confirming again.';
      end if;
      update repair_desk.slips set paper=doc,payer_binding=destination,revision=prior.revision+1,
          updated_at=clock_timestamp()
        where id=target and organization_id=org returning * into strict saved;
      insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
        values(org,target,actor,'match',jsonb_build_object('previous',prior.payer_binding,'destination',destination,
          'asWritten',doc->>'customer','reason',doc->>'matchEvidence'));
      return repair_desk.paper_summary(saved);
    end if;
    if prior.state not in ('draft','held') then raise exception 'This slip is already recorded.'; end if;
    if prior.job_id is not null and (
      (prior.paper - array['holds','reviewNote','lines','invoiceDate','dueDate','approvedCents','ceilingCents',
          'po','notes','related','customer','author','disposition',
          'newVisitReason','holdDetails','matchEvidence','taxTreatment','ceilingIncludesTax'])
        is distinct from (doc - array['holds','reviewNote','lines','invoiceDate','dueDate','approvedCents','ceilingCents',
          'po','notes','related','customer','author','disposition',
          'newVisitReason','holdDetails','matchEvidence','taxTreatment','ceilingIncludesTax'])
      or (jsonb_array_length(prior.moves)>0 and
          repair_desk.paper_stock_key(prior.paper)<>repair_desk.paper_stock_key(doc))) then
      raise exception 'Stock already recorded. Keep the original job and stock lines.';
    end if;
    changed_hold:=not (doc->'holds' @> (prior.paper->'holds'));
    if changed_hold and (
      nullif(btrim(doc->>'reviewNote'),'') is null or
      btrim(doc->>'reviewNote') is not distinct from btrim(prior.paper->>'reviewNote')
    ) then
      raise exception 'Record the evidence for releasing the hold.';
    end if;
  end if;
  if (params->>'revision')::integer is distinct from coalesce(prior.revision,0) then
    raise exception 'Another version is saved. Reload this paper before editing.';
  end if;
  perform repair_desk.check_paper_job(org,team,doc);
  held:=jsonb_array_length(doc->'holds')>0;
  destination:=case when prior.id is null or prior.team_id is distinct from team or
      (nullif(btrim(doc->>'matchEvidence'),'') is not null and doc->>'matchEvidence' is distinct from prior.paper->>'matchEvidence')
    then repair_desk.paper_destination(org,team) else prior.payer_binding end;
  insert into repair_desk.slips as s(id,organization_id,team_id,created_by,paper,state,owner_label,reserved_job,payer_binding)
  values(target,org,team,actor,doc,case when held then 'held' else 'draft' end,
    case when held then config->>'reviewer' end,coalesce(prior.job_id,nullif(doc->>'workOrderId','')::uuid),destination)
  on conflict(id) do update set team_id=excluded.team_id,revision=s.revision+1,updated_at=clock_timestamp(),
    paper=excluded.paper,state=excluded.state,owner_label=excluded.owner_label,reserved_job=excluded.reserved_job,payer_binding=excluded.payer_binding
  where s.organization_id=org and s.revision=prior.revision returning * into saved;
  if not found then raise exception 'Paper unavailable.'; end if;
  if held or changed_hold then
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(org,target,actor,case when changed_hold then 'resolve' else 'hold' end,
        jsonb_build_object('from',prior.paper->'holds','to',doc->'holds','reason',doc->>'reviewNote','owner',saved.owner_label,
          'details',doc->'holdDetails','match',doc->>'matchEvidence'));
  end if;
  return repair_desk.paper_summary(saved);
exception when unique_violation then
  raise exception 'This reference or completed job has already been entered. Open its saved slip.';
end $_$;

CREATE OR REPLACE FUNCTION "repair_desk"."record_paper"("s" "repair_desk"."slips", "actor" "uuid", "config" "jsonb", "rights" "jsonb", "stock_only" boolean) RETURNS "repair_desk"."slips"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  doc jsonb:=s.paper;
  details jsonb:=doc->'newEquipment';
  org uuid:=s.organization_id;
  machine uuid:=nullif(doc->>'equipmentId','')::uuid;
  job uuid:=s.reserved_job;
  dated timestamptz:=((doc->>'serviceDate')::date+time '12:00') at time zone 'UTC';
  meter numeric:=case when not coalesce((doc->>'approximate')::boolean,false) then (doc->>'meter')::numeric end;
  line jsonb;
  item uuid;
  amount integer;
  remaining integer;
  movement uuid;
  total integer;
  qty numeric;
  price integer;
  result repair_desk.slips;
  costs uuid[]:='{}'::uuid[];
  matched uuid;
  credit_left integer;
  deduction integer;
  description_text text;
begin
  if s.state is distinct from (case when stock_only then 'held' else 'draft' end)
      or not repair_desk.can_read_paper(s,actor,rights) then raise exception 'Reload the paper and check its status.'; end if;
  if doc ? 'performerName' and (nullif(btrim(doc->>'performerName'),'') is null
      or nullif(doc->>'performerId','') is not null) then
    raise exception 'Enter the name from the paper or choose Unknown.';
  end if;
  total:=repair_desk.paper_total(s,config,rights,stock_only);
  if job is not null then
    select w.equipment_id into machine from public.work_orders w
      where w.id=job and w.organization_id=org and w.status='completed' and w.quickbooks_invoice_id is null for update;
    if not found then raise exception 'This completed job has changed.'; end if;
  end if;
  if machine is null then
    perform pg_advisory_xact_lock(hashtextextended('equipment:'||org||':'||lower(btrim(details->>'serial')),0));
    if exists(select from public.equipment e where e.organization_id=org and
      lower(btrim(e.serial_number))=lower(btrim(details->>'serial'))) then
      raise exception 'This serial is already recorded. Choose the existing machine.';
    end if;
    insert into public.equipment(organization_id,team_id,name,manufacturer,model,serial_number,location,
      installation_date,working_hours,custom_attributes)
    values(org,s.team_id,btrim(details->>'name'),btrim(details->>'manufacturer'),btrim(details->>'model'),
      btrim(details->>'serial'),btrim(details->>'location'),current_date,meter,
      jsonb_build_object('trackingStartOnly',true)) returning id into machine;
  else
    perform from public.equipment e where e.id=machine and e.organization_id=org and e.team_id=s.team_id
      and service_passport.is_live_equipment(e.id) for update;
    if not found then raise exception 'This machine is no longer available on this team.'; end if;
  end if;
  if job is null then
    insert into public.work_orders(organization_id,equipment_id,title,description,status,created_by,
      assignee_id,is_historical,historical_start_date,completed_date,equipment_working_hours_at_creation,
      quickbooks_sync_excluded,has_pm,pm_required)
    values(org,machine,'Paper '||btrim(doc->>'reference'),
      coalesce(nullif(btrim(doc->>'notes'),''),'Service recorded from paper '||(doc->>'reference')),
      'completed',actor,nullif(doc->>'performerId','')::uuid,true,dated,dated,meter,true,false,false)
    returning id into job;
    insert into public.work_order_equipment(work_order_id,equipment_id,is_primary) values(job,machine,true);
    insert into public.work_order_status_history(work_order_id,new_status,changed_by,changed_at,reason,is_historical_creation,metadata)
    values(job,'completed',actor,dated,'Completion reported on paper '||(doc->>'reference'),true,
      case when doc ? 'performerName' then jsonb_build_object('reported_performer', btrim(doc->>'performerName')) else '{}'::jsonb end);
  elsif s.job_id is null then
    update public.work_orders set quickbooks_sync_excluded=true where id=job;
  end if;

  if jsonb_array_length(s.moves)=0 then
    -- A corrected issue keeps its job reservation. Lift the legacy inventory
    -- guard inside this locked transaction only, restoring it at the end.
    if s.job_id is not null then
      update repair_desk.slips set job_id=null where id=s.id;
    end if;
    -- All requests lock inventory in the same order. Recheck the bin and
    -- balance at write time, including combined usage of a repeated item.
    perform from public.inventory_items i where i.organization_id=org
      and i.id in (select (l->>'itemId')::uuid from jsonb_array_elements(doc->'lines') l
        where l->>'usage'='stock') order by i.id for update;
    for line in select value from jsonb_array_elements(doc->'lines') where value->>'usage'='stock' loop
      item:=(line->>'itemId')::uuid;
      amount:=(line->>'stockQuantity')::integer;
      update public.inventory_items set quantity_on_hand=quantity_on_hand-amount
        where id=item and organization_id=org and quantity_on_hand>=amount
          and coalesce(location,'')=coalesce(line->>'source','') returning quantity_on_hand into remaining;
      if not found then raise exception 'Stock is short or moved. Recheck the bin for %.',line->>'description'; end if;
      insert into public.inventory_transactions(inventory_item_id,organization_id,user_id,previous_quantity,
        new_quantity,change_amount,transaction_type,work_order_id,notes)
      values(item,org,actor,remaining+amount,remaining,-amount,'work_order',job,
        'Paper '||(doc->>'reference')||' / '||(line->>'id')) returning id into movement;
      s.moves:=s.moves || jsonb_build_array(jsonb_build_object('transactionId',movement,'itemId',item,
        'lineId',line->>'id','before',remaining+amount,'after',remaining,'source',line->>'source'));
    end loop;
  end if;

  if total>0 then
    -- Preserve an exact match for a previously recorded part charge. Refuse
    -- competing costs instead of silently invoicing, hiding or deleting them.
    perform from public.work_order_costs c where c.work_order_id=job order by c.id for update;
    -- The old cost ledger allows nonnegative prices only. Net the exact
    -- credit against parts and retain signed detail on the original slip.
    select coalesce(sum((l->>'priceCents')::integer),0) into credit_left
      from jsonb_array_elements(doc->'lines') l where l->>'kind'='credit' and l->>'waived' is distinct from 'true';
    for line in select value from jsonb_array_elements(doc->'lines') loop
      if line->>'usage'='restock' or line->>'waived'='true' or line->>'kind'='credit' then continue; end if;
      description_text:=line->>'description';
      item:=case when line->>'usage' in ('stock','prior') then (line->>'itemId')::uuid end;
      qty:=(line->>'quantity')::numeric;
      price:=(line->>'priceCents')::integer;
      if line->>'kind' in ('labor','travel') then qty:=qty/60; end if;
      -- Legacy costs allow only two decimals. Keep precise minutes/units on
      -- the invoice and the paper, and mirror the extended cents exactly.
      if qty<>round(qty,2) then
        price:=round(qty*price)::integer;
        qty:=1;
      end if;
      if line->>'kind'='part' and credit_left>0 then
        deduction:=least(credit_left,round(qty*price)::integer);
        price:=round(qty*price)::integer-deduction;
        qty:=1;
        credit_left:=credit_left-deduction;
        description_text:=description_text||' (net of '||to_char(deduction/100.0,'FM9999999990.00')||' credit on paper)';
      end if;
      matched:=null;
      if item is null and s.reserved_job is not null then
        -- A completed visit can already contain the same labor or non-stock
        -- charge. Match once, never edit the ledger or issue stock here.
        select c.id into matched from public.work_order_costs c
          where c.work_order_id=job and c.inventory_item_id is null
            and c.quantity=qty and c.unit_price_cents=price
            and lower(btrim(regexp_replace(c.description,'[[:space:]]+',' ','g')))
              =lower(btrim(regexp_replace(description_text,'[[:space:]]+',' ','g')))
            and c.id<>all(costs) order by c.id limit 1;
      elsif line->>'usage'='prior' then
        select c.id into matched from public.work_order_costs c
          where c.work_order_id=job and c.inventory_item_id=item and c.quantity=qty
            and c.unit_price_cents=price and c.id<>all(costs) order by c.id limit 1;
      end if;
      if matched is null then
        insert into public.work_order_costs(work_order_id,description,quantity,unit_price_cents,created_by,
          inventory_item_id,original_quantity)
        values(job,description_text,qty,price,actor,item,
          case when item is not null then (line->>'stockQuantity')::integer end) returning id into matched;
      end if;
      costs:=array_append(costs,matched);
    end loop;
    if credit_left<>0 or total<>(select sum(c.total_price_cents) from public.work_order_costs c where c.work_order_id=job)
      or exists(select from public.work_order_costs c where c.work_order_id=job and c.id<>all(costs)) then
      raise exception 'Existing charges do not match this paper. Review the completed job first.';
    end if;
  end if;
  update repair_desk.slips set
    state=case when stock_only then 'held' when total>0 then 'ready' else doc->>'disposition' end,
    revision=revision+1,job_id=job,reserved_job=job,moves=s.moves,total_cents=total,updated_at=clock_timestamp()
    where id=s.id returning * into strict result;
  insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
    values(org,s.id,actor,case when stock_only then 'issue' else 'commit' end,
      jsonb_build_object('job',job,'lines',doc->'lines','moves',s.moves,'subtotalCents',total));
  return result;
end $$;
