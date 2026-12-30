-- F05/F06. Staging never creates a shop document or a service passport record.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('paperwork-drafts','paperwork-drafts',false,10485760,array['application/pdf','image/jpeg','image/png']);

create function private_evidence.owns_paperwork_draft(path text) returns boolean
language sql stable security invoker set search_path='' as $$
  select (select auth.uid()) is not null
    and split_part(path,'/',2)=(select auth.uid())::text
    and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'
    and exists(select from public.organization_members m
      where m.user_id=(select auth.uid()) and m.status='active' and m.role in ('owner','admin')
        and m.organization_id::text=split_part(path,'/',1))
$$;
revoke all on function private_evidence.owns_paperwork_draft(text) from public,anon;
-- rpc-authenticated-grant-allowed: owns_paperwork_draft
-- rpc-allowlist: rlsPredicateHelpers
GRANT EXECUTE ON FUNCTION private_evidence.owns_paperwork_draft(text) TO authenticated;

create policy drafts_require_author on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'paperwork-drafts' or private_evidence.owns_paperwork_draft(name))
  with check (bucket_id <> 'paperwork-drafts' or private_evidence.owns_paperwork_draft(name));
create policy drafts_no_anon on storage.objects as restrictive for all to anon
  using (bucket_id <> 'paperwork-drafts') with check (bucket_id <> 'paperwork-drafts');
create policy drafts_read on storage.objects for select to authenticated
  using (bucket_id='paperwork-drafts' and private_evidence.owns_paperwork_draft(name));
create policy drafts_insert on storage.objects for insert to authenticated
  with check (bucket_id='paperwork-drafts' and private_evidence.owns_paperwork_draft(name));
create policy drafts_remove on storage.objects for delete to authenticated
  using (bucket_id='paperwork-drafts' and private_evidence.owns_paperwork_draft(name));
create policy drafts_immutable on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'paperwork-drafts') with check (bucket_id <> 'paperwork-drafts');

create table private_evidence.draft_splits (
  organization_id uuid not null references public.organizations on delete cascade,
  author uuid not null,
  draft uuid not null,
  paid uuid not null,
  rework uuid not null,
  reviewed_at timestamptz not null default now(),
  primary key (organization_id,author,draft)
);
alter table private_evidence.draft_splits enable row level security;
revoke all on private_evidence.draft_splits from public,anon,authenticated;

-- Only the author may enumerate their originals. Two ticket-scoped requests are
-- created atomically. Neither receives a file URL, an automatic approval or a charge.
create function private_evidence.manage_private_drafts(org uuid,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  prefix text:=org::text||'/'||actor::text||'/';
  original uuid:=(p->>'id')::uuid;
  paid uuid;
  rework uuid;
  entry jsonb;
  created jsonb;
begin
  if actor is null or not public.is_org_admin(actor,org) then
    raise exception 'Shop administrator required' using errcode='42501'; end if;
  if op='drafts' then
    return coalesce((select jsonb_agg(jsonb_build_object(
        'id',split_part(o.name,'/',3),'name',left(coalesce(o.user_metadata->>'originalName','Document'),200),
        'mixed',o.user_metadata->>'mixed' is not distinct from 'true','split',s.draft is not null)
        order by o.created_at desc)
      from storage.objects o left join private_evidence.draft_splits s
        on s.organization_id=org and s.author=actor and s.draft::text=split_part(o.name,'/',3)
      where o.bucket_id='paperwork-drafts' and starts_with(o.name,prefix)),'[]'::jsonb);
  end if;
  if op is distinct from 'split_draft' or original is null or p->>'reviewed' is distinct from 'yes'
     or p#>>'{paid,job}' is not distinct from p#>>'{rework,job}' then
    raise exception 'Review the two different jobs first.'; end if;
  perform 1 from storage.objects where bucket_id='paperwork-drafts' and name=prefix||original::text for share;
  if not found then raise exception 'Private draft unavailable.' using errcode='42501'; end if;
  foreach entry in array array[p->'paid',p->'rework'] loop
    if coalesce(length(btrim(entry->>'excerpt')),0) not between 3 and 600 or entry->>'job' is null then
      raise exception 'Check both reviewed excerpts.'; end if;
    created:=private_evidence.manage(org,'create',jsonb_build_object('subject','ticket','subjectId',entry->>'job',
      'kind',case when paid is null then 'repair_approval' else 'warranty' end,
      'title',case when paid is null then 'Paid repair · reviewed excerpt' else 'No-charge rework · reviewed excerpt' end,
      'purpose',entry->>'excerpt'));
    if paid is null then paid:=(created->>'id')::uuid; else rework:=(created->>'id')::uuid; end if;
  end loop;
  insert into private_evidence.draft_splits(organization_id,author,draft,paid,rework)
    values(org,actor,original,paid,rework);
  return 'true';
end $$;
revoke all on function private_evidence.manage_private_drafts(uuid,text,jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: manage_private_drafts
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION private_evidence.manage_private_drafts(uuid,text,jsonb) TO authenticated;
create or replace function public.private_evidence(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action in ('drafts','split_draft') then private_evidence.manage_private_drafts(p_org,p_action,p_params)
    else private_evidence.manage(p_org,p_action,p_params) end
$$;

-- F08. A physical return stays in turnaround. Existing open-rental uniqueness
-- prevents another reservation until review and the other close checks pass.
alter table equipment_rental.files
  add column deposit_hold boolean not null default false,
  add column rerental_hold boolean not null default false,
  add constraint disputed_turnaround check (stage='returned' or not (deposit_hold or rerental_hold));

alter function equipment_rental.summary(equipment_rental.files) rename to summary_before_disputes;
create function equipment_rental.summary(f equipment_rental.files) returns jsonb
language sql stable set search_path='' as $$
  select equipment_rental.summary_before_disputes(f) ||
    jsonb_build_object('depositHold',f.deposit_hold,'rerentalHold',f.rerental_hold)
$$;
alter function equipment_rental.holds(equipment_rental.files) rename to holds_before_disputes;
create function equipment_rental.holds(f equipment_rental.files) returns text[]
language sql stable set search_path='' as $$
  select equipment_rental.holds_before_disputes(f)
    || case when f.deposit_hold then array['Deposit on hold pending dispute review.'] else array[]::text[] end
    || case when f.rerental_hold then array['Re-rental on hold pending dispute review.'] else array[]::text[] end
$$;
revoke all on function equipment_rental.summary(equipment_rental.files),equipment_rental.holds(equipment_rental.files)
  from public,anon,authenticated;

revoke all on function equipment_rental.manage(uuid,text,jsonb) from public,anon,authenticated;
create function equipment_rental.manage_rental_returns(org uuid,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  f equipment_rental.files;
  why text:=nullif(btrim(p->>'note'),'');
  rev integer;
begin
  if op not in ('dispute','clear_deposit','clear_rerental','save') and
      not (op='return' and coalesce(p->>'disputed','')='yes') then
    return equipment_rental.manage(org,op,p);
  end if;
  if auth.uid() is null or not public.is_org_admin(auth.uid(),org) then
    raise exception 'Active administrator required' using errcode='42501'; end if;
  rev:=(p->>'revision')::integer;
  if op='return' then
    perform equipment_rental.manage(org,op,p);
    op:='dispute';
    rev:=rev+1;
  end if;
  select * into f from equipment_rental.files where organization_id=org and id=(p->>'id')::uuid for update;
  if not found or f.revision is distinct from rev then raise exception 'Reload the current rental before continuing.'; end if;
  if op='save' then
    if f.deposit_hold and nullif(btrim(p#>>'{settlement,depositNote}'),'') is distinct from f.settlement->>'depositNote' then
      raise exception 'Review the deposit hold first.'; end if;
    if f.rerental_hold and p#>>'{settlement,ready}'='yes' then raise exception 'Review the re-rental hold first.'; end if;
    return equipment_rental.manage(org,op,p);
  end if;
  if f.stage<>'returned' or why is null or length(why) not between 3 and 350 or p->>'confirmed' is distinct from 'yes'
    or not ((op='dispute' and not (f.deposit_hold and f.rerental_hold))
      or (op='clear_deposit' and f.deposit_hold) or (op='clear_rerental' and f.rerental_hold)) then
    raise exception 'Confirm a current dispute action with a reason.'; end if;
  update equipment_rental.files set
    deposit_hold=case op when 'dispute' then true when 'clear_deposit' then false else deposit_hold end,
    rerental_hold=case op when 'dispute' then true when 'clear_rerental' then false else rerental_hold end,
    settlement=case when op='dispute' then settlement-'ready' else settlement end,
    revision=revision+1,updated_at=clock_timestamp()
    where organization_id=org and id=f.id returning * into f;
  insert into equipment_rental.history(organization_id,file_id,revision,action,actor,note,snapshot)
    values(org,f.id,f.revision,op,auth.uid(),why,to_jsonb(f));
  return equipment_rental.details(f);
end $$;
revoke all on function equipment_rental.manage_rental_returns(uuid,text,jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: manage_rental_returns
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION equipment_rental.manage_rental_returns(uuid,text,jsonb) TO authenticated;
create or replace function public.equipment_rental(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select equipment_rental.manage_rental_returns(p_org,p_action,p_params)
$$;

-- F04. Operational permission to log work is distinct from price visibility.
alter policy work_order_costs_select_consolidated on public.work_order_costs
  using (exists(select from public.work_orders w where w.id=work_order_id
    and public.is_org_admin((select auth.uid()),w.organization_id)));
comment on policy work_order_costs_select_consolidated on public.work_order_costs is
  'Only active organization owners and admins read priced rows. Crews use the service summary.';
alter policy work_order_costs_insert_consolidated on public.work_order_costs
  with check (created_by=(select auth.uid()) and exists(select from public.work_orders w where w.id=work_order_id
    and public.is_org_admin((select auth.uid()),w.organization_id)));
comment on function public.can_access_work_order_costs(uuid,uuid) is
  'Operational permission to log work and consume assigned inventory. Does not grant price visibility.';

create function repair_desk.service_text(input text) returns text language sql immutable strict
set search_path='' as $$
  select regexp_replace(input,'([$£€]|\mUSD\s*)\s*[0-9][0-9,.]*([[:space:]]*/[[:space:]]*(hr|hour|unit))?|\m[0-9][0-9,.]*[[:space:]]*(USD|dollars?|/hr)\M','[price hidden]','gi')
$$;
revoke all on function repair_desk.service_text(text) from public,anon;
revoke all on function repair_desk.service_text(text) from authenticated;

create function repair_desk.service_lines(org uuid, job uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'description',repair_desk.service_text(c.description),
    'quantity',c.quantity,'part',c.inventory_item_id is not null) order by c.created_at,c.id),'[]'::jsonb)
  from public.work_order_costs c join public.work_orders w on w.id=c.work_order_id
  join public.equipment e on e.id=w.equipment_id and e.organization_id=w.organization_id
  where auth.uid() is not null and w.organization_id=org and w.id=job and public.is_org_member(auth.uid(),org)
    and service_passport.service_tag_team_access(org,e.team_id,e.id)
$$;
create function public.work_order_service_lines(p_org uuid,p_job uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select repair_desk.service_lines(p_org,p_job)
$$;
revoke all on function repair_desk.service_lines(uuid,uuid),public.work_order_service_lines(uuid,uuid) from public,anon;
-- rpc-authenticated-grant-allowed: service_lines
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.service_lines(uuid,uuid) TO authenticated;
-- rpc-authenticated-grant-allowed: work_order_service_lines
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.work_order_service_lines(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION repair_desk.add_service_line("p_organization_id" "uuid", "p_cost_id" "uuid", "p_work_order_id" "uuid", "p_description" "text", "p_quantity" numeric, "p_unit_price_cents" integer, "p_item_id" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE plpgsql SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  actor uuid := auth.uid();
  job_status text;
  office boolean:=public.is_org_admin(actor,p_organization_id);
  base_cents numeric;
  markup integer;
  prior public.work_order_costs;
BEGIN
  SELECT w.status::text INTO job_status FROM public.work_orders w
    join public.equipment e on e.id=w.equipment_id and e.organization_id=w.organization_id
    WHERE w.id=p_work_order_id AND w.organization_id=p_organization_id
      and service_passport.service_tag_team_access(w.organization_id,e.team_id,e.id) FOR SHARE OF w;
  IF NOT FOUND OR actor IS NULL OR public.can_access_work_order_costs(p_work_order_id, actor) IS NOT TRUE THEN
    RAISE EXCEPTION 'Work order unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_cost_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0 OR p_quantity = 'NaN'::numeric
     OR p_quantity <> round(p_quantity, 2)
     OR (p_item_id IS NOT NULL AND p_quantity <> trunc(p_quantity)) THEN
    RAISE EXCEPTION 'Invalid charge' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_cost_id::text, 0));
  SELECT * INTO prior FROM public.work_order_costs WHERE id = p_cost_id;
  IF FOUND THEN
    IF ROW(prior.created_by, prior.work_order_id, prior.inventory_item_id, prior.description,
           prior.quantity, prior.unit_price_cents) IS DISTINCT FROM
       ROW(actor, p_work_order_id, p_item_id, p_description, p_quantity, case when office then p_unit_price_cents else prior.unit_price_cents end) THEN
      RAISE EXCEPTION 'Charge id reused' USING ERRCODE = '22023';
    END IF;
    RETURN p_cost_id;
  END IF;
  IF job_status IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'Work order is closed';
  END IF;
  -- Clients outside the office submit quantities only. Never use a supplied
  -- field price, including offline replays created before a rate changed.
  if not coalesce(office,false) then
    if p_item_id is not null then
      if not public.can_access_inventory(p_organization_id,actor) then
        raise exception 'Inventory access required' using errcode='42501'; end if;
      select round(i.default_unit_cost*100) into base_cents from public.inventory_items i
        where i.organization_id=p_organization_id and i.id=p_item_id;
      select (t->>'bps')::integer into markup from repair_desk.pricing r,
        lateral jsonb_array_elements(r.tiers) t where r.organization_id=p_organization_id
        and (t->>'from')::numeric<=base_cents order by (t->>'from')::numeric desc limit 1;
      p_unit_price_cents:=coalesce(round(base_cents*(10000+coalesce(markup,0))/10000),0)::integer;
    else
      select (settings->>'laborCents')::integer into p_unit_price_cents from repair_desk.paper_settings
        where organization_id=p_organization_id and settings->>'enabled'='true';
      p_unit_price_cents:=coalesce(p_unit_price_cents,0);
    end if;
  end if;
  IF p_item_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE id = p_cost_id) THEN
      RAISE EXCEPTION 'Previous charge changed. Check the work order before retrying.';
    END IF;
    PERFORM public.adjust_inventory_quantity_once(p_organization_id, p_cost_id, p_item_id,
      -p_quantity::integer, 'Used in work order ' || p_work_order_id, p_work_order_id);
  END IF;
  INSERT INTO public.work_order_costs (
    id, created_by, work_order_id, description, quantity, unit_price_cents, inventory_item_id, original_quantity
  ) VALUES (
    p_cost_id, actor, p_work_order_id, p_description, p_quantity, p_unit_price_cents,
    p_item_id, CASE WHEN p_item_id IS NOT NULL THEN p_quantity END
  );
  RETURN p_cost_id;
END;
$$;

revoke all on function repair_desk.add_service_line(uuid,uuid,uuid,text,numeric,integer,uuid) from public,anon;
-- rpc-authenticated-grant-allowed: add_service_line
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.add_service_line(uuid,uuid,uuid,text,numeric,integer,uuid) TO authenticated;
grant execute on function repair_desk.add_service_line(uuid,uuid,uuid,text,numeric,integer,uuid) to service_role;
CREATE OR REPLACE FUNCTION "public"."record_work_order_charge"("p_organization_id" "uuid", "p_cost_id" "uuid", "p_work_order_id" "uuid", "p_description" "text", "p_quantity" numeric, "p_unit_price_cents" integer, "p_item_id" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
  language sql security invoker set search_path='' as $$
  select repair_desk.add_service_line(p_organization_id,p_cost_id,p_work_order_id,p_description,p_quantity,p_unit_price_cents,p_item_id)
$$;

CREATE OR REPLACE FUNCTION "public"."export_work_orders_csv_rows"("p_organization_id" "uuid", "p_columns" "text"[] DEFAULT ARRAY['title'::"text", 'status'::"text", 'priority'::"text", 'assignee_name'::"text", 'team_name'::"text", 'equipment_name'::"text", 'created_date'::"text"], "p_status" "text" DEFAULT NULL::"text", "p_team_id" "uuid" DEFAULT NULL::"uuid", "p_priority" "text" DEFAULT NULL::"text", "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_accessible_team_ids" "uuid"[] DEFAULT NULL::"uuid"[], "p_limit" integer DEFAULT 50000, "p_export_job_id" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50000), 1), 50000);
  v_actor uuid := auth.uid();
  v_is_admin boolean;
  v_team_ids uuid[];
  v_rows jsonb;
BEGIN
  -- The queue worker has no user session. Resolve the original requester
  -- from a running job and recheck their membership at execution time.
  IF p_export_job_id IS NOT NULL THEN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION 'Worker access required' USING ERRCODE = '42501';
    END IF;
    SELECT j.user_id INTO v_actor FROM public.export_request_log j
    WHERE j.id=p_export_job_id AND j.organization_id=p_organization_id
      AND j.job_mode='async' AND j.report_type='work-orders' AND j.status='processing';
  END IF;

  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_org_member(v_actor, p_organization_id) THEN
    RAISE EXCEPTION 'Access denied: not an active organization member'
      USING ERRCODE = '42501';
  END IF;

  v_is_admin := public.is_org_admin(v_actor, p_organization_id);

  IF NOT v_is_admin THEN
    -- Scoped exporters (requestor/viewer) — intersect client team list with
    -- real memberships so callers cannot widen scope.
    SELECT COALESCE(array_agg(tm.team_id), ARRAY[]::uuid[])
    INTO v_team_ids
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id
    WHERE tm.user_id = v_actor
      AND t.organization_id = p_organization_id
      AND tm.role IN ('requestor'::public.team_member_role, 'viewer'::public.team_member_role);

    IF p_accessible_team_ids IS NOT NULL THEN
      v_team_ids := ARRAY(
        SELECT unnest(v_team_ids)
        INTERSECT
        SELECT unnest(p_accessible_team_ids)
      );
    END IF;

    IF cardinality(v_team_ids) = 0 THEN
      RETURN '[]'::jsonb;
    END IF;
  ELSE
    v_team_ids := p_accessible_team_ids;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(shaped)::jsonb ORDER BY shaped.created_date DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      wo.id,
      case when v_is_admin then wo.title else repair_desk.service_text(wo.title) end as title,
      case when v_is_admin then wo.description else repair_desk.service_text(wo.description) end as description,
      wo.status,
      wo.priority,
      wo.assignee_name,
      t.name AS team_name,
      eq.name AS equipment_name,
      wo.created_date,
      wo.due_date,
      wo.completed_date,
      wo.estimated_hours,
      wo.has_pm
    FROM public.work_orders wo
    LEFT JOIN public.equipment eq ON eq.id = wo.equipment_id
    LEFT JOIN public.teams t ON t.id = eq.team_id
    WHERE wo.organization_id = p_organization_id
      AND eq.organization_id = p_organization_id
      AND (v_is_admin OR service_passport.is_live_equipment(eq.id))
      AND (v_team_ids IS NULL OR eq.team_id = ANY (v_team_ids))
      AND (p_status IS NULL OR wo.status::text = p_status)
      AND (p_team_id IS NULL OR eq.team_id = p_team_id)
      AND (p_priority IS NULL OR wo.priority::text = p_priority)
      AND (p_date_from IS NULL OR wo.created_date >= p_date_from)
      AND (p_date_to IS NULL OR wo.created_date <= p_date_to)
    ORDER BY wo.created_date DESC
    LIMIT v_limit
  ) shaped;

  RETURN (
    SELECT COALESCE(jsonb_agg(
      (
        SELECT jsonb_object_agg(key, value)
        FROM jsonb_each(row_obj)
        WHERE key = ANY (p_columns || ARRAY['id']::text[])
      )
    ), '[]'::jsonb)
    FROM jsonb_array_elements(v_rows) AS row_obj
  );
END;
$$;
