-- A quote is a separate, customer-reviewed snapshot, never a charge or a stock movement.
create schema repair_desk;
revoke all on schema repair_desk from public,anon,authenticated;
grant usage on schema repair_desk to anon,authenticated;

create table repair_desk.estimates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  work_order_id uuid not null references public.work_orders on delete cascade,
  revision integer not null,
  shop text not null,
  scope text not null,
  lines jsonb not null,
  total bigint not null check (total > 0),
  issued_by uuid not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  link_hash bytea unique,
  state text not null default 'pending' check (state in ('pending','approved','declined','withdrawn')),
  signer text,
  decided_at timestamptz,
  withdrawn_by uuid,
  unique(work_order_id, revision)
);
create index estimates_shop on repair_desk.estimates(organization_id);
create unique index one_pending_estimate on repair_desk.estimates(work_order_id) where state='pending';

create table repair_desk.cores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  work_order_id uuid not null references public.work_orders on delete cascade,
  part text not null,
  vendor text not null,
  cents integer not null check (cents>0),
  due date not null,
  stage integer not null check (stage between 0 and 3) default 0,
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid not null
);
create index cores_order on repair_desk.cores(work_order_id);
create index cores_due on repair_desk.cores(organization_id, due) where stage<3;
create table repair_desk.pricing (
  organization_id uuid primary key references public.organizations on delete cascade,
  tiers jsonb not null,
  changed_by uuid not null
);

alter table repair_desk.estimates enable row level security;
alter table repair_desk.cores enable row level security;
alter table repair_desk.pricing enable row level security;
revoke all on all tables in schema repair_desk from public,anon,authenticated;

-- Deliberately omit inventory keys, notes, supplier cost and internal identities.
create function repair_desk.summary(e repair_desk.estimates)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'shop',e.shop,'scope',e.scope,'lines',e.lines,'total',e.total,'revision',e.revision,
    'state',case when e.state='pending' and e.expires_at<=now() then 'expired' else e.state end,
    'issuedAt',e.issued_at,'expiresAt',e.expires_at,'decidedAt',e.decided_at,'signer',e.signer)
$$;

create function repair_desk.issue(ticket public.work_orders, payload jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  entry jsonb;
  item text;
  qty numeric;
  price integer;
  amount bigint := 0;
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
    shop,scope,lines,total,link_hash)
  select ticket.organization_id,ticket.id,coalesce(latest.revision,0)+1,auth.uid(),
    o.name,description,details,amount,extensions.digest(secret,'sha256')
    from public.organizations o where o.id=ticket.organization_id;
  return secret;
end $$;

-- Reopening a ticket must not reactivate an old approval link.
create function repair_desk.close_pending() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update repair_desk.estimates set state='withdrawn',withdrawn_by=auth.uid(),link_hash=null
    where work_order_id=new.id and state='pending';
  return new;
end $$;
create trigger cancel_pending_estimate after update of status on public.work_orders
for each row when (new.status in ('completed','cancelled')) execute function repair_desk.close_pending();

-- A bearer link has 256 random bits. Only the digest persists. The same row lock
-- serializes approval, rejection and withdrawal. Never accept a client-supplied scope.
create function repair_desk.review_estimate(p_token text,p_decision text,p_signer text,p_consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  quote repair_desk.estimates;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select e.* into quote from repair_desk.estimates e
    join public.work_orders w on w.id=e.work_order_id and w.organization_id=e.organization_id
    where e.link_hash=extensions.digest(p_token,'sha256') and e.state='pending'
      and w.status not in ('completed','cancelled')
      and not exists (select 1 from service_passport.custody c where c.equipment_id=w.equipment_id
        and (c.released_at is not null or c.scheduled_at<=clock_timestamp()))
    for update of e;
  if not found or quote.expires_at<=clock_timestamp() then return null; end if;
  if p_decision is not null then
    if p_decision not in ('approved','declined') or p_consent is not true
      or p_signer is null or length(btrim(p_signer)) not between 2 and 100
      or btrim(p_signer) !~ '[^[:space:]]' or p_signer ~ '[[:cntrl:]]' then
      raise exception 'Enter your name and confirm your decision';
    end if;
    update repair_desk.estimates set state=p_decision,decided_at=clock_timestamp(),
      signer=btrim(p_signer),link_hash=null where id=quote.id returning * into quote;
  end if;
  return repair_desk.summary(quote);
end $$;

create function repair_desk.save_pricing(org uuid, params jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  tier jsonb;
  floor_cents integer;
  rate integer;
  prev integer;
  result jsonb := '[]';
begin
  if jsonb_typeof(params->'tiers') is distinct from 'array' or jsonb_array_length(params->'tiers')>12 then
    raise exception 'Use up to 12 cost tiers';
  end if;
  for tier in select * from jsonb_array_elements(params->'tiers') loop
    floor_cents := (tier->>'from')::integer;
    rate := (tier->>'bps')::integer;
    if floor_cents is null or floor_cents not between 0 and 99999999 or rate is null or rate not between 0 and 100000
       or (prev is null and floor_cents<>0) or floor_cents<=prev then
      raise exception 'Use increasing costs starting at zero and markups from 0 to 1000 percent';
    end if;
    prev := floor_cents;
    result := result || jsonb_build_object('from',floor_cents,'bps',rate);
  end loop;
  insert into repair_desk.pricing(organization_id,tiers,changed_by) values(org,result,auth.uid())
    on conflict (organization_id) do update set tiers=excluded.tiers,changed_by=auth.uid();
end $$;

create function repair_desk.track_core(ticket public.work_orders, params jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  label text := btrim(params->>'part');
  supplier text := btrim(params->>'vendor');
  price integer := (params->>'cents')::integer;
  deadline date := (params->>'due')::date;
begin
  if params->>'id' is not null then
    update repair_desk.cores set stage=(params->>'stage')::integer,
      changed_at=clock_timestamp(),changed_by=auth.uid()
      where id=(params->>'id')::uuid and organization_id=ticket.organization_id and work_order_id=ticket.id
        and changed_at=(params->>'changedAt')::timestamptz
        and abs(stage-(params->>'stage')::integer)=1;
    if not found then raise exception 'Check the latest core status'; end if;
    return;
  end if;
  if length(coalesce(label,'')) not between 1 and 160 or length(coalesce(supplier,'')) not between 1 and 120
     or price is null or price<=0 or deadline is null or not isfinite(deadline) then
    raise exception 'Enter a part, vendor, positive core charge and due date';
  end if;
  insert into repair_desk.cores(organization_id,work_order_id,part,vendor,cents,due,changed_by)
    values(ticket.organization_id,ticket.id,label,supplier,price,deadline,auth.uid());
end $$;

-- No direct table privileges. Only stock users may read pricing outside the admin tools.
create function repair_desk.manage_repairs(p_org uuid,p_action text,p_ticket uuid,p_params jsonb)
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
    'locked',coalesce(locked,false),'tiers',coalesce(tiers,'[]'),'token',secret);
end $$;

revoke execute on all functions in schema repair_desk from public,anon,authenticated;
-- rpc-anon-grant-allowed: review_estimate
-- rpc-authenticated-grant-allowed: review_estimate
-- rpc-authenticated-grant-allowed: manage_repairs
GRANT EXECUTE ON FUNCTION repair_desk.review_estimate(text,text,text,boolean) TO anon;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.review_estimate(text,text,text,boolean) TO authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION repair_desk.manage_repairs(uuid,text,uuid,jsonb) TO authenticated;

create function public.manage_repairs(p_org uuid,p_action text,p_ticket uuid default null,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select repair_desk.manage_repairs(p_org,p_action,p_ticket,p_params)
$$;
create function public.review_estimate(p_token text,p_decision text default null,p_signer text default null,p_consent boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select repair_desk.review_estimate(p_token,p_decision,p_signer,p_consent)
$$;
revoke execute on function public.manage_repairs(uuid,text,uuid,jsonb),
  public.review_estimate(text,text,text,boolean) from public,anon,authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.manage_repairs(uuid,text,uuid,jsonb) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.review_estimate(text,text,text,boolean) TO authenticated;
-- rpc-allowlist: anonPublicRpc
GRANT EXECUTE ON FUNCTION public.review_estimate(text,text,text,boolean) TO anon;
