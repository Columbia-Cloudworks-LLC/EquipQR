-- The same user manages one crew and is only a technician on another.
-- These synthetic orders and milestones never leave the test transaction.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select ok((select 'security_invoker=true' = any(reloptions) from pg_class
  where oid = 'public.work_orders_needing_planning'::regclass), 'the planning view preserves caller RLS');
select ok(has_table_privilege('authenticated', 'public.work_orders_needing_planning', 'SELECT')
  and not has_table_privilege('authenticated', 'public.work_orders_needing_planning', 'INSERT,UPDATE,DELETE')
  and not has_table_privilege('anon', 'public.work_orders_needing_planning', 'SELECT'),
  'the API grants only read access and requires a signed-in user');
select ok(not has_function_privilege('anon', 'repair_desk.planning_labels(uuid,uuid,text)', 'execute')
  and not has_table_privilege('authenticated', 'service_passport.custody', 'select'),
  'the private helper does not grant direct access to custody records');
select columns_are('public', 'work_orders_needing_planning',
  array['organization_id','id','title','equipment_name','assignee_id','scheduled_for','visit_passed','created_date','has_pm','team_id','in_shop'],
  'planning omits private descriptions, costs, dates from invoices and service notes');

\set org '79000000-0000-0000-0000-000000000001'
\set other '79000000-0000-0000-0000-000000000002'
\set crew '79000000-0000-0000-0000-000000000003'
\set field '79000000-0000-0000-0000-000000000004'
\set machine '79000000-0000-0000-0000-000000000005'
\set truck '79000000-0000-0000-0000-000000000006'
\set unteamed '79000000-0000-0000-0000-000000000007'
\set released '79000000-0000-0000-0000-000000000008'
\set foreign_machine '79000000-0000-0000-0000-000000000009'
\set owner '79000000-0000-0000-0000-000000000011'
\set admin '79000000-0000-0000-0000-000000000012'
\set manager '79000000-0000-0000-0000-000000000013'
\set tech '79000000-0000-0000-0000-000000000014'
\set author '79000000-0000-0000-0000-000000000015'
\set viewer '79000000-0000-0000-0000-000000000016'
\set inactive '79000000-0000-0000-0000-000000000017'
\set outsider '79000000-0000-0000-0000-000000000018'
\set incoming '79000000-0000-0000-0000-000000000021'
\set no_tech '79000000-0000-0000-0000-000000000022'
\set no_visit '79000000-0000-0000-0000-000000000023'
\set elapsed '79000000-0000-0000-0000-000000000024'
\set planned '79000000-0000-0000-0000-000000000025'
\set field_job '79000000-0000-0000-0000-000000000026'
\set no_team '79000000-0000-0000-0000-000000000027'

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select ('79000000-0000-0000-0000-0000000000'||n)::uuid,
  'planning-'||n||'@example.test','authenticated','authenticated','{"name":"Test user"}'::jsonb
from generate_series(11,18) n;
insert into public.organizations(id,name) values (:'org','Planning shop'),(:'other','Other shop');
insert into public.organization_members(organization_id,user_id,role,status) values
  (:'org',:'owner','owner','active'),(:'org',:'admin','admin','active'),
  (:'org',:'manager','member','active'),(:'org',:'tech','member','active'),
  (:'org',:'author','member','active'),(:'org',:'viewer','member','active'),
  (:'org',:'inactive','admin','inactive'),(:'other',:'outsider','owner','active');
insert into public.teams(id,organization_id,name) values (:'crew',:'org','Shop'),(:'field',:'org','Field');
insert into public.team_members(team_id,user_id,role) values
  (:'crew',:'manager','manager'),(:'field',:'manager','technician'),
  (:'crew',:'tech','technician'),(:'crew',:'author','requestor'),(:'crew',:'viewer','viewer');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'machine',:'org',:'crew','Loader','Test','450','Queue-01','Yard',current_date),
  (:'truck',:'org',:'field','Truck','Test','450','Queue-02','Yard',current_date),
  (:'unteamed',:'org',null,'Lift','Test','450','Queue-03','Yard',current_date),
  (:'released',:'org',:'crew','Transferred','Test','450','Queue-04','Yard',current_date),
  (:'foreign_machine',:'other',null,'Other shop lift','Test','450','Queue-05','Yard',current_date);

insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,assignee_id,has_pm)
values
  (:'incoming',:'org',:'machine',:'author','Intake','Private','submitted',null,false),
  (:'no_tech',:'org',:'machine',:'author','[PM request] Service $450','Private','accepted',null,false),
  (:'no_visit',:'org',:'machine',:'author','Timed deadline','Private','assigned',:'tech',false),
  (:'elapsed',:'org',:'machine',:'author','Earlier booking','Private','assigned',:'tech',false),
  (:'planned',:'org',:'machine',:'author','Moved to next week','Private','assigned',:'tech',false),
  (:'field_job',:'org',:'truck',:'owner','Field PM','Private','accepted',null,true),
  (:'no_team',:'org',:'unteamed',:'owner','Without team','Private','accepted',null,false);
update public.work_orders set due_date=now()+interval '1 day', due_date_has_time=true where id=:'no_visit';
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status) values
  (:'org',:'released',:'owner','Release overdue','Private','accepted'),
  (:'org',:'machine',:'author','Started','Private','in_progress'),
  (:'org',:'machine',:'author','Waiting','Private','on_hold'),
  (:'org',:'machine',:'author','Closed','Private','completed'),
  (:'org',:'machine',:'author','Stopped','Private','cancelled'),
  (:'other',:'foreign_machine',:'outsider','Another tenant','Private','accepted');
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,is_historical,created_by_admin)
values (:'org',:'machine',:'owner','Imported','Private','accepted',true,:'owner');
-- Past the custody cutoff even though a background archive task has not run.
insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,scheduled_at)
values (:'released',:'released',:'org',now()-interval '1 week',now());

insert into public.work_order_milestones(organization_id,work_order_id,milestone,scheduled_for,created_at) values
  (:'org',:'no_tech','scheduled',now()+interval '1 day',now()-interval '2 days'),
  (:'org',:'no_team','scheduled',now(),now()-interval '2 days'),
  (:'org',:'no_visit','viewed',null,now()-interval '2 days'),
  (:'org',:'no_visit','part_ordered',null,now()-interval '1 day'),
  (:'org',:'no_visit','waiting_for_part',null,now()),
  (:'org',:'planned','scheduled',now()-interval '1 day',now()-interval '2 days'),
  (:'org',:'planned','scheduled',now()+interval '3 days',now()-interval '1 day'),
  (:'org',:'planned','part_ordered',null,now()),
  (:'org',:'elapsed','scheduled',now()+interval '10 days',now()-interval '3 days');
-- Stable ID ordering breaks a tied entry timestamp. The last booking is earlier.
insert into public.work_order_milestones(id,organization_id,work_order_id,milestone,scheduled_for,created_at) values
  ('79000000-0000-0000-0000-000000000032',:'org',:'elapsed','scheduled',now()-interval '1 hour',now()-interval '1 day'),
  ('79000000-0000-0000-0000-000000000031',:'org',:'elapsed','scheduled',now()+interval '2 days',now()-interval '1 day');

set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner',true);
select is((select array_agg(id order by id) from public.work_orders_needing_planning),
  array[:'no_tech',:'no_visit',:'elapsed',:'field_job',:'no_team']::uuid[],
  'owner sees each unfinished plan once, excluding imported, transferred, started, held, closed and booked jobs');
select is((select id from public.work_orders_needing_planning order by created_date,id limit 1 offset 2),
  :'elapsed'::uuid,'creation ties have stable page boundaries');
select ok((select has_pm and assignee_id is null and scheduled_for > now() and not visit_passed
  and title not like '%450%' from public.work_orders_needing_planning where id=:'no_tech'),
  'a booked PM request still needs an assignee and omits price text');
select ok((select scheduled_for is null and not visit_passed and assignee_id=:'tech'
  from public.work_orders_needing_planning where id=:'no_visit'),
  'a timed due date, a view and parts updates never count as a booked visit');
select ok((select visit_passed and scheduled_for=now()-interval '1 hour'
  from public.work_orders_needing_planning where id=:'elapsed'),
  'the last confirmation wins when a visit moves earlier and the visit has passed');
select ok((select team_id is null and visit_passed and assignee_id is null
  from public.work_orders_needing_planning where id=:'no_team'),
  'a visit due now has elapsed even when it also needs an assignee');
select ok((select has_pm from public.work_orders_needing_planning where id=:'field_job'),
  'a checklist PM is identifiable without a title prefix');
select set_config('request.jwt.claim.sub',:'admin',true);
select is((select count(*) from public.work_orders_needing_planning),5::bigint,'an active admin sees all teams');
select set_config('request.jwt.claim.sub',:'manager',true);
select is((select array_agg(id order by id) from public.work_orders_needing_planning),
  array[:'no_tech',:'no_visit',:'elapsed']::uuid[],
  'a mixed-role manager sees managed teams only and the latest booking from the timeline');
select is((select count(*) from repair_desk.planning_labels(:'org',:'truck','Test title')),0::bigint,
  'the private label lookup also excludes a technician-only team');
select set_config('request.jwt.claim.sub',:'tech',true);
select is((select count(*) from public.work_orders_needing_planning),0::bigint,'assignees do not gain dispatch access');
select set_config('request.jwt.claim.sub',:'author',true);
select is((select count(*) from public.work_orders_needing_planning),0::bigint,'a requestor cannot read the planning queue');
select set_config('request.jwt.claim.sub',:'viewer',true);
select is((select count(*) from public.work_orders_needing_planning),0::bigint,'a viewer cannot read the planning queue');
select set_config('request.jwt.claim.sub',:'inactive',true);
select is((select count(*) from public.work_orders_needing_planning),0::bigint,'an inactive admin has no dispatch access');
select set_config('request.jwt.claim.sub',:'outsider',true);
select is((select count(*) from public.work_orders_needing_planning where organization_id=:'org'),0::bigint,
  'requesting another shop explicitly yields no rows');
select is((select count(*) from public.work_orders_needing_planning),1::bigint,'the other shop retains its own queue');

select set_config('request.jwt.claim.sub',:'owner',true);
update public.work_orders set status='accepted', acceptance_date=now() where id=:'incoming';
select is((select count(*) from public.work_orders_needing_planning where id=:'incoming'),1::bigint,
  'acceptance without a plan moves the job into planning');
update public.work_orders set status='assigned', assignee_id=:'tech' where id=:'incoming';
select is((select count(*) from public.work_orders_needing_planning where id=:'incoming'),1::bigint,
  'assigning a technician alone leaves the plan open');
select ok(public.record_work_order_milestone(:'org',:'incoming','scheduled',now()+interval '3 hours'),
  'an active owner can book the visit through the real scheduling RPC');
select is((select count(*) from public.work_orders_needing_planning where id=:'incoming'),0::bigint,
  'a future booking plus an assignment completes the plan immediately');
select ok(public.record_work_order_milestone(:'org',:'incoming','in_shop'),
  'an owner can replace a visit with in-shop work');
select ok(not public.record_work_order_milestone(:'org',:'incoming','in_shop'),
  'repeated in-shop choices are idempotent');
select is((select count(*) from public.work_orders_needing_planning where id=:'incoming'),0::bigint,
  'assigned in-shop work needs no visit');
select ok(public.record_work_order_milestone(:'org',:'incoming','scheduled',now()+interval '3 hours'),
  'the same time can be booked again after an in-shop decision');
update public.work_orders set assignee_id=null where id=:'incoming';
select is((select count(*) from public.work_orders_needing_planning where id=:'incoming'),1::bigint,
  'removing the technician also reopens a booked assigned job');
select ok(public.record_work_order_milestone(:'org',:'incoming','in_shop'),
  'an unassigned job can be marked in shop');
select ok((select in_shop and scheduled_for is null and not visit_passed
  from public.work_orders_needing_planning where id=:'incoming'),
  'an unassigned in-shop job needs only an assignee');
update public.work_orders set status='cancelled' where id=:'incoming';
update public.work_orders set status='in_progress' where id=:'elapsed';
select is((select count(*) from public.work_orders_needing_planning where id in (:'incoming',:'elapsed')),0::bigint,
  'cancelled and started jobs leave the queue without fabricated plan changes');

select * from finish();
rollback;
