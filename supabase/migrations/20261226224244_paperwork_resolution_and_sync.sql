-- Preserve the original paper and separate identity, stock and accounting
-- evidence. A scheduled read is independent of a QuickBooks revision.
alter table public.work_orders
  add column invoice_last_attempt_at timestamptz,
  add column invoice_last_checked_at timestamptz;
comment on column public.work_orders.invoice_last_checked_at is
  'Last successful provider read, even when the invoice revision did not change.';
comment on column public.work_orders.invoice_last_attempt_at is
  'Latest attempted read. A failed attempt does not advance invoice_last_checked_at.';

alter table public.inventory_transactions add column paper_source text;
comment on column public.inventory_transactions.paper_source is
  'Bin recorded on issue. Pre-existing transactions intentionally have no inferred bin.';
alter table repair_desk.slips
  add column failure text,
  add column payer_binding jsonb,
  add column next_check_at timestamptz;
create index slips_needing_a_check on repair_desk.slips(updated_at,next_check_at)
  where state in ('check','pending');
create index paper_reference_visits on public.work_orders(organization_id,equipment_id,completed_date)
  where status='completed';
create table repair_desk.sync_checks (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  last_attempt timestamptz,
  last_check timestamptz,
  last_run timestamptz,
  issue text
);
create table repair_desk.sync_challenges (
  nonce uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default (clock_timestamp()+interval '2 minutes')
);
alter table repair_desk.sync_checks enable row level security;
alter table repair_desk.sync_challenges enable row level security;
revoke all on repair_desk.sync_checks,repair_desk.sync_challenges from public,anon,authenticated;

create function repair_desk.capture_paper_source() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select i.location into new.paper_source from public.inventory_items i
    where i.id=new.inventory_item_id and i.organization_id=new.organization_id;
  return new;
end $$;
create trigger capture_paper_source before insert on public.inventory_transactions
  for each row when (new.work_order_id is not null) execute function repair_desk.capture_paper_source();

create function repair_desk.protect_invoice_check() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon','authenticated')
      and (new.invoice_last_checked_at,new.invoice_last_attempt_at) is distinct from
        (old.invoice_last_checked_at,old.invoice_last_attempt_at) then
    raise exception 'The invoice check is recorded by the accounting service.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger protect_invoice_check before insert or update of invoice_last_attempt_at,invoice_last_checked_at
  on public.work_orders for each row execute function repair_desk.protect_invoice_check();

-- A missing setting, failed dispatch and completed run have distinct states.
-- No credential, provider payload or nonce is returned to a browser.
create or replace function public.invoke_quickbooks_invoice_status_sync() returns void
language plpgsql security definer set search_path = '' as $$
declare
  origin text;
  bearer text;
  headers jsonb;
  challenge uuid;
  problem text;
  request_id bigint;
begin
  if session_user::text<>'postgres' then
    raise exception 'Only the postgres scheduler can dispatch invoice checks.' using errcode='42501';
  end if;
  delete from repair_desk.sync_challenges where expires_at<=clock_timestamp();
  begin
    select rtrim(btrim(decrypted_secret),'/') into origin from vault.decrypted_secrets where name='supabase_url';
    select nullif(btrim(decrypted_secret),'') into bearer from vault.decrypted_secrets where name='paperwork_anon_key';
    if origin is null or origin !~ '^https://[A-Za-z0-9-]+\.supabase\.co$' then
      problem:='Scheduled check skipped. Verify the project URL in Vault.';
    elsif bearer is not null then
      insert into repair_desk.sync_challenges default values returning nonce into challenge;
    else
      -- Existing deployments can keep their already provisioned server credential.
      select nullif(btrim(decrypted_secret),'') into bearer from vault.decrypted_secrets where name='service_role_key';
      if bearer is null then problem:='Scheduled check skipped. Configure the invoice scheduler key in Vault.'; end if;
    end if;
    if problem is null then
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer);
      if challenge is not null then headers:=headers||jsonb_build_object('x-paperwork-nonce',challenge); end if;
      select net.http_post(url:=origin||'/functions/v1/quickbooks-sync-invoice-status',
        headers:=headers,body:='{}'::jsonb,timeout_milliseconds:=60000) into request_id;
      if request_id is null then problem:='Scheduled check could not be queued.'; end if;
    end if;
  exception when others then
    problem:='Scheduled check could not start. Verify the project settings and scheduler.';
  end;
  insert into repair_desk.sync_checks(organization_id,last_attempt,issue)
    select organization_id,clock_timestamp(),coalesce(problem,'Scheduled check queued. Waiting for confirmation.')
      from repair_desk.paper_settings where settings->>'enabled'='true'
    on conflict(organization_id) do update set last_attempt=excluded.last_attempt,issue=excluded.issue;
  if problem is not null then raise warning '%',problem; end if;
end $$;
revoke execute on function public.invoke_quickbooks_invoice_status_sync() from public,anon,authenticated,service_role;

create function public.paperwork_monitor(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  found_nonce uuid;
  answer jsonb;
begin
  if p_action='consume' then
    if coalesce(p_data->>'nonce','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' then
      return 'false'::jsonb;
    end if;
    delete from repair_desk.sync_challenges where nonce=(p_data->>'nonce')::uuid and expires_at>clock_timestamp()
      returning nonce into found_nonce;
    return to_jsonb(found_nonce is not null);
  elsif p_action='organizations' then
    return coalesce((select jsonb_agg(organization_id order by organization_id)
      from repair_desk.paper_settings where settings->>'enabled'='true'),'[]'::jsonb);
  elsif p_action='due' then
    -- Lease read-only recovery. It can observe an ambiguous submission but
    -- cannot acquire an additional invoice creation claim.
    with pending as (
      select s.id, s.organization_id, o.user_id from repair_desk.slips s
        join repair_desk.paper_settings c on c.organization_id=s.organization_id and c.settings->>'enabled'='true'
        join lateral (select user_id from public.organization_members m where m.organization_id=s.organization_id
          and m.role='owner' and m.status='active' order by m.user_id limit 1) o on true
      where s.state in ('check','pending') and s.claim is not null
        and s.updated_at<=clock_timestamp()-interval '2 minutes' and coalesce(s.next_check_at,s.updated_at)<=clock_timestamp()
      order by coalesce(s.next_check_at,s.updated_at),s.id limit 10 for update of s skip locked
    ), leased as (
      update repair_desk.slips s set next_check_at=clock_timestamp()+interval '5 minutes'
      from pending p where s.id=p.id returning s.id,s.organization_id,p.user_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'org',organization_id,'actor',user_id)),'[]') into answer from leased;
    return answer;
  end if;
  org:=(p_data->>'org')::uuid;
  if p_action='checked' then
    update repair_desk.slips set next_check_at=clock_timestamp()+interval '15 minutes',
      failure=case when state='posted' then null else coalesce(nullif(left(p_data->>'detail',500),''),failure) end
      where id=(p_data->>'id')::uuid and organization_id=org and state in ('check','pending','posted');
    if not found then return 'false'::jsonb; end if;
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(org,(p_data->>'id')::uuid,org,'check',
        jsonb_build_object('result',left(p_data->>'result',50),'detail',left(p_data->>'detail',500)));
  elsif p_action='attempt' then
    insert into repair_desk.sync_checks(organization_id,last_attempt,issue)
      values(org,clock_timestamp(),coalesce(nullif(left(p_data->>'issue',500),''),'Invoice check in progress.'))
      on conflict(organization_id) do update set last_attempt=excluded.last_attempt,issue=excluded.issue;
  elsif p_action='success' then
    insert into repair_desk.sync_checks(organization_id,last_run,last_attempt,last_check)
      values(org,clock_timestamp(),clock_timestamp(),case when coalesce((p_data->>'reads')::integer,0)>0 then clock_timestamp() end)
      on conflict(organization_id) do update set last_run=excluded.last_run,
        last_check=coalesce(excluded.last_check,repair_desk.sync_checks.last_check),issue=null;
  else raise exception 'Unknown invoice monitoring action.'; end if;
  return 'true'::jsonb;
end $$;
revoke all on function public.paperwork_monitor(text,jsonb) from public,anon,authenticated;
grant execute on function public.paperwork_monitor(text,jsonb) to service_role;

create or replace function public.reflect_invoice(p_org uuid,p_realm text,p_invoice text,p_order uuid,p_data jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  w public.work_orders;
  revision bigint := (p_data->>'revision')::bigint;
  modified timestamptz := (p_data->>'modified')::timestamptz;
  details jsonb := p_data->'details';
  n integer := 0;
  event_time timestamptz;
begin
  if p_invoice is null or p_realm is null then raise exception 'Missing invoice identity'; end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice:'||p_org||':'||p_realm||':'||p_invoice,0));
  if p_data->>'event' is not null then
    select e.event_time into strict event_time from public.quickbooks_invoice_status_events e
      where e.id=(p_data->>'event')::uuid and e.organization_id=p_org and e.realm_id=p_realm;
  end if;
  if p_data->>'deleted'='true' then
    if exists(select from public.work_orders where organization_id=p_org and quickbooks_realm_id=p_realm
      and quickbooks_invoice_id=p_invoice and quickbooks_modified_at>event_time) then return 0; end if;
    insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
      values('invoice-deleted',p_org,p_org,p_realm||':'||p_invoice,'') on conflict do nothing;
    update public.quickbooks_export_logs set status='error',error_message='Invoice was deleted in QuickBooks'
      where organization_id=p_org and realm_id=p_realm and quickbooks_invoice_id=p_invoice and status='success'
        and (p_order is null or work_order_id=p_order);
    update public.work_orders set quickbooks_invoice_id=null,quickbooks_invoice_number=null,
      quickbooks_invoice_environment=null,invoice_status=null,invoice_balance_cents=null,invoice_due_date=null,
      invoice_sent_at=null,invoice_paid_at=null,invoice_sync_error=null,invoice_last_synced_at=now(),
      invoice_last_attempt_at=clock_timestamp(),invoice_last_checked_at=clock_timestamp(),
      quickbooks_sync_token=null,quickbooks_modified_at=null
      where organization_id=p_org and quickbooks_realm_id=p_realm and quickbooks_invoice_id=p_invoice
        and (p_order is null or id=p_order);
    get diagnostics n=row_count;
    return n;
  end if;
  if exists(select from public.mutation_receipts where kind='invoice-deleted' and scope_id=p_org
    and actor_id=p_org and request_key=p_realm||':'||p_invoice) then return 0; end if;
  for w in select * from public.work_orders where organization_id=p_org
      and (p_order is null or id=p_order)
      and ((quickbooks_realm_id=p_realm and quickbooks_invoice_id=p_invoice)
        or (p_order is not null and quickbooks_invoice_id is null))
      order by id for update loop
    if w.quickbooks_invoice_id is not null then
      if w.quickbooks_sync_token is not null and (revision is null or revision<w.quickbooks_sync_token)
        or w.quickbooks_modified_at is not null and modified<w.quickbooks_modified_at then continue; end if;
      if revision is not distinct from w.quickbooks_sync_token and w.invoice_status is not null then
        -- Even an unchanged revision is a successful read. Do not bump
        -- invoice_last_synced_at or overwrite charges, terms or line IDs.
        if (revision is not null or (modified is not null and modified=w.quickbooks_modified_at))
          and (p_data->>'balance')::integer is not distinct from w.invoice_balance_cents
          and (p_data->>'status'=w.invoice_status or
            (w.invoice_status='overdue' and p_data->>'status' in ('draft','sent','viewed'))) then
          update public.work_orders set invoice_last_checked_at=clock_timestamp(),
            invoice_last_attempt_at=clock_timestamp(),invoice_sync_error=null where id=w.id;
          continue;
        end if;
        if revision is null and (modified is null or modified<=w.quickbooks_modified_at) then continue; end if;
        if revision is not null and not (p_data->>'status'='overdue' and w.invoice_status in ('draft','sent','viewed')) then
          continue;
        end if;
      end if;
    end if;
    update public.work_orders set
      quickbooks_invoice_id=p_invoice,quickbooks_realm_id=p_realm,
      quickbooks_invoice_number=p_data->>'number',quickbooks_invoice_environment=p_data->>'environment',
      invoice_status=p_data->>'status',invoice_balance_cents=(p_data->>'balance')::integer,
      invoice_due_date=(p_data->>'due')::date,invoice_last_synced_at=now(),
      invoice_last_attempt_at=clock_timestamp(),invoice_last_checked_at=clock_timestamp(),invoice_sync_error=null,
      invoice_sent_at=coalesce(invoice_sent_at,(p_data->>'sent')::timestamptz),
      invoice_paid_at=coalesce(invoice_paid_at,(p_data->>'paid')::timestamptz),
      quickbooks_sync_token=revision,quickbooks_modified_at=coalesce(modified,quickbooks_modified_at)
    where id=w.id;
    if jsonb_typeof(details)='object' then
      insert into public.work_order_invoice_details(work_order_id,organization_id,invoice_date,due_date,payment_term_id,service_dates,qb_line_ids)
      values(w.id,p_org,(details->>'invoice_date')::date,(details->>'due_date')::date,
        details->>'payment_term_id',details->'service_dates',details->'qb_line_ids')
      on conflict(work_order_id) do update set invoice_date=excluded.invoice_date,due_date=excluded.due_date,
        payment_term_id=excluded.payment_term_id,service_dates=excluded.service_dates,qb_line_ids=excluded.qb_line_ids;
    end if;
    n:=n+1;
  end loop;
  return n;
end;
$$;

-- Bind the approval to the destination. A team changing its QuickBooks
-- customer or company cannot silently reuse an earlier owner's decision.
create function repair_desk.paper_destination(org uuid,team uuid)
returns jsonb language sql stable set search_path = '' as $$
  select repair_desk.paper_payer(org,team)||jsonb_build_object(
    'realmId',(select realm_id from public.quickbooks_credentials where organization_id=org))
$$;
update repair_desk.slips s set payer_binding=repair_desk.paper_destination(s.organization_id,s.team_id)
  where team_id is not null and state in ('draft','held','ready');

create function repair_desk.bind_paper_approvals(org uuid,config jsonb,previous jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  entry jsonb;
  team uuid;
  ticket repair_desk.slips;
  previous_entry jsonb;
  binding jsonb;
  names jsonb:='[]'::jsonb;
  notes jsonb:='[]'::jsonb;
begin
  if jsonb_typeof(coalesce(config->'aliases','[]'))<>'array'
      or jsonb_typeof(coalesce(config->'confirmations','[]'))<>'array' then raise exception 'Check the owner approvals.'; end if;
  if exists(select from jsonb_array_elements(config->'aliases') a group by lower(btrim(a->>'name')) having count(*)>1)
    or exists(select from jsonb_array_elements(config->'confirmations') c group by lower(btrim(c->>'reference')) having count(*)>1)
    then raise exception 'Record one decision for each name and paper number.'; end if;
  for entry in select value from jsonb_array_elements(config->'units') loop
    if entry ? 'aliases' and (jsonb_typeof(entry->'aliases')<>'array' or exists(
      select from jsonb_array_elements(entry->'aliases') a where jsonb_typeof(a)<>'string' or btrim(a#>>'{}')='')) then
      raise exception 'Use nonempty part aliases.';
    end if;
  end loop;
  for entry in select value from jsonb_array_elements(config->'aliases') loop
    team:=(entry->>'teamId')::uuid;
    if jsonb_typeof(entry->'name') is distinct from 'string' or btrim(entry->>'name')=''
      or jsonb_typeof(entry->'evidence') is distinct from 'string' or btrim(entry->>'evidence')=''
      or not exists(select from public.teams t where t.id=team and t.organization_id=org) then
      raise exception 'Confirm the alias, team and evidence for this customer.';
    end if;
    if exists(select from public.teams t left join public.customers c on c.id=t.customer_id and c.organization_id=org
        where t.organization_id=org and t.id<>team and lower(btrim(entry->>'name')) in
          (lower(btrim(t.name)),lower(btrim(c.name)),lower(btrim(repair_desk.paper_payer(org,t.id)->>'payer')))) then
      raise exception 'This alias is the name of another team or payer. Verify the customer first.';
    end if;
    binding:=repair_desk.paper_destination(org,team);
    select a into previous_entry from jsonb_array_elements(previous->'aliases') a
      where lower(btrim(a->>'name'))=lower(btrim(entry->>'name'));
    if previous_entry is not null and previous_entry->>'evidence'=entry->>'evidence'
        and (previous_entry->>'teamId'<>team::text or previous_entry->'_destination' is distinct from binding) then
      raise exception 'The payer for % changed. Record fresh evidence before approving the alias.',entry->>'name';
    end if;
    names:=names||jsonb_build_array(jsonb_build_object('name',btrim(entry->>'name'),'teamId',team,
      'evidence',btrim(entry->>'evidence'),'_destination',binding));
  end loop;
  for entry in select value from jsonb_array_elements(config->'confirmations') loop
    select * into ticket from repair_desk.slips s where s.organization_id=org
      and lower(btrim(s.paper->>'reference'))=lower(btrim(entry->>'reference')) and btrim(entry->>'reference')<>'';
    if not found or jsonb_typeof(entry->'note') is distinct from 'string' or btrim(entry->>'note')='' then
      raise exception 'Choose an existing paper and record the owner decision.';
    end if;
    select c into previous_entry from jsonb_array_elements(previous->'confirmations') c
      where c->>'_id'=ticket.id::text and c->>'note'=btrim(entry->>'note');
    -- Re-saving unrelated settings must not reaffirm a changed destination.
    notes:=notes||jsonb_build_array(coalesce(previous_entry,jsonb_build_object(
      'reference',ticket.paper->>'reference','note',btrim(entry->>'note'),'_id',ticket.id,
      '_team',ticket.team_id,'_customer',ticket.paper->>'customer',
      '_destination',repair_desk.paper_destination(org,ticket.team_id))));
  end loop;
  return config||jsonb_build_object('aliases',names,'confirmations',notes);
end $$;

create function repair_desk.paper_visible_settings(org uuid,actor uuid,rights jsonb,config jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select config||jsonb_build_object(
    'aliases',coalesce((select jsonb_agg(a-'_destination') from jsonb_array_elements(config->'aliases') a
      where rights->>'admin'='true' or ((rights->'teamIds' ? (a->>'teamId')) and
        a->'_destination'=repair_desk.paper_destination(org,(a->>'teamId')::uuid))),'[]'),
    'confirmations',coalesce((select jsonb_agg(jsonb_build_object('reference',c->>'reference','note',c->>'note'))
      from jsonb_array_elements(config->'confirmations') c join repair_desk.slips s
        on s.id=(c->>'_id')::uuid and s.organization_id=org
      where rights->>'admin'='true' or (repair_desk.can_read_paper(s,actor,rights)
        and c->>'reference'=s.paper->>'reference' and
        ((c->>'_team') is null or (c->>'_team'=s.team_id::text and c->>'_customer'=s.paper->>'customer'
          and c->'_destination'=repair_desk.paper_destination(org,s.team_id))))),'[]'))
$$;

create function repair_desk.paper_customer_matches(org uuid,team uuid,written text,config jsonb)
returns boolean language sql stable set search_path = '' as $$
  select nullif(btrim(written),'') is not null and (
    exists(select from public.teams t left join public.customers c
      on c.id=t.customer_id and c.organization_id=org and c.status='active'
      where t.id=team and t.organization_id=org and lower(btrim(written)) in
        (lower(btrim(t.name)),lower(btrim(c.name)),lower(btrim(repair_desk.paper_payer(org,t.id)->>'payer'))))
    or exists(select from jsonb_array_elements(config->'aliases') a where a->>'teamId'=team::text
      and lower(btrim(a->>'name'))=lower(btrim(written)) and a->'_destination'=repair_desk.paper_destination(org,team)))
$$;

create or replace function repair_desk.paper_summary(s repair_desk.slips)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',s.id,'revision',s.revision,'state',s.state,'workOrderId',s.job_id,
    'totalCents',s.total_cents,'moves',s.moves,'invoice',s.receipt||coalesce((select jsonb_build_object(
      'payer',s.claim->>'payer','status',w.invoice_status,'balanceCents',w.invoice_balance_cents,
      'lastCheck',w.invoice_last_checked_at,'lastChange',w.invoice_last_synced_at,
      'sentAt',w.invoice_sent_at,'paidAt',w.invoice_paid_at) from public.work_orders w
        where w.organization_id=s.organization_id and w.id=s.job_id),'{}'),
    'owner',s.owner_label,'failure',s.failure,
    'updatedAt',s.updated_at)) || jsonb_build_object('paper',s.paper,'corrections',coalesce((
      select jsonb_agg(jsonb_build_object('at',e.happened_at,'reason',e.evidence->>'reason',
        'moves',e.evidence->'moves') order by e.id)
      from repair_desk.paper_events e where e.organization_id=s.organization_id and e.slip_id=s.id
        and e.action='reverse'),'[]'::jsonb))
$$;

create or replace function repair_desk.paper_desk(org uuid, actor uuid, rights jsonb, config jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  admin boolean := rights->>'admin'='true';
  can_move boolean := rights->>'issueStock'='true';
  teams jsonb := rights->'teamIds';
  result jsonb;
begin
  config:=repair_desk.paper_visible_settings(org,actor,rights,config);
  if not admin then
    config:=config || '{"grants":[]}'::jsonb;
    if not can_move then config:=config || '{"units":[]}'::jsonb; end if;
  end if;
  with machines as materialized (
    select e.* from public.equipment e
    where e.organization_id=org and teams ? e.team_id::text and service_passport.is_live_equipment(e.id)
  ), jobs as materialized (
    select w.id,w.equipment_id,w.title,w.completed_date,w.description,w.status,
      w.equipment_working_hours_at_creation as meter,s.paper->>'reference' as reference,
      coalesce(s.total_cents,(select sum(c.total_price_cents) from public.work_order_costs c where c.work_order_id=w.id)) as total,
      (w.quickbooks_invoice_id is not null or s.state in ('posted','billed') or
        exists(select from public.quickbooks_export_logs x where x.work_order_id=w.id and x.status='success')) is true as billed,
      (s.id is not null or exists(select from public.quickbooks_export_logs x where x.work_order_id=w.id and x.status='pending')
        or exists(select from public.mutation_receipts r where r.kind='qbo' and r.scope_id=org and r.actor_id=w.id)) as reserved
      from public.work_orders w join machines e on e.id=w.equipment_id
      left join repair_desk.slips s on s.reserved_job=w.id and s.organization_id=org
    where w.organization_id=org and w.status='completed' and w.completed_date is not null
  ), stock as materialized (
    select i.* from public.inventory_items i where i.organization_id=org and can_move
      and (admin or config->'units' @> jsonb_build_array(jsonb_build_object('itemId',i.id)))
  )
  select jsonb_build_object(
    'admin',admin,'settings',config,'grant',rights-'admin',
    'sync',coalesce((select jsonb_strip_nulls(jsonb_build_object(
        'lastAttempt',sc.last_attempt,'lastCheck',sc.last_check,'lastRun',sc.last_run,
        'issue',case when sc.last_attempt<current_timestamp-interval '2 hours' then 'The hourly invoice check is overdue.'
          when sc.issue is not null and sc.last_attempt<current_timestamp-interval '5 minutes'
            and sc.issue in ('Scheduled check queued. Waiting for confirmation.','Invoice check in progress.')
            then 'The scheduler did not finish. Check the invoice sync settings.'
          else sc.issue end)) from repair_desk.sync_checks sc where sc.organization_id=org),
          '{"issue":"No invoice check has run for this shop yet."}'::jsonb),
    'teams',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',t.id,'name',t.name,
      'customerName',c.name,'payer',repair_desk.paper_payer(org,t.id)->>'payer')) order by t.name)
      from public.teams t left join public.customers c
        on c.id=t.customer_id and c.organization_id=org and c.status='active'
      where t.organization_id=org and teams ? t.id::text),'[]'),
    'equipment',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',e.id,'name',e.name,'serial',e.serial_number,'teamId',e.team_id,'model',e.model,
      'manufacturer',e.manufacturer,'meter',e.working_hours)) order by e.name) from machines e),'[]'),
    'jobs',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',j.id,'equipmentId',j.equipment_id,
      'title',j.title,'serviceDate',j.completed_date::date,'reference',j.reference,'description',left(j.description,300),
      'status',j.status,'billed',j.billed,'reserved',j.reserved,'meter',j.meter,'totalCents',j.total)) order by j.completed_date desc) from jobs j
      where j.completed_date is not null),'[]'),
    'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.name) order by p.name)
      from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=org and m.status='active' and (admin or m.role in ('owner','admin') or
        exists(select from public.team_members tm where tm.user_id=m.user_id and teams ? tm.team_id::text
          and tm.role in ('technician','manager')))),'[]'),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'sku',coalesce(i.sku,''),
      'location',coalesce(i.location,''),'available',i.quantity_on_hand) order by i.name) from stock i),'[]'),
    'priorIssues',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'workOrderId',j.id,'itemId',i.id,
        'quantity',-x.change_amount,'source',coalesce(x.paper_source,i.location,''),'sourceVerified',
        nullif(btrim(x.paper_source),'') is not null,'reference',j.title,'before',x.previous_quantity,
        'after',x.new_quantity,'issuedAt',x.created_at,'eligible',not j.billed and
          (select sum(t.change_amount) from public.inventory_transactions t where t.work_order_id=x.work_order_id
             and t.organization_id=org and t.inventory_item_id=i.id)<=x.change_amount) order by x.created_at desc)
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

create or replace function repair_desk.save_paper(org uuid,actor uuid,rights jsonb,config jsonb,params jsonb)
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
      'teamId','equipmentId','workOrderId','performerId','po','related','invoiceDate','dueDate','reviewNote','newVisitReason','matchEvidence']) k
      where doc ? k and jsonb_typeof(doc->k)<>'string')
    or exists(select from unnest(array['approvedCents','ceilingCents']) k
      where doc ? k and (jsonb_typeof(doc->k)<>'number' or doc->>k !~ '^-?[0-9]{1,10}$'))
    or (doc ? 'ceilingIncludesTax' and jsonb_typeof(doc->'ceilingIncludesTax')<>'boolean')
    or (doc ? 'taxTreatment' and coalesce(doc->>'taxTreatment','') not in ('taxable','exempt'))
    or exists(select from unnest(array['source','holdDetails']) k where doc ? k and jsonb_typeof(doc->k)<>'object')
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
    if changed_hold and nullif(btrim(doc->>'reviewNote'),'') is null then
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
end $$;

-- A shared customer decision is one transaction over explicit slip versions.
-- Neither a stale selection nor a partially authorized group is applied.
create function repair_desk.match_papers(org uuid,actor uuid,rights jsonb,config jsonb,params jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  target uuid:=(params->>'teamId')::uuid;
  evidence text:=btrim(params->>'evidence');
  entry jsonb;
  s repair_desk.slips;
  doc jsonb;
  payer jsonb;
begin
  if target is null or not (rights->'teamIds' ? target::text) then raise exception 'Team unavailable.' using errcode='42501'; end if;
  if jsonb_typeof(params->'ids') is distinct from 'array' or jsonb_array_length(params->'ids') not between 1 and 250
      or jsonb_typeof(params->'evidence') is distinct from 'string' or nullif(evidence,'') is null then
    raise exception 'Choose the papers and record the evidence for the match.';
  end if;
  payer:=repair_desk.paper_destination(org,target);
  for entry in select value from jsonb_array_elements(params->'ids') order by value->>'id' loop
    select * into s from repair_desk.slips where id=(entry->>'id')::uuid and organization_id=org for update;
    if not found or not repair_desk.can_read_paper(s,actor,rights) then
      raise exception 'A selected paper is not available.' using errcode='42501';
    end if;
    if s.state not in ('held','draft') or s.revision is distinct from (entry->>'revision')::integer then
      raise exception 'A selected paper has changed. Reload the list.';
    end if;
    if (s.team_id is not null and s.team_id<>target)
      or not repair_desk.paper_customer_matches(org,target,s.paper->>'customer',config) then
      raise exception 'Confirm the customer on % separately. No papers were changed.',s.paper->>'reference';
    end if;
    doc:=s.paper||jsonb_build_object('teamId',target,'matchEvidence',evidence,'reviewNote',
      concat_ws(E'\n',nullif(s.paper->>'reviewNote',''),'Customer match: '||evidence));
    if nullif(payer->>'customerId','') is not null then
      doc:=jsonb_set(doc,'{holds}',(doc->'holds')-'Customer or payer');
    end if;
    perform repair_desk.save_paper(org,actor,rights,config,jsonb_build_object(
      'id',s.id,'revision',s.revision,'paper',doc));
    update repair_desk.slips set payer_binding=payer where id=s.id;
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(org,s.id,actor,'match',jsonb_build_object('previous',s.payer_binding,'destination',payer,
        'asWritten',s.paper->>'customer','reason',evidence));
  end loop;
  return repair_desk.paper_desk(org,actor,rights,config);
end $$;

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

create or replace function repair_desk.paper_total(s repair_desk.slips, config jsonb, rights jsonb, stock_only boolean)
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
  credits numeric:=0;
  parts numeric:=0;
  materials numeric:=0;
  labor numeric:=0;
  base_amount numeric;
  subtotal_basis numeric:=0;
  proof text;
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
    if not repair_desk.paper_customer_matches(s.organization_id,s.team_id,doc->>'customer',config)
        and not exists(select from jsonb_array_elements(config->'confirmations') c
          where c->>'_id'=s.id::text and c->>'reference'=doc->>'reference'
            and c->>'_team'=s.team_id::text and c->>'_customer'=doc->>'customer'
            and c->'_destination'=repair_desk.paper_destination(s.organization_id,s.team_id)) then
      raise exception 'The customer on the paper does not match. Verify the team or request owner confirmation for this payer.';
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
      if existing is null then
        perform pg_advisory_xact_lock(hashtextextended('visit:'||(doc->>'equipmentId')||':'||date_of_service,0));
        if nullif(btrim(doc->>'newVisitReason'),'') is null and exists(
            select from public.work_orders w where w.organization_id=s.organization_id
              and w.equipment_id=(doc->>'equipmentId')::uuid and w.status='completed'
              and w.completed_date::date=date_of_service) then
          raise exception 'A visit already exists for this machine and day. Match it or document a separate visit.';
        end if;
      end if;
    elsif rights->>'createEquipment' is distinct from 'true' or exists (
      select from unnest(array['name','model','manufacturer','serial','location']) k
      where nullif(btrim(doc->'newEquipment'->>k),'') is null) then
      raise exception 'Choose equipment or complete the new machine details.';
    end if;
  end if;
  -- Apply percentages last. A fee never contributes to another percentage.
  for line in select value from jsonb_array_elements(doc->'lines') order by (value ? 'percentBps') loop
    if line->>'priorRequired'='true' and line->>'usage' is distinct from 'prior' then
      raise exception 'Match the earlier stock issue. Do not withdraw the same material again.';
    end if;
    if stock_only and line->>'usage' not in ('stock','prior') then continue; end if;
    if line->>'needsReview'='true' then raise exception 'Confirm the suggested line for %.',line->>'description'; end if;
    proof:=coalesce(nullif(btrim(line->>'evidence'),''),nullif(btrim(doc->>'reviewNote'),''));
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
      if not found then raise exception 'Select an available stock item.'; end if;
      if line->>'usage'='stock' and jsonb_array_length(s.moves)=0 and
          (nullif(btrim(source),'') is null or source is distinct from line->>'source') then
        raise exception 'Verify the stock location and select the item again.';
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
            and x.transaction_type='work_order' and (
              (nullif(btrim(x.paper_source),'') is not null and x.paper_source=line->>'source')
              or (nullif(btrim(x.paper_source),'') is null and nullif(btrim(line->>'evidence'),'') is not null
                and nullif(btrim(line->>'source'),'') is not null)))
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
        if existing is not null and jsonb_array_length(s.moves)=0 and coalesce((
            select -sum(x.change_amount) from public.inventory_transactions x where x.organization_id=s.organization_id
              and x.inventory_item_id=item and x.work_order_id=existing),0)>0 then
          raise exception 'This part was issued on the selected job already. Match its original movement.';
        end if;
        has_stock:=true;
        select exists(select from jsonb_array_elements(s.moves) m where m->>'lineId'=line->>'id'
          and m->>'itemId'=item::text and (m->>'before')::integer-(m->>'after')::integer=count_qty) into known_issue;
        if jsonb_array_length(s.moves)>0 and not known_issue then raise exception 'Stock on this job has changed.'; end if;
      end if;
    end if;
    if not sale then continue; end if;
    if line->>'waived'='true' then
      if proof is null then raise exception 'Document the waiver.'; end if;
      continue;
    end if;
    if jsonb_typeof(line->'priceCents') is distinct from 'number' or line->>'priceCents' !~ '^[0-9]{1,9}$' then
      raise exception 'Enter a verified price in cents or record a waiver.';
    end if;
    price:=(line->>'priceCents')::numeric;
    if price=0 then raise exception 'Record a waiver for a free line.'; end if;
    if line->>'priceSource'='shop' then
      if expected is distinct from price then raise exception 'Shop price changed. Check this line again.'; end if;
    elsif line->>'priceSource' is distinct from 'paper' or proof is null then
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
    if line->>'kind'='credit' then
      if qty<>1 or line->>'usage'<>'none' or line->>'priceSource'<>'paper'
        or nullif(btrim(line->>'evidence'),'') is null or line ? 'percentBps' or line ? 'markupBps' then
        raise exception 'Confirm one credit amount with evidence and no stock movement.';
      end if;
      credits:=credits+amount;
      amount:=-amount;
    elsif line ? 'percentBps' or line ? 'base' then
      if line->>'usage'<>'none' or qty<>1 or line->>'kind' not in ('supply','fee')
        or line->>'priceSource'<>'paper' or line ? 'markupBps' or nullif(btrim(line->>'evidence'),'') is null
        or not (line ? 'base' and line ? 'percentBps') or (line->>'percentBps')::numeric not between 1 and 10000 then
        raise exception 'Confirm the percentage fee, its base and supporting evidence.';
      end if;
      base_amount:=case line->>'base'
        when 'labor' then labor when 'materials' then materials when 'subtotal' then subtotal_basis end;
      if amount is distinct from round(base_amount*(line->>'percentBps')::numeric/10000) then
        raise exception 'The percentage fee does not match the confirmed base.';
      end if;
    else
      if line->>'kind'='labor' then labor:=labor+amount; end if;
      if line->>'kind' in ('part','supply') then materials:=materials+amount; end if;
      if line->>'kind'='part' then parts:=parts+amount; end if;
    end if;
    total:=total+amount;
    if not (line ? 'percentBps') then subtotal_basis:=total; end if;
  end loop;
  if has_stock and jsonb_array_length(s.moves)=0 and exists(
      select from jsonb_array_elements(doc->'lines') l join public.inventory_items i on i.id::text=l->>'itemId'
      where l->>'usage'='stock' and i.organization_id=s.organization_id
      group by i.id having sum((l->>'stockQuantity')::integer)>i.quantity_on_hand) then
    raise exception 'Insufficient stock for the combined quantities. Verify the item and bin.';
  end if;
  if stock_only and not has_stock then raise exception 'Choose a stock line to issue.'; end if;
  if credits>parts then raise exception 'A credit cannot exceed the parts on this invoice.'; end if;
  if sale and (total<=0 or total>2147483647 or total<>(doc->>'approvedCents')::numeric
      or total>(doc->>'ceilingCents')::numeric) then
    raise exception 'Verify the charges against the approved subtotal and limit.';
  end if;
  return total::integer;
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
      if line->>'usage'='prior' then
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

revoke all on function
  repair_desk.capture_paper_source(),
  repair_desk.protect_invoice_check(),
  repair_desk.paper_destination(uuid,uuid),
  repair_desk.bind_paper_approvals(uuid,jsonb,jsonb),
  repair_desk.paper_visible_settings(uuid,uuid,jsonb,jsonb),
  repair_desk.paper_customer_matches(uuid,uuid,text,jsonb),
  repair_desk.match_papers(uuid,uuid,jsonb,jsonb,jsonb)
from public,anon,authenticated;
notify pgrst,'reload schema';
