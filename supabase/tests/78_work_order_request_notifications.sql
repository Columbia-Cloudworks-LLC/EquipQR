-- Synthetic active and inactive users. Each alert must be scoped to the current
-- equipment team, respect explicit preferences and carry a navigable job ID.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\set org '78000000-0000-0000-0000-000000000001'
\set other '78000000-0000-0000-0000-000000000002'
\set team '78000000-0000-0000-0000-000000000003'
\set machine '78000000-0000-0000-0000-000000000004'
\set job '78000000-0000-0000-0000-000000000005'
\set direct '78000000-0000-0000-0000-000000000006'
\set plain '78000000-0000-0000-0000-000000000007'
\set owner '78000000-0000-0000-0000-000000000011'
\set admin '78000000-0000-0000-0000-000000000012'
\set manager '78000000-0000-0000-0000-000000000013'
\set tech '78000000-0000-0000-0000-000000000014'
\set author '78000000-0000-0000-0000-000000000015'
\set coworker '78000000-0000-0000-0000-000000000016'
\set inactive '78000000-0000-0000-0000-000000000017'
\set outsider '78000000-0000-0000-0000-000000000018'
\set secondtech '78000000-0000-0000-0000-000000000019'

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select ('78000000-0000-0000-0000-0000000000'||n)::uuid,
  'notification-'||n||'@example.test','authenticated','authenticated','{"name":"Test user"}'::jsonb
from generate_series(11,19) n;
insert into public.organizations(id,name) values (:'org','Workshop'),(:'other','Other workshop');
insert into public.organization_members(organization_id,user_id,role,status) values
  (:'org',:'owner','owner','active'),(:'org',:'admin','admin','active'),
  (:'org',:'manager','member','active'),(:'org',:'tech','member','active'),
  (:'org',:'author','member','active'),(:'org',:'coworker','member','active'),
  (:'org',:'inactive','admin','inactive'),(:'org',:'secondtech','member','active'),
  (:'other',:'outsider','owner','active');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Night shift');
insert into public.team_members(team_id,user_id,role) values
  (:'team',:'owner','technician'),
  (:'team',:'manager','manager'),(:'team',:'tech','technician'),(:'team',:'secondtech','technician'),
  (:'team',:'author','requestor'),(:'team',:'coworker','requestor');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'machine',:'org',:'team','Loader','Test','450','Night-01','Yard',current_date);
insert into public.notification_settings(organization_id,team_id,user_id,enabled,statuses) values
  (:'org',:'team',:'admin',false,'["submitted","assigned"]'),
  (:'org',:'team',:'coworker',true,'["submitted","assigned","accepted","updates"]'),
  (:'org',:'team',:'secondtech',true,'["submitted","accepted"]');

select jsonb_build_object('id',:'job','organization_id',:'org','equipment_id',:'machine','created_by',:'author',
  'status','submitted','title','[PM request] Service $500','description','Do not put this in alerts',
  'priority','high','has_pm',false,'is_historical',false,'due_date_has_time',false) request \gset
set local role authenticated;
select set_config('request.jwt.claim.sub',:'author',true);
select is(public.create_work_order_once(:'request'),:'job'::uuid,'create a PM request without a checklist');
select is(public.create_work_order_once(:'request'),:'job'::uuid,'offline replay returns the same request');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','viewed'),
  '42501',null,'requestor cannot acknowledge their own request');
select throws_ok(format('insert into public.work_order_milestones(organization_id,work_order_id,milestone) values(%L,%L,%L)',
  :'org',:'job','viewed'),'42501',null,'clients cannot invent a milestone directly');
reset role;
select is((select array_agg(user_id order by user_id) from public.notifications
  where data->>'work_order_id' = :'job'),array[:'owner',:'manager',:'secondtech']::uuid[],
  'new submission reaches triage staff plus opted-in technician once, excluding disabled, inactive, other and self');
select is((select count(*) from public.notifications where data->>'work_order_id' = :'job'
  and type='work_order_submitted' and title='PM request submitted' and data->>'team_id'=:'team'
  and data->>'has_pm'='true' and not read and message not like '%Do not put%'
  and message not like '%500%' and message like '%[price hidden]%'),3::bigint,
  'request prefix marks a PM, exposes no description and links to the right team');
select is((select count(*) from pgmq.q_notifications where message->'data'->>'work_order_id'=:'job'
  and message->>'url'='/dashboard/work-orders/'||:'job'),3::bigint,
  'each in-app alert also enters the local push queue once');
select is((select count(*) from realtime.messages r join public.notifications n
    on r.payload->>'notification_id'=n.id::text and r.topic='notifications:user:'||n.user_id::text
  where n.data->>'work_order_id'=:'job' and r.event='new_notification' and r.private),3::bigint,
  'each new alert signals its own private channel');

set local role authenticated;
select set_config('request.jwt.claim.sub',:'outsider',true);
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'other',:'job','viewed'),
  '42501',null,'cannot acknowledge a work order from another shop');
select set_config('request.jwt.claim.sub',:'manager',true);
select ok(public.record_work_order_milestone(:'org',:'job','viewed'),'manager opening details records first view');
select set_config('request.jwt.claim.sub',:'tech',true);
select ok(not public.record_work_order_milestone(:'org',:'job','viewed'),'second staff opening does not resend');
select set_config('request.jwt.claim.sub',:'owner',true);
select is((select user_role from public.get_user_teams_for_notifications(:'owner') where team_id=:'team'),
  'owner','settings show the shop role even when the owner works as a technician');
select is((select count(*) from public.get_user_teams_for_notifications(:'author')),0::bigint,
  'team settings are scoped to the signed-in user');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L,%L)',
  :'org',:'job','scheduled',now()+interval '1 day'),'22023',null,'cannot schedule while still submitted');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','part_ordered'),
  '22023',null,'cannot report ordered parts while still submitted');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','waiting_for_part'),
  '22023',null,'cannot report waiting for parts while still submitted');
update public.work_orders set due_date=now()+interval '2 days' where id=:'job';
select is((select count(*) from public.work_order_milestones where work_order_id=:'job'),1::bigint,
  'a due date does not confirm a booking');
update public.work_orders set status='assigned', assignee_id=:'tech', acceptance_date=now() where id=:'job';
update public.work_orders set status='assigned', assignee_id=:'tech' where id=:'job';
reset role;
select is((select array_agg(user_id order by user_id) from public.notifications where data->>'work_order_id'=:'job'
  and title='PM request accepted and assigned'),array[:'tech',:'author',:'secondtech']::uuid[],
  'one alert each to assignee, requestor and accepted-only subscriber for combined acceptance and assignment');
select is((select count(*) from public.work_order_status_history where work_order_id=:'job'),1::bigint,
  'creation, views and retries do not add false status changes');

set local role authenticated;
select set_config('request.jwt.claim.sub',:'tech',true);
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','scheduled'),
  '22023',null,'scheduling requires the appointment time');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L,%L)',
  :'org',:'job','scheduled',now()-interval '1 day'),'22023',null,'reject past appointment times');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','internal note'),
  '22023',null,'no free text in public milestones');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','accepted'),
  '22023',null,'staff cannot manually assert acceptance');
select ok(public.record_work_order_milestone(:'org',:'job','scheduled',now()+interval '3 days'),'confirm appointment');
select ok(public.record_work_order_milestone(:'org',:'job','part_ordered'),'announce order');
select ok(not public.record_work_order_milestone(:'org',:'job','scheduled',now()+interval '3 days'),'retry same appointment');
select ok(not public.record_work_order_milestone(:'org',:'job','part_ordered'),'retry same parts update');
select ok(public.record_work_order_milestone(:'org',:'job','waiting_for_part'),'announce wait separately');
select ok(public.record_work_order_milestone(:'org',:'job','scheduled',now()+interval '4 days'),'allow a changed appointment');
select set_config('request.jwt.claim.sub',:'coworker',true);
select is((select count(*) from public.work_order_milestones where work_order_id=:'job'),0::bigint,
  'other requestors on the same team have no timeline');
select set_config('request.jwt.claim.sub',:'author',true);
select is((select count(*) from public.work_order_milestones where work_order_id=:'job'),6::bigint,
  'requestor can read all shop updates');
reset role;
select is((select array_agg(data->>'milestone' order by data->>'milestone') from public.notifications
  where data->>'work_order_id'=:'job' and type='work_order_request' and user_id=:'author'),
  array['part_ordered','scheduled','scheduled','viewed','waiting_for_part'],'one creator notification per update');
select is((select count(*) from public.notifications where data->>'work_order_id'=:'job'
  and type='work_order_request' and user_id<>:'author'),0::bigint,'shop updates go only to this requestor');

insert into public.notification_settings(organization_id,team_id,user_id,enabled,statuses) values
  (:'org',:'team',:'author',true,'["completed"]');
select set_config('request.jwt.claim.sub',:'owner',true);
select ok(public.record_work_order_milestone(:'org',:'job','scheduled',now()+interval '5 days'),
  'shop can still post when the creator opted out of updates');
update public.work_orders set status='in_progress' where id=:'job';
update public.work_orders set assignee_id=:'manager', acceptance_date=null where id=:'job';
select is((select count(*) from public.work_order_milestones where work_order_id=:'job'
  and milestone='accepted'),1::bigint,'acceptance stays visible when the assignment changes');
select is((select count(*) from public.notifications where data->>'work_order_id'=:'job'
  and type='work_order_assigned' and user_id=:'manager'),1::bigint,'reassignment in place reaches new technician');
select is((select count(*) from public.notifications where data->>'work_order_id'=:'job'
  and user_id=:'author'),6::bigint,'explicit choices mute unwanted milestone and status alerts');
update public.work_orders set status='completed' where id=:'job';
select is((select count(*) from public.notifications where data->>'work_order_id'=:'job'
  and user_id=:'author' and type='work_order_completed'),1::bigint,'selected status still arrives');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'job','part_ordered'),
  '42501',null,'closed jobs cannot receive new updates');

insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,assignee_id,has_pm)
values (:'direct',:'org',:'machine',:'owner','Inspection','Routine','assigned',:'tech',true);
select ok(not public.record_work_order_milestone(:'org',:'direct','viewed'),'staff do not count their own views');
select is((select array_agg(user_id) from public.notifications where data->>'work_order_id'=:'direct'
  and title='PM request assigned to you'),array[:'tech']::uuid[],'office-created PM goes directly to assignee');
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,is_historical,created_by_admin)
values (:'org',:'machine',:'owner','Paper job','Routine',true,:'owner');
select set_config('equipqr.skip_work_order_status_log','true',true);
update public.work_orders set status='in_progress' where id=:'direct';
select is((select count(*) from public.notifications where organization_id=:'org' and type like 'work_order_%'
  and (message like 'Paper job%' or type='work_order_in_progress')),0::bigint,'replay and historical imports stay quiet');

select set_config('equipqr.skip_work_order_status_log','false',true);
delete from public.notification_settings where team_id=:'team' and user_id=:'admin';
update public.notification_settings set statuses='["updates"]' where team_id=:'team' and user_id=:'author';
select set_config('request.jwt.claim.sub',:'author',true);
insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,created_date)
values (:'plain',:'org',:'machine',:'author','Check pump','Leak',current_date + time '02:00');
select is((select array_agg(user_id order by user_id) from public.notifications where data->>'work_order_id'=:'plain'
  and title='Work order submitted' and created_at=now()),array[:'owner',:'admin',:'manager',:'secondtech']::uuid[],
  'standard request creates inbox rows immediately for owner, admin, manager and opted-in staff');
select set_config('request.jwt.claim.sub',:'admin',true);
select ok(public.record_work_order_milestone(:'org',:'plain','viewed'),'admin opens the new request');
update public.work_orders set status='accepted', acceptance_date=now() where id=:'plain';
select is((select array_agg(type) from public.notifications where data->>'work_order_id'=:'plain' and user_id=:'author'),
  array['work_order_request'],'choosing only shop updates excludes acceptance alerts');
select is((select count(*) from public.work_order_milestones where work_order_id=:'plain' and milestone='accepted'),
  1::bigint,'accepting without assigning persists the acceptance time');

select * from finish();
rollback;
