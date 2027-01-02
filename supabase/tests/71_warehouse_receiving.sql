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
-- Replicate the operator printing and scanning every current disposition label.
create function pg_temp.verify_all(target uuid) returns void language plpgsql as $$
declare
 l jsonb;
 s jsonb;
 v int;
begin
 select value into strict l from jsonb_array_elements(pg_temp.receive('read')->'lots') where value->>'id'=target::text;
 v:=(l->>'version')::int;
 perform pg_temp.receive('label',jsonb_build_object('id',target,'version',v,'label','printed','copies',jsonb_array_length(l->'destinations')));
 v:=v+1;
 select value into l from jsonb_array_elements(pg_temp.receive('read')->'lots') where value->>'id'=target::text;
 for s in select value from jsonb_array_elements(l->'stickers') loop
   perform pg_temp.receive('label',jsonb_build_object('id',target,'version',v,'label','applied','copy',s->'copy'));
   perform pg_temp.receive('label',jsonb_build_object('id',target,'version',v+1,'label','verified','copy',s->'copy','scan',target,'bin',s->'bin'));
   v:=v+2;
 end loop;
end $$;
grant execute on function pg_temp.verify_all(uuid) to authenticated;
\set machine '70000000-0000-0000-0000-000000000009'
\set ticket '70000000-0000-0000-0000-000000000010'
\set team '70000000-0000-0000-0000-000000000011'
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','RECEIPT7001','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'ticket',:'org',:'machine','Scheduled service','Inspect filter',:'m','medium');
insert into storage.objects(bucket_id,name) values ('receipt-evidence','70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000002/one.png'),('receipt-evidence','70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000001/two.png');
set local role authenticated;
select is((public.inventory_window(:'org','{"search":"1R0749"}',0,20)->>'total')::int,1,'normalized search');
select is((public.inventory_window(:'org','{"search":"Bin A-02"}',0,20)->>'total')::int,1,'bin search');
select is((select count(*) from public.get_alternates_for_part_number(:'org','1R0749')),1::bigint,'number lookup');
select pg_temp.receive('create','{"title":"Winter","containers":["C1","C2"]}');
select pg_temp.receive('bin','{"bin":"A-02"}');
select pg_temp.receive('bin','{"bin":"B-01"}');
select pg_temp.receive('assign',jsonb_build_object('counter',:'c'));
select pg_temp.receive('receive',jsonb_build_object('version',0,'source','C1','tag','P01','bin','A-02','expected',11,'unit','ea','item',:'part','data','{}'::jsonb));
select set_config('request.jwt.claim.sub',:'c',true);
select ok(pg_temp.rejected('approve','{}'),'counter cannot approve');
select ok(not (pg_temp.receive('read')->'lots'->0 ? 'expected'),'blind count');
select pg_temp.receive('start');
select jsonb_build_object('request',gen_random_uuid(),'source','C1','version',1,'tag','P01','bin','A-02','qty',10,'unit','ea','data','{"condition":"sealed","photos":"70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000002/one.png","manufacturer":"Generic","mpn":"QA-123","weight":"4lb","dimensions":"1 x 2 x 3","quantity":"2","pack":"5"}'::jsonb) as entry \gset
select pg_temp.receive('count',:'entry');
select is(pg_temp.receive('count',:'entry')->>'replayed','true','replay');
select ok(pg_temp.rejected('count',:'entry'::jsonb||jsonb_build_object('request',gen_random_uuid())),'stale version');
select pg_temp.receive('label','{"version":2,"label":"printed","mode":"pack","copies":2}');
select pg_temp.receive('label','{"version":3,"label":"applied","copy":2}');
select ok(pg_temp.rejected('label',jsonb_build_object('version',4,'scan',:'lot','copy',2,'label','verified','bin','B-01')),'wrong bin');
select ok(pg_temp.rejected('label',jsonb_build_object('version',4,'scan',:'lot','copy',1,'label','verified','bin','A-02')),'unapplied sticker');
select pg_temp.receive('label',jsonb_build_object('version',4,'scan',:'lot','copy',2,'label','verified','bin','A-02'));
select is(pg_temp.receive('read')#>>'{lots,0,stickers,0,qty}','5','each carton shows its own count');
select isnt(pg_temp.receive('read')#>>'{lots,0,label}','verified','one scan cannot clear two cartons');
select ok(pg_temp.rejected('label',jsonb_build_object('version',5,'scan',:'lot','copy',2,'label','verified','bin','A-02')),'scan replay cannot verify another copy');
select pg_temp.receive('label','{"version":5,"label":"applied","copy":1}');
select pg_temp.receive('label',jsonb_build_object('version',6,'scan',:'lot','copy',1,'label','verified','bin','A-02'));
select set_config('request.jwt.claim.sub',:'m',true);
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'counts do not post');
select ok(pg_temp.rejected('close','{"source":"C1"}'),'active counter');
select jsonb_build_object('request',gen_random_uuid(),'version',7,'decision','{"keep":5,"fees":0,"shipping":0,"labour":0,"packing":0,"fitConfirmed":true,"sell":5,"comparison":"sale","asof":"2026-10-05","price":100,"test":"ok","reason":"review","fit":"D5","variance":true}'::jsonb) as approved \gset
select ok(pg_temp.rejected('approve',:'approved'::jsonb #- '{decision,fees}'),'missing expenses do not imply zero');
select ok(pg_temp.rejected('approve',:'approved'::jsonb #- '{decision,fitConfirmed}'),'confirm fit');
select ok(pg_temp.rejected('approve',jsonb_set(:'approved','{decision,sell}','6')),'cannot double promise');
select ok(pg_temp.rejected('approve',jsonb_set(:'approved','{decision,variance}','false')),'variance review');
select pg_temp.receive('approve',:'approved');
select pg_temp.receive('approve',:'approved');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),8,'only shop units posted once');
select pg_temp.receive('transfer','{"version":8,"source":"A-02","bin":"B-01","qty":3}');
select is(public.inventory_window(:'org',jsonb_build_object('itemId',:'part','locationContains','B-0'),0,1)#>>'{rows,0,shopBins,B-01}','3','detail and snapshot agree on split stock');
select is(public.inventory_window(:'org',jsonb_build_object('itemId',:'other'),0,1)->>'total','0','item detail cannot return a different part');
select is(public.inventory_window(:'org','{"search":"B-01"}',0,20)#>>'{rows,0,shopBins,B-01}','3','live positions in search');
select is(public.inventory_window(:'org','{"location":"B-01"}',0,20)#>>'{rows,0,shopBins,A-02}','2','bin filter includes split stock');
select ok((public.get_inventory_list_metadata(:'org')::jsonb->'uniqueLocations') ? 'B-01','destination in filters');
select is(pg_temp.receive('read')->'lots'->0->'positions','{"A-02":2,"B-01":3}'::jsonb,'split balances');
select ok(pg_temp.rejected('transfer','{"version":9,"source":"A-02","bin":"B-01","qty":3}'),'insufficient bin');
select is(pg_temp.receive('read')#>>'{lots,0,label}','pending','move invalidates prior labels');
select ok(pg_temp.rejected('sale','{"version":18,"state":"listed","listing":"T-1"}'),'cannot list with superseded stickers');
select pg_temp.verify_all(:'lot');
select is(pg_temp.receive('read')#>>'{lots,0,stickers,0,purpose}','SALE','sale label separate from both shop bins');
select ok(pg_temp.rejected('sale','{"version":16,"state":"listed","listing":"T-1"}'),'verify photo selection first');
-- Exercise the buyer-facing edits on a real verified sale without changing
-- the physical markings or the versions used by the rest of this scenario.
savepoint review_listing;
select '{"photoReviewed":"true","sharedPhotos":"70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000002/one.png","state":"listed","listing":"T-1"}'::jsonb as listing \gset
select pg_temp.receive('packet','{"version":16,"dimensions":"1 x 2 x 3","weight":"4lb","listingBrand":"","listingMpn":""}');
select pg_temp.rejected('sale',:'listing'::jsonb||'{"version":17}') as missing_brand \gset
select pg_temp.receive('packet','{"version":17,"dimensions":"1 x 2 x 3","weight":"4lb","unbranded":"true"}');
select pg_temp.rejected('sale',:'listing'::jsonb||'{"version":18}') as missing_mpn \gset
select pg_temp.receive('packet','{"version":18,"dimensions":"1 x 2 x 3","weight":"4lb","noMpnReason":"Shop made"}');
select pg_temp.receive('sale',:'listing'::jsonb||'{"version":19}');
select pg_temp.rejected('packet','{"version":20,"weight":"9 lb"}') as listed_weight_locked \gset
select pg_temp.rejected('packet','{"version":20,"unbranded":"false","listingBrand":""}') as listed_identity_required \gset
select pg_temp.receive('packet','{"version":20,"listingBrand":"Supplier","listingMpn":"OEM-098","unbranded":"false","noMpnReason":""}');
select pg_temp.receive('read')#>'{lots,0}' as reviewed \gset
rollback to review_listing;
select ok(:'missing_brand'::boolean,'a blank brand requires explicit review');
select ok(:'missing_mpn'::boolean,'an unbranded part still needs its MPN or a reason');
select ok(:'listed_weight_locked'::boolean,'a listed package cannot be changed');
select ok(:'listed_identity_required'::boolean,'a listed identity must remain complete');
select is(:'reviewed'::jsonb#>>'{decision,listingMpn}','OEM-098','listed identity can be completed without cancelling');
select is(:'reviewed'::jsonb->>'sale_status','listed','identity edits leave the lot listed');
select is(:'reviewed'::jsonb->>'listing','T-1','listing reference is retained');
select is(:'reviewed'::jsonb#>>'{data,mpn}','QA-123','a buyer-facing exception preserves the physical MPN');
select pg_temp.receive('sale','{"version":16,"photoReviewed":"true","sharedPhotos":"70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000002/one.png","state":"listed","listing":"T-1"}');
select pg_temp.receive('sale','{"version":17,"state":"cancelled"}');
select ok(pg_temp.rejected('sale','{"version":9,"state":"cancelled"}'),'already released');
select set_config('request.jwt.claim.sub',:'c',true);
select pg_temp.receive('finish');
select set_config('request.jwt.claim.sub',:'m',true);
select pg_temp.verify_all(:'lot');
select pg_temp.receive('close','{"source":"C1"}');
select ok(pg_temp.rejected('reverse','{"version":25,"reason":"retry"}'),'closed receipt is locked');
select pg_temp.receive('reopen','{"source":"C1"}');
select pg_temp.receive('reverse','{"version":25,"reason":"correct allocation"}');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'receipt reversed');
select throws_ok(format('select public.receive_inventory(%L,%L,%L)',:'other','read','{}'),'42501',null,'tenant isolation');
select pg_temp.receive('receive',jsonb_build_object('version',0,'id',:'dev','source','C2','tag','P02','bin','B-01','qty',25,'unit','mm',
 'data','{"condition":"serviceable","photos":"70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000001/two.png","manufacturer":"Generic","mpn":"QA-456","weight":"4lb","dimensions":"1 x 2 x 3","sku":"HOSE","name":"Hose","casting":"123-AB"}'::jsonb));
select pg_temp.receive('label',jsonb_build_object('version',1,'id',:'dev','label','printed','copies',1));
select pg_temp.receive('label',jsonb_build_object('version',2,'id',:'dev','label','applied','copy',1));
select pg_temp.receive('label',jsonb_build_object('version',3,'id',:'dev','label','verified','copy',1,'scan',:'dev','bin','B-01'));
select jsonb_build_object('version',4,'id',:'dev','decision','{"keep":"20","fitConfirmed":true,"fees":0,"shipping":0,"packing":0,"labour":0,"sell":"5","comparison":"sale","price":"12","test":"ok","reason":"review","fit":"D5","create":true,"register":true,"asof":"2026-10-05"}'::jsonb) as mixed \gset
select ok(pg_temp.rejected('approve',jsonb_set(:'mixed','{decision,fees}','13')),'loss flagged');
select ok(pg_temp.rejected('approve',jsonb_set(:'mixed','{decision,fees}','-3')),'negative expense blocked');
select pg_temp.receive('approve',:'mixed');
select is((select quantity_on_hand from public.inventory_items where sku='HOSE'),20,'new catalog item posted');
select is((select low_stock_threshold from public.inventory_items where sku='HOSE'),0,'surplus is not reordered');
select is((public.inventory_window(:'org','{"search":"123ab"}',0,10)->>'total')::int,1,'confirmed casting number finds the catalog item');
select is((select count(*) from public.get_alternates_for_part_number(:'org','123AB')),1::bigint,'part lookup recognizes confirmed aliases');
select pg_temp.verify_all(:'dev');
select pg_temp.receive('sale',jsonb_build_object('version',10,'id',:'dev','state','listed','photoReviewed','true','sharedPhotos','70000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000004/70000000-0000-0000-0000-000000000001/two.png','listing','TEST-2'));
select pg_temp.receive('sale',jsonb_build_object('version',11,'id',:'dev','state','sold','proceeds','10.05'));
select is(pg_temp.receive('read')->'lots'->1->>'proceeds','10.05','actual proceeds recorded in dollars');
select is(pg_temp.receive('find','{"numbers":["HOSE"]}')#>>'{0,restricted}','true','sold units still await picking');
savepoint sold_adjustment;
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,5,''count'')',
  :'org',(select id from public.inventory_items where sku='HOSE')),'P0001',null,'sold units cannot be added back before shipment');
rollback to sold_adjustment;
savepoint before_pick;
select pg_temp.receive('sale',jsonb_build_object('version',12,'id',:'dev','state','picked'));
select is(pg_temp.receive('find','{"numbers":["HOSE"]}')#>>'{0,restricted}','true','picked units still await shipment');
select pg_temp.receive('sale',jsonb_build_object('version',13,'id',:'dev','state','shipped'));
select is(pg_temp.receive('find','{"numbers":["HOSE"]}')#>>'{0,restricted}','false','shipped units have left the warehouse');
select ok(pg_temp.rejected('sale',jsonb_build_object('version',14,'id',:'dev','state','returned')),'one click may not erase a sale');
select gen_random_uuid() as ret \gset
select jsonb_build_object('version',14,'id',:'dev','request',:'ret','qty',1,'bin','A-02','inspection','cracked',
 'refund','2.50','cost','1.05','confirmed','yes') as returned \gset
select ok(pg_temp.rejected('return',jsonb_set(:'returned','{qty}','6')),'return cannot exceed the shipment');
select ok(pg_temp.rejected('return',jsonb_set(:'returned','{refund}','"-1"')),'negative refund blocked');
select ok(pg_temp.rejected('return',:'returned'::jsonb-'confirmed'),'returns require explicit confirmation');
select pg_temp.receive('return',:'returned');
select is(pg_temp.receive('return',:'returned')->>'replayed','true','return is idempotent');
select is(pg_temp.receive('read')#>>'{lots,1,returns,0,qty}','1','one returned unit recorded');
select is(pg_temp.receive('read')#>>'{lots,1,proceeds}','10.05','original proceeds retained');
select is(pg_temp.receive('read',jsonb_build_object('job',:'ret'))#>>'{lots,0,returnOf,tag}','P02','return links back to shipment');
select is(pg_temp.receive('read',jsonb_build_object('job',:'ret'))#>>'{lots,0,label}','pending','return awaits verification');
select is((select quantity_on_hand from public.inventory_items where sku='HOSE'),20,'return never releases stock implicitly');
select ok(pg_temp.rejected('return',jsonb_build_object('version',15,'id',:'dev','qty',5,'bin','A-02','inspection','x',
 'refund','0','cost','0','confirmed','yes')),'cumulative returns are capped');
select pg_temp.receive('return',jsonb_build_object('version',15,'id',:'dev','qty',4,'bin','A-02','inspection','remaining four',
 'refund','0','cost','0','confirmed','yes'));
select is(jsonb_array_length(pg_temp.receive('read')#>'{lots,1,returns}'),2,'multiple partial returns keep both events');
select is((select sum((r->>'qty')::integer) from jsonb_array_elements(pg_temp.receive('read')#>'{lots,1,returns}') r),
  5::bigint,'all five units may be returned across separate receipts');
select is(pg_temp.receive('read')#>>'{lots,1,proceeds}','10.05','full return preserves proceeds and refund history');
-- A cancelled sale still uses the original hold path. Verify its split independently.
rollback to before_pick;
select pg_temp.receive('sale',jsonb_build_object('version',12,'id',:'dev','state','cancelled'));
select is(pg_temp.receive('read')->'lots'->1->>'proceeds',null,'cancelled sale clears proceeds');
select pg_temp.verify_all(:'dev');
select public.adjust_inventory_quantity_once(:'org',gen_random_uuid(),(select id from public.inventory_items where sku='HOSE'),-4,'test consumption') is not null;
select is(pg_temp.receive('read')->'lots'->1->'positions','{"B-01":16}'::jsonb,'shop issues reduce available position');
select ok(pg_temp.rejected('reverse',jsonb_build_object('version',18,'id',:'dev','reason','test')),'no reversal after consumption');
-- Reinspect cancelled units after the shop has consumed part of the original release.
select jsonb_build_object('id',:'dev','version',18,'request',gen_random_uuid(),'qty',5,'tag','P03','reason','inspect return') as split_hold \gset
select ok(pg_temp.rejected('split_hold',jsonb_set(:'split_hold','{qty}','6')),'issued stock is never eligible for a second release');
select pg_temp.receive('split_hold',:'split_hold');
select is(pg_temp.receive('split_hold',:'split_hold')->>'replayed','true','split replay does not create another lot');
select is((select sum((v->>'qty')::int) from jsonb_array_elements(pg_temp.receive('read')->'lots') v where v->>'container'='C2'),25::bigint,'split preserves container quantity');
select is(pg_temp.receive('read')#>>'{lots,1,original_qty}','25','original count stays on the receipt');
select is(pg_temp.receive('read')#>>'{lots,1,positions,B-01}','16','split leaves existing positions unchanged');
select is(pg_temp.receive('read')#>>'{lots,2,split_from}','P02','new tag links to source tag');
select is(pg_temp.receive('read')#>>'{lots,2,label}','pending','new label required');
select ok(pg_temp.rejected('split_hold',jsonb_build_object('id',:'dev','version',19,'qty',5,'tag','P04','reason','retry')),'no second split of the same units');
select (:'split_hold'::jsonb->>'request') as child \gset
select pg_temp.receive('receive',jsonb_build_object('version',1,'source','C2','id',:'child','tag','P03','bin','B-01','qty',5,
  'unit','mm','reason','reinspected','item',(select id from public.inventory_items where sku='HOSE'),'data','{"condition":"serviceable"}'::jsonb));
select pg_temp.receive('label',jsonb_build_object('version',2,'id',:'child','label','printed','copies',1));
select pg_temp.receive('label',jsonb_build_object('version',3,'id',:'child','label','applied','copy',1));
select pg_temp.receive('label',jsonb_build_object('version',4,'id',:'child','label','verified','copy',1,'scan',:'child','bin','B-01'));
select pg_temp.receive('approve',jsonb_build_object('version',5,'id',:'child','decision','{"keep":"5","fitConfirmed":true,"test":"passed","fit":"D5","reason":"usable"}'::jsonb));
select is((select quantity_on_hand from public.inventory_items where sku='HOSE'),21,'release adds five held units without restoring four issued units');
update public.inventory_items set default_unit_cost=18.40 where id=:'part';
select is((public.inventory_window(:'org','{}',0,1)->>'priced')::int,1,'priced coverage includes rows beyond the page');
select is((public.inventory_window(:'org','{}',0,1)->>'knownCost')::numeric,55.20,'known cost uses decimal dollars across all pages');
select is((public.inventory_window(:'org','{"search":"HOSE"}',0,1)->>'priced')::int,0,'filtered missing price stays unknown');
reset role;
insert into public.parts_managers(organization_id,user_id,assigned_by) values(:'org',:'c',:'m');
set local role authenticated;
select set_config('request.jwt.claim.sub',:'c',true);
select is(pg_temp.receive('read')->>'canReleaseSale','false','a manager can review but not authorize sale stock');
select pg_temp.receive('propose','{"version":26,"decision":{"owner":"Pat","sell":"4","loss":"true","variance":"true"}}');
select is(pg_temp.receive('read')->'lots'->0->'proposal','{"owner":"Pat","sell":"4"}'::jsonb,'proposal never approves a variance or loss');
select throws_ok($$select pg_temp.receive('approve','{"version":27,"decision":{"sell":"4"}}')$$,
 '42501',null,'sale release requires owner or admin');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'saving a proposal cannot issue or reserve parts');
select set_config('request.jwt.claim.sub',:'m',true);
select is(pg_temp.receive('read')->>'canReleaseSale','true','owner can approve sale stock');
-- Exercise the export cursor with duplicate display names and prices beyond the first page.
insert into public.inventory_items(organization_id,name,sku,quantity_on_hand,low_stock_threshold,default_unit_cost,created_by)
select :'org','Bulk filter','RECV-BATCH-'||n,
  case n when 1 then 16 when 301 then 3 when 501 then 5 else 0 end,0,
  case n when 1 then 18.40 when 301 then 86.00 when 501 then 24.50 end,:'m'
from generate_series(1,501) n;
select public.inventory_window(:'org','{"search":"recVbatch"}',0,200) as page_one \gset
select public.inventory_window(:'org',jsonb_build_object('search','recVbatch',
 'afterName',:'page_one'::jsonb#>>'{rows,-1,name}','afterId',:'page_one'::jsonb#>>'{rows,-1,id}'),0,200) as page_two \gset
select public.inventory_window(:'org',jsonb_build_object('search','recVbatch',
 'afterName',:'page_two'::jsonb#>>'{rows,-1,name}','afterId',:'page_two'::jsonb#>>'{rows,-1,id}'),0,200) as page_three \gset
select is((select count(distinct r->>'id') from jsonb_array_elements(
 (:'page_one'::jsonb->'rows')||(:'page_two'::jsonb->'rows')||(:'page_three'::jsonb->'rows')) r),501::bigint,'all export pages contain unique IDs despite tied names');
select is((:'page_two'::jsonb->>'knownCost')::numeric,674.90,'all three known prices retain dollar precision across pages');
select is((:'page_two'::jsonb->>'priced')::int,3,'exclude unknown costs from coverage');
select is((public.inventory_window(:'org','{"search":"RECV-BATCH","quick":["reorder-needed"]}',0,10)->>'total')::int,0,'a zero threshold disables reorder even at zero balance');
select is(warehouse.photo_access(concat_ws('/',:'org',:'job',:'c','test.png')),true,'a manager can review job evidence');
select is(warehouse.photo_access(concat_ws('/',:'other',:'job',:'c','test.png')),false,'evidence paths must match the receipt organization');
-- Managers may propose, but only authorized jobs can receive a hard reservation.
select jsonb_build_object('version',27,'source','C1','tag','P01','bin','A-02','qty',12,'unit','ea','item',:'part',
  'data','{"quantity":"2","pack":"6","condition":"sealed","measure":"each"}'::jsonb) as corrected \gset
select ok(pg_temp.rejected('receive',:'corrected'),'correction needs a reason');
select pg_temp.receive('receive',:'corrected'::jsonb||'{"reason":"revised manifest"}');
select is(pg_temp.receive('read')#>>'{lots,0,qty}','12','corrected existing tag in place');
select ok(pg_temp.rejected('receive',:'corrected'::jsonb||'{"reason":"concurrent edit"}'),'stale correction refused');
select pg_temp.verify_all(:'lot');
select jsonb_build_object('version',31,'decision',jsonb_build_object('fit','Loader','fitConfirmed',true,'test','Passed',
  'reason','Service','planned',3,'spares',2,'keep',7,'workOrder',:'ticket')) as plan \gset
select ok(pg_temp.rejected('approve',jsonb_set(:'plan','{decision,workOrder}',to_jsonb(:'other'::text))),'unavailable job cannot reserve');
select pg_temp.receive('approve',:'plan');
select is(public.inventory_window(:'org','{"search":"CAT1R0749"}',0,1)#>>'{rows,0,availableUnits}','3','no picking before relabel');
select pg_temp.verify_all(:'lot');
select is(public.inventory_window(:'org','{"search":"CAT1R0749"}',0,1)#>>'{rows,0,availableUnits}','10','subtract planned and critical reserves once');
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,-11,%L)',:'org',:'part','other job'),
  'P0001',null,'ordinary adjustments cannot issue reserved units');
select pg_temp.receive('issue_plan','{"version":35}');
select is((select count(*) from public.inventory_transactions where work_order_id=:'ticket' and inventory_item_id=:'part' and change_amount=-3),1::bigint,'issue connects to original order');
select ok(pg_temp.rejected('issue_plan','{"version":36}'),'cannot issue planned stock twice');
select is(public.inventory_window(:'org','{"search":"CAT1R0749"}',0,1)#>>'{rows,0,reservedUnits}','2','spares remain protected');
select pg_temp.receive('release_reserve','{"version":36,"reason":"Approved spare release"}');
select is(public.inventory_window(:'org','{"search":"CAT1R0749"}',0,1)#>>'{rows,0,availableUnits}','12','released spares become available');
select * from finish();
rollback;
