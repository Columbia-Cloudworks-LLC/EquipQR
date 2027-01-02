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

select set_config('request.jwt.claim.sub',:'u',true);
select set_config('request.jwt.claims',json_build_object('sub',:'u','role','authenticated')::text,true);
insert into public.inventory_items(id,organization_id,name,quantity_on_hand,low_stock_threshold) values(:'part',:'org','Item A',10,2);
select throws_ok(format('update public.work_orders set title=%L where id=%L','',:'job'),'23514',null,'C1 empty title');
select throws_ok(format('update public.work_orders set title=%L where id=%L',repeat('t',101),:'job'),'23514',null,'C1 101 title');
select throws_ok(format('update public.inventory_items set name=%L where id=%L','',:'part'),'23514',null,'C1 empty item name');
select throws_ok(format('update public.inventory_items set name=%L where id=%L',repeat('n',256),:'part'),'23514',null,'C1 256 name');
update public.work_orders set title=repeat('t',100) where id=:'job';
update public.inventory_items set name=repeat('n',255) where id=:'part';
select ok(true,'C1 100 title / 255 name accepted');
select jsonb_build_object('organization_id',:'org','id',:'pm','name','Field team') as team \gset
create function pg_temp.fail_manager() returns trigger language plpgsql as $$ begin raise exception 'manager failed'; end $$;
create trigger manager_failure before insert on public.team_members for each row execute function pg_temp.fail_manager();
set local role authenticated;
select throws_ok(format('select public.create_team_with_manager(%L)',:'team'),'P0001','manager failed','T1 reject failed manager');
reset role;
select is((select count(*) from public.teams where id=:'pm'),0::bigint,'T1 no orphan');
drop trigger manager_failure on public.team_members;
set local role authenticated;
select is((public.create_team_with_manager(:'team')).id,:'pm'::uuid,'T1 saved');
select is((public.create_team_with_manager(:'team')).id,:'pm'::uuid,'T1 replay');
reset role;
select is((select count(*) from public.team_members where team_id=:'pm' and user_id=:'u' and role='manager'),1::bigint,'T1 exactly one manager');

insert into public.inventory_transactions(organization_id,inventory_item_id,previous_quantity,new_quantity,change_amount,transaction_type)
select :'org',:'part',1,2,1,'initial' from generate_series(1,1001);
insert into public.inventory_items(id,organization_id,name,quantity_on_hand,low_stock_threshold)
select gen_random_uuid(),:'org','Part '||i,case when i=1 then 0 else 10 end,2 from generate_series(1,501) i;
insert into public.inventory_transactions(organization_id,inventory_item_id,previous_quantity,new_quantity,change_amount,transaction_type)
select :'org',id,1,2,1,'initial' from public.inventory_items where organization_id=:'org' and id<>:'part';
insert into public.part_alternate_groups(organization_id,name) select :'org','Group '||i from generate_series(1,1001) i;
insert into public.part_alternate_group_members(group_id,inventory_item_id)
select id,:'part' from public.part_alternate_groups where organization_id=:'org';
select is((select coalesce(sum(memberships),0) from public.part_activity(:'org','2000-01-01') where item=:'part')+
  coalesce((select sum(memberships) from public.part_activity(:'org','2000-01-01',(select item from public.part_activity(:'org','2000-01-01') offset 499 limit 1)) where item=:'part'),0),
  1001::numeric,'S1 membership counts past row cap');
select is((select count(changed) from public.part_activity(:'org','2000-01-01'))+
  (select count(changed) from public.part_activity(:'org','2000-01-01',(select item from public.part_activity(:'org','2000-01-01') offset 499 limit 1))),
  502::bigint,'S1 all adjustment groups across pages');
select is(jsonb_array_length(public.inventory_window(:'org','{"lowStockOnly":true}',0,50)->'rows'),1,'S2 low stock on server');
select is(jsonb_array_length(public.inventory_window(:'org','{}',0,20)->'rows'),20,'S2 single page');
select is(public.inventory_window(:'org','{"quick":["has-alternates"]}',0,20)->>'total','1','S2 server-side chips');
select is(public.inventory_window(:'org','{"sortBy":"alternate_groups","sortOrder":"desc"}',0,20)->'rows'->0->>'groups','1001','S2 global sort');

insert into public.work_orders(organization_id,equipment_id,title,description,created_by)
select :'org',:'eq','Order '||i,'Test',:'u' from generate_series(1,1000) i;
-- Keep the photo-bearing job beyond the first 1,000 while exercising ties.
update public.work_orders set created_date=now()-interval '1 day' where id=:'job';
with first_page as (
  select id,created_date from public.work_orders where organization_id=:'org' order by created_date desc,id limit 200
), last_row as (
  select * from first_page order by created_date,id desc limit 1
), remaining as (
  select w.id from public.work_orders w cross join last_row c where w.organization_id=:'org'
    and (w.created_date<c.created_date or (w.created_date=c.created_date and w.id>c.id))
), all_rows as (select id from first_page union all select id from remaining)
select is((select count(distinct id) from all_rows),1001::bigint,'S9 no missing tied timestamps');
insert into public.preventative_maintenance(work_order_id,equipment_id,organization_id,created_by,status)
values(:'job',:'eq',:'org',:'u','pending');
insert into public.work_order_images(id,work_order_id,file_url,file_name,uploaded_by)
select id::uuid,:'job',:'u'||'/'||:'job'||'/'||id||'.jpg','Test',:'u' from (values (:'part'),(:'pm')) i(id);
update public.work_orders set primary_image_id=:'part' where id=:'job';
select is((select count(*) from public.work_order_images i join public.work_orders w on w.id=i.work_order_id where w.id=:'job'),2::bigint,'D2 all images');
update public.work_orders set primary_image_id=null where id=:'job';
select is((select count(*) from public.work_order_images i join public.work_orders w on w.id=i.work_order_id where w.id=:'job'),2::bigint,'D2 independent of primary');
select is(public.equipment_delete_impact(:'eq'),'{"workOrders":1001,"pmCount":1,"workOrderImages":2,"equipmentNoteImages":0}'::jsonb,'S10 independent full counts');
insert into public.preventative_maintenance(work_order_id,equipment_id,organization_id,created_by,status)
values(:'job',:'other',:'org',:'u','pending');
select is((select count(distinct equipment_id) from public.preventative_maintenance where work_order_id=:'job'),2::bigint,
  'P3 independent checklists for different machines');
insert into storage.objects(bucket_id,name) select 'work-order-images',file_url from public.work_order_images where work_order_id=:'job';
select is(public.delete_work_order_cascade(:'job')->>'success','true','D3 delete committed');
select is((select count(*) from public.pending_file_removals where split_part(path,'/',2)=:'job'),2::bigint,'D3 every path queued');
select is((select count(*) from storage.objects where split_part(name,'/',2)=:'job'),2::bigint,'D3 stored files left to the worker');

-- A dispatcher claims the submitted order while the first reader is offline.
insert into auth.users(id,email,role,aud,raw_user_meta_data) values (:'log','dispatcher66@example.test','authenticated','authenticated','{"name":"Dispatcher"}');
insert into public.organization_members(organization_id,user_id,role,status) values(:'org',:'log','admin','active');
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status)
values (:'part',:'org',:'other','Acceptance','Problem',:'u','submitted');
select updated_at as t0 from public.work_orders where id=:'part' \gset
update public.work_orders set assignee_id=:'log',status='in_progress' where id=:'part';
select count(*) as initial_history from public.work_order_status_history where work_order_id=:'part' \gset
with accepted as (update public.work_orders set assignee_id=:'u',status='assigned'
  where id=:'part' and organization_id=:'org' and status='submitted' and assignee_id is null and updated_at=:'t0' returning id)
select is((select count(*) from accepted),0::bigint,'W2 stale acceptance loses the conditional update');
select ok((select assignee_id=:'log' and status='in_progress' from public.work_orders where id=:'part'),'W2 dispatcher retained');
select is((select count(*) from public.work_order_status_history where work_order_id=:'part'),:'initial_history'::bigint,'W2 no second status history');
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status)
values (:'other',:'org',:'other','Available','Problem',:'u','submitted');
select updated_at as t1 from public.work_orders where id=:'other' \gset
select count(*) as n_history from public.work_order_status_history where work_order_id=:'other' \gset
update public.work_orders set assignee_id=:'u',status='assigned'
  where id=:'other' and organization_id=:'org' and status='submitted' and assignee_id is null and updated_at=:'t1';
select is((select count(*) from public.work_order_status_history where work_order_id=:'other'),:'n_history'::bigint+1,'W2 exactly one acceptance transition');

-- Match the B-tree prefix and direction, including both partial feeds.
with expected(label,rel,keys,predicate) as (values
  ('S8','public.equipment_operator_checkin_settings','token_rotated_by',null),
  ('S8','public.member_removal_audit','organization_id',null),
  ('S8','public.operator_checkin_submissions','settings_id',null),
  ('S8','public.operator_checklist_templates','created_by',null),
  ('S8','public.operator_checklist_templates','updated_by',null),
  ('S8','public.parts_consumers','assigned_by',null),
  ('S8','public.pm_interval_policies','created_by',null),
  ('S8','public.pm_interval_policies','pm_template_id',null),
  ('S8','public.pm_interval_policies','updated_by',null),
  ('S8','public.quick_forms','created_by',null),
  ('S8','public.quick_forms','token_rotated_by',null),
  ('S8','public.quick_forms','updated_by',null),
  ('S8','repair_desk.invoice_amount_checks','organization_id',null),
  ('S8','service_passport.custody','organization_id',null),
  ('S8','service_passport.requests','equipment_id',null),
  ('S8','service_passport.verifications','equipment_id',null),
  ('S8','public.support_access_events','organization_id',null),
  ('S8','public.work_order_notes','last_modified_by',null),
  ('S4','public.notifications','organization_id, user_id, read, created_at DESC','is_global = false'),
  ('S4','public.notifications','user_id, read, created_at DESC','is_global = true'),
  ('S3','public.equipment_working_hours_history','equipment_id, created_at DESC, id',null),
  ('S6','public.work_orders','invoice_last_attempt_at NULLS FIRST, id','quickbooks_invoice_id'),
  ('S9','public.work_orders','organization_id, created_date DESC, id',null),
  ('S2','public.inventory_items','organization_id, name, id',null),
  ('S1','public.inventory_transactions','organization_id, created_at DESC, inventory_item_id',null)
)
select ok(exists (
  select from pg_index i join pg_class c on c.oid=i.indexrelid join pg_am am on am.oid=c.relam
  where i.indrelid=rel::regclass and i.indisvalid and am.amname='btree'
    and pg_get_indexdef(i.indexrelid) like '%('||keys||')%'
    and ((predicate is null and i.indpred is null) or pg_get_expr(i.indpred,i.indrelid) like '%'||predicate||'%')
),label||' '||rel||' '||keys) from expected;
select * from finish();
rollback;
