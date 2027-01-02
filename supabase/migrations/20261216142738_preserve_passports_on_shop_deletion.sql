-- Chapters belong to the physical sticker, not to the lifetime of a shop.
-- Keep the UUID as a permanent alias even if its private equipment is erased.
alter table service_passport.custody
  drop constraint custody_equipment_id_fkey,
  add column abandoned_at timestamptz,
  add constraint abandoned_tag_unpublished check (
    abandoned_at is null or (scheduled_at is null and released_at is null and claimed_by is not null)
  );

drop index service_passport.one_active_custodian;
create unique index one_active_custodian on service_passport.custody(tag_id)
  where released_at is null and abandoned_at is null;

create function service_passport.protect_sticker_alias()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c service_passport.custody;
begin
  if tg_op <> 'DELETE' then
    if tg_op='UPDATE' and old.id=new.id then return new; end if;
    if exists (select 1 from service_passport.custody where equipment_id=new.id) then
      raise exception 'This identifier is reserved for an existing sticker';
    end if;
    return new;
  end if;

  select * into c from service_passport.custody where equipment_id=old.id for update;
  if not found then return old; end if;

  -- A direct equipment delete cannot break a sticker or destroy an archive.
  -- On an organization cascade the parent row has already been deleted.
  if exists (select 1 from public.organizations where id=old.organization_id) then
    raise exception 'This equipment has a scheduled, claimed or released tag' using errcode='23503';
  end if;
  if c.released_at is not null then
    update service_passport.custody set reviewed_customer=null where equipment_id=old.id;
  elsif c.claimed_by is null then
    -- A first release was only scheduled. No history was ever published.
    delete from service_passport.custody where equipment_id=old.id;
  else
    -- Keep only the alias and claim audit. No implicit release of private work.
    update service_passport.custody set abandoned_at=clock_timestamp(),
      scheduled_at=null, scheduled_by=null, reviewed_customer=null, reviewed_serial=null,
      reviewed_make=null, reviewed_model=null, show_shop=false
    where equipment_id=old.id;
  end if;
  return old;
end $$;
revoke all on function service_passport.protect_sticker_alias() from public, anon, authenticated;
create trigger protect_sticker_alias before insert or update of id or delete on public.equipment
for each row execute function service_passport.protect_sticker_alias();

-- A deleted shop's unissued chapter can still identify the original sticker,
-- but cannot receive requests, block a claim or serve a live record.
create or replace function service_passport.resolve_service_tag(sticker uuid, suffix text, history_only boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tag uuid;
  c service_passport.custody;
  e public.equipment;
  unclaimed boolean;
  proof uuid;
  recent boolean;
begin
  select coalesce((select tag_id from service_passport.custody where equipment_id=sticker),sticker) into tag;
  select * into c from service_passport.custody where tag_id=tag and released_at is null and abandoned_at is null;
  if c.scheduled_at<=clock_timestamp() then
    perform service_passport.finish_release(c.equipment_id);
    select * into c from service_passport.custody where tag_id=tag and released_at is null and abandoned_at is null;
  end if;
  select * into e from public.equipment where id=coalesce(c.equipment_id,tag);
  unclaimed := c.equipment_id is null and exists (select 1 from service_passport.custody where tag_id=tag);
  if not unclaimed and (not coalesce(history_only,false) or c.claimed_by is null) then
    if auth.uid() is not null and e.id is not null and service_passport.service_tag_team_access(e.organization_id,e.team_id,e.id) then
      return jsonb_build_object('state','tracked','equipmentId',e.id,'organizationId',e.organization_id);
    end if;
    return jsonb_build_object('state','private');
  end if;
  if suffix is null then return jsonb_build_object('state','locked'); end if;
  select * into strict c from service_passport.custody where tag_id=tag and released_at is not null
    order by released_at desc limit 1 for update;
  recent := coalesce(c.attempts_since>clock_timestamp()-interval '15 minutes',false);
  if recent and c.failed_attempts>=5 then return jsonb_build_object('state','limited'); end if;
  if length(suffix)<>4 or upper(suffix)<>upper(right(btrim(c.reviewed_serial),4)) then
    update service_passport.custody set
      failed_attempts=case when recent then failed_attempts+1 else 1 end,
      attempts_since=case when recent then attempts_since else clock_timestamp() end
    where equipment_id=c.equipment_id;
    return jsonb_build_object('state',case when recent and c.failed_attempts>=4 then 'limited' else 'invalid' end);
  end if;
  if unclaimed and auth.uid() is not null then
    insert into service_passport.verifications(user_id,equipment_id,expires_at)
    values(auth.uid(),c.equipment_id,clock_timestamp()+interval '15 minutes')
    on conflict(user_id,equipment_id) do update set token=gen_random_uuid(),expires_at=excluded.expires_at
    returning token into proof;
  end if;
  return jsonb_build_object('state','verified','claimable',unclaimed,'proof',proof,'chapters',
    (select jsonb_agg(chapter order by released_at) from service_passport.custody
     where tag_id=tag and released_at<=c.released_at));
end $$;

create or replace function service_passport.claim_service_tag(sticker uuid, org uuid, proof uuid, accepted boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  last_record service_passport.custody;
  next_id uuid;
  tag uuid;
  hours numeric;
begin
  if auth.uid() is null or not public.is_org_admin(auth.uid(),org) or accepted is not true then
    raise exception 'An administrator must accept responsibility' using errcode='42501';
  end if;
  select tag_id into tag from service_passport.custody where equipment_id=sticker;
  perform pg_advisory_xact_lock(hashtextextended(tag::text,0));
  select * into last_record from service_passport.custody where tag_id=tag and abandoned_at is null
    order by released_at desc nulls first limit 1 for update;
  if last_record.released_at is null or last_record.organization_id=org then
    raise exception 'This tag is unavailable to this organization';
  end if;
  delete from service_passport.verifications where equipment_id=last_record.equipment_id
    and user_id=auth.uid() and token=proof and expires_at>clock_timestamp();
  if not found then raise exception 'Verify the serial again' using errcode='42501'; end if;
  -- Invalidate other approvals from before this claim, including on later abandonment.
  delete from service_passport.verifications where equipment_id=last_record.equipment_id;
  hours := (last_record.chapter->>'endHours')::numeric;
  insert into public.equipment(organization_id,name,manufacturer,model,serial_number,working_hours,location,installation_date)
    values(org,concat_ws(' ',last_record.reviewed_make,last_record.reviewed_model),last_record.reviewed_make,
      last_record.reviewed_model,last_record.reviewed_serial,hours,'',current_date) returning id into next_id;
  insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,start_hours,claimed_by,acknowledged_at)
    values(next_id,tag,org,clock_timestamp(),hours,auth.uid(),clock_timestamp());
  return next_id;
end $$;

-- Use a verified account so a stranger cannot type someone else's address.
create or replace function service_passport.request_equipment_access(sticker uuid, requested_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.equipment;
  email_address text;
begin
  if auth.uid() is null or requested_role is null or requested_role not in ('viewer','requestor') then
    raise exception 'Sign in and choose an access level' using errcode='42501';
  end if;
  select email into email_address from auth.users where id=auth.uid() and email_confirmed_at is not null;
  if email_address is null then raise exception 'Verify your account email first'; end if;
  select * into e from public.equipment where id=coalesce((
    select current_record.equipment_id from service_passport.custody original join service_passport.custody current_record
      on current_record.tag_id=original.tag_id and current_record.released_at is null
      and current_record.abandoned_at is null
    where original.equipment_id=sticker),sticker);
  if e.id is null or exists (select 1 from service_passport.custody c where c.equipment_id=e.id
      and (c.released_at is not null or c.scheduled_at<=clock_timestamp())) then return; end if;
  insert into service_passport.requests(user_id,equipment_id) values(auth.uid(),e.id)
    on conflict(user_id,equipment_id) do update set requested_at=now()
      where service_passport.requests.requested_at<=now()-interval '1 day';
  if found then
    perform service_passport.notify_admins(e.organization_id,e.id,'Equipment access requested',
      format('%s requested %s access to %s. Verify their identity and invite them to the assigned team.',email_address,requested_role,e.name));
  end if;
end $$;

-- Customer removal already clears the equipment FK via ON DELETE SET NULL.
-- Permit just that cascade on an archive. Schedules still need cancellation.
create or replace function service_passport.guard_equipment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c service_passport.custody;
begin
  select * into c from service_passport.custody where equipment_id=old.id;
  if not found then return new; end if;
  if (c.released_at is not null and (new.team_id is distinct from old.team_id or new.working_hours is distinct from old.working_hours))
     or new.organization_id <> old.organization_id or new.id <> old.id
     or (c.acknowledged_at is not null and new.serial_number <> old.serial_number)
     or ((c.scheduled_at is not null or c.released_at is not null) and (
         row(new.serial_number,new.manufacturer,new.model)
          is distinct from row(old.serial_number,old.manufacturer,old.model)
         or (new.customer_id is distinct from old.customer_id and (
           c.released_at is null or new.customer_id is not null
           or exists (select 1 from public.customers where id=old.customer_id)))))
     or (c.released_at is not null and new.status <> 'inactive') then
    raise exception 'Cannot change the identity of a scheduled or released tag';
  end if;
  return new;
end $$;
