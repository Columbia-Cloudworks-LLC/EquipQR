-- A sticker already contains its first equipment UUID. Keep every subsequent
-- equipment UUID as an alias, so both original and reprinted stickers work.
create schema if not exists service_passport;
revoke all on schema service_passport from public, anon, authenticated;
grant usage on schema service_passport to anon, authenticated;

create table service_passport.custody (
  equipment_id uuid primary key references public.equipment(id) on delete restrict,
  tag_id uuid not null,
  organization_id uuid not null,
  tracked_since timestamptz not null,
  start_hours numeric,
  claimed_by uuid,
  acknowledged_at timestamptz,
  scheduled_at timestamptz,
  scheduled_by uuid,
  reviewed_serial text,
  reviewed_make text,
  reviewed_model text,
  reviewed_customer uuid,
  show_shop boolean not null default false,
  released_at timestamptz,
  chapter jsonb,
  failed_attempts integer not null default 0,
  attempts_since timestamptz,
  check ((released_at is null) = (chapter is null)),
  check ((claimed_by is null) = (acknowledged_at is null))
);
create unique index one_active_custodian on service_passport.custody(tag_id) where released_at is null;
create index passport_chapters on service_passport.custody(tag_id, released_at desc);
create index due_releases on service_passport.custody(scheduled_at) where scheduled_at is not null;
create table service_passport.verifications (
  user_id uuid not null,
  equipment_id uuid not null references service_passport.custody,
  token uuid not null default gen_random_uuid(),
  expires_at timestamptz not null,
  primary key(user_id, equipment_id)
);
create table service_passport.requests (
  user_id uuid not null,
  equipment_id uuid not null references public.equipment on delete cascade,
  requested_at timestamptz not null default now(),
  primary key(user_id, equipment_id)
);
alter table service_passport.custody enable row level security;
alter table service_passport.verifications enable row level security;
alter table service_passport.requests enable row level security;
revoke all on all tables in schema service_passport from public, anon, authenticated;

-- Team-level viewers and requestors cannot use a direct QR URL to read a
-- different team's records. Keep existing privileges for administrators.
create function service_passport.service_tag_team_access(org uuid, team uuid, equipment uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_org_operational_admin(auth.uid(), org)
    or (public.is_org_member(auth.uid(), org)
      and exists (select 1 from public.team_members m join public.teams t on t.id=m.team_id
                  where m.user_id=auth.uid() and t.organization_id=org and t.id=team)
      and not exists (select 1 from service_passport.custody c
                      where c.equipment_id=equipment and (c.released_at is not null or c.scheduled_at<=now())))
$$;

-- Apply the same read boundary to the records behind the QR page.
alter policy equipment_select on public.equipment using (
  service_passport.service_tag_team_access(organization_id, team_id, id)
);
alter policy equipment_update on public.equipment using (
  public.is_org_operational_admin((select auth.uid()),organization_id) or (
    service_passport.service_tag_team_access(organization_id,team_id,id)
    and exists (select 1 from public.team_members tm where tm.team_id=equipment.team_id
                and tm.user_id=(select auth.uid()) and tm.role in ('owner','manager','technician')))
) with check (
  public.is_org_operational_admin((select auth.uid()),organization_id) or (
    service_passport.service_tag_team_access(organization_id,team_id,id)
    and exists (select 1 from public.team_members tm where tm.team_id=equipment.team_id
                and tm.user_id=(select auth.uid()) and tm.role in ('owner','manager','technician')))
);
alter policy work_orders_select_consolidated on public.work_orders using (
  exists (select 1 from public.equipment e where e.id=work_orders.equipment_id and e.organization_id=work_orders.organization_id)
);
alter policy preventative_maintenance_select_consolidated on public.preventative_maintenance using (
  exists (select 1 from public.equipment e where e.id=preventative_maintenance.equipment_id and e.organization_id=preventative_maintenance.organization_id)
);
alter function public.get_latest_completed_pm(uuid) security invoker;
alter function public.get_effective_pm_interval_policy_for_equipment(uuid) security invoker;

-- This function also feeds the fleet status RPC. Its internal interval resolver
-- is privileged, so check access before fetching any meter or PM values.
CREATE OR REPLACE FUNCTION "public"."get_equipment_pm_status"("p_equipment_id" "uuid") RETURNS TABLE("equipment_id" "uuid", "last_pm_completed_at" timestamp with time zone, "interval_value" integer, "interval_type" "text", "is_overdue" boolean, "days_overdue" integer, "hours_overdue" numeric, "template_name" "text", "source" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_last_pm              record;
  v_interval_value       integer;
  v_interval_type        text;
  v_template_name        text;
  v_source               text;
  v_is_overdue           boolean := false;
  v_days_overdue         integer;
  v_hours_overdue        numeric;
  v_equipment_hours      numeric;
  v_equipment_org_id     uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT e.organization_id INTO v_equipment_org_id
  FROM public.equipment e
  WHERE e.id = p_equipment_id
    AND service_passport.service_tag_team_access(e.organization_id,e.team_id,e.id);

  IF v_equipment_org_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = v_equipment_org_id
      AND user_id = auth.uid()
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Access denied: not an active member of this organization'
      USING ERRCODE = '42501';
  END IF;

  SELECT pm.completed_at,
         pm.equipment_working_hours_at_completion
  INTO v_last_pm
  FROM public.preventative_maintenance pm
  WHERE pm.equipment_id = p_equipment_id
    AND pm.status = 'completed'
    AND pm.completed_at IS NOT NULL
  ORDER BY pm.completed_at DESC
  LIMIT 1;

  IF v_last_pm IS NULL THEN
    RETURN;
  END IF;

  SELECT r.interval_value, r.interval_type, r.template_name, r.source
  INTO v_interval_value, v_interval_type, v_template_name, v_source
  FROM public.resolve_effective_pm_interval_policy(p_equipment_id) r
  LIMIT 1;

  IF v_interval_value IS NULL THEN
    RETURN;
  END IF;

  IF v_interval_type = 'days' THEN
    v_days_overdue := (now()::date - v_last_pm.completed_at::date) - v_interval_value;
    v_is_overdue := v_days_overdue > 0;

  ELSIF v_interval_type = 'hours' THEN
    SELECT working_hours INTO v_equipment_hours
    FROM public.equipment WHERE id = p_equipment_id;

    IF v_equipment_hours IS NOT NULL AND v_last_pm.equipment_working_hours_at_completion IS NOT NULL THEN
      v_hours_overdue := v_equipment_hours
                         - v_last_pm.equipment_working_hours_at_completion
                         - v_interval_value;
      v_is_overdue := v_hours_overdue > 0;
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    p_equipment_id,
    v_last_pm.completed_at,
    v_interval_value,
    v_interval_type,
    v_is_overdue,
    v_days_overdue,
    v_hours_overdue,
    v_template_name,
    v_source;
END;
$$;

-- Guard the identity approved for release. A reassignment or correction
-- requires cancelling the schedule first. Unrelated live work can continue.
create function service_passport.guard_equipment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c service_passport.custody;
begin
  select * into c from service_passport.custody where equipment_id=old.id;
  if not found then return new; end if;
  if (c.released_at is not null and (new.team_id is distinct from old.team_id or new.working_hours is distinct from old.working_hours))
     or new.organization_id <> old.organization_id or new.id <> old.id
     or (c.acknowledged_at is not null and new.serial_number <> old.serial_number)
     or ((c.scheduled_at is not null or c.released_at is not null) and
         row(new.serial_number,new.manufacturer,new.model,new.customer_id)
          is distinct from row(old.serial_number,old.manufacturer,old.model,old.customer_id))
     or (c.released_at is not null and new.status <> 'inactive') then
    raise exception 'Cannot change the identity of a scheduled or released tag';
  end if;
  return new;
end $$;
create trigger protect_service_tag before update on public.equipment
for each row execute function service_passport.guard_equipment();

-- Allow the releasing shop to finish existing tickets privately, but refuse
-- new service against an archived machine even through stale or offline forms.
create function service_passport.guard_new_work()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and new.equipment_id=old.equipment_id then return new; end if;
  if exists (select 1 from service_passport.custody c where c.equipment_id=new.equipment_id
             and (c.released_at is not null or c.scheduled_at<=clock_timestamp())) then
    raise exception 'This equipment is no longer tracked by the shop';
  end if;
  return new;
end $$;
create trigger check_service_custody before insert or update of equipment_id on public.work_orders
for each row execute function service_passport.guard_new_work();
create trigger check_service_custody before insert or update of equipment_id on public.work_order_equipment
for each row execute function service_passport.guard_new_work();

create function service_passport.notify_admins(org uuid, equipment uuid, heading text, body text)
returns void language sql set search_path = '' as $$
  insert into public.notifications(organization_id,user_id,type,title,message,data)
  select org, m.user_id, 'general', heading, body,
    jsonb_build_object('equipment_id',equipment,'organization_id',org, 'url','/dashboard/equipment/'||equipment)
  from public.organization_members m
  where m.organization_id=org and m.role in ('owner','admin') and m.status='active'
$$;

-- Build only structured, machine-specific fields. Never copy a work order,
-- title, cost description, checklist text or other user-authored narrative.
create function service_passport.finish_release(target uuid)
returns void language plpgsql set search_path = '' as $$
declare
  c service_passport.custody;
  e public.equipment;
  cutoff timestamptz;
  snapshot jsonb;
  unfinished integer;
  final_hours numeric;
begin
  select * into c from service_passport.custody where equipment_id=target for update;
  cutoff := c.scheduled_at;
  if cutoff is null or cutoff > clock_timestamp() or c.released_at is not null then return; end if;
  select * into strict e from public.equipment where id=target and organization_id=c.organization_id for update;
  if row(c.reviewed_serial,c.reviewed_make,c.reviewed_model,c.reviewed_customer)
      is distinct from row(e.serial_number,e.manufacturer,e.model,e.customer_id) then
    raise exception 'The reviewed machine identity changed';
  end if;

  select h.old_hours into final_hours from public.equipment_working_hours_history h
  where h.equipment_id=target and h.created_at>cutoff order by h.created_at limit 1;
  if not found then final_hours := e.working_hours; end if;

  select jsonb_build_object(
    'make', e.manufacturer, 'model', e.model, 'serialEnding', right(btrim(e.serial_number),4),
    'since', c.tracked_since, 'until', cutoff, 'startHours', c.start_hours, 'endHours', final_hours,
    'shop', case when c.show_shop then (select name from public.organizations where id=e.organization_id) end,
    'events', coalesce(jsonb_agg(jsonb_build_object(
      'date', (w.completed_date at time zone 'UTC')::date,
      'category', case when pm.id is not null then 'Preventive maintenance' else 'Service' end,
      'hours', coalesce(pm.equipment_working_hours_at_completion,
        (select h.new_hours from public.equipment_working_hours_history h
         where h.equipment_id=target and h.created_at<=w.completed_date order by h.created_at desc limit 1),
        case when w.equipment_id=target then w.equipment_working_hours_at_creation end),
      'pmCompleted', pm.id is not null,
      'parts', case when not exists (select 1 from public.work_order_equipment x
                  where x.work_order_id=w.id and x.equipment_id<>target)
        then coalesce((select jsonb_agg(distinct i.sku order by i.sku)
              from public.work_order_costs cost join public.inventory_items i on i.id=cost.inventory_item_id
              where cost.work_order_id=w.id and i.organization_id=e.organization_id and cost.created_at<=cutoff
                and i.sku ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{1,39}$'), '[]'::jsonb)
        else '[]'::jsonb end
    ) order by w.completed_date,w.id), '[]'::jsonb))
    into snapshot
  from public.work_orders w
  left join lateral (
    select p.id,p.equipment_working_hours_at_completion from public.preventative_maintenance p
    where p.organization_id=e.organization_id and p.equipment_id=target and p.work_order_id=w.id
      and p.status='completed' and p.completed_at<=cutoff order by p.completed_at desc limit 1
  ) pm on true
  where w.organization_id=e.organization_id
    and (w.equipment_id=target or exists (select 1 from public.work_order_equipment x
         where x.work_order_id=w.id and x.equipment_id=target and x.created_at<=cutoff))
    and w.status='completed' and w.completed_date between c.tracked_since and cutoff
    and w.created_date<=cutoff
    and not exists (select 1 from public.work_order_status_history h
                    where h.work_order_id=w.id and h.new_status='completed' and h.created_at>cutoff);

  select count(*) into unfinished from public.work_orders w
  where w.organization_id=e.organization_id and w.created_date<=cutoff
    and (w.equipment_id=target or exists (select 1 from public.work_order_equipment x
         where x.work_order_id=w.id and x.equipment_id=target and x.created_at<=cutoff))
    and (w.status not in ('completed','cancelled') or w.completed_date>cutoff
      or exists (select 1 from public.work_order_status_history h
                 where h.work_order_id=w.id and h.new_status='completed' and h.created_at>cutoff));

  update public.equipment set status='inactive' where id=target and organization_id=c.organization_id;
  update service_passport.custody set chapter=snapshot,released_at=cutoff,scheduled_at=null
  where equipment_id=target;
  if unfinished>0 then
    perform service_passport.notify_admins(e.organization_id,target,'Open work excluded from service passport',
      format('%s had %s unfinished work order(s) at release. Review them in the archived record.',e.name,unfinished));
  end if;
end $$;

create function service_passport.run_due_releases()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select equipment_id from service_passport.custody
           where scheduled_at<=now() order by scheduled_at limit 100 for update skip locked
  loop
    begin
      perform service_passport.finish_release(r.equipment_id);
    exception when others then
      raise warning 'Scheduled service release failed for % [%]',r.equipment_id,sqlstate;
    end;
  end loop;
  delete from service_passport.verifications where expires_at<now();
  delete from service_passport.requests where requested_at<now()-interval '1 day';
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('service-passport-releases','* * * * *','select service_passport.run_due_releases()');
  end if;
end $$;

-- Dashboard operations always target the local equipment row, never its
-- successor. A former team member with a bookmark can only get the exit state.
create function service_passport.manage_service_tag(
  target uuid, org uuid, action text, due timestamptz, since_time timestamptz,
  approved boolean, customer_approved boolean, badge boolean, expected_due timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.equipment;
  c service_passport.custody;
  started timestamptz;
  initial_hours numeric;
  admin boolean := public.is_org_admin(auth.uid(),org);
  prior jsonb;
begin
  if auth.uid() is null or not public.is_org_member(auth.uid(),org) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if action is distinct from 'status' then
    if not admin then raise exception 'Administrator required' using errcode='42501'; end if;
    perform pg_advisory_xact_lock(hashtextextended(target::text,0));
    perform 1 from service_passport.custody where equipment_id=target for update;
    perform 1 from public.equipment where id=target and organization_id=org for update;
  end if;
  select * into e from public.equipment where id=target and organization_id=org;
  if not found or not (public.is_org_operational_admin(auth.uid(),org) or exists (
    select 1 from public.team_members m join public.teams t on t.id=m.team_id
    where m.team_id=e.team_id and t.organization_id=org and m.user_id=auth.uid()
  )) then raise exception 'Access denied' using errcode='42501'; end if;
  select * into c from service_passport.custody where equipment_id=target;
  if action='status' then
    if c.scheduled_at<=clock_timestamp() then
      perform service_passport.finish_release(target);
      select * into c from service_passport.custody where equipment_id=target;
    end if;
    if c.released_at is not null and not admin then return jsonb_build_object('state','archived'); end if;
    select coalesce(jsonb_agg(chapter order by released_at),'[]'::jsonb) into prior
    from service_passport.custody where tag_id=c.tag_id and released_at<=coalesce(c.released_at,clock_timestamp());
    return jsonb_build_object('state',case when c.released_at is not null then 'archived'
                                    when c.scheduled_at is not null then 'scheduled' else 'active' end,
      'due',c.scheduled_at, 'since',coalesce(c.tracked_since,
         (select min(s.scanned_at) from public.scans s where s.equipment_id=e.id),e.created_at),
      'claimed',c.claimed_by is not null,'customer',e.customer_id is not null,
      'badge',coalesce(c.show_shop,false),'chapters',prior);
  end if;
  if c.released_at is not null or c.scheduled_at<=clock_timestamp()
    or c.scheduled_at is distinct from expected_due then raise exception 'Release state changed. Refresh and try again.'; end if;
  if action='cancel' and c.scheduled_at is not null then
    if c.claimed_by is null then
      delete from service_passport.custody where equipment_id=target;
    else
      update service_passport.custody set scheduled_at=null,scheduled_by=null where equipment_id=target;
    end if;
    return jsonb_build_object('state','active');
  end if;
  if action is null or action not in ('schedule','release') or approved is not true
     or (e.customer_id is not null and customer_approved is not true) then
    raise exception 'Confirm permission to release this service history';
  end if;
  if right(btrim(e.serial_number),4) !~ '^[a-zA-Z0-9]{4}$' then
    raise exception 'The serial must end in four letters or digits';
  end if;
  if action='schedule' and (due is null or due<=clock_timestamp() or not isfinite(due)) then
    raise exception 'Select a future release time';
  end if;
  started := case when c.claimed_by is not null then c.tracked_since else since_time end;
  if started is null or started>clock_timestamp() or not isfinite(started) then
    raise exception 'Confirm the date the tag was placed';
  end if;
  select old_hours into initial_hours from public.equipment_working_hours_history
    where equipment_id=target and created_at>=started order by created_at limit 1;
  -- A current reading is not evidence of the reading on the placement date.
  if not found then
    select new_hours into initial_hours from public.equipment_working_hours_history
    where equipment_id=target and created_at<=started order by created_at desc limit 1;
  end if;
  insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,start_hours,
      scheduled_at,scheduled_by,reviewed_serial,reviewed_make,reviewed_model,reviewed_customer,show_shop)
    values (target,coalesce(c.tag_id,target),org,started,initial_hours,
      case when action='release' then clock_timestamp() else due end,auth.uid(),
      e.serial_number,e.manufacturer,e.model,e.customer_id,coalesce(badge,false))
    on conflict(equipment_id) do update set scheduled_at=excluded.scheduled_at,scheduled_by=excluded.scheduled_by,
      tracked_since=excluded.tracked_since,
      start_hours=case when c.claimed_by is null then excluded.start_hours else c.start_hours end,
      reviewed_serial=e.serial_number,reviewed_make=e.manufacturer,reviewed_model=e.model,
      reviewed_customer=e.customer_id,show_shop=excluded.show_shop;
  if action='release' then perform service_passport.finish_release(target); end if;
  return jsonb_build_object('state',case when action='release' then 'archived' else 'scheduled' end);
end $$;

-- Anonymous scans can learn only the gate state. The failed count is shared
-- across all aliases and sessions. Return failures normally to commit them.
create function service_passport.resolve_service_tag(sticker uuid, suffix text, history_only boolean)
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
  select * into c from service_passport.custody where tag_id=tag and released_at is null;
  if c.scheduled_at<=clock_timestamp() then
    perform service_passport.finish_release(c.equipment_id);
    select * into c from service_passport.custody where tag_id=tag and released_at is null;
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

create function service_passport.claim_service_tag(sticker uuid, org uuid, proof uuid, accepted boolean)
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
  select * into last_record from service_passport.custody where tag_id=tag order by released_at desc nulls first limit 1 for update;
  if last_record.released_at is null or last_record.organization_id=org then
    raise exception 'This tag is unavailable to this organization';
  end if;
  delete from service_passport.verifications where equipment_id=last_record.equipment_id
    and user_id=auth.uid() and token=proof and expires_at>clock_timestamp();
  if not found then raise exception 'Verify the serial again' using errcode='42501'; end if;
  hours := (last_record.chapter->>'endHours')::numeric;
  insert into public.equipment(organization_id,name,manufacturer,model,serial_number,working_hours,location,installation_date)
    values(org,concat_ws(' ',last_record.reviewed_make,last_record.reviewed_model),last_record.reviewed_make,
      last_record.reviewed_model,last_record.reviewed_serial,hours,'',current_date) returning id into next_id;
  insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,start_hours,claimed_by,acknowledged_at)
    values(next_id,tag,org,clock_timestamp(),hours,auth.uid(),clock_timestamp());
  return next_id;
end $$;

-- Use a verified account so a stranger cannot type someone else's address.
create function service_passport.request_equipment_access(sticker uuid, requested_role text)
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

revoke execute on all functions in schema service_passport from public, anon, authenticated;
-- Only the four entrypoints and the team policy predicate may run as clients.
-- rpc-anon-grant-allowed: resolve_service_tag
-- rpc-authenticated-grant-allowed: resolve_service_tag
-- rpc-authenticated-grant-allowed: manage_service_tag
-- rpc-authenticated-grant-allowed: request_equipment_access
-- rpc-authenticated-grant-allowed: claim_service_tag
-- rpc-authenticated-grant-allowed: service_tag_team_access
GRANT EXECUTE ON FUNCTION service_passport.resolve_service_tag(uuid,text,boolean) TO anon;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION service_passport.resolve_service_tag(uuid,text,boolean) TO authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION service_passport.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz) TO authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION service_passport.claim_service_tag(uuid,uuid,uuid,boolean) TO authenticated;
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION service_passport.request_equipment_access(uuid,text) TO authenticated;
-- rpc-allowlist: rlsPredicateHelpers
GRANT EXECUTE ON FUNCTION service_passport.service_tag_team_access(uuid,uuid,uuid) TO authenticated;

create function public.resolve_service_tag(p_tag uuid,p_suffix text default null,p_history boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select service_passport.resolve_service_tag(p_tag,p_suffix,p_history)
$$;
create function public.manage_service_tag(p_equipment uuid,p_org uuid,p_action text default 'status',
  p_due timestamptz default null,p_since timestamptz default null,p_approved boolean default false,
  p_customer_approved boolean default false,p_badge boolean default false,p_expected_due timestamptz default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select service_passport.manage_service_tag(p_equipment,p_org,p_action,p_due,p_since,p_approved,p_customer_approved,p_badge,p_expected_due)
$$;
create function public.claim_service_tag(p_tag uuid,p_org uuid,p_proof uuid,p_accepted boolean)
returns uuid language sql security invoker set search_path = '' as $$
  select service_passport.claim_service_tag(p_tag,p_org,p_proof,p_accepted)
$$;
create function public.request_equipment_access(p_tag uuid,p_role text)
returns void language sql security invoker set search_path = '' as $$
  select service_passport.request_equipment_access(p_tag,p_role)
$$;
revoke execute on function public.resolve_service_tag(uuid,text,boolean),
 public.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz),
 public.claim_service_tag(uuid,uuid,uuid,boolean), public.request_equipment_access(uuid,text) from public,anon,authenticated;
-- rpc-allowlist: anonPublicRpc
GRANT EXECUTE ON FUNCTION public.resolve_service_tag(uuid,text,boolean) TO anon;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.resolve_service_tag(uuid,text,boolean) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.claim_service_tag(uuid,uuid,uuid,boolean) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.request_equipment_access(uuid,text) TO authenticated;
notify pgrst, 'reload schema';
