begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set u '66000000-0000-0000-0000-000000000001'
\set org '66000000-0000-0000-0000-000000000002'
\set eq '66000000-0000-0000-0000-000000000003'
\set job '66000000-0000-0000-0000-000000000004'
\set pm '66000000-0000-0000-0000-000000000005'
\set part '66000000-0000-0000-0000-000000000006'
\set other '66000000-0000-0000-0000-000000000007'
\set log '66000000-0000-0000-0000-000000000008'
insert into auth.users(id,email,role,aud,raw_user_meta_data)
values (:'u','write66@example.test','authenticated','authenticated','{"name":"Write test"}');
insert into public.organizations(id,name) values (:'org','Test workshop');
insert into public.organization_members(organization_id,user_id,role,status) values(:'org',:'u','owner','active');
insert into public.equipment(id,organization_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
select id,:'org','Test lift','ACME','A','66','Shop',current_date,100 from (values (:'eq'::uuid),(:'other'::uuid)) v(id);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,has_pm)
values (:'job',:'org',:'eq','Repair','Problem',:'u',true);
insert into public.work_order_notes(work_order_id,content,author_id,hours_worked) values(:'job','Two hours',:'u',2);
insert into public.work_order_costs(work_order_id,description,created_by,quantity,unit_price_cents)
select :'job','Charge '||i,:'u',1,100 from generate_series(1,1001) i;
insert into public.preventative_maintenance(id,work_order_id,equipment_id,organization_id,created_by,checklist_data,status)
values(:'pm',:'job',:'eq',:'org',:'u','[{"answer":"keep"}]','pending');
insert into public.inventory_items(id,organization_id,name) values(:'part',:'org','Old');
insert into public.equipment_part_compatibility(equipment_id,inventory_item_id) values(:'eq',:'part');
select public.invoice_snapshot(:'org',:'job') as snapshot \gset
select is((:'snapshot'::jsonb->'notes'->0->>'hours_worked')::numeric,2::numeric,'B1 includes labor');
select is((select sum((c->>'total_price_cents')::bigint) from jsonb_array_elements(:'snapshot'::jsonb->'costs') c),
  100100::numeric,'B4 includes every charge');
select is(public.invoice_snapshot(:'org',:'job'),:'snapshot'::jsonb,'B4 stable invoice input');
insert into public.quickbooks_export_logs(id,organization_id,work_order_id,realm_id,status) values(:'log',:'org',:'job','test','pending');
insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint,result)
values ('qbo',:'org',:'job','repair','key',jsonb_build_object('state','confirmed','log',:'log','invoiceId','inv','realm','test',
  'data','{"status":"draft","revision":"1","balance":100,"details":{"invoice_date":"2026-12-01","due_date":"2027-01-01","service_dates":{},"qb_line_ids":{"__realm_id":"test","__invoice_id":"inv","line":"7"}}}'::jsonb));
create function pg_temp.reject_write() returns trigger language plpgsql as $$ begin raise exception 'test failure'; end $$;
create trigger fail_mirror before update on public.quickbooks_export_logs for each row execute function pg_temp.reject_write();
select throws_ok(format('select public.finish_invoice_mirror(%L,%L,%L)',:'org',:'job','repair'),'P0001','test failure','B3 rollback');
select ok((select quickbooks_invoice_id is null from public.work_orders where id=:'job'),'B3 no partial reflection');
drop trigger fail_mirror on public.quickbooks_export_logs;
select ok(public.finish_invoice_mirror(:'org',:'job','repair'),'B3 local recovery');
select ok(not public.finish_invoice_mirror(:'org',:'job','repair'),'B3 no second write');
select is((select qb_line_ids->>'line' from public.work_order_invoice_details where work_order_id=:'job'),'7','B3 original line mapping');
select is((select result->>'invoiceId' from public.mutation_receipts where actor_id=:'job' and kind='qbo'),'inv','B3 receipt');
select set_config('request.jwt.claim.sub',:'u',true);
select set_config('request.jwt.claims',json_build_object('sub',:'u','role','authenticated')::text,true);
set local role authenticated;
select jsonb_build_object('equipmentId',:'eq','expectedHours',100,'newHours',110) as meter \gset
select is(public.record_meter_once(:'org',:'eq',:'meter')->>'success','true','M1 first write');
select is(public.record_meter_once(:'org',:'eq',:'meter')->>'success','true','M1 replay');
select throws_ok(format('select public.record_meter_once(%L,%L,%L)',:'org',:'other',:'meter'),'P0001','Meter changed. Review the latest reading.','M1 stale baseline');
select is((select count(*) from public.equipment_working_hours_history where equipment_id=:'eq' and new_hours=110),1::bigint,'M1 one ledger entry');
select ok((public.record_meter_once(:'org',:'eq',:'meter') @> '{"previousHours":100,"savedHours":110}'::jsonb)
  and (public.record_meter_once(:'org',:'eq',:'meter')->>'savedRevision')::timestamptz =
    (select updated_at from public.equipment where id=:'eq'),'M2 replay returns the saved meter transition');
reset role;
insert into public.work_order_images(id,work_order_id,uploaded_by,file_name,file_url)
  values (:'job',:'job',:'u','repair.jpg','repair.jpg');
select updated_at as original_revision from public.work_orders where id=:'job' \gset
set local role authenticated;
select throws_ok(format('select public.set_work_order_creation_image(%L,%L,%L,%L)',:'org',:'job',:'job','2000-01-01'),
  'P0001','Work order changed. Review the creation photo.','Photo cannot bypass a later edit');
select public.set_work_order_creation_image(:'org',:'job',:'job',:'original_revision') as photo_revision \gset
select is(public.set_work_order_creation_image(:'org',:'job',:'job',:'original_revision'),
  :'photo_revision'::timestamptz,'Photo replay returns the original saved version');
select ok((select primary_image_id=:'job' and updated_at=:'photo_revision'::timestamptz
  from public.work_orders where id=:'job'),'Photo version belongs to the updated order');
select jsonb_build_object('job',:'job','version',updated_at,'patch',jsonb_build_object('description','Saved detail'))
  as details from public.work_orders where id=:'job' \gset
select public.edit_work_order_once(:'org',:'job',:'details') as receipt \gset
select ok((:'receipt'::jsonb->>'advance')::boolean and
  (select description='Saved detail' and updated_at=(:'receipt'::jsonb->>'updated_at')::timestamptz
   from public.work_orders where id=:'job'),'Detail edit acknowledges the committed version');
update public.work_orders set description='Later dispatch change' where id=:'job';
select is(public.edit_work_order_once(:'org',:'job',:'details'),:'receipt'::jsonb,'Lost response returns original receipt');
select is((select description from public.work_orders where id=:'job'),'Later dispatch change','Replay preserves later updates');
select throws_ok(format('select public.edit_work_order_once(%L,%L,%L)',:'org',:'job',
  jsonb_set(:'details','{patch,description}','"different"')),'P0001','Operation ID reused for different data','Receipt bound to patch');
select jsonb_set(:'details','{version}','"2000-01-01"') as old_detail \gset
select is(public.edit_work_order_once(:'org',:'other',:'old_detail'),null::jsonb,'No receipt for a stale update');
select public.edit_work_order_once(:'org',:'other',:'old_detail',
  jsonb_build_object('version',updated_at,'patch',:'old_detail'::jsonb->'patch')) as merged_receipt
  from public.work_orders where id=:'job' \gset
select is(public.edit_work_order_once(:'org',:'other',:'old_detail')->>'advance','false',
  'Even a replay of a disjoint merge cannot advance a queued status');
select jsonb_build_object('job',:'job','version',w.updated_at,'patch',jsonb_build_object('title','Changed'),
  'pm',jsonb_build_object('action','remove','id',:'pm','version',p.updated_at,'status',p.status)) as edit
  from public.work_orders w join public.preventative_maintenance p on w.id=p.work_order_id where p.id=:'pm' \gset
reset role;
create trigger fail_parent before update on public.work_orders for each row execute function pg_temp.reject_write();
set local role authenticated;
select throws_ok(format('select public.edit_order_pm(%L,%L,%L)',:'org',:'pm',:'edit'),'P0001','test failure','P1 parent failure');
select ok((select has_pm and p.checklist_data->0->>'answer'='keep' from public.work_orders w join public.preventative_maintenance p on p.work_order_id=w.id where p.id=:'pm'),'P1 answers retained');
reset role;
drop trigger fail_parent on public.work_orders;
update public.preventative_maintenance set status='completed',completed_by=:'u',completed_at=now() where id=:'pm';
set local role authenticated;
select throws_ok(format('select public.edit_order_pm(%L,%L,%L)',:'org',:'pm',:'edit'),'P0001','Inspection changed. Review before removing.','P2 changed status');
select ok((select has_pm and p.status='completed' from public.work_orders w join public.preventative_maintenance p on p.work_order_id=w.id where p.id=:'pm'),'P2 signature retained');
select public.bulk_set_compatibility_rules(:'org',:'part','[{"manufacturer":"OldCo","model":"A"}]');
select jsonb_build_object('item',:'part','version',updated_at,'patch',jsonb_build_object('name','New'),
  'links',jsonb_build_array(:'other'),'rules','[{"manufacturer":"NewCo","model":"B"}]'::jsonb) as patch from public.inventory_items where id=:'part' \gset
reset role;
create trigger fail_links before delete on public.equipment_part_compatibility for each row execute function pg_temp.reject_write();
set local role authenticated;
select throws_ok(format('select public.edit_inventory_item(%L,%L,%L)',:'org',:'part',:'patch'),'P0001','test failure','I1 removal failure');
select ok((select name='Old' from public.inventory_items where id=:'part') and
  (select array_agg(equipment_id) from public.equipment_part_compatibility where inventory_item_id=:'part')=array[:'eq'::uuid],'I1 no partial replacement');
reset role;
drop trigger fail_links on public.equipment_part_compatibility;
create trigger fail_rules before insert on public.part_compatibility_rules for each row execute function pg_temp.reject_write();
set local role authenticated;
select throws_ok(format('select public.edit_inventory_item(%L,%L,%L)',:'org',:'part',:'patch'),'P0001','test failure','I1 rule failure');
select is((select manufacturer from public.part_compatibility_rules where inventory_item_id=:'part'),'OldCo','I1 rule rollback');
select ok((select name='Old' from public.inventory_items where id=:'part') and
  (select array_agg(equipment_id) from public.equipment_part_compatibility where inventory_item_id=:'part')=array[:'eq'::uuid],'I1 item and links restored');
reset role;
drop trigger fail_rules on public.part_compatibility_rules;
set local role authenticated;
select is((public.edit_inventory_item(:'org',:'part',:'patch')).name,'New','I1 retry');
select is((select array_agg(equipment_id) from public.equipment_part_compatibility where inventory_item_id=:'part'),array[:'other'::uuid],'I1 replacement');
select throws_ok(format('select public.edit_inventory_item(%L,%L,%L)',:'org',:'other',jsonb_set(:'patch','{version}','"2000-01-01"')),'P0001','Inventory changed. Reload this part.','I1 stale edit');
select is((public.edit_inventory_item(:'org',:'part',:'patch')).updated_at,
  (select inventory_revision from maintenance.completed_operations
    where org=:'org' and actor=:'u' and kind='inventory-edit' and request_id=:'part'),
  'I1 replay acknowledges the original inventory version');
reset role;
-- Simulate a subsequent transaction without relying on NOW() changing inside this test.
update maintenance.completed_operations set inventory_revision=inventory_revision-interval '1 minute'
  where actor=:'u' and org=:'org' and kind='inventory-edit' and request_id=:'part';
set local role authenticated;
select throws_ok(format('select public.edit_inventory_item(%L,%L,%L)',:'org',:'part',:'patch'),
  'P0001','Inventory changed. Reload this part.','I1 replay never acknowledges a later revision');
reset role;

set local role authenticated;
select jsonb_build_object('itemId',:'part','delta',2,'reason','Received') as stock \gset
select public.adjust_stock_with_receipt(:'org',:'part',:'stock') as adjustment \gset
select is(public.adjust_stock_with_receipt(:'org',:'part',:'stock'),:'adjustment'::jsonb,
  'Stock retry recovers the same receipt');
select is((select count(*) from public.inventory_transactions where inventory_item_id=:'part'
  and change_amount=2),1::bigint,'Stock is received exactly once');
select jsonb_build_object('equipmentId',id,'version',updated_at,'patch',jsonb_build_object('location','Garage'))
  as equipment_edit from public.equipment where id=:'other' \gset
select (equipment_row).location as changed, saved_revision as original_revision
  from public.edit_equipment_once(:'org',:'other',:'equipment_edit') \gset
select is(:'changed'::text,'Garage','Equipment detail was saved');
update public.equipment set location='Yard' where id=:'other';
select ok((select (equipment_row).location='Yard' and saved_revision=:'original_revision'::timestamptz
  from public.edit_equipment_once(:'org',:'other',:'equipment_edit')),
  'Equipment retry returns the original revision without repeating the update');
select is((select count(*) from public.edit_equipment_once(:'org',:'eq',
  jsonb_set(:'equipment_edit','{version}','"2000-01-01"'))),0::bigint,'A stale equipment edit cannot overwrite another change');
reset role;

insert into public.pm_checklist_templates(id,organization_id,name,created_by) values(:'part',:'org','Oil check',:'u');
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,has_pm)
values (:'log',:'org',:'other','Check','Test',:'u',false);
select jsonb_build_object('job',:'log','version',updated_at,'patch',jsonb_build_object('title','Changed'),
  'pm',jsonb_build_object('action','create','templateId',:'part','equipmentId',:'other',
   'items','[{"id":"oil","title":"Check oil"}]'::jsonb)) as enable from public.work_orders where id=:'log' \gset
create trigger fail_checklist before insert on public.preventative_maintenance for each row execute function pg_temp.reject_write();
set local role authenticated;
select throws_ok(format('select public.edit_order_pm(%L,%L,%L)',:'org',:'log',:'enable'),'P0001','test failure','P1 insert failure');
select ok((select not has_pm and title='Check' from public.work_orders where id=:'log'),'P1 flag stays off');
reset role;
drop trigger fail_checklist on public.preventative_maintenance;
set local role authenticated;
select is(public.edit_order_pm(:'org',:'log',:'enable'),:'log'::uuid,'P1 retry enables PM');
select is(public.edit_order_pm(:'org',:'log',:'enable'),:'log'::uuid,'P1 acknowledgement replay');
select ok((select has_pm and title='Changed' and
  (select count(*) from public.preventative_maintenance where work_order_id=:'log')=1 from public.work_orders where id=:'log'),'P1 flag agrees with checklist');
select public.edit_order_inspection(:'org',:'log',:'enable') as creation \gset
select ok((select w.updated_at=(:'creation'::jsonb->>'updated_at')::timestamptz
  and p.id=(:'creation'::jsonb->>'pmId')::uuid and p.updated_at=(:'creation'::jsonb->>'pmRevision')::timestamptz
  from public.work_orders w join public.preventative_maintenance p on p.work_order_id=w.id where w.id=:'log'),
  'A queued inspection creation acknowledges the order and the new checklist');
select jsonb_build_object('job',:'log','version',w.updated_at,'patch','{}'::jsonb,
  'pm',jsonb_build_object('action','replace','id',p.id,'version',p.updated_at,'status',p.status,
    'templateId',:'part','items','[{"id":"air","title":"Air filter"}]'::jsonb)) as swap
  from public.work_orders w join public.preventative_maintenance p on p.work_order_id=w.id where w.id=:'log' \gset
select public.edit_order_inspection(:'org',:'other',:'swap') as swapped \gset
select ok((select checklist_data->0->>'id'='air' and updated_at=(:'swapped'::jsonb->>'pmRevision')::timestamptz
  from public.preventative_maintenance where id=(:'creation'::jsonb->>'pmId')::uuid),
  'A replacement retains the inspection identity and acknowledges its revision');
select jsonb_build_object('job',:'log','version',w.updated_at,'patch','{}'::jsonb,
  'pm',jsonb_build_object('action','remove','id',p.id,'version',p.updated_at,'status',p.status)) as removal
  from public.work_orders w join public.preventative_maintenance p on p.work_order_id=w.id where w.id=:'log' \gset
select public.edit_order_inspection(:'org',:'eq',:'removal') as removed \gset
select ok((select not has_pm and updated_at=(:'removed'::jsonb->>'updated_at')::timestamptz
  from public.work_orders where id=:'log') and not exists(
    select from public.preventative_maintenance where work_order_id=:'log'),
  'Disabling PM acknowledges the saved order after deleting the checklist');
select is(public.edit_order_inspection(:'org',:'eq',:'removal'),:'removed'::jsonb,
  'An interrupted checklist removal can be acknowledged on retry');
reset role;
update public.work_orders set status='submitted',assignee_id=null where id=:'log';
set local role authenticated;
select jsonb_build_object('job',id,'version',updated_at,'acceptance',jsonb_build_object('expectedAssigneeId',null),
  'patch',jsonb_build_object('status','assigned','assignee_id',:'u','acceptance_date','2026-12-20T12:30:00Z',
    'completed_date',null)) as accept_order from public.work_orders where id=:'log' \gset
select is(public.change_order_status_once(:'org',:'eq',jsonb_set(:'accept_order','{version}','"2001-01-01"')),
  null::jsonb,'A stale status cannot advance');
select is(public.change_order_status_once(:'org',:'eq',jsonb_set(:'accept_order','{acceptance,expectedAssigneeId}',to_jsonb(:'u'::text))),
  null::jsonb,'Acceptance checks the previously reviewed assignee');
select public.change_order_status_once(:'org',:'eq',:'accept_order') as acceptance_receipt \gset
select ok((select status='assigned' and assignee_id=:'u' and acceptance_date='2026-12-20T12:30:00Z'::timestamptz
  and updated_at=(:'acceptance_receipt'::jsonb->>'updated_at')::timestamptz from public.work_orders where id=:'log'),
  'Acceptance preserves the event time and confirms its own revision');
select is(public.change_order_status_once(:'org',:'job',jsonb_set(:'accept_order','{acceptance,expectedAssigneeId}',to_jsonb(:'u'::text))),
  null::jsonb,'An order must still be submitted before acceptance');
update public.work_orders set status='in_progress' where id=:'log';
select is(public.change_order_status_once(:'org',:'eq',:'accept_order'),:'acceptance_receipt'::jsonb,
  'A retry after another status change returns the original receipt');
select ok((select status='in_progress' from public.work_orders where id=:'log'),'Retry did not repeat acceptance');
select throws_ok(format('select public.change_order_status_once(%L,%L,%L)',:'org',:'eq',
  jsonb_set(:'accept_order','{patch,status}','"accepted"')),'P0001','Operation ID reused for different data',
  'The status receipt belongs only to this change');
select jsonb_build_object('item',:'part','request',:'u','work',:'log','price',200,'qty',1,'description','Filter') as charge \gset
select public.record_part_use_once(:'org',:'charge') as part_receipt \gset
select is(public.record_part_use_once(:'org',:'charge'),:'part_receipt'::jsonb,'Same part usage receipt on retry');
select is((select count(*) from public.inventory_transactions where id=:'u'),1::bigint,'One stock movement');
select is((select count(*) from public.work_order_costs where id=:'u'),1::bigint,'One part charge');
select throws_ok(format('select public.record_part_use_once(%L,%L)',:'org',jsonb_set(:'charge','{qty}','2')),
  'P0001','Operation ID reused for different data','The charge identity is bound to the quantity');
reset role;
select jsonb_build_object('p_equipment_id',:'other','p_title','History','p_description','Inspection',
  'p_priority','medium','p_status','completed','p_assignee_id',:'u','p_historical_start_date',now()-interval '3 days',
  'p_completed_date',now()-interval '1 day','p_has_pm',true,'p_pm_status','pending','template',:'part','p_due_date',now()-interval '2 days',
  'timed',true,'p_pm_checklist_data','[]'::jsonb) as history \gset
create trigger fail_due before update on public.work_orders for each row when (new.due_date_has_time)
  execute function pg_temp.reject_write();
set local role authenticated;
select throws_ok(format('select public.record_historical_once(%L,%L,%L)',:'org',:'job',:'history'),'P0001','test failure','H1 reject time flag');
reset role;
drop trigger fail_due on public.work_orders;
select is((select count(*) from public.work_orders where organization_id=:'org' and title='History'),0::bigint,'H1 no partial job');
set local role authenticated;
select public.record_historical_once(:'org',:'job',:'history') as original \gset
select is(:'original'::jsonb->>'success','true','H1 created');
select is(public.record_historical_once(:'org',:'job',:'history')->>'work_order_id',:'original'::jsonb->>'work_order_id','H1 same id');
select is((select count(*) from public.work_orders where organization_id=:'org' and title='History' and due_date_has_time),1::bigint,'H1 exactly one timed order');
select is((select template_id from public.preventative_maintenance where id=(:'original'::jsonb->>'pm_id')::uuid),:'part'::uuid,'H1 template stored');
select is((select count(*) from public.work_order_status_history where work_order_id=(:'original'::jsonb->>'work_order_id')::uuid and new_status='submitted'),1::bigint,'H1 one timeline');
reset role;
select is((select count(*) from public.equipment where organization_id=:'org' and serial_number='66'),2::bigint,
  'E1 independent machines may share a serial number');
insert into public.work_order_images(work_order_id,file_url,file_name,uploaded_by)
values(:'job',:'u'||'/'||:'job'||'/test.jpg','Test',:'u');
insert into storage.objects(bucket_id,name) values('work-order-images',:'u'||'/'||:'job'||'/test.jpg');
insert into equipment_finance.files(organization_id,equipment_id,mode,stage,terms,balance)
values(:'org',:'eq','ledger','open','{}',1);
set constraints all immediate;
set local role authenticated;
select throws_ok(format('select public.delete_equipment_atomic(%L,%L)',:'org',:'eq'),'23503',null,'D1 financed unit retained');
reset role;
select ok(exists(select from public.work_order_notes where work_order_id=:'job') and
  exists(select from public.work_orders where id=:'job') and exists(select from public.equipment where id=:'eq'),'D1 retained children');
select is((select count(*) from public.pending_file_removals where split_part(path,'/',2)=:'job'),0::bigint,
  'D1 financing refusal enqueues no files');
delete from equipment_finance.files where equipment_id=:'eq';
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by)
values(:'part',:'org',:'eq','Second','Test',:'u');
create trigger fail_child before delete on public.work_orders for each row when (old.title='Second') execute function pg_temp.reject_write();
select throws_ok(format('select public.delete_equipment_atomic(%L,%L)',:'org',:'eq'),'P0001','A work order must be retained','D1 second child rejected');
select is((select count(*) from public.work_orders where equipment_id=:'eq'),2::bigint,'D1 both children survive');
select is((select count(*) from public.work_order_notes where work_order_id=:'job'),1::bigint,'D1 first child note survives');
select is((select count(*) from public.pending_file_removals where split_part(path,'/',2)=:'job'),0::bigint,
  'D1 second refusal enqueues no files');
drop trigger fail_child on public.work_orders;
select public.delete_equipment_atomic(:'org',:'eq');
select ok(not exists(select from public.work_order_notes where work_order_id=:'job') and
  not exists(select from public.work_orders where id=:'job') and not exists(select from public.equipment where id=:'eq'),'D1 clean removal');
select is((select count(*) from public.pending_file_removals where split_part(path,'/',2)=:'job'),1::bigint,
  'D1 one cleanup job after successful removal');

select * from finish();
rollback;
