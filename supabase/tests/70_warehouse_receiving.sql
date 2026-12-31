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
select ok(pg_temp.rejected('label',jsonb_build_object('version',4,'scan',:'lot','label','verified','bin','B-01')),'wrong bin');
select pg_temp.receive('label',jsonb_build_object('version',4,'scan',:'lot','label','verified','bin','A-02'));
select set_config('request.jwt.claim.sub',:'m',true);
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'counts do not post');
select ok(pg_temp.rejected('close','{"source":"C1"}'),'active counter');
select jsonb_build_object('request',gen_random_uuid(),'version',5,'decision','{"planned":3,"spares":2,"sell":5,"comparison":"sale","price":100,"test":"ok","reason":"review","fit":"D5","variance":true}'::jsonb) as approved \gset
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
select * from finish();
rollback;
