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
update service_passport.custody set scheduled_at=now() where equipment_id='38000000-cccc-0000-0000-000000000001';
select service_passport.run_due_releases();
select service_passport.run_due_releases();
select throws_ok($$insert into public.work_orders(organization_id,equipment_id,title,description,created_by)
  values('38000000-aaaa-0000-0000-000000000001','38000000-cccc-0000-0000-000000000001','Late order','Private','38000000-0000-0000-0000-000000000001')$$,
  'P0001','This equipment is no longer tracked by the shop','no new work on the archived machine');
select is((select status::text from public.equipment where id='38000000-cccc-0000-0000-000000000001'),'inactive','seller retains inactive record');
select is((select count(*)::int from public.notifications where data->>'equipment_id'='38000000-cccc-0000-0000-000000000001' and title like 'Open work%'),1,'one unfinished-job notification even after retry');
select is((select count(*)::int from public.work_orders where equipment_id='38000000-cccc-0000-0000-000000000001'),3,'private tickets retained');
reset role;
set local request.jwt.claim.sub = '38000000-0000-0000-0000-000000000002';
set local role authenticated;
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
select * from finish();
rollback;
