-- Preserve the service bearer on projects that have it. Persistent preview
-- uses the same gateway JWT as the invoice scheduler and a separate, single-use
-- inbox challenge. Only the scheduler can issue a challenge for either path.
alter table private_evidence.scan_challenges
  add column if not exists via_gateway boolean not null default false;

create or replace function private_evidence.schedule_scan() returns void language plpgsql security invoker set search_path='' as $$
declare host text; bearer text; gateway boolean; challenge uuid;
begin
  if session_user<>'postgres' or current_user<>'postgres' then raise exception 'Scheduler only'; end if;
  delete from private_evidence.scan_challenges where expires<=clock_timestamp();
  if not exists(select from private_evidence.inboxes where (automatic or cursor_state is not null) and due<=now()) then return; end if;

  select rtrim(btrim(decrypted_secret),'/') into host from vault.decrypted_secrets where name='supabase_url';
  select btrim(decrypted_secret), name='paperwork_anon_key' into bearer, gateway
    from vault.decrypted_secrets
    where name in ('service_role_key','paperwork_anon_key') and nullif(btrim(decrypted_secret),'') is not null
    order by (name='service_role_key') desc limit 1;
  if bearer is null or host is null or host !~ '^https://[a-z0-9-]+[.]supabase[.]co$' then
    raise exception 'Document sync needs the project URL and a scheduler credential in Vault';
  end if;

  insert into private_evidence.scan_challenges(via_gateway) values(gateway) returning id into challenge;
  perform net.http_post(url:=host||'/functions/v1/sync-private-drive',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),
    body:=jsonb_build_object('challenge',challenge),timeout_milliseconds:=90000);
end $$;
revoke all on function private_evidence.schedule_scan() from public,anon,authenticated,service_role;

create or replace function public.private_drive_worker(p_action text,p_org uuid,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  src private_evidence.inboxes;
  account record;
  actor uuid:=(p_params->>'actor')::uuid;
  finished boolean;
begin
  if p_action in ('due','due_gateway') then
    delete from private_evidence.scan_challenges
      where id=(p_params->>'challenge')::uuid and expires>clock_timestamp()
        and via_gateway=(p_action='due_gateway');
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
