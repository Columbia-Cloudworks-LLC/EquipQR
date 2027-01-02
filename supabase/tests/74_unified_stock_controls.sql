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

insert into public.parts_managers(organization_id,user_id) values(:'org',:'c');
set local role authenticated;
select pg_temp.receive('create','{"title":"Twin","containers":["C1","C2"]}');
select pg_temp.receive('bin','{"bin":"A-02"}');
select pg_temp.receive('bin','{"bin":"B-01"}');

-- A sale-only lot must remain discoverable without entering shop stock.
select gen_random_uuid() as sale \gset
select pg_temp.receive('receive',jsonb_build_object('id',:'sale','version',0,'source','C1','tag','V208','unit','ea','qty',12,
 'bin','A-02','data','{"sku":"QA19-SALE","condition":"sealed","barcode":"000-123"}'::jsonb));
select pg_temp.receive('approve',jsonb_build_object('id',:'sale','version',1,'decision',
 '{"reason":"surplus","sell":"12","test":"sealed","finalLabels":"true","asof":"2026-12-01","comparison":"test","price":"110","fees":"10","shipping":"15","packing":"3","labour":"2"}'::jsonb));

select gen_random_uuid() as other_job,gen_random_uuid() as duplicate \gset
select pg_temp.receive('create',jsonb_build_object('title','Recheck','job',:'other_job','containers',jsonb_build_array('C1')));
select jsonb_build_object('job', :'other_job','request',gen_random_uuid(),'id',:'duplicate','version',0,'source','C1','tag','V-208',
  'unit','ea','qty',12,'bin','A-02','data','{"sku":"QA19SALE","condition":"sealed"}'::jsonb) as entry \gset
select ok(pg_temp.rejected('receive',:'entry'),'no duplicate sale-only carton');
select ok(pg_temp.rejected('receive',jsonb_set(:'entry','{tag}','"DIFFERENT"')),'changed tag alone cannot hide reserved markings');
select ok(pg_temp.rejected('receive',jsonb_set(:'entry','{data,sku}','"DIFFERENT"')),'changed SKU alone cannot reuse physical tag');
select pg_temp.receive('start',jsonb_build_object('job',:'other_job'));
select ok(pg_temp.rejected('count',:'entry'),'device replay checks other receipts');
select ok(pg_temp.receive('batch',jsonb_build_object('job',:'other_job','rows',jsonb_build_array(
  jsonb_build_object('action','receive','params',:'entry'::jsonb))))#>>'{0,error}' like '%V208%', 'bulk receive identifies the prior carton');
select is(pg_temp.receive('read',jsonb_build_object('job',:'other_job'))#>>'{priorLots,0,tag}','V208','manager sees original receipt');
select is(jsonb_array_length(pg_temp.receive('find','{"numbers":["qa19sale"]}')),1,'no second sale carton posted');
select pg_temp.receive('receive',jsonb_set(:'entry','{data,delivery}','"BOL-22"'));
select is(jsonb_array_length(pg_temp.receive('find','{"numbers":["qa19sale"]}')),2,'separate documented delivery accepted');
select gen_random_uuid() as third \gset
select pg_temp.receive('create',jsonb_build_object('title','More','job',:'third','containers',jsonb_build_array('C1')));
select ok(pg_temp.rejected('receive',jsonb_set(:'entry','{data,delivery}','"BOL22"')||
  jsonb_build_object('id',gen_random_uuid(),'request',gen_random_uuid(),'job',:'third')),'same delivery reference cannot claim twice');

-- A linked hold cannot be turned into shop inventory by manual adjustment.
select pg_temp.receive('receive',jsonb_build_object('version',0,'source','C1','tag','SPLIT','unit','ea','qty',10,
 'bin','A-02','item',:'part','data','{"sku":"CAT-1R-0749","condition":"sealed","quantity":"10"}'::jsonb));
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,3,null)',:'org',:'part'),
 'P0001',null,'reject positive adjustment without source');
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,3,''Receipt SPLIT'')',:'org',:'part'),
 'P0001',null,'reason text cannot impersonate an approved release');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'balance unchanged');
select pg_temp.receive('approve','{"version":1,"decision":{"keep":6,"fit":"shop","reason":"sealed","test":"ok","destination":"B-01","fitConfirmed":true,"finalLabels":true}}');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),9,'approved receipt posts six');
select is(pg_temp.receive('find',jsonb_build_object('item',:'part'))#>>'{0,destinations,1,bin}','B-01','find uses actual shop bin');
select is(pg_temp.receive('find',jsonb_build_object('item',:'part'))#>>'{0,destinations,0,qty}','4','remaining hold in intake');
select is(pg_temp.receive('find','{"numbers":["none","another","cat1r0749"]}')#>>'{0,tag}','SPLIT','group lookup includes third number');
select ok(pg_temp.rejected('label','{"version":2,"label":"printed","copies":1,"groups":[{"purpose":"SHOP","bin":"B-01","qty":10}]}'),'cannot invent shop label quantity');
select pg_temp.receive('label','{"version":2,"label":"printed","copies":1,"groups":[{"purpose":"SHOP","bin":"B-01","qty":6}]}');
select pg_temp.receive('label',jsonb_build_object('version',3,'label','place','copy',1,'bin','B-01','scan',:'lot'));
select is((select l->>'label' from jsonb_array_elements(pg_temp.receive('read')->'lots') l where l->>'id'=:'lot'),'pending','HOLD still needs printing');
select pg_temp.receive('label','{"version":4,"label":"printed","copies":1,"groups":[{"purpose":"HOLD","bin":"A-02","qty":4}]}');
select pg_temp.receive('label',jsonb_build_object('version',5,'label','place','copy',2,'bin','A-02','scan',:'lot'));
select is((select l->>'label' from jsonb_array_elements(pg_temp.receive('read')->'lots') l where l->>'id'=:'lot'),'verified','both destinations verified');
select pg_temp.receive('label','{"version":6,"label":"printed","copies":1,"groups":[{"purpose":"SHOP","bin":"B-01","qty":6}]}');
select ok((select l->'stickers' @> '[{"copy":2,"state":"verified","purpose":"HOLD"}]' from jsonb_array_elements(pg_temp.receive('read')->'lots') l
  where l->>'id'=:'lot'),'replacing SHOP keeps verified HOLD');
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,4,''count'')',:'org',:'part'),
 'P0001',null,'partial approval still protects held quantity');

select gen_random_uuid() as large \gset
select pg_temp.receive('receive',jsonb_build_object('id',:'large','version',0,'source','C2','tag','HUGE','unit','ea','qty',1001,
 'bin','A-02','data','{"sku":"WASHER","condition":"sealed","quantity":"1001"}'::jsonb));
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'large','version',1,'label','printed','copies',1001,'mode','piece')),'one PDF is bounded');
select pg_temp.receive('label',jsonb_build_object('id',:'large','version',1,'label','printed','copies',1000,'mode','piece'));
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'large','version',2,'label','printed','copies',1,'nextCopy',1,'mode','piece')),'reject duplicate range');
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'large','version',2,'label','printed','copies',1,'mode','lot')),'reject incompatible resume');
select pg_temp.receive('label',jsonb_build_object('id',:'large','version',2,'label','printed','copies',1,'nextCopy',1001,'mode','piece'));
select is((select count(distinct s->>'copy') from jsonb_array_elements(pg_temp.receive('read')->'lots') l,
 jsonb_array_elements(l->'stickers') s where l->>'id'=:'large'),1001::bigint,'all copies are current and unique');

-- Handoffs serialize with the original counter's next save.
select gen_random_uuid() as rev, '{"text":"Sheet","mapping":{},"accepted":{},"posted":{},"reasons":{},"errors":[]}' as draft \gset
select set_config('request.jwt.claim.sub',:'c',true);
select pg_temp.receive('manifest',jsonb_build_object('request',:'rev','draft',:'draft'::jsonb,'remaining',1,
 'outcomes','[{"row":2,"tag":"WAIT","state":"pending","source":"C1","reason":"Choose match"}]'::jsonb));
select set_config('request.jwt.claim.sub',:'m',true);
select is(pg_temp.receive('read')#>>'{sheets,0,rows,0,tag}','WAIT','supervisor can identify exception');
select is(pg_temp.receive('read')#>>'{draft,text}',null,'other draft remains private');
select ok(pg_temp.rejected('handoff',jsonb_build_object('from',:'c','revision',:'rev')),'reason required');
select ok(pg_temp.rejected('handoff',jsonb_build_object('from',:'c','revision',gen_random_uuid(),'reason','shift change')),'reject stale sheet');
select pg_temp.receive('handoff',jsonb_build_object('from',:'c','revision',:'rev','reason','shift change'));
select is(pg_temp.receive('read')#>>'{draft,text}','Sheet','new counter can resume');
select is(pg_temp.receive('read')#>>'{events,0,reason}','shift change','audit trail');
select set_config('request.jwt.claim.sub',:'c',true);
select ok(pg_temp.rejected('manifest',jsonb_build_object('base',:'rev','draft',:'draft'::jsonb,'remaining',0)),'former counter cannot overwrite handoff');
select * from finish();
rollback;
