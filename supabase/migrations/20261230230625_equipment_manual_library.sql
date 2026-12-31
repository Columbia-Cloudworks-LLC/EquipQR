-- One shop-owned file can serve any number of the shop's equipment records.
-- Only the admin RPC exposes library metadata, assignments or Drive inventory.
create schema manual_library;
revoke all on schema manual_library from public, anon;
grant usage on schema manual_library to authenticated;

create table manual_library.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 160),
  category text not null check (category in ('manual','schematic','warranty','other')),
  drive_id text check (drive_id ~ '^[a-zA-Z0-9_-]{10,200}$'),
  current_version integer not null default 0,
  revision integer not null default 1,
  models jsonb not null default '[]',
  automatic boolean not null default false,
  unique (organization_id, drive_id),
  unique (organization_id, id),
  check (drive_id is not null or current_version > 0)
);
create table manual_library.versions (
  organization_id uuid not null,
  manual_id uuid not null,
  version integer not null check(version>0),
  path text not null unique,
  bytes bigint not null,
  sha256 text check(sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  primary key (manual_id, version),
  foreign key(organization_id,manual_id) references manual_library.documents(organization_id,id) on delete cascade
);
create index manual_content on manual_library.versions(organization_id,sha256);
create table manual_library.assignments (
  organization_id uuid not null,
  manual_id uuid not null,
  equipment_id uuid not null references public.equipment on delete cascade,
  excluded boolean not null default false,
  primary key (manual_id,equipment_id),
  foreign key(organization_id,manual_id) references manual_library.documents(organization_id,id) on delete cascade
);
create index machine_manuals on manual_library.assignments(equipment_id,organization_id);

-- Separate folder, consent, lease and snapshots. Never file private evidence as a manual.
create table manual_library.inboxes (like private_evidence.inboxes including all);
alter table manual_library.inboxes
  add foreign key (organization_id) references public.organizations on delete cascade,
  add foreign key (credential) references public.google_workspace_credentials on delete cascade;
alter table manual_library.documents enable row level security;
alter table manual_library.versions enable row level security;
alter table manual_library.assignments enable row level security;
alter table manual_library.inboxes enable row level security;
revoke all on all tables in schema manual_library from public,anon,authenticated;

-- Register existing bytes without copying them or changing quota. Never infer
-- equivalence from an old filename. Historic uploads have no content digest.
-- A tab opened before rollout can still finish an upload after the backfill.
-- Check the requested machine on read and the whole shop on admin catalog load.
create function manual_library.register_legacy(shop uuid, machine uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare f record; mid uuid;
begin
  for f in select e.organization_id org,e.id equipment,o.name,o.created_at,
      coalesce((o.metadata->>'size')::bigint,0) bytes,
      regexp_match(split_part(o.name,'/',3),'^[0-9a-f-]{36}--(manual|schematic|warranty|other)--([^/]+[.]pdf)$') parts
    from storage.objects o join public.equipment e on e.id::text=split_part(o.name,'/',2)
      and e.organization_id::text=split_part(o.name,'/',1)
    where o.bucket_id='equipment-manuals'
      and o.name like coalesce(shop::text||'/','')||coalesce(machine::text||'/','')||'%'
      and (shop is null or e.organization_id=shop) and (machine is null or e.id=machine)
      and not exists (select from manual_library.versions v where v.path=o.name)
      and not exists (select from public.pending_file_removals r where r.bucket=o.bucket_id and r.path=o.name)
  loop
    if f.parts is null then continue; end if;
    -- Recheck after waiting for another reader or a concurrent library deletion.
    perform pg_advisory_xact_lock(hashtextextended('manuals/'||f.org,0));
    if exists (select from manual_library.versions v where v.path=f.name)
       or exists (select from public.pending_file_removals r where r.bucket='equipment-manuals' and r.path=f.name)
       or not exists (select from storage.objects o where o.bucket_id='equipment-manuals' and o.name=f.name)
    then continue; end if;
    insert into manual_library.documents(organization_id,title,category,current_version)
      values(f.org,f.parts[2],f.parts[1],1) returning id into mid;
    insert into manual_library.versions(organization_id,manual_id,version,path,bytes,created_at)
      values(f.org,mid,1,f.name,f.bytes,coalesce(f.created_at,now()));
    insert into manual_library.assignments(organization_id,manual_id,equipment_id) values(f.org,mid,f.equipment);
  end loop;
end $$;

select manual_library.register_legacy(null,null);

-- Registered legacy objects no longer belong to their original machine.
do $$
declare original text:=pg_get_functiondef('public.delete_equipment_atomic(uuid,uuid)'::regprocedure);
  patched text;
begin
  patched:=replace(original,'o.bucket_id=''equipment-manuals'' and o.name like',
    'o.bucket_id=''equipment-manuals'' and not exists (select from manual_library.versions v where v.path=o.name) and o.name like');
  if patched=original then raise exception 'Unrecognized equipment cleanup'; end if;
  execute patched;
end $$;

create function manual_library.crew(e public.equipment) returns boolean
language sql stable security invoker set search_path='' as $$
  select e.service_released_at is null and exists(
    select from public.team_members t join public.organization_members m on m.user_id=t.user_id
    join public.teams team on team.id=t.team_id and team.organization_id=m.organization_id
    where m.organization_id=e.organization_id and m.status='active' and t.user_id=auth.uid()
      and t.team_id=e.team_id and t.role in ('owner','manager','technician'))
$$;

-- An explicit choice always wins over a compatibility rule. Evaluate automatic
-- matches at read time so imports, edits and new machines need no background job.
create function manual_library.assigned(d manual_library.documents,e public.equipment) returns boolean
language sql stable security invoker set search_path='' as $$
  select d.organization_id=e.organization_id and coalesce(
    (select not a.excluded from manual_library.assignments a where a.manual_id=d.id
      and a.equipment_id=e.id and a.organization_id=d.organization_id),
    d.automatic and e.service_released_at is null and exists (
      select from jsonb_to_recordset(d.models) m(make text,model text)
      where lower(btrim(e.manufacturer))=lower(btrim(m.make)) and lower(btrim(e.model))=lower(btrim(m.model))))
$$;

create function manual_library.manual_file_access(object_name text,removing boolean)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v manual_library.versions; org uuid;
begin
  if auth.uid() is null or split_part(object_name,'/',1) !~ '^[0-9a-f-]{36}$' then return false; end if;
  org:=split_part(object_name,'/',1)::uuid;
  select * into v from manual_library.versions where path=object_name and organization_id=org;
  if found then
    if removing then return false; end if;
    return public.is_org_admin(auth.uid(),org) or exists(
      select from manual_library.documents d join public.equipment e on e.organization_id=d.organization_id
      where d.id=v.manual_id and d.organization_id=org and d.current_version=v.version
        and manual_library.crew(e) and manual_library.assigned(d,e));
  end if;
  -- Only admins see uncommitted uploads. Preserve the old per-machine path
  -- rules during a rolling client deployment.
  return public.is_org_admin(auth.uid(),org) or (not removing and exists(
    select from public.equipment e where e.organization_id=org and e.id::text=split_part(object_name,'/',2)
      and manual_library.crew(e)));
exception when invalid_text_representation then return false;
end $$;

revoke all on all functions in schema manual_library from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: manual_file_access
-- rpc-allowlist: rlsPredicateHelpers
GRANT EXECUTE ON FUNCTION manual_library.manual_file_access(text,boolean) TO authenticated;
drop policy equipment_manuals_read on storage.objects;
drop policy equipment_manuals_remove on storage.objects;
create policy equipment_manuals_read on storage.objects for select to authenticated using
  (bucket_id='equipment-manuals' and manual_library.manual_file_access(name,false));
create policy equipment_manuals_remove on storage.objects for delete to authenticated using
  (bucket_id='equipment-manuals' and manual_library.manual_file_access(name,true));
create policy library_upload on storage.objects for insert to authenticated with check (
  bucket_id='equipment-manuals' and name ~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}[.]pdf$'
  and exists (select from public.organization_members m where m.organization_id::text=split_part(name,'/',1)
    and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('owner','admin')));

-- One narrow crew response. Never return other equipment IDs, source Drive
-- details for a copy, history or a shop-wide list to a field user.
create function manual_library.manage_equipment_manuals(p_org uuid,p_action text,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  admin boolean:=public.is_org_admin(actor,p_org);
  mid uuid:=(p_params->>'id')::uuid;
  d manual_library.documents;
  path text:=p_params->>'path';
  digest text:=p_params->>'hash';
  drive text:=p_params->>'driveId';
  size bigint;
  ids uuid[];
  omissions uuid[];
  model_list jsonb:=p_params->'models';
begin
  if actor is null or p_org is null then raise exception 'Sign in required'; end if;
  if p_action='list' then
    if not exists(select from public.equipment e where e.organization_id=p_org
        and e.id=(p_params->>'equipment')::uuid and (admin or manual_library.crew(e))) then return '[]'; end if;
    perform manual_library.register_legacy(p_org,(p_params->>'equipment')::uuid);
    return coalesce((select jsonb_agg(jsonb_build_object(
      'id',m.id,'name',m.title,'category',m.category,'version',m.current_version,
      'path',v.path,'size',coalesce(v.bytes,0),'driveId',case when v.path is null then m.drive_id end)
      order by m.title,m.id)
      from public.equipment e join manual_library.documents m on m.organization_id=e.organization_id
      left join manual_library.versions v on v.manual_id=m.id and v.version=m.current_version
      where e.organization_id=p_org and e.id=(p_params->>'equipment')::uuid
        and (admin or manual_library.crew(e)) and manual_library.assigned(m,e)),'[]');
  end if;
  if admin is not true then raise exception 'Shop administrator required' using errcode='42501'; end if;
  if p_action='catalog' then
    perform manual_library.register_legacy(p_org,null);
    return jsonb_build_object(
      'machines',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,
        'serial',e.serial_number,'make',btrim(e.manufacturer),'model',btrim(e.model),
        'team',coalesce(t.name,'Unassigned'),'teamId',e.team_id) order by e.name,e.id)
        from public.equipment e left join public.teams t on t.id=e.team_id and t.organization_id=p_org
        where e.organization_id=p_org and e.service_released_at is null),'[]'),
      'documents',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.title,
        'category',m.category,'driveId',m.drive_id,'revision',m.revision,'automatic',m.automatic,'models',m.models,
        'versions',coalesce((select jsonb_agg(jsonb_build_object('version',v.version,'path',v.path,
          'size',v.bytes,'hash',v.sha256,'created',v.created_at) order by v.version desc)
          from manual_library.versions v where v.manual_id=m.id),'[]'),
        'released',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'serial',e.serial_number)
          order by e.name,e.id) from manual_library.assignments a join public.equipment e on e.id=a.equipment_id
          where a.manual_id=m.id and not a.excluded and e.organization_id=p_org and e.service_released_at is not null),'[]'),
        'assignments',coalesce((select jsonb_object_agg(a.equipment_id,a.excluded)
          from manual_library.assignments a where a.manual_id=m.id),'{}')) order by m.title,m.id)
        from manual_library.documents m where m.organization_id=p_org),'[]'));
  elsif p_action='inbox' then
    return coalesce((select jsonb_build_object('folder',folder,'name',name,'recursive',recursive,
      'automatic',automatic,'checked',checked,'failed',failed,'scanning',cursor_state is not null or lease_until>now() is true,
      'items',items) from manual_library.inboxes where organization_id=p_org),'{}');
  elsif p_action='forget_folder' then
    delete from manual_library.inboxes where organization_id=p_org and (approved_by=actor or exists(
      select from public.organization_members where organization_id=p_org and user_id=actor and role='owner' and status='active'));
    if not found then raise exception 'Ask the owner or connecting administrator to disconnect'; end if;
    return 'true';
  end if;

  -- Serialize publications and duplicate checks within the shop, including
  -- two admins attaching the same file from different machines.
  perform pg_advisory_xact_lock(hashtextextended('manuals/'||p_org,0));
  if mid is not null then
    select * into d from manual_library.documents where id=mid and organization_id=p_org for update;
    if not found then raise exception 'Manual unavailable'; end if;
    if p_action<>'assign' and d.revision is distinct from (p_params->>'revision')::int then
      raise exception 'Manual changed. Refresh the library and review again.';
    end if;
  elsif p_action<>'create' then raise exception 'Select a manual';
  end if;

  if p_action='create' or p_action='publish' then
    if (p_action='create')<>(mid is null) then raise exception 'Invalid publication'; end if;
    if path is not null then
      if path !~ ('^'||p_org::text||'/library/[0-9a-f-]{36}[.]pdf$') or digest is null then
        raise exception 'Invalid PDF'; end if;
      select (o.metadata->>'size')::bigint into size from storage.objects o
        where o.bucket_id='equipment-manuals' and o.name=path and o.metadata->>'mimetype'='application/pdf' for update;
      if size is null or size not between 5 and 26214400 then raise exception 'Missing PDF or invalid size'; end if;
      if exists(select from manual_library.versions v join manual_library.documents m on m.id=v.manual_id
        where v.organization_id=p_org and v.sha256=digest and m.current_version=v.version) then
        raise exception 'PDF already saved. Refresh and use the library copy.';
      end if;
    elsif drive is null or mid is not null then raise exception 'Select a PDF'; end if;
    if mid is null then
      insert into manual_library.documents(organization_id,title,category,drive_id,current_version)
        values(p_org,btrim(p_params->>'name'),p_params->>'category',drive,case when path is null then 0 else 1 end)
        returning * into d;
      mid:=d.id;
    else
      if drive is not null and d.drive_id is not null and drive<>d.drive_id then raise exception 'Different Drive source'; end if;
      update manual_library.documents set current_version=current_version+1,revision=revision+1,
        drive_id=coalesce(drive,drive_id) where id=mid returning * into d;
    end if;
    if path is not null then
      insert into manual_library.versions(organization_id,manual_id,version,path,bytes,sha256)
        values(p_org,mid,d.current_version,path,size,digest);
    end if;
  elsif p_action='edit' then
    if model_list is null or jsonb_typeof(model_list)<>'array' or exists(
      select from jsonb_to_recordset(model_list) x(make text,model text)
      where nullif(btrim(x.make),'') is null or nullif(btrim(x.model),'') is null) then
      raise exception 'Choose specific makes and models';
    end if;
    update manual_library.documents set title=btrim(p_params->>'name'),category=p_params->>'category',
      models=model_list, automatic=coalesce((p_params->>'automatic')::boolean,false)
        and jsonb_array_length(model_list)>0,revision=revision+1 where id=mid;
  elsif p_action='delete' then
    if d.automatic or exists (select from manual_library.assignments where manual_id=mid and not excluded) then
      raise exception 'Turn off automatic assignment and detach this manual first.';
    end if;
    insert into public.pending_file_removals(bucket,path)
      select 'equipment-manuals',v.path from manual_library.versions v where v.manual_id=mid on conflict do nothing;
    delete from manual_library.documents where id=mid;
    return 'true';
  elsif p_action<>'assign' then raise exception 'Unknown library action';
  end if;

  -- A bulk change commits in full or not at all. Exclusions survive future
  -- automatic matches and may be reversed with an explicit attachment.
  ids:=array(select distinct value::uuid from jsonb_array_elements_text(p_params->'attach'));
  omissions:=array(select distinct value::uuid from jsonb_array_elements_text(p_params->'detach'));
  if ids && omissions or (select count(*) from public.equipment e where e.id=any(ids||omissions)
      and e.organization_id=p_org and (e.service_released_at is null or e.id=any(omissions)))
      <>cardinality(ids)+cardinality(omissions) then raise exception 'Check selected equipment'; end if;
  if cardinality(ids)+cardinality(omissions)>0 then
    insert into manual_library.assignments(organization_id,manual_id,equipment_id,excluded)
      select p_org,mid,x,x=any(omissions) from unnest(ids||omissions) x
      on conflict(manual_id,equipment_id) do update set excluded=excluded.excluded;
    update manual_library.documents set revision=revision+1 where id=mid;
  end if;
  return to_jsonb(mid);
end $$;
revoke all on function manual_library.manage_equipment_manuals(uuid,text,jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: manage_equipment_manuals
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION manual_library.manage_equipment_manuals(uuid,text,jsonb) TO authenticated;
create function public.equipment_manuals(p_org uuid,p_action text,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select manual_library.manage_equipment_manuals(p_org,p_action,p_params)
$$;
revoke all on function public.equipment_manuals(uuid,text,jsonb) from public,anon;
-- rpc-authenticated-grant-allowed: equipment_manuals
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.equipment_manuals(uuid,text,jsonb) TO authenticated;

-- The scheduler still consumes one challenge via private_drive_worker first.
-- Manual work is service-only, with its own inventory and independent opt-in.
do $$
declare original text:=pg_get_functiondef('private_evidence.schedule_scan()'::regprocedure);
  patched text;
begin
  patched:=replace(original,'and due<=now()) then return;',
    'and due<=now()) and not exists(select from manual_library.inboxes where (automatic or cursor_state is not null) and due<=now()) then return;');
  if patched=original then raise exception 'Unexpected Drive scheduler'; end if;
  execute patched;
end $$;

create function public.manual_drive_worker(p_action text,p_org uuid,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare src manual_library.inboxes; actor uuid; account uuid; finished boolean;
begin
  if p_action='due' then
    return coalesce((select jsonb_agg(organization_id) from (
      select organization_id from manual_library.inboxes where (automatic or cursor_state is not null)
        and due<=now() and coalesce(lease_until<now(),true) order by due limit 8
    ) q),'[]');
  end if;
  if p_action in ('authorize','connect') then
    actor:=(p_params->>'actor')::uuid;
    account:=(public.private_drive_worker('authorize',p_org,p_params)#>>'{}')::uuid;
    if p_action='authorize' then return to_jsonb(account); end if;
    if account is distinct from (p_params->>'credential')::uuid then raise exception 'Connection changed'; end if;
    delete from manual_library.inboxes where organization_id=p_org;
    insert into manual_library.inboxes(organization_id,credential,connected,approved_by,folder,name,recursive,automatic)
      select p_org,g.id,g.connected_at,actor,p_params->>'folder',left(p_params->>'name',255),
        (p_params->>'recursive')::boolean,(p_params->>'automatic')::boolean
      from public.google_workspace_credentials g where g.id=account and g.organization_id=p_org;
    if not found then raise exception 'Connection missing'; end if;
    return 'true';
  end if;
  select * into src from manual_library.inboxes where organization_id=p_org for update;
  if not found then return 'null'; end if;
  if not exists(select from public.google_workspace_credentials g join auth.users u
      on u.id=src.approved_by and lower(u.email)=lower(g.connected_email) and u.email_confirmed_at is not null
      where g.organization_id=p_org and g.id=src.credential and g.connected_at=src.connected
        and public.is_org_admin(src.approved_by,p_org)) then
    delete from manual_library.inboxes where organization_id=p_org;
    return 'null';
  end if;
  if p_action in ('commit','failure') then
    if src.lease is null or src.lease is distinct from (p_params->>'lease')::uuid then return 'false'; end if;
    finished:=p_action='commit' and not (p_params ? 'cursor');
    update manual_library.inboxes set lease=null,lease_until=null,failed=p_action='failure',
      items=case when finished then pending||(p_params->'batch') else items end,
      pending=case when finished or p_action='failure' then '[]'::jsonb else pending||(p_params->'batch') end,
      checked=case when finished then clock_timestamp() else checked end,
      cursor_state=p_params->'cursor',
      due=case when finished or p_action='failure' then now()+interval '15 minutes' else now() end
      where organization_id=p_org;
    return 'true';
  elsif p_action='file' then
    return (select i||jsonb_build_object('folder',src.folder,'recursive',src.recursive)
      from jsonb_array_elements(src.items) i where i->>'id'=p_params->>'id' limit 1);
  elsif p_action<>'claim' or src.lease_until>now() then return 'null'; end if;
  update manual_library.inboxes set lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where organization_id=p_org returning * into src;
  return jsonb_build_object('lease',src.lease,'folder',src.folder,'recursive',src.recursive,'cursor',src.cursor_state);
end $$;
revoke all on function public.manual_drive_worker(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manual_drive_worker(text,uuid,jsonb) to service_role;
