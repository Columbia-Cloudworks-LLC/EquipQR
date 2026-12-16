-- Customer assignments continue to follow the team on live machines.
-- Preserve the identity approved for a handoff and the releasing shop's archive.
create or replace function public.sync_equipment_customer_from_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.customer_id is distinct from old.customer_id then
    update public.equipment e
    set customer_id = new.customer_id
    where e.organization_id = new.organization_id and e.team_id = new.id
      and (e.customer_id is null or e.customer_id = old.customer_id)
      and not exists (
        select 1 from service_passport.custody c
        where c.equipment_id = e.id and (c.released_at is not null or c.scheduled_at is not null)
      );
  end if;
  return new;
end;
$$;
