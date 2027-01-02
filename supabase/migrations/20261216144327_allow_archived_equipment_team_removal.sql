-- handle_team_deletion clears team_id on all assigned equipment. An archive
-- can lose its former team, but assigning a different team must never allow
-- new members to acquire a historical machine or its associated records.
create or replace function service_passport.guard_equipment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c service_passport.custody;
  archived boolean;
  identity_frozen boolean;
begin
  select * into c from service_passport.custody where equipment_id=old.id;
  if not found then return new; end if;
  archived := c.released_at is not null;
  identity_frozen := archived or c.scheduled_at is not null;
  if new.organization_id <> old.organization_id or new.id <> old.id
     or (archived and new.team_id is not null and new.team_id is distinct from old.team_id)
     or (archived and (new.working_hours is distinct from old.working_hours or new.status <> 'inactive'))
     or (c.acknowledged_at is not null and new.serial_number <> old.serial_number)
     or (identity_frozen and row(new.serial_number,new.manufacturer,new.model)
          is distinct from row(old.serial_number,old.manufacturer,old.model))
     or (identity_frozen and new.customer_id is distinct from old.customer_id and (
           not archived or new.customer_id is not null
           or exists (select 1 from public.customers where id=old.customer_id))) then
    raise exception 'Cannot change the identity of a scheduled or released tag';
  end if;
  return new;
end $$;
