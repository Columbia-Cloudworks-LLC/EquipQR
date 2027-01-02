-- ID-018. Reauthorization can update an existing credential in place.
-- Token refresh must not reset the authorization epoch.
alter table public.google_workspace_credentials add column connected_at timestamptz;
update public.google_workspace_credentials set connected_at=updated_at;
alter table public.google_workspace_credentials alter column connected_at set default now(),
  alter column connected_at set not null;
create function public.apply_google_revocation(p_org uuid, p_event text, p_issued bigint)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  connection public.google_workspace_credentials;
begin
  select * into connection from public.google_workspace_credentials
    where organization_id=p_org for update;
  if not found or p_issued is null or connection.connected_at > to_timestamp(p_issued) then return false; end if;
  insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
    values('google-revocation',p_org,p_org,p_event,p_issued::text) on conflict do nothing;
  if not found then return false; end if;
  perform public.disconnect_google_workspace_internal(p_org);
  return true;
end;
$$;
revoke all on function public.apply_google_revocation(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.apply_google_revocation(uuid,text,bigint) to service_role;

-- ID-027. Commit the quota cursor, merges, inserts and response together.
-- An import is not an equipment identity. Only fully specified serial triples
-- merge. Serialize concurrent importers within the organization.
create function public.apply_import_chunk(p_org uuid,p_actor uuid,p_team uuid,p_import text,p_index integer,
  p_bytes integer,p_cells integer,p_rows jsonb,p_digest text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  k text := p_import||':'||p_index;
  prior public.mutation_receipts;
  item jsonb;
  r jsonb;
  existing public.equipment;
  n integer := 0;
  m integer := 0;
  result jsonb;
begin
  if public.is_org_admin(p_actor,p_org) is not true then raise exception 'Forbidden' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('equipment-import:'||p_org,0));
  select * into prior from public.mutation_receipts
    where kind='import' and scope_id=p_org and actor_id=p_actor and request_key=k;
  if found then
    if prior.fingerprint is distinct from p_digest then raise exception 'Import chunk changed' using errcode='PT409'; end if;
    return prior.result;
  end if;
  if public.reserve_import_chunk(p_org,p_import,p_actor,p_team,p_index,jsonb_array_length(p_rows),p_bytes,p_cells) is not true then
    raise exception 'Invalid import sequence or quota' using errcode='PT409';
  end if;
  for item in select value from jsonb_array_elements(p_rows) loop
    r := item->'mappedRow';
    existing := null;
    if coalesce(r->>'manufacturer','')<>'' and coalesce(r->>'model','')<>'' and coalesce(r->>'serial','')<>'' then
      begin
        select * into strict existing from public.equipment e where e.organization_id=p_org
          and lower(e.manufacturer)=lower(r->>'manufacturer') and lower(e.model)=lower(r->>'model')
          and lower(e.serial_number)=lower(r->>'serial') for update;
      exception when no_data_found then existing := null;
      end;
    end if;
    if existing.id is null then
      if item->'existing'->>'id' is not null then raise exception 'Equipment removed' using errcode='PT409'; end if;
      insert into public.equipment(organization_id,name,manufacturer,model,serial_number,status,location,
        installation_date,custom_attributes,import_id,team_id,last_maintenance)
      values(p_org, coalesce(nullif(r->>'name',''),nullif(trim(concat_ws(' ',r->>'manufacturer',r->>'model')),''),'Imported Equipment'),
        coalesce(r->>'manufacturer',''),coalesce(r->>'model',''),coalesce(r->>'serial',''),'active',
        coalesce(nullif(r->>'location',''),'Unknown'),current_date,r->'customAttributes',p_import,p_team,
        nullif(r->>'last_maintenance','')::date);
      n := n+1;
    else
      if existing.updated_at is distinct from now() and
        (existing.id,existing.updated_at) is distinct from
        ((item->'existing'->>'id')::uuid,(item->'existing'->>'updated_at')::timestamptz) then
        raise exception 'Equipment changed during import' using errcode='PT409';
      end if;
      update public.equipment e set
        name=coalesce(nullif(r->>'name',''),e.name),
        location=coalesce(nullif(r->>'location',''),e.location),
        custom_attributes=coalesce(e.custom_attributes,'{}'::jsonb) || (r->'customAttributes'),
        last_maintenance_work_order_id=case when nullif(r->>'last_maintenance','')::date > coalesce(e.last_maintenance,'-infinity'::date)
          then null else e.last_maintenance_work_order_id end,
        last_maintenance=greatest(e.last_maintenance,nullif(r->>'last_maintenance','')::date),
        updated_at=now()
      where e.id=existing.id and e.organization_id=p_org;
      m := m+1;
    end if;
  end loop;
  result := jsonb_build_object('created',n,'merged',m,'failed',0,'failures','[]'::jsonb);
  insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint,result)
    values('import',p_org,p_actor,k,p_digest,result);
  return result;
end;
$$;
revoke all on function public.apply_import_chunk(uuid,uuid,uuid,text,integer,integer,integer,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.apply_import_chunk(uuid,uuid,uuid,text,integer,integer,integer,jsonb,text) to service_role;
revoke execute on function public.reserve_import_chunk(uuid,text,uuid,uuid,integer,integer,integer,integer) from anon,authenticated;
notify pgrst,'reload schema';
