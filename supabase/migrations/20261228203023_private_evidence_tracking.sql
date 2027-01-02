-- Documents belong to the shop. Actual files are accessible only through the
-- authenticated file handler, never via a share link or user storage policy.
create schema private_evidence;
revoke all on schema private_evidence from public, anon, authenticated;
grant usage on schema private_evidence to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('private-evidence','private-evidence',false,10485760,array['application/pdf','image/jpeg','image/png']);
create policy evidence_no_client_storage on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id <> 'private-evidence') with check (bucket_id <> 'private-evidence');

create table private_evidence.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  subject text not null check (subject in ('shop','customer','equipment','ticket','paper')),
  subject_id uuid not null,
  subject_name text not null,
  kind text not null check (kind in ('ownership','lien','payoff','liability','property','resale','exemption',
    'agriculture','timber','warranty','repair_approval','purchase_order','rental','inspection','training','other')),
  title text not null check (length(title) between 1 and 120),
  purpose text check (length(purpose)<=600),
  assigned_to uuid not null,
  needed_by date,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null,
  revision integer not null default 1,
  archived_at timestamptz,
  flagged boolean not null default false,
  unique (organization_id,id)
);
create index evidence_by_subject on private_evidence.documents(organization_id,subject,subject_id);

create table private_evidence.versions (
  id uuid primary key,
  organization_id uuid not null,
  document_id uuid not null,
  version integer not null,
  content_type text not null check(content_type in ('application/pdf','image/jpeg','image/png')),
  bytes integer not null check(bytes between 1 and 10485760),
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  valid_from date,
  expires_on date,
  review_on date,
  terms text check(length(terms)<=600),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null,
  check (expires_on>=valid_from),
  foreign key (organization_id,document_id) references private_evidence.documents(organization_id,id) on delete cascade,
  unique (document_id,version),
  unique (organization_id,document_id,id)
);
-- Record every decision and assignment. The original file and its terms never change.
create table private_evidence.events (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  document_id uuid not null,
  version_id uuid,
  action text not null check(action in ('request','upload','verify','reject','revoke','assign','archive','flag','clear','link','withdraw')),
  actor uuid not null,
  occurred_at timestamptz not null default clock_timestamp(),
  note text check(length(note)<=1000),
  foreign key (organization_id,document_id) references private_evidence.documents(organization_id,id) on delete cascade,
  foreign key (organization_id,document_id,version_id)
    references private_evidence.versions(organization_id,document_id,id) on delete cascade
);
create index evidence_events on private_evidence.events(organization_id,document_id,version_id,id desc);

-- Pin the exact reviewed version, subject and use date, even after renewal.
create table private_evidence.uses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  document_id uuid not null,
  version_id uuid not null,
  target text not null check(target in ('ticket','paper','equipment')),
  target_id uuid not null,
  target_name text not null,
  used_on date not null,
  reason text not null check(length(reason) between 3 and 500),
  linked_by uuid not null,
  linked_at timestamptz not null default clock_timestamp(),
  withdrawn_at timestamptz,
  withdrawn_by uuid,
  withdrawal_reason text check (length(withdrawal_reason) between 3 and 500),
  check (num_nonnulls(withdrawn_at,withdrawn_by,withdrawal_reason) in (0,3)),
  foreign key (organization_id,document_id,version_id)
    references private_evidence.versions(organization_id,document_id,id) on delete cascade
);
create unique index evidence_active_use on private_evidence.uses(organization_id,document_id,version_id,target,target_id)
  where withdrawn_at is null;
create index evidence_usage_history on private_evidence.uses(organization_id,document_id,version_id);
create index evidence_usage_target on private_evidence.uses(organization_id,target,target_id);
alter table private_evidence.documents enable row level security;
alter table private_evidence.versions enable row level security;
alter table private_evidence.events enable row level security;
alter table private_evidence.uses enable row level security;
revoke all on all tables in schema private_evidence from public,anon,authenticated;

-- A deliberately separate, non-sensitive notice for field staff. No document
-- identifier, reason, dates, account details or file name cross this boundary.
create table public.evidence_notices (
  organization_id uuid not null references public.organizations on delete cascade,
  subject text not null check(subject in ('equipment','ticket')),
  subject_id uuid not null,
  primary key(organization_id,subject,subject_id)
);
alter table public.evidence_notices enable row level security;
revoke all on public.evidence_notices from public,anon,authenticated;
grant select on public.evidence_notices to authenticated;
create policy evidence_notices_for_visible_records on public.evidence_notices for select to authenticated using (
  (subject='equipment' and exists(select from public.equipment e where e.organization_id=evidence_notices.organization_id
    and e.id=evidence_notices.subject_id)) or
  (subject='ticket' and exists(select from public.work_orders w where w.organization_id=evidence_notices.organization_id
    and w.id=evidence_notices.subject_id))
);

create function private_evidence.label(org uuid, subject text, item uuid)
returns text language sql stable set search_path='' as $$
  select case subject
    when 'shop' then (select name from public.organizations where id=org and id=item)
    when 'equipment' then (select concat_ws(' · ',name,serial_number) from public.equipment where organization_id=org and id=item)
    when 'customer' then (select name from public.customers where organization_id=org and id=item)
    when 'ticket' then (select title from public.work_orders where organization_id=org and id=item)
    when 'paper' then (select coalesce(nullif(btrim(paper->>'reference'),''),'Paper '||right(id::text,8))
      from repair_desk.slips where organization_id=org and id=item)
  end
$$;

-- Resolve the current machine and customer on the server. A caller cannot
-- attach another customer's certificate just by guessing its document id.
create function private_evidence.related(org uuid, target text, item uuid)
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
$$;

create function private_evidence.person(actor uuid)
returns text language sql stable set search_path='' as $$
  select coalesce((select nullif(p.name,'') from public.profiles p where p.id=actor),'Former member')
$$;

create function private_evidence.decision(v uuid)
returns text language sql stable set search_path='' as $$
  select action from private_evidence.events where version_id=v and action in ('verify','reject','revoke') order by id desc limit 1
$$;
create index evidence_decision on private_evidence.events(version_id,id desc) where action in ('verify','reject','revoke');

create function private_evidence.summary(d private_evidence.documents)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',d.id,'subject',d.subject,'subjectId',d.subject_id,'subjectName',d.subject_name,
    'kind',d.kind,'title',d.title,'purpose',d.purpose,'assignedTo',d.assigned_to,'assignedName',private_evidence.person(d.assigned_to),
    'neededBy',d.needed_by,'revision',d.revision,'flagged',d.flagged,'archived',d.archived_at is not null,
    'version',coalesce(v.version,0),'decision',private_evidence.decision(v.id),'validFrom',v.valid_from,
    'expiresOn',v.expires_on,'reviewOn',v.review_on)
  from (values (1)) as base(n) left join lateral (
    select * from private_evidence.versions where document_id=d.id order by version desc limit 1
  ) v on true
$$;

create function private_evidence.details(d private_evidence.documents)
returns jsonb language sql stable set search_path='' as $$
  select private_evidence.summary(d) || jsonb_build_object(
    'versions',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'version',v.version,'bytes',v.bytes,
      'contentType',v.content_type,'sha256',v.sha256,'validFrom',v.valid_from,'expiresOn',v.expires_on,'reviewOn',v.review_on,
      'terms',v.terms,'uploadedBy',private_evidence.person(v.created_by),'uploadedAt',v.created_at,
      'decision',private_evidence.decision(v.id)) order by v.version desc)
      from private_evidence.versions v where v.document_id=d.id and v.organization_id=d.organization_id),'[]'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('action',e.action,'note',e.note,'version',v.version,
      'actor',private_evidence.person(e.actor),'at',e.occurred_at) order by e.id desc)
      from private_evidence.events e left join private_evidence.versions v on v.id=e.version_id
      where e.document_id=d.id and e.organization_id=d.organization_id
        and (e.action not in ('link','withdraw') or e.note<>'Finished paperwork' or exists(
          select from public.organization_members m where m.organization_id=d.organization_id
            and m.user_id=auth.uid() and m.status='active' and m.role='owner'))),'[]'),
    'uses',coalesce((select jsonb_agg(jsonb_build_object('target',u.target,'id',u.target_id,'name',u.target_name,
      'useId',u.id,'withdrawnAt',u.withdrawn_at,'withdrawalReason',u.withdrawal_reason,
      'withdrawnBy',case when u.withdrawn_by is not null then private_evidence.person(u.withdrawn_by) end,
      'usedOn',u.used_on,'reason',u.reason,'version',v.version,'actor',private_evidence.person(u.linked_by),
      'at',u.linked_at,'revoked',private_evidence.decision(v.id)='revoke') order by u.linked_at desc)
      from private_evidence.uses u join private_evidence.versions v on v.id=u.version_id
      where u.document_id=d.id and u.organization_id=d.organization_id
        and (u.target<>'paper' or exists(select from public.organization_members m where m.organization_id=d.organization_id
          and m.user_id=auth.uid() and m.status='active' and m.role='owner'))),'[]'))
$$;

create function private_evidence.manage(p_org uuid,p_action text,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  owner_access boolean;
  who uuid:=nullif(p_params->>'assignedTo','')::uuid;
  target_kind text:=nullif(p_params->>'subject','');
  record_key uuid:=nullif(p_params->>'subjectId','')::uuid;
  target_label text;
  doc private_evidence.documents;
  ver private_evidence.versions;
  withdrawn private_evidence.uses;
  note text:=nullif(btrim(p_params->>'note'),'');
  search text:=left(btrim(coalesce(p_params->>'search','')),100);
  next_no integer;
  used date;
  object_path text;
  blob storage.objects;
  event_note text;
  event_kind text:=p_action;
  version_key uuid:=nullif(p_params->>'versionId','')::uuid;
begin
  if actor is null or not public.is_org_admin(actor,p_org) then
    raise exception 'Active shop administrator required' using errcode='42501';
  end if;
  select exists(select from public.organization_members where organization_id=p_org and user_id=actor
    and role='owner' and status='active') into owner_access;
  if target_kind='paper' and not owner_access then raise exception 'Owner required' using errcode='42501'; end if;

  if p_action='subjects' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id) from (
      select * from (
        select c.id,c.name from public.customers c where target_kind='customer' and c.organization_id=p_org
        union all select e.id,concat_ws(' · ',e.name,e.serial_number) from public.equipment e
          where target_kind='equipment' and e.organization_id=p_org
        union all select w.id,w.title||' · '||right(w.id::text,8) from public.work_orders w
          where target_kind='ticket' and w.organization_id=p_org
        union all select s.id,coalesce(nullif(btrim(s.paper->>'reference'),''),'Paper '||right(s.id::text,8))
          from repair_desk.slips s where target_kind='paper' and s.organization_id=p_org and owner_access
      ) choices where position(lower(search) in lower(name))>0 order by name,id limit 40
    ) matches),'[]');
  end if;
  if target_kind='shop' then record_key:=p_org; end if;
  if target_kind is not null then
    target_label:=private_evidence.label(p_org,target_kind,record_key);
    if target_label is null then raise exception 'Record unavailable'; end if;
  end if;
  -- Parent screens only need counts and warnings. Do not send titles,
  -- reasons, assignments or names outside the private register.
  if p_action='overview' then
    if target_label is null then raise exception 'Choose a record'; end if;
    return (with related as materialized (
        select * from private_evidence.related(p_org,target_kind,record_key)
      ), linked as (
        select u.document_id,bool_or(private_evidence.decision(u.version_id)='revoke') revoked
        from private_evidence.uses u where u.organization_id=p_org and u.target=target_kind and u.target_id=record_key and u.withdrawn_at is null
        group by u.document_id
      )
      select coalesce(jsonb_agg(jsonb_build_object('archived',d.archived_at is not null,'neededBy',d.needed_by,
        'version',coalesce(v.version,0),'decision',private_evidence.decision(v.id),
        'validFrom',v.valid_from,'expiresOn',v.expires_on,'reviewOn',v.review_on,
        'linked',l.document_id is not null,'revoked',coalesce(l.revoked,false))),'[]')
      from private_evidence.documents d left join linked l on d.id=l.document_id
      left join lateral (select * from private_evidence.versions where document_id=d.id order by version desc limit 1) v on true
      where d.organization_id=p_org and (owner_access or d.subject<>'paper') and
        (l.document_id is not null or (d.archived_at is null and exists (
           select from related r where r.kind=d.subject and r.entity=d.subject_id))));
  end if;
  if p_action='list' then
    return jsonb_build_object('context',target_label,'owner',owner_access,
      'reviewers',coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',private_evidence.person(m.user_id),'owner',m.role='owner')
        order by private_evidence.person(m.user_id),m.user_id)
        from public.organization_members m where m.organization_id=p_org and m.status='active' and m.role in ('admin','owner')),'[]'),
      'documents',coalesce((with related as materialized (
          select * from private_evidence.related(p_org,target_kind,record_key)
        ) select jsonb_agg(private_evidence.summary(d)||jsonb_build_object('linked',coalesce(refs.rows,'[]'))
          order by d.created_at desc,d.id) from private_evidence.documents d left join lateral (
            select jsonb_agg(jsonb_build_object('version',v.version,'usedOn',u.used_on,
              'revoked',private_evidence.decision(v.id)='revoke') order by v.version desc) as rows
            from private_evidence.uses u join private_evidence.versions v on v.id=u.version_id
            where u.document_id=d.id and u.organization_id=p_org and u.target=target_kind and u.target_id=record_key and u.withdrawn_at is null
          ) refs on true
          where d.organization_id=p_org and (owner_access or d.subject<>'paper') and
            (target_kind is null or refs.rows is not null or exists (
              select from related r where r.kind=d.subject and r.entity=d.subject_id))),'[]'));
  end if;
  if p_action in ('create','assign') then
    who:=coalesce(who,actor);
    if not public.is_org_admin(who,p_org) then raise exception 'Choose an active reviewer'; end if;
  end if;
  if p_action='create' then
    if target_label is null then raise exception 'Choose a record'; end if;
    if target_kind='paper' and not exists(select from public.organization_members where organization_id=p_org
      and user_id=who and status='active' and role='owner') then raise exception 'Choose an active owner'; end if;
    insert into private_evidence.documents(organization_id,subject,subject_id,subject_name,kind,title,
      purpose,assigned_to,needed_by,created_by)
    values(p_org,target_kind,record_key,target_label,p_params->>'kind',btrim(p_params->>'title'),
      nullif(btrim(p_params->>'purpose'),''),who,nullif(p_params->>'neededBy','')::date,actor) returning * into doc;
    event_kind:='request';
    event_note:=concat_ws(' · ',private_evidence.person(who),doc.needed_by::text);
    version_key:=null;
  else
    select * into doc from private_evidence.documents d where d.organization_id=p_org and d.id=(p_params->>'id')::uuid
      and (owner_access or d.subject<>'paper') for update;
    if not found then raise exception 'Document unavailable'; end if;
    if p_action='details' then return private_evidence.details(doc); end if;
    if p_action='download' then
      select * into ver from private_evidence.versions v where v.organization_id=p_org and v.document_id=doc.id and v.id=version_key;
      if not found then raise exception 'Version unavailable'; end if;
      return jsonb_build_object('path',concat_ws('/',p_org,doc.id,ver.created_by,ver.id,ver.sha256),'contentType',ver.content_type,
        'sha256',ver.sha256,'bytes',ver.bytes);
    end if;
    if (p_params->>'revision')::integer is distinct from doc.revision then raise exception 'Reload the current document'; end if;
    if doc.archived_at is not null and p_action not in ('revoke','withdraw') then raise exception 'Document archived'; end if;
    if p_action in ('verify','reject','revoke','archive','flag','clear','link','withdraw') and coalesce(length(note),0)<3 then
      raise exception 'Record the reason for this action';
    end if;
    event_note:=note;
    if p_action in ('check_upload','upload') then
      if (p_params->>'validFrom')::date>(p_params->>'expiresOn')::date then raise exception 'Invalid date range'; end if;
      if p_action='check_upload' then return 'true'::jsonb; end if;
      -- Only the file handler can create these objects. Verify the organization,
      -- uploader, document, actual bytes and digest before registering a file.
      if version_key is null or coalesce(p_params->>'digest','') !~ '^[a-f0-9]{64}$' then raise exception 'Invalid upload'; end if;
      object_path:=concat_ws('/',p_org,doc.id,actor,version_key,p_params->>'digest');
      select * into blob from storage.objects o where o.bucket_id='private-evidence' and o.name=object_path;
      if not found then raise exception 'Upload unavailable'; end if;
      perform from public.organizations where id=p_org for update;
      if public.get_organization_storage_mb(p_org)>5120 then raise exception 'Organization storage full'; end if;
      select coalesce(max(version),0)+1 into next_no from private_evidence.versions where document_id=doc.id;
      insert into private_evidence.versions(id,organization_id,document_id,version,content_type,bytes,sha256,
        valid_from,expires_on,review_on,terms,created_by)
      values(version_key,p_org,doc.id,next_no,blob.metadata->>'mimetype',(blob.metadata->>'size')::integer,p_params->>'digest',
        (p_params->>'validFrom')::date,(p_params->>'expiresOn')::date,(p_params->>'reviewOn')::date,
        nullif(btrim(p_params->>'terms'),''),actor);
    elsif p_action='withdraw' then
      -- Correct just this use. Retain the original actor, date and reason.
      update private_evidence.uses u set withdrawn_at=clock_timestamp(),withdrawn_by=actor,withdrawal_reason=note
        where u.organization_id=p_org and u.document_id=doc.id and u.id=(p_params->>'useId')::uuid
          and u.withdrawn_at is null and (owner_access or u.target<>'paper') returning * into withdrawn;
      if not found then raise exception 'Link unavailable'; end if;
      version_key:=withdrawn.version_id;
      event_note:=case when withdrawn.target='paper' then 'Finished paperwork' else withdrawn.target_name end;
    elsif p_action in ('verify','reject','revoke','link') then
      select * into ver from private_evidence.versions v where v.id=version_key and v.organization_id=p_org and v.document_id=doc.id;
      if not found then raise exception 'Version unavailable'; end if;
      if p_action in ('verify','reject') then
        if private_evidence.decision(ver.id) is not null or exists(select from private_evidence.versions v
            where v.document_id=doc.id and v.version>ver.version) then raise exception 'Review the current upload'; end if;
      elsif private_evidence.decision(ver.id) is distinct from 'verify' then
        raise exception 'Only a verified version can be used';
      end if;
      if p_action='link' then
        used:=(p_params->>'usedOn')::date;
        if target_kind not in ('ticket','paper','equipment') or target_label is null or used is null
          or used<ver.valid_from or used>ver.expires_on or (ver.review_on is not null and used>=ver.review_on)
          or (doc.subject<>'shop' and not exists (select from private_evidence.related(p_org,target_kind,record_key) r
            where r.kind=doc.subject and r.entity=doc.subject_id)) then
          raise exception 'Check the covered record and dates';
        end if;
        insert into private_evidence.uses(organization_id,document_id,version_id,target,target_id,target_name,used_on,reason,linked_by)
          values(p_org,doc.id,ver.id,target_kind,record_key,target_label,used,note,actor);
        event_note:=case when target_kind='paper' then 'Finished paperwork' else target_label end;
      end if;
    else
      version_key:=null;
      if p_action='assign' then
        if doc.subject='paper' and not exists(select from public.organization_members where organization_id=p_org
          and user_id=who and status='active' and role='owner') then raise exception 'Choose an active owner'; end if;
        doc.assigned_to:=who;
        doc.needed_by:=(p_params->>'neededBy')::date;
        event_note:=concat_ws(' · ',private_evidence.person(who),doc.needed_by::text);
      elsif p_action='archive' then
        if doc.flagged then raise exception 'Clear the team notice first'; end if;
        doc.archived_at:=clock_timestamp();
      elsif p_action in ('flag','clear') then
        if doc.subject not in ('equipment','ticket') or doc.flagged=(p_action='flag') then raise exception 'Notice unavailable'; end if;
        perform pg_advisory_xact_lock(hashtextextended(doc.subject_id::text,1));
        doc.flagged:=p_action='flag';
        if doc.flagged then
          insert into public.evidence_notices values(p_org,doc.subject,doc.subject_id) on conflict do nothing;
        elsif not exists(select from private_evidence.documents d where d.organization_id=p_org and d.subject=doc.subject
             and d.subject_id=doc.subject_id and d.id<>doc.id and d.flagged) then
          delete from public.evidence_notices n where n.organization_id=p_org and n.subject=doc.subject and n.subject_id=doc.subject_id;
        end if;
      else raise exception 'Unknown document action';
      end if;
    end if;
    update private_evidence.documents set revision=revision+1,assigned_to=doc.assigned_to,needed_by=doc.needed_by,
      archived_at=doc.archived_at,flagged=doc.flagged where id=doc.id and organization_id=p_org returning * into doc;
  end if;
  insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
    values(p_org,doc.id,version_key,event_kind,actor,event_note);
  return private_evidence.details(doc);
end $$;
revoke all on all functions in schema private_evidence from public,anon,authenticated;
grant execute on function private_evidence.manage(uuid,text,jsonb) to authenticated;

create function public.private_evidence(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select private_evidence.manage(p_org,p_action,p_params)
$$;
revoke all on function public.private_evidence(uuid,text,jsonb) from public,anon;
grant execute on function public.private_evidence(uuid,text,jsonb) to authenticated;

create or replace function public.get_organization_storage_mb(org_id uuid)
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare
  total_bytes bigint;
begin
  select coalesce(sum(i.file_size),0) into total_bytes
    from public.equipment_note_images i join public.equipment_notes n on n.id=i.equipment_note_id
    join public.equipment e on e.id=n.equipment_id where e.organization_id=org_id;
  select total_bytes+coalesce(sum(i.file_size),0) into total_bytes
    from public.work_order_images i join public.work_orders w on w.id=i.work_order_id where w.organization_id=org_id;
  select total_bytes+coalesce(sum(i.file_size),0) into total_bytes
    from public.inventory_item_images i where i.organization_id=org_id;
  select total_bytes+coalesce(sum((o.metadata->>'size')::bigint),0) into total_bytes
    from storage.objects o where o.bucket_id in ('equipment-manuals','private-evidence') and split_part(o.name,'/',1)=org_id::text;
  return round(total_bytes / 1048576.0);
end;
$$;

comment on function public.get_organization_storage_mb(uuid) is
  'Organization storage in MB including images, manuals and private document versions.';
