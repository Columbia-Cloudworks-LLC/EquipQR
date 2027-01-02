-- Isolated shops, an assigned viewer and an owner. Re-run the actual cron
-- routine here so these assertions never have to wait for a wall-clock tick.
begin;
select no_plan();
\set owner '39000000-0000-0000-0000-000000000001'
\set viewer '39000000-0000-0000-0000-000000000002'
\set outsider '39000000-0000-0000-0000-000000000003'
\set org '39000000-aaaa-0000-0000-000000000001'
\set other '39000000-aaaa-0000-0000-000000000002'
\set team '39000000-bbbb-0000-0000-000000000001'
\set machine '39000000-cccc-0000-0000-000000000001'
\set second '39000000-cccc-0000-0000-000000000002'
\set template '39000000-dddd-0000-0000-000000000001'
\set ticket '39000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('39000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'floor-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'viewer',:'org','member'),(:'outsider',:'other','admin');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.team_members(team_id,user_id,role) values (:'team',:'viewer','viewer');
insert into public.pm_checklist_templates(id,organization_id,name,created_by,template_data,interval_value,interval_type)
values (:'template',:'org','Engine service',:'owner',
  '[{"id":"filter","title":"Oil filter","section":"Engine","required":true,"condition":4,"notes":"SECRET","photos":["private"],"photo_url":"SECRET"}]',250,'hours');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours,default_pm_template_id)
values (:'machine',:'org',:'team','Excavator','Test','ZX','TEST3901','Yard',current_date-500,249,:'template'),
       (:'second',:'org',:'team',repeat('B',94),'Test','ZY','TEST3902','Yard',current_date-500,120,:'template');
select jsonb_build_object('baselineDate',(now() at time zone 'UTC')::date,'baselineHours',0,'templateId',:'template'::text,
  'intervalType','hours','intervalValue',250,'extraValue',90) as settings \gset
select ok(not has_function_privilege('anon','public.machine_open_work(uuid,uuid,uuid)','execute'),'signed in users only');
select ok(not has_function_privilege('authenticated','shop_floor.run_due_pm()','execute'),'scheduler is internal');
select ok(not has_table_privilege('authenticated','shop_floor.pm_drafts','select'),'no direct access to planning data');

set local role authenticated;
set local request.jwt.claim.sub = :'viewer';
select throws_ok(format('select public.manage_pm_drafts(%L,''inbox'')',:'org'),'42501',null,'viewer cannot review drafts');
set local request.jwt.claim.sub = :'outsider';
select throws_ok(format('select public.manage_pm_drafts(%L,''inbox'')',:'org'),'42501',null,'another admin cannot view this shop queue');
select throws_ok(format('select public.manage_pm_drafts(%L,''status'',%L)',:'other',:'machine'),'42501',null,'other shop cannot target a machine');
set local request.jwt.claim.sub = :'owner';
select is(public.manage_pm_drafts(:'org','status',:'machine')->>'configured','false','automation is opt-in');
select is(public.manage_pm_drafts(:'org','save',:'machine',:'settings')->>'draftId',null,'below both limits');
select is(public.manage_pm_drafts(:'org','status',:'machine')->>'dueHours','250','machine schedule uses template hours');
select is(public.manage_pm_drafts(:'org','save',:'second',:'settings'::jsonb ||
  jsonb_build_object('baselineDate',(now() at time zone 'UTC')::date-90))->>'serviceDue','true','calendar boundary alone triggers service');
select is(public.manage_pm_drafts(:'org','pause',:'second')->>'draftId',null,'pause withdraws draft');
reset role;
update public.equipment set working_hours=250 where id=:'machine';
select shop_floor.run_due_pm();
select shop_floor.run_due_pm();
select is((select count(*)::int from shop_floor.pm_drafts where organization_id=:'org'),1,'hour boundary, cron replay and pause');
select is((select count(*)::int from public.work_orders where organization_id=:'org'),0,'cron never assigns real work');
set local role authenticated;
select is(jsonb_array_length(public.manage_pm_drafts(:'org','inbox')),1,'queue has one item');
select is(public.manage_pm_drafts(:'org','resume',:'second')->>'description','Calendar service due '||(now() at time zone 'UTC')::date,'resume rechecks calendar');
select public.manage_pm_drafts(:'org','status',:'second') as calendar_draft \gset
select is(length(:'calendar_draft'::jsonb->>'title'),100,'long equipment names produce a submittable title');
select throws_ok(format('select public.manage_pm_drafts(%L,''submit'',%L,%L)',:'org',:'second',
  (:'calendar_draft'::jsonb || jsonb_build_object('title',repeat('a',101)))::text),
  'P0001','This draft changed or is incomplete. Refresh the queue.','reject 101 characters before inserting a work order');
select public.manage_pm_drafts(:'org','submit',:'second',:'calendar_draft')->>'workOrderId' as cancelled \gset
reset role;
update public.work_orders set status='cancelled' where id=:'cancelled';
select shop_floor.run_due_pm();
select shop_floor.run_due_pm();
select is((select count(*)::int from shop_floor.pm_drafts where equipment_id=:'second' and work_order_id is null),1,
  'cancelling due service frees its cycle for exactly one replacement');
select is((select count(*)::int from shop_floor.pm_drafts where equipment_id=:'second' and work_order_id=:'cancelled'),1,
  'retains the cancelled ticket for history');
set local role authenticated;
select public.manage_pm_drafts(:'org','status',:'second')->>'draftId' as replacement \gset
select ok(:'replacement' <> (:'calendar_draft'::jsonb->>'draftId'),'cancellation issues a fresh review ID');
select throws_ok(format('select public.manage_pm_drafts(%L,''submit'',%L,%L)',:'org',:'second',:'calendar_draft'),'P0001',null,'stale review cannot submit replacement');
select is(public.manage_pm_drafts(:'org','remove',:'second')->>'configured','false','remove withdraws settings');
select public.manage_pm_drafts(:'org','status',:'machine') as draft \gset
select is(:'draft'::jsonb->>'description','Meter service due at 250 h','hour trigger includes meter');
select public.manage_pm_drafts(:'org','submit',:'machine',:'draft'::jsonb || '{"title":"Reviewed scope"}')->>'workOrderId' as issued \gset
select throws_ok(format('select public.manage_pm_drafts(%L,''submit'',%L,%L)',:'org',:'machine',:'draft'),'P0001',null,'two reviews cannot issue two tickets');
select is(jsonb_array_length(public.manage_pm_drafts(:'org','inbox')),0,'submitted job suppresses repeats');
select is((select title from public.work_orders where id=:'issued'),'Reviewed scope','submitted edits survive');
select ok(exists(select 1 from public.work_order_equipment where work_order_id=:'issued' and equipment_id=:'machine' and is_primary),'primary equipment attached');
select ok(exists(select 1 from public.preventative_maintenance where work_order_id=:'issued' and template_id=:'template'
  and checklist_data#>>'{0,condition}' is null and checklist_data#>>'{0,notes}'='' and checklist_data#>'{0,photos}' is null
  and checklist_data#>'{0,photo_url}' is null and checklist_data#>>'{0,title}'='Oil filter'),'fresh checklist linked to template');

reset role;
update public.preventative_maintenance set checklist_data=jsonb_set(checklist_data,'{0,condition}','4') where work_order_id=:'issued';
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values (:'ticket',:'org',:'second','Seepage','SECRET',:'owner','high');
insert into public.work_order_equipment(work_order_id,equipment_id,is_primary) values (:'ticket',:'machine',false);
insert into public.operator_checkin_submissions(organization_id,equipment_id,submitted_at,template_snapshot,checklist_answers)
values (:'org',:'machine',now()-interval '1 day','{"checklistItems":[{"id":"brakes","title":"Brake check"}]}',
        '[{"item_id":"brakes","passed":false,"notes":"SECRET"}]');
set local role authenticated;
select public.machine_open_work(:'org',:'machine') as bundle \gset
select is(jsonb_array_length(:'bundle'::jsonb->'items'),2,'primary and secondary attachments');
select is(:'bundle'::jsonb#>>'{items,0,title}','Seepage','high priority first');
select is(:'bundle'::jsonb#>>'{items,1,flags,0,title}','Oil filter','open checklist flags');
select is(:'bundle'::jsonb#>>'{faults,0,title}','Brake check','failed check-in displayed');
select ok(position('SECRET' in :'bundle')=0,'no private notes or descriptions');
select is(jsonb_array_length(public.machine_open_work(:'org',:'machine',:'issued')->'items'),1,'omits current work order');
set local request.jwt.claim.sub = :'viewer';
select is(public.machine_open_work(:'org',:'machine')->'faults','[]'::jsonb,'viewer has no check-in data');
select is(public.machine_open_work(:'org',:'machine')#>'{items,1,flags}','[]'::jsonb,'viewer has no inspection data');
set local request.jwt.claim.sub = :'outsider';
select is(public.machine_open_work(:'org',:'machine'),'{"items":[],"faults":[]}'::jsonb,'no other-shop data');
set local request.jwt.claim.sub = :'owner';
reset role;
insert into public.operator_checkin_submissions(organization_id,equipment_id,submitted_at,template_snapshot,checklist_answers)
values (:'org',:'machine',now(),'{"checklistItems":[{"id":"brakes","title":"Brake check"}]}','[{"item_id":"brakes","passed":true}]');
update public.preventative_maintenance set status='completed',completed_at=now(),equipment_working_hours_at_completion=null
  where work_order_id=:'issued';
update public.work_orders set status='completed',completed_date=now() where id=:'issued';
select is((select equipment_working_hours_at_completion::numeric from public.preventative_maintenance where work_order_id=:'issued'),250::numeric,
  'completion records the actual meter');
-- Simulate a historical ticket imported without a meter after the completion trigger.
update public.preventative_maintenance set equipment_working_hours_at_completion=null where work_order_id=:'issued';
set local role authenticated;
select is(public.machine_open_work(:'org',:'machine')->'faults','[]'::jsonb,'newer pass clears failure');
select is(jsonb_array_length(public.machine_open_work(:'org',:'machine')->'items'),1,'completed ticket removed');
select public.manage_pm_drafts(:'org','status',:'machine') as finished \gset
select is(:'finished'::jsonb->>'lastHours',null,'do not reuse the first meter for missing completion hours');
select is(public.manage_pm_drafts(:'org','save',:'machine',:'settings'::jsonb ||
    jsonb_build_object('lastPmId',:'finished'::jsonb->>'lastPmId','baselineHours',250))->>'dueHours','500','missing reading can be supplied for the completed cycle');
reset role;
update public.equipment set working_hours=500 where id=:'machine';
set local role authenticated;
select public.manage_pm_drafts(:'org','status',:'machine') as next_cycle \gset
select ok(:'next_cycle'::jsonb->>'draftId' is not null and :'next_cycle'::jsonb->>'draftId'<>:'draft'::jsonb->>'draftId','fresh cycle allows a new draft');
reset role;
update public.equipment set working_hours=499 where id=:'machine';
set local role authenticated;
select throws_ok(format('select public.manage_pm_drafts(%L,''submit'',%L,%L)',:'org',:'machine',:'next_cycle'),'P0001',null,'corrected meter invalidates stale review');
select is(jsonb_array_length(public.manage_pm_drafts(:'org','inbox')),0,'no longer due');
reset role;
select * from finish();
rollback;
