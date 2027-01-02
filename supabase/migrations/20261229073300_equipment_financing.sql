-- A financing record describes a claim against one machine. It never posts
-- transactions, changes a payer, or determines lien priority or legal clearance.
create schema equipment_finance;
revoke all on schema equipment_finance from public,anon,authenticated;
grant usage on schema equipment_finance to authenticated;

create table equipment_finance.files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  equipment_id uuid not null references public.equipment deferrable initially deferred,
  purchase_id uuid,
  mode text not null check(mode in ('intake','ledger','sale')),
  stage text not null check(stage in ('open','quoted','paid','released','void')),
  revision int not null default 1,
  terms jsonb not null,
  balance bigint not null check(balance>=0),
  quote jsonb not null default '{}',
  settlement jsonb not null default '{}',
  clearance jsonb not null default '{}',
  proofs jsonb not null default '{}',
  updated_at timestamptz not null default clock_timestamp(),
  unique(organization_id,id),
  unique(organization_id,purchase_id),
  foreign key (organization_id,purchase_id) references equipment_trade.files(organization_id,id),
  check(mode='ledger' or purchase_id is not null),
  check(stage not in ('paid','released') or balance=0)
);
create index finance_machine on equipment_finance.files(equipment_id,organization_id);
create index finance_register on equipment_finance.files(organization_id,updated_at desc);
create unique index finance_live_reference on equipment_finance.files
  (organization_id,equipment_id,lower(terms->>'lender'),lower(terms->>'reference'))
  where stage not in ('released','void');

create table equipment_finance.events (
  organization_id uuid not null,
  file_id uuid not null,
  revision int not null,
  actor uuid,
  action text not null,
  happened_at timestamptz not null default clock_timestamp(),
  entry jsonb not null,
  snapshot jsonb not null,
  primary key(organization_id,file_id,revision),
  foreign key (organization_id,file_id) references equipment_finance.files(organization_id,id) on delete cascade
);
alter table equipment_finance.files enable row level security;
alter table equipment_finance.events enable row level security;
revoke all on all tables in schema equipment_finance from public,anon,authenticated;

alter table private_evidence.documents drop constraint documents_subject_check,
  add constraint documents_subject_check check(subject in ('shop','customer','equipment','ticket','paper','acquisition','rental','transport','finance'));
alter table private_evidence.documents drop constraint documents_kind_check,
  add constraint documents_kind_check check(kind in ('ownership','lien','payoff','liability','property','resale','exemption',
    'agriculture','timber','warranty','repair_approval','purchase_order','rental','inspection','training','other',
    'serial_plate','lien_release','sale_bill','rental_photo','waiver','rental_consent','return_receipt',
    'gate_pass','lading','carrier_cover','haul_permit','load_photo','delivery_photo','delivery_receipt','freight_invoice',
    'transport_exception','finance_agreement','financing_statement','payment_confirmation'));
alter table private_evidence.uses drop constraint uses_target_check,
  add constraint uses_target_check check(target in ('equipment','ticket','paper','acquisition','sale','rental','rental_return','transport','finance'));

alter function private_evidence.label(uuid,text,uuid) rename to label_before_finance;
create function private_evidence.label(org uuid,subject text,item uuid)
returns text language sql stable set search_path='' as $$
  select case when subject='finance' then (
    select concat_ws(' · ',e.name,e.serial_number,f.terms->>'lender',right(f.id::text,8))
    from equipment_finance.files f join public.equipment e on e.id=f.equipment_id and e.organization_id=f.organization_id
    where f.organization_id=org and f.id=item)
    else private_evidence.label_before_finance(org,subject,item) end
$$;

alter function private_evidence.related(uuid,text,uuid) rename to related_before_finance;
create function private_evidence.related(org uuid,target text,item uuid)
returns table(kind text,entity uuid) language sql stable set search_path='' as $$
  select * from private_evidence.related_before_finance(org,target,item)
  union select 'finance',f.id from equipment_finance.files f where f.organization_id=org and
    ((target='equipment' and f.equipment_id=item)
      or (target='acquisition' and exists(select from equipment_trade.files t where t.organization_id=org and t.id=item and t.equipment_id=f.equipment_id))
      or (target='rental' and exists(select from equipment_rental.files r where r.organization_id=org and r.id=item and r.equipment_id=f.equipment_id)))
$$;
revoke all on function private_evidence.label(uuid,text,uuid),private_evidence.related(uuid,text,uuid) from public,anon,authenticated;

create function equipment_finance.audit(f equipment_finance.files,op text,entry jsonb)
returns void language sql set search_path='' as $$
  insert into equipment_finance.events(organization_id,file_id,revision,actor,action,entry,snapshot)
    values(f.organization_id,f.id,f.revision,auth.uid(),op,entry,to_jsonb(f))
$$;

-- Receipts import the shop loan once. The seller's search and prior release
-- remain separate evidence on the original acquisition.
create function equipment_finance.import_purchase(t equipment_trade.files)
returns void language plpgsql set search_path='' as $$
declare
  f equipment_finance.files;
  b jsonb:=t.intake;
  sold boolean:=t.stage in ('sold','released');
begin
  if b->>'financed' is distinct from 'yes' or t.stage not in ('stock','selling','sold','released') then return; end if;
  insert into equipment_finance.files(organization_id,equipment_id,purchase_id,mode,stage,terms,balance,clearance)
  values(t.organization_id,t.equipment_id,t.id,case when sold then 'sale' else 'intake' end,
    case when sold then 'released' else 'open' end,
    jsonb_strip_nulls(jsonb_build_object('lender',coalesce(b->>'lender','Review lender'),'kind','loan',
      'reference',b->>'reference','opened',b->>'day','opening',coalesce(b->>'balance','0'),
      'advance',b->>'advance','due',b->>'payoffDue')),
    case when sold then 0 else equipment_trade.cents(b->>'balance') end,
    case when sold then jsonb_strip_nulls(jsonb_build_object('day',t.sale->>'day','reference',t.sale->>'settlement')) else '{}' end)
  on conflict (organization_id,purchase_id) do nothing returning * into f;
  if found then perform equipment_finance.audit(f,case when sold then 'sale' else 'import' end,f.terms); end if;
end $$;
do $$
declare t equipment_trade.files;
begin
  for t in select * from equipment_trade.files where intake->>'financed'='yes' and stage in ('stock','selling','sold','released')
    loop perform equipment_finance.import_purchase(t); end loop;
end $$;

create function equipment_finance.sync_purchase()
returns trigger language plpgsql set search_path='' as $$
declare f equipment_finance.files;
begin
  if tg_op='INSERT' or old.stage='draft' then
    perform equipment_finance.import_purchase(new);
  elsif old.stage='selling' and new.stage='sold' then
    -- An untouched intake still supports the existing verified settlement at sale.
    update equipment_finance.files set stage='released',mode='sale',balance=0,
      clearance=jsonb_build_object('day',new.sale->>'day','reference',new.sale->>'settlement'),
      revision=revision+1,updated_at=clock_timestamp()
      where organization_id=new.organization_id and purchase_id=new.id and mode='intake' returning * into f;
    if found then perform equipment_finance.audit(f,'sale',f.clearance); end if;
  end if;
  return new;
end $$;
create trigger finance_purchase after insert or update of stage on equipment_trade.files
  for each row execute function equipment_finance.sync_purchase();

create function equipment_finance.day(s text)
returns date language plpgsql immutable set search_path='' as $$
begin
  if s is null then return null; end if;
  if s !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or not isfinite(s::date) then raise exception 'Check the dates.'; end if;
  return s::date;
end $$;

create function equipment_finance.category(slot text)
returns text language sql immutable set search_path='' as $$
  select case slot when 'contract' then 'finance_agreement' when 'filing' then 'financing_statement'
    when 'permission' then 'rental_consent' when 'quote' then 'payoff'
    when 'settlement' then 'payment_confirmation' when 'release' then 'lien_release' end
$$;

-- Only an explicitly selected, verified version on this file can support a decision.
create function equipment_finance.options(f equipment_finance.files)
returns table(version_id uuid,doc uuid,kind text,valid boolean,pinned boolean,starts date,expires date,review date,info jsonb)
language sql stable set search_path='' as $$
  select v.id,d.id,d.kind,coalesce((d.archived_at is null or u.id is not null)
    and private_evidence.decision(v.id)='verify',false),u.id is not null,v.valid_from,v.expires_on,v.review_on,
    jsonb_build_object('title',d.title,'version',v.version,'id',v.id,'document',d.id,'kind',d.kind,
      'expires',v.expires_on,'review',v.review_on,'starts',v.valid_from,'pinned',u.id is not null)
  from private_evidence.documents d join private_evidence.versions v on v.document_id=d.id and v.organization_id=d.organization_id
  left join private_evidence.uses u on u.organization_id=f.organization_id and u.target='finance'
    and u.target_id=f.id and u.version_id=v.id and u.withdrawn_at is null
  where d.organization_id=f.organization_id and d.subject='finance' and d.subject_id=f.id
$$;
create function equipment_finance.usable(f equipment_finance.files,slot text,first_day date,last_day date)
returns boolean language sql stable set search_path='' as $$
  select exists(select from equipment_finance.options(f) v where v.version_id::text=f.proofs->>slot
    and v.valid and v.pinned and v.kind=equipment_finance.category(slot)
    and (v.starts is null or v.starts<=first_day) and (v.expires is null or v.expires>=last_day)
    and (v.review is null or v.review>last_day))
$$;

create function equipment_finance.attach(f equipment_finance.files,slot text,version_ text,first_day date,last_day date)
returns equipment_finance.files language plpgsql set search_path='' as $$
declare v record;
begin
  select * into v from equipment_finance.options(f) o where o.version_id::text=version_
      and o.kind=equipment_finance.category(slot) and o.valid;
  if not found or first_day is null or last_day<first_day or v.starts>first_day or v.expires<last_day or v.review<=last_day
    then raise exception 'Verify the correct document on this financing record and check its coverage dates.'; end if;
  if not v.pinned then
    insert into private_evidence.uses(organization_id,document_id,version_id,target,target_id,target_name,used_on,reason,linked_by)
      values(f.organization_id,v.doc,v.version_id,'finance',f.id,private_evidence.label(f.organization_id,'finance',f.id),
        first_day,'Financing · '||slot,auth.uid());
    insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
      values(f.organization_id,v.doc,v.version_id,'link',auth.uid(),'Financing · '||slot);
    update private_evidence.documents set revision=revision+1 where organization_id=f.organization_id and id=v.doc;
  end if;
  f.proofs:=f.proofs||jsonb_build_object(slot,version_);
  return f;
end $$;

create function equipment_finance.cleared(f equipment_finance.files,through_day date)
returns boolean language sql stable set search_path='' as $$
  select f.stage='released' and (f.mode='sale' or (
    equipment_finance.usable(f,'release',(f.clearance->>'day')::date,through_day)
    and (f.terms->>'kind'='lien' or (
      equipment_finance.usable(f,'quote',(f.quote->>'day')::date,(f.settlement->>'day')::date)
      and equipment_finance.usable(f,'settlement',(f.settlement->>'day')::date,(f.settlement->>'day')::date)))))
$$;

create function equipment_finance.guard_unit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if row(new.organization_id,new.ownership_type,new.equipment_kind,new.serial_number,new.manufacturer,new.model,new.service_released_at)
    is distinct from row(old.organization_id,old.ownership_type,old.equipment_kind,old.serial_number,old.manufacturer,old.model,old.service_released_at)
    and exists(select from equipment_finance.files f where f.organization_id=old.organization_id and f.equipment_id=old.id
      and (new.organization_id<>old.organization_id or (f.stage<>'void' and not equipment_finance.cleared(f,current_date)))) then
    raise exception 'Review financing and written releases before changing equipment identity or ownership.';
  end if;
  return new;
end $$;
create trigger finance_custody before update of organization_id,ownership_type,equipment_kind,serial_number,manufacturer,model,service_released_at
  on public.equipment for each row execute function equipment_finance.guard_unit();

-- Lock the same versions checked by the office, including at scheduled QR release.
create function equipment_finance.lock_docs(org uuid,unit uuid)
returns void language sql set search_path='' as $$
  select 1 from private_evidence.documents d join equipment_finance.files a on a.id=d.subject_id and a.organization_id=d.organization_id
    where a.organization_id=org and a.equipment_id=unit and d.subject='finance' and a.stage<>'void'
    order by d.id for update of d
$$;
alter function equipment_trade.lock_proof(equipment_trade.files) rename to lock_before_finance;
create function equipment_trade.lock_proof(f equipment_trade.files)
returns void language plpgsql set search_path='' as $$
begin
  perform equipment_trade.lock_before_finance(f);
  perform equipment_finance.lock_docs(f.organization_id,f.equipment_id);
end $$;

-- The existing sale checklist remains available for unmodified intake loans.
-- A managed loan has its own payoff, settlement and written release versions.
alter function equipment_trade.requirements(equipment_trade.files) rename to requirements_before_finance;
create function equipment_trade.requirements(f equipment_trade.files)
returns table(slot text,label text,kinds text[],side text) language sql stable set search_path='' as $$
  select r.* from equipment_trade.requirements_before_finance(f) r
  where r.slot not in ('payoff','clearance') or not exists(
    select from equipment_finance.files a where a.organization_id=f.organization_id and a.purchase_id=f.id and a.mode='ledger')
$$;

-- Both the sale RPC and the transport release checklist call this function.
alter function equipment_trade.holds_before_transport(equipment_trade.files,date) rename to holds_before_finance;
create function equipment_trade.holds_before_transport(f equipment_trade.files,handoff date default null)
returns text[] language sql stable set search_path='' as $$
  select equipment_trade.holds_before_finance(f,handoff) ||
    case when f.stage in ('selling','sold') and exists(
      select from equipment_finance.files a where a.organization_id=f.organization_id and a.equipment_id=f.equipment_id
        and a.mode='ledger' and a.stage<>'void' and not equipment_finance.cleared(a,coalesce(handoff,current_date)))
    then array['Resolve outstanding financing and verify written releases for every lien before handoff.']
    else '{}'::text[] end
$$;

create function equipment_finance.rental_checks(f equipment_rental.files)
returns text[] language sql stable set search_path='' as $$
  select coalesce(array_agg(case
    when a.stage='released' then 'Review the lender release'
    when a.terms->>'rental'='prohibited' then 'Rental prohibited by lender'
    else 'Verify lender permission through the expected return' end ||' · '|| (a.terms->>'lender') order by a.id),'{}')
  from equipment_finance.files a where a.organization_id=f.organization_id and a.equipment_id=f.equipment_id
    and a.mode='ledger' and a.stage<>'void' and case when a.stage='released' then not equipment_finance.cleared(a,current_date)
      else a.terms->>'rental' is distinct from 'permission' or not equipment_finance.usable(a,'permission',current_date,
        greatest(current_date,(f.terms->>'due')::date)) end
$$;

alter function equipment_rental.requirements(equipment_rental.files) rename to requirements_before_finance;
create function equipment_rental.requirements(f equipment_rental.files)
returns table(slot text,label text,kind text,incoming boolean,needed boolean)
language sql stable set search_path='' as $$
  select r.* from equipment_rental.requirements_before_finance(f) r
    where r.slot<>'consent' or case when f.stage='draft' then not exists(
      select from equipment_finance.files a where a.organization_id=f.organization_id and a.equipment_id=f.equipment_id
        and a.purchase_id is not null and a.mode='ledger')
      else not f.identity_at_start ? 'financeVersions' or f.proofs ? 'consent' end
$$;
alter function equipment_rental.holds_before_transport(equipment_rental.files) rename to holds_before_finance;
create function equipment_rental.holds_before_transport(f equipment_rental.files)
returns text[] language sql stable set search_path='' as $$
  select equipment_rental.holds_before_finance(f)||
    case when f.stage='draft' then equipment_finance.rental_checks(f) else '{}'::text[] end
$$;

-- Snapshot the actual lender permission for each encumbrance at dispatch.
-- Later changes to the agreement must not rewrite a previous rental or stop a return.
create function equipment_finance.dispatch()
returns trigger language plpgsql set search_path='' as $$
declare
  f equipment_finance.files;
  v record;
  ids jsonb:='[]';
begin
  if old.stage<>'draft' or new.stage<>'out' then return new; end if;
  perform equipment_finance.lock_docs(new.organization_id,new.equipment_id);
  if cardinality(equipment_finance.rental_checks(old))>0 then raise exception 'Recheck lender permission before dispatch.'; end if;
  if not exists(select from equipment_rental.requirements(old) where slot='consent') then new.proofs:=new.proofs-'consent'; end if;
  for f in select * from equipment_finance.files where organization_id=new.organization_id and equipment_id=new.equipment_id
    and mode='ledger' and stage not in ('released','void') order by id loop
    select * into strict v from equipment_finance.options(f) where version_id::text=f.proofs->>'permission' and valid and pinned;
    insert into private_evidence.uses(organization_id,document_id,version_id,target,target_id,target_name,used_on,reason,linked_by)
      values(f.organization_id,v.doc,v.version_id,'rental',new.id,private_evidence.label(f.organization_id,'rental',new.id),
        current_date,'Lender permission at dispatch',auth.uid());
    insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
      values(f.organization_id,v.doc,v.version_id,'link',auth.uid(),'Lender permission at dispatch');
    update private_evidence.documents set revision=revision+1 where id=v.doc and organization_id=f.organization_id;
    ids:=ids||jsonb_build_array(v.version_id);
  end loop;
  new.identity_at_start:=new.identity_at_start||jsonb_build_object('financeVersions',ids,'financed',
    jsonb_array_length(ids)>0 or new.proofs ? 'consent');
  return new;
end $$;
create trigger finance_dispatch before update of stage on equipment_rental.files
  for each row execute function equipment_finance.dispatch();

alter function equipment_rental.warnings(equipment_rental.files) rename to warnings_before_finance;
create function equipment_rental.warnings(f equipment_rental.files)
returns text[] language sql stable set search_path='' as $$
  select equipment_rental.warnings_before_finance(f)||
    case when f.stage in ('out','called','picked') and cardinality(equipment_finance.rental_checks(f))>0 then
      array['Review current lender conditions while the equipment is out.'] else '{}'::text[] end||
    case when exists(select from jsonb_array_elements_text(f.identity_at_start->'financeVersions') x
        where not exists(select from private_evidence.uses u join private_evidence.versions v on v.id=u.version_id
          where u.organization_id=f.organization_id and u.target_id=f.id and u.target='rental'
            and u.version_id::text=x.value and u.withdrawn_at is null and private_evidence.decision(v.id)='verify'
            and (v.expires_on is null or v.expires_on>=coalesce(f.returned_at::date,current_date))
            and (v.review_on is null or v.review_on>coalesce(f.returned_at::date,current_date))))
      then array['Review lender permission used at dispatch.'] else '{}'::text[] end
$$;
revoke all on function equipment_trade.lock_proof(equipment_trade.files),equipment_trade.requirements(equipment_trade.files),
  equipment_trade.holds_before_transport(equipment_trade.files,date),equipment_rental.requirements(equipment_rental.files),
  equipment_rental.holds_before_transport(equipment_rental.files),equipment_rental.warnings(equipment_rental.files)
  from public,anon,authenticated;

create function equipment_finance.alerts(f equipment_finance.files)
returns text[] language plpgsql stable set search_path='' as $$
declare
  a text[]:='{}';
  n text;
begin
  if f.stage='void' then return a; end if;
  if f.stage='released' then
    if not equipment_finance.cleared(f,current_date) then a:=array_append(a,'Review withdrawn, revoked or outdated clearance evidence.'); end if;
    return a;
  end if;
  if f.mode='intake' then a:=array_append(a,'Review the imported purchase terms.'); end if;
  if f.stage='paid' then a:=array_append(a,'Awaiting written release.'); end if;
  if f.stage='quoted' and ((f.quote->>'until')::date<current_date or
    not equipment_finance.usable(f,'quote',(f.quote->>'day')::date,current_date)) then
    a:=array_append(a,'Renew the payoff letter.'); end if;
  if f.stage='paid' and (not equipment_finance.usable(f,'settlement',(f.settlement->>'day')::date,(f.settlement->>'day')::date)
      or not equipment_finance.usable(f,'quote',(f.quote->>'day')::date,(f.settlement->>'day')::date))
    then a:=array_append(a,'Check the payoff letter and settlement evidence.'); end if;
  if f.mode='ledger' then
    if f.terms->>'kind'<>'lien' and not equipment_finance.usable(f,'contract',current_date,current_date)
      then a:=array_append(a,'Review the financing agreement.'); end if;
    if f.terms ? 'filing' and not equipment_finance.usable(f,'filing',current_date,current_date)
      then a:=array_append(a,'Review filing evidence.'); end if;
    if f.terms->>'rental'='permission' and not equipment_finance.usable(f,'permission',current_date,current_date)
      then a:=array_append(a,'Rental permission needs verification.'); end if;
  end if;
  foreach n in array array['next','due','review'] loop
    if (n='review' or f.stage<>'paid') and (f.terms->>n)::date<current_date then
      a:=array_append(a,case n when 'next' then 'Payment overdue.' when 'due' then 'Payoff overdue.' else 'Filing review overdue.' end);
    end if;
  end loop;
  return a;
end $$;

create function equipment_finance.summary(f equipment_finance.files)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',f.id,'equipment',e.id,'name',e.name,'serial',e.serial_number,
    'trade',t.id,'mode',f.mode,'stage',f.stage,'revision',f.revision,'balance',f.balance,
    'lender',f.terms->>'lender','reference',f.terms->>'reference','kind',f.terms->>'kind',
    'filing',f.terms->>'filing','due',f.terms->>'due','next',f.terms->>'next','review',f.terms->>'review',
    'until',f.quote->>'until','rental',f.terms->>'rental','alerts',equipment_finance.alerts(f),'updated',f.updated_at)
  from public.equipment e left join equipment_trade.files t on t.organization_id=e.organization_id and t.equipment_id=e.id and t.stage<>'cancelled'
  where e.id=f.equipment_id and e.organization_id=f.organization_id
$$;
create function equipment_finance.linked(org uuid,unit uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('financing',coalesce(jsonb_agg(equipment_finance.summary(f) order by f.updated_at desc),'[]'::jsonb))
    from equipment_finance.files f where f.organization_id=org and f.equipment_id=unit and f.stage<>'void'
$$;
alter function equipment_trade.details(equipment_trade.files) rename to details_before_finance;
create function equipment_trade.details(f equipment_trade.files)
returns jsonb language sql stable set search_path='' as $$
  select equipment_trade.details_before_finance(f)||equipment_finance.linked(f.organization_id,f.equipment_id)
$$;
alter function equipment_trade.summary(equipment_trade.files) rename to summary_before_finance;
create function equipment_trade.summary(f equipment_trade.files)
returns jsonb language sql stable set search_path='' as $$
  select equipment_trade.summary_before_finance(f)||case when f.stage in ('stock','selling') then
    jsonb_build_object('payoffDue',(select min(a.terms->>'due') from equipment_finance.files a
      where a.organization_id=f.organization_id and a.equipment_id=f.equipment_id and a.stage in ('open','quoted')))
    else '{}'::jsonb end
$$;
alter function equipment_rental.details(equipment_rental.files) rename to details_before_finance;
create function equipment_rental.details(f equipment_rental.files)
returns jsonb language sql stable set search_path='' as $$
  select (case when f.stage='draft' then jsonb_set(equipment_rental.details_before_finance(f),'{machine,financed}',
    to_jsonb(exists(select from equipment_finance.files a where a.organization_id=f.organization_id
      and a.equipment_id=f.equipment_id and a.stage not in ('void','released'))))
    -- A draft can predate adoption of the ledger. Do not resubmit a retired consent slot.
    ||jsonb_build_object('proofs',case when exists(select from equipment_rental.requirements(f) where slot='consent')
        then f.proofs else f.proofs-'consent' end)
    else equipment_rental.details_before_finance(f) end)||equipment_finance.linked(f.organization_id,f.equipment_id)
$$;
revoke all on function equipment_trade.details(equipment_trade.files),equipment_trade.summary(equipment_trade.files),
  equipment_rental.details(equipment_rental.files) from public,anon,authenticated;

create function equipment_finance.details(f equipment_finance.files)
returns jsonb language sql stable set search_path='' as $$
  select equipment_finance.summary(f)||jsonb_build_object(
    'terms',f.terms,'quote',f.quote,'settlement',f.settlement,'clearance',f.clearance,'proofs',f.proofs,
    'options',coalesce((select jsonb_agg(o.info||jsonb_build_object('valid',o.valid) order by o.kind,o.doc,o.version_id)
      from equipment_finance.options(f) o where o.valid or o.pinned
        or exists(select from equipment_finance.events h where h.organization_id=f.organization_id and h.file_id=f.id
          and h.entry->>'version'=o.version_id::text)),'[]'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('revision',e.revision,'action',e.action,'actor',
      case when e.actor is null then 'Purchase history' else private_evidence.person(e.actor) end,'at',e.happened_at,
      'entry',e.entry,'balance',(e.snapshot->>'balance')::bigint) order by e.revision desc)
      from equipment_finance.events e where e.organization_id=f.organization_id and e.file_id=f.id),'[]'))
$$;

create function equipment_finance.profile(body jsonb,previous jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  b jsonb:=equipment_trade.fields(body-'kind',array['lender','reference','debtor','scope','collateral','opened',
    'advance','opening','due','next','rental','filing','filed','jurisdiction','review','notes'])
    ||jsonb_strip_nulls(jsonb_build_object('kind',body->>'kind'));
  n text;
begin
  if not (b ?& array['kind','lender','reference','debtor','scope','opened','rental'])
    or b->>'kind' not in ('loan','floorplan','lien') or b->>'scope' not in ('unit','blanket','title')
    or b->>'rental' not in ('prohibited','permission') then
    raise exception 'Complete the lender, debtor, reference, type, opening date, scope and rental terms.'; end if;
  if b->>'scope'='blanket' and not b ? 'collateral' then raise exception 'Explain how this machine is covered.'; end if;
  if b->>'kind'='lien' then b:=b-array['advance','opening','due','next'];
  elsif not b ?& array['opening','due'] then raise exception 'Record opening principal and payoff due date.'; end if;
  perform equipment_trade.cents(b->>'opening'),equipment_trade.cents(b->>'advance');
  if previous is not null and (b->>'opened' is distinct from previous->>'opened' or
    equipment_trade.cents(b->>'opening')<>equipment_trade.cents(previous->>'opening') or
    equipment_trade.cents(b->>'advance')<>equipment_trade.cents(previous->>'advance') or
    (b->>'kind'='lien')<>(previous->>'kind'='lien')) then raise exception 'Keep the original date and amounts.'; end if;
  if (b ?| array['filing','filed','jurisdiction']) and not b ?& array['filing','filed','jurisdiction']
    then raise exception 'Record the filing number, jurisdiction and filing date together.'; end if;
  foreach n in array array['filed','opened','review','next','due'] loop
    perform equipment_finance.day(b->>n);
  end loop;
  if (b->>'opened')::date>current_date or (b->>'filed')::date>current_date or
    (b->>'due')::date<(b->>'opened')::date or (b->>'next')::date<(b->>'opened')::date or
    (b->>'review')::date<(b->>'filed')::date then raise exception 'Check the opening, filing and due dates.'; end if;
  return b;
end $$;

create function equipment_finance.manage(org uuid,op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f equipment_finance.files;
  old_event equipment_finance.events;
  key_id uuid:=(p->>'id')::uuid;
  unit uuid:=(p->>'equipment')::uuid;
  e public.equipment;
  entry jsonb;
  b jsonb;
  kind text;
  slot text;
  n bigint;
  d date;
  last_day date;
  end_day date;
  proof text:=p->>'version';
  reason text:=nullif(btrim(p->>'reason'),'');
  term text:=lower(btrim(coalesce(p->>'search','')));
begin
  if auth.uid() is null or not public.is_org_admin(auth.uid(),org) or not public.is_org_member(auth.uid(),org)
    then raise exception 'Active administrator required' using errcode='42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>24000 or length(reason)>350
    then raise exception 'Check the financing fields.'; end if;
  if op='list' then
    return coalesce((select jsonb_agg(equipment_finance.summary(a) order by a.updated_at desc,a.id)
      from equipment_finance.files a where a.organization_id=org and (unit is null or a.equipment_id=unit)),'[]');
  elsif op='units' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.name) from (
      select m.id,m.name,m.serial_number as serial from public.equipment m where m.organization_id=org
        and (unit is null or m.id=unit) and m.ownership_type='shop' and m.equipment_kind is not null
        and m.asset_classification is not null and m.service_released_at is null and nullif(btrim(m.serial_number),'') is not null
        and not exists(select from equipment_trade.files t where t.organization_id=org and t.equipment_id=m.id and t.stage in ('draft','sold','released'))
        and position(term in lower(concat_ws(' ',m.name,m.serial_number)))>0 order by m.name,m.id limit 60) x),'[]');
  elsif op='open' then
    select * into f from equipment_finance.files where organization_id=org and id=key_id;
    if not found then raise exception 'Financing record unavailable.'; end if;
    return equipment_finance.details(f);
  end if;
  if op<>'create' then
    select equipment_id into unit from equipment_finance.files where organization_id=org and id=key_id;
    if not found then raise exception 'Financing record unavailable.'; end if;
  end if;
  if unit is null or key_id is null then raise exception 'Choose a machine.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(unit::text,0));
  select * into e from public.equipment where id=unit and organization_id=org for update;
  if not found or e.service_released_at is not null or
    exists(select from service_passport.custody c where c.equipment_id=unit and c.scheduled_at is not null)
    then raise exception 'Check machine access and pending tag release.'; end if;
  if op='create' then
    if e.ownership_type is distinct from 'shop' or e.equipment_kind is null or e.asset_classification is null
      or nullif(btrim(e.serial_number),'') is null or exists(select from equipment_trade.files t
        where t.organization_id=org and t.equipment_id=unit and t.stage in ('draft','sold','released'))
      then raise exception 'Choose classified shop equipment with a serial number. Finish any pending acquisition first.'; end if;
    b:=equipment_finance.profile(p->'terms',null);
    insert into equipment_finance.files(id,organization_id,equipment_id,mode,stage,terms,balance)
      values(key_id,org,unit,'ledger','open',b,equipment_trade.cents(b->>'opening')) returning * into f;
    perform equipment_finance.audit(f,op,b);
    return equipment_finance.details(f);
  end if;
  select * into strict f from equipment_finance.files where organization_id=org and id=key_id for update;
  if f.revision is distinct from (p->>'revision')::int then raise exception 'Refresh before changing this record.'; end if;
  if f.mode='sale' or f.stage='void' or (f.stage='released' and op<>'replace')
    or (f.mode='intake' and op<>'terms') then raise exception 'Review the record stage and terms.'; end if;
  if op in ('void','replace','reverse','terms') and coalesce(length(reason),0)<3
    then raise exception 'Include the reason for this change.'; end if;
  if op in ('settle','release','payment','reverse','void') and p->>'confirmed' is distinct from 'yes'
    then raise exception 'Confirm the reviewed transaction.'; end if;
  perform equipment_finance.lock_docs(org,unit);
  kind:=f.terms->>'kind';
  if op='terms' and f.stage in ('open','quoted','paid') then
    b:=equipment_finance.profile(p->'terms',f.terms);
    if (b->>'lender' is distinct from f.terms->>'lender' and f.purchase_id is not null) or f.mode='ledger' and (b->>'lender',b->>'reference',b->>'debtor') is distinct from
       (f.terms->>'lender',f.terms->>'reference',f.terms->>'debtor') then
      raise exception 'Keep the original lender, debtor and agreement reference.'; end if;
    if (b->>'filing',b->>'filed',b->>'jurisdiction') is distinct from
       (f.terms->>'filing',f.terms->>'filed',f.terms->>'jurisdiction') then f.proofs:=f.proofs-'filing'; end if;
    if b->>'rental' is distinct from f.terms->>'rental' or b->>'scope' is distinct from f.terms->>'scope'
      or b->>'collateral' is distinct from f.terms->>'collateral' then f.proofs:=f.proofs-'permission'; end if;
    f.terms:=b; f.mode:='ledger';
    entry:=b||jsonb_build_object('reason',reason);
  elsif op='void' and f.purchase_id is null and f.revision=1 then
    f.stage:='void';entry:=jsonb_build_object('reason',reason);
  elsif op='attach' or op='replace' then
    slot:=p->>'slot';
    if slot is null or equipment_finance.category(slot) is null or
        (op='attach' and (slot not in ('contract','filing','permission') or f.proofs ? slot)) or
        (op='replace' and not f.proofs ? slot) or
        (slot='permission' and f.terms->>'rental' is distinct from 'permission') or
        (slot='filing' and not f.terms ? 'filing') then raise exception 'Choose a matching document purpose.'; end if;
    d:=case slot when 'quote' then (f.quote->>'day')::date when 'settlement' then (f.settlement->>'day')::date
        when 'release' then (f.clearance->>'day')::date else current_date end;
    end_day:=case slot when 'quote' then coalesce((f.settlement->>'day')::date,(f.quote->>'until')::date)
        when 'release' then current_date else d end;
    f:=equipment_finance.attach(f,slot,proof,d,end_day);
    entry:=jsonb_strip_nulls(jsonb_build_object('slot',slot,'version',proof,'reason',reason));
  elsif op='reverse' and f.stage='open' then
    select * into old_event from equipment_finance.events where file_id=f.id and organization_id=org
      and action in ('payment','reverse','quote') order by revision desc limit 1;
    if not found or old_event.action<>'payment' then raise exception 'Only the latest principal payment can be reversed.'; end if;
    f.balance:=f.balance+equipment_trade.cents(old_event.entry->>'principal');
    f.terms:=(f.terms-'next')||jsonb_strip_nulls(jsonb_build_object('next',old_event.entry->>'previousDue'));
    entry:=jsonb_build_object('reason',reason,'reference',old_event.entry->>'reference','principal',old_event.entry->>'principal');
  elsif op in ('quote','payment','settle','release') then
    entry:=equipment_trade.fields(p->'entry',case op
      when 'quote' then array['day','amount','until','reference','note']
      when 'payment' then array['day','principal','fees','reference','next','note']
      when 'settle' then array['day','amount','reference','note']
      else array['day','reference','note'] end);
    if not entry ?& array['day','reference'] then raise exception 'Add a date and reference.'; end if;
    d:=equipment_finance.day(entry->>'day');
    select max((x.entry->>'day')::date) into last_day from equipment_finance.events x
      where x.organization_id=org and x.file_id=key_id and x.action in ('payment','settle');
    if d>current_date or d<greatest((f.terms->>'opened')::date,last_day) then
      raise exception 'Use a date from opening or the latest payment through today.'; end if;
    if kind='lien' and op<>'release' then raise exception 'This lien has no shop loan.'; end if;
    if op='release' then
      if not (f.stage='paid' or (kind='lien' and f.stage='open')) then raise exception 'Record payoff before release.'; end if;
      f.clearance:=entry;
      f:=equipment_finance.attach(f,'release',proof,d,current_date);
      f.stage:='released';
      if not equipment_finance.cleared(f,current_date) then raise exception 'Review settlement and release documents.'; end if;
    elsif f.stage not in ('open','quoted') then raise exception 'This balance is already settled.';
    elsif op='quote' then
      end_day:=equipment_finance.day(entry->>'until');
      if end_day is null or end_day<current_date or not entry ? 'amount' then raise exception 'Record the payoff amount and a current good-through date.'; end if;
      if exists(select from equipment_finance.events x where x.organization_id=org and x.file_id=f.id
        and x.action='quote' and x.entry->>'version'=proof) then raise exception 'Choose a fresh payoff letter.'; end if;
      f:=equipment_finance.attach(f,'quote',proof,d,end_day);
      f.quote:=entry;f.stage:='quoted';
    elsif op='payment' then
      n:=equipment_trade.cents(entry->>'principal');
      perform equipment_trade.cents(entry->>'fees');
      if n=0 or n>=f.balance then raise exception 'Use a positive principal reduction below the balance. For final payment use the payoff letter.'; end if;
      if equipment_finance.day(entry->>'next')<=d then raise exception 'The next payment must follow this one.'; end if;
      if exists(select from equipment_finance.events x where x.organization_id=org and x.file_id=f.id and x.action='payment'
        and lower(x.entry->>'reference')=lower(btrim(p#>>'{entry,reference}'))) then raise exception 'Payment reference already used.'; end if;
      entry:=entry||jsonb_strip_nulls(jsonb_build_object('previousDue',f.terms->>'next'));
      f.terms:=(f.terms-'next')||jsonb_strip_nulls(jsonb_build_object('next',entry->>'next'));
      f.balance:=f.balance-n;
      f.stage:='open';f.quote:='{}';f.proofs:=f.proofs-'quote';
    else
      if f.stage<>'quoted' or d<(f.quote->>'day')::date or d>(f.quote->>'until')::date
        or not equipment_finance.usable(f,'quote',(f.quote->>'day')::date,d)
        then raise exception 'Obtain a verified payoff letter covering the payment date.'; end if;
      n:=equipment_trade.cents(entry->>'amount');
      if not entry ? 'amount' or n<>equipment_trade.cents(f.quote->>'amount')
        then raise exception 'Match the payment to the payoff letter.'; end if;
      if n<>f.balance and not entry ? 'note' then raise exception 'Explain the difference between principal and settlement.'; end if;
      f:=equipment_finance.attach(f,'settlement',proof,d,d);
      f.settlement:=entry;f.stage:='paid';f.balance:=0;
    end if;
    if op<>'payment' then entry:=entry||jsonb_build_object('version',proof); end if;
  else raise exception 'Action unavailable for this financing record.'; end if;
  update equipment_finance.files set revision=f.revision+1,stage=f.stage,mode=f.mode,terms=f.terms,
    balance=f.balance,quote=f.quote,settlement=f.settlement,clearance=f.clearance,proofs=f.proofs,updated_at=clock_timestamp()
    where id=key_id and organization_id=org returning * into f;
  perform equipment_finance.audit(f,op,entry);
  return equipment_finance.details(f);
end $$;

revoke all on all functions in schema equipment_finance from public,anon,authenticated;
grant execute on function equipment_finance.manage(uuid,text,jsonb) to authenticated;
create function public.equipment_financing(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select equipment_finance.manage(p_org,p_action,p_params)
$$;
revoke all on function public.equipment_financing(uuid,text,jsonb) from public,anon;
grant execute on function public.equipment_financing(uuid,text,jsonb) to authenticated;
