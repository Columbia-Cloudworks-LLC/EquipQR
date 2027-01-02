-- A custom title stays custom even if a later filename happens to match it.
alter table private_evidence.documents
  add column follow_drive_title boolean not null default false;

alter table private_evidence.events drop constraint events_action_check,
  add constraint events_action_check check (action in
    ('request','upload','verify','reject','revoke','assign','archive','flag','clear','link','withdraw','rename'));

-- Match titleFromFilename in private-evidence/intake.ts. Ignore empty stems.
create function private_evidence.drive_title(filename text) returns text
language sql immutable strict security invoker set search_path='' as $$
  select nullif(btrim(left(regexp_replace(
    replace(regexp_replace(filename, '[.][^.]+$', ''), '_', ' '),
    '^[[:space:]]+|[[:space:]]+$', '', 'g'), 120)), '')
$$;
revoke all on function private_evidence.drive_title(text) from public,anon,authenticated,service_role;

-- Older records have no title provenance. Opt in only an exact match to the
-- last complete inventory. A previous rename and a custom title look alike.
update private_evidence.documents d set follow_drive_title=true
from private_evidence.inboxes i
cross join lateral jsonb_to_recordset(i.items) f(id text, name text)
where i.checked is not null and d.organization_id=i.organization_id
  and d.drive_folder=i.folder and d.drive_id=f.id and d.archived_at is null
  and d.title=private_evidence.drive_title(f.name);

-- Only a published inventory can change titles. A rename invalidates stale
-- edits but never writes a version, changes a decision or reassigns a file.
create function private_evidence.sync_drive_titles() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update private_evidence.documents d
  set title=private_evidence.drive_title(f.name), revision=d.revision+1
  from jsonb_to_recordset(new.items) f(id text, name text)
  where d.organization_id=new.organization_id and d.drive_folder=new.folder
    and d.drive_id=f.id and d.follow_drive_title and d.archived_at is null
    and d.title<>private_evidence.drive_title(f.name);
  return new;
end $$;
revoke all on function private_evidence.sync_drive_titles() from public,anon,authenticated,service_role;
create trigger sync_drive_titles after update of checked on private_evidence.inboxes
  for each row when (new.checked is distinct from old.checked and new.checked is not null
    and not new.failed and new.cursor_state is null)
  execute function private_evidence.sync_drive_titles();

create or replace function private_evidence.summary(d private_evidence.documents)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',d.id,'subject',d.subject,'subjectId',d.subject_id,'subjectName',d.subject_name,
    'kind',d.kind,'title',d.title,'purpose',d.purpose,'assignedTo',d.assigned_to,'assignedName',private_evidence.person(d.assigned_to),
    'neededBy',d.needed_by,'revision',d.revision,'flagged',d.flagged,'archived',d.archived_at is not null,
    'followDriveTitle',d.follow_drive_title,'driveId',d.drive_id,'driveFolder',d.drive_folder,'driveHash',case when d.drive_id is not null then v.sha256 end,
    'version',coalesce(v.version,0),'decision',private_evidence.decision(v.id),'validFrom',v.valid_from,
    'expiresOn',v.expires_on,'reviewOn',v.review_on)
  from (values (1)) as base(n) left join lateral (
    select * from private_evidence.versions where document_id=d.id order by version desc limit 1
  ) v on true
$$;

-- Extend the existing authenticated entry point in place. Its grants, tenant
-- checks and public security-invoker wrapper remain unchanged.
CREATE OR REPLACE FUNCTION "private_evidence"."manage"("p_org" "uuid", "p_action" "text", "p_params" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  actor uuid:=auth.uid();
  owner_access boolean;
  source private_evidence.inboxes;
  drive_name text;
  key_ text;
  dest jsonb;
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

  if p_action='catalog' then
    return jsonb_build_object('records',private_evidence.catalog(p_org),
      'hashes',coalesce((select jsonb_agg(distinct v.sha256) from private_evidence.versions v
        join private_evidence.documents d on d.organization_id=p_org and d.id=v.document_id
        where v.organization_id=p_org and (owner_access or d.subject<>'paper')),'[]'));
  elsif p_action='inbox' then
    select * into source from private_evidence.inboxes where organization_id=p_org;
    if not found then return '{}'::jsonb; end if;
    return jsonb_build_object('folder',source.folder,'name',source.name,'automatic',source.automatic,
      'recursive',source.recursive,'items',source.items,'checked',source.checked,'failed',source.failed,
      'scanning',source.cursor_state is not null or coalesce(source.lease_until>now(),false),'rules',source.rules);
  elsif p_action='forget_folder' then
    delete from private_evidence.inboxes where organization_id=p_org and (approved_by=actor or owner_access);
    if not found then raise exception 'Only the owner or account that connected this folder can remove it'; end if;
    return 'true';
  elsif p_action='remember_folder' then
    key_:=p_params->>'parent';
    dest:=jsonb_build_object('subject',p_params->>'subject','subjectId',p_params->>'subjectId');
    if key_ is null or not exists(select from jsonb_array_elements(private_evidence.catalog(p_org)) rec where rec @> dest)
      then raise exception 'Invalid folder destination'; end if;
    update private_evidence.inboxes set rules=jsonb_set(rules,array[key_],dest)
      where organization_id=p_org and folder=p_params->>'folder'
      and exists(select from jsonb_array_elements(items) i where i->>'parent'=key_);
    if not found then raise exception 'Unknown folder'; end if;
    return 'true';
  elsif p_action='clear_rules' then
    update private_evidence.inboxes set rules='{}' where organization_id=p_org;
    return 'true';
  end if;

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
      if p_action='rename' then
        if doc.drive_id is null or doc.drive_folder is null then raise exception 'Choose a folder document'; end if;
        doc.follow_drive_title:=coalesce((p_params->>'followDriveTitle')::boolean,false);
        if doc.follow_drive_title then
          select private_evidence.drive_title(f.name) into doc.title
          from private_evidence.inboxes i
          cross join lateral jsonb_to_recordset(i.items) f(id text, name text)
          where i.organization_id=p_org and i.folder=doc.drive_folder and f.id=doc.drive_id
            and i.checked is not null and not i.failed;
        else
          doc.title:=btrim(p_params->>'title');
        end if;
        if doc.title is null or doc.title !~ '[^[:space:]]' or length(doc.title)>120 then
          raise exception 'Choose a valid title or check the Drive file';
        end if;
        event_note:=case when doc.follow_drive_title then 'Following Drive filename' else 'Custom title' end || ' · ' || doc.title;
      elsif p_action='assign' then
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
      title=doc.title,follow_drive_title=doc.follow_drive_title,
      archived_at=doc.archived_at,flagged=doc.flagged where id=doc.id and organization_id=p_org returning * into doc;
  end if;
  if p_action in ('create','upload') and p_params->>'driveId' is not null then
    select i.folder,private_evidence.drive_title(f.name) into doc.drive_folder,drive_name
    from private_evidence.inboxes i
    cross join lateral jsonb_to_recordset(i.items) f(id text, name text)
    where i.organization_id=p_org and f.id=p_params->>'driveId';
    -- A new version must not undo an earlier title choice. Older clients
    -- only send the title, so infer the default from the folder in that case.
    if p_action='create' then
      doc.follow_drive_title:=drive_name is not null and
        coalesce((p_params->>'followDriveTitle')::boolean,doc.title=drive_name);
    end if;
    update private_evidence.documents set drive_id=p_params->>'driveId',
      drive_folder=doc.drive_folder,follow_drive_title=doc.follow_drive_title,
      title=case when doc.follow_drive_title then coalesce(drive_name,doc.title) else doc.title end
      where organization_id=p_org and id=doc.id returning * into doc;
  end if;
  insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
    values(p_org,doc.id,version_key,event_kind,actor,event_note);
  return private_evidence.details(doc);
end $_$;
