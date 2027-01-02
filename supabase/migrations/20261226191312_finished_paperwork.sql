-- Enter finished service without granting organization management, reopening a
-- repair or treating the person at the desk as the technician. The API has one
-- authenticated entry and a separate, server-only delivery boundary.
create table repair_desk.paper_settings (
  organization_id uuid primary key references public.organizations on delete cascade,
  settings jsonb not null,
  changed_by uuid not null,
  changed_at timestamptz not null default clock_timestamp()
);
create table repair_desk.slips (
  id uuid primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  team_id uuid,
  created_by uuid not null,
  revision integer not null default 1,
  paper jsonb not null,
  state text not null check (state in ('draft','held','ready','pending','posted','check','billed','internal')),
  owner_label text,
  -- A selected existing job is reserved while it is held. job_id is populated
  -- only once a stock issue or service commit has succeeded.
  reserved_job uuid unique,
  job_id uuid unique,
  total_cents integer,
  moves jsonb not null default '[]',
  claim jsonb,
  receipt jsonb,
  updated_at timestamptz not null default clock_timestamp(),
  check (job_id is null or reserved_job is not distinct from job_id)
);
create unique index unique_paper_reference on repair_desk.slips
  (organization_id, lower(btrim(paper->>'reference'))) where btrim(paper->>'reference') <> '';
create index slips_by_shop on repair_desk.slips(organization_id, updated_at desc);
create unique index unique_paper_invoice on repair_desk.slips
  (organization_id,(receipt->>'environment'),(receipt->>'realmId'),(receipt->>'id')) where receipt is not null;

-- Keep the paper trail on review decisions, including who cleared a hold.
create table repair_desk.paper_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  slip_id uuid,
  actor uuid not null,
  action text not null,
  evidence jsonb,
  happened_at timestamptz not null default clock_timestamp()
);
create index paper_events_by_slip on repair_desk.paper_events(organization_id,slip_id);
alter table repair_desk.paper_settings enable row level security;
alter table repair_desk.slips enable row level security;
alter table repair_desk.paper_events enable row level security;
revoke all on repair_desk.paper_settings, repair_desk.slips, repair_desk.paper_events from public,anon,authenticated;

-- Fix the previous routine's write to a nonexistent updated_at column. This
-- admin grant remains separate from the scoped right to record invoices.
create or replace function public.update_member_quickbooks_permission(
  p_organization_id uuid, p_target_user_id uuid, p_can_manage_quickbooks boolean
) returns table(success boolean,message text) language plpgsql security definer set search_path = '' as $$
declare target_role text;
begin
  if auth.uid() is null then raise exception 'User must be authenticated'; end if;
  perform from public.organization_members
    where user_id=auth.uid() and organization_id=p_organization_id and status='active' and role='owner'
    for share;
  if not found then raise exception 'Only organization owners can change QuickBooks permissions'; end if;
  select role into target_role from public.organization_members
    where user_id=p_target_user_id and organization_id=p_organization_id and status='active'
    for update;
  if target_role is null then raise exception 'Target user is not a member of this organization'; end if;
  if target_role='owner' then raise exception 'Cannot change QuickBooks permission for organization owner'; end if;
  if target_role<>'admin' then raise exception 'QuickBooks management can only be granted to admins'; end if;
  update public.organization_members set can_manage_quickbooks=p_can_manage_quickbooks
    where user_id=p_target_user_id and organization_id=p_organization_id;
  return query select true, case when p_can_manage_quickbooks
    then 'QuickBooks management permission granted' else 'QuickBooks management permission revoked' end;
end $$;

-- A removed employee must not inherit an old grant after rejoining.
create function repair_desk.drop_paper_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' or new.status<>'active' or new.organization_id<>old.organization_id or new.user_id<>old.user_id then
    update repair_desk.paper_settings s set
      settings=jsonb_set(s.settings,'{grants}',coalesce((
        select jsonb_agg(g) from jsonb_array_elements(s.settings->'grants') g
        where g->>'userId'<>old.user_id::text),'[]'::jsonb)), changed_at=clock_timestamp()
      where organization_id=old.organization_id and s.settings->'grants' @> jsonb_build_array(jsonb_build_object('userId',old.user_id));
  end if;
  return null;
end $$;
create trigger revoke_paper_access after delete or update of user_id,organization_id,status
  on public.organization_members for each row execute function repair_desk.drop_paper_grant();

create function repair_desk.check_settings(org uuid, config jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  entry jsonb;
  k text;
begin
  if jsonb_typeof(config->'enabled') is distinct from 'boolean'
     or jsonb_typeof(config->'reviewer') is distinct from 'string'
     or jsonb_typeof(config->'grants') is distinct from 'array'
     or jsonb_typeof(config->'units') is distinct from 'array'
     or (config->>'enabled'='true' and nullif(btrim(config->>'reviewer'),'') is null)
     or length(config::text)>500000 then
    raise exception 'Choose a fallback reviewer and complete the shop settings.';
  end if;
  foreach k in array array['laborCents','travelCents','mileageCents'] loop
    if config ? k and (jsonb_typeof(config->k)<>'number' or config->>k !~ '^[0-9]{1,9}$') then
      raise exception 'Shop rates must be whole cents.';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(config->'grants') g group by g->>'userId' having count(*)>1) then
    raise exception 'Choose just one grant for each employee.';
  end if;
  for entry in select value from jsonb_array_elements(config->'grants') loop
    if jsonb_typeof(entry->'userId') is distinct from 'string'
      or jsonb_typeof(entry->'teamIds') is distinct from 'array'
      or jsonb_typeof(entry->'createEquipment') is distinct from 'boolean'
      or jsonb_typeof(entry->'issueStock') is distinct from 'boolean'
      or jsonb_typeof(entry->'invoice') is distinct from 'boolean'
      or not exists (select from public.organization_members m where m.user_id::text=entry->>'userId'
        and m.organization_id=org and m.status='active' for share) then
      raise exception 'Choose an active employee and their allowed actions.';
    end if;
    if jsonb_array_length(entry->'teamIds')=0 or exists(
      select from jsonb_array_elements_text(entry->'teamIds') a
      where not exists(select from public.teams t where t.id::text=a and t.organization_id=org)) then
      raise exception 'Choose teams belonging to this shop.';
    end if;
  end loop;
  if exists(select from jsonb_array_elements(config->'units') r group by r->>'itemId',lower(btrim(r->>'unit')) having count(*)>1)
    or exists(select from jsonb_array_elements(config->'units') r group by r->>'itemId' having count(distinct lower(btrim(r->>'countUnit')))>1) then
    raise exception 'Use one count unit and one conversion per selling unit for each item.';
  end if;
  for entry in select value from jsonb_array_elements(config->'units') loop
    if jsonb_typeof(entry->'itemId') is distinct from 'string'
      or jsonb_typeof(entry->'unit') is distinct from 'string'
      or jsonb_typeof(entry->'countUnit') is distinct from 'string'
      or not exists(select from public.inventory_items i where i.id::text=entry->>'itemId' and i.organization_id=org)
      or nullif(btrim(entry->>'unit'),'') is null or nullif(btrim(entry->>'countUnit'),'') is null
      or jsonb_typeof(entry->'factor') is distinct from 'number'
      or (entry->>'factor')::numeric<=0 or (entry->>'factor')::numeric>1000000
      or (lower(btrim(entry->>'unit'))=lower(btrim(entry->>'countUnit')) and (entry->>'factor')::numeric<>1)
      or jsonb_typeof(entry->'priceCents') is distinct from 'number' or entry->>'priceCents' !~ '^[0-9]{1,9}$' then
      raise exception 'Verify stock item, selling unit, count unit, conversion and price.';
    end if;
  end loop;
end $$;

-- Match the exporter's customer-first lookup, including legacy team links.
create function repair_desk.paper_payer(org uuid, target uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('customerId', coalesce(c.quickbooks_customer_id,l.quickbooks_customer_id),
    'payer',case when c.quickbooks_customer_id is not null then coalesce(nullif(c.quickbooks_display_name,''), c.name) else l.display_name end)
  from public.teams t
  left join public.customers c on c.id=t.customer_id and c.organization_id=org and c.status='active'
  left join public.quickbooks_team_customers l on l.team_id=t.id and l.organization_id=org
  where t.id=target and t.organization_id=org
$$;

create function repair_desk.paper_access(org uuid, actor uuid, config jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  account text;
  access_row jsonb;
begin
  select role into account from public.organization_members
    where user_id=actor and organization_id=org and status='active' for share;
  if not found then return null; end if;
  if account='owner' then
    return jsonb_build_object('admin',true,'userId',actor,'teamIds',coalesce((
      select jsonb_agg(t.id) from public.teams t where t.organization_id=org),'[]'::jsonb),
      'invoice',true,'issueStock',true,'createEquipment',true);
  end if;
  if config->>'enabled' is distinct from 'true' then return null; end if;
  select g into access_row from jsonb_array_elements(config->'grants') g where g->>'userId'=actor::text;
  return access_row || '{"admin":false}'::jsonb;
end $$;

create function repair_desk.paper_summary(s repair_desk.slips)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',s.id,'revision',s.revision,'state',s.state,'workOrderId',s.job_id,
    'totalCents',s.total_cents,'moves',s.moves,'invoice',s.receipt,'owner',s.owner_label,
    'updatedAt',s.updated_at)) || jsonb_build_object('paper',s.paper,'corrections',coalesce((
      select jsonb_agg(jsonb_build_object('at',e.happened_at,'reason',e.evidence->>'reason',
        'moves',e.evidence->'moves') order by e.id)
      from repair_desk.paper_events e where e.organization_id=s.organization_id and e.slip_id=s.id
        and e.action='reverse'),'[]'::jsonb))
$$;

create function repair_desk.can_read_paper(s repair_desk.slips, actor uuid, rights jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(rights is not null and (rights->>'admin'='true' or
    (s.team_id is null and s.created_by=actor) or rights->'teamIds' ? s.team_id::text),false)
$$;

create function repair_desk.paper_desk(org uuid, actor uuid, rights jsonb, config jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  admin boolean := rights->>'admin'='true';
  can_move boolean := rights->>'issueStock'='true';
  teams jsonb := rights->'teamIds';
  result jsonb;
begin
  if not admin then
    config:=config || '{"grants":[]}'::jsonb;
    if not can_move then config:=config || '{"units":[]}'::jsonb; end if;
  end if;
  with machines as materialized (
    select e.* from public.equipment e
    where e.organization_id=org and teams ? e.team_id::text and service_passport.is_live_equipment(e.id)
  ), jobs as materialized (
    select w.id,w.equipment_id,w.title,w.completed_date from public.work_orders w
      join machines e on e.id=w.equipment_id
    where w.organization_id=org and w.status='completed' and w.quickbooks_invoice_id is null
      and not exists(select from public.quickbooks_export_logs x where x.work_order_id=w.id and x.status in ('pending','success'))
      and not exists(select from repair_desk.slips s where s.reserved_job=w.id and s.job_id is not null and s.state<>'held')
  ), stock as materialized (
    select i.* from public.inventory_items i where i.organization_id=org and can_move
      and (admin or config->'units' @> jsonb_build_array(jsonb_build_object('itemId',i.id)))
  )
  select jsonb_build_object(
    'admin',admin,'settings',config,'grant',rights-'admin',
    'teams',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',t.id,'name',t.name,
      'customerName',c.name,'payer',repair_desk.paper_payer(org,t.id)->>'payer')) order by t.name)
      from public.teams t left join public.customers c
        on c.id=t.customer_id and c.organization_id=org and c.status='active'
      where t.organization_id=org and teams ? t.id::text),'[]'),
    'equipment',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',e.id,'name',e.name,'serial',e.serial_number,'teamId',e.team_id,'model',e.model,
      'manufacturer',e.manufacturer,'meter',e.working_hours)) order by e.name) from machines e),'[]'),
    'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'equipmentId',j.equipment_id,
      'title',j.title,'serviceDate',j.completed_date::date) order by j.completed_date desc) from jobs j
      where j.completed_date is not null),'[]'),
    'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.name) order by p.name)
      from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=org and m.status='active' and (admin or m.role in ('owner','admin') or
        exists(select from public.team_members tm where tm.user_id=m.user_id and teams ? tm.team_id::text
          and tm.role in ('technician','manager')))),'[]'),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'sku',coalesce(i.sku,''),
      'location',coalesce(i.location,''),'available',i.quantity_on_hand) order by i.name) from stock i),'[]'),
    'priorIssues',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'workOrderId',j.id,'itemId',i.id,
        'quantity',-x.change_amount,'source',coalesce(i.location,''),'reference',j.title) order by x.created_at desc)
      from public.inventory_transactions x join stock i on x.inventory_item_id=i.id
        join jobs j on j.id=x.work_order_id
      where x.organization_id=org and x.change_amount<0 and x.transaction_type='work_order'
        and x.id not in (select (m->>'transactionId')::uuid from repair_desk.paper_events ev
          cross join lateral jsonb_array_elements(ev.evidence->'moves') m
          where ev.organization_id=org and ev.action='issue')),'[]'),
    'slips',coalesce((select jsonb_agg(repair_desk.paper_summary(s) order by s.updated_at desc)
      from repair_desk.slips s where s.organization_id=org and repair_desk.can_read_paper(s,actor,rights)),'[]')
  ) into result;
  return result;
end $$;

-- A saved association with an existing completed order must be in scope.
-- Serialise with any legacy export claim on that job. A title alone never links a job.
create function repair_desk.check_paper_job(org uuid,team uuid,paper jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  job uuid := nullif(paper->>'workOrderId','')::uuid;
  machine uuid := nullif(paper->>'equipmentId','')::uuid;
begin
  if team is not null and not exists(select from public.teams t where t.id=team and t.organization_id=org) then
    raise exception 'Choose a team in this shop.';
  end if;
  if machine is not null and not exists(select from public.equipment e where e.id=machine
      and e.organization_id=org and e.team_id=team and service_passport.is_live_equipment(e.id)) then
    raise exception 'The selected equipment does not belong to this team.';
  end if;
  if job is not null then
    perform from public.work_orders w where w.id=job and w.organization_id=org and w.equipment_id=machine
      and w.status='completed' and w.completed_date is not null and w.quickbooks_invoice_id is null for update;
    if not found or exists(select from public.quickbooks_export_logs x where x.work_order_id=job and x.status in ('success','pending'))
      or exists(select from public.mutation_receipts r where r.kind='qbo' and r.scope_id=org and r.actor_id=job) then
      raise exception 'Choose an unbilled completed work order without an earlier QuickBooks submission.';
    end if;
  end if;
end $$;

create function repair_desk.paper_stock_key(paper jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(l->>'id',l->>'itemId',l->>'quantity',l->>'stockQuantity',
    l->>'unit',l->>'source',l->>'kind') order by l->>'id'),'[]'::jsonb)
  from jsonb_array_elements(paper->'lines') l where l->>'usage'='stock'
$$;

create function repair_desk.save_paper(org uuid,actor uuid,rights jsonb,config jsonb,params jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  doc jsonb := '{"reference":"","customer":"","equipment":"","serial":"","serviceDate":"","author":"","notes":""}'::jsonb
    || (params->'paper');
  target uuid := (params->>'id')::uuid;
  team uuid := nullif(doc->>'teamId','')::uuid;
  prior repair_desk.slips;
  saved repair_desk.slips;
  held boolean;
  changed_hold boolean;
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
      'teamId','equipmentId','workOrderId','performerId','po','related','invoiceDate','dueDate','reviewNote']) k
      where doc ? k and jsonb_typeof(doc->k)<>'string')
    or exists(select from unnest(array['approvedCents','ceilingCents']) k
      where doc ? k and (jsonb_typeof(doc->k)<>'number' or doc->>k !~ '^-?[0-9]{1,10}$'))
    or (doc ? 'meter' and jsonb_typeof(doc->'meter')<>'number')
    or (doc ? 'approximate' and jsonb_typeof(doc->'approximate')<>'boolean')
    or (doc ? 'newEquipment' and exists(select from unnest(array['name','serial','manufacturer','model','location']) k
      where jsonb_typeof(doc->'newEquipment'->k) is distinct from 'string')) then
    raise exception 'Check the paper fields.';
  end if;
  if exists(select from jsonb_array_elements(doc->'lines') l
      where coalesce(l->>'kind','') not in ('labor','travel','mileage','part','supply','fee')
        or coalesce(l->>'usage','') not in ('stock','prior','outside','none','restock')
        or exists(select from unnest(array['id','description','unit','priceSource']) k where jsonb_typeof(l->k) is distinct from 'string')
        or exists(select from unnest(array['itemId','source','priorId']) k where l ? k and jsonb_typeof(l->k)<>'string')
        or jsonb_typeof(l->'quantity') is distinct from 'number'
        or (l ? 'waived' and jsonb_typeof(l->'waived')<>'boolean')
        or exists(select from unnest(array['priceCents','stockQuantity','costCents','markupBps']) k
          where l ? k and not (k='priceCents' and l->k='null'::jsonb)
            and (jsonb_typeof(l->k)<>'number' or l->>k !~ '^-?[0-9]{1,10}$'))) then
    raise exception 'Check the line fields.';
  end if;
  if team is not null and not (rights->'teamIds' ? team::text) then raise exception 'Team unavailable.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('paper:'||target,0));
  select * into prior from repair_desk.slips s where s.id=target and s.organization_id=org for update;
  if found then
    if not repair_desk.can_read_paper(prior,actor,rights) then raise exception 'Paper unavailable.' using errcode='42501'; end if;
    if prior.paper=doc then return repair_desk.paper_summary(prior); end if;
    if prior.state not in ('draft','held') then raise exception 'This slip is already recorded.'; end if;
    if prior.job_id is not null and (
      (prior.paper - array['holds','reviewNote','lines','invoiceDate','dueDate','approvedCents','ceilingCents',
          'po','notes','related','customer','author','disposition'])
        is distinct from (doc - array['holds','reviewNote','lines','invoiceDate','dueDate','approvedCents','ceilingCents',
          'po','notes','related','customer','author','disposition'])
      or (jsonb_array_length(prior.moves)>0 and
          repair_desk.paper_stock_key(prior.paper)<>repair_desk.paper_stock_key(doc))) then
      raise exception 'Stock already recorded. Keep the original job and stock lines.';
    end if;
    changed_hold:=not (doc->'holds' @> (prior.paper->'holds'));
    if changed_hold and nullif(btrim(doc->>'reviewNote'),'') is null then
      raise exception 'Record the evidence for releasing the hold.';
    end if;
  end if;
  if (params->>'revision')::integer is distinct from coalesce(prior.revision,0) then
    raise exception 'Another version is saved. Reload this paper before editing.';
  end if;
  perform repair_desk.check_paper_job(org,team,doc);
  held:=jsonb_array_length(doc->'holds')>0;
  insert into repair_desk.slips as s(id,organization_id,team_id,created_by,paper,state,owner_label,reserved_job)
  values(target,org,team,actor,doc,case when held then 'held' else 'draft' end,
    case when held then config->>'reviewer' end,coalesce(prior.job_id,nullif(doc->>'workOrderId','')::uuid))
  on conflict(id) do update set team_id=excluded.team_id,revision=s.revision+1,updated_at=clock_timestamp(),
    paper=excluded.paper,state=excluded.state,owner_label=excluded.owner_label,reserved_job=excluded.reserved_job
  where s.organization_id=org and s.revision=prior.revision returning * into saved;
  if not found then raise exception 'Paper unavailable.'; end if;
  if held or changed_hold then
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(org,target,actor,case when changed_hold then 'resolve' else 'hold' end,
        jsonb_build_object('from',prior.paper->'holds','to',doc->'holds','reason',doc->>'reviewNote','owner',saved.owner_label));
  end if;
  return repair_desk.paper_summary(saved);
exception when unique_violation then
  raise exception 'This reference or completed job has already been entered. Open its saved slip.';
end $$;

-- Review and commit use identical validation. Prices are cents, time is exact
-- minutes, stock is integral counts in an owner-approved unit.
create function repair_desk.paper_total(s repair_desk.slips, config jsonb, rights jsonb, stock_only boolean)
returns integer language plpgsql set search_path = '' as $$
declare
  doc jsonb:=s.paper;
  sale boolean:=not stock_only and doc->>'disposition'='invoice';
  line jsonb;
  rule jsonb;
  qty numeric;
  price numeric;
  amount numeric;
  expected numeric;
  total numeric:=0;
  time_line boolean;
  known_issue boolean;
  count_qty numeric;
  source text;
  item uuid;
  existing uuid:=nullif(doc->>'workOrderId','')::uuid;
  date_of_service date:=nullif(doc->>'serviceDate','')::date;
  has_stock boolean:=false;
  stock_holds constant text[]:=array['Equipment match','Service date','Parts or stock','Possible duplicate'];
  blocking_hold text;
begin
  if nullif(btrim(doc->>'reference'),'') is null or s.team_id is null
    or date_of_service is null or not isfinite(date_of_service) or date_of_service>current_date then
    raise exception 'Enter the reference, team and actual service date.';
  end if;
  if stock_only and (doc->'holds') ?| stock_holds then
    select reason into blocking_hold from jsonb_array_elements_text(doc->'holds') reason
      where reason=any(stock_holds) limit 1;
    raise exception 'Resolve the "%" hold before recording stock.',blocking_hold;
  end if;
  if not stock_only and jsonb_array_length(doc->'holds')>0 then raise exception 'Resolve the holds first.'; end if;
  if not stock_only and doc->>'disposition'='billed' and nullif(btrim(doc->>'related'),'') is null then
    raise exception 'Enter the previous invoice reference.';
  end if;
  if sale then
    if rights->>'invoice' is distinct from 'true' then raise exception 'Invoice access required.' using errcode='42501'; end if;
    if nullif(btrim(doc->>'customer'),'') is null or nullif(btrim(doc->>'invoiceDate'),'') is null
      or nullif(btrim(doc->>'dueDate'),'') is null or not isfinite((doc->>'invoiceDate')::date)
      or not isfinite((doc->>'dueDate')::date) or (doc->>'dueDate')::date < (doc->>'invoiceDate')::date then
      raise exception 'Confirm customer, invoice date and due date.';
    end if;
    if nullif(btrim(doc->>'reviewNote'),'') is null and not exists(
      select from public.teams t left join public.customers c
        on c.id=t.customer_id and c.organization_id=s.organization_id and c.status='active'
      where t.id=s.team_id and t.organization_id=s.organization_id
        and lower(btrim(doc->>'customer')) in (lower(btrim(t.name)),lower(btrim(c.name)),
          lower(btrim(repair_desk.paper_payer(s.organization_id,t.id)->>'payer')))) then
      raise exception 'The customer on the paper does not match. Check the team or document why this payer is correct.';
    end if;
  end if;
  if doc->>'meter' is not null and (jsonb_typeof(doc->'meter')<>'number' or (doc->>'meter')::numeric<0) then
    raise exception 'Check the meter reading.';
  end if;
  if exists (select from jsonb_array_elements(doc->'lines') l group by l->>'id' having count(*)>1)
    or exists(select from jsonb_array_elements(doc->'lines') l where l->>'usage'='prior' group by l->>'priorId' having count(*)>1)
    then raise exception 'Remove duplicate line or stock issue references.'; end if;
  perform repair_desk.check_paper_job(s.organization_id,s.team_id,doc);
  if existing is not null and not exists(select from public.work_orders w
      where w.id=existing and w.completed_date::date=date_of_service) then
    raise exception 'Service date differs from the completed job.';
  end if;
  if s.job_id is null then
    if nullif(doc->>'equipmentId','') is not null then
      if doc->>'newEquipment' is not null then raise exception 'Select one machine.'; end if;
    elsif rights->>'createEquipment' is distinct from 'true' or exists (
      select from unnest(array['name','model','manufacturer','serial','location']) k
      where nullif(btrim(doc->'newEquipment'->>k),'') is null) then
      raise exception 'Choose equipment or complete the new machine details.';
    end if;
  end if;
  for line in select value from jsonb_array_elements(doc->'lines') loop
    if stock_only and line->>'usage' is distinct from 'stock' then continue; end if;
    if nullif(btrim(line->>'id'),'') is null or nullif(btrim(line->>'description'),'') is null
      or nullif(btrim(line->>'unit'),'') is null then
      raise exception 'Complete the line description, quantity and usage.';
    end if;
    qty:=(line->>'quantity')::numeric;
    time_line:=line->>'kind' in ('labor','travel');
    if qty<=0 or qty>1000000 or (time_line and qty<>trunc(qty)) then
      raise exception 'Use positive quantities and whole minutes.';
    end if;
    if line->>'kind' not in ('part','supply') and line->>'usage'<>'none' then
      raise exception 'Only material lines have a parts source.';
    end if;
    if line->>'usage'='restock' then continue; end if;
    expected:=case line->>'kind'
      when 'labor' then (config->>'laborCents')::numeric
      when 'travel' then (config->>'travelCents')::numeric
      when 'mileage' then (config->>'mileageCents')::numeric end;
    if line->>'usage' in ('stock','prior') then
      if rights->>'issueStock' is distinct from 'true' then
        raise exception 'Stock access required.' using errcode='42501';
      end if;
      item:=nullif(line->>'itemId','')::uuid;
      select r into rule from jsonb_array_elements(config->'units') r
        where r->>'itemId'=item::text and lower(btrim(r->>'unit'))=lower(btrim(line->>'unit'));
      if rule is null then raise exception 'Confirm the item and unit with the shop.'; end if;
      select coalesce(i.location,'') into source from public.inventory_items i
        where i.organization_id=s.organization_id and i.id=item;
      if not found or source is distinct from coalesce(line->>'source','') then
        raise exception 'Stock source changed. Select the item again.';
      end if;
      count_qty:=qty*(rule->>'factor')::numeric;
      if count_qty<>trunc(count_qty) or count_qty>2147483647
          or count_qty is distinct from (line->>'stockQuantity')::numeric then
        raise exception 'Confirm the stock conversion. Do not round stock counts.';
      end if;
      expected:=(rule->>'priceCents')::numeric;
      if line->>'usage'='prior' then
        if not exists(select from public.inventory_transactions x
          where x.organization_id=s.organization_id and x.id::text=line->>'priorId'
            and x.work_order_id=existing and x.inventory_item_id=item and x.change_amount=-count_qty
            and x.transaction_type='work_order')
          or exists(select from repair_desk.paper_events ev where ev.organization_id=s.organization_id
            and ev.slip_id=s.id and ev.action='issue' and ev.evidence->'moves' @>
              jsonb_build_array(jsonb_build_object('transactionId',line->>'priorId')))
          or (select sum((l->>'stockQuantity')::numeric) from jsonb_array_elements(doc->'lines') l
            where l->>'usage'='prior' and l->>'itemId'=item::text) >
            (select -sum(x.change_amount) from public.inventory_transactions x where x.organization_id=s.organization_id
              and x.work_order_id=existing and x.inventory_item_id=item) then
          raise exception 'Confirm the original issue on this job.';
        end if;
      else
        has_stock:=true;
        select exists(select from jsonb_array_elements(s.moves) m where m->>'lineId'=line->>'id'
          and m->>'itemId'=item::text and (m->>'before')::integer-(m->>'after')::integer=count_qty) into known_issue;
        if jsonb_array_length(s.moves)>0 and not known_issue then raise exception 'Stock on this job has changed.'; end if;
      end if;
    end if;
    if not sale then continue; end if;
    if line->>'waived'='true' then
      if nullif(btrim(doc->>'reviewNote'),'') is null then raise exception 'Document the waiver.'; end if;
      continue;
    end if;
    if jsonb_typeof(line->'priceCents') is distinct from 'number' or line->>'priceCents' !~ '^[0-9]{1,9}$' then
      raise exception 'Enter a verified price in cents or record a waiver.';
    end if;
    price:=(line->>'priceCents')::numeric;
    if price=0 then raise exception 'Record a waiver for a free line.'; end if;
    if line->>'priceSource'='shop' then
      if expected is distinct from price then raise exception 'Shop price changed. Check this line again.'; end if;
    elsif line->>'priceSource' is distinct from 'paper' or nullif(btrim(doc->>'reviewNote'),'') is null then
      raise exception 'Supply the approved rate or document a paper override.';
    end if;
    if line->>'markupBps' is not null then
      if coalesce(line->>'costCents','') !~ '^[0-9]{1,9}$' or line->>'markupBps' !~ '^[0-9]{1,6}$'
        or price<>round((line->>'costCents')::numeric*(10000+(line->>'markupBps')::numeric)/10000) then
        raise exception 'Check the source cost and markup.';
      end if;
    end if;
    amount:=round(qty*price / case when time_line then 60 else 1 end);
    if amount<1 then raise exception 'Check the extended line price.'; end if;
    total:=total+amount;
  end loop;
  if has_stock and jsonb_array_length(s.moves)=0 and exists(
      select from jsonb_array_elements(doc->'lines') l join public.inventory_items i on i.id::text=l->>'itemId'
      where l->>'usage'='stock' and i.organization_id=s.organization_id
      group by i.id having sum((l->>'stockQuantity')::integer)>i.quantity_on_hand) then
    raise exception 'Insufficient stock for the combined quantities. Verify the item and bin.';
  end if;
  if stock_only and not has_stock then raise exception 'Choose a stock line to issue.'; end if;
  if sale and (total<=0 or total>2147483647 or total<>(doc->>'approvedCents')::numeric
      or total>(doc->>'ceilingCents')::numeric) then
    raise exception 'Verify the charges against the approved subtotal and limit.';
  end if;
  return total::integer;
end $$;


-- All durable changes to a slip's service record are in this transaction. A
-- held issue can precede pricing; its immutable job and stock are then reused.
create function repair_desk.record_paper(s repair_desk.slips, actor uuid, config jsonb, rights jsonb, stock_only boolean)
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
        'lineId',line->>'id','before',remaining+amount,'after',remaining));
    end loop;
  end if;

  if total>0 then
    -- Preserve an exact match for a previously recorded part charge. Refuse
    -- competing costs instead of silently invoicing, hiding or deleting them.
    perform from public.work_order_costs c where c.work_order_id=job order by c.id for update;
    for line in select value from jsonb_array_elements(doc->'lines') loop
      if line->>'usage'='restock' or line->>'waived'='true' then continue; end if;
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
      matched:=null;
      if line->>'usage'='prior' then
        select c.id into matched from public.work_order_costs c
          where c.work_order_id=job and c.inventory_item_id=item and c.quantity=qty
            and c.unit_price_cents=price and c.id<>all(costs) order by c.id limit 1;
      end if;
      if matched is null then
        insert into public.work_order_costs(work_order_id,description,quantity,unit_price_cents,created_by,
          inventory_item_id,original_quantity)
        values(job,line->>'description',qty,price,actor,item,
          case when item is not null then (line->>'stockQuantity')::integer end) returning id into matched;
      end if;
      costs:=array_append(costs,matched);
    end loop;
    if exists(select from public.work_order_costs c where c.work_order_id=job and c.id<>all(costs)) then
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

-- Correct only a held issue. Never delete the original deduction, reopen a
-- closed invoice or restore parts merely because a remote response was lost.
create function repair_desk.reverse_paper_issue(s repair_desk.slips, actor uuid, params jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  revision_seen integer:=(params->>'revision')::integer;
  reason text:=btrim(params->>'reason');
  original jsonb;
  previous_moves jsonb:=s.moves;
  restored jsonb:='[]'::jsonb;
  item uuid;
  quantity integer;
  balance integer;
  movement uuid;
begin
  if s.state<>'held' or s.job_id is null or s.claim is not null or s.receipt is not null
    or s.paper->'holds'='[]'::jsonb then raise exception 'Only a held stock issue can be corrected.'; end if;
  if nullif(reason,'') is null or length(reason)>1000 or jsonb_typeof(params->'reason')<>'string' then
    raise exception 'Record a reason for the stock correction.';
  end if;
  if jsonb_array_length(previous_moves)=0 and exists(select from repair_desk.paper_events e
      where e.organization_id=s.organization_id and e.slip_id=s.id and e.actor=reverse_paper_issue.actor and e.action='reverse'
        and e.evidence->>'reason'=reason and (e.evidence->>'revision')::integer=revision_seen
        and s.revision=revision_seen+1) then return repair_desk.paper_summary(s); end if;
  if revision_seen is distinct from s.revision or jsonb_array_length(previous_moves)=0 then
    raise exception 'Reload this paper to check the current stock issue.';
  end if;
  perform from public.work_orders w join public.equipment e on e.id=w.equipment_id
    where w.id=s.job_id and w.organization_id=s.organization_id and w.status='completed'
      and w.quickbooks_invoice_id is null and e.organization_id=s.organization_id and e.team_id=s.team_id for update;
  if not found then raise exception 'Check the original job before correcting stock.'; end if;
  perform from public.inventory_items i where i.organization_id=s.organization_id
    and i.id in (select (m->>'itemId')::uuid from jsonb_array_elements(previous_moves) m) order by i.id for update;
  -- The slip and job are locked. Keep reserved_job through the entire write
  -- so neither the legacy exporter nor a second slip can acquire this job.
  update repair_desk.slips set job_id=null where id=s.id;
  for original in select value from jsonb_array_elements(previous_moves) with ordinality order by ordinality desc loop
    item:=(original->>'itemId')::uuid;
    quantity:=(original->>'before')::integer-(original->>'after')::integer;
    if quantity<=0 or not exists(select from public.inventory_transactions x
        where x.organization_id=s.organization_id and x.id=(original->>'transactionId')::uuid
          and x.inventory_item_id=item and x.work_order_id=s.job_id and x.change_amount=-quantity) then
      raise exception 'The original movement could not be verified.';
    end if;
    update public.inventory_items set quantity_on_hand=quantity_on_hand+quantity
      where id=item and organization_id=s.organization_id returning quantity_on_hand into balance;
    if not found then raise exception 'The original item is no longer available.'; end if;
    insert into public.inventory_transactions(inventory_item_id,organization_id,user_id,previous_quantity,
      new_quantity,change_amount,transaction_type,work_order_id,notes)
    values(item,s.organization_id,actor,balance-quantity,balance,quantity,'work_order',s.job_id,
      'Reversal of '||(original->>'transactionId')||' — '||reason) returning id into movement;
    restored:=restored||jsonb_build_array(jsonb_build_object('transactionId',movement,'reverses',original->>'transactionId',
      'lineId',original->>'lineId','itemId',item,'before',balance-quantity,'after',balance));
  end loop;
  insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
    values(s.organization_id,s.id,actor,'reverse',jsonb_build_object('revision',revision_seen,'reason',reason,
      'job',s.job_id,'moves',restored));
  update repair_desk.slips set job_id=s.job_id,moves='[]',revision=revision+1,updated_at=clock_timestamp()
    where id=s.id returning * into strict s;
  return repair_desk.paper_summary(s);
end $$;

create function repair_desk.finished_paperwork(p_organization_id uuid, p_action text, p_params jsonb)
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
    config:=p_params->'settings';
    perform repair_desk.check_settings(p_organization_id,config);
    insert into repair_desk.paper_settings(organization_id,settings,changed_by)
      values(p_organization_id,config,actor)
      on conflict(organization_id) do update set settings=excluded.settings,changed_by=actor,changed_at=clock_timestamp();
    insert into repair_desk.paper_events(organization_id,actor,action,evidence) values(p_organization_id,actor,'configure',config);
    return config;
  end if;
  if config->>'enabled' is distinct from 'true' then raise exception 'Enable paperwork first.' using errcode='42501'; end if;
  if p_action='save' then return repair_desk.save_paper(p_organization_id,actor,rights,config,p_params); end if;
  if p_action in ('issue','commit','reverse') then
    select * into s from repair_desk.slips where organization_id=p_organization_id and id=(p_params->>'id')::uuid for update;
    if not found or not repair_desk.can_read_paper(s,actor,rights) then
      raise exception 'Paper unavailable.' using errcode='42501';
    end if;
    if p_action in ('issue','reverse') and rights->>'issueStock' is distinct from 'true' then
      raise exception 'Stock access required.' using errcode='42501';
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

create function public.finished_paperwork(p_organization_id uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select repair_desk.finished_paperwork(p_organization_id,p_action,p_params)
$$;

-- Service-only handoff. No browser can supply a trusted actor, claim a post
-- or fabricate a receipt. One claim spans both the job and the remote write.
create function public.paperwork_invoice(p_action text,p_org uuid,p_id uuid,p_actor uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  config jsonb;
  rights jsonb;
  s repair_desk.slips;
  payer jsonb;
  acquired boolean:=false;
  proof jsonb:=p_data->'receipt';

begin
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

  if p_action in ('review','claim') and s.state in ('draft','ready') then
    if (p_data->>'revision')::integer is distinct from s.revision then raise exception 'Review the latest paper.'; end if;
    if nullif(btrim(payer->>'customerId'),'') is null or nullif(btrim(payer->>'payer'),'') is null then
      raise exception 'Link a QuickBooks customer to this team first.';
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
        or p_data->>'customerId' is distinct from payer->>'customerId'
        or p_data->>'payer' is distinct from payer->>'payer'
        or not exists(select from public.quickbooks_credentials c where c.organization_id=p_org
          and c.realm_id=p_data->>'realmId' for share) then
        raise exception 'The invoice or connected company changed. Review it again.';
      end if;
      if s.state='draft' then s:=repair_desk.record_paper(s,p_actor,config,rights,false); end if;
      update repair_desk.slips set state='pending',claim=p_data,revision=revision+1,updated_at=clock_timestamp()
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
      update repair_desk.slips set state='posted',receipt=proof,revision=revision+1,updated_at=clock_timestamp()
        where id=p_id returning * into strict s;
    elsif s.state='pending' then
      -- Only an explicit provider rejection allows a later fresh review.
      -- A timeout or ambiguous response stays locked for read-only recovery.
      update repair_desk.slips set state=case when p_action='rejected' then 'ready' else 'check' end,
        claim=case when p_action='rejected' then null else claim end,
        revision=revision+1,updated_at=clock_timestamp() where id=p_id returning * into strict s;
    end if;
  elsif p_action='status' or (p_action='claim' and s.state in ('pending','check','posted')) then
    null; -- Replays observe the existing claim, never acquire it.
  else
    raise exception 'Resolve holds or check the current submission first.';
  end if;
  if acquired or p_action in ('finish','uncertain','rejected') then
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(p_org,p_id,p_actor,p_action,jsonb_build_object('fingerprint',p_data->>'fingerprint','state',s.state,'receipt',s.receipt));
  end if;
  return coalesce(payer,'{}') || jsonb_build_object('slip',repair_desk.paper_summary(s),'acquired',acquired,'claim',s.claim);
end $$;

-- Keep both submit paths serialised on the same order row, including an
-- existing completed order selected while an older exporter was running.
create function repair_desk.guard_older_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform from public.work_orders w where w.organization_id=new.scope_id and w.id=new.actor_id for update;
  if exists(select from repair_desk.slips s where s.organization_id=new.scope_id and s.reserved_job=new.actor_id) then
    raise exception 'Finish or check this invoice in Finished Paperwork.';
  end if;
  return new;
end $$;
create trigger guard_paper_invoice_claim before insert on public.mutation_receipts
  for each row when (new.kind='qbo') execute function repair_desk.guard_older_claim();

-- Prevent older repair screens from implicitly restoring issued stock by
-- deleting costs, double-exporting a completed service, or reopening it.
create function repair_desk.guard_paper_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  managed boolean;
begin
  if tg_op='DELETE' and pg_trigger_depth()>1 then return old; end if;
  if tg_table_name='inventory_transactions' then
    perform from public.work_orders where id=new.work_order_id for update;
    select exists(select from repair_desk.slips s where s.job_id=new.work_order_id) into managed;
  else
    perform from public.work_orders where id in (old.work_order_id,new.work_order_id) order by id for update;
    select exists(select from repair_desk.slips s where s.job_id in (old.work_order_id,new.work_order_id)
      and s.state in ('ready','pending','check','posted','internal','billed')) into managed;
  end if;
  if managed then raise exception 'This service is managed by Finished Paperwork.'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create function repair_desk.guard_paper_job() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' and pg_trigger_depth()>1 then return old; end if;
  if tg_op='UPDATE' and old.status is not distinct from new.status
      and old.equipment_id is not distinct from new.equipment_id and old.completed_date is not distinct from new.completed_date
      and old.quickbooks_sync_excluded is not distinct from new.quickbooks_sync_excluded then return new; end if;
  if exists(select from repair_desk.slips s where s.job_id=old.id) then
    raise exception 'This service is managed by Finished Paperwork.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger protect_paper_stock before insert on public.inventory_transactions
  for each row when (new.work_order_id is not null) execute function repair_desk.guard_paper_record();
create trigger protect_paper_costs before insert or delete or update on public.work_order_costs
  for each row execute function repair_desk.guard_paper_record();
create trigger protect_paper_jobs before delete or update of status,equipment_id,completed_date,quickbooks_sync_excluded
  on public.work_orders for each row execute function repair_desk.guard_paper_job();

revoke all on function
  repair_desk.drop_paper_grant(),
  repair_desk.check_settings(uuid,jsonb),
  repair_desk.paper_payer(uuid,uuid),
  repair_desk.paper_access(uuid,uuid,jsonb),
  repair_desk.paper_summary(repair_desk.slips),
  repair_desk.can_read_paper(repair_desk.slips,uuid,jsonb),
  repair_desk.paper_desk(uuid,uuid,jsonb,jsonb),
  repair_desk.check_paper_job(uuid,uuid,jsonb),
  repair_desk.paper_stock_key(jsonb),
  repair_desk.save_paper(uuid,uuid,jsonb,jsonb,jsonb),
  repair_desk.paper_total(repair_desk.slips,jsonb,jsonb,boolean),
  repair_desk.record_paper(repair_desk.slips,uuid,jsonb,jsonb,boolean),
  repair_desk.reverse_paper_issue(repair_desk.slips,uuid,jsonb),
  repair_desk.guard_older_claim(),
  repair_desk.guard_paper_record(),
  repair_desk.guard_paper_job(),
  repair_desk.finished_paperwork(uuid,text,jsonb),
  public.finished_paperwork(uuid,text,jsonb),
  public.paperwork_invoice(text,uuid,uuid,uuid,jsonb)
  from public,anon,authenticated;

-- rpc-authenticated-grant-allowed: finished_paperwork
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.finished_paperwork(uuid,text,jsonb) TO authenticated;
-- rpc-authenticated-grant-allowed: finished_paperwork
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.finished_paperwork(uuid,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.paperwork_invoice(text,uuid,uuid,uuid,jsonb) TO service_role;
notify pgrst, 'reload schema';
