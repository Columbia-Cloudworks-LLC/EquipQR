-- Existing records are deliberately unclassified. Teams and invoice customers
-- are not ownership evidence, and maintenance status is an independent axis.
create type public.equipment_ownership as enum ('customer','shop');
create type public.equipment_use as enum ('resale_inventory','rental_fleet','rental_and_resale','shop_use');
create type public.equipment_kind as enum ('off_road','motor_vehicle','trailer','attachment','other');
alter table public.equipment
  add column ownership_type public.equipment_ownership,
  add column asset_classification public.equipment_use,
  add column equipment_kind public.equipment_kind,
  add constraint equipment_owner_and_use check (
    (ownership_type is not distinct from 'shop') = (asset_classification is not null)
  );

create table public.equipment_classification_history (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  ownership_type public.equipment_ownership,
  asset_classification public.equipment_use,
  equipment_kind public.equipment_kind,
  changed_by uuid,
  changed_at timestamptz not null default clock_timestamp()
);
create index classification_by_machine on public.equipment_classification_history
  (organization_id,equipment_id,changed_at desc);
create index classification_by_equipment on public.equipment_classification_history (equipment_id);
alter table public.equipment_classification_history enable row level security;
revoke all on public.equipment_classification_history from public,anon,authenticated;
grant select on public.equipment_classification_history to authenticated;
create policy read_machine_classification on public.equipment_classification_history
  for select to authenticated using (exists (
    select 1 from public.equipment e where e.id=equipment_classification_history.equipment_id
      and e.organization_id=equipment_classification_history.organization_id
  ));

-- The parent write already passed equipment RLS. Clients cannot write the history.
create function repair_desk.log_equipment_classification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' and new.ownership_type is null and new.equipment_kind is null then return new; end if;
  if tg_op='UPDATE' then
    if (new.ownership_type,new.asset_classification,new.equipment_kind) is not distinct from
       (old.ownership_type,old.asset_classification,old.equipment_kind) then return new; end if;
    if old.service_released_at is not null then raise exception 'Released equipment is archived.'; end if;
  end if;
  insert into public.equipment_classification_history
    (organization_id,equipment_id,ownership_type,asset_classification,equipment_kind,changed_by)
  values(new.organization_id,new.id,new.ownership_type,new.asset_classification,new.equipment_kind,auth.uid());
  return new;
end $$;
revoke all on function repair_desk.log_equipment_classification() from public,anon,authenticated;
create trigger track_equipment_classification after insert or update of ownership_type,asset_classification,equipment_kind
  on public.equipment for each row execute function repair_desk.log_equipment_classification();

-- Keep customer-facing estimate lines unchanged. Private context is captured
-- at issue time, never copied to a public approval link or service passport.
alter table repair_desk.estimates add column billing_context jsonb,
  add column charge_sources jsonb not null default '[]';

create table repair_desk.scope_reviews (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  work_order_id uuid not null references public.work_orders on delete cascade,
  snapshot jsonb not null,
  evidence text not null check (length(btrim(evidence)) between 5 and 1000),
  reviewed_by uuid not null,
  reviewed_at timestamptz not null default clock_timestamp()
);
create index scope_reviews_by_order on repair_desk.scope_reviews(work_order_id,organization_id,id desc);
create index scope_reviews_by_shop on repair_desk.scope_reviews(organization_id);
alter table repair_desk.scope_reviews enable row level security;
revoke all on repair_desk.scope_reviews from public,anon,authenticated;

create function repair_desk.billing_context(org uuid, job uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('machine',e.id,'team',e.team_id,'customer',e.customer_id,
    'teamCustomer',t.customer_id,'destination',repair_desk.paper_destination(org,e.team_id)-'payer')
  from public.work_orders w join public.equipment e on e.id=w.equipment_id and e.organization_id=org
    left join public.teams t on t.id=e.team_id and t.organization_id=org
  where w.id=job and w.organization_id=org
$$;

-- A line is one occurrence, not a sum or a set. Ignore only case, whitespace
-- and order. Duplicate lines, quantities, prices and substitutions all matter.
create function repair_desk.scope_lines(lines jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(item order by item),'[]') from (
    select jsonb_build_array(lower(btrim(regexp_replace(l->>'description','[[:space:]]+',' ','g'))),
      l->'quantity',l->'cents') item from jsonb_array_elements(lines) l
  ) entries
$$;

create function repair_desk.scope_status(org uuid, job uuid, doc jsonb default null, slip uuid default null)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  latest repair_desk.estimates;
  signed repair_desk.estimates;
  decision repair_desk.scope_reviews;
  proposed jsonb;
  source_rows jsonb;
  party jsonb;
  current_snapshot jsonb;
  why text;
  assessment_state text;
  amount bigint;
begin
  if job is null then return null; end if;
  select * into latest from repair_desk.estimates where organization_id=org and work_order_id=job
    order by revision desc limit 1;
  if not found then return null; end if;
  select * into signed from repair_desk.estimates where organization_id=org and work_order_id=job
    and state='approved' order by revision desc limit 1;
  party:=repair_desk.billing_context(org,job);
  if party is null then raise exception 'Work order unavailable'; end if;

  if doc is null then
    select coalesce(jsonb_agg(jsonb_build_object('description',c.description,'quantity',c.quantity,
      'cents',c.unit_price_cents) order by c.id),'[]'),coalesce(sum(c.total_price_cents),0)
      into proposed,amount from public.work_order_costs c where c.work_order_id=job;
  else
    -- Drafts can be incomplete. Normalize minutes and preserve negative credits.
    select coalesce(jsonb_agg(jsonb_build_object(
      'description',l->>'description','quantity',case when l->>'kind' in ('labor','travel')
        then (l->>'quantity')::numeric/60 else (l->>'quantity')::numeric end,
      'cents',case when l->>'kind'='credit' then -(l->>'priceCents')::numeric
        else (l->>'priceCents')::numeric end) order by pos),'[]')
    into proposed from jsonb_array_elements(doc->'lines') with ordinality as rows(l,pos)
    where l->>'usage' is distinct from 'restock' and l->>'waived' is distinct from 'true';
    select case when count(*)=count(l->>'cents') then sum(round((l->>'quantity')::numeric*(l->>'cents')::numeric)) end
      into amount from jsonb_array_elements(proposed) l;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'part',c.inventory_item_id,
      'label',lower(btrim(regexp_replace(c.description,'[[:space:]]+',' ','g'))),
      'quantity',c.quantity,'cents',c.unit_price_cents) order by c.id),'[]')
    into source_rows from public.work_order_costs c where c.work_order_id=job
      and exists(select from jsonb_array_elements(signed.charge_sources) src where src->>'id'=c.id::text);

  why:=case
    when signed.id is null then 'unsigned'
    when signed.billing_context is null then 'legacy'
    when signed.billing_context is distinct from party then 'payer'
    when (select jsonb_agg(src-'quantity'-'label'-'cents' order by src->>'id')
          from jsonb_array_elements(signed.charge_sources) src)
      is distinct from (select jsonb_agg(src-'quantity'-'label'-'cents' order by src->>'id')
          from jsonb_array_elements(source_rows) src) then 'source'
    when signed.charge_sources<>source_rows then 'lines'
    -- A paper item with an identical display name and price may still be a
    -- different part. Require one matching stock reference per copied part.
    when doc is not null and exists (
      select src->>'part',src->>'label',src->'quantity',src->'cents'
        from jsonb_array_elements(signed.charge_sources) src where src->>'part' is not null
      except all
      select l->>'itemId',lower(btrim(regexp_replace(l->>'description','[[:space:]]+',' ','g'))),
        l->'quantity',l->'priceCents' from jsonb_array_elements(doc->'lines') l
        where l->>'usage' in ('prior','stock') and l->>'waived' is distinct from 'true'
    ) then 'source'
    when amount is distinct from signed.total or
      repair_desk.scope_lines(signed.lines)<>repair_desk.scope_lines(proposed) then 'lines'
    end;
  current_snapshot:=jsonb_build_object('latest',latest.revision,'state',latest.state,'signed',signed.revision,
    'party',party,'lines',repair_desk.scope_lines(proposed),'sources',source_rows,'slip',slip,
    'costs',(select jsonb_agg(jsonb_build_array(c.id,c.inventory_item_id,c.description,c.quantity,c.unit_price_cents)
      order by c.id) from public.work_order_costs c where c.work_order_id=job and doc is null),
    'paperItems',(select jsonb_agg(jsonb_build_array(l->'kind',l->'itemId',l->'unit',l->'usage',l->'priorId',
      l->'quantity',l->'priceCents',l->'description',l->'waived') order by pos)
      from jsonb_array_elements(doc->'lines') with ordinality as rows(l,pos)));
  current_snapshot:=jsonb_strip_nulls(current_snapshot);
  if why is not null then
    select * into decision from repair_desk.scope_reviews r where r.organization_id=org
      and r.work_order_id=job and r.snapshot=current_snapshot order by id desc limit 1;
  end if;
  assessment_state:=case when why is null then 'matched' when decision.id is not null then 'resolved' else 'review' end;
  return jsonb_strip_nulls(jsonb_build_object('state',assessment_state,'reason',why,
    'latestRevision',latest.revision,'latestState',repair_desk.summary(latest)->>'state',
    'revision',signed.revision,'total',signed.total,'lines',signed.lines,'decidedAt',signed.decided_at,
    'reviewedAt',decision.reviewed_at,'proposedCents',amount,
    'evidence',case when public.is_org_admin(auth.uid(),org) then decision.evidence end,
    'key',md5(current_snapshot::text),'snapshot',current_snapshot));
end $$;

-- Only server-computed snapshots are retained. A stale form cannot resolve
-- changes in another tab or authorize another ticket, customer or slip.
create function repair_desk.resolve_scope(org uuid,job uuid,params jsonb,doc jsonb default null,slip uuid default null)
returns void language plpgsql set search_path = '' as $$
declare
  assessment jsonb;
  note text:=regexp_replace(params->>'evidence','^[[:space:]]+|[[:space:]]+$','','g');
begin
  if auth.uid() is null or public.is_org_admin(auth.uid(),org) is not true then
    raise exception 'Shop administrator required' using errcode='42501';
  end if;
  perform from public.work_orders where organization_id=org and id=job for update;
  assessment:=repair_desk.scope_status(org,job,doc,slip);
  if assessment->>'state' is distinct from 'review' or assessment->>'key' is distinct from params->>'key'
      or jsonb_typeof(params->'evidence') is distinct from 'string' or length(note) not between 5 and 1000 then
    raise exception 'Check the current charges and record fresh approval evidence.';
  end if;
  insert into repair_desk.scope_reviews(organization_id,work_order_id,snapshot,evidence,reviewed_by)
    values(org,job,assessment->'snapshot',note,auth.uid());
end $$;

create function repair_desk.require_scope(org uuid,job uuid,doc jsonb default null,slip uuid default null)
returns void language plpgsql set search_path = '' as $$
begin
  if repair_desk.scope_status(org,job,doc,slip)->>'state'='review' then
    raise exception 'Review repair approval before invoicing. Check the signed scope and current charges.';
  end if;
end $$;

revoke all on function repair_desk.billing_context(uuid,uuid), repair_desk.scope_lines(jsonb),
  repair_desk.scope_status(uuid,uuid,jsonb,uuid), repair_desk.resolve_scope(uuid,uuid,jsonb,jsonb,uuid),
  repair_desk.require_scope(uuid,uuid,jsonb,uuid) from public,anon,authenticated;

create or replace function repair_desk.issue(ticket public.work_orders, payload jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  entry jsonb;
  item text;
  qty numeric;
  price integer;
  amount bigint := 0;
  linked uuid[]:='{}';
  source_id uuid;
  details jsonb := '[]';
  description text := btrim(payload->>'scope');
  latest repair_desk.estimates;
  secret text := encode(extensions.gen_random_bytes(32),'hex');
begin
  if jsonb_typeof(payload->'scope') is distinct from 'string' or length(description) not between 1 and 1500
     or jsonb_typeof(payload->'lines') is distinct from 'array'
     or jsonb_array_length(payload->'lines') not between 1 and 60 then
    raise exception 'Provide a scope and 1 to 60 items';
  end if;
  -- Rebuild every line and compute totals using the same rounding as work_order_costs.
  for entry in select * from jsonb_array_elements(payload->'lines') loop
    item := btrim(entry->>'description');
    if jsonb_typeof(entry->'description') is distinct from 'string' or length(item) not between 1 and 300
      or jsonb_typeof(entry->'quantity') is distinct from 'number'
      or jsonb_typeof(entry->'cents') is distinct from 'number' then
      raise exception 'Invalid estimate item';
    end if;
    qty := (entry->>'quantity')::numeric;
    price := (entry->>'cents')::integer;
    if qty not between 0.01 and 99999.99 or qty <> round(qty,2) or price not between 0 and 99999999 then
      raise exception 'Invalid quantity or price';
    end if;
    if entry->>'sourceId' is not null then
      source_id:=(entry->>'sourceId')::uuid;
      if source_id=any(linked) or not exists(
        select from public.work_order_costs c where c.id=source_id and c.work_order_id=ticket.id
        and c.quantity=qty and c.unit_price_cents=price and btrim(c.description)=item
      ) then raise exception 'Saved charges changed. Copy and check them again.'; end if;
      linked:=array_append(linked,source_id);
    end if;
    amount := amount + round(qty*price);
    details := details || jsonb_build_object('description',item,'quantity',qty,'cents',price);
  end loop;
  if amount not between 1 and 2147483647 then raise exception 'Invalid estimate total'; end if;
  select * into latest from repair_desk.estimates where work_order_id=ticket.id
    order by revision desc limit 1;
  if (payload->>'revision')::integer is distinct from coalesce(latest.revision,0)
    or latest.state='pending' and latest.expires_at>now() then
    raise exception 'Review the latest estimate before issuing a revision';
  end if;
  update repair_desk.estimates set link_hash=null,state='withdrawn',withdrawn_by=auth.uid()
    where work_order_id=ticket.id and state='pending';
  insert into repair_desk.estimates(organization_id,work_order_id,revision,issued_by,
    shop,scope,lines,total,link_hash,billing_context,charge_sources)
  select ticket.organization_id,ticket.id,coalesce(latest.revision,0)+1,auth.uid(),
    o.name,description,details,amount,extensions.digest(secret,'sha256'),
    repair_desk.billing_context(ticket.organization_id,ticket.id),
    coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'part',c.inventory_item_id,
      'label',lower(btrim(regexp_replace(c.description,'[[:space:]]+',' ','g'))),
      'quantity',c.quantity,'cents',c.unit_price_cents) order by c.id)
      from public.work_order_costs c where c.work_order_id=ticket.id and c.id=any(linked)),'[]')
    from public.organizations o where o.id=ticket.organization_id;
  return secret;
end $$;

create or replace function repair_desk.manage_repairs(p_org uuid,p_action text,p_ticket uuid,p_params jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ticket public.work_orders;
  tiers jsonb;
  cores jsonb;
  estimates jsonb;
  secret text;
  locked boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_action='pricing' and public.can_access_inventory(p_org,auth.uid()) then
    return coalesce((select p.tiers from repair_desk.pricing p where organization_id=p_org),'[]');
  end if;
  if public.is_org_admin(auth.uid(),p_org) is not true then raise exception 'Shop administrator required'; end if;
  if p_action in ('desk','save_pricing') then
    if p_action='save_pricing' then perform repair_desk.save_pricing(p_org,p_params); end if;
    select p.tiers into tiers from repair_desk.pricing p where organization_id=p_org;
  else
    if p_action='order' then
      select * into ticket from public.work_orders where id=p_ticket and organization_id=p_org;
    else
      select * into ticket from public.work_orders where id=p_ticket and organization_id=p_org for update;
    end if;
    if not found then raise exception 'Work order unavailable'; end if;
    locked := ticket.status in ('completed','cancelled') or exists (
      select 1 from service_passport.custody c where c.equipment_id=ticket.equipment_id
        and (c.released_at is not null or c.scheduled_at<=clock_timestamp()));
    if p_action='issue' then
      if locked then raise exception 'Work order closed'; end if;
      secret := repair_desk.issue(ticket,p_params);
    elsif p_action='withdraw' then
      update repair_desk.estimates set link_hash=null,state='withdrawn',withdrawn_by=auth.uid()
        where work_order_id=ticket.id and organization_id=p_org
          and revision=(p_params->>'revision')::integer and state='pending';
      if not found then raise exception 'Estimate already closed'; end if;
    elsif p_action='resolve_scope' then
      if ticket.status='cancelled' or not service_passport.is_live_equipment(ticket.equipment_id) then
        raise exception 'Work order unavailable';
      end if;
      perform repair_desk.resolve_scope(p_org,p_ticket,p_params);
    elsif p_action='core' then
      perform repair_desk.track_core(ticket,p_params);
    elsif p_action is distinct from 'order' then
      raise exception 'Unknown action';
    end if;
    select jsonb_agg(repair_desk.summary(e) order by revision desc) into estimates
      from repair_desk.estimates e where work_order_id=ticket.id and organization_id=p_org;
  end if;
  select jsonb_agg(jsonb_build_object(
      'id',c.id,'part',c.part,'vendor',c.vendor,'cents',c.cents,'due',c.due,
      'stage',c.stage,'changedAt',c.changed_at,'ticket',w.id,'title',w.title)
      order by c.due,c.id) into cores
    from repair_desk.cores c join public.work_orders w on w.id=c.work_order_id and w.organization_id=p_org
    where c.organization_id=p_org and case when ticket.id is null then c.stage<3 else c.work_order_id=ticket.id end;
  return jsonb_build_object('estimates',coalesce(estimates,'[]'),'cores',coalesce(cores,'[]'),
    'approval',repair_desk.scope_status(p_org,ticket.id)-'snapshot',
    'locked',coalesce(locked,false),'tiers',coalesce(tiers,'[]'),'token',secret);
end $$;

create or replace function repair_desk.guard_older_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform from public.work_orders w where w.organization_id=new.scope_id and w.id=new.actor_id for update;
  if exists(select from repair_desk.slips s where s.organization_id=new.scope_id and s.reserved_job=new.actor_id) then
    raise exception 'Finish or check this invoice in Finished Paperwork.';
  end if;
  perform repair_desk.require_scope(new.scope_id,new.actor_id);
  return new;
end $$;

create or replace function repair_desk.paper_summary(s repair_desk.slips)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'approval',case when s.state in ('draft','held','ready') and s.paper->>'disposition'='invoice'
      and s.reserved_job is not null and (public.is_org_admin(auth.uid(),s.organization_id)
        or exists(select from repair_desk.paper_settings ps where ps.organization_id=s.organization_id
          and ps.settings->'grants' @> jsonb_build_array(jsonb_build_object(
            'userId',auth.uid(),'teamIds',jsonb_build_array(s.team_id),'invoice',true))))
      then repair_desk.scope_status(s.organization_id,s.reserved_job,s.paper,s.id)-'snapshot' end,
    'id',s.id,'revision',s.revision,'state',s.state,'workOrderId',s.job_id,
    'totalCents',s.total_cents,'moves',s.moves,'invoice',
      (s.receipt-array['hasTaxableLines','currentTotalCents','currentTaxCents','amountsCheckedAt','amountsChanged','syncIssue'])
      || jsonb_build_object('payer',s.claim->>'payer','hasTaxableLines',
          case when jsonb_typeof(s.claim#>'{expected,hasTaxableLines}')='boolean'
            then s.claim#>'{expected,hasTaxableLines}' end)
      || coalesce((select jsonb_build_object(
          'status',w.invoice_status,'balanceCents',w.invoice_balance_cents,
          'lastCheck',w.invoice_last_checked_at,'lastChange',w.invoice_last_synced_at,
          'sentAt',w.invoice_sent_at,'paidAt',w.invoice_paid_at,
          'currentTotalCents',a.total_cents,'currentTaxCents',a.tax_cents,'amountsCheckedAt',a.checked_at,
          'amountsChanged',case when a.checked_at is not null then
            (a.total_cents,a.tax_cents) is distinct from
              ((s.receipt->>'totalCents')::integer,(s.receipt->>'taxCents')::integer) end,
          'syncIssue',w.invoice_sync_error is not null or
            (a.checked_at is null and w.invoice_last_checked_at>s.updated_at))
        from public.work_orders w left join repair_desk.invoice_amount_checks a
          on a.work_order_id=w.id and a.organization_id=w.organization_id
          and a.invoice_id=w.quickbooks_invoice_id and a.realm_id=w.quickbooks_realm_id
          and a.invoice_number=w.quickbooks_invoice_number and a.environment=w.quickbooks_invoice_environment
          and a.revision is not distinct from w.quickbooks_sync_token
          and a.modified is not distinct from w.quickbooks_modified_at
          and a.checked_at=w.invoice_last_checked_at and w.invoice_sync_error is null
        where w.organization_id=s.organization_id and w.id=s.job_id
          and w.quickbooks_invoice_id=s.receipt->>'id' and w.quickbooks_realm_id=s.receipt->>'realmId'
          and w.quickbooks_invoice_number=s.receipt->>'number' and w.quickbooks_invoice_environment=s.receipt->>'environment'),
        '{"syncIssue":true}'::jsonb),
    'owner',s.owner_label,'failure',s.failure,
    'updatedAt',s.updated_at)) || jsonb_build_object('paper',s.paper,'corrections',coalesce((
      select jsonb_agg(jsonb_build_object('at',e.happened_at,'reason',e.evidence->>'reason',
        'moves',e.evidence->'moves') order by e.id)
      from repair_desk.paper_events e where e.organization_id=s.organization_id and e.slip_id=s.id
        and e.action='reverse'),'[]'::jsonb))
$$;

create or replace function repair_desk.finished_paperwork(p_organization_id uuid, p_action text, p_params jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid:=auth.uid();
  config jsonb;
  rights jsonb;
  s repair_desk.slips;
  stock_only boolean:=p_action='issue';
begin
  if actor is null then raise exception 'Sign in first.' using errcode='42501'; end if;
  select settings into config from repair_desk.paper_settings where organization_id=p_organization_id for share;
  if not found then config:='{"enabled":false,"reviewer":"Owner","grants":[],"units":[]}'; end if;
  rights:=repair_desk.paper_access(p_organization_id,actor,config);
  if p_action='access' then return to_jsonb(rights is not null); end if;
  if rights is null then raise exception 'Paperwork access required.' using errcode='42501'; end if;
  if p_action='desk' then return repair_desk.paper_desk(p_organization_id,actor,rights,config); end if;
  if p_action='configure' then
    if rights->>'admin' is distinct from 'true' then raise exception 'Only an owner can set up paperwork.' using errcode='42501'; end if;
    perform repair_desk.check_settings(p_organization_id,p_params->'settings');
    config:=repair_desk.bind_paper_approvals(p_organization_id,p_params->'settings',config);
    insert into repair_desk.paper_settings(organization_id,settings,changed_by)
      values(p_organization_id,config,actor)
      on conflict(organization_id) do update set settings=excluded.settings,changed_by=actor,changed_at=clock_timestamp();
    insert into repair_desk.paper_events(organization_id,actor,action,evidence) values(p_organization_id,actor,'configure',config);
    return repair_desk.paper_visible_settings(p_organization_id,actor,rights,config);
  end if;
  if config->>'enabled' is distinct from 'true' then raise exception 'Enable paperwork first.' using errcode='42501'; end if;
  if p_action='match' then return repair_desk.match_papers(p_organization_id,actor,rights,config,p_params); end if;
  if p_action='save' then return repair_desk.save_paper(p_organization_id,actor,rights,config,p_params); end if;
  if p_action in ('issue','commit','reverse','resolve_scope') then
    select * into s from repair_desk.slips where organization_id=p_organization_id and id=(p_params->>'id')::uuid for update;
    if not found or not repair_desk.can_read_paper(s,actor,rights) then
      raise exception 'Paper unavailable.' using errcode='42501';
    end if;
    if p_action in ('issue','reverse') and rights->>'issueStock' is distinct from 'true' then
      raise exception 'Stock access required.' using errcode='42501';
    end if;
    if p_action='resolve_scope' then
      if rights->>'admin' is distinct from 'true' or s.state not in ('draft','held','ready')
        or s.paper->>'disposition' is distinct from 'invoice' or s.reserved_job is null
        or (p_params->>'revision')::integer is distinct from s.revision then
        raise exception 'The shop owner must review the current paper.';
      end if;
      perform repair_desk.resolve_scope(p_organization_id,s.reserved_job,p_params,s.paper,s.id);
      return repair_desk.paper_summary(s);
    end if;
    if p_action='reverse' then
      return repair_desk.reverse_paper_issue(s,actor,p_params);
    end if;
    if not stock_only and s.paper->>'disposition'='invoice' then
      raise exception 'Review and confirm the invoice first.';
    end if;
    if (stock_only and jsonb_array_length(s.moves)>0) or (not stock_only and s.state in ('internal','billed')) then
      return repair_desk.paper_summary(s);
    end if;
    if (p_params->>'revision')::integer is distinct from s.revision then
      raise exception 'Reload the latest paper before recording it.';
    end if;
    return repair_desk.paper_summary(repair_desk.record_paper(s,actor,config,rights,stock_only));
  end if;
  raise exception 'Unknown paperwork action.';
end $$;

create or replace function repair_desk.record_paper(s repair_desk.slips, actor uuid, config jsonb, rights jsonb, stock_only boolean)
returns repair_desk.slips language plpgsql set search_path = '' as $$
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
    insert into public.work_order_status_history(work_order_id,new_status,changed_by,changed_at,reason,is_historical_creation)
    values(job,'completed',actor,dated,'Completion reported on paper '||(doc->>'reference'),true);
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

create or replace function public.paperwork_invoice(p_action text,p_org uuid,p_id uuid,p_actor uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  config jsonb;
  rights jsonb;
  s repair_desk.slips;
  payer jsonb;
  acquired boolean:=false;
  proof jsonb:=p_data->'receipt';

begin
  -- Service-only preflight for direct export. Validate the exact rows used to
  -- build the provider payload, including any labor inferred from notes.
  if p_action='ticket_scope' then
    if not exists(select from public.organization_members m where m.organization_id=p_org and m.user_id=p_actor
        and m.status='active' and m.role in ('owner','admin')) then
      raise exception 'Shop administrator required' using errcode='42501';
    end if;
    perform from public.work_orders w where w.organization_id=p_org and w.id=p_id for update;
    if not found then raise exception 'Work order unavailable'; end if;
    if not exists(select from repair_desk.estimates e where e.organization_id=p_org and e.work_order_id=p_id)
      then return '{"basis":"ticket"}'::jsonb; end if;
    perform repair_desk.require_scope(p_org,p_id);
    if repair_desk.billing_context(p_org,p_id)#>>'{destination,customerId}' is distinct from p_data->>'customerId'
      or repair_desk.billing_context(p_org,p_id)#>>'{destination,realmId}' is distinct from p_data->>'realmId'
      or (p_data->>'subtotalCents')::numeric is distinct from
        (select coalesce(sum(c.total_price_cents),0) from public.work_order_costs c where c.work_order_id=p_id)
      or (select jsonb_agg(l order by l->>'id') from jsonb_array_elements(p_data->'lines') l)
        is distinct from (select jsonb_agg(jsonb_build_object('id',c.id,'description',c.description,
          'quantity',c.quantity,'cents',c.unit_price_cents,'part',c.inventory_item_id) order by c.id)
          from public.work_order_costs c where c.work_order_id=p_id)
    then raise exception 'Check the repair charges, labor and payer against the approval before invoicing.'; end if;
    return jsonb_build_object('basis','estimate','approvalKey',repair_desk.scope_status(p_org,p_id)->>'key');
  end if;
  if p_action='readiness' then
    if not exists(select from public.organization_members m where m.organization_id=p_org and m.user_id=p_actor
        and m.status='active' and m.role in ('owner','admin'))
      or not exists(select from public.teams t where t.organization_id=p_org and t.id=p_id) then
      raise exception 'Shop readiness requires a shop administrator.' using errcode='42501';
    end if;
    return repair_desk.paper_payer(p_org,p_id);
  end if;
  select settings into config from repair_desk.paper_settings where organization_id=p_org for share;
  rights:=repair_desk.paper_access(p_org,p_actor,config);
  if config->>'enabled' is distinct from 'true' or rights->>'invoice' is distinct from 'true' then
    raise exception 'Invoice access required.' using errcode='42501';
  end if;
  select * into s from repair_desk.slips where id=p_id and organization_id=p_org for update;
  if not found or not repair_desk.can_read_paper(s,p_actor,rights) then
    raise exception 'Paper unavailable.' using errcode='42501';
  end if;
  if s.paper->>'disposition' is distinct from 'invoice' then raise exception 'This paper does not need an invoice.'; end if;
  payer:=repair_desk.paper_payer(p_org,s.team_id);
  if s.claim is not null then
    payer:=jsonb_build_object('customerId',s.claim->>'customerId','payer',s.claim->>'payer');
  end if;

  if p_action in ('issue','ready') and s.state in ('draft','ready') then
    if (p_data->>'revision')::integer is distinct from s.revision then raise exception 'Review the latest paper.'; end if;
    if p_action='issue' and nullif(btrim(p_data->>'reason'),'') is null then raise exception 'Missing invoice issue.'; end if;
    update repair_desk.slips set failure=case when p_action='issue' then left(p_data->>'reason',500) end
      where id=p_id returning * into strict s;
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(p_org,p_id,p_actor,'review_'||p_action,jsonb_build_object('revision',s.revision,'reason',s.failure));
  elsif p_action in ('review','claim') and s.state in ('draft','ready') then
    if (p_data->>'revision')::integer is distinct from s.revision then raise exception 'Review the latest paper.'; end if;
    if nullif(btrim(payer->>'customerId'),'') is null or nullif(btrim(payer->>'payer'),'') is null then
      raise exception 'Link a QuickBooks customer to this team first.';
    end if;
    if s.payer_binding is distinct from repair_desk.paper_destination(p_org,s.team_id) then
      raise exception 'The connected payer or company changed. Check the new match and confirm it again.';
    end if;
    if s.reserved_job is not null then
      perform from public.work_orders where organization_id=p_org and id=s.reserved_job for update;
      perform repair_desk.require_scope(p_org,s.reserved_job,s.paper,s.id);
    end if;
    if s.state='draft' then
      s.total_cents:=repair_desk.paper_total(s,config,rights,false);
    else
      perform from public.work_orders w join public.equipment e on e.id=w.equipment_id
        where w.id=s.job_id and w.organization_id=p_org and w.status='completed'
          and w.quickbooks_invoice_id is null and e.organization_id=p_org and e.team_id=s.team_id for update;
      if not found then raise exception 'Check the original job before invoicing.'; end if;
    end if;
    if p_action='claim' then
      if nullif(p_data->>'fingerprint','') is null or coalesce(p_data->>'environment','') not in ('sandbox','production')
        or (p_data->'expected'->>'subtotalCents')::integer is distinct from s.total_cents
        or ((s.paper->>'ceilingCents') is not null and coalesce((s.paper->>'ceilingIncludesTax')::boolean,true)
          and (p_data->'expected'->>'totalCents' is null or (p_data->'expected'->>'totalCents')::integer>(s.paper->>'ceilingCents')::integer))
        or p_data->>'customerId' is distinct from payer->>'customerId'
        or p_data->>'payer' is distinct from payer->>'payer'
        or not exists(select from public.quickbooks_credentials c where c.organization_id=p_org
          and c.realm_id=p_data->>'realmId' for share) then
        raise exception 'The invoice or connected company changed. Review it again.';
      end if;
      if s.state='draft' then s:=repair_desk.record_paper(s,p_actor,config,rights,false); end if;
      update repair_desk.slips set state='pending',claim=p_data,failure=null,next_check_at=null,revision=revision+1,updated_at=clock_timestamp()
        where id=p_id returning * into strict s;
      acquired:=true;
    end if;
  elsif p_action in ('finish','uncertain','rejected') then
    if s.state not in ('pending','check','posted') or s.claim is null
      or s.claim->>'fingerprint' is distinct from p_data->>'fingerprint' then
      raise exception 'No matching invoice submission.';
    end if;
    if s.state='posted' then
      if p_action='finish' and proof is distinct from s.receipt then raise exception 'Different receipt already recorded.'; end if;
    elsif p_action='finish' then
      if nullif(proof->>'id','') is null or nullif(proof->>'number','') is null
        or proof->>'realmId' is distinct from s.claim->>'realmId'
        or proof->>'environment' is distinct from s.claim->>'environment'
        or (proof->>'taxCents')::integer<0
        or (proof->>'totalCents')::integer-(proof->>'taxCents')::integer is distinct from s.total_cents
        or (coalesce((s.paper->>'ceilingIncludesTax')::boolean,true)
          and (proof->>'totalCents')::integer>(s.paper->>'ceilingCents')::integer)
        or jsonb_typeof(p_data->'lineIds') is distinct from 'object' then
        raise exception 'The receipt does not match the reviewed invoice.';
      end if;
      if public.reflect_invoice(p_org,proof->>'realmId',proof->>'id',s.job_id,jsonb_build_object(
        'status','draft','number',proof->>'number','balance',proof->'totalCents','environment',proof->>'environment',
        'due',s.paper->>'dueDate','revision',p_data->>'syncToken','modified',p_data->>'lastUpdatedTime',
        'details',jsonb_build_object('invoice_date',s.paper->>'invoiceDate','due_date',s.paper->>'dueDate',
          'service_dates',(select jsonb_object_agg(k,s.paper->>'serviceDate') from jsonb_object_keys(p_data->'lineIds') k),
          'qb_line_ids',(p_data->'lineIds') || jsonb_build_object('__realm_id',proof->>'realmId','__invoice_id',proof->>'id'))))<>1 then
        raise exception 'Check the existing invoice before linking a new receipt.';
      end if;
      insert into public.quickbooks_export_logs(organization_id,work_order_id,realm_id,quickbooks_invoice_id,
        quickbooks_invoice_number,quickbooks_environment,status,exported_at)
      values(p_org,s.job_id,proof->>'realmId',proof->>'id',proof->>'number',proof->>'environment','success',now());
      update repair_desk.slips set state='posted',receipt=proof,failure=null,next_check_at=null,revision=revision+1,updated_at=clock_timestamp()
        where id=p_id returning * into strict s;
    elsif s.state='pending' then
      -- Only an explicit provider rejection allows a later fresh review.
      -- A timeout or ambiguous response stays locked for read-only recovery.
      update repair_desk.slips set state=case when p_action='rejected' then 'ready' else 'check' end,
        claim=case when p_action='rejected' then null else claim end,
        failure=coalesce(nullif(left(p_data->>'reason',500),''),case when p_action='rejected'
          then 'QuickBooks declined this invoice. Correct the setup before reviewing again.'
          else 'The original invoice is unconfirmed. Check its status before retrying.' end),
        revision=revision+1,updated_at=clock_timestamp() where id=p_id returning * into strict s;
    end if;
  elsif p_action='status' or (p_action='claim' and s.state in ('pending','check','posted')) then
    null; -- Replays observe the existing claim, never acquire it.
  else
    raise exception 'Resolve holds or check the current submission first.';
  end if;
  if acquired or p_action in ('finish','uncertain','rejected') then
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(p_org,p_id,p_actor,p_action,jsonb_build_object('fingerprint',p_data->>'fingerprint','state',s.state,'receipt',s.receipt,'reason',s.failure));
  end if;
  return coalesce(payer,'{}') || jsonb_build_object('slip',repair_desk.paper_summary(s),'acquired',acquired,'claim',s.claim);
end $$;
