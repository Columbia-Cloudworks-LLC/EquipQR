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
values(:'org',:'m','owner','active'),(:'org',:'c','member','active'),(:'other',:'m','owner','active');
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
-- Verify a shop destination independently from the hold on this same lot.
select pg_temp.receive('receive',jsonb_build_object('version',0,'source','C1','tag','SPLIT','unit','ea','qty',10,
 'bin','A-02','item',:'part','data','{"sku":"CAT-1R-0749","condition":"sealed","quantity":"10"}'::jsonb));
select pg_temp.receive('approve','{"version":1,"decision":{"keep":6,"fit":"shop","reason":"sealed","test":"ok","destination":"B-01","fitConfirmed":true,"finalLabels":true}}');
select pg_temp.receive('label','{"version":2,"label":"printed","copies":1,"groups":[{"purpose":"SHOP","bin":"B-01","qty":6}]}');
select pg_temp.receive('label',jsonb_build_object('version',3,'label','place','copy',1,'bin','B-01','scan',:'lot'));
select is((select l->>'label' from jsonb_array_elements(pg_temp.receive('read')->'lots') l where l->>'id'=:'lot'),'pending','HOLD still needs printing');
select pg_temp.receive('label','{"version":4,"label":"printed","copies":1,"groups":[{"purpose":"HOLD","bin":"A-02","qty":4}]}');
select pg_temp.receive('label',jsonb_build_object('version',5,'label','place','copy',2,'bin','A-02','scan',:'lot'));
select is((select l->>'label' from jsonb_array_elements(pg_temp.receive('read')->'lots') l where l->>'id'=:'lot'),'verified','both destinations verified');

-- Retire only the hold, preserving the six good clamps in B-01.
select pg_temp.receive('split_hold','{"version":6,"tag":"FOUR","qty":4,"reason":"Inspect four"}');
select is(pg_temp.receive('read')#>>'{lots,1,label}','verified','shop sticker survives hold separation');
select is(pg_temp.receive('read')#>>'{lots,1,stickers,0,copy}','1','original shop code remains current');
select is(jsonb_array_length(pg_temp.receive('read')#>'{lots,1,stickers}'),1,'old hold copy retired');
select is(pg_temp.receive('read')#>>'{lots,1,available}','6','all six available');
select pg_temp.receive('receive',jsonb_build_object('version',0,'source','C2','id',:'dev','tag','TOPUP','unit','ea','qty',4,
 'bin','A-02','item',:'part','data','{"sku":"CAT-1R-0749","condition":"sealed","quantity":"4"}'::jsonb));
select pg_temp.receive('approve',jsonb_build_object('version',1,'id',:'dev','decision',
 '{"keep":4,"fit":"shop","reason":"sealed","test":"ok","destination":"A-02","fitConfirmed":true,"finalLabels":true}'::jsonb));
select pg_temp.receive('label',jsonb_build_object('id',:'dev','version',2,'label','printed','copies',1));
select pg_temp.receive('label',jsonb_build_object('id',:'dev','version',3,'label','place','copy',1,'bin','A-02','scan',:'dev'));
select pg_temp.receive('close','{"source":"C2"}');
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'dev','version',4,'label','void')),'no void after closure');
select pg_temp.receive('label',jsonb_build_object('id',:'dev','version',4,'label','replace_range','first',1,'copies',1,'nextCopy',2,'reason','Lost'));
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'dev','version',5,'label','place','copy',1,'bin','A-02','scan',:'dev')),'old closed-container sticker rejected');
select pg_temp.receive('label',jsonb_build_object('id',:'dev','version',5,'label','place','copy',2,'bin','A-02','scan',:'dev'));
select is(pg_temp.receive('read')#>>'{jobs,0,closed,0}','C2','replacement did not reopen container');
select jsonb_build_object('item',:'part','request',gen_random_uuid(),'sources',jsonb_build_array(
 jsonb_build_object('lot',:'dev','bin','A-02','qty',2))) as pick \gset
select is(public.receive_inventory(:'other','pick_sources',jsonb_build_object('request',gen_random_uuid(),'item',:'part')),
  null::jsonb,'switching shops cannot offer stock from the first shop');
select set_config('request.jwt.claim.sub',:'c',true);
select is(jsonb_array_length(pg_temp.receive('pick_sources',jsonb_build_object('item',:'part'))->'sources'),
  3,'parts manager can choose two verified sources and a distinct opening balance');
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,-1,null)',:'org',:'part'),
  'P0001',null,'a generic multi-source adjustment requires a choice');
select ok(pg_temp.rejected('pick',jsonb_set(:'pick','{sources,0,qty}','5')),'reject over-pick even with stock elsewhere');
select ok(pg_temp.rejected('pick',jsonb_set(:'pick','{sources,0,bin}','"B-01"')),'reject wrong lot / bin pair');
select pg_temp.receive('pick',:'pick');
select is(pg_temp.receive('pick',:'pick')->>'replayed','true','retry cannot double issue');
select is(pg_temp.receive('read')#>>'{lots,1,positions,B-01}','6','older bin untouched');
select is(pg_temp.receive('read')#>>'{lots,2,positions,A-02}','2','only selected bin issued');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),11,'two issued once with opening balance intact');
select pg_temp.receive('pick',jsonb_build_object('item',:'part','sources',jsonb_build_array(
 jsonb_build_object('lot',:'dev','bin','A-02','qty',1),jsonb_build_object('lot',:'lot','bin','B-01','qty',1))));
select ok(pg_temp.rejected('pick',(:'pick'::jsonb-'request')),'stale selection rejected');
select is(pg_temp.receive('read')#>>'{lots,1,available}','5','first pick position reconciled');
select is(pg_temp.receive('read')#>>'{lots,2,available}','1','second pick position reconciled');
select gen_random_uuid() as ref \gset
select pg_temp.receive('found',jsonb_build_object('item',:'part','request',:'ref','qty',1,'bin','A-02','reason','Shelf check'));
select is(pg_temp.receive('found',jsonb_build_object('item',:'part','request',:'ref','qty',1,'bin','A-02','reason','Shelf check'))->>'replayed',
  'true','retry cannot create a second find');
select is(pg_temp.receive('read',jsonb_build_object('job',:'ref'))#>>'{lots,0,bin}','A-02','found unit enters correct intake bin');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),9,'find awaits approval and placement');
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,1,null)',:'org',:'part'),'P0001',null,'no add shortcut');
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'dev','version',6,'label','replace_range','first',1,'copies',1,
 'nextCopy',3,'remaining',4,'reason','lost')),'replacement cannot overstate stock after a pick');
select pg_temp.receive('label',jsonb_build_object('id',:'dev','version',6,'label','replace_range','first',1,'copies',1,
 'nextCopy',3,'remaining',1,'reason','lost'));
select is(pg_temp.receive('read')#>>'{lots,2,stickers,0,qty}','1','replacement reflects remaining quantity');
select * from finish();
rollback;
