begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set m '70000000-0000-0000-0000-000000000001'
\set c '70000000-0000-0000-0000-000000000002'
\set org '70000000-0000-0000-0000-000000000003'
\set job '70000000-0000-0000-0000-000000000004'
\set part '70000000-0000-0000-0000-000000000005'
\set lot '70000000-0000-0000-0000-000000000006'
\set dev '70000000-0000-0000-0000-000000000007'
\set other '70000000-0000-0000-0000-000000000008'
insert into auth.users(id,email,role,aud,raw_user_meta_data)
values (:'m','lead70@example.test','authenticated','authenticated','{"name":"Lead"}'),
       (:'c','counter70@example.test','authenticated','authenticated','{"name":"Counter"}');
insert into public.organizations(id,name) values(:'org','Shop'),(:'other','Second');
insert into public.organization_members(organization_id,user_id,role,status)
values(:'org',:'m','owner','active'),(:'org',:'c','member','active');
select set_config('request.jwt.claim.sub',:'m',true);
insert into public.inventory_items(id,organization_id,name,sku,location,quantity_on_hand,low_stock_threshold,created_by)
values(:'part',:'org','Filter','CAT-1R-0749','Bin A-02',3,0,:'m');
create function pg_temp.receive(action text, args jsonb default '{}') returns jsonb language sql as $$
 select public.receive_inventory('70000000-0000-0000-0000-000000000003',action,
  jsonb_build_object('request',gen_random_uuid(),'job','70000000-0000-0000-0000-000000000004',
      'id','70000000-0000-0000-0000-000000000006','device','70000000-0000-0000-0000-000000000007')||args)
$$;
create function pg_temp.rejected(action text, args jsonb) returns boolean language plpgsql as $$
begin perform pg_temp.receive(action,args);return false;
exception when raise_exception or insufficient_privilege or sqlstate 'PT409' then return true; end $$;
grant execute on function pg_temp.receive(text,jsonb),pg_temp.rejected(text,jsonb) to authenticated;
\set machine '70000000-0000-0000-0000-000000000009'
\set ticket '70000000-0000-0000-0000-000000000010'
\set team '70000000-0000-0000-0000-000000000011'
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','RECEIPT7001','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'ticket',:'org',:'machine','Scheduled service','Inspect filter',:'m','medium');
set local role authenticated;
select pg_temp.receive('create','{"title":"Winter","containers":["C1","C2"]}');
select pg_temp.receive('bin','{"bin":"A-02"}');
select pg_temp.receive('bin','{"bin":"B-01"}');
-- Alternate verification and directional matching.
\set alt '70000000-0000-0000-0000-000000000012'
\set grp '70000000-0000-0000-0000-000000000013'
\set ident '70000000-0000-0000-0000-000000000014'
insert into public.inventory_items(id,organization_id,name,sku,quantity_on_hand,low_stock_threshold,created_by)
 values(:'alt',:'org','Substitute','WIX-222',0,0,:'m');
select throws_ok(format('insert into public.part_alternate_groups(organization_id,name,status,created_by) values (%L,''Bad'',''verified'',%L)',:'org',:'m'),
 'P0001',null,'an empty group cannot start verified');
insert into public.part_alternate_groups(id,organization_id,name,created_by) values(:'grp',:'org','Filter kit',:'m');
insert into public.part_alternate_group_members(group_id,inventory_item_id,is_primary)
 values(:'grp',:'part',true),(:'grp',:'alt',false);
select throws_ok(format('update public.part_alternate_groups set status=''verified'' where id=%L',:'grp'),
 'P0001',null,'fit and evidence required');
update public.part_alternate_groups set status='verified', description='D5', notes='Dealer catalogue 24',
 replaces_primary=true, verified_by=:'c' where id=:'grp';
select is((select verified_by from public.part_alternate_groups where id=:'grp'),:'m'::uuid,'actual reviewer recorded');
-- A number on an inventory member also finds the replacements for that member.
insert into public.part_identifiers(organization_id,inventory_item_id,identifier_type,raw_value,norm_value,created_by)
 values (:'org',:'part','oem','OEM-8042','oem-8042',:'m'),(:'org',:'alt','oem','OE-2508','oe-2508',:'m');
select is(public.inventory_window(:'org','{"search":"OEM8042"}',0,20)->>'total','2','linked OEM number finds both the primary and its substitute');
select ok(exists(select from jsonb_array_elements(public.inventory_window(:'org','{"search":"OEM80"}',0,20)->'rows') p
 where p->>'id'=:'alt' and p->'crossReferences' @> '[{"number":"oem8042","verified":true}]'::jsonb),'partial search retains the verified linked number on the substitute');
select is(public.inventory_window(:'org','{"search":"OE2508"}',0,20)->>'total','1','linked secondary number never reverses the substitution');
select is(public.inventory_window(:'org','{"search":"CAT1R0749"}',0,20)->>'total','2','find forward replacement');
select is(public.inventory_window(:'org','{"search":"WIX222"}',0,20)->>'total','1','do not reverse one-way replacement');
select is((select count(*) from public.get_alternates_for_part_number(:'org','CAT1R') where inventory_item_id=:'alt'),1::bigint,
  'partial normalized primary SKU finds its one-way substitution');
select is((select count(*) from public.get_alternates_for_part_number(:'org','WIX2') where inventory_item_id=:'part'),0::bigint,
  'partial secondary SKU never reverses the substitution');
select is((select count(*) from public.get_alternates_for_part_number(:'org','WIX222') where inventory_item_id=:'part'),0::bigint,'number lookup honors direction');
select is((select count(*) from public.get_alternates_for_inventory_item(:'org',:'alt') where inventory_item_id=:'part'),0::bigint,'item lookup honors direction');
update public.part_alternate_groups set replaces_primary=false where id=:'grp';
insert into public.part_identifiers(id,organization_id,identifier_type,raw_value,norm_value,created_by)
 values (:'ident',:'org','oem','GN-105295','gn-105295',:'m');
insert into public.part_alternate_group_members(group_id,part_identifier_id) values(:'grp',:'ident');
select is((select status::text from public.part_alternate_groups where id=:'grp'),'unverified','member change withdraws verification');
select ok(not exists(select from public.get_alternates_for_part_number(:'org','GN105295') where group_verified),'new number is pending');
select is(public.inventory_window(:'org','{"search":"GN105295"}',0,20)->>'total','2','both candidate SKUs found');
reset role;
select ok(exists(select from warehouse.alternate_reviews where group_id=:'grp' and jsonb_array_length(members)=2),'review history retained');
set local role authenticated;

-- One transaction per page. Retry action IDs, isolate bad rows and reject stale scans.
select jsonb_build_object('rows',jsonb_build_array(
 jsonb_build_object('action','receive','params',jsonb_build_object('request',gen_random_uuid(),'id',:'lot','version',0,
 'source','C1','tag','P01','bin','A-02','qty',6,'expected',6,'unit','ea','item',:'part',
 'data','{"quantity":"6","condition":"sealed","sku":"CAT-1R-0749"}'::jsonb)),
 jsonb_build_object('action','batch','params','{}'::jsonb))) as batch \gset
select is(pg_temp.receive('batch',:'batch')#>>'{0,saved}','true','post a valid batch row');
select is(pg_temp.receive('batch',:'batch')#>>'{0,replayed}','true','replay does not duplicate receipt');
select ok(pg_temp.receive('batch',:'batch')#>>'{1,error}' is not null,'bad rows report individual errors');
select set_config('request.jwt.claim.sub',:'c',true);
select ok(pg_temp.receive('batch',:'batch')#>>'{0,error}' is not null,'batch respects manager permissions');
select set_config('request.jwt.claim.sub',:'m',true);
select pg_temp.receive('approve',jsonb_build_object('version',1,'decision',jsonb_build_object(
 'keep',3,'planned',1,'workOrder',:'ticket','spares',1,'fit','ZX','test','sealed','reason','service',
 'fitConfirmed',true,'finalLabels',true,'destination','B-01')));
select is(public.inventory_window(:'org',jsonb_build_object('itemIds',jsonb_build_array(:'part')),0,20)#>>'{rows,0,availableUnits}','3','pending reserved units excluded once');
select pg_temp.receive('label','{"version":2,"label":"printed","copies":2}');
select ok(pg_temp.rejected('label',jsonb_build_object('version',3,'label','place','bin','B-01','copy',1,'scan',:'lot')),'wrong destination rejected');
select pg_temp.receive('label',jsonb_build_object('version',3,'label','place','bin','A-02','copy',1,'scan',:'lot'));
select ok(pg_temp.rejected('label',jsonb_build_object('version',4,'label','place','bin','A-02','copy',1,'scan',:'lot')),'duplicate placement rejected');
select pg_temp.receive('label',jsonb_build_object('version',4,'label','place','bin','B-01','copy',2,'scan',:'lot'));
select pg_temp.receive('transfer','{"version":5,"source":"B-01","bin":"A-02","qty":3}');
select is(pg_temp.receive('read')#>>'{lots,0,stickers,0,copy}','1','keep verified hold sticker');
-- Split held stock while a transfer is still pending, then reprint the source.
-- Keep the original transfer case below independent of this split.
savepoint pending_split;
select pg_temp.receive('split_hold','{"version":6,"qty":1,"tag":"HOLD-01","reason":"reinspect"}');
select p->'stickers' as after_split from jsonb_array_elements(pg_temp.receive('read')->'lots') p
 where p->>'id'=:'lot' \gset
select pg_temp.receive('label','{"version":7,"label":"printed","copies":2}');
select p->'stickers' as after_reprint from jsonb_array_elements(pg_temp.receive('read')->'lots') p
 where p->>'id'=:'lot' \gset
rollback to pending_split;
select is(:'after_split'::jsonb,'[]'::jsonb,'separating held stock retires the retained hold sticker');
select is(jsonb_array_length(:'after_reprint'::jsonb),2,'replacement print contains only the two current shop destinations');
select ok(not (:'after_reprint'::jsonb @> '[{"copy":1}]'::jsonb),'old hold copy cannot be scanned for the source lot');
select pg_temp.receive('label','{"version":6,"label":"printed","copies":2}');
select ok(pg_temp.rejected('label',jsonb_build_object('version',7,'label','place','bin','B-01','copy',2,'scan',:'lot')),'superseded copy rejected');
select pg_temp.receive('label',jsonb_build_object('version',7,'label','place','bin','A-02','copy',3,'scan',:'lot'));
select pg_temp.receive('label',jsonb_build_object('version',8,'label','place','bin','B-01','copy',4,'scan',:'lot'));
select is(public.inventory_window(:'org',jsonb_build_object('itemId',:'part'),0,1)#>'{rows,0,pickableBins}','{"A-02":3,"B-01":0}'::jsonb,'pickable bins exclude reservations');
select pg_temp.receive('issue_plan','{"version":9}');
select is(public.inventory_window(:'org',jsonb_build_object('itemId',:'part'),0,1)#>'{rows,0,shopBins}','{"A-02":3,"B-01":1}'::jsonb,'planned pick came from reserved bin');
-- In pgTAP every now() in a test file is identical. Give the opening stock a
-- genuinely earlier timestamp, as in a count posted before the approval RPC.
reset role;
alter table public.inventory_items disable trigger update_inventory_items_updated_at;
update public.inventory_items set updated_at=now()-interval '1 hour' where id=:'part' and organization_id=:'org';
alter table public.inventory_items enable trigger update_inventory_items_updated_at;
set local role authenticated;
-- Two separately tagged lots counted at the same stock version must post together.
select pg_temp.receive('receive',jsonb_build_object('id',:'dev','version',0,'source','C2','tag','P02','bin','A-02',
 'unit','ea','item',:'part','qty',1,'data','{"condition":"sealed"}'::jsonb));
select pg_temp.receive('receive',jsonb_build_object('id',:'other','version',0,'source','C1','tag','P03','bin','B-01',
 'unit','ea','item',:'part','qty',1,'data','{"condition":"sealed"}'::jsonb));
select pg_temp.receive('receive',jsonb_build_object('id',:'machine','version',0,'source','C1','tag','P04','bin','B-01',
 'unit','ea','item',:'part','qty',1,'data','{"condition":"sealed"}'::jsonb));
-- Two more lots from the same opening count will arrive on later pages.
select pg_temp.receive('receive',jsonb_build_object('id',:'team','version',0,'source','C1','tag','P05','bin','B-01',
 'unit','ea','item',:'part','qty',1,'data','{"condition":"sealed"}'::jsonb));
select pg_temp.receive('receive',jsonb_build_object('id',:'grp','version',0,'source','C2','tag','P06','bin','A-02',
 'unit','ea','item',:'part','qty',1,'data','{"condition":"sealed"}'::jsonb));
-- A third lot was counted before an unrelated movement. It must stay on hold.
reset role;
update warehouse.lots set stock_version=now()-interval '2 hours' where id=:'machine' and job=:'job';
set local role authenticated;
select jsonb_build_object('rows',jsonb_agg(jsonb_build_object('action','approve','params',jsonb_build_object(
 'request',gen_random_uuid(),'id',id,'version',1,'decision','{"keep":1,"reason":"filter","test":"sealed","fit":"ZX","fitConfirmed":true,"finalLabels":true}'::jsonb)))) as two
 from unnest(array[:'dev',:'other']) id \gset
select pg_temp.receive('batch',jsonb_set(:'two','{rows,2}',
 jsonb_set(jsonb_set(:'two'::jsonb#>'{rows,0}','{params,id}',to_jsonb(:'machine'::text)),
  '{params,request}',to_jsonb(gen_random_uuid())))) as posted \gset
select is(:'posted'::jsonb-2,'[{"saved":true},{"saved":true}]'::jsonb,'same SKU across containers, separate lots');
select ok(:'posted'::jsonb#>>'{2,error}' like 'Stock changed%', 'earlier external change still requires review');
select is(pg_temp.receive('batch',:'two'),'[{"replayed":true},{"replayed":true}]'::jsonb,'same batch retry does not double post');
select is((select count(*) from public.inventory_transactions where inventory_item_id=:'part' and change_amount=1),
  2::bigint,'only one posting for each of the two tags');
-- A new RPC has no in-memory checked map. Only a matching prior approval
-- can establish continuity. The next real stock change must still block it.
select jsonb_build_object('rows',jsonb_build_array(jsonb_build_object(
  'action','approve','priorApproval',:'two'::jsonb#>>'{rows,1,params,request}',
  'params',(:'two'::jsonb#>'{rows,0,params}')||jsonb_build_object('id',:'team','request',gen_random_uuid())
))) as page2 \gset
select ok(pg_temp.receive('batch',jsonb_set(:'page2','{rows,0,priorApproval}',to_jsonb(gen_random_uuid())))#>>'{0,error}'
 like 'Stock changed%','an unknown approval cannot release the next page');
select is(pg_temp.receive('batch',:'page2'),'[{"saved":true}]'::jsonb,'the next approval page accepts the same opening stock');
select is(pg_temp.receive('batch',:'page2'),'[{"replayed":true}]'::jsonb,'replaying the next page is idempotent');
select is((select count(*) from public.inventory_transactions where inventory_item_id=:'part' and change_amount=1),
  3::bigint,'the next page adds only one posting');
reset role;
alter table public.inventory_items disable trigger update_inventory_items_updated_at;
update public.inventory_items set updated_at=now()+interval '1 minute' where id=:'part' and organization_id=:'org';
alter table public.inventory_items enable trigger update_inventory_items_updated_at;
set local role authenticated;
select ok(pg_temp.receive('batch',jsonb_set(jsonb_set(:'page2','{rows,0,params,id}',to_jsonb(:'grp'::text)),
 '{rows,0,params,request}',to_jsonb(gen_random_uuid())))#>>'{0,error}' like 'Stock changed%',
 'unrelated stock change between approval pages still requires a fresh check');
select * from finish();
rollback;
