-- The request used to be just a one-day notification throttle. Keep the
-- throttle even after review. Old requests have no role and cannot be granted.
alter table service_passport.requests
  add column review_id uuid unique,
  add column requested_role public.team_member_role check (requested_role in ('viewer','requestor')),
  add column requested_org uuid,
  add column requested_team uuid,
  add column requested_customer uuid,
  add column email_hash bytea;

-- Remove pending requests when their account is removed. Ignore expired
-- throttle entries for users already deleted before this migration.
delete from service_passport.requests r where not exists (select 1 from auth.users u where u.id=r.user_id);
alter table service_passport.requests add constraint requests_user_fk
  foreign key(user_id) references auth.users(id) on delete cascade;

alter table service_passport.custody add column share_inspection boolean not null default false;

-- Project the release date into the fleet for filtering before pagination.
-- The private chapter remains in custody. Ordinary inactive equipment is distinct.
alter table public.equipment add column service_released_at timestamptz;
update public.equipment e set service_released_at=c.released_at
from service_passport.custody c where c.equipment_id=e.id and c.released_at is not null;

create function service_passport.check_archive_date()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.service_released_at is distinct from
     (select c.released_at from service_passport.custody c where c.equipment_id=new.id and c.organization_id=new.organization_id)
  then raise exception 'Only a service tag release can archive equipment' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function service_passport.check_archive_date() from public,anon,authenticated;
create trigger check_archive_date before insert or update of service_released_at on public.equipment
for each row execute function service_passport.check_archive_date();

-- Only six documented rating codes may leave the shop. Ignore unknown
-- conditions and legacy malformed JSON rather than stopping a scheduled release.
create function service_passport.inspection_counts(items jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(items)='string' then
    begin
      items := (items#>>'{}')::jsonb;
    exception when invalid_text_representation then return null;
    end;
  end if;
  if jsonb_typeof(items) is distinct from 'array' then return null; end if;
  return (select jsonb_object_agg(rating,total) from (
    select item->>'condition' as rating,count(*) as total from jsonb_array_elements(items) item
    where item->>'condition' in ('1','2','3','4','5','6') group by 1
  ) counts);
end $$;
revoke all on function service_passport.inspection_counts(jsonb) from public,anon,authenticated;

create or replace function service_passport.finish_release(target uuid)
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
      'inspection',case when c.share_inspection then service_passport.inspection_counts(pm.checklist_data) end,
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
    select p.id,p.equipment_working_hours_at_completion,p.checklist_data from public.preventative_maintenance p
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

  update service_passport.custody set chapter=snapshot,released_at=cutoff,scheduled_at=null
  where equipment_id=target;
  update public.equipment set status='inactive',service_released_at=cutoff
  where id=target and organization_id=c.organization_id;
  delete from service_passport.requests where equipment_id=target;
  if unfinished>0 then
    perform service_passport.notify_admins(e.organization_id,target,'Open work excluded from service passport',
      format('%s had %s unfinished work order(s) at release. Review them in the archived record.',e.name,unfinished));
  end if;
end $$;

create or replace function service_passport.run_due_releases()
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
  delete from service_passport.requests where requested_at<now()-interval '30 days'
    or (review_id is null and requested_at<now()-interval '1 day');
end $$;

-- The new optional parameter defaults off for old clients and existing schedules.
drop function public.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz);
drop function service_passport.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz);

create or replace function service_passport.manage_service_tag(
  target uuid, org uuid, action text, due timestamptz, since_time timestamptz,
  approved boolean, customer_approved boolean, badge boolean, expected_due timestamptz, inspection boolean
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
      'badge',coalesce(c.show_shop,false),'inspection',c.share_inspection,'chapters',prior);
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
      scheduled_at,scheduled_by,reviewed_serial,reviewed_make,reviewed_model,reviewed_customer,show_shop,share_inspection)
    values (target,coalesce(c.tag_id,target),org,started,initial_hours,
      case when action='release' then clock_timestamp() else due end,auth.uid(),
      e.serial_number,e.manufacturer,e.model,e.customer_id,coalesce(badge,false),coalesce(inspection,false))
    on conflict(equipment_id) do update set scheduled_at=excluded.scheduled_at,scheduled_by=excluded.scheduled_by,
      tracked_since=excluded.tracked_since,
      start_hours=case when c.claimed_by is null then excluded.start_hours else c.start_hours end,
      reviewed_serial=e.serial_number,reviewed_make=e.manufacturer,reviewed_model=e.model,
      reviewed_customer=e.customer_id,show_shop=excluded.show_shop,share_inspection=excluded.share_inspection;
  if action='release' then perform service_passport.finish_release(target); end if;
  return jsonb_build_object('state',case when action='release' then 'archived' else 'scheduled' end);
end $$;

create or replace function public.manage_service_tag(p_equipment uuid,p_org uuid,p_action text default 'status',
  p_due timestamptz default null,p_since timestamptz default null,p_approved boolean default false,
  p_customer_approved boolean default false,p_badge boolean default false,p_expected_due timestamptz default null,p_inspection boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select service_passport.manage_service_tag(p_equipment,p_org,p_action,p_due,p_since,p_approved,p_customer_approved,p_badge,p_expected_due,p_inspection)
$$;

revoke all on function service_passport.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz,boolean),
 public.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz,boolean) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: manage_service_tag
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION service_passport.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz,boolean) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.manage_service_tag(uuid,uuid,text,timestamptz,timestamptz,boolean,boolean,boolean,timestamptz,boolean) TO authenticated;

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
  if service_passport.service_tag_team_access(e.organization_id,e.team_id,e.id) then return; end if;
  insert into service_passport.requests as r
    (user_id,equipment_id,review_id,requested_role,requested_org,requested_team,requested_customer,email_hash)
  values(auth.uid(),e.id,gen_random_uuid(),requested_role::public.team_member_role,e.organization_id,e.team_id,e.customer_id,
         sha256(convert_to(email_address,'UTF8')))
  on conflict(user_id,equipment_id) do update set requested_at=now(),review_id=excluded.review_id,
    requested_role=excluded.requested_role,requested_org=excluded.requested_org,requested_team=excluded.requested_team,
    requested_customer=excluded.requested_customer,email_hash=excluded.email_hash
    where r.requested_at<=now()-interval '1 day';
  if found then
    perform service_passport.notify_admins(e.organization_id,e.id,'Equipment access requested',
      format('Review a %s request for %s. Verify the person and the assigned team before approving.',requested_role,e.name));
  end if;
end $$;

-- Reviewers cannot supply the recipient or choose a more powerful role.
-- The expected team is what the administrator actually saw in the dialog.
create function service_passport.review_equipment_access(
  org uuid, target uuid, action text, request_id uuid, expected_team uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r service_passport.requests;
  e public.equipment;
  person public.organization_members;
  crew public.teams;
begin
  if not public.is_org_admin(auth.uid(),org) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if action='list' then
    return coalesce((select jsonb_agg(jsonb_build_object(
        'id',q.review_id,'role',q.requested_role,'requestedAt',q.requested_at,'email',u.email,
        'equipmentId',m.id,'machine',m.name,'teamId',t.id,'team',t.name,
        'blocked',case
          when m.customer_id is distinct from q.requested_customer
            or (q.requested_team is not null and t.id is distinct from q.requested_team)
            then 'The machine changed teams or customers. Ask for a new request.'
          when t.id is null then 'Assign this machine to a customer team before approving.'
          when om.id is not null and (om.status<>'active' or om.role<>'member')
            then 'Review the existing organization role in Members.'
          when tm.id is not null then 'This person already has a role on this team.'
          end
      ) order by q.requested_at,q.review_id)
      from service_passport.requests q
      join public.equipment m on m.id=q.equipment_id and m.organization_id=org
      join auth.users u on u.id=q.user_id and u.email_confirmed_at is not null
        and sha256(convert_to(u.email,'UTF8'))=q.email_hash
      left join public.teams t on t.id=m.team_id and t.organization_id=org
      left join public.organization_members om on om.user_id=u.id and om.organization_id=org
      left join public.team_members tm on tm.user_id=u.id and tm.team_id=t.id
      where (target is null or m.id=target) and q.requested_org=org and q.review_id is not null
        and q.requested_at>clock_timestamp()-interval '30 days' and m.service_released_at is null
        and not exists (select 1 from service_passport.custody c
          where c.equipment_id=m.id and c.scheduled_at<=clock_timestamp())
    ),'[]'::jsonb);
  end if;
  if action is null or action not in ('approve','decline') or target is null or request_id is null then
    raise exception 'Select a request and a decision';
  end if;
  select * into e from public.equipment where id=target and organization_id=org for update;
  if not found or e.service_released_at is not null or exists (
    select 1 from service_passport.custody c where c.equipment_id=target and c.scheduled_at<=clock_timestamp()
  ) then raise exception 'This machine is unavailable'; end if;
  select * into r from service_passport.requests q where q.review_id=request_id and q.requested_org=org and q.equipment_id=target
    and q.requested_at>clock_timestamp()-interval '30 days' for update;
  if not found then raise exception 'Request expired or already reviewed'; end if;
  if action='approve' then
    if expected_team is null or expected_team is distinct from e.team_id
       or (r.requested_team is not null and r.requested_team<>expected_team)
       or r.requested_customer is distinct from e.customer_id
       or r.requested_role is null or r.requested_role not in ('viewer','requestor') then
      raise exception 'Check the assigned team and request';
    end if;
    select * into strict crew from public.teams where id=expected_team and organization_id=org for share;
    perform 1 from auth.users u where u.id=r.user_id and u.email_confirmed_at is not null
      and sha256(convert_to(u.email,'UTF8'))=r.email_hash for share;
    if not found then raise exception 'Verified account changed'; end if;
    select * into person from public.organization_members where organization_id=org and user_id=r.user_id for update;
    if not found then
      insert into public.organization_members(organization_id,user_id,role,status,access_source)
      values(org,r.user_id,'member','active','manual');
    elsif person.status<>'active' or person.role<>'member' then
      raise exception 'Existing membership requires manual review';
    end if;
    -- A unique constraint prevents overwriting an intervening role assignment.
    insert into public.team_members(team_id,user_id,role) values(crew.id,r.user_id,r.requested_role);
    insert into public.notifications(organization_id,user_id,type,title,message,data)
    values(org,r.user_id,'general','Equipment access approved',
      format('You have %s access to the equipment on %s.',r.requested_role,crew.name),
      jsonb_build_object('equipment_id',e.id,'organization_id',org,'url','/dashboard/equipment/'||e.id));
  end if;
  update service_passport.requests set review_id=null,requested_role=null,requested_org=null,requested_team=null,
    requested_customer=null,email_hash=null where review_id=request_id;
  return '[]'::jsonb;
end $$;
create function public.review_equipment_access(p_org uuid,p_equipment uuid default null,
  p_action text default 'list',p_request uuid default null,p_team uuid default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select service_passport.review_equipment_access(p_org,p_equipment,p_action,p_request,p_team)
$$;
revoke all on function service_passport.review_equipment_access(uuid,uuid,text,uuid,uuid),
  public.review_equipment_access(uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: review_equipment_access
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION service_passport.review_equipment_access(uuid,uuid,text,uuid,uuid) TO authenticated;
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.review_equipment_access(uuid,uuid,text,uuid,uuid) TO authenticated;

-- A customer whose only team roles are viewer or requestor may not browse
-- another customer's teams or directory via the organization membership.
create function service_passport.customer_directory_access(org uuid, team uuid, customer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_org_operational_admin(auth.uid(),org) or coalesce((
    select bool_or(m.role in ('owner','manager','technician') or t.id=team or t.customer_id=customer)
    from public.team_members m join public.teams t on t.id=m.team_id
    where t.organization_id=org and m.user_id=auth.uid()
  ), false)
$$;
revoke all on function service_passport.customer_directory_access(uuid,uuid,uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: customer_directory_access
-- rpc-allowlist: rlsPredicateHelpers
GRANT EXECUTE ON FUNCTION service_passport.customer_directory_access(uuid,uuid,uuid) TO authenticated;
alter policy teams_select_consolidated on public.teams to authenticated
using ((public.is_org_member((select auth.uid()),organization_id)
  or public.is_org_operational_admin((select auth.uid()),organization_id))
  and service_passport.customer_directory_access(organization_id,id,null));
alter policy customers_members_select on public.customers to authenticated
using (public.is_org_member((select auth.uid()),organization_id)
  and service_passport.customer_directory_access(organization_id,null,id));

notify pgrst, 'reload schema';
