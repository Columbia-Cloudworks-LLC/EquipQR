-- Two separate servicing shops, a customer viewer and a second team's machine.
begin;
select no_plan();

insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('38000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'history-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values ('38000000-aaaa-0000-0000-000000000001','Private shop'),('38000000-aaaa-0000-0000-000000000002','Next shop');
insert into public.organization_members(user_id,organization_id,role) values
  ('38000000-0000-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','owner'),
  ('38000000-0000-0000-0000-000000000002','38000000-aaaa-0000-0000-000000000001','member'),
  ('38000000-0000-0000-0000-000000000003','38000000-aaaa-0000-0000-000000000002','admin');
insert into public.teams(id,organization_id,name) values
  ('38000000-bbbb-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','First'),
  ('38000000-bbbb-0000-0000-000000000002','38000000-aaaa-0000-0000-000000000001','Second');
insert into public.team_members(team_id,user_id,role) values ('38000000-bbbb-0000-0000-000000000001','38000000-0000-0000-0000-000000000002','viewer');
insert into public.customers(id,organization_id,name) values ('38000000-ffff-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','Private customer');
insert into public.equipment(id,organization_id,team_id,customer_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values ('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','38000000-bbbb-0000-0000-000000000001','38000000-ffff-0000-0000-000000000001',
  'Private unit','ACME','ZX','SERIAL-A7B9','Private yard',current_date,2789),
  ('38000000-cccc-0000-0000-000000000002','38000000-aaaa-0000-0000-000000000001','38000000-bbbb-0000-0000-000000000002',null,
  'Other team','ACME','ZX','SERIAL-FFFF','Private yard',current_date,200);
insert into public.work_orders(organization_id,equipment_id,title,description,created_by,status,created_date,completed_date)
values ('38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000001','Pre-tag','Private','38000000-0000-0000-0000-000000000001','completed',now()-interval '2 years',now()-interval '1 year'),
       ('38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000001','Unfinished','Private','38000000-0000-0000-0000-000000000001','in_progress',now(),null),
       ('38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000002','Other team','Private','38000000-0000-0000-0000-000000000001','submitted',now(),null);
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9'), '{"state":"private"}'::jsonb,'no live data for anonymous users');
select ok(not has_table_privilege('anon','service_passport.custody','select'), 'no direct anonymous chapter reads');
select ok(not has_function_privilege('anon','public.claim_service_tag(uuid,uuid,uuid,boolean)','execute'),'sign-in required to claim');

reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001')->>'state','tracked','viewer can see assigned machine');
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000002')->>'state','private','viewer cannot scan another team');
select is((select count(*)::int from public.equipment where id='38000000-cccc-0000-0000-000000000002'),0,'no other-team equipment');
select is((select count(*)::int from public.work_orders where equipment_id='38000000-cccc-0000-0000-000000000002'),0,'no other-team tickets');
select is(jsonb_array_length(public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000001')),2,
  'viewer can export only the assigned team before release');
select throws_ok($$select public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000001',
  p_export_job_id=>'38000000-eeee-0000-0000-000000000002')$$,'42501',null,'a client cannot act as the export worker');
select throws_ok($$select public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','release')$$,
  '42501',null,'viewer cannot release');
select ok(not has_table_privilege('authenticated','service_passport.custody','update'), 'chapters are read only');

reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000003';
set local role authenticated;
select public.request_equipment_access('38000000-cccc-0000-0000-000000000001','requestor');
select public.request_equipment_access('38000000-cccc-0000-0000-000000000001','requestor');
reset role;
select is((select count(*)::int from public.notifications where data->>'equipment_id'='38000000-cccc-0000-0000-000000000001' and title='Equipment access requested' and user_id='38000000-0000-0000-0000-000000000001'),1,'verified access request goes to an admin once');
select is((select count(*)::int from public.organization_members where user_id='38000000-0000-0000-0000-000000000003' and organization_id='38000000-aaaa-0000-0000-000000000001'),0,'request does not grant access');

reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok($$select public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','release',null,now(),true,false)$$,
  'P0001',null,'release requires customer authorization');
select is(public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','schedule',now()+interval '2 days',now()-interval '30 days',true,true)->>'state','scheduled','shop schedules a handoff');
select is(public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','schedule',now()+interval '3 days',now()-interval '30 days',true,true,false,now()+interval '2 days')->>'state','scheduled','reschedule under lock');
select throws_ok($$select public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','cancel',p_expected_due=>now()+interval '2 days')$$,
  'P0001',null,'stale cancellation cannot overwrite a newer schedule');
select is(public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','cancel',p_expected_due=>now()+interval '3 days')->>'state','active','schedule can be cancelled');
select public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','schedule',now()+interval '2 days',now()-interval '30 days',true,true);
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001')->>'state','tracked','shop retains custody before the cutoff');

reset role;
-- Completed after scheduling, before the cutoff.
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status,created_date,completed_date,has_pm)
values ('38000000-dddd-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000001','Private title','Private 555-0199','38000000-0000-0000-0000-000000000001','completed',now(),now(),true);
insert into public.preventative_maintenance(work_order_id,organization_id,equipment_id,created_by,status,completed_at,notes,equipment_working_hours_at_completion)
values ('38000000-dddd-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000001','38000000-0000-0000-0000-000000000001','completed',now(),'Private mechanic',2690);
insert into public.inventory_items(id,organization_id,name,sku) values ('38000000-eeee-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001','Private item','1R-0750');
insert into public.work_order_costs(work_order_id,description,unit_price_cents,inventory_item_id,created_by)
values ('38000000-dddd-0000-0000-000000000001','Private line',987654,'38000000-eeee-0000-0000-000000000001','38000000-0000-0000-0000-000000000001');
insert into public.export_request_log(id,user_id,organization_id,report_type,job_mode,status,delivery)
values ('38000000-eeee-0000-0000-000000000002','38000000-0000-0000-0000-000000000002','38000000-aaaa-0000-0000-000000000001',
  'work-orders','async','processing','storage');
set local request.jwt.claim.sub = '';
set local request.jwt.claim.role = 'service_role';
set local role service_role;
select is(jsonb_array_length(public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000001',
  p_export_job_id=>'38000000-eeee-0000-0000-000000000002')),3,'queued CSV uses the viewer team before handoff');
reset role;
update service_passport.custody set scheduled_at=now() where equipment_id='38000000-cccc-0000-0000-000000000001';
set local role service_role;
select is(public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000001',
  p_export_job_id=>'38000000-eeee-0000-0000-000000000002'),'[]'::jsonb,'queued export excludes due machine even before cron');
select throws_ok($$select public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000002',
  p_export_job_id=>'38000000-eeee-0000-0000-000000000002')$$,'42501',null,'queued exports cannot cross organizations');
reset role;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000001';
select service_passport.run_due_releases();
select service_passport.run_due_releases();
select throws_ok($$insert into public.work_orders(organization_id,equipment_id,title,description,created_by)
  values('38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000001','Late order','Private','38000000-0000-0000-0000-000000000001')$$,
  'P0001','This equipment is no longer tracked by the shop','no new work on the archived machine');
select is(jsonb_array_length(public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000001')),4,
  'admin can still export the private accounting archive');
savepoint former_tech;
update public.team_members set role='technician' where user_id='38000000-0000-0000-0000-000000000002';
select ok(not public.can_access_work_order_costs('38000000-dddd-0000-0000-000000000001','38000000-0000-0000-0000-000000000002'),
  'former team technician cannot read archived costs');
rollback to former_tech;
select is((select status::text from public.equipment where id='38000000-cccc-0000-0000-000000000001'),'inactive','seller retains inactive record');
select is((select count(*)::int from public.notifications where data->>'equipment_id'='38000000-cccc-0000-0000-000000000001' and title like 'Open work%'),1,'one unfinished-job notification even after retry');
select is((select count(*)::int from public.work_orders where equipment_id='38000000-cccc-0000-0000-000000000001'),3,'private tickets retained');
reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(public.export_work_orders_csv_rows('38000000-aaaa-0000-0000-000000000001',array['title','description']),
  '[]'::jsonb,'viewer CSV cannot expose archived descriptions');
select is((select count(*)::int from public.equipment where id='38000000-cccc-0000-0000-000000000001'),0,'former viewers lose live access');
select is((select count(*)::int from public.get_latest_completed_pm('38000000-cccc-0000-0000-000000000001')),0,'PM lookup respects archive');
select is((select count(*)::int from public.get_equipment_pm_status('38000000-cccc-0000-0000-000000000001')),0,'archived meter data stays private');
select is(public.manage_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000001'), '{"state":"archived"}'::jsonb,'bookmark shows exit state only');

reset role;
set local request.jwt.claim.sub = '';
set local role anon;
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001'),'{"state":"locked"}'::jsonb,'released history needs last four');
select set_config('test.passport',public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','a7b9')::text,true);
select is(jsonb_array_length(current_setting('test.passport')::jsonb#>'{chapters,0,events}'),1,'only completed work within window');
select is(current_setting('test.passport')::jsonb#>>'{chapters,0,events,0,parts,0}','1R-0750','structured part number only');
select is(current_setting('test.passport')::jsonb#>>'{chapters,0,events,0,hours}','2690','PM meter at completion');
select ok(current_setting('test.passport') !~* '(private|SERIAL-|555-|987654|38000000-|equipqr.test|other team)', 'no identities, raw text, locations, full serials or prices');
select public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','1111') from generate_series(1,5);
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')->>'state','limited','failed guesses throttle subsequent calls');
reset role;
update service_passport.custody set attempts_since=now()-interval '16 minutes' where equipment_id='38000000-cccc-0000-0000-000000000001';
reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('test.proof',public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')->>'proof',true);
select throws_ok($$select public.claim_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000002',current_setting('test.proof')::uuid,false)$$,'42501',null,'responsibility must be accepted');
select throws_ok($$select public.claim_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000002',gen_random_uuid(),true)$$,'42501',null,'cannot skip verification');
select set_config('test.claimed',public.claim_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000002',current_setting('test.proof')::uuid,true)::text,true);
select isnt(current_setting('test.claimed'),'38000000-cccc-0000-0000-000000000001','claim creates a new row');
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001')->>'equipmentId',current_setting('test.claimed'),'original sticker resolves to new machine');
select is((select count(*)::int from public.work_orders where equipment_id='38000000-cccc-0000-0000-000000000001'),0,'no old private tickets in new shop');
select is(public.manage_service_tag(current_setting('test.claimed')::uuid,'38000000-aaaa-0000-0000-000000000002')->'chapters',current_setting('test.passport')::jsonb->'chapters','immutable previous history visible');
select throws_ok($$select public.claim_service_tag('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000002',current_setting('test.proof')::uuid,true)$$,'P0001',null,'no double claim');
reset role;
select ok((select claimed_by='38000000-0000-0000-0000-000000000003' and acknowledged_at is not null from service_passport.custody where equipment_id=current_setting('test.claimed')::uuid),'claim acknowledgment recorded');
reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001')->>'state','private','first shop cannot scan into successor');
reset role;
-- Removing a current servicing shop must not publish its private chapter.
savepoint shop_removed_during_service;
update public.organization_members set role='owner'
where organization_id='38000000-aaaa-0000-0000-000000000002' and user_id='38000000-0000-0000-0000-000000000003';
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000003';
set local role authenticated;
select public.manage_service_tag(current_setting('test.claimed')::uuid,'38000000-aaaa-0000-0000-000000000002',
  'schedule',now()+interval '1 day',null,true);
select set_config('test.deleted',public.delete_organization('38000000-aaaa-0000-0000-000000000002','Next shop',true)::text,true);
select is(current_setting('test.deleted')::jsonb->>'success','true','owner may delete a shop with a scheduled claim '||current_setting('test.deleted'));
reset role;
select is((select count(*)::int from public.equipment where id=current_setting('test.claimed')::uuid),0,'deleted shop keeps no equipment');
select ok((select abandoned_at is not null and scheduled_at is null and chapter is null
           from service_passport.custody where equipment_id=current_setting('test.claimed')::uuid),'an abandoned claim never publishes a chapter');
set local role anon;
select is(public.resolve_service_tag(current_setting('test.claimed')::uuid,'A7B9')->'chapters',
  current_setting('test.passport')::jsonb->'chapters','a reprinted sticker still resolves only the original chapter');
reset role;
insert into public.organizations(id,name) values ('38000000-aaaa-0000-0000-000000000003','Another shop');
insert into public.organization_members(user_id,organization_id,role) values
  ('38000000-0000-0000-0000-000000000003','38000000-aaaa-0000-0000-000000000003','owner');
set local role authenticated;
select set_config('test.proof',public.resolve_service_tag(current_setting('test.claimed')::uuid,'A7B9')->>'proof',true);
select set_config('test.reclaimed',public.claim_service_tag(current_setting('test.claimed')::uuid,'38000000-aaaa-0000-0000-000000000003',current_setting('test.proof')::uuid,true)::text,true);
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001')->>'equipmentId',current_setting('test.reclaimed'),'the original tag follows a fresh claim on an abandoned sticker');
reset role;
rollback to shop_removed_during_service;

set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000003';
set local role authenticated;
select public.manage_service_tag(current_setting('test.claimed')::uuid,'38000000-aaaa-0000-0000-000000000002','release',null,null,true,false,true);
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
select is(jsonb_array_length(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')->'chapters'),2,'second release appends a chapter');
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')#>'{chapters,0}',current_setting('test.passport')::jsonb#>'{chapters,0}','original chapter unchanged');
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')#>>'{chapters,1,shop}','Next shop','shop name only when opted in');
reset role;
-- Updating a team's customer must still work when it also has an archive.
update public.equipment set team_id='38000000-bbbb-0000-0000-000000000001'
where id='38000000-cccc-0000-0000-000000000002';
update public.teams set customer_id='38000000-ffff-0000-0000-000000000001'
where id='38000000-bbbb-0000-0000-000000000001';
select is((select customer_id from public.equipment where id='38000000-cccc-0000-0000-000000000002'),
  '38000000-ffff-0000-0000-000000000001'::uuid,'active machines inherit the team customer');
update public.teams set customer_id=null where id='38000000-bbbb-0000-0000-000000000001';
select is((select customer_id from public.equipment where id='38000000-cccc-0000-0000-000000000002'),
  null::uuid,'active machines follow customer changes');
select is((select customer_id from public.equipment where id='38000000-cccc-0000-0000-000000000001'),
  '38000000-ffff-0000-0000-000000000001'::uuid,'the archived customer remains unchanged');
-- A mixed team's removal must continue to detach both live and archived
-- machines. Never permit reassignment of an archive to another team.
savepoint remove_team;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000001';
set local role authenticated;
delete from public.teams where id='38000000-bbbb-0000-0000-000000000001';
select is((select count(*)::int from public.equipment where organization_id='38000000-aaaa-0000-0000-000000000001'
           and team_id is null),2,'team deletion clears assignments on active and released machines');
select throws_ok($$update public.equipment set team_id='38000000-bbbb-0000-0000-000000000002'
  where id='38000000-cccc-0000-0000-000000000001'$$,'P0001',null,'released machine cannot join another team');
select is(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')#>'{chapters,0}',
  current_setting('test.passport')::jsonb#>'{chapters,0}','team deletion leaves the released chapter unchanged');
reset role;
rollback to remove_team;
-- An archive cannot be removed directly. A forced shop deletion may remove
-- private records without cancelling previously published chapters.
select throws_ok($$delete from public.equipment where id='38000000-cccc-0000-0000-000000000001'$$,
  '23503',null,'a standalone equipment deletion cannot destroy the archive');
-- The existing customers FK requires removing the customer before deleting a shop.
select throws_ok($$update public.equipment set customer_id=null where id='38000000-cccc-0000-0000-000000000001'$$,
  'P0001',null,'a live customer cannot be silently detached from an archive');
delete from public.customers where id='38000000-ffff-0000-0000-000000000001';
select is((select customer_id from public.equipment where id='38000000-cccc-0000-0000-000000000001'),
  null::uuid,'customer deletion still clears the archived foreign key');
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000001';
set local role authenticated;
select public.manage_service_tag('38000000-cccc-0000-0000-000000000002','38000000-aaaa-0000-0000-000000000001',
  'schedule',now()+interval '1 day',now(),true,true);
select set_config('test.deleted',public.delete_organization('38000000-aaaa-0000-0000-000000000001','Private shop',true)::text,true);
select is(current_setting('test.deleted')::jsonb->>'success','true','owner may delete a shop with an archive '||current_setting('test.deleted'));
reset role;
select is((select count(*)::int from service_passport.custody where equipment_id='38000000-cccc-0000-0000-000000000002'),0,'unpublished first schedule is cancelled on shop deletion');
select throws_ok($$insert into public.equipment(id,organization_id,name,manufacturer,model,serial_number,location,installation_date)
  values ('38000000-cccc-0000-0000-000000000001','38000000-aaaa-0000-0000-000000000002','Different','ACME','ZX','OTHER-0001','Yard',current_date)$$,
  'P0001','This identifier is reserved for an existing sticker','a deleted equipment ID cannot be reused to impersonate the tag');
set local role anon;
select is(jsonb_array_length(public.resolve_service_tag('38000000-cccc-0000-0000-000000000001','A7B9')->'chapters'),2,'published chapters survive shop deletion');
reset role;
select * from finish();
rollback;
