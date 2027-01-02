-- Office-only transport records. A purchase can be on a truck before it has a fleet id.
create schema equipment_transport;
revoke all on schema equipment_transport from public, anon, authenticated;
grant usage on schema equipment_transport to authenticated;

create table equipment_transport.trips (
  id uuid primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  leg text not null check (leg in ('purchase','sale','delivery','pickup','move')),
  trade_id uuid,
  rental_id uuid,
  unit_id uuid references public.equipment deferrable initially deferred,
  cycle int not null default 0,
  manifest jsonb not null,
  stage text not null default 'planned' check(stage in ('planned','moving','arrived','closed','cancelled')),
  revision integer not null default 1,
  plan jsonb not null default '{}',
  receipt jsonb not null default '{}',
  proofs jsonb not null default '{}',
  departed_at timestamptz,
  arrived_at timestamptz,
  closed_at timestamptz,
  exception boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  unique(organization_id,id),
  foreign key (organization_id,trade_id) references equipment_trade.files(organization_id,id),
  foreign key (organization_id,rental_id) references equipment_rental.files(organization_id,id),
  check ((leg in ('purchase','sale'))=(trade_id is not null)
    and (leg in ('delivery','pickup'))=(rental_id is not null)
    and (leg='move')=(unit_id is not null)),
  check (arrived_at>=departed_at and closed_at>=arrived_at)
);
create unique index one_trade_trip on equipment_transport.trips(organization_id,trade_id,leg,cycle) where stage<>'cancelled';
create unique index one_rental_trip on equipment_transport.trips(organization_id,rental_id,leg) where stage<>'cancelled';
create unique index one_shop_move on equipment_transport.trips(unit_id) where stage in ('planned','moving','arrived');
create index transport_unit on equipment_transport.trips(unit_id);
create index transport_trade on equipment_transport.trips(organization_id,trade_id);
create index transport_rental on equipment_transport.trips(organization_id,rental_id);
create index transport_board on equipment_transport.trips(organization_id,updated_at desc);

create table equipment_transport.events (
  organization_id uuid not null,
  trip uuid not null,
  revision int not null,
  action text not null,
  actor uuid not null,
  note text,
  occurred_at timestamptz not null default clock_timestamp(),
  snapshot jsonb not null,
  primary key(organization_id,trip,revision),
  foreign key (organization_id,trip) references equipment_transport.trips(organization_id,id) on delete cascade
);
alter table equipment_transport.trips enable row level security;
alter table equipment_transport.events enable row level security;
revoke all on all tables in schema equipment_transport from public,anon,authenticated;

alter table private_evidence.documents drop constraint documents_subject_check,
  add constraint documents_subject_check check(subject in ('shop','customer','equipment','ticket','paper','acquisition','rental','transport'));
alter table private_evidence.documents drop constraint documents_kind_check,
  add constraint documents_kind_check check(kind in ('ownership','lien','payoff','liability','property','resale','exemption',
    'agriculture','timber','warranty','repair_approval','purchase_order','rental','inspection','training','other',
    'serial_plate','lien_release','sale_bill','rental_photo','waiver','rental_consent','return_receipt',
    'gate_pass','lading','carrier_cover','haul_permit','load_photo','delivery_photo','delivery_receipt','freight_invoice','transport_exception'));
alter table private_evidence.uses drop constraint uses_target_check,
  add constraint uses_target_check check(target in ('equipment','ticket','paper','acquisition','sale','rental','rental_return','transport'));

-- Resolve the equipment dynamically. Receiving a purchase links its trips without rewriting history.
create view equipment_transport.routes with (security_invoker=true) as
  select t.*,coalesce(t.unit_id,a.equipment_id,r.equipment_id) as equipment_id,
    coalesce(t.rental_id,t.trade_id,t.unit_id) as source_id
  from equipment_transport.trips t
  left join equipment_trade.files a on a.organization_id=t.organization_id and a.id=t.trade_id
  left join equipment_rental.files r on r.organization_id=t.organization_id and r.id=t.rental_id;
revoke all on equipment_transport.routes from public,anon,authenticated;

alter function private_evidence.label(uuid,text,uuid) rename to label_before_transport;
create function private_evidence.label(org uuid,subject text,item uuid)
returns text language sql stable set search_path='' as $$
  select case when subject='transport' then (select concat_ws(' · ',manifest->>'name',leg,right(id::text,8))
    from equipment_transport.trips where organization_id=org and id=item)
    else private_evidence.label_before_transport(org,subject,item) end
$$;
alter function private_evidence.related(uuid,text,uuid) rename to related_before_transport;
create function private_evidence.related(org uuid,target text,item uuid)
returns table(kind text,entity uuid) language sql stable set search_path='' as $$
  select * from private_evidence.related_before_transport(org,target,item)
  union select 'transport',t.id from equipment_transport.routes t where t.organization_id=org and
    ((target='equipment' and t.equipment_id=item) or (target='acquisition' and t.trade_id=item)
      or (target='rental' and t.rental_id=item))
$$;
revoke all on function private_evidence.label(uuid,text,uuid),private_evidence.related(uuid,text,uuid) from public,anon,authenticated;

create function equipment_transport.busy(org uuid,unit uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select from equipment_transport.trips where organization_id=org and unit_id=unit
    and stage in ('planned','moving','arrived'))
$$;

-- An offer cancelled and reopened on the same purchase has its own delivery history.
create function equipment_transport.sale_cycle(f equipment_trade.files)
returns integer language sql stable set search_path='' as $$
  select coalesce(max(revision),0) from equipment_trade.history
  where organization_id=f.organization_id and file_id=f.id and action='offer'
$$;

create function equipment_transport.trade_manifest(f equipment_trade.files)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('name',f.intake->>'name','serial',f.intake->>'serial','kind',f.intake->>'kind',
    'make',f.intake->>'make','model',f.intake->>'model','use',f.intake->>'use',
    'party',case when f.stage='draft' then f.intake->>'seller' else f.sale->>'buyer' end,
    'reference',case when f.stage='draft' then f.intake->>'reference' else f.sale->>'reference' end,
    'site',case when f.stage='draft' then f.intake->>'location' else f.sale->>'address' end)
$$;

create function equipment_transport.rental_manifest(f equipment_rental.files)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('name',f.identity_at_start->>'name','serial',f.identity_at_start->>'serial',
    'kind',f.identity_at_start->>'kind','make',f.identity_at_start->>'make','model',f.identity_at_start->>'model',
    'use',f.identity_at_start->>'use','party',f.terms->>'renter','reference',f.terms->>'reference',
    'site',f.terms->>'site','kit',f.outbound->>'kit')
$$;

-- Enumerate only real, eligible parent records in this shop. The same query is repeated under lock at booking.
create function equipment_transport.sources(org uuid)
returns table(source uuid,leg text,unit uuid,cycle int,revision int,manifest jsonb)
language sql stable set search_path='' as $$
  select a.id,case when a.stage='draft' then 'purchase' else 'sale' end,a.equipment_id,
    case when a.stage='selling' then equipment_transport.sale_cycle(a) else 0 end,a.revision,
    equipment_transport.trade_manifest(a)
  from equipment_trade.files a where a.organization_id=org and a.stage in ('draft','selling')
  union all
  select r.id,case when r.stage='draft' then 'delivery' else 'pickup' end,r.equipment_id,0,r.revision,
    equipment_transport.rental_manifest(r)
  from equipment_rental.files r where r.organization_id=org and r.stage in ('draft','out','called')
    and not exists(select from equipment_transport.trips t where t.rental_id=r.id and t.organization_id=org and t.stage='moving')
  union all
  select e.id,'move',e.id,0,0,jsonb_build_object('name',e.name,'serial',e.serial_number,'kind',e.equipment_kind,
    'make',e.manufacturer,'model',e.model,'use',e.asset_classification,'party','Shop','site',e.location)
  from public.equipment e where e.organization_id=org and e.status='active' and e.ownership_type='shop'
    and e.service_released_at is null and e.equipment_kind is not null and e.asset_classification is not null
    and not equipment_rental.busy(org,e.id)
    and not exists(select from equipment_trade.files t where t.organization_id=org and t.equipment_id=e.id
      and t.stage not in ('stock','cancelled'))
    and not exists(select from service_passport.custody c where c.equipment_id=e.id and c.scheduled_at is not null)
$$;

create function equipment_transport.available(org uuid)
returns table(source uuid,leg text,unit uuid,cycle int,revision int,manifest jsonb)
language sql stable set search_path='' as $$
  select s.* from equipment_transport.sources(org) s where not exists(
    select from equipment_transport.trips t where t.organization_id=org and t.leg=s.leg and t.cycle=s.cycle
    and coalesce(t.trade_id,t.rental_id,t.unit_id)=s.source and t.stage<>'cancelled'
    and (s.leg<>'move' or t.stage<>'closed'))
$$;

-- Fold transport into existing checklists so a second tab or direct RPC cannot bypass a hold.
alter function equipment_trade.holds(equipment_trade.files,date) rename to holds_before_transport;
create function equipment_trade.holds(f equipment_trade.files,handoff date default null)
returns text[] language plpgsql stable set search_path='' as $$
declare
  h text[]:=equipment_trade.holds_before_transport(f,handoff);
  t equipment_transport.trips;
begin
  if f.stage='stock' and equipment_transport.busy(f.organization_id,f.equipment_id) then
    h:=array_append(h,'Finish the shop move before starting a sale.');
  elsif f.stage in ('draft','selling') then
    select * into t from equipment_transport.trips where organization_id=f.organization_id and trade_id=f.id
      and stage<>'cancelled' and leg=case when f.stage='draft' then 'purchase' else 'sale' end
      and cycle=case when f.stage='draft' then 0 else equipment_transport.sale_cycle(f) end;
    if found then
      if t.stage<>'closed' then h:=array_append(h,'Finish the transport receipt and proof review first.');
      elsif f.stage='draft' and t.plan->>'billing'='shop' and
        equipment_trade.cents(t.receipt->>'cost')<>equipment_trade.cents(f.intake->>'freight') then
        h:=array_append(h,'Match purchase freight to the reviewed inbound cost of $'||(t.receipt->>'cost')||'.');
      end if;
    end if;
  end if;
  return h;
end $$;
revoke all on function equipment_trade.holds(equipment_trade.files,date) from public,anon,authenticated;

alter function equipment_rental.holds(equipment_rental.files) rename to holds_before_transport;
create function equipment_rental.holds(f equipment_rental.files)
returns text[] language plpgsql stable set search_path='' as $$
declare
  h text[]:=equipment_rental.holds_before_transport(f);
  total bigint;
begin
  if f.stage='draft' and exists(select from equipment_transport.trips where organization_id=f.organization_id
      and rental_id=f.id and stage='planned' and leg='delivery') then
    h:=array_append(h,'Dispatch from the booked delivery in Transport.');
  elsif f.stage='returned' then
    if exists(select from equipment_transport.trips where organization_id=f.organization_id and rental_id=f.id
      and stage not in ('closed','cancelled')) then
      h:=array_append(h,'Review outstanding transport receipts before completing the return.');
    end if;
    select sum(equipment_trade.cents(receipt->>'charge')) into total from equipment_transport.trips
      where organization_id=f.organization_id and rental_id=f.id and stage='closed' and plan->>'billing'='rebill';
    if total>equipment_trade.cents(f.settlement->>'extra') then
      h:=array_append(h,'Include the reviewed transport charges of $'||(total/100.0)::numeric(14,2)||' in other agreed charges.');
    end if;
  end if;
  return h;
end $$;
revoke all on function equipment_rental.holds(equipment_rental.files) from public,anon,authenticated;

create function equipment_transport.guard_trade()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.stage not in ('stock','cancelled') and equipment_transport.busy(new.organization_id,new.equipment_id)
    then raise exception 'Finish the shop move before opening a purchase or sale.'; end if;
  if tg_op='UPDATE' and old.stage in ('draft','selling') and
    exists(select from equipment_transport.trips t where t.organization_id=old.organization_id and t.trade_id=old.id
      and t.leg=case when old.stage='draft' then 'purchase' else 'sale' end
      and t.cycle=case when old.stage='draft' then 0 else equipment_transport.sale_cycle(old) end and t.stage<>'cancelled'
      and ((old.stage=new.stage and equipment_transport.trade_manifest(old) is distinct from equipment_transport.trade_manifest(new))
        or (new.stage in ('cancelled','stock') and old.stage<>new.stage and t.stage<>'closed'))) then
    raise exception 'Keep the booked machine, party and destination. Resolve the transport record before cancelling or changing them.';
  end if;
  return new;
end $$;
create trigger transport_trade before insert or update on equipment_trade.files
  for each row execute function equipment_transport.guard_trade();

create function equipment_transport.guard_unit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if row(new.serial_number,new.manufacturer,new.model,new.equipment_kind,new.ownership_type,new.asset_classification,
        new.service_released_at,new.organization_id) is distinct from
     row(old.serial_number,old.manufacturer,old.model,old.equipment_kind,old.ownership_type,old.asset_classification,
        old.service_released_at,old.organization_id)
      and exists(select from equipment_transport.routes where organization_id=old.organization_id and equipment_id=old.id
        and stage in ('planned','moving','arrived')) then
    raise exception 'Finish the trip before changing identity, classification or custody.';
  end if;
  return new;
end $$;
create trigger transport_unit before update of serial_number,manufacturer,model,equipment_kind,ownership_type,
  asset_classification,organization_id,service_released_at on public.equipment
  for each row execute function equipment_transport.guard_unit();

create function equipment_transport.audit(f equipment_transport.trips,op text,reason text)
returns void language sql set search_path='' as $$
  insert into equipment_transport.events(organization_id,trip,revision,action,actor,note,snapshot)
    values(f.organization_id,f.id,f.revision,op,auth.uid(),reason,to_jsonb(f))
$$;

-- Counter returns remain possible even if a truck was booked or a load was refused.
-- Synchronize an actual pickup/return reported at the rental desk without changing its billing clock.
create function equipment_transport.rental_event()
returns trigger language plpgsql set search_path='' as $$
declare t equipment_transport.trips;
begin
  if tg_op='INSERT' then
    if equipment_transport.busy(new.organization_id,new.equipment_id) then raise exception 'Finish the shop move before reserving this equipment.'; end if;
    return new;
  end if;
  for t in select * from equipment_transport.trips where organization_id=old.organization_id and rental_id=old.id
      and stage in ('planned','moving') for update loop
    if t.stage='planned' and t.leg='delivery' and new.stage='draft' and
      equipment_transport.rental_manifest(new) is distinct from equipment_transport.rental_manifest(old)
      then raise exception 'Cancel the booked delivery before changing renter, reference, site or attachments.'; end if;
    if new.stage=old.stage then continue; end if;
    if new.stage='cancelled' or (new.stage='returned' and t.stage='planned') then
      t.stage:='cancelled';
    elsif new.stage='picked' and t.leg='pickup' and t.stage='planned' then
      raise exception 'Start the booked pickup in Transport or cancel the unused trip.';
    elsif t.stage='moving' and (new.stage='returned' or (new.stage='picked' and t.leg='delivery')) then
      t.stage:='arrived';
      t.arrived_at:=coalesce(new.returned_at,new.pickup_at);
      t.exception:=true;
    else continue; end if;
    update equipment_transport.trips set stage=t.stage,arrived_at=t.arrived_at,exception=t.exception,
      revision=revision+1,updated_at=clock_timestamp() where id=t.id returning * into t;
    perform equipment_transport.audit(t,'rental_event',case when t.stage='cancelled' then 'Unused trip cancelled at rental desk.'
      else 'Custody changed at rental desk. Reconcile the route and receipt.' end);
  end loop;
  return new;
end $$;
create trigger transport_rental before insert or update on equipment_rental.files
  for each row execute function equipment_transport.rental_event();

-- Each document is scoped to the trip, leg and actual date of use.
create function equipment_transport.requirements(f equipment_transport.trips)
returns table(kind text,incoming boolean,required boolean)
language sql immutable set search_path='' as $$
  select k,arrival,coalesce(needed,false) from (values
    ('lading',false,true),
    ('load_photo',false,true),
    ('gate_pass',false,f.plan->>'gate'='yes'),
    ('carrier_cover',false,f.plan->>'method'='carrier'),
    ('haul_permit',false,f.plan->>'permit'='required'),
    ('delivery_photo',true,true),
    ('delivery_receipt',true,f.receipt->>'ack'='signed'),
    ('transport_exception',true,f.exception or f.receipt->>'damage'='yes' or f.receipt->>'ack' in ('absent','declined')),
    ('freight_invoice',true,equipment_trade.cents(f.receipt->>'cost')>0)
  ) as r(k,arrival,needed)
  where not arrival or f.arrived_at is not null
$$;

create function equipment_transport.options(f equipment_transport.trips)
returns table(kind text,doc uuid,version_id uuid,valid boolean,pinned boolean,info jsonb)
language sql stable set search_path='' as $$
  select d.kind,d.id,v.id,coalesce((d.archived_at is null or u.id is not null)
    and private_evidence.decision(v.id)='verify'
    and (d.kind not in ('load_photo','delivery_photo') or v.content_type in ('image/png','image/jpeg'))
    and (v.valid_from is null or v.valid_from<=d1)
    and (v.expires_on is null or v.expires_on>=d2)
    and (v.review_on is null or v.review_on>d2),false),u.id is not null,
    jsonb_build_object('id',v.id,'document',d.id,'title',d.title,'version',v.version,'expires',v.expires_on,'review',v.review_on)
  from equipment_transport.requirements(f) r
  cross join lateral (select coalesce((case when r.incoming then f.arrived_at else f.departed_at end at time zone 'UTC')::date,current_date) d1) a
  cross join lateral (select case when r.kind in ('carrier_cover','haul_permit')
    then greatest(d1,((f.plan->>'due')::timestamptz at time zone 'UTC')::date) else d1 end d2) b
  join private_evidence.documents d on d.organization_id=f.organization_id and d.subject='transport' and d.subject_id=f.id and d.kind=r.kind
  join private_evidence.versions v on v.organization_id=d.organization_id and v.document_id=d.id
  left join private_evidence.uses u on u.organization_id=f.organization_id and u.version_id=v.id
    and u.target='transport' and u.target_id=f.id and u.withdrawn_at is null
$$;

create function equipment_transport.pin(f equipment_transport.trips,arriving boolean)
returns void language plpgsql set search_path='' as $$
declare
  o record;
  used date:=(case when arriving then f.arrived_at else f.departed_at end at time zone 'UTC')::date;
  reason text:=case when arriving then 'Delivery receipt' else 'Transport loadout' end;
begin
  for o in select v.* from equipment_transport.options(f) v join equipment_transport.requirements(f) r using(kind)
    where r.incoming=arriving and v.version_id::text=f.proofs->>v.kind and v.valid and not v.pinned loop
    insert into private_evidence.uses(organization_id,document_id,version_id,target,target_id,target_name,used_on,reason,linked_by)
      values(f.organization_id,o.doc,o.version_id,'transport',f.id,private_evidence.label(f.organization_id,'transport',f.id),
        used,reason,auth.uid());
    insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
      values(f.organization_id,o.doc,o.version_id,'link',auth.uid(),reason);
    update private_evidence.documents set revision=revision+1 where organization_id=f.organization_id and id=o.doc;
  end loop;
end $$;

create function equipment_transport.warnings(f equipment_transport.trips)
returns text[] language sql stable set search_path='' as $$
  select coalesce(array_agg(r.kind),'{}') from equipment_transport.requirements(f) r
    left join equipment_transport.options(f) o on o.kind=r.kind and o.version_id::text=f.proofs->>r.kind
    where (case when r.incoming then f.closed_at else f.departed_at end) is not null and f.proofs ? r.kind and
      (not coalesce(o.valid and o.pinned,false) or (r.kind in ('carrier_cover','haul_permit')
         and ((o.info->>'expires')::date<coalesce((f.arrived_at at time zone 'UTC')::date,current_date)
           or (o.info->>'review')::date<=coalesce((f.arrived_at at time zone 'UTC')::date,current_date))))
$$;

create function equipment_transport.edit(f equipment_transport.trips,p jsonb)
returns equipment_transport.trips language plpgsql stable set search_path='' as $$
declare
  fields jsonb;
  selected jsonb;
  r record;
  d text;
begin
  if f.stage='planned' then
    fields:=equipment_trade.fields(p->'plan',array['method','carrier','driver','phone','truck','trailer','authority',
      'origin','originCity','originState','destination','city','state','contact','start','due','route','reference','kit',
      'weight','width','height','length','permit','gate','checked','billing','estimate','condition']);
    if fields->>'method' not in ('shop','customer','carrier') or fields->>'permit' not in ('standard','required','private')
      or fields->>'gate' not in ('yes','no') or fields->>'billing' not in ('none','direct','shop','rebill')
      or (f.leg in ('purchase','move') and fields->>'billing'='rebill') then raise exception 'Check hauling and billing selections.'; end if;
    foreach d in array array['start','due'] loop
      if fields ? d and ((fields->>d) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?Z$'
        or not isfinite((fields->>d)::timestamptz)) then raise exception 'Check pickup and delivery times.'; end if;
    end loop;
    foreach d in array array['weight','width','height','length'] loop
      if fields ? d and ((fields->>d) !~ '^[0-9]{1,7}([.][0-9]{1,2})?$' or (fields->>d)::numeric<=0)
        then raise exception 'Enter positive load dimensions and weight.'; end if;
    end loop;
    perform equipment_trade.cents(fields->>'estimate');
    if fields->>'method' is distinct from 'carrier' then fields:=fields-'authority'-'carrier'; end if;
    if f.leg in ('delivery','pickup') then fields:=fields-'kit'; end if;
    f.plan:=fields;
  else
    fields:=equipment_trade.fields(p->'receipt',array['receiver','ack','condition','damage','resolution','cost','charge',
      'invoice','kit','reviewed','serial']);
    if fields->>'ack' not in ('signed','declined','absent') or fields->>'damage' not in ('yes','no')
      or fields->>'reviewed' not in ('yes','no') then raise exception 'Check receipt selections.'; end if;
    if f.plan->>'billing' not in ('rebill','shop') then fields:=fields-'cost'-'invoice'; end if;
    if f.plan->>'billing'<>'rebill' then fields:=fields-'charge'; end if;
    perform equipment_trade.cents(fields->>'cost'),equipment_trade.cents(fields->>'charge');
    f.receipt:=fields;
  end if;
  selected:=equipment_trade.fields(p->'proofs',array(select kind from equipment_transport.requirements(f)));
  for r in select * from equipment_transport.requirements(f) where incoming=(f.stage='arrived') loop
    f.proofs:=f.proofs-r.kind;
    if selected ? r.kind then
      if not exists(select from equipment_transport.options(f) v where v.kind=r.kind and v.version_id::text=selected->>r.kind)
        then raise exception 'Select evidence from the matching trip and document category.'; end if;
      f.proofs:=f.proofs||jsonb_build_object(r.kind,selected->>r.kind);
    end if;
  end loop;
  return f;
end $$;

create function equipment_transport.holds(f equipment_transport.trips)
returns text[] language plpgsql stable set search_path='' as $$
declare
  h text[]:='{}';
  r record;
  p jsonb:=f.plan;
  a jsonb:=f.receipt;
  t equipment_trade.files;
  rental equipment_rental.files;
  e public.equipment;
  org uuid:=f.organization_id;
  arriving boolean:=f.stage='arrived';
begin
  if f.stage not in ('planned','arrived') then return h; end if;
  if not arriving then
    if not (p ?& array['method','driver','phone','truck','reference','origin','originCity','originState','destination',
      'city','state','contact','start','due','permit','billing','gate','condition']) then
      h:=array_append(h,'Complete the schedule, route, load, contact and hauling details.'); end if;
    if (p->>'due')::timestamptz<=(p->>'start')::timestamptz or (p->>'due')::timestamptz<=now() then
      h:=array_append(h,'Schedule delivery after pickup and later than now.'); end if;
    if p->>'method'='carrier' and not (p ?& array['carrier','authority']) then
      h:=array_append(h,'Record the hired carrier and authority reference.'); end if;
    if p->>'permit'<>'private' and not (p ?& array['weight','width','height','length','route']) then
      h:=array_append(h,'Record loaded dimensions, gross weight and route review.'); end if;
    if p->>'checked' is distinct from 'yes' then
      h:=array_append(h,'Confirm driver, vehicle, route and securement checks.'); end if;
    if f.leg='delivery' then
      select * into strict rental from equipment_rental.files where organization_id=org and id=f.rental_id;
      if rental.stage<>'draft' or cardinality(equipment_rental.holds_before_transport(rental))>0 then
        h:=array_append(h,'Finish the rental dispatch checklist.'); end if;
      if ((p->>'due')::timestamptz at time zone 'UTC')::date>(rental.terms->>'due')::date then
        h:=array_append(h,'Schedule delivery within the rental period.'); end if;
    elsif f.leg='sale' then
      select * into strict t from equipment_trade.files where organization_id=org and id=f.trade_id;
      if t.stage<>'selling' or cardinality(equipment_trade.holds_before_transport(t))>0 then
        h:=array_append(h,'Finish the sale checklist before loading.'); end if;
    elsif f.leg='move' then
      select * into strict e from public.equipment where organization_id=org and id=f.unit_id;
      if exists(select from service_passport.custody where equipment_id=e.id and scheduled_at is not null)
        then h:=array_append(h,'Cancel the scheduled QR release before this move.'); end if;
      if e.status<>'active' or e.ownership_type is distinct from 'shop' or e.service_released_at is not null
        or equipment_rental.busy(org,e.id) or equipment_trade.open_jobs(org,e.id)>0 or
        exists(select from public.evidence_notices where organization_id=org and subject='equipment' and subject_id=e.id)
        then h:=array_append(h,'Check equipment status, office notices and open work orders.'); end if;
    end if;
  else
    if not (a ?& array['receiver','ack','condition','damage','serial']) then
      h:=array_append(h,'Record receiver, serial, condition, damage and acknowledgment.'); end if;
    if upper(a->>'serial')<>upper(f.manifest->>'serial') then h:=array_append(h,'Reconcile the received serial with the booked machine.'); end if;
    if p->>'billing' in ('shop','rebill') and (not a ? 'cost' or (equipment_trade.cents(a->>'cost')>0 and not a ? 'invoice'))
      then h:=array_append(h,'Record actual freight and any invoice reference.'); end if;
    if p->>'billing'='rebill' and not a ? 'charge' then h:=array_append(h,'Record the agreed customer transport charge.'); end if;
    if (f.exception or a->>'damage'='yes' or a->>'ack'<>'signed' or cardinality(equipment_transport.warnings(f))>0
        or equipment_rental.kit(a)<>equipment_rental.kit(case when f.rental_id is null then p else f.manifest end))
      and not a ? 'resolution' then h:=array_append(h,'Resolve discrepancies, exceptions and missing signatures.'); end if;
    if a->>'reviewed' is distinct from 'yes' then h:=array_append(h,'Confirm receipt and cost review.'); end if;
  end if;
  for r in select q.kind,o.valid from equipment_transport.requirements(f) q left join equipment_transport.options(f) o
      on o.kind=q.kind and o.version_id::text=f.proofs->>q.kind
      where q.incoming=arriving and (q.required or f.proofs ? q.kind) loop
    if r.valid is not true then h:=array_append(h,'Evidence · '||r.kind); end if;
  end loop;
  return h;
end $$;

create function equipment_transport.summary(f equipment_transport.trips)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',f.id,'revision',f.revision,'leg',f.leg,'stage',f.stage,'manifest',f.manifest,
    'source',coalesce(f.trade_id,f.rental_id,f.unit_id),'equipment',r.equipment_id,'method',f.plan->>'method',
    'origin',f.plan->>'origin','destination',f.plan->>'destination','driver',f.plan->>'driver','ticket',f.plan->>'reference',
    'start',f.plan->>'start','due',f.plan->>'due','departed',f.departed_at,'arrived',f.arrived_at,
    'closed',f.closed_at,'exception',f.exception,'billing',f.plan->>'billing',
    'cost',f.receipt->>'cost','charge',f.receipt->>'charge','updated',f.updated_at)
  from equipment_transport.routes r where r.id=f.id and r.organization_id=f.organization_id
$$;

create function equipment_transport.details(f equipment_transport.trips)
returns jsonb language sql stable set search_path='' as $$
  with opts as materialized (select * from equipment_transport.options(f))
  select equipment_transport.summary(f)||jsonb_build_object('plan',f.plan,'receipt',f.receipt,'proofs',f.proofs,
    'holds',equipment_transport.holds(f),'warnings',equipment_transport.warnings(f),
    'sourceRevision',coalesce((select revision from equipment_trade.files where organization_id=f.organization_id and id=f.trade_id),
      (select revision from equipment_rental.files where organization_id=f.organization_id and id=f.rental_id),0),
    'requirements',(select jsonb_agg(jsonb_build_object('kind',q.kind,'incoming',q.incoming,'required',q.required,
      'options',coalesce((select jsonb_agg(o.info||jsonb_build_object('valid',o.valid,'pinned',o.pinned)
        order by o.info->>'title',o.version_id) from opts o where o.kind=q.kind
        and (o.valid or o.version_id::text=f.proofs->>q.kind)),'[]')))
      from equipment_transport.requirements(f) q),
    'events',(select jsonb_agg(jsonb_build_object('revision',e.revision,'action',e.action,
      'at',e.occurred_at,'actor',private_evidence.person(e.actor),'note',e.note) order by e.revision desc)
      from equipment_transport.events e where e.organization_id=f.organization_id and e.trip=f.id))
$$;

create function equipment_transport.manage(org uuid,op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f equipment_transport.trips;
  a equipment_trade.files;
  r equipment_rental.files;
  src record;
  id_ uuid:=(p->>'id')::uuid;
  trade uuid:=(p->>'trade')::uuid;
  rental uuid:=(p->>'rental')::uuid;
  unit_ uuid:=(p->>'equipment')::uuid;
  source_ uuid:=(p->>'source')::uuid;
  leg_ text:=p->>'leg';
  reason text:=nullif(btrim(p->>'note'),'');
  term text:=lower(btrim(coalesce(p->>'search','')));
  event_time timestamptz;
  rental_op text;
  synced jsonb;
  revision_ int;
begin
  if auth.uid() is null or not public.is_org_member(auth.uid(),org) then
    raise exception 'Access denied' using errcode='42501'; end if;
  if op='status' then
    if not exists(select from public.equipment e where e.organization_id=org and e.id=unit_ and
      (public.is_org_admin(auth.uid(),org) or exists(select from public.team_members m join public.teams t on t.id=m.team_id
        where m.team_id=e.team_id and t.organization_id=org and m.user_id=auth.uid())))
      then raise exception 'Access denied' using errcode='42501'; end if;
    return jsonb_build_object('stage',(select stage from equipment_transport.routes where organization_id=org and equipment_id=unit_
      and stage in ('planned','moving','arrived') order by case stage when 'moving' then 1 when 'planned' then 2 else 3 end limit 1));
  end if;
  if not public.is_org_admin(auth.uid(),org) then raise exception 'Active administrator required' using errcode='42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>42000 or length(reason)>350
    then raise exception 'Check transport fields.'; end if;
  if op='list' then
    return coalesce((select jsonb_agg(equipment_transport.summary(t) order by t.updated_at desc)
      from equipment_transport.trips t join equipment_transport.routes x on x.id=t.id and x.organization_id=t.organization_id
      where t.organization_id=org and (trade is null or t.trade_id=trade) and (rental is null or t.rental_id=rental)
      and (unit_ is null or x.equipment_id=unit_)),'[]');
  elsif op='sources' then
    return coalesce((select jsonb_agg(to_jsonb(s) order by s.leg,s.source) from (
      select * from equipment_transport.available(org) x
      where (trade is null or (x.leg in ('purchase','sale') and x.source=trade))
        and (rental is null or (x.leg in ('delivery','pickup') and x.source=rental))
        and (unit_ is null or x.unit=unit_) and (leg_ is null or x.leg=leg_)
        and position(term in lower(concat_ws(' ',x.manifest->>'name',x.manifest->>'serial',x.manifest->>'party',x.manifest->>'reference')))>0
      order by x.leg,x.manifest->>'name',x.source limit 60) s),'[]');
  elsif op='open' then
    select * into f from equipment_transport.trips where id=id_ and organization_id=org;
    if not found then raise exception 'Transport record unavailable.'; end if;
    return equipment_transport.details(f);
  end if;

  -- Lock the parent before the trip, in the same order as direct desk actions.
  if op<>'create' then
    select * into f from equipment_transport.trips where id=id_ and organization_id=org;
    if not found then raise exception 'Transport record unavailable.'; end if;
    source_:=coalesce(f.trade_id,f.rental_id,f.unit_id);
    leg_:=f.leg;
  end if;
  if leg_ in ('purchase','sale') then
    select * into strict a from equipment_trade.files where organization_id=org and id=source_ for update;
    unit_:=a.equipment_id;
    revision_:=a.revision;
  elsif leg_ in ('delivery','pickup') then
    select * into strict r from equipment_rental.files where organization_id=org and id=source_ for update;
    unit_:=r.equipment_id;
    revision_:=r.revision;
  elsif leg_='move' then
    unit_:=source_;
    revision_:=0;
  else raise exception 'Choose the transport source.'; end if;
  if unit_ is not null then
    perform pg_advisory_xact_lock(hashtextextended(unit_::text,0));
    perform 1 from public.equipment where organization_id=org and id=unit_ for update;
    if not found then raise exception 'Equipment unavailable.'; end if;
  end if;

  if op='create' then
    select * into src from equipment_transport.available(org) x where x.source=source_ and x.leg=leg_;
    if not found or id_ is null or revision_ is distinct from (p->>'sourceRevision')::int then
      raise exception 'Reload the source. Check for a new booking or stage change.'; end if;
    if not (nullif(btrim(src.manifest->>'name'),'') is not null and nullif(btrim(src.manifest->>'serial'),'') is not null and (src.manifest->>'kind') is not null and
      (src.manifest->>'party') is not null and (leg_='move' or (src.manifest->>'reference' is not null and src.manifest->>'site' is not null)))
      then raise exception 'Save the serial, equipment class, party, reference and location on the source first.'; end if;
    insert into equipment_transport.trips(id,organization_id,leg,trade_id,rental_id,unit_id,cycle,manifest,plan)
      values(id_,org,leg_,a.id,r.id,case when leg_='move' then unit_ end,src.cycle,src.manifest,
        jsonb_strip_nulls(jsonb_build_object(case when leg_ in ('move','pickup') then 'origin' else 'destination' end,
          nullif(left(src.manifest->>'site',350),'')))) returning * into f;
    perform equipment_transport.audit(f,op,null);
    return equipment_transport.details(f);
  end if;

  select * into strict f from equipment_transport.trips where id=id_ and organization_id=org for update;
  if f.revision is distinct from (p->>'revision')::int then raise exception 'Refresh this trip before continuing.'; end if;
  if f.stage in ('closed','cancelled') then raise exception 'Historical transport record.'; end if;
  if op in ('report','cancel','depart','arrive') and coalesce(length(reason),0)<3 then
    raise exception 'Record the handoff or reason.'; end if;
  if op in ('depart','close') then
    if p->>'confirmed' is distinct from 'yes' then raise exception 'Confirm the reviewed handoff.'; end if;
    if op='depart' then
      if revision_ is distinct from (p->>'sourceRevision')::int then raise exception 'Refresh to review source changes.'; end if;
      if a.id is not null and f.leg='sale' then perform equipment_trade.lock_proof(a); end if;
    end if;
    perform 1 from private_evidence.documents d where d.organization_id=org and d.subject='transport' and d.subject_id=f.id
      order by d.id for update;
    if cardinality(equipment_transport.holds(f))>0 then raise exception 'Refresh and review the trip checklist.'; end if;
  end if;
  event_time:=clock_timestamp();
  if op='save' and f.stage in ('planned','arrived') then
    f:=equipment_transport.edit(f,p);
  elsif op='cancel' and f.stage='planned' then
    f.stage:='cancelled';
  elsif op='report' and f.stage in ('moving','arrived') then
    f.exception:=true;
    f.receipt:=f.receipt-'reviewed'-'resolution';
  elsif op='depart' and f.stage='planned' then
    f.stage:='moving'; f.departed_at:=event_time;
    perform equipment_transport.pin(f,false);
    rental_op:=case f.leg when 'delivery' then 'dispatch' when 'pickup' then 'pickup' end;
  elsif op='arrive' and f.stage='moving' then
    f.stage:='arrived'; f.arrived_at:=event_time;
    if f.leg='pickup' then rental_op:='return'; end if;
  elsif op='close' and f.stage='arrived' then
    f.stage:='closed'; f.closed_at:=event_time;
    perform equipment_transport.pin(f,true);
  else raise exception 'Action unavailable for this trip.'; end if;
  update equipment_transport.trips set stage=f.stage,revision=f.revision+1,plan=f.plan,receipt=f.receipt,proofs=f.proofs,
    departed_at=f.departed_at,arrived_at=f.arrived_at,closed_at=f.closed_at,exception=f.exception,updated_at=event_time
    where id=f.id and organization_id=org returning * into f;
  if rental_op is not null then
    -- The rental RPC owns the dispatch checks, billing cutoff, meter history and return hold.
    synced:=equipment_rental.manage(org,rental_op,jsonb_build_object('id',r.id,'revision',r.revision,
      'note',reason,'confirmed','yes'));
    update equipment_transport.trips set
      departed_at=case when rental_op='dispatch' then (synced->>'out')::timestamptz
        when rental_op='pickup' then (synced->>'pickup')::timestamptz else f.departed_at end,
      arrived_at=case when rental_op='return' then (synced->>'returned')::timestamptz else f.arrived_at end
      where id=f.id and organization_id=org returning * into f;
  end if;
  perform equipment_transport.audit(f,op,reason);
  return equipment_transport.details(f);
end $$;

-- Keep linked paperwork visible on the private source file. No addresses, contacts,
-- proof ids or costs are added to crew status, public QR pages or the service history.
create function equipment_transport.file_trips(org uuid,trade uuid,rental uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('trips',coalesce(jsonb_agg(jsonb_build_object(
    'id',t.id,'leg',t.leg,'stage',t.stage,'ticket',t.plan->>'reference',
    'cost',case when t.stage='closed' then t.receipt->>'cost' end,
    'charge',case when t.stage='closed' then t.receipt->>'charge' end,
    'review',cardinality(equipment_transport.warnings(t))>0 or (t.exception and t.stage<>'closed'))
    order by t.updated_at desc,t.id),'[]'::jsonb))
  from equipment_transport.trips t where t.organization_id=org and t.stage<>'cancelled'
    and (t.trade_id=trade or t.rental_id=rental)
$$;

alter function equipment_trade.details(equipment_trade.files) rename to details_before_transport;
create function equipment_trade.details(f equipment_trade.files)
returns jsonb language sql stable set search_path='' as $$
  select equipment_trade.details_before_transport(f)||equipment_transport.file_trips(f.organization_id,f.id,null)
$$;
alter function equipment_rental.details(equipment_rental.files) rename to details_before_transport;
create function equipment_rental.details(f equipment_rental.files)
returns jsonb language sql stable set search_path='' as $$
  select equipment_rental.details_before_transport(f)||equipment_transport.file_trips(f.organization_id,null,f.id)
$$;
revoke all on function equipment_trade.details(equipment_trade.files),equipment_rental.details(equipment_rental.files)
  from public,anon,authenticated;

revoke all on all functions in schema equipment_transport from public,anon,authenticated;
grant execute on function equipment_transport.manage(uuid,text,jsonb) to authenticated;
create function public.equipment_transport(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select equipment_transport.manage(p_org,p_action,p_params)
$$;
revoke all on function public.equipment_transport(uuid,text,jsonb) from public,anon;
grant execute on function public.equipment_transport(uuid,text,jsonb) to authenticated;
