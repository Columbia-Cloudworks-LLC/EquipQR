begin;

-- A failed CompanyInfo lookup still produces an Intuit grant. Persist it in a
-- revocation-only state before contacting Intuit so an outage can be retried.
create or replace function public.bind_quickbooks_consent(
  p_consent uuid,p_org uuid,p_realm text,p_access text,p_refresh text,p_access_until timestamptz,
  p_refresh_until timestamptz,p_scopes text,p_company text,p_environment text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  secret uuid;
  next_state text := case when p_company is null then 'revoking' else 'review' end;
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
    or (p_company is not null and length(trim(p_company)) not between 1 and 512) or p_environment is null
    or coalesce(p_realm,'') !~ '^[0-9]{1,32}$' then raise exception 'Invalid QuickBooks response'; end if;
  delete from public.quickbooks_oauth_sessions where id=p_consent;
  secret := vault.create_secret(jsonb_build_object('version',1,'access',p_access,'refresh',p_refresh)::text);
  insert into public.quickbooks_connection_reviews(id,organization_id,realm_id,company_name,environment,
      status,initiated_by,secret_id,access_until,refresh_until,scopes)
    values (p_consent,p_org,p_realm,p_company,p_environment,next_state,actor,secret,p_access_until,p_refresh_until,p_scopes)
    on conflict (organization_id) do update set id=excluded.id,realm_id=excluded.realm_id,
      company_name=excluded.company_name,environment=excluded.environment,status=excluded.status,initiated_by=actor,
      secret_id=secret,access_until=p_access_until,refresh_until=p_refresh_until,scopes=p_scopes,
      review_deadline=excluded.review_deadline,lease=null,retry_at=null;
  perform public.record_connection_event(p_org,actor,
    case when p_company is null then 'QuickBooks verification failed' else 'QuickBooks awaiting review' end,
    jsonb_build_object('company',p_company,'environment',p_environment));
  return true;
end;
$$;
commit;
