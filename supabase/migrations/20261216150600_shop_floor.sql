-- Opt in per machine. Keep equipment/team/template policies authoritative.
-- A draft is private planning data until an administrator actually submits it.
create schema if not exists shop_floor;
revoke all on schema shop_floor from public, anon, authenticated;
grant usage on schema shop_floor to authenticated;

create table shop_floor.pm_settings (
  equipment_id uuid primary key references public.equipment(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  template_id uuid not null,
  configured_by uuid not null,
  configured_at timestamptz not null default now(),
  paused boolean not null default false,
  baseline_date date not null,
  baseline_hours numeric,
  baseline_pm_id uuid,
  extra_type text check (extra_type in ('days','hours')),
  extra_value integer check (extra_value between 1 and 100000),
  check ((extra_type is null) = (extra_value is null))
);
create index pm_settings_by_shop on shop_floor.pm_settings(organization_id);
create table shop_floor.pm_drafts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  template_id uuid not null,
  cycle text not null,
  created_at timestamptz not null default now(),
  title text not null,
  description text not null,
  work_order_id uuid references public.work_orders(id) on delete cascade,
  unique (organization_id, equipment_id, template_id, cycle)
);
create unique index one_pm_draft_per_machine on shop_floor.pm_drafts(equipment_id) where work_order_id is null;
create index pm_draft_ticket on shop_floor.pm_drafts(work_order_id);
alter table shop_floor.pm_settings enable row level security;
alter table shop_floor.pm_drafts enable row level security;
revoke all on all tables in schema shop_floor from public, anon, authenticated;

-- Re-evaluate on cron, on review and immediately before issue. Both an hour
-- crossing and a calendar deadline belong to one cycle of the same checklist.
create function shop_floor.refresh_pm(target uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  e public.equipment;
  cfg shop_floor.pm_settings;
  checklist public.pm_checklist_templates;
  last_pm public.preventative_maintenance;
  policy record;
  due_on date;
  due_meter numeric;
  last_day date;
  last_meter numeric;
  window_key text;
  threshold_days integer;
  threshold_hours integer;
  reason text;
  existing uuid;
  pending shop_floor.pm_drafts;
  hold text;
begin
  select * into cfg from shop_floor.pm_settings where equipment_id=target for update;
  select * into e from public.equipment where id=target;
  if not found then return null; end if;
  if cfg.organization_id is distinct from e.organization_id and cfg.equipment_id is not null then
    return null;
  end if;
  select * into policy from public.resolve_effective_pm_interval_policy(target);
  select * into checklist from public.pm_checklist_templates t
  where t.id=e.default_pm_template_id and (t.organization_id=e.organization_id or t.organization_id is null);
  select * into last_pm from public.preventative_maintenance p
  where p.organization_id=e.organization_id and p.equipment_id=target and p.status='completed'
    and p.completed_at is not null and p.template_id=checklist.id
  order by p.completed_at desc,p.id limit 1;

  last_day := coalesce((last_pm.completed_at at time zone 'UTC')::date,
                       case when cfg.template_id=checklist.id and cfg.baseline_pm_id is null then cfg.baseline_date end, (now() at time zone 'UTC')::date);
  last_meter := coalesce(last_pm.equipment_working_hours_at_completion,
      case when cfg.template_id=checklist.id and cfg.baseline_pm_id is not distinct from last_pm.id
        then cfg.baseline_hours end, case when last_pm.id is null and cfg.template_id is distinct from checklist.id then e.working_hours end);
  window_key := coalesce(last_pm.id::text,'first');
  if policy.interval_type='days' then
    threshold_days := policy.interval_value;
    if cfg.extra_type='hours' then threshold_hours := cfg.extra_value; end if;
  elsif policy.interval_type='hours' then
    threshold_hours := policy.interval_value;
    if cfg.extra_type='days' then threshold_days := cfg.extra_value; end if;
  end if;

  if e.status <> 'active' or not service_passport.is_live_equipment(target) then
    hold := 'inactive';
  elsif checklist.id is null or jsonb_typeof(checklist.template_data) is distinct from 'array' or checklist.template_data='[]'::jsonb then
    hold := 'template';
  elsif exists (select 1 from jsonb_array_elements(checklist.template_data) i
                where jsonb_typeof(i->'id') is distinct from 'string' or jsonb_typeof(i->'title') is distinct from 'string'
                   or jsonb_typeof(i->'section') is distinct from 'string') then
    hold := 'template';
  elsif policy.interval_value is null or policy.interval_value not between 1 and 100000 then
    hold := 'interval';
  elsif cfg.template_id is not null and cfg.template_id <> checklist.id then
    hold := 'changed';
  elsif cfg.paused then
    hold := 'paused';
  end if;

  if threshold_days between 1 and 100000 then due_on := last_day + threshold_days; end if;
  due_meter := last_meter + threshold_hours;
  if due_on <= (now() at time zone 'UTC')::date then
    reason := 'Calendar service due ' || due_on;
  end if;
  if e.working_hours >= due_meter then
    reason := concat_ws('. ',reason,'Meter service due at '||trim_scale(due_meter)||' h');
  end if;

  if cfg.equipment_id is not null and hold is null then
    select w.id into existing from public.work_orders w
    where w.organization_id=e.organization_id and w.status not in ('completed','cancelled')
      and (w.equipment_id=target or exists (select 1 from public.work_order_equipment x where x.work_order_id=w.id and x.equipment_id=target))
      and (exists (select 1 from public.preventative_maintenance p where p.work_order_id=w.id and p.equipment_id=target
                    and (p.template_id=checklist.id or p.template_id is null) and p.status<>'cancelled')
        or (w.has_pm and not exists (select 1 from public.preventative_maintenance p where p.work_order_id=w.id)))
    order by w.created_date desc limit 1;
    if existing is null then
      select d.work_order_id into existing from shop_floor.pm_drafts d
      where d.organization_id=e.organization_id and d.equipment_id=target and d.template_id=checklist.id and d.cycle=window_key;
    end if;
  end if;

  -- Never let a stale approval submit work for a different template, completed
  -- service, corrected meter, disabled policy or released machine.
  delete from shop_floor.pm_drafts d where d.equipment_id=target and d.organization_id=e.organization_id
    and d.work_order_id is null and (cfg.equipment_id is null or hold is not null or reason is null or existing is not null
      or d.cycle<>window_key or d.template_id is distinct from checklist.id or d.description<>reason);
  if cfg.equipment_id is not null and hold is null and existing is null and reason is not null then
    insert into shop_floor.pm_drafts (organization_id,equipment_id,template_id,cycle,title,description)
      values(e.organization_id,target,checklist.id,window_key,left(checklist.name||' · '||e.name,150),reason)
    on conflict do nothing;
    select * into pending from shop_floor.pm_drafts d where d.equipment_id=target and d.organization_id=e.organization_id
      and d.work_order_id is null;
  end if;
  return jsonb_build_object(
    'equipmentId',target, 'equipmentName',e.name,'templateId',checklist.id,'template',checklist.name,
    'configured',cfg.equipment_id is not null,'paused',coalesce(cfg.paused,false),'hold',hold,
    'intervalType',policy.interval_type,'intervalValue',policy.interval_value,
    'extraValue',case when cfg.extra_type<>policy.interval_type then cfg.extra_value end,
    'lastPmId',last_pm.id,'meterFromHistory',last_pm.equipment_working_hours_at_completion is not null,
    'serviceDue',reason is not null,'lastDate',last_day,'lastHours',last_meter,'fromHistory',last_pm.id is not null,
    'dueDate',due_on,'dueHours',due_meter,'meter',e.working_hours,'workOrderId',existing,
    'draftId',pending.id,'title',pending.title,'description',pending.description
  );
end $$;

-- A failure on one machine must not stop the rest of the shop.
create function shop_floor.run_due_pm()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select equipment_id from shop_floor.pm_settings where not paused
           order by equipment_id for update skip locked
  loop
    begin
      perform shop_floor.refresh_pm(r.equipment_id);
    exception when others then
      raise warning 'PM evaluation failed for % [%]',r.equipment_id,sqlstate;
    end;
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('shop-floor-pm','*/15 * * * *','select shop_floor.run_due_pm()');
  end if;
end $$;

create function shop_floor.manage_pm_drafts(org uuid, action text, target uuid, params jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.equipment;
  info jsonb;
  r record;
  result jsonb := '[]';
  new_id uuid;
  pm_template uuid;
  items jsonb;
  initial_date date;
  initial_hours numeric;
  second_interval integer;
begin
  if auth.uid() is null or not public.is_org_admin(auth.uid(),org) then
    raise exception 'Only shop owners and administrators can manage automatic maintenance' using errcode='42501';
  end if;
  if action='inbox' then
    for r in select s.equipment_id from shop_floor.pm_settings s
             where s.organization_id=org and not s.paused order by s.equipment_id
    loop
      info := shop_floor.refresh_pm(r.equipment_id);
      if info->>'draftId' is not null then result := result || jsonb_build_array(info); end if;
    end loop;
    return result;
  end if;

  if target is null then raise exception 'A machine is required'; end if;
  -- Serialize first-time enrollment and submissions, including two browser tabs.
  perform pg_advisory_xact_lock(hashtextextended(target::text,1));
  select * into e from public.equipment where id=target and organization_id=org for share;
  if not found then raise exception 'Machine unavailable' using errcode='42501'; end if;
  info := shop_floor.refresh_pm(target);
  if info is null then raise exception 'Machine unavailable' using errcode='42501'; end if;
  if action='status' then return info; end if;
  if action='save' then
    if coalesce(info->>'hold','') not in ('','paused','changed')
      or (params->>'lastPmId')::uuid is distinct from (info->>'lastPmId')::uuid
      or (params->>'templateId')::uuid is distinct from e.default_pm_template_id
      or params->>'intervalType' is distinct from info->>'intervalType'
      or (params->>'intervalValue')::integer is distinct from (info->>'intervalValue')::integer then
      raise exception 'Confirm current template and PM schedule';
    end if;
    initial_date := (params->>'baselineDate')::date;
    initial_hours := (params->>'baselineHours')::numeric;
    second_interval := (params->>'extraValue')::integer;
    if initial_date is null or not isfinite(initial_date) or initial_date>(now() at time zone 'UTC')::date or initial_date<date '1900-01-01'
       or initial_hours < 0 or initial_hours > coalesce(e.working_hours,0)
       or (initial_hours is null and (info->>'intervalType'='hours' or second_interval is not null))
       or second_interval not between 1 and 100000 then
      raise exception 'Check the last service date, meter and interval';
    end if;
    insert into shop_floor.pm_settings(equipment_id,organization_id,template_id,configured_by,baseline_date,baseline_hours,baseline_pm_id,extra_type,extra_value)
      values(target,org,e.default_pm_template_id,auth.uid(),initial_date,initial_hours,(info->>'lastPmId')::uuid,
        case when second_interval is not null then case when info->>'intervalType'='hours' then 'days' else 'hours' end end,
        second_interval)
      on conflict(equipment_id) do update set paused=false, template_id=excluded.template_id, configured_by=auth.uid(),
        configured_at=now(),baseline_date=excluded.baseline_date,baseline_hours=excluded.baseline_hours,
        baseline_pm_id=excluded.baseline_pm_id,
        extra_type=excluded.extra_type,extra_value=excluded.extra_value;
  elsif action in ('pause','resume') then
    update shop_floor.pm_settings set paused=action='pause' where equipment_id=target and organization_id=org;
    if not found then raise exception 'No automatic schedule'; end if;
  elsif action='remove' then
    delete from shop_floor.pm_settings where equipment_id=target and organization_id=org;
  elsif action='submit' then
    if info->>'draftId' is null or (params->>'draftId')::uuid is distinct from (info->>'draftId')::uuid
       or nullif(btrim(params->>'title'),'') is null or length(params->>'title')>150
       or nullif(btrim(params->>'description'),'') is null or length(params->>'description')>2000 then
      raise exception 'This draft changed or is incomplete. Refresh the queue.';
    end if;
    pm_template := (info->>'templateId')::uuid;
    select jsonb_agg(jsonb_build_object(
        'id',i.item->>'id','title',i.item->>'title','section',i.item->>'section','description',i.item->>'description',
        'required',coalesce(i.item->>'required','true') <> 'false','condition',null,'notes','') order by i.pos)
      into items from public.pm_checklist_templates t
      cross join lateral jsonb_array_elements(t.template_data) with ordinality i(item,pos)
      where t.id=pm_template and (t.organization_id=org or t.organization_id is null);
    if items is null then raise exception 'Checklist unavailable'; end if;
    insert into public.work_orders(organization_id,equipment_id,created_by,title,description,has_pm,pm_required,
        equipment_working_hours_at_creation)
      values(org,target,auth.uid(),btrim(params->>'title'),btrim(params->>'description'),true,true,e.working_hours)
      returning id into new_id;
    insert into public.work_order_equipment(work_order_id,equipment_id,is_primary) values(new_id,target,true);
    insert into public.preventative_maintenance(work_order_id,equipment_id,organization_id,created_by,template_id,checklist_data)
      values(new_id,target,org,auth.uid(),pm_template,items);
    update shop_floor.pm_drafts set work_order_id=new_id
      where id=(info->>'draftId')::uuid and organization_id=org and equipment_id=target and work_order_id is null;
    if not found then raise exception 'This draft has already been submitted'; end if;
    return jsonb_build_object('workOrderId',new_id);
  else
    raise exception 'Unknown PM action';
  end if;
  return shop_floor.refresh_pm(target);
end $$;

revoke execute on all functions in schema shop_floor from public, anon, authenticated;
-- rpc-authenticated-grant-allowed: manage_pm_drafts
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION shop_floor.manage_pm_drafts(uuid,text,uuid,jsonb) TO authenticated;

create function public.manage_pm_drafts(p_org uuid,p_action text,p_equipment uuid default null,p_params jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select shop_floor.manage_pm_drafts(p_org,p_action,p_equipment,p_params)
$$;
revoke all on function public.manage_pm_drafts(uuid,text,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: manage_pm_drafts
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.manage_pm_drafts(uuid,text,uuid,jsonb) TO authenticated;

-- Read as the signed-in user. Only reports already visible under RLS can
-- appear. Never bring operator names, answers, notes or photos onto the tag.
create function shop_floor.machine_open_work(p_org uuid,p_equipment uuid,p_exclude uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
with machine as (
  select e.id, (public.is_org_admin(auth.uid(),p_org) or exists (
    select 1 from public.team_members tm where tm.team_id=e.team_id and tm.user_id=auth.uid()
      and tm.role in ('owner','manager','technician')
  )) as staff
  from public.equipment e where e.id=p_equipment and e.organization_id=p_org and e.status<>'inactive'
), tickets as (
  select w.id,w.title,w.status,w.priority,w.created_date,w.has_pm,w.due_date,
    case when m.staff then coalesce((
      select jsonb_agg(jsonb_build_object('title',item->>'title','condition',(item->>'condition')::int)
              order by item->>'condition' desc)
      from public.preventative_maintenance pm
      cross join lateral jsonb_array_elements(case when jsonb_typeof(pm.checklist_data)='array'
        then pm.checklist_data else '[]'::jsonb end) item
      where pm.organization_id=p_org and pm.equipment_id=m.id and pm.work_order_id=w.id
        and pm.status<>'cancelled' and item->>'condition' in ('3','4','5') and item->>'title' is not null
    ),'[]'::jsonb) else '[]'::jsonb end as flags
  from machine m join public.work_orders w on w.organization_id=p_org
  where (w.equipment_id=m.id or exists (select 1 from public.work_order_equipment x
      where x.work_order_id=w.id and x.equipment_id=m.id))
    and w.status not in ('completed','cancelled') and w.id is distinct from p_exclude
), latest as (
  select distinct on (c.template_id,a->>'item_id') c.submitted_at,c.template_snapshot,a
  from machine m join public.operator_checkin_submissions c on m.staff and c.equipment_id=m.id and c.organization_id=p_org
  cross join lateral jsonb_array_elements(case when jsonb_typeof(c.checklist_answers)='array'
      then c.checklist_answers else '[]'::jsonb end) a
  where a->>'item_id' is not null and a->>'passed' in ('true','false')
  order by c.template_id,a->>'item_id',c.submitted_at desc,c.id desc
), faults as (
  select i->>'title' as title,l.submitted_at
  from latest l cross join lateral jsonb_array_elements(case when jsonb_typeof(l.template_snapshot->'checklistItems')='array'
    then l.template_snapshot->'checklistItems' else '[]'::jsonb end) i
  where l.a->>'passed'='false' and i->>'id'=l.a->>'item_id' and i->>'title' is not null
)
select jsonb_build_object(
  'items',coalesce((select jsonb_agg(to_jsonb(t) order by case t.priority::text
      when 'high' then 1 when 'medium' then 2 else 3 end,
      t.due_date nulls last,t.created_date desc,t.id) from tickets t),'[]'::jsonb),
  'faults',coalesce((select jsonb_agg(to_jsonb(f) order by f.submitted_at desc,f.title) from faults f),'[]'::jsonb)
)
$$;
revoke all on function shop_floor.machine_open_work(uuid,uuid,uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: machine_open_work
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION shop_floor.machine_open_work(uuid,uuid,uuid) TO authenticated;

create function public.machine_open_work(p_org uuid,p_equipment uuid,p_exclude uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select shop_floor.machine_open_work(p_org,p_equipment,p_exclude)
$$;
revoke all on function public.machine_open_work(uuid,uuid,uuid) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: machine_open_work
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.machine_open_work(uuid,uuid,uuid) TO authenticated;
notify pgrst, 'reload schema';
