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
select jsonb_build_object('request',gen_random_uuid(),'source','C1','version',1,'tag','P01','bin','A-02','qty',10,'unit','ea','data','{"condition":"sealed"}'::jsonb) as entry \gset
select pg_temp.receive('count',:'entry');
select is(pg_temp.receive('count',:'entry')->>'replayed','true','replay');
select ok(pg_temp.rejected('count',:'entry'::jsonb||jsonb_build_object('request',gen_random_uuid())),'stale version');
select pg_temp.receive('label','{"version":2,"label":"printed","copies":2}');
select pg_temp.receive('label','{"version":3,"label":"applied"}');
select ok(pg_temp.rejected('label',jsonb_build_object('version',4,'scan',:'lot','copy',2,'label','verified','bin','B-01')),'wrong bin');
select ok(pg_temp.rejected('label',jsonb_build_object('version',4,'scan',:'lot','copy',1,'label','verified','bin','A-02')),'superseded label');
select pg_temp.receive('label',jsonb_build_object('version',4,'scan',:'lot','copy',2,'label','verified','bin','A-02'));
select set_config('request.jwt.claim.sub',:'m',true);
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'counts do not post');
select ok(pg_temp.rejected('close','{"source":"C1"}'),'active counter');
select jsonb_build_object('request',gen_random_uuid(),'version',5,'decision','{"planned":3,"spares":2,"sell":5,"comparison":"sale","asof":"2026-10-05","price":100,"test":"ok","reason":"review","fit":"D5","variance":true}'::jsonb) as approved \gset
select ok(pg_temp.rejected('approve',jsonb_set(:'approved','{decision,sell}','6')),'cannot double promise');
select ok(pg_temp.rejected('approve',jsonb_set(:'approved','{decision,variance}','false')),'variance review');
select pg_temp.receive('approve',:'approved');
select pg_temp.receive('approve',:'approved');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),8,'only shop units posted once');
select pg_temp.receive('transfer','{"version":6,"source":"A-02","bin":"B-01","qty":3}');
select is(pg_temp.receive('read')->'lots'->0->'positions','{"A-02":2,"B-01":3}'::jsonb,'split balances');
select ok(pg_temp.rejected('transfer','{"version":7,"source":"A-02","bin":"B-01","qty":3}'),'insufficient bin');
select pg_temp.receive('sale','{"version":7,"state":"listed","listing":"T-1"}');
select pg_temp.receive('sale','{"version":8,"state":"cancelled"}');
select ok(pg_temp.rejected('sale','{"version":9,"state":"cancelled"}'),'already released');
select set_config('request.jwt.claim.sub',:'c',true);
select pg_temp.receive('finish');
select set_config('request.jwt.claim.sub',:'m',true);
select pg_temp.receive('close','{"source":"C1"}');
select ok(pg_temp.rejected('reverse','{"version":9,"reason":"retry"}'),'closed receipt is locked');
select pg_temp.receive('reopen','{"source":"C1"}');
select pg_temp.receive('reverse','{"version":9,"reason":"correct allocation"}');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'receipt reversed');
select throws_ok(format('select public.receive_inventory(%L,%L,%L)',:'other','read','{}'),'42501',null,'tenant isolation');
select pg_temp.receive('receive',jsonb_build_object('version',0,'id',:'dev','source','C2','tag','P02','bin','B-01','qty',25,'unit','mm',
 'data','{"condition":"serviceable","sku":"HOSE","name":"Hose","casting":"123-AB"}'::jsonb));
select pg_temp.receive('label',jsonb_build_object('version',1,'id',:'dev','label','printed','copies',1));
select pg_temp.receive('label',jsonb_build_object('version',2,'id',:'dev','label','applied'));
select pg_temp.receive('label',jsonb_build_object('version',3,'id',:'dev','label','verified','copy',1,'scan',:'dev','bin','B-01'));
select jsonb_build_object('version',4,'id',:'dev','decision','{"keep":"20","sell":"5","comparison":"sale","price":"12","test":"ok","reason":"review","fit":"D5","create":true,"register":true,"asof":"2026-10-05"}'::jsonb) as mixed \gset
select ok(pg_temp.rejected('approve',jsonb_set(:'mixed','{decision,fees}','13')),'loss flagged');
select ok(pg_temp.rejected('approve',jsonb_set(:'mixed','{decision,fees}','-3')),'negative expense blocked');
select pg_temp.receive('approve',:'mixed');
select is((select quantity_on_hand from public.inventory_items where sku='HOSE'),20,'new catalog item posted');
select is((select low_stock_threshold from public.inventory_items where sku='HOSE'),0,'surplus is not reordered');
select is((public.inventory_window(:'org','{"search":"123ab"}',0,10)->>'total')::int,1,'confirmed casting number finds the catalog item');
select is((select count(*) from public.get_alternates_for_part_number(:'org','123AB')),1::bigint,'part lookup recognizes confirmed aliases');
select pg_temp.receive('sale',jsonb_build_object('version',5,'id',:'dev','state','listed','listing','TEST-2'));
select pg_temp.receive('sale',jsonb_build_object('version',6,'id',:'dev','state','sold','proceeds','10.05'));
select is(pg_temp.receive('read')->'lots'->1->>'proceeds','10.05','actual proceeds recorded in dollars');
select pg_temp.receive('sale',jsonb_build_object('version',7,'id',:'dev','state','picked'));
select pg_temp.receive('sale',jsonb_build_object('version',8,'id',:'dev','state','shipped'));
select pg_temp.receive('sale',jsonb_build_object('version',9,'id',:'dev','state','returned'));
select is(pg_temp.receive('read')->'lots'->1->>'proceeds',null,'return clears proceeds');
select public.adjust_inventory_quantity_once(:'org',gen_random_uuid(),(select id from public.inventory_items where sku='HOSE'),-4,'test consumption') is not null;
select is(pg_temp.receive('read')->'lots'->1->'positions','{"B-01":16}'::jsonb,'shop issues reduce available position');
select ok(pg_temp.rejected('reverse',jsonb_build_object('version',10,'id',:'dev','reason','test')),'no reversal after consumption');
-- Reinspect returned units after the shop has consumed part of the original release.
select jsonb_build_object('id',:'dev','version',10,'request',gen_random_uuid(),'qty',5,'tag','P03','reason','inspect return') as split_hold \gset
select ok(pg_temp.rejected('split_hold',jsonb_set(:'split_hold','{qty}','6')),'issued stock is never eligible for a second release');
select pg_temp.receive('split_hold',:'split_hold');
select is(pg_temp.receive('split_hold',:'split_hold')->>'replayed','true','split replay does not create another lot');
select is((select sum((v->>'qty')::int) from jsonb_array_elements(pg_temp.receive('read')->'lots') v where v->>'container'='C2'),25::bigint,'split preserves container quantity');
select is(pg_temp.receive('read')#>>'{lots,1,original_qty}','25','original count stays on the receipt');
select is(pg_temp.receive('read')#>>'{lots,1,positions,B-01}','16','split leaves existing positions unchanged');
select is(pg_temp.receive('read')#>>'{lots,2,split_from}','P02','new tag links to source tag');
select is(pg_temp.receive('read')#>>'{lots,2,label}','pending','new label required');
select ok(pg_temp.rejected('split_hold',jsonb_build_object('id',:'dev','version',11,'qty',5,'tag','P04','reason','retry')),'no second split of the same units');
select (:'split_hold'::jsonb->>'request') as child \gset
select pg_temp.receive('receive',jsonb_build_object('version',1,'source','C2','id',:'child','tag','P03','bin','B-01','qty',5,
  'unit','mm','reason','reinspected','item',(select id from public.inventory_items where sku='HOSE'),'data','{"condition":"serviceable"}'::jsonb));
select pg_temp.receive('label',jsonb_build_object('version',2,'id',:'child','label','printed','copies',1));
select pg_temp.receive('label',jsonb_build_object('version',3,'id',:'child','label','applied'));
select pg_temp.receive('label',jsonb_build_object('version',4,'id',:'child','label','verified','copy',1,'scan',:'child','bin','B-01'));
select pg_temp.receive('approve',jsonb_build_object('version',5,'id',:'child','decision','{"keep":"5","test":"passed","fit":"D5","reason":"usable"}'::jsonb));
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
select pg_temp.receive('propose','{"version":10,"decision":{"owner":"Pat","sell":"4","loss":"true","variance":"true"}}');
select is(pg_temp.receive('read')->'lots'->0->'proposal','{"owner":"Pat","sell":"4"}'::jsonb,'proposal never approves a variance or loss');
select throws_ok($$select pg_temp.receive('approve','{"version":11,"decision":{"sell":"4"}}')$$,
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
select * from finish();
rollback;
