-- Separate the private purchase file from the operational machine. A pending
-- delivery needs neither a fleet record, a fabricated meter reading nor a QR tag.
create schema equipment_trade;
revoke all on schema equipment_trade from public,anon,authenticated;
grant usage on schema equipment_trade to authenticated;

create table equipment_trade.files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  equipment_id uuid references public.equipment on delete no action deferrable initially deferred,
  existing boolean not null,
  stage text not null default 'draft' check (stage in ('draft','stock','selling','sold','released','cancelled')),
  revision integer not null default 1,
  intake jsonb not null default '{}',
  costs jsonb not null default '[]',
  sale jsonb not null default '{}',
  proofs jsonb not null default '{}',
  received_at timestamptz,
  sold_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  unique(organization_id,id),
  check (stage in ('draft','cancelled') or equipment_id is not null)
);
create unique index one_purchase_per_unit on equipment_trade.files(equipment_id) where stage<>'cancelled';
create index trade_by_shop on equipment_trade.files(organization_id,updated_at desc);
create index trade_unit on equipment_trade.files(equipment_id);

create table equipment_trade.history (
  organization_id uuid not null,
  file_id uuid not null,
  revision integer not null,
  action text not null,
  actor uuid,
  reason text,
  at_time timestamptz not null default clock_timestamp(),
  snapshot jsonb not null,
  primary key(organization_id,file_id,revision),
  foreign key (organization_id,file_id) references equipment_trade.files(organization_id,id) on delete cascade
);
alter table equipment_trade.files enable row level security;
alter table equipment_trade.history enable row level security;
revoke all on all tables in schema equipment_trade from public,anon,authenticated;

alter table private_evidence.documents drop constraint documents_subject_check,
  add constraint documents_subject_check check(subject in ('shop','customer','equipment','ticket','paper','acquisition'));
alter table private_evidence.documents drop constraint documents_kind_check,
  add constraint documents_kind_check check(kind in ('ownership','lien','payoff','liability','property','resale','exemption',
    'agriculture','timber','warranty','repair_approval','purchase_order','rental','inspection','training','other',
    'serial_plate','lien_release','sale_bill'));
alter table private_evidence.uses drop constraint uses_target_check,
  add constraint uses_target_check check(target in ('equipment','ticket','paper','acquisition','sale'));

-- Pickup paperwork belongs to the private file even before an equipment ID exists.
create or replace function private_evidence.label(org uuid,subject text,item uuid)
returns text language sql stable set search_path='' as $$
  select case subject
    when 'shop' then (select name from public.organizations where id=org and id=item)
    when 'equipment' then (select concat_ws(' · ',name,serial_number) from public.equipment where organization_id=org and id=item)
    when 'customer' then (select name from public.customers where organization_id=org and id=item)
    when 'ticket' then (select title from public.work_orders where organization_id=org and id=item)
    when 'paper' then (select coalesce(nullif(btrim(paper->>'reference'),''),'Paper '||right(id::text,8))
      from repair_desk.slips where organization_id=org and id=item)
    when 'acquisition' then (select concat_ws(' · ',intake->>'name',right(id::text,8))
      from equipment_trade.files where organization_id=org and id=item)
  end
$$;

create or replace function private_evidence.related(org uuid, target text, item uuid)
returns table(kind text, entity uuid) language sql stable set search_path='' as $$
  with paper as (
    select s.reserved_job job,s.team_id team,nullif(s.paper->>'equipmentId','')::uuid machine
    from repair_desk.slips s where target='paper' and s.id=item and s.organization_id=org
  ), job as (
    select w.id,w.equipment_id from public.work_orders w where w.organization_id=org and
      ((target='ticket' and w.id=item) or w.id=(select job from paper))
  ), units as (
    -- A ticket may cover several units. A finished visit covers just the
    -- selected unit, even when the visit references a multi-unit ticket.
    select item where target='equipment'
    union select equipment_id from job where target='ticket'
    union select x.equipment_id from public.work_order_equipment x
      join job j on j.id=x.work_order_id where target='ticket'
    union select coalesce(p.machine,j.equipment_id) from paper p left join job j on j.id=p.job
  ), machine as (
    select e.id,e.team_id,e.customer_id from public.equipment e where e.organization_id=org and e.id in (select * from units)
  )
  select target,item
  union select 'ticket',id from job
  union select 'equipment',id from machine
  union select 'customer',customer_id from machine
  union select 'customer',customer_id from public.teams t where t.organization_id=org and
    (t.id in (select team_id from machine) or t.id=(select team from paper))
  union select 'acquisition',f.id from equipment_trade.files f
    where target='equipment' and f.organization_id=org and f.equipment_id=item and f.stage<>'cancelled'
  union select 'equipment',f.equipment_id from equipment_trade.files f
    where target='acquisition' and f.organization_id=org and f.id=item
$$;

-- The client sends decimal strings, never binary floating point totals.
create function equipment_trade.cents(amount text)
returns bigint language plpgsql immutable set search_path='' as $$
begin
  if coalesce(amount,'')='' then return 0; end if;
  if amount !~ '^[0-9]{1,9}([.][0-9]{1,2})?$' then raise exception 'Invalid dollar amount'; end if;
  return (amount::numeric * 100)::bigint;
end $$;

create function equipment_trade.totals(f equipment_trade.files)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  landed bigint := equipment_trade.cents(f.intake->>'price')+equipment_trade.cents(f.intake->>'premium')
    +equipment_trade.cents(f.intake->>'freight')+equipment_trade.cents(f.intake->>'fees')
    +equipment_trade.cents(f.intake->>'tax');
  price bigint := equipment_trade.cents(f.sale->>'price');
  trade bigint := equipment_trade.cents(f.sale->>'trade');
  tax bigint := equipment_trade.cents(f.sale->>'tax')+equipment_trade.cents(f.sale->>'surcharge');
  work bigint;
begin
  select coalesce(sum(equipment_trade.cents(line->>'amount')),0) into work from jsonb_array_elements(f.costs) line;
  return jsonb_build_object('landed',landed,'work',work,'invested',landed+work,
    'due',price+tax-trade,'margin',price-landed-work);
end $$;

create function equipment_trade.requirements(f equipment_trade.files)
returns table(slot text,label text,kinds text[],side text) language sql immutable set search_path='' as $$
  select key,title,allowed,phase from (values
    ('purchase','Purchase invoice, title or bill of sale',array['ownership'],'acquisition',true),
    ('plate','Serial or PIN plate photo',array['serial_plate'],'acquisition',true),
    ('liens','Lien search',array['lien'],'acquisition',true),
    ('priorRelease','Previous lender release',array['lien_release'],'acquisition',f.intake->>'priorLien'='yes'),
    ('purchaseCert','Purchase resale certificate',array['resale'],'acquisition',f.intake->>'taxBasis'='resale'),
    ('bill','Signed sale agreement',array['sale_bill'],'sale',true),
    ('buyerCert','Buyer certificate',array['resale','agriculture','timber','exemption'],'sale',f.sale->>'taxBasis'='certificate'),
    ('payoff','Payoff letter',array['payoff'],'sale',f.intake->>'financed'='yes'),
    ('clearance','Lender release',array['lien_release'],'sale',f.intake->>'financed'='yes')
  ) r(key,title,allowed,phase,needed)
  where needed and (phase='acquisition' or f.stage in ('selling','sold','released'))
$$;

-- Always check ownership, subject, file kind and dates using stored records.
-- Shop certificates cannot stand in for buyer certificates or unit-specific liens.
create function equipment_trade.options(f equipment_trade.files)
returns table(slot text,version_id uuid,document_id uuid,caption text,valid boolean,pinned boolean)
language sql stable set search_path='' as $$
  select r.slot,v.id,d.id,concat(d.title,' · v',v.version,' · ',right(v.id::text,6),
      case when v.expires_on is not null then ' · expires '||v.expires_on end,
      case when v.review_on is not null then ' · review '||v.review_on end),
    coalesce((d.archived_at is null or u.id is not null)
      and private_evidence.decision(v.id)='verify'
      and (v.valid_from is null or t.day>=v.valid_from)
      and (v.expires_on is null or t.day<=v.expires_on)
      and (v.review_on is null or t.day<v.review_on)
      and (r.slot<>'plate' or v.content_type in ('image/png','image/jpeg')),false),
    u.id is not null
  from equipment_trade.requirements(f) r
  cross join lateral (select case when r.side='sale' then nullif(f.sale->>'day','')::date
    else nullif(f.intake->>'day','')::date end as day) t
  join private_evidence.documents d on d.organization_id=f.organization_id and d.kind=any(r.kinds)
    and ((d.subject='acquisition' and d.subject_id=f.id)
      or (d.subject='equipment' and d.subject_id=f.equipment_id)
      or (r.slot='purchaseCert' and d.subject='shop' and d.subject_id=f.organization_id)
      or (r.slot='buyerCert' and d.subject='customer' and d.subject_id::text=f.sale->>'customer'))
  join private_evidence.versions v on v.organization_id=d.organization_id and v.document_id=d.id
  left join private_evidence.uses u on u.organization_id=d.organization_id and u.document_id=d.id
    and u.version_id=v.id and u.target_id=f.id and u.target=r.side and u.used_on=t.day and u.withdrawn_at is null
$$;

create function equipment_trade.open_jobs(org uuid,unit uuid)
returns integer language sql stable set search_path='' as $$
  select count(*)::integer from public.work_orders w where w.organization_id=org
    and w.status not in ('completed','cancelled') and (w.equipment_id=unit or exists(
      select from public.work_order_equipment x where x.work_order_id=w.id and x.equipment_id=unit))
$$;

-- Review a saved revision. Historical purchase proof is assessed on its original
-- date. Lender clearance must still cover the actual handoff date.
create function equipment_trade.holds(f equipment_trade.files,handoff date default null)
returns text[] language plpgsql stable set search_path='' as $$
declare
  b jsonb:=f.intake;
  s jsonb:=f.sale;
  h text[]:='{}';
  e public.equipment;
  r record;
  purchased date:=nullif(b->>'day','')::date;
  sold date:=nullif(s->>'day','')::date;
  closing boolean:=f.stage in ('selling','sold','released');
begin
  if f.stage in ('cancelled','released') then return h; end if;
  select * into e from public.equipment where organization_id=f.organization_id and id=f.equipment_id;
  if f.stage='draft' then
    if exists(select from unnest(array['seller','source','reference','make','model','serial','kind','use','price','location','meter']) x
      where nullif(btrim(b->>x),'') is null)
      then h:=array_append(h,'Complete the seller, purchase, machine and intake fields.'); end if;
    if purchased is null or purchased>current_date or nullif(b->>'arrived','') is null
        or (b->>'arrived')::date>current_date then h:=array_append(h,'Record the purchase and physical arrival dates.'); end if;
    if b->>'meter' in ('working','replaced','rollover','mismatch') and nullif(b->>'hours','') is null
        then h:=array_append(h,'Record the displayed meter reading.'); end if;
    if coalesce(b->>'priorLien','') not in ('yes','no') or coalesce(b->>'financed','') not in ('yes','no')
        then h:=array_append(h,'Resolve the seller lien check and financing status.'); end if;
    if b->>'financed'='yes' and (nullif(btrim(b->>'lender'),'') is null or nullif(b->>'advance','') is null
        or nullif(b->>'balance','') is null or nullif(b->>'payoffDue','') is null)
        then h:=array_append(h,'Record the lender, advance, payoff balance and due date.'); end if;
    if coalesce(b->>'taxBasis','') not in ('paid','resale','other')
        or (b->>'taxBasis'='resale' and b->>'use'='shop_use')
        or (b->>'taxBasis'='other' and nullif(btrim(b->>'taxNote'),'') is null)
        then h:=array_append(h,'Review the purchase tax treatment for the intended use.'); end if;
    if b->>'checked' is distinct from 'yes' then h:=array_append(h,'Confirm physical identity, seller and lien review.'); end if;
    if f.existing and row(b->>'serial',b->>'make',b->>'model',b->>'kind',b->>'use')
        is distinct from row(e.serial_number,e.manufacturer,e.model,e.equipment_kind::text,e.asset_classification::text)
        then h:=array_append(h,'Refresh the machine details and classification.'); end if;
    if not f.existing and exists(select from public.equipment x where x.organization_id=f.organization_id
        and upper(btrim(x.serial_number))=upper(btrim(b->>'serial')) and x.service_released_at is null)
        then h:=array_append(h,'This serial is already in the fleet. Start from the existing machine.'); end if;
  end if;
  if f.equipment_id is not null and (e.id is null or e.service_released_at is not null or
      (f.stage<>'sold' and e.ownership_type is distinct from 'shop') or
      (f.stage='sold' and e.ownership_type is distinct from 'customer')) then
    h:=array_append(h,'Check the active equipment record and its ownership.');
  end if;
  if closing then
    if f.stage='selling' and (coalesce(e.asset_classification::text,'') not in ('resale_inventory','rental_and_resale')
        or e.asset_classification::text is distinct from s->>'use') then
      h:=array_append(h,'Confirm the current resale classification and save the sale again.'); end if;
    if sold is null or sold>current_date or sold<greatest(purchased,(b->>'arrived')::date)
        then h:=array_append(h,'Choose a sale date on or after purchase and arrival, through today.'); end if;
    if exists(select from unnest(array['buyer','address','reference','price','meter','terms','payment','taxBasis']) x
        where nullif(btrim(s->>x),'') is null) or equipment_trade.cents(s->>'price')=0
        then h:=array_append(h,'Complete buyer, agreement, price, payment and tax details.'); end if;
    if equipment_trade.cents(s->>'trade')>equipment_trade.cents(s->>'price')
        then h:=array_append(h,'Trade credit exceeds the price.'); end if;
    if s->>'meter' in ('working','replaced','rollover','mismatch') and nullif(s->>'hours','') is null
        then h:=array_append(h,'Record the outgoing meter reading.'); end if;
    if s->>'taxBasis'='other' and nullif(btrim(s->>'taxNote'),'') is null
        then h:=array_append(h,'Record the tax review reference.'); end if;
    if b->>'financed'='yes' and (s->>'settled' is distinct from 'yes' or nullif(btrim(s->>'settlement'),'') is null)
        then h:=array_append(h,'Confirm payoff and record the lender settlement reference.'); end if;
    if s->>'checked' is distinct from 'yes' then h:=array_append(h,'Confirm payment, terms, return of custody and readiness.'); end if;
    if equipment_trade.open_jobs(f.organization_id,f.equipment_id)>0 then
      h:=array_append(h,'Resolve open work orders before handoff.'); end if;
    if exists(select from public.evidence_notices n where n.organization_id=f.organization_id
        and n.subject='equipment' and n.subject_id=f.equipment_id)
        then h:=array_append(h,'Clear outstanding office review notices on this machine.'); end if;
    if coalesce(f.proofs->>'priorRelease','')<>'' and f.proofs->>'priorRelease'=f.proofs->>'clearance'
        and b->>'priorLien'='yes' and b->>'financed'='yes' then
      h:=array_append(h,'Use separate releases for the seller and the shop lender.'); end if;
  end if;
  for r in select req.*,o.valid,o.pinned,v.expires_on,v.review_on,v.valid_from
      from equipment_trade.requirements(f) req left join equipment_trade.options(f) o on o.slot=req.slot
        and o.version_id::text=f.proofs->>req.slot left join private_evidence.versions v on v.id=o.version_id loop
    if r.valid is not true
        or ((handoff is not null or (r.side='acquisition' and f.stage<>'draft')) and not r.pinned)
        or (handoff is not null and r.slot in ('payoff','clearance') and
          (handoff>r.expires_on or handoff>=r.review_on or handoff<r.valid_from)) then
      h:=array_append(h,'Check verified evidence · '||r.label);
    end if;
  end loop;
  return h;
end $$;

-- Private fields are bounded strings. Reject unknown flags, non-finite dates,
-- negative money, floating-point approximations and cross-tenant references.
create function equipment_trade.fields(payload jsonb,allowed text[])
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  pair record;
  value_text text;
  clean jsonb:='{}';
begin
  if jsonb_typeof(payload) is distinct from 'object' then raise exception 'Invalid fields'; end if;
  for pair in select * from jsonb_each(payload) loop
    value_text:=btrim(pair.value#>>'{}');
    if not (pair.key=any(allowed)) or jsonb_typeof(pair.value)<>'string' or length(value_text)>350
      then raise exception 'Invalid field'; end if;
    if value_text='' then continue; end if;
    if pair.key in ('day','arrived','payoffDue') then
      if value_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or not isfinite(value_text::date)
        then raise exception 'Check dates'; end if;
    elsif pair.key in ('price','amount','tax','freight','premium','fees','advance','balance','trade','surcharge') then
      perform equipment_trade.cents(value_text);
    elsif (pair.key='meter' and value_text not in ('working','broken','replaced','rollover','mismatch','unavailable'))
      or (pair.key='hours' and value_text !~ '^[0-9]{1,8}([.][0-9]{1,2})?$')
      or (pair.key='identifier' and value_text not in ('serial','pin','vin','other'))
      or (pair.key='terms' and value_text not in ('as_is','warranty'))
      or (pair.key='category' and value_text not in ('parts','labor','outside','other'))
      or (pair.key='use' and value_text not in ('resale_inventory','rental_and_resale','shop_use','rental_fleet'))
      or (pair.key='kind' and value_text not in ('off_road','motor_vehicle','trailer','attachment','other'))
      or (pair.key in ('checked','priorLien','financed','settled') and value_text not in ('yes','no'))
      then raise exception 'Invalid selection or meter value';
    end if;
    clean:=clean||jsonb_build_object(pair.key,value_text);
  end loop;
  return clean;
end $$;

create function equipment_trade.lock_proof(f equipment_trade.files)
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from private_evidence.documents d where d.organization_id=f.organization_id and exists(
    select from private_evidence.versions v join jsonb_each_text(f.proofs) kv on v.id::text=kv.value
      where v.organization_id=d.organization_id and v.document_id=d.id)
    order by d.id for update;
end $$;

-- A specific use, not a pointer to the latest upload. Withdrawing/replacing
-- one transaction link must leave other buyers, visits and versions intact.
create function equipment_trade.bind(f equipment_trade.files,phase text,why text)
returns void language plpgsql set search_path='' as $$
declare
  r record;
  link private_evidence.uses;
  use_day date:=(case when phase='sale' then f.sale else f.intake end->>'day')::date;
  title text:=private_evidence.label(f.organization_id,'acquisition',f.id);
begin
  for link in select u.* from private_evidence.uses u where u.organization_id=f.organization_id and u.target=phase
      and u.target_id=f.id and u.withdrawn_at is null and not exists (
        select from equipment_trade.requirements(f) req where req.side=phase and f.proofs->>req.slot=u.version_id::text) loop
    if why is null then raise exception 'Record why the evidence changed'; end if;
    update private_evidence.uses set withdrawn_at=clock_timestamp(),withdrawn_by=auth.uid(),withdrawal_reason=why where id=link.id;
    insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
      values(f.organization_id,link.document_id,link.version_id,'withdraw',auth.uid(),title);
    update private_evidence.documents set revision=revision+1 where id=link.document_id and organization_id=f.organization_id;
  end loop;
  for r in select req.label,o.* from equipment_trade.requirements(f) req join equipment_trade.options(f) o
      on o.slot=req.slot and o.version_id::text=f.proofs->>req.slot where req.side=phase and not o.pinned and o.valid loop
    insert into private_evidence.uses(organization_id,document_id,version_id,target,target_id,target_name,used_on,reason,linked_by)
      values(f.organization_id,r.document_id,r.version_id,phase,f.id,title,use_day,r.label,auth.uid());
    insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
      values(f.organization_id,r.document_id,r.version_id,'link',auth.uid(),title);
    update private_evidence.documents set revision=revision+1 where id=r.document_id and organization_id=f.organization_id;
  end loop;
end $$;

create function equipment_trade.audit(f equipment_trade.files,op text,why text default null)
returns void language sql set search_path='' as $$
  insert into equipment_trade.history(organization_id,file_id,revision,action,actor,reason,snapshot)
    values(f.organization_id,f.id,f.revision,op,case when op not in ('released','paused') then auth.uid() end,why,to_jsonb(f))
$$;

create function equipment_trade.identity_fields(e public.equipment)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('name',e.name,'make',e.manufacturer,'model',e.model,'serial',e.serial_number,
    'kind',e.equipment_kind,'use',e.asset_classification,'location',coalesce(e.location,'')))
$$;

create function equipment_trade.summary(f equipment_trade.files)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',f.id,'stage',f.stage,'revision',f.revision,'equipment',f.equipment_id,'existing',f.existing,
    'name',f.intake->>'name','serial',f.intake->>'serial','seller',f.intake->>'seller','buyer',f.sale->>'buyer',
    'day',f.intake->>'day','soldOn',f.sale->>'day','updated',f.updated_at,'totals',equipment_trade.totals(f),
    'payoffDue',case when f.intake->>'financed'='yes' and f.stage in ('draft','stock','selling') then f.intake->>'payoffDue' end)
$$;

create function equipment_trade.details(f equipment_trade.files)
returns jsonb language sql stable set search_path='' as $$
  select equipment_trade.summary(f)||jsonb_build_object('intake',f.intake,'sale',f.sale,'costs',f.costs,'proofs',f.proofs,
    'machine',(select equipment_trade.identity_fields(e)||jsonb_build_object('owner',e.ownership_type,'hours',e.working_hours)
      from public.equipment e where e.id=f.equipment_id and e.organization_id=f.organization_id),
    'scheduled',(select scheduled_at from service_passport.custody where equipment_id=f.equipment_id and organization_id=f.organization_id),
    'openJobs',equipment_trade.open_jobs(f.organization_id,f.equipment_id),
    'holds',equipment_trade.holds(f,case when f.stage='sold' then current_date end),
    'requirements',(select coalesce(jsonb_agg(jsonb_build_object('slot',r.slot,'label',r.label,'side',r.side,
      'kinds',r.kinds,'options',coalesce(o.entries,'[]'))),'[]') from equipment_trade.requirements(f) r
      left join lateral (select jsonb_agg(jsonb_build_object('id',v.version_id,'caption',v.caption,'pinned',v.pinned,
        'valid',v.valid,'document',v.document_id) order by v.caption) entries from equipment_trade.options(f) v
        where v.slot=r.slot and (v.valid or v.version_id::text=f.proofs->>v.slot)) o on true),
    'history',(select jsonb_agg(jsonb_build_object('revision',h.revision,'action',h.action,'at',h.at_time,
      'reason',h.reason,'actor',case when h.actor is null then 'Service Passport' else private_evidence.person(h.actor) end)
      order by h.revision desc) from equipment_trade.history h where h.organization_id=f.organization_id and h.file_id=f.id),
    'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.title) order by w.created_date desc)
      from public.work_orders w where w.organization_id=f.organization_id and (w.equipment_id=f.equipment_id or exists
        (select from public.work_order_equipment x where x.work_order_id=w.id and x.equipment_id=f.equipment_id))),'[]'))
$$;

-- Keep the sale and the ownership transition atomic. Intended use can change in
-- stock through the existing classification editor, which already keeps history.
create function equipment_trade.guard_identity()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  state text;
begin
  select stage into state from equipment_trade.files where equipment_id=old.id and organization_id=old.organization_id
    and stage not in ('cancelled','draft');
  if not found then return new; end if;
  if row(old.serial_number,old.manufacturer,old.model,old.equipment_kind) is distinct from
     row(new.serial_number,new.manufacturer,new.model,new.equipment_kind)
     or (state in ('stock','selling') and new.ownership_type is distinct from 'shop')
     or (state in ('sold','released') and new.ownership_type is distinct from 'customer') then
    raise exception 'This identity and owner are tracked in Acquisitions and sales.';
  end if;
  return new;
end $$;
create trigger trade_identity before update of serial_number,manufacturer,model,equipment_kind,ownership_type on public.equipment
  for each row execute function equipment_trade.guard_identity();

create function equipment_trade.manage(org uuid,op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f equipment_trade.files;
  e public.equipment;
  unit uuid:=nullif(p->>'equipment','')::uuid;
  why text:=nullif(btrim(p->>'reason'),'');
  b jsonb;
  s jsonb;
  line jsonb;
  items jsonb:='[]';
  selected jsonb;
  blockers text[];
  key_id uuid;
  status_due timestamptz;
begin
  if auth.uid() is null or not public.is_org_admin(auth.uid(),org) then
    raise exception 'Active administrator required' using errcode='42501';
  end if;
  if p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>90000 then raise exception 'Invalid request'; end if;
  if op='list' then
    return coalesce((select jsonb_agg(equipment_trade.summary(t) order by t.updated_at desc)
      from equipment_trade.files t where t.organization_id=org),'[]');
  end if;
  if op='open' then
    if unit is not null then
      select * into f from equipment_trade.files where organization_id=org and equipment_id=unit and stage<>'cancelled';
      if found then return equipment_trade.details(f); end if;
      select * into e from public.equipment where organization_id=org and id=unit and service_released_at is null;
      if not found then raise exception 'Equipment unavailable'; end if;
      return jsonb_build_object('start',equipment_trade.identity_fields(e)||jsonb_build_object('owner',e.ownership_type));
    end if;
    select * into f from equipment_trade.files where organization_id=org and id=(p->>'id')::uuid;
    if not found then raise exception 'File unavailable'; end if;
    return equipment_trade.details(f);
  end if;
  if op='create' then
    f.id:=(p->>'id')::uuid;
    if f.id is null then raise exception 'Missing request id'; end if;
    f.equipment_id:=unit;
    f.existing:=unit is not null;
    f.organization_id:=org;
    f.stage:='draft';
    f.proofs:='{}';
    f.sale:='{}';
    f.costs:='[]';
  else
    select * into f from equipment_trade.files where id=(p->>'id')::uuid and organization_id=org for update;
    if not found or f.revision is distinct from (p->>'revision')::integer then raise exception 'Reload the current file'; end if;
    if f.stage in ('cancelled','released') then raise exception 'Historical file'; end if;
    unit:=f.equipment_id;
  end if;
  if unit is not null then
    -- Never wait behind a scheduled handoff holding this trade's row.
    if not pg_try_advisory_xact_lock(hashtextextended(unit::text,0)) then raise exception 'Release under review'; end if;
    select scheduled_at into status_due from service_passport.custody
      where equipment_id=unit and organization_id=org for update nowait;
    if status_due is not null and op<>'cancel' then raise exception 'Cancel the scheduled handoff first'; end if;
    select * into e from public.equipment where organization_id=org and id=unit and service_released_at is null for update nowait;
    if not found or (op<>'cancel' and f.stage<>'sold' and e.ownership_type is distinct from 'shop')
      then raise exception 'Choose active shop-owned equipment'; end if;
  end if;
  if op in ('cancel','stop_sale','correct') and coalesce(length(why),0) not between 3 and 350
    then raise exception 'Record the reason'; end if;
  if op in ('receive','close') and p->>'confirmed' is distinct from 'yes' then raise exception 'Confirm the transfer'; end if;
  if op in ('create','save') and f.stage in ('draft','stock','selling') then
    if f.stage='draft' then
      b:=equipment_trade.fields(p->'intake',array['name','make','model','serial','use','kind','year','seller','source','reference',
        'identifier','location','day','arrived','hours','meter','price','premium','fees','freight','tax','taxBasis','taxNote','priorLien',
        'financed','lender','advance','balance','payoffDue','checked','notes']);
      if f.existing then
        b:=(b-array['name','make','model','serial','kind','use'])||equipment_trade.identity_fields(e);
      end if;
      if nullif(b->>'name','') is null then raise exception 'Name the machine'; end if;
      if b->>'financed' is distinct from 'yes' then b:=b-array['lender','balance','advance','payoffDue']; end if;
      f.intake:=b;
    else
      if jsonb_typeof(p->'costs') is distinct from 'array' or jsonb_array_length(p->'costs')>100 then raise exception 'Review costs'; end if;
      for line in select * from jsonb_array_elements(p->'costs') loop
        line:=equipment_trade.fields(line,array['category','job','detail','amount']);
        if not (line ?& array['category','amount','detail']) then raise exception 'Incomplete cost'; end if;
        if line ? 'job' and not exists(select from public.work_orders w where w.id=(line->>'job')::uuid
          and w.organization_id=org and (w.equipment_id=unit or exists (
            select from public.work_order_equipment x where x.work_order_id=w.id and x.equipment_id=unit)))
          then raise exception 'Check the cost source'; end if;
        items:=items||jsonb_build_array(line);
      end loop;
      f.costs:=items;
      if f.stage='selling' then
        s:=equipment_trade.fields(p->'sale',array['buyer','address','customer','day','reference','price','trade','tax','surcharge',
          'taxBasis','taxNote','terms','payment','settled','settlement','meter','hours','checked','notes']);
        if s ? 'customer' and not exists(select from public.customers where organization_id=org and id=(s->>'customer')::uuid)
          then raise exception 'Check the buyer'; end if;
        if s ? 'taxBasis' and s->>'taxBasis' not in ('taxed','certificate','other') then raise exception 'Check the tax treatment'; end if;
        f.sale:=s||jsonb_strip_nulls(jsonb_build_object('use',e.asset_classification));
      end if;
    end if;
    -- Save only the slots relevant to this revision. Committed purchase links
    -- can be changed only via a reasoned correction.
    selected:=equipment_trade.fields(coalesce(p->'proofs','{}'),array['purchase','plate','liens','priorRelease','purchaseCert',
      'bill','buyerCert','payoff','clearance']);
    select coalesce(jsonb_object_agg(r.slot,x.val) filter(where x.val is not null),'{}') into f.proofs
      from equipment_trade.requirements(f) r cross join lateral
        (select case when r.side='acquisition' and f.stage<>'draft' then f.proofs->>r.slot else selected->>r.slot end val) x;
    if exists(select from jsonb_each_text(f.proofs) kv where not exists(
      select from equipment_trade.options(f) o where o.slot=kv.key and o.version_id::text=kv.value))
      then raise exception 'Choose documents for this machine or buyer'; end if;
    perform equipment_trade.totals(f);
  elsif op='cancel' and f.stage='draft' then
    f.equipment_id:=null;
    f.stage:='cancelled';
  elsif op='receive' and f.stage='draft' then
    b:=f.intake;
    perform pg_advisory_xact_lock(hashtextextended(org::text||upper(btrim(b->>'serial')),2));
    perform equipment_trade.lock_proof(f);
    blockers:=equipment_trade.holds(f);
    if cardinality(blockers)>0 then raise exception 'Review the acquisition checklist'; end if;
    if not f.existing then
      insert into public.equipment(organization_id,name,manufacturer,model,serial_number,working_hours,location,installation_date,
        ownership_type,asset_classification,equipment_kind)
        values(org,b->>'name',b->>'make',b->>'model',b->>'serial',(b->>'hours')::numeric,b->>'location',(b->>'arrived')::date,
          'shop',(b->>'use')::public.equipment_use,(b->>'kind')::public.equipment_kind) returning id into f.equipment_id;
    end if;
    perform equipment_trade.bind(f,'acquisition',null);
    f.stage:='stock'; f.received_at:=clock_timestamp();
  elsif op='offer' and f.stage='stock' then
    if coalesce(e.asset_classification::text,'') not in ('resale_inventory','rental_and_resale')
      then raise exception 'Review intended use before selling'; end if;
    if cardinality(equipment_trade.holds(f))>0 then raise exception 'Review the purchase evidence'; end if;
    f.stage:='selling'; f.sale:=jsonb_build_object('use',e.asset_classification);
  elsif op='stop_sale' and f.stage='selling' then
    f.stage:='stock'; f.sale:='{}'; f.proofs:=f.proofs-array['bill','buyerCert','payoff','clearance'];
  elsif op='close' and f.stage='selling' then
    perform equipment_trade.lock_proof(f);
    perform pg_advisory_xact_lock(hashtextextended(unit::text,1));
    if cardinality(equipment_trade.holds(f))>0
      then raise exception 'Review the sale and purchase evidence'; end if;
    perform equipment_trade.bind(f,'sale',null);
    f.stage:='sold'; f.sold_at:=clock_timestamp();
  elsif op='correct' and f.stage in ('stock','selling','sold') then
    selected:=equipment_trade.fields(p->'proofs',array['purchase','plate','liens','priorRelease','purchaseCert',
      'bill','buyerCert','payoff','clearance']);
    select coalesce(jsonb_object_agg(r.slot,x.val) filter(where x.val is not null),'{}') into f.proofs
      from equipment_trade.requirements(f) r cross join lateral (select case
        when r.side='sale' and f.stage='selling' then f.proofs->>r.slot else selected->>r.slot end val) x;
    perform equipment_trade.lock_proof(f);
    if exists(select from equipment_trade.requirements(f) r where (r.side='acquisition' or f.stage='sold') and not exists (
      select from equipment_trade.options(f) o where o.slot=r.slot and o.version_id::text=f.proofs->>r.slot and o.valid))
      then raise exception 'Check all committed documents'; end if;
    if f.intake->>'priorLien'='yes' and f.intake->>'financed'='yes'
       and f.proofs->>'priorRelease'=f.proofs->>'clearance' then raise exception 'Use distinct releases'; end if;
    perform equipment_trade.bind(f,'acquisition',why);
    if f.stage='sold' then perform equipment_trade.bind(f,'sale',why); end if;
  else
    raise exception 'Action unavailable for this stage';
  end if;
  if op='create' then
    insert into equipment_trade.files(id,organization_id,equipment_id,existing,intake,proofs)
      values(f.id,org,unit,f.existing,f.intake,f.proofs) returning * into f;
  else
    update equipment_trade.files set equipment_id=f.equipment_id,stage=f.stage,revision=f.revision+1,
      intake=f.intake,costs=f.costs,sale=f.sale,proofs=f.proofs,received_at=f.received_at,sold_at=f.sold_at,updated_at=clock_timestamp()
      where id=f.id and organization_id=org returning * into f;
  end if;
  if op='close' then
    -- A transaction changes ownership, not maintenance, billing, team or QR custody.
    update public.equipment set ownership_type='customer',asset_classification=null where id=unit and organization_id=org;
  end if;
  perform equipment_trade.audit(f,op,why);
  return equipment_trade.details(f);
end $$;

create function public.equipment_trade(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select equipment_trade.manage(p_org,p_action,p_params)
$$;
revoke all on function public.equipment_trade(uuid,text,jsonb) from public,anon;
grant execute on function public.equipment_trade(uuid,text,jsonb) to authenticated;

-- One projection for the owner's buyer preview and the public snapshot.
-- No transaction columns, notes, images or document links enter this JSON.
create function equipment_trade.chapter(e public.equipment,c service_passport.custody,cutoff timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  target uuid:=e.id;
  snapshot jsonb;
  final_hours numeric;
begin
  select h.old_hours into final_hours from public.equipment_working_hours_history h
  where h.equipment_id=target and h.created_at>cutoff order by h.created_at limit 1;
  if not found then final_hours := e.working_hours; end if;

  select jsonb_build_object(
    'make', e.manufacturer, 'model', e.model, 'serialEnding', right(btrim(e.serial_number),4),
    'since', c.tracked_since, 'until', cutoff, 'startHours', c.start_hours, 'endHours', final_hours,
    'shop', case when c.show_shop then (select name from public.organizations where id=e.organization_id) end,
    'events', coalesce(jsonb_agg(jsonb_build_object(
      'date', (w.completed_date at time zone 'UTC')::date,
      'category', case when pm.id is not null then 'Preventive maintenance' else 'Service' end,
      'hours', coalesce(pm.equipment_working_hours_at_completion,
        (select h.new_hours from public.equipment_working_hours_history h
         where h.equipment_id=target and h.created_at<=w.completed_date order by h.created_at desc limit 1),
        case when w.equipment_id=target then w.equipment_working_hours_at_creation end),
      'pmCompleted', pm.id is not null,
      'inspection',case when c.share_inspection then service_passport.inspection_counts(pm.checklist_data) end,
      'parts', case when not exists (select 1 from public.work_order_equipment x
                  where x.work_order_id=w.id and x.equipment_id<>target)
        then coalesce((select jsonb_agg(distinct i.sku order by i.sku)
              from public.work_order_costs cost join public.inventory_items i on i.id=cost.inventory_item_id
              where cost.work_order_id=w.id and i.organization_id=e.organization_id and cost.created_at<=cutoff
                and i.sku ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{1,39}$'), '[]'::jsonb)
        else '[]'::jsonb end
    ) order by w.completed_date,w.id), '[]'::jsonb))
    into snapshot
  from public.work_orders w
  left join lateral (
    select p.id,p.equipment_working_hours_at_completion,p.checklist_data from public.preventative_maintenance p
    where p.organization_id=e.organization_id and p.equipment_id=target and p.work_order_id=w.id
      and p.status='completed' and p.completed_at<=cutoff order by p.completed_at desc limit 1
  ) pm on true
  where w.organization_id=e.organization_id
    and (w.equipment_id=target or exists (select 1 from public.work_order_equipment x
         where x.work_order_id=w.id and x.equipment_id=target and x.created_at<=cutoff))
    and w.status='completed' and w.completed_date between c.tracked_since and cutoff
    and w.created_date<=cutoff
    and not exists (select 1 from public.work_order_status_history h
                    where h.work_order_id=w.id and h.new_status='completed' and h.created_at>cutoff);

  return snapshot;
end $$;

create function equipment_trade.clear_for_release(e public.equipment,cutoff timestamptz)
returns boolean language plpgsql set search_path='' as $$
declare
  f equipment_trade.files;
begin
  select * into f from equipment_trade.files where organization_id=e.organization_id and equipment_id=e.id
    and stage<>'cancelled' for update;
  if not found then return e.ownership_type is distinct from 'shop'; end if;
  if f.stage<>'sold' then return false; end if;
  perform equipment_trade.lock_proof(f);
  perform pg_advisory_xact_lock(hashtextextended(e.id::text,1));
  return cardinality(equipment_trade.holds(f,(cutoff at time zone 'UTC')::date))=0;
end $$;

create function equipment_trade.record_release(unit uuid,op text)
returns void language plpgsql set search_path='' as $$
declare
  f equipment_trade.files;
begin
  update equipment_trade.files set stage=case when op='released' then 'released' else stage end,
    revision=revision+1,updated_at=clock_timestamp()
    where equipment_id=unit and stage='sold' returning * into f;
  if found then perform equipment_trade.audit(f,op); end if;
end $$;

-- Both the scheduled worker and a scan can be the first caller after cutoff.
-- A failed review cancels the schedule without abandoning an existing claim.
create or replace function service_passport.finish_release(target uuid)
returns void language plpgsql set search_path = '' as $$
declare
  c service_passport.custody;
  e public.equipment;
  cutoff timestamptz;
  snapshot jsonb;
  unfinished integer;
begin
  select * into c from service_passport.custody where equipment_id=target for update;
  cutoff := c.scheduled_at;
  if cutoff is null or cutoff > clock_timestamp() or c.released_at is not null then return; end if;
  select * into strict e from public.equipment where id=target and organization_id=c.organization_id for update;
  if row(c.reviewed_serial,c.reviewed_make,c.reviewed_model,c.reviewed_customer)
      is distinct from row(e.serial_number,e.manufacturer,e.model,e.customer_id) then
    raise exception 'The reviewed machine identity changed';
  end if;

  if not equipment_trade.clear_for_release(e,cutoff) then
    if c.claimed_by is null then
      delete from service_passport.custody where equipment_id=target;
    else
      update service_passport.custody set scheduled_at=null,scheduled_by=null where equipment_id=target;
    end if;
    perform equipment_trade.record_release(target,'paused');
    perform service_passport.notify_admins(e.organization_id,target,'Service Passport release paused',
      'Review the equipment, outstanding work and private documents before scheduling again.');
    return;
  end if;
  snapshot:=equipment_trade.chapter(e,c,cutoff);

  select count(*) into unfinished from public.work_orders w
  where w.organization_id=e.organization_id and w.created_date<=cutoff
    and (w.equipment_id=target or exists (select 1 from public.work_order_equipment x
         where x.work_order_id=w.id and x.equipment_id=target and x.created_at<=cutoff))
    and (w.status not in ('completed','cancelled') or w.completed_date>cutoff
      or exists (select 1 from public.work_order_status_history h
                 where h.work_order_id=w.id and h.new_status='completed' and h.created_at>cutoff));

  update service_passport.custody set chapter=snapshot,released_at=cutoff,scheduled_at=null
  where equipment_id=target;
  update public.equipment set status='inactive',service_released_at=cutoff
  where id=target and organization_id=c.organization_id;
  perform equipment_trade.record_release(target,'released');
  delete from service_passport.requests where equipment_id=target;
  if unfinished>0 then
    perform service_passport.notify_admins(e.organization_id,target,'Open work excluded from service passport',
      format('%s had %s unfinished work order(s) at release. Review them in the archived record.',e.name,unfinished));
  end if;
end $$;

create or replace function service_passport.manage_service_tag(
  target uuid, org uuid, action text, due timestamptz, since_time timestamptz,
  approved boolean, customer_approved boolean, badge boolean, expected_due timestamptz, inspection boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.equipment;
  c service_passport.custody;
  started timestamptz;
  initial_hours numeric;
  admin boolean := public.is_org_admin(auth.uid(),org);
  needs_consent boolean;
  prior jsonb;
begin
  if auth.uid() is null or not public.is_org_member(auth.uid(),org) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if action is distinct from 'status' then
    if not admin then raise exception 'Administrator required' using errcode='42501'; end if;
    perform pg_advisory_xact_lock(hashtextextended(target::text,0));
    perform 1 from service_passport.custody where equipment_id=target for update;
    perform 1 from public.equipment where id=target and organization_id=org for update;
  end if;
  select * into e from public.equipment where id=target and organization_id=org;
  if not found or not (public.is_org_operational_admin(auth.uid(),org) or exists (
    select 1 from public.team_members m join public.teams t on t.id=m.team_id
    where m.team_id=e.team_id and t.organization_id=org and m.user_id=auth.uid()
  )) then raise exception 'Access denied' using errcode='42501'; end if;
  select * into c from service_passport.custody where equipment_id=target;
  -- A sale does not assign a billing customer. Require buyer authorization
  -- even when there is no billing account attached to the machine.
  needs_consent:=e.customer_id is not null or (admin and exists(
    select from equipment_trade.files where organization_id=org and equipment_id=target and stage='sold'));
  if action='status' then
    if c.scheduled_at<=clock_timestamp() then
      perform service_passport.finish_release(target);
      select * into c from service_passport.custody where equipment_id=target;
    end if;
    if c.released_at is not null and not admin then return jsonb_build_object('state','archived'); end if;
    select coalesce(jsonb_agg(chapter order by released_at),'[]'::jsonb) into prior
    from service_passport.custody where tag_id=c.tag_id and released_at<=coalesce(c.released_at,clock_timestamp());
    return jsonb_build_object('state',case when c.released_at is not null then 'archived'
                                    when c.scheduled_at is not null then 'scheduled' else 'active' end,
      'due',c.scheduled_at, 'since',coalesce(c.tracked_since,
         (select min(s.scanned_at) from public.scans s where s.equipment_id=e.id),e.created_at),
      'claimed',c.claimed_by is not null,'customer',needs_consent,
      'trade',case when admin then coalesce((select f.stage from equipment_trade.files f where f.organization_id=org
        and f.equipment_id=target and f.stage<>'cancelled'),case when e.ownership_type='shop' then 'inventory' end) end,
      'badge',coalesce(c.show_shop,false),'inspection',c.share_inspection,'chapters',prior);
  end if;
  if c.released_at is not null or c.scheduled_at<=clock_timestamp()
    or c.scheduled_at is distinct from expected_due then raise exception 'Release state changed. Refresh and try again.'; end if;
  if action='cancel' and c.scheduled_at is not null then
    if c.claimed_by is null then
      delete from service_passport.custody where equipment_id=target;
    else
      update service_passport.custody set scheduled_at=null,scheduled_by=null where equipment_id=target;
    end if;
    return jsonb_build_object('state','active');
  end if;
  if action is null or action not in ('schedule','release','preview') or
     (action<>'preview' and (approved is not true or (needs_consent and customer_approved is not true))) then
    raise exception 'Confirm permission to release this service history';
  end if;
  if right(btrim(e.serial_number),4) !~ '^[a-zA-Z0-9]{4}$' then
    raise exception 'The serial must end in four letters or digits';
  end if;
  if action='schedule' and (due is null or due<=clock_timestamp() or not isfinite(due)) then
    raise exception 'Select a future release time';
  end if;
  started := case when c.claimed_by is not null then c.tracked_since else since_time end;
  if started is null or started>clock_timestamp() or not isfinite(started) then
    raise exception 'Confirm the date the tag was placed';
  end if;
  select old_hours into initial_hours from public.equipment_working_hours_history
    where equipment_id=target and created_at>=started order by created_at limit 1;
  -- A current reading is not evidence of the reading on the placement date.
  if not found then
    select new_hours into initial_hours from public.equipment_working_hours_history
    where equipment_id=target and created_at<=started order by created_at desc limit 1;
  end if;
  if action='preview' then
    c.tracked_since:=started;
    if c.claimed_by is null then c.start_hours:=initial_hours; end if;
    c.show_shop:=coalesce(badge,false);
    c.share_inspection:=coalesce(inspection,false);
    return jsonb_build_object('state','active','chapters',jsonb_build_array(equipment_trade.chapter(e,c,clock_timestamp())));
  end if;
  if not equipment_trade.clear_for_release(e,case when action='schedule' then due else clock_timestamp() end) then
    raise exception 'Review sale readiness and private documents before releasing the tag.';
  end if;
  insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,start_hours,
      scheduled_at,scheduled_by,reviewed_serial,reviewed_make,reviewed_model,reviewed_customer,show_shop,share_inspection)
    values (target,coalesce(c.tag_id,target),org,started,initial_hours,
      case when action='release' then clock_timestamp() else due end,auth.uid(),
      e.serial_number,e.manufacturer,e.model,e.customer_id,coalesce(badge,false),coalesce(inspection,false))
    on conflict(equipment_id) do update set scheduled_at=excluded.scheduled_at,scheduled_by=excluded.scheduled_by,
      tracked_since=excluded.tracked_since,
      start_hours=case when c.claimed_by is null then excluded.start_hours else c.start_hours end,
      reviewed_serial=e.serial_number,reviewed_make=e.manufacturer,reviewed_model=e.model,
      reviewed_customer=e.customer_id,show_shop=excluded.show_shop,share_inspection=excluded.share_inspection;
  if action='release' then
    perform service_passport.finish_release(target);
    if not exists(select from service_passport.custody where equipment_id=target and released_at is not null) then
      raise exception 'Review sale readiness and private documents before releasing the tag.';
    end if;
  end if;
  return jsonb_build_object('state',case when action='release' then 'archived' else 'scheduled' end);
end $$;

revoke all on all functions in schema equipment_trade from public,anon,authenticated;
grant execute on function equipment_trade.manage(uuid,text,jsonb) to authenticated;
