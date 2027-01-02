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
  array['organization_id','id','title','equipment_name','assignee_id','scheduled_for','visit_passed','created_date','has_pm','team_id','in_shop',
    'start_check_at','start_check_count','in_shop_since'],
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
  and start_check_at is null and in_shop_since is null and title not like '%450%' from public.work_orders_needing_planning where id=:'no_tech'),
  'a booked PM request still needs an assignee and omits price text');
select ok((select scheduled_for is null and not visit_passed and start_check_at is null and assignee_id=:'tech'
  from public.work_orders_needing_planning where id=:'no_visit'),
  'a timed due date, a view and parts updates never count as a booked visit');
select ok((select visit_passed and start_check_at=scheduled_for and scheduled_for=now()-interval '1 hour'
  from public.work_orders_needing_planning where id=:'elapsed'),
  'the last confirmation wins when a visit moves earlier and the visit has passed');
select ok((select team_id is null and visit_passed and start_check_at=now() and assignee_id is null
  from public.work_orders_needing_planning where id=:'no_team'),
  'a visit due now has elapsed even when it also needs an assignee');
select is((select start_check_count from public.work_orders_needing_planning
  order by start_check_at nulls last,created_date,id limit 1 offset 4),2::bigint,
  'missed visits are counted across the full queue even on a later page');
select ok((select has_pm from public.work_orders_needing_planning where id=:'field_job'),
  'a checklist PM is identifiable without a title prefix');
select set_config('request.jwt.claim.sub',:'admin',true);
select is((select count(*) from public.work_orders_needing_planning),5::bigint,'an active admin sees all teams');
select is((select start_check_count from public.work_orders_needing_planning limit 1),2::bigint,
  'an admin counts both assigned and unassigned missed visits');
select set_config('request.jwt.claim.sub',:'manager',true);
select is((select array_agg(id order by id) from public.work_orders_needing_planning),
  array[:'no_tech',:'no_visit',:'elapsed']::uuid[],
  'a mixed-role manager sees managed teams only and the latest booking from the timeline');
select is((select start_check_count from public.work_orders_needing_planning limit 1),1::bigint,
  'a manager counts the assigned late visit only within their team');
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
  'fresh assigned in-shop work needs no visit');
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

-- now() is fixed in this transaction. Exercise the exact elapsed-hour
-- boundary, one second before it and the order of competing confirmations.
reset role;
update public.work_orders set assignee_id=:'owner' where id=:'field_job';
insert into public.work_order_milestones(organization_id,work_order_id,milestone,created_at) values
  (:'org',:'no_visit','in_shop',now()-interval '24 hours'),
  (:'org',:'no_tech','in_shop',now()-interval '26 hours'),
  (:'org',:'field_job','in_shop',now()-interval '23 hours 59 minutes 59 seconds'),
  (:'org',:'no_team','in_shop',now()-interval '23 hours'),
  (:'org',:'planned','in_shop',now()-interval '36 hours');
insert into public.work_order_milestones(organization_id,work_order_id,milestone,created_at)
select organization_id,id,'in_shop',now()-interval '3 days' from public.work_orders
where organization_id=:'org' and (is_historical or equipment_id=:'released'
  or status in ('in_progress','on_hold','completed','cancelled'));
select count(*) as alerts from public.notifications where organization_id=:'org' \gset
set local role authenticated;
select is((select array_agg(id order by start_check_at nulls last,created_date,id) from public.work_orders_needing_planning),
  array[:'no_tech',:'no_visit',:'no_team']::uuid[],
  'oldest due checks come first, excluding fresh assigned, rebooked, historical, transferred and inactive work');
select ok((select in_shop and scheduled_for is null and not visit_passed and in_shop_since=now()-interval '24 hours'
  and start_check_at=now() and start_check_count=2 and assignee_id=:'tech'
  from public.work_orders_needing_planning where id=:'no_visit'),
  'assigned shop work returns at exactly 24 hours despite a later deadline, view and parts updates');
select ok((select in_shop and assignee_id is null and start_check_at=now()-interval '2 hours'
  and scheduled_for is null from public.work_orders_needing_planning where id=:'no_tech'),
  'an overdue in-shop switch supersedes a future booking and still needs an assignee');
select ok((select in_shop and assignee_id is null and start_check_at is null and not visit_passed
  from public.work_orders_needing_planning where id=:'no_team'),
  'switching a missed visit to fresh in-shop work clears just the start check');
select is((select count(*) from public.work_orders_needing_planning where id=:'field_job'),0::bigint,
  'accepted in-shop work with an assignee is still fresh one second before 24 hours');
select ok(not public.record_work_order_milestone(:'org',:'no_visit','in_shop'),
  'repeating in-shop work after parts updates does not move the check');
update public.work_orders set description='Edited without starting', due_date=null where id=:'no_visit';
select ok((select start_check_at=now() from public.work_orders_needing_planning where id=:'no_visit'),
  'an ordinary edit and clearing a deadline do not postpone a check');
reset role;
select is((select count(*) from public.notifications where organization_id=:'org'),:'alerts'::bigint,
  'reaching or reviewing a start check sends no alerts');
update public.work_order_milestones set created_at=now()-interval '27 hours'
where work_order_id=:'field_job' and milestone='in_shop';
set local role authenticated;
select ok((select start_check_at=now()-interval '3 hours' and start_check_count=3 and has_pm
  from public.work_orders_needing_planning where id=:'field_job'),
  'an accepted and assigned PM without a deadline also returns for review');
select set_config('request.jwt.claim.sub',:'manager',true);
select is((select start_check_count from public.work_orders_needing_planning order by start_check_at,id limit 1 offset 1),
  2::bigint,'a manager never counts due starts from a technician-only team');
select set_config('request.jwt.claim.sub',:'owner',true);
select ok(public.record_work_order_milestone(:'org',:'no_visit','scheduled',now()+interval '1 hour'),
  'a future appointment replaces the old shop plan');
select is((select count(*) from public.work_orders_needing_planning where id=:'no_visit'),0::bigint,
  'an assigned job leaves review after rebooking');
select ok(public.record_work_order_milestone(:'org',:'no_visit','in_shop'),
  'switch back to the shop after rebooking');
select is((select count(*) from public.work_orders_needing_planning where id=:'no_visit'),0::bigint,
  'a genuine switch starts a new in-shop window');
update public.work_orders set status='in_progress' where id=:'field_job';
update public.work_orders set status='cancelled' where id=:'no_tech';
select ok((select id=:'no_team' and start_check_count=0 from public.work_orders_needing_planning),
  'starting and cancelling remove due checks while the missing assignee stays visible');

select * from finish();
rollback;
