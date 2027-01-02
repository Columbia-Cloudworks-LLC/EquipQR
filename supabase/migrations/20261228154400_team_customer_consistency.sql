-- Account links are authoritative. Retire the old mapping in the same
-- transaction even when the administrator lacks QuickBooks write access.
create or replace function public.retire_legacy_team_customer()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.quickbooks_team_customers
  where team_id = old.id and organization_id = old.organization_id;
  return new;
end;
$$;
revoke all on function public.retire_legacy_team_customer() from public, anon, authenticated;

create trigger retire_legacy_team_customer
after update of customer_id on public.teams
for each row when (old.customer_id is distinct from new.customer_id)
execute function public.retire_legacy_team_customer();

-- A failed team or manager insert must also roll back the new account.
-- Invoker privileges preserve each table's existing RLS policies.
create or replace function public.create_team_with_customer(p_team jsonb, p_customer_name text)
returns public.teams language plpgsql security invoker set search_path = ''
as $$
declare
  requested public.teams := jsonb_populate_record(null::public.teams, p_team);
  created public.teams;
  account_id uuid;
begin
  if auth.uid() is null or nullif(btrim(p_customer_name), '') is null
     or nullif(btrim(requested.name), '') is null then
    raise exception 'A signed-in user, team name and customer name are required';
  end if;
  insert into public.customers (organization_id, name, status)
  values (requested.organization_id, btrim(p_customer_name), 'active') returning id into account_id;

  insert into public.teams (id, name, description, organization_id, customer_id,
    location_address, location_city, location_state, location_country, location_lat, location_lng)
  values (coalesce(requested.id, gen_random_uuid()), btrim(requested.name),
    requested.description, requested.organization_id, account_id, requested.location_address,
    requested.location_city, requested.location_state, requested.location_country,
    requested.location_lat, requested.location_lng)
  returning * into created;

  insert into public.team_members (team_id, user_id, role)
  values (created.id, auth.uid(), 'manager');
  return created;
end;
$$;
revoke all on function public.create_team_with_customer(jsonb, text) from public, anon;
grant execute on function public.create_team_with_customer(jsonb, text) to authenticated;
