-- A rental changes custody, never ownership, service team, payer or QR custody.
create schema equipment_rental;
revoke all on schema equipment_rental from public,anon,authenticated;
grant usage on schema equipment_rental to authenticated;

create table equipment_rental.files (
  id uuid primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  equipment_id uuid not null references public.equipment deferrable initially deferred,
  identity_at_start jsonb not null,
  revision integer not null default 1,
  stage text not null default 'draft' check(stage in ('draft','out','called','picked','returned','closed','cancelled')),
  terms jsonb not null default '{}',
  outbound jsonb not null default '{}',
  inbound jsonb not null default '{}',
  settlement jsonb not null default '{}',
  proofs jsonb not null default '{}',
  dispatched_at timestamptz,
  off_at timestamptz,
  pickup_at timestamptz,
  returned_at timestamptz,
  closed_at timestamptz,
  job_id uuid references public.work_orders deferrable initially deferred,
  updated_at timestamptz not null default clock_timestamp(),
  unique(organization_id,id),
  check (off_at>=dispatched_at and pickup_at>=off_at and returned_at>=off_at and returned_at>=pickup_at and closed_at>=returned_at)
);
create unique index one_live_rental on equipment_rental.files(equipment_id) where stage not in ('closed','cancelled');
create index rental_by_unit on equipment_rental.files(equipment_id,updated_at desc);
create index rental_by_shop on equipment_rental.files(organization_id,updated_at desc);
create index rental_by_job on equipment_rental.files(job_id);
create table equipment_rental.history (
  organization_id uuid not null,
  file_id uuid not null,
  revision integer not null,
  action text not null,
  actor uuid not null,
  occurred_at timestamptz not null default clock_timestamp(),
  note text,
  snapshot jsonb not null,
  primary key(organization_id,file_id,revision),
  foreign key(organization_id,file_id) references equipment_rental.files(organization_id,id) on delete cascade
);
alter table equipment_rental.files enable row level security;
alter table equipment_rental.history enable row level security;
revoke all on all tables in schema equipment_rental from public,anon,authenticated;

alter table private_evidence.documents drop constraint documents_subject_check,
  add constraint documents_subject_check check(subject in ('shop','customer','equipment','ticket','paper','acquisition','rental'));
alter table private_evidence.documents drop constraint documents_kind_check,
  add constraint documents_kind_check check(kind in ('ownership','lien','payoff','liability','property','resale','exemption',
    'agriculture','timber','warranty','repair_approval','purchase_order','rental','inspection','training','other',
    'serial_plate','lien_release','sale_bill','rental_photo','waiver','rental_consent','return_receipt'));
alter table private_evidence.uses drop constraint uses_target_check,
  add constraint uses_target_check check(target in ('equipment','ticket','paper','acquisition','sale','rental','rental_return'));

alter function private_evidence.label(uuid,text,uuid) rename to label_before_rental;
create function private_evidence.label(org uuid,subject text,item uuid)
returns text language sql stable set search_path='' as $$
  select case when subject='rental' then (select concat_ws(' · ',identity_at_start->>'name',right(id::text,8))
    from equipment_rental.files where organization_id=org and id=item)
    else private_evidence.label_before_rental(org,subject,item) end
$$;
alter function private_evidence.related(uuid,text,uuid) rename to related_before_rental;
create function private_evidence.related(org uuid,target text,item uuid)
returns table(kind text,entity uuid) language sql stable set search_path='' as $$
  select * from private_evidence.related_before_rental(org,target,item)
  union select 'rental',f.id from equipment_rental.files f
    where target='equipment' and f.organization_id=org and f.equipment_id=item
  union select 'equipment',f.equipment_id from equipment_rental.files f
    where target='rental' and f.organization_id=org and f.id=item
  union select 'customer',(f.terms->>'customer')::uuid from equipment_rental.files f
    where target='rental' and f.organization_id=org and f.id=item and f.terms ? 'customer'
$$;
revoke all on function private_evidence.label(uuid,text,uuid),private_evidence.related(uuid,text,uuid) from public,anon,authenticated;

-- Both directions take the same equipment and advisory locks. Never let an
-- independent classification edit or a second tab bypass the custody check.
create function equipment_rental.busy(org uuid,unit uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select from equipment_rental.files where organization_id=org and equipment_id=unit
    and stage not in ('closed','cancelled'))
$$;

alter function equipment_trade.holds(equipment_trade.files,date) rename to holds_before_rental;
create function equipment_trade.holds(f equipment_trade.files,handoff date default null)
returns text[] language sql stable set search_path='' as $$
  select equipment_trade.holds_before_rental(f,handoff) ||
    case when equipment_rental.busy(f.organization_id,f.equipment_id)
      then array['Finish rental return and turnaround or cancel the rental draft before transfer.']
      else '{}'::text[] end
$$;
revoke all on function equipment_trade.holds(equipment_trade.files,date) from public,anon,authenticated;

create function equipment_rental.guard_unit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if row(new.serial_number,new.manufacturer,new.model,new.equipment_kind,new.ownership_type,new.asset_classification,
         new.service_released_at,new.organization_id) is distinct from
     row(old.serial_number,old.manufacturer,old.model,old.equipment_kind,old.ownership_type,old.asset_classification,
         old.service_released_at,old.organization_id)
     and equipment_rental.busy(old.organization_id,old.id) then
    raise exception 'Finish the open rental before changing identity, ownership, use or tag custody.';
  end if;
  return new;
end $$;
create trigger rental_custody before update of serial_number,manufacturer,model,equipment_kind,ownership_type,
  asset_classification,organization_id,service_released_at on public.equipment
  for each row execute function equipment_rental.guard_unit();

create function equipment_rental.guard_trade()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.equipment_id is not null and new.stage not in ('stock','cancelled') and
      equipment_rental.busy(new.organization_id,new.equipment_id) then
    raise exception 'Resolve the open rental before starting a purchase or sale.';
  end if;
  return new;
end $$;
create trigger rental_before_transfer before insert or update of stage on equipment_trade.files
  for each row execute function equipment_rental.guard_trade();

-- Normalize attachment identifiers for comparison, preserving the typed list on the file.
create function equipment_rental.kit(sheet jsonb)
returns text[] language sql immutable set search_path='' as $$
  select coalesce(array_agg(distinct upper(btrim(x)) order by upper(btrim(x))),'{}')
  from regexp_split_to_table(sheet->>'kit', E'[,\\n]') x where btrim(x)<>''
$$;
create function equipment_rental.inspection(sheet jsonb,returning_unit boolean)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  values_ jsonb:=equipment_trade.fields(sheet,array['meter','hours','fuel','kit','condition','by']||
    case when returning_unit then array['damage','ack'] else '{}'::text[] end);
begin
  if values_ ? 'fuel' and ((values_->>'fuel') !~ '^[0-9]{1,3}$' or (values_->>'fuel')::int>100) then
    raise exception 'Fuel must be a percentage from 0 to 100.'; end if;
  if values_->>'damage' not in ('yes','no') or values_->>'ack' not in ('signed','declined','absent') then
    raise exception 'Check the return selections.'; end if;
  if values_->>'meter' is distinct from 'working' then values_:=values_-'hours'; end if;
  return values_;
end $$;

create function equipment_rental.differences(f equipment_rental.files)
returns jsonb language sql immutable set search_path='' as $$
  with readings as (
    select (f.inbound->>'hours')::numeric-(f.outbound->>'hours')::numeric used,
      (f.outbound->>'fuel')::int-(f.inbound->>'fuel')::int deficit,
      equipment_rental.kit(f.outbound) sent,equipment_rental.kit(f.inbound) back
  )
  select jsonb_build_object('hours',used,'fuel',deficit,
    'over',case when used>=0 and f.terms ? 'allowance' then greatest(used-(f.terms->>'allowance')::numeric,0) end,
    'missing',array(select unnest(sent) except select unnest(back)),
    'unexpected',array(select unnest(back) except select unnest(sent))) from readings
$$;

create function equipment_rental.requirements(f equipment_rental.files)
returns table(slot text,label text,kind text,incoming boolean,needed boolean)
language sql stable set search_path='' as $$
  select key,title,category,false,required from (values
    ('agreement','Signed rental agreement','rental',true),
    ('liability','Liability coverage','liability',true),
    ('protection',case when f.terms->>'coverage'='waiver' then 'Signed damage waiver' else 'Equipment coverage' end,
      case when f.terms->>'coverage'='waiver' then 'waiver' else 'property' end,true),
    ('consent','Lender rental permission','rental_consent',true)
  ) a(key,title,category,required)
  where key<>'consent' or f.identity_at_start->>'financed'='true'
  union all select 'receipt','Signed return inspection','return_receipt',true,f.inbound->>'ack' is not distinct from 'signed'
    where f.returned_at is not null
  union all
  select prefix||angle,side||' · '||angle,'rental_photo',arriving,
    angle in ('Front','Rear') or (angle='Attachments' and
      (cardinality(equipment_rental.kit(f.outbound))>0 or (arriving and cardinality(equipment_rental.kit(f.inbound))>0)))
      or (arriving and f.proofs ? ('out'||angle)) or (angle='Damage' and f.inbound->>'damage' is not distinct from 'yes')
  from (values('out','Dispatch',false),('in','Return',true)) p(prefix,side,arriving)
    cross join unnest(array['Front','Rear','Left','Right','Attachments','Damage']) angle
  where (not arriving or f.returned_at is not null) and (arriving or angle<>'Damage')
$$;

-- Agreements and photos belong to this rental. A customer's policies are
-- reusable only for that same customer. Old uses stay on the reviewed version.
create function equipment_rental.options(f equipment_rental.files)
returns table(slot text,version_id uuid,document_id uuid,entry jsonb,valid boolean,pinned boolean)
language sql stable set search_path='' as $$
  select r.slot,v.id,d.id,
    jsonb_build_object('id',v.id,'document',d.id,'version',v.version,'bytes',v.bytes,'contentType',v.content_type,
      'title',d.title,'expires',v.expires_on,'review',v.review_on),
    coalesce((d.archived_at is null or u.id is not null) and private_evidence.decision(v.id)='verify'
      and (v.valid_from is null or v.valid_from<=dates.first_day)
      and (v.expires_on is null or v.expires_on>=dates.last_day)
      and (v.review_on is null or v.review_on>dates.last_day)
      and (r.kind<>'rental_photo' or v.content_type in ('image/png','image/jpeg')),false), u.id is not null
    from equipment_rental.requirements(f) r
    cross join lateral (select coalesce((case when r.incoming then f.returned_at else f.dispatched_at end at time zone 'UTC')::date,current_date) used) t
    cross join lateral (select t.used first_day,case when not r.incoming and r.kind<>'rental_photo'
      then greatest(t.used,(f.terms->>'due')::date) else t.used end last_day) dates
    join private_evidence.documents d on d.organization_id=f.organization_id and d.kind=r.kind
      and ((d.subject='rental' and d.subject_id=f.id)
        or (d.subject='customer' and d.subject_id::text=f.terms->>'customer' and r.kind in ('liability','property'))
        or (d.subject='equipment' and d.subject_id=f.equipment_id and r.kind='rental_consent'))
      and (r.kind<>'rental_photo' or d.purpose=r.label)
    join private_evidence.versions v on v.organization_id=d.organization_id and v.document_id=d.id
    left join private_evidence.uses u on u.organization_id=v.organization_id and u.version_id=v.id
      and u.target_id=f.id and u.target=case when r.incoming then 'rental_return' else 'rental' end
      and u.withdrawn_at is null
$$;

create function equipment_rental.pin(f equipment_rental.files,arriving boolean)
returns void language plpgsql set search_path='' as $$
declare
  rec record;
  use_day date:=(case when arriving then f.returned_at else f.dispatched_at end at time zone 'UTC')::date;
begin
  for rec in select r.label,o.* from equipment_rental.requirements(f) r join equipment_rental.options(f) o
      on o.slot=r.slot and o.version_id::text=f.proofs->>r.slot where r.incoming=arriving and o.valid and not o.pinned loop
    insert into private_evidence.uses(organization_id,document_id,version_id,target,target_id,target_name,used_on,reason,linked_by)
      values(f.organization_id,rec.document_id,rec.version_id,case when arriving then 'rental_return' else 'rental' end,
        f.id,private_evidence.label(f.organization_id,'rental',f.id),use_day,rec.label,auth.uid());
    insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
      values(f.organization_id,rec.document_id,rec.version_id,'link',auth.uid(),rec.label);
    update private_evidence.documents set revision=revision+1 where organization_id=f.organization_id and id=rec.document_id;
  end loop;
end $$;

create function equipment_rental.warnings(f equipment_rental.files)
returns text[] language sql stable set search_path='' as $$
  select coalesce(array_agg('Review dispatch evidence · '||r.label),'{}') from equipment_rental.requirements(f) r
    left join equipment_rental.options(f) o on o.slot=r.slot and o.version_id::text=f.proofs->>r.slot
    left join private_evidence.versions v on v.id=o.version_id
    where f.dispatched_at is not null and not r.incoming and f.proofs ? r.slot and
      (o.valid is not true or o.pinned is not true or (r.kind<>'rental_photo' and
        (v.expires_on<coalesce(f.returned_at::date,current_date) or v.review_on<=coalesce(f.returned_at::date,current_date))))
$$;

create function equipment_rental.holds(f equipment_rental.files)
returns text[] language plpgsql stable set search_path='' as $$
declare
  h text[]:='{}';
  e public.equipment;
  a equipment_trade.files;
  r record;
  t jsonb:=f.terms;
  b jsonb:=f.settlement;
  arriving boolean:=f.stage='returned';
  sheet jsonb:=case when arriving then f.inbound else f.outbound end;
  delta jsonb:=equipment_rental.differences(f);
begin
  -- Always allow a call-off, pickup and physical return, even if a document
  -- expired or the renter disputes damage. Resolve readiness afterwards.
  if f.stage not in ('draft','returned') then return h; end if;
  select * into strict e from public.equipment where id=f.equipment_id and organization_id=f.organization_id;
  if e.status<>'active' or e.service_released_at is not null or e.ownership_type is distinct from 'shop'
     or coalesce(e.asset_classification::text,'') not in ('rental_fleet','rental_and_resale') or e.equipment_kind is null then
    h:=array_append(h,'Check shop ownership, active status, class and rental use.'); end if;
  if equipment_trade.open_jobs(f.organization_id,e.id)>0 then h:=array_append(h,'Resolve open work orders.'); end if;
  if exists(select from public.evidence_notices where organization_id=f.organization_id and subject='equipment' and subject_id=e.id)
    then h:=array_append(h,'Resolve the equipment office notice.'); end if;
  if exists(select from service_passport.custody where equipment_id=e.id and scheduled_at is not null)
    then h:=array_append(h,'Cancel the scheduled QR release.'); end if;
  if not (sheet ?& array['meter','fuel','by','condition']) or (sheet->>'meter'='working' and not sheet ? 'hours') then
    h:=array_append(h,'Record the handoff person, meter, fuel and condition.'); end if;
  for r in select req.*,o.valid from equipment_rental.requirements(f) req left join equipment_rental.options(f) o
    on o.slot=req.slot and o.version_id::text=f.proofs->>req.slot where req.incoming=arriving loop
    if (r.needed or f.proofs ? r.slot) and r.valid is not true then h:=array_append(h,'Check verified evidence · '||r.label); end if;
  end loop;
  if not arriving then
    select * into a from equipment_trade.files where equipment_id=e.id and organization_id=f.organization_id and stage<>'cancelled';
    if found and (a.stage<>'stock' or cardinality(equipment_trade.holds_before_rental(a))>0)
      then h:=array_append(h,'Resolve the purchase or sale file before dispatch.'); end if;
    if not (t ?& array['renter','contact','site','operator','reference','rate','coverage','due'])
      then h:=array_append(h,'Complete the renter, jobsite, operator, agreement, rate, coverage and return date.'); end if;
    if (t->>'due')::date<current_date then h:=array_append(h,'The expected return is in the past.'); end if;
    if t->>'checked' is distinct from 'yes' then h:=array_append(h,'Confirm authority, operator and coverage checks.'); end if;
    if (sheet->>'hours')::numeric<e.working_hours then h:=array_append(h,'Review the reading below current fleet hours.'); end if;
    if exists(select from equipment_rental.files other where other.organization_id=f.organization_id and other.id<>f.id
      and other.stage in ('out','called','picked','returned') and equipment_rental.kit(other.outbound) && equipment_rental.kit(sheet))
      then h:=array_append(h,'An attachment is still checked out on another rental.'); end if;
  else
    if not (sheet ?& array['damage','ack']) then h:=array_append(h,'Record damage findings and return acknowledgment.'); end if;
    if sheet->>'damage'='yes' and not b ? 'payer' then h:=array_append(h,'Review damage responsibility.'); end if;
    if f.job_id is not null and not exists(select from public.work_orders w where w.id=f.job_id and w.organization_id=f.organization_id
      and w.equipment_id=e.id and w.status in ('completed','cancelled')) then
      h:=array_append(h,'Resolve the linked return work order.'); end if;
    if (sheet->>'damage'='yes' or sheet->>'ack'<>'signed' or (delta->>'hours')::numeric<0
        or (sheet->>'hours')::numeric<e.working_hours or delta->'missing'<>'[]' or delta->'unexpected'<>'[]'
        or cardinality(equipment_rental.warnings(f))>0)
      and not b ? 'resolution' then h:=array_append(h,'Explain how exceptions were resolved.'); end if;
    if not (b ?& array['receipt','rent']) or (equipment_trade.cents(t->>'deposit')>0 and not b ? 'depositNote')
      then h:=array_append(h,'Record the final rent, settlement reference and any deposit decision.'); end if;
    if b->>'ready' is distinct from 'yes' then h:=array_append(h,'Confirm cleaning, inspection and readiness.'); end if;
  end if;
  return h;
end $$;

create function equipment_rental.summary(f equipment_rental.files)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',f.id,'equipment',f.equipment_id,'machine',f.identity_at_start,'stage',f.stage,
    'revision',f.revision,'renter',f.terms->>'renter','due',f.terms->>'due','reference',f.terms->>'reference',
    'out',f.dispatched_at,'off',f.off_at,'pickup',f.pickup_at,'returned',f.returned_at,'closed',f.closed_at,
    'confirmation',case when f.off_at is not null then 'OFF-'||upper(right(f.id::text,12)) end,
    'rent',f.settlement->>'rent','job',f.job_id,'updated',f.updated_at)
$$;
create function equipment_rental.details(f equipment_rental.files)
returns jsonb language sql stable set search_path='' as $$
  with opts as materialized (select * from equipment_rental.options(f))
  select equipment_rental.summary(f)||jsonb_build_object('terms',f.terms,'outbound',f.outbound,'inbound',f.inbound,
    'settlement',f.settlement,'proofs',f.proofs,'holds',equipment_rental.holds(f),'warnings',equipment_rental.warnings(f),
    'delta',equipment_rental.differences(f),'currentHours',(select working_hours from public.equipment
      where id=f.equipment_id and organization_id=f.organization_id),
    'jobStatus',(select status from public.work_orders where id=f.job_id and organization_id=f.organization_id),
    'requirements',(select jsonb_agg(jsonb_build_object('slot',r.slot,'label',r.label,'kind',r.kind,
      'incoming',r.incoming,'needed',r.needed,'options',coalesce((select jsonb_agg(o.entry||
        jsonb_build_object('valid',o.valid,'pinned',o.pinned) order by o.entry->>'title',o.version_id)
        from opts o where o.slot=r.slot and (o.valid or o.version_id::text=f.proofs->>r.slot)),'[]')))
      from equipment_rental.requirements(f) r),
    'history',(select jsonb_agg(jsonb_build_object('action',h.action,'at',h.occurred_at,'note',h.note,
      'actor',private_evidence.person(h.actor),'revision',h.revision) order by h.revision desc)
      from equipment_rental.history h where h.organization_id=f.organization_id and h.file_id=f.id))
$$;

create function equipment_rental.edit(f equipment_rental.files,p jsonb)
returns equipment_rental.files language plpgsql stable set search_path='' as $$
declare
  chosen jsonb;
  allowed text[];
  t jsonb;
  s jsonb;
begin
  if f.stage='draft' then
    t:=equipment_trade.fields(p->'terms',array['renter','contact','site','customer','operator','rate','reference',
      'due','deposit','coverage','allowance','waiverFee','checked','instructions']);
    if t ? 'due' and ((t->>'due') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or not isfinite((t->>'due')::date))
      then raise exception 'Check the expected return date.'; end if;
    if t ? 'customer' and not exists(select from public.customers where organization_id=f.organization_id and id=(t->>'customer')::uuid)
      then raise exception 'Choose a customer in this shop.'; end if;
    if t->>'coverage' not in ('policy','waiver') or (t ? 'allowance' and t->>'allowance' !~ '^[0-9]{1,6}([.][0-9]{1,2})?$')
      then raise exception 'Check coverage and included hours.'; end if;
    if t->>'coverage' is distinct from 'waiver' then t:=t-'waiverFee'; end if;
    perform equipment_trade.cents(t->>'deposit'),equipment_trade.cents(t->>'waiverFee');
    f.terms:=t;
    f.outbound:=equipment_rental.inspection(p->'outbound',false);
  else
    f.inbound:=equipment_rental.inspection(p->'inbound',true);
    s:=equipment_trade.fields(p->'settlement',array['rent','tax','extra','receipt','resolution','depositNote','payer','ready']);
    perform equipment_trade.cents(s->>'rent'),equipment_trade.cents(s->>'extra');
    if s->>'ready' not in ('yes','no') or s->>'payer' not in ('shop','renter','waiver','split')
      then raise exception 'Check the final review selections.'; end if;
    if f.job_id is not null and f.inbound->>'damage' is distinct from 'yes' then
      raise exception 'Keep the repair finding and document the resolution.'; end if;
    if f.inbound->>'damage' is distinct from 'yes' then s:=s-'payer'; end if;
    f.settlement:=s;
  end if;
  select array_agg(slot) into allowed from equipment_rental.requirements(f);
  chosen:=equipment_trade.fields(p->'proofs',allowed);
  -- No replacing a dispatch snapshot on return, even from a stale browser.
  select coalesce(jsonb_object_agg(r.slot,x.v) filter(where x.v is not null),'{}') into f.proofs
    from equipment_rental.requirements(f) r cross join lateral
      (select case when not r.incoming and f.stage='returned' then f.proofs->>r.slot else chosen->>r.slot end v) x;
  if exists(select from jsonb_each_text(f.proofs) x where not exists(
    select from equipment_rental.options(f) o where o.slot=x.key and o.version_id::text=x.value)) then
      raise exception 'Choose evidence for this rental, customer and inspection view.'; end if;
  return f;
end $$;

-- Use the same meter history as maintenance. A damaged, missing or regressed
-- reading stays in the inspection and can never erase newer fleet hours.
create function equipment_rental.record_hours(e public.equipment,sheet jsonb)
returns void language plpgsql set search_path='' as $$
declare reading numeric:=(sheet->>'hours')::numeric;
begin
  if reading is null or reading<=e.working_hours then return; end if;
  if (public.update_equipment_working_hours(e.id,reading,'manual',null,'Verified equipment inspection')->>'success')
        is distinct from 'true' then raise exception 'Review fleet hours.'; end if;
end $$;

create function equipment_rental.manage(org uuid,op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f equipment_rental.files;
  e public.equipment;
  a equipment_trade.files;
  unit uuid:=(p->>'equipment')::uuid;
  key_id uuid:=(p->>'id')::uuid;
  why text:=nullif(btrim(p->>'note'),'');
  at_time timestamptz;
  kit_id text;
  office boolean:=public.is_org_admin(auth.uid(),org);
begin
  if auth.uid() is null or not public.is_org_member(auth.uid(),org) then
    raise exception 'Access denied' using errcode='42501'; end if;
  if op='status' then
    select * into e from public.equipment where id=unit and organization_id=org;
    if not found or not (office or exists(select from public.team_members m join public.teams t on t.id=m.team_id
        where m.team_id=e.team_id and t.organization_id=org and m.user_id=auth.uid())) then
      raise exception 'Access denied' using errcode='42501'; end if;
    select * into f from equipment_rental.files where organization_id=org and equipment_id=unit
      and stage not in ('closed','cancelled');
    -- Crew may see the custody warning only, never a customer, amount, link or private file id.
    return jsonb_build_object('stage',f.stage) || case when office then jsonb_build_object('id',f.id,
      'eligible',coalesce(e.ownership_type='shop' and e.asset_classification in ('rental_fleet','rental_and_resale')
        and e.equipment_kind is not null and e.service_released_at is null,false),
      'count',(select count(*) from equipment_rental.files where organization_id=org and equipment_id=unit))
      else '{}'::jsonb end;
  end if;
  if not office then raise exception 'Active administrator required' using errcode='42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>45000 or length(why)>350 then
    raise exception 'Check rental fields.'; end if;
  if op='list' then
    return coalesce((select jsonb_agg(equipment_rental.summary(x) order by x.updated_at desc)
      from equipment_rental.files x where x.organization_id=org and (unit is null or x.equipment_id=unit)),'[]');
  elsif op='units' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'serial',x.serial_number,
      'use',x.asset_classification) order by x.name,x.id) from (select * from public.equipment m
      where m.organization_id=org and m.ownership_type='shop' and m.asset_classification in ('rental_fleet','rental_and_resale')
      and m.status='active' and m.equipment_kind is not null and m.service_released_at is null
      and not exists(select from service_passport.custody c where c.equipment_id=m.id and c.scheduled_at is not null)
      and (unit is null or m.id=unit) and not equipment_rental.busy(org,m.id)
      and not exists(select from equipment_trade.files b where b.organization_id=org and b.equipment_id=m.id
        and b.stage not in ('stock','cancelled'))
      and position(lower(coalesce(p->>'search','')) in lower(m.name||' '||m.serial_number))>0
      order by m.name,m.id limit 60) x),'[]');
  elsif op='open' then
    select * into f from equipment_rental.files where id=key_id and organization_id=org;
    if not found then raise exception 'Rental unavailable.'; end if;
    return equipment_rental.details(f);
  end if;

  if op<>'create' then
    select * into f from equipment_rental.files where id=key_id and organization_id=org for update;
    if not found or f.revision is distinct from (p->>'revision')::integer then
      raise exception 'Reload the current rental before continuing.'; end if;
    if f.stage in ('closed','cancelled') then raise exception 'Historical rental.'; end if;
    unit:=f.equipment_id;
  end if;
  if unit is null or key_id is null then raise exception 'Choose the machine and rental.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(unit::text,0));
  select * into e from public.equipment where organization_id=org and id=unit for update;
  if not found then raise exception 'Equipment unavailable.'; end if;
  select * into a from equipment_trade.files where equipment_id=unit and organization_id=org and stage<>'cancelled';
  at_time:=clock_timestamp();
  if op='create' then
    if e.ownership_type is distinct from 'shop' or coalesce(e.asset_classification::text,'') not in ('rental_fleet','rental_and_resale')
       or e.equipment_kind is null or e.service_released_at is not null or e.status<>'active' or a.stage<>'stock'
       or exists(select from service_passport.custody where equipment_id=unit and scheduled_at is not null)
      then raise exception 'Choose active, classified shop rental equipment with no pending transfer.'; end if;
    if equipment_rental.busy(org,unit) then raise exception 'This machine already has an open rental.'; end if;
    insert into equipment_rental.files(id,organization_id,equipment_id,identity_at_start)
      values(key_id,org,unit,equipment_trade.identity_fields(e)||jsonb_build_object('trade',a.id,
        'financed',coalesce(a.intake->>'financed'='yes',false))) returning * into f;
  elsif op='save' and f.stage in ('draft','returned') then
    f:=equipment_rental.edit(f,p);
  elsif op='cancel' and f.stage='draft' and length(why)>=3 then
    f.stage:='cancelled';
  elsif (op='dispatch' and f.stage='draft') or (op='close' and f.stage='returned') then
    if p->>'confirmed' is distinct from 'yes' then raise exception 'Confirm the handoff.'; end if;
    if op='dispatch' then
      for kit_id in select unnest(equipment_rental.kit(f.outbound)) order by 1 loop
        perform pg_advisory_xact_lock(hashtextextended(org::text||kit_id,3));
      end loop;
      if a.id is not null then perform equipment_trade.lock_proof(a); end if;
    end if;
    perform 1 from private_evidence.documents d where d.organization_id=org and exists(
      select from private_evidence.versions v join jsonb_each_text(f.proofs) kv on v.id::text=kv.value
      where v.organization_id=d.organization_id and v.document_id=d.id) order by d.id for update;
    perform pg_advisory_xact_lock(hashtextextended(unit::text,1));
    if cardinality(equipment_rental.holds(f))>0 then raise exception 'Refresh the rental and review the checklist.'; end if;
    if op='dispatch' then
      f.stage:='out'; f.dispatched_at:=at_time;
      perform equipment_rental.pin(f,false);
      perform equipment_rental.record_hours(e,f.outbound);
    else
      f.stage:='closed'; f.closed_at:=at_time;
      perform equipment_rental.pin(f,true);
      perform equipment_rental.record_hours(e,f.inbound);
    end if;
  elsif op in ('call','pickup','return') and length(why)>=3 and
      (f.stage='out' or (f.stage='called' and op in ('pickup','return')) or (f.stage='picked' and op='return')) then
    -- When no call was received, pickup or direct yard return ends the
    -- billing period. Never backdate a call or invent a separate pickup.
    f.off_at:=coalesce(f.off_at,at_time);
    if op='call' then f.stage:='called';
    elsif op='pickup' then f.stage:='picked'; f.pickup_at:=at_time;
    else f.stage:='returned'; f.returned_at:=at_time; end if;
  elsif op='repair' and f.stage='returned' and f.job_id is null and f.inbound->>'damage'='yes' and length(why)>=3 then
    -- Only the explicitly reviewed crew scope crosses into the maintenance system.
    insert into public.work_orders(organization_id,equipment_id,title,description,created_by,quickbooks_sync_excluded)
      values(org,unit,'Inspect returned equipment',why,auth.uid(),true) returning id into f.job_id;
  else raise exception 'Action unavailable. Check the current stage and required note.'; end if;

  if op<>'create' then
    update equipment_rental.files set stage=f.stage,revision=f.revision+1,terms=f.terms,outbound=f.outbound,
      inbound=f.inbound,settlement=f.settlement,proofs=f.proofs,job_id=f.job_id,dispatched_at=f.dispatched_at,
      off_at=f.off_at,pickup_at=f.pickup_at,returned_at=f.returned_at,closed_at=f.closed_at,updated_at=at_time
      where id=key_id and organization_id=org returning * into f;
  end if;
  insert into equipment_rental.history(organization_id,file_id,revision,action,actor,note,snapshot)
    values(org,key_id,f.revision,op,auth.uid(),why,to_jsonb(f));
  return equipment_rental.details(f);
end $$;

revoke all on all functions in schema equipment_rental from public,anon,authenticated;
grant execute on function equipment_rental.manage(uuid,text,jsonb) to authenticated;
create function public.equipment_rental(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select equipment_rental.manage(p_org,p_action,p_params)
$$;
revoke all on function public.equipment_rental(uuid,text,jsonb) from public,anon;
grant execute on function public.equipment_rental(uuid,text,jsonb) to authenticated;
