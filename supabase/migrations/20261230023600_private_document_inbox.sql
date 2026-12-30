-- Keep live references separate from reviewed bytes. A URL never creates a version.
alter table private_evidence.documents add column drive_id text
  check (drive_id ~ '^[a-zA-Z0-9_-]{10,200}$'), add column drive_folder text;
create index evidence_drive_ref on private_evidence.documents(organization_id,drive_id) where drive_id is not null;
create index evidence_content on private_evidence.versions(organization_id,sha256);

-- Only the explicitly selected inbox is enumerated. Disconnecting Workspace
-- removes the inventory, never the private versions already reviewed.
create table private_evidence.inboxes (
  organization_id uuid primary key references public.organizations on delete cascade,
  credential uuid not null references public.google_workspace_credentials(id) on delete cascade,
  connected timestamptz not null,
  approved_by uuid not null,
  folder text not null check (folder ~ '^[a-zA-Z0-9_-]{10,200}$'),
  name text not null,
  recursive boolean not null,
  automatic boolean not null,
  items jsonb not null default '[]',
  rules jsonb not null default '{}',
  pending jsonb not null default '[]',
  cursor_state jsonb,
  checked timestamptz,
  failed boolean not null default false,
  lease uuid,
  lease_until timestamptz,
  due timestamptz not null default now()
);
alter table private_evidence.inboxes enable row level security;
revoke all on private_evidence.inboxes from public,anon,authenticated;
create or replace function private_evidence.summary(d private_evidence.documents)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',d.id,'subject',d.subject,'subjectId',d.subject_id,'subjectName',d.subject_name,
    'kind',d.kind,'title',d.title,'purpose',d.purpose,'assignedTo',d.assigned_to,'assignedName',private_evidence.person(d.assigned_to),
    'neededBy',d.needed_by,'revision',d.revision,'flagged',d.flagged,'archived',d.archived_at is not null,
    'driveId',d.drive_id,'driveFolder',d.drive_folder,'driveHash',case when d.drive_id is not null then v.sha256 end,
    'version',coalesce(v.version,0),'decision',private_evidence.decision(v.id),'validFrom',v.valid_from,
    'expiresOn',v.expires_on,'reviewOn',v.review_on)
  from (values (1)) as base(n) left join lateral (
    select * from private_evidence.versions where document_id=d.id order by version desc limit 1
  ) v on true
$$;

-- Expose only candidates in this shop. Finished paperwork can only be chosen
-- explicitly by an owner and never participates in shared folder rules.
create function private_evidence.catalog(org uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('subject',kind,'subjectId',id,'name',label,
    'serial',serial,'lender',lender) order by label,id),'[]')
  from (
    select 'shop' kind,id,name label,null::text serial,null::text lender from public.organizations where id=org
    union all select 'equipment',id,name,serial_number,null from public.equipment where organization_id=org
    union all select 'customer',id,name,null,null from public.customers where organization_id=org
    union all select 'ticket',id,title||' · '||right(id::text,8),null,null from public.work_orders where organization_id=org
    union all select 'finance',f.id,private_evidence.label(org,'finance',f.id),e.serial_number,f.terms->>'lender'
      from equipment_finance.files f join public.equipment e on e.id=f.equipment_id and e.organization_id=org where f.organization_id=org
    union all select 'acquisition',id,private_evidence.label(org,'acquisition',id),intake->>'serial',null
      from equipment_trade.files where organization_id=org
    union all select 'rental',id,private_evidence.label(org,'rental',id),identity_at_start->>'serial',null
      from equipment_rental.files where organization_id=org
    union all select 'transport',id,private_evidence.label(org,'transport',id),manifest->>'serial',null
      from equipment_transport.trips where organization_id=org
  ) c where label is not null
$$;

create function private_evidence.intake(p_org uuid,p_action text,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  result jsonb;
  source private_evidence.inboxes;
  owner_access boolean;
  key_ text;
  dest jsonb;
begin
  if actor is null or not public.is_org_admin(actor,p_org) then
    raise exception 'Active shop administrator required' using errcode='42501';
  end if;
  select exists(select from public.organization_members where organization_id=p_org and user_id=actor
    and role='owner' and status='active') into owner_access;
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
  result:=private_evidence.manage(p_org,p_action,p_params);
  if p_action in ('create','upload') and p_params->>'driveId' is not null then
    update private_evidence.documents set drive_id=p_params->>'driveId',
      drive_folder=(select folder from private_evidence.inboxes i where i.organization_id=p_org
        and exists(select from jsonb_array_elements(i.items) file where file->>'id'=p_params->>'driveId'))
      where organization_id=p_org and id=(result->>'id')::uuid;
    result:=result||jsonb_build_object('driveId',p_params->>'driveId');
  end if;
  return result;
end $$;
revoke all on function private_evidence.catalog(uuid),private_evidence.intake(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private_evidence.intake(uuid,text,jsonb) to authenticated;
create or replace function public.private_evidence(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select private_evidence.intake(p_org,p_action,p_params)
$$;

-- The scheduler sends a short-lived single-use challenge. Inventory refreshes
-- never create evidence, approve a version, or follow a Drive shortcut.
create table private_evidence.scan_challenges (
  id uuid primary key default gen_random_uuid(),
  expires timestamptz not null default now()+interval '2 minutes'
);
alter table private_evidence.scan_challenges enable row level security;
revoke all on private_evidence.scan_challenges from public,anon,authenticated;

create function public.private_drive_worker(p_action text,p_org uuid,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  src private_evidence.inboxes;
  account record;
  actor uuid:=(p_params->>'actor')::uuid;
  finished boolean;
begin
  if p_action='due' then
    delete from private_evidence.scan_challenges where id=(p_params->>'challenge')::uuid and expires>now();
    if not found then raise exception 'Invalid scheduler challenge'; end if;
    return coalesce((select jsonb_agg(organization_id) from (
      select organization_id from private_evidence.inboxes where (automatic or cursor_state is not null)
        and due<=now() and coalesce(lease_until<now(),true) order by due limit 8
    ) q),'[]');
  end if;
  if p_action in ('authorize','connect') then
    select g.id,g.connected_at into account from public.google_workspace_credentials g
      join auth.users u on u.id=actor and u.email_confirmed_at is not null
        and lower(u.email)=lower(g.connected_email)
      where g.organization_id=p_org and public.is_org_admin(actor,p_org);
    if not found then raise exception 'Use the administrator who authorized Workspace'; end if;
    if p_action='authorize' then return to_jsonb(account.id); end if;
    if account.id is distinct from (p_params->>'credential')::uuid then raise exception 'Connection changed'; end if;
    delete from private_evidence.inboxes where organization_id=p_org;
    insert into private_evidence.inboxes(organization_id,credential,connected,approved_by,folder,name,recursive,automatic)
      values(p_org,account.id,account.connected_at,actor,p_params->>'folder',left(p_params->>'name',255),
        (p_params->>'recursive')::boolean,(p_params->>'automatic')::boolean);
    return 'true';
  end if;
  select * into src from private_evidence.inboxes where organization_id=p_org for update;
  if not found then return 'null'; end if;
  if p_action in ('commit','failure') then
    if src.lease is null or src.lease is distinct from (p_params->>'lease')::uuid then return 'false'; end if;
    finished:=p_action='commit' and not (p_params ? 'cursor');
    update private_evidence.inboxes set
      lease=null,lease_until=null,failed=p_action='failure',
      items=case when finished then pending||(p_params->'batch') else items end,
      pending=case when finished or p_action='failure' then '[]'::jsonb else pending||(p_params->'batch') end,
      checked=case when finished then clock_timestamp() else checked end,
      cursor_state=p_params->'cursor',
      due=case when finished or p_action='failure' then now()+interval '15 minutes' else now() end
      where organization_id=p_org;
    return 'true';
  end if;
  if not exists(select from public.google_workspace_credentials g join auth.users u
      on u.id=src.approved_by and lower(u.email)=lower(g.connected_email)
      where g.organization_id=p_org and g.id=src.credential and g.connected_at=src.connected
        and public.is_org_admin(src.approved_by,p_org)) then
    update private_evidence.inboxes set failed=true,automatic=false,cursor_state=null,pending='[]',items='[]',
      lease=null,lease_until=null where organization_id=p_org;
    return 'null';
  end if;
  if p_action='file' then
    return (select i||jsonb_build_object('folder',src.folder,'recursive',src.recursive)
      from jsonb_array_elements(src.items) i where i->>'id'=p_params->>'id' limit 1);
  end if;
  if p_action<>'claim' or src.lease_until>now() then return 'null'; end if;
  update private_evidence.inboxes set lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where organization_id=p_org returning * into src;
  return jsonb_build_object('lease',src.lease,'folder',src.folder,'recursive',src.recursive,'cursor',src.cursor_state);
end $$;
revoke all on function public.private_drive_worker(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.private_drive_worker(text,uuid,jsonb) to service_role;

-- Run with the scheduled job owner's privileges. pg_cron does not set a
-- portable job ID in the session. No client role can execute this helper.
create function private_evidence.schedule_scan() returns void language plpgsql security invoker set search_path='' as $$
declare host text; secret text; challenge uuid;
begin
  if session_user<>'postgres' or current_user<>'postgres' then raise exception 'Scheduler only'; end if;
  delete from private_evidence.scan_challenges where expires<=now();
  if not exists(select from private_evidence.inboxes where (automatic or cursor_state is not null) and due<=now()) then return; end if;
  select decrypted_secret into host from vault.decrypted_secrets where name='supabase_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name='service_role_key' limit 1;
  if secret is null or host is null or host !~ '^https://[a-z0-9-]+[.]supabase[.]co/?$' then
    raise warning 'Document sync needs the project URL and scheduler credential in Vault'; return;
  end if;
  insert into private_evidence.scan_challenges default values returning id into challenge;
  perform net.http_post(url:=rtrim(host,'/')||'/functions/v1/sync-private-drive',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret),
    body:=jsonb_build_object('challenge',challenge),timeout_milliseconds:=90000);
end $$;
revoke all on function private_evidence.schedule_scan() from public,anon,authenticated,service_role;
select cron.schedule('private-document-inbox','*/2 * * * *','select private_evidence.schedule_scan()');
