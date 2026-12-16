begin;
select no_plan();
\set owner '40000000-0000-0000-0000-000000000001'
\set viewer '40000000-0000-0000-0000-000000000002'
\set outsider '40000000-0000-0000-0000-000000000003'
\set org '40000000-aaaa-0000-0000-000000000001'
\set other '40000000-aaaa-0000-0000-000000000002'
\set team '40000000-bbbb-0000-0000-000000000001'
\set machine '40000000-cccc-0000-0000-000000000001'
\set ticket '40000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('40000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'desk-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'viewer',:'org','member'),(:'outsider',:'other','admin');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.team_members(team_id,user_id,role) values (:'team',:'viewer','viewer');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','TEST4001','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'ticket',:'org',:'machine','INTERNAL ONLY','Private shop notes',:'owner','medium');

insert into public.work_order_notes(work_order_id,author_id,content,is_private) values
  (:'ticket',:'owner','Public service note',false),(:'ticket',:'owner','Private service note',true);
insert into public.preventative_maintenance(work_order_id,organization_id,equipment_id,created_by,status,completed_at,checklist_data)
  values (:'ticket',:'org',:'machine',:'owner','completed',now(),
          '[{"section":"Oil","title":"Filter","condition":1,"notes":"Private service note","photo_url":"secret"}]');
insert into public.customers(organization_id,name) values (:'other','Another shop');
select ok(not has_function_privilege('anon','public.import_shop_rows(uuid,text,jsonb)','execute'),'no public import');
select ok(not has_function_privilege('anon','public.export_shop_page(uuid,text,jsonb)','execute'),'no public export');
select ok(not has_function_privilege('anon','public.service_file(uuid,uuid,uuid)','execute'),'no public history');

set local role authenticated;
set local request.jwt.claim.sub = :'viewer';
select throws_ok(format('select public.import_shop_rows(%L,''parts'',''[]'')',:'org'),'P0001','Shop administrator required','member cannot import');
select throws_ok(format('select public.export_shop_page(%L,''equipment'')',:'org'),'P0001','Active owner required','member cannot export');
set local request.jwt.claim.sub = :'outsider';
select throws_ok(format('select public.service_file(%L,%L)',:'org',:'machine'),'P0001','Shop administrator required','unrelated admin cannot read service file');
select throws_ok(format('select public.export_shop_page(%L,''customers'')',:'other'),'P0001','Active owner required','admin cannot export all data');
select throws_ok(format('select public.import_shop_rows(%L,''customers'',''[]'')',:'org'),'P0001','Shop administrator required','no cross-shop import');

set local request.jwt.claim.sub = :'owner';
select throws_ok(format('select public.export_shop_page(%L,''organization_members'')',:'org'),'P0001','Unknown shop section','no arbitrary tables');
select is(public.import_shop_rows(:'org','customers','[{"name":"Test","email":"Shop@example.com"},{"name":" test "},{"name":"Other","email":"shop@example.com"}]'),
          '{"inserted":1,"skipped":2}'::jsonb,'case-insensitive customer matching');
select throws_ok(format('select public.import_shop_rows(%L,''parts'',%L)',:'org','[{"name":"Roll back"},{"name":"Negative","quantity_on_hand":-1}]'),
                 'P0001','Invalid stock or cost','reject invalid inventory');
select is(jsonb_array_length(public.export_shop_page(:'org','inventory_items')),0,'roll back the whole upload');
select is(public.import_shop_rows(:'org','parts','[{"name":"Oil","quantity_on_hand":9,"sku":"Zero01","default_unit_cost":20.22},{"name":"Oil2","sku":"zero01"}]'),
          '{"inserted":1,"skipped":1}'::jsonb,'duplicate SKU skipped');
select is(public.import_shop_rows(:'org','parts','[{"name":"Oil","quantity_on_hand":9,"sku":"Zero01"}]')->>'skipped','1','retry is safe');
select is(public.export_shop_page(:'org','inventory_transactions')#>>'{0,change_amount}','9','opening balance recorded');
select is(jsonb_array_length(public.export_shop_page(:'org','customers')),1,'no other customer records');
select is(jsonb_array_length(public.export_shop_page(:'org','work_order_notes')),1,'no private notes');
select is(public.export_shop_page(:'org','work_order_notes')#>>'{0,content}','Public service note','non-private note exported');
select ok(jsonb_typeof(public.export_shop_page(:'org',section))='array','read export section '||section)
from unnest(array[
  'organizations', 'customers', 'customer_sites', 'customer_contacts', 'external_customer_contacts',
  'teams', 'team_members', 'equipment', 'equipment_notes', 'equipment_status_history',
  'equipment_working_hours_history', 'work_orders', 'work_order_equipment', 'work_order_notes',
  'work_order_status_history', 'work_order_costs', 'work_order_invoice_details', 'inventory_items',
  'inventory_transactions', 'equipment_part_compatibility', 'part_identifiers',
  'part_compatibility_rules', 'part_alternate_groups', 'part_alternate_group_members',
  'preventative_maintenance', 'pm_checklist_templates', 'pm_interval_policies', 'pm_status_history',
  'pm_template_compatibility_rules', 'pm_settings', 'pm_drafts', 'estimates', 'cores', 'pricing',
  'custody', 'operator_checklist_templates', 'equipment_operator_checkin_settings',
  'operator_checkin_submissions', 'quick_forms', 'quick_form_submissions'
]) section;
select is(public.service_file(:'org',:'machine')->'jobs','[]'::jsonb,'open work excluded');
insert into public.work_order_costs(work_order_id,description,quantity,unit_price_cents,created_by)
  values (:'ticket','Labor - INTERNAL ONLY',2,15400,:'owner');
update public.work_orders set status='completed',completed_date=now() where id=:'ticket';
select is((public.service_file(:'org',:'machine',:'ticket')#>>'{jobs,0,labor}')::numeric,2::numeric,'total labor without rates or description');
select is(public.service_file(:'org',:'machine',:'ticket')#>>'{jobs,0,checklist,0,title}','Filter','print completed checklist');
select ok(public.service_file(:'org',:'machine',:'ticket')::text !~ 'Private|INTERNAL|secret|TEST4001','no raw notes, order title, photos or full serial');
select is(public.service_file(:'org',:'machine')#>>'{jobs,0,checklist}',null,'no checklist text on history');
reset role;
insert into public.customers(organization_id,name) select :'org','Client '||n from generate_series(1,250) n;
set local role authenticated;
select public.export_shop_page(:'org','customers') as first_page \gset
select is(jsonb_array_length(:'first_page'),250,'page size is bounded');
select is(jsonb_array_length(public.export_shop_page(:'org','customers',(:'first_page')::jsonb->249)),1,'resume after the last key');
select * from finish();
rollback;
