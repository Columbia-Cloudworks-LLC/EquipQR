-- Preserve the two existing authenticated metadata entry points after changing return types.
-- rpc-authenticated-grant-allowed: get_invitations_atomic
-- rpc-authenticated-grant-allowed: get_quickbooks_connection_status
begin;

-- The roster needs the last attempt independently of the invitation's lifecycle.
alter table public.invitation_deliveries
  add column outcome text check (outcome in ('failed','accepted','in_app')),
  add column provider_id text;
update public.invitation_deliveries set outcome = 'accepted' where sent_at is not null;

-- The caller's verified identity, never a supplied email, determines their inbox.
drop function public.get_invitations_atomic(uuid,uuid);
create function public.get_invitations_atomic(user_uuid uuid, org_id uuid)
returns table(id uuid,email text,role text,status text,message text,created_at timestamptz,
  expires_at timestamptz,accepted_at timestamptz,declined_at timestamptz,expired_at timestamptz,
  slot_reserved boolean,slot_purchase_id uuid,organization_id uuid,organization_name text,
  delivery_status text,attempted_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  address text;
  manager boolean;
begin
  if caller is null or user_uuid is distinct from caller then raise exception 'Sign in again'; end if;
  if org_id is null then
    select lower(u.email) into address from auth.users u
      where u.id=caller and u.email_confirmed_at is not null and u.deleted_at is null;
    if address is null then return; end if;
  else
    select m.role in ('owner','admin') into manager from public.organization_members m
      where m.organization_id=org_id and m.user_id=caller and m.status='active';
    if not found then return; end if;
  end if;
  return query
  select i.id,i.email,i.role::text,i.status::text,i.message,i.created_at,i.expires_at,i.accepted_at,
    i.declined_at,i.expired_at,i.slot_reserved,i.slot_purchase_id,i.organization_id,o.name,
    case when d.sent_at is not null and d.outcome is distinct from 'in_app' then 'accepted'
         when d.outcome is not null then d.outcome
         when d.started_at > now()-interval '45 seconds' then 'sending'
         when d.started_at is not null then 'unconfirmed' end,
    d.started_at
  from public.organization_invitations i join public.organizations o on o.id=i.organization_id
  left join lateral (
    select a.started_at,a.sent_at,a.outcome from public.invitation_deliveries a
    where a.organization_id=i.organization_id and a.invitation_id=i.id and manager
    order by a.started_at desc limit 1
  ) d on true
  where (i.organization_id=org_id and (manager or i.invited_by=caller))
    or (org_id is null and lower(i.email)=address and i.status='pending'
      and i.accepted_at is null and i.expires_at>now())
  order by i.created_at desc;
end;
$$;
revoke all on function public.get_invitations_atomic(uuid,uuid) from public,anon;
grant execute on function public.get_invitations_atomic(uuid,uuid) to authenticated,service_role;

-- Keep all audit payloads explicit. Never copy a whole invitation or credential row.
create function public.record_connection_event(p_org uuid,p_actor uuid,p_label text,p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log(organization_id,entity_type,entity_id,entity_name,action,
    actor_id,actor_name,actor_email,changes,metadata)
  select o.id,'organization',o.id,p_label,'UPDATE',p_actor,coalesce(p.name,'System'),p.email,
    jsonb_build_object('activity',jsonb_build_object('old',null,'new',p_label)),p_details
  from public.organizations o left join public.profiles p on p.id=p_actor where o.id=p_org;
$$;
revoke all on function public.record_connection_event(uuid,uuid,text,jsonb) from public,anon,authenticated;

create function public.audit_connection_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  label text;
  details jsonb;
  workspace public.google_workspace_credentials;
begin
  if tg_table_name='organization_invitations' then
    if tg_op='UPDATE' and new.status=old.status and new.role=old.role and new.expires_at=old.expires_at then return null; end if;
    label := case when tg_op='INSERT' then 'Invitation created'
      when new.status<>old.status then 'Invitation '||new.status
      when new.role<>old.role then 'Invitation role changed' else 'Invitation renewed' end;
    perform public.record_connection_event(new.organization_id,coalesce(who,new.accepted_by,new.invited_by),label,
      jsonb_build_object('invitation_id',new.id,'role',new.role,'status',new.status));
  elsif tg_table_name='invitation_deliveries' then
    if new.outcome is null and new.sent_at is null then return null; end if;
    label := case new.outcome when 'failed' then 'Invitation email failed'
      when 'in_app' then 'Invitation available in app' else 'Invitation email accepted by provider' end;
    perform public.record_connection_event(new.organization_id,new.actor,label,
      jsonb_build_object('invitation_id',new.invitation_id,'attempted_at',new.started_at));
  else
    if tg_op='UPDATE' and new.connected_at is not distinct from old.connected_at then return null; end if;
    if tg_op='DELETE' then workspace := old; else workspace := new; end if;
    if who is null and tg_op<>'DELETE' then
      select m.user_id into who from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=workspace.organization_id and m.status='active'
        and lower(p.email)=lower(workspace.connected_email) limit 1;
    end if;
    label := case tg_op when 'DELETE' then 'Google Workspace disconnected'
      when 'UPDATE' then 'Google Workspace reauthorized' else 'Google Workspace connected' end;
    details := jsonb_build_object('domain',workspace.domain);
    perform public.record_connection_event(workspace.organization_id,who,label,details);
  end if;
  return null;
end;
$$;
revoke all on function public.audit_connection_activity() from public,anon,authenticated;
create trigger invitation_history after insert or update on public.organization_invitations
  for each row execute function public.audit_connection_activity();
create trigger invitation_delivery_history after update of outcome,sent_at on public.invitation_deliveries
  for each row when (new.outcome is distinct from old.outcome or new.sent_at is distinct from old.sent_at)
  execute function public.audit_connection_activity();
create trigger workspace_link_history after insert or update or delete on public.google_workspace_credentials
  for each row execute function public.audit_connection_activity();


-- Exports, webhooks and customer lookups must agree on the single active company.
-- Fail migration on ambiguous legacy data instead of silently deleting a company.
create unique index quickbooks_active_organization on public.quickbooks_credentials(organization_id);
alter table public.quickbooks_credentials add column company_name text,
  add column environment text check(environment in ('sandbox','production'));

-- Unconfirmed and revoking grants are deliberately invisible to all the consumers
-- of quickbooks_credentials. Retain the last confirmed realm across cancellations.
create table public.quickbooks_connection_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid unique not null references public.organizations on delete cascade,
  realm_id text not null, company_name text, environment text check(environment in ('sandbox','production')),
  status text not null check(status in ('review','revoking','disconnected')),
  initiated_by uuid, secret_id uuid unique,
  access_until timestamptz, refresh_until timestamptz, scopes text,
  review_deadline timestamptz not null default now()+interval '15 minutes',
  last_realm text, last_environment text, lease uuid, retry_at timestamptz,
  check((status='disconnected')=(secret_id is null))
);
alter table public.quickbooks_connection_reviews enable row level security;
revoke all on public.quickbooks_connection_reviews from public,anon,authenticated;
grant select on public.quickbooks_connection_reviews to service_role;

-- Transfer ownership of a Vault entry without ever returning the pair to the browser.
create or replace function public.retire_quickbooks_pair() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' or old.secret_id is distinct from new.secret_id then
    delete from vault.secrets where id=old.secret_id
      and not exists (select from public.quickbooks_credentials where secret_id=old.secret_id)
      and not exists (select from public.quickbooks_connection_reviews where secret_id=old.secret_id);
  end if;
  return null;
end;
$$;
create trigger retire_review after delete or update of secret_id on public.quickbooks_connection_reviews
  for each row execute function public.retire_quickbooks_pair();

drop function public.bind_quickbooks_consent(uuid,uuid,text,text,text,timestamptz,timestamptz,text);
create function public.bind_quickbooks_consent(
  p_consent uuid,p_org uuid,p_realm text,p_access text,p_refresh text,p_access_until timestamptz,
  p_refresh_until timestamptz,p_scopes text,p_company text,p_environment text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  secret uuid;
begin
  perform 1 from public.organizations where id=p_org for update;
  select user_id into actor from public.quickbooks_oauth_sessions
    where id=p_consent and organization_id=p_org and used_at is not null and expires_at>clock_timestamp()
    for update;
  if not found then return false; end if;
  perform 1 from public.organization_members where organization_id=p_org and user_id=actor and status='active' for share;
  if not found or public.can_user_manage_quickbooks(actor,p_org) is not true then return false; end if;
  if exists(select from public.quickbooks_credentials where organization_id=p_org)
    or exists(select from public.quickbooks_connection_reviews where organization_id=p_org and status<>'disconnected')
    then return false; end if;
  if coalesce(length(p_access),0) not between 1 and 8192 or coalesce(length(p_refresh),0) not between 1 and 8192
    or p_access_until is null or p_refresh_until is null or p_access_until<=now() or p_refresh_until<=now()
    or coalesce(length(trim(p_company)),0) not between 1 and 512 or p_environment is null
    or coalesce(p_realm,'') !~ '^[0-9]{1,32}$' then raise exception 'Invalid QuickBooks response'; end if;
  delete from public.quickbooks_oauth_sessions where id=p_consent;
  secret := vault.create_secret(jsonb_build_object('version',1,'access',p_access,'refresh',p_refresh)::text);
  insert into public.quickbooks_connection_reviews(organization_id,realm_id,company_name,environment,
      status,initiated_by,secret_id,access_until,refresh_until,scopes)
    values (p_org,p_realm,p_company,p_environment,'review',actor,secret,p_access_until,p_refresh_until,p_scopes)
    on conflict (organization_id) do update set id=excluded.id,realm_id=excluded.realm_id,
      company_name=excluded.company_name,environment=excluded.environment,status='review',initiated_by=actor,
      secret_id=secret,access_until=p_access_until,refresh_until=p_refresh_until,scopes=p_scopes,
      review_deadline=excluded.review_deadline,lease=null,retry_at=null;
  perform public.record_connection_event(p_org,actor,'QuickBooks awaiting review',
    jsonb_build_object('company',p_company,'environment',p_environment));
  return true;
end;
$$;
revoke all on function public.bind_quickbooks_consent from public,anon,authenticated;
grant execute on function public.bind_quickbooks_consent to service_role;

create function public.quickbooks_mapping_count(p_org uuid)
returns integer language sql stable set search_path = '' as $$
  select ((select count(*) from public.quickbooks_team_customers where organization_id=p_org)
    + (select count(*) from public.customers where organization_id=p_org and quickbooks_customer_id is not null))::integer;
$$;
revoke all on function public.quickbooks_mapping_count from public,anon,authenticated;

create function public.confirm_quickbooks_company(p_org uuid,p_id uuid,p_actor uuid,p_clear_links boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.quickbooks_connection_reviews;
  cleared integer := 0;
begin
  perform 1 from public.organizations where id=p_org for update;
  select * into r from public.quickbooks_connection_reviews where organization_id=p_org and id=p_id
    and initiated_by=p_actor and status='review' and review_deadline>clock_timestamp() for update;
  if not found or public.can_user_manage_quickbooks(p_actor,p_org) is not true then return false; end if;
  if r.last_realm is distinct from r.realm_id or (r.last_environment is not null and r.last_environment<>r.environment) then
    cleared := public.quickbooks_mapping_count(p_org);
    if cleared>0 and p_clear_links is not true then return false; end if;
    if cleared>0 then
      delete from public.quickbooks_team_customers where organization_id=p_org;
      update public.customers set quickbooks_customer_id=null,quickbooks_display_name=null,
        quickbooks_synced_at=null,quickbooks_tax_status_synced_at=null
        where organization_id=p_org and quickbooks_customer_id is not null;
    end if;
  end if;
  insert into public.quickbooks_credentials(organization_id,realm_id,company_name,environment,secret_id,
      access_token_expires_at,refresh_token_expires_at,scopes)
    values(p_org,r.realm_id,r.company_name,r.environment,r.secret_id,r.access_until,r.refresh_until,
      coalesce(r.scopes,'com.intuit.quickbooks.accounting'));
  delete from public.quickbooks_connection_reviews where id=r.id;
  perform public.record_connection_event(p_org,p_actor,'QuickBooks connected',
    jsonb_build_object('company',r.company_name,'environment',r.environment,'links_cleared',cleared));
  return true;
end;
$$;
revoke all on function public.confirm_quickbooks_company from public,anon,authenticated;
grant execute on function public.confirm_quickbooks_company to service_role;

create function public.queue_quickbooks_disconnect(p_org uuid,p_id uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c public.quickbooks_credentials;
begin
  perform 1 from public.organizations where id=p_org for update;
  if public.can_user_manage_quickbooks(p_actor,p_org) is not true then return false; end if;
  select * into c from public.quickbooks_credentials where organization_id=p_org and id=p_id for update;
  if not found or c.claimed_until>clock_timestamp() then return false; end if;
  insert into public.quickbooks_connection_reviews(id,organization_id,realm_id,company_name,environment,
      status,initiated_by,secret_id,last_realm,last_environment)
    values (c.id,p_org,c.realm_id,c.company_name,c.environment,'revoking',p_actor,c.secret_id,c.realm_id,c.environment);
  delete from public.quickbooks_credentials where id=c.id;
  perform public.record_connection_event(p_org,p_actor,'QuickBooks disconnected locally',
    jsonb_build_object('company',c.company_name,'environment',c.environment));
  return true;
end;
$$;
revoke all on function public.queue_quickbooks_disconnect from public,anon,authenticated;

-- Older clients may request a disconnect. The scheduled worker also processes these.
create or replace function public.disconnect_quickbooks(p_organization_id uuid,p_realm_id text default null)
returns table(success boolean,message text)
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  select id into target from public.quickbooks_credentials where organization_id=p_organization_id
    and (p_realm_id is null or realm_id=p_realm_id);
  if public.queue_quickbooks_disconnect(p_organization_id,target,auth.uid()) then
    return query select true,'Exports paused. Intuit revocation pending.'::text;
  else
    return query select false,'Could not disconnect QuickBooks. Refresh and try again.'::text;
  end if;
end;
$$;

-- Only an authorized manager can start a disconnect. A scheduled worker can
-- resume revocation or retire an expired review, never disconnect an active grant.
create function public.begin_quickbooks_revoke(p_org uuid,p_id uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.quickbooks_connection_reviews;
  claim uuid := gen_random_uuid();
  refresh_value text;
begin
  perform 1 from public.organizations where id=p_org for update;
  if p_actor is not null then
    if public.can_user_manage_quickbooks(p_actor,p_org) is not true then return null; end if;
    if exists(select from public.quickbooks_credentials where organization_id=p_org and id=p_id) then
      if not public.queue_quickbooks_disconnect(p_org,p_id,p_actor) then return null; end if;
    end if;
  end if;
  select * into r from public.quickbooks_connection_reviews where id=p_id and organization_id=p_org
    and status<>'disconnected' and (lease is null or retry_at<=clock_timestamp()) for update;
  if not found or (r.status='review' and r.review_deadline>clock_timestamp()
    and r.initiated_by is distinct from p_actor) then return null; end if;
  if r.status='review' then
    perform public.record_connection_event(p_org,p_actor,
      case when r.review_deadline<=clock_timestamp() then 'QuickBooks review expired' else 'QuickBooks review canceled' end,
      jsonb_build_object('company',r.company_name,'environment',r.environment));
  end if;
  update public.quickbooks_connection_reviews set status='revoking',lease=claim,
    retry_at=clock_timestamp()+interval '1 minute' where id=r.id;
  select decrypted_secret::jsonb->>'refresh' into refresh_value from vault.decrypted_secrets where id=r.secret_id;
  if refresh_value is null then raise exception 'Missing grant'; end if;
  return jsonb_build_object('claim',claim,'refresh',refresh_value);
end;
$$;
revoke all on function public.begin_quickbooks_revoke from public,anon,authenticated;
grant execute on function public.begin_quickbooks_revoke to service_role;

create function public.finish_quickbooks_revoke(p_id uuid,p_claim uuid,p_success boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.quickbooks_connection_reviews;
begin
  update public.quickbooks_connection_reviews set lease=null,
    retry_at=case when not p_success then clock_timestamp()+interval '15 minutes' end,
    status=case when p_success then 'disconnected' else 'revoking' end,
    secret_id=case when p_success then null else secret_id end
    where id=p_id and status='revoking' and lease=p_claim returning * into r;
  if not found then return false; end if;
  perform public.record_connection_event(r.organization_id,r.initiated_by,
    case when p_success then 'QuickBooks access revoked at Intuit' else 'QuickBooks revocation pending' end,
    jsonb_build_object('company',r.company_name,'environment',r.environment));
  return true;
end;
$$;
revoke all on function public.finish_quickbooks_revoke from public,anon,authenticated;
grant execute on function public.finish_quickbooks_revoke to service_role;

drop function public.get_quickbooks_connection_status(uuid);
create function public.get_quickbooks_connection_status(p_organization_id uuid)
returns table(is_connected boolean,realm_id text,connected_at timestamptz,
  access_token_expires_at timestamptz,refresh_token_expires_at timestamptz,
  is_access_token_valid boolean,is_refresh_token_valid boolean,scopes text,
  company_name text,environment text,connection_id uuid,review_state text,can_confirm boolean,
  review_deadline timestamptz,mapping_count integer,switching boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.quickbooks_credentials;
  r public.quickbooks_connection_reviews;
begin
  if public.can_user_manage_quickbooks(auth.uid(),p_organization_id) is not true then
    raise exception 'You do not have permission to view QuickBooks connection status';
  end if;
  select * into c from public.quickbooks_credentials where organization_id=p_organization_id;
  select * into r from public.quickbooks_connection_reviews where organization_id=p_organization_id and status<>'disconnected';
  return query select c.id is not null,coalesce(c.realm_id,r.realm_id),c.created_at,
    c.access_token_expires_at,c.refresh_token_expires_at,coalesce(c.access_token_expires_at>now(),false),
    coalesce(c.refresh_token_expires_at>now(),false),c.scopes,coalesce(c.company_name,r.company_name),
    coalesce(c.environment,r.environment),coalesce(c.id,r.id),
    case when r.status='review' and r.review_deadline<=now() then 'expired' else r.status end,
    coalesce(r.status='review' and r.initiated_by=auth.uid() and r.review_deadline>now(),false),
    r.review_deadline,public.quickbooks_mapping_count(p_organization_id),
    r.status is not null and (r.last_realm is distinct from r.realm_id or
      (r.last_environment is not null and r.last_environment<>r.environment));
end;
$$;
revoke all on function public.get_quickbooks_connection_status(uuid) from public,anon;
grant execute on function public.get_quickbooks_connection_status(uuid) to authenticated,service_role;

commit;
