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
select pg_temp.receive('create','{"title":"Twin","containers":["C1","C2"]}');
select pg_temp.receive('bin','{"bin":"A-02"}');
select pg_temp.receive('bin','{"bin":"B-01"}');

-- A partial match must not be reported as an exact match.
insert into public.inventory_items(organization_id,name,sku,quantity_on_hand,low_stock_threshold,created_by)
 values(:'org','Other','CAT-1R-07491',0,0,:'m');
select is((select count(*) from public.get_alternates_for_part_number(:'org','CAT1R0749')
 where is_matching_input),1::bigint,'only one exact catalog match');
select is((select inventory_sku from public.get_alternates_for_part_number(:'org','CAT1R0749') limit 1),
 'CAT-1R-0749','exact before partial');
select gen_random_uuid() as grp,gen_random_uuid() as ident \gset
insert into public.part_alternate_groups(id,organization_id,name,created_by) values(:'grp',:'org','Filter kit',:'m');
insert into public.part_identifiers(id,organization_id,identifier_type,raw_value,norm_value,created_by)
 values(:'ident',:'org','oem','GN-105295','gn-105295',:'m');
insert into public.part_alternate_group_members(group_id,inventory_item_id,is_primary) values(:'grp',:'part',true);
insert into public.part_alternate_group_members(group_id,part_identifier_id) values(:'grp',:'ident');
select is((select is_matching_input from public.get_alternates_for_part_number(:'org','GN105295') where inventory_item_id=:'part'),
 false,'an alternate is not itself the searched number');
select pg_temp.receive('receive',jsonb_build_object('version',0,'source','C1','tag','MIX','unit','ea','qty',1,
 'bin','A-02','item',:'part','data','{"sku":"CAT-1R-0749","barcode":"GN-105295","condition":"sealed"}'::jsonb));
-- An alternate may explain a hold without becoming a direct catalog hit.
select pg_temp.receive('find','{"trace":"GN 105295"}') as related_hits \gset
select is(:'related_hits'::jsonb#>>'{0,tag}','MIX','a restricted alternate remains visible');
select is(:'related_hits'::jsonb#>>'{0,related}','true','a group search flags related stock');
select is(:'related_hits'::jsonb#>>'{0,direct}','false','group membership alone is not a direct match');
select is(jsonb_array_length(pg_temp.receive('find','{"numbers":["CAT1R0749"],"trace":"GN-105295"}')),
  1,'a lot matching both a marking and a related hold appears once');
select '{"version":1,"decision":{"keep":"1","fit":"shop","reason":"restock","test":"sealed","fitConfirmed":"true","finalLabels":"true"}}' as approval \gset
select ok(pg_temp.rejected('approve',:'approval'),'direct SKU cannot hide a pending alternate');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'failed approval posts nothing');
select ok(pg_temp.rejected('approve',jsonb_set(:'approval','{decision,identityEvidence}','"unknown"')),
 'free text alone cannot release a conflicting marking');
select ok(pg_temp.rejected('approve',jsonb_set(:'approval','{decision}',(:'approval'::jsonb->'decision')||
 '{"identityManufacturer":"unknown","identityEvidence":"CAT1R0749"}')),'reject placeholder manufacturer');
select ok(pg_temp.rejected('approve',jsonb_set(:'approval','{decision}',(:'approval'::jsonb->'decision')||
 '{"identityManufacturer":"CAT","identityEvidence":"GN105295"}')),'reject substitute number');
select is((select quantity_on_hand from public.inventory_items where id=:'part'),3,'no mixed stock released');
select pg_temp.receive('approve',jsonb_set(:'approval','{decision}',(:'approval'::jsonb->'decision')||
 '{"identityManufacturer":"CAT","identityEvidence":"CAT1R0749"}'));
select is((select quantity_on_hand from public.inventory_items where id=:'part'),4,'individual review releases one unit');
select pg_temp.receive('quotes',jsonb_build_object('source','vendor','asof','2026-12-01','versions',
 jsonb_build_object(:'lot','2'),'prices',jsonb_build_object(:'lot','15.45')));
select is(pg_temp.receive('read')#>>'{lots,0,decision,replacement}','15.45','price has no stock effect');
select ok(pg_temp.rejected('quotes',jsonb_build_object('source','vendor','asof','2026-12-01','versions',
 jsonb_build_object(:'lot','2'),'prices',jsonb_build_object(:'lot','40'))),'stale quote rejected');

-- An open sheet belongs to the current manager and blocks sign-off for the job.
select gen_random_uuid() as rev, '{"text":"Sheet","mapping":{},"accepted":{},"posted":{},"reasons":{},"errors":[]}' as draft \gset
select ok(pg_temp.rejected('manifest','{"draft":{"text":"bad"},"remaining":1}'),'incomplete sheet cannot prevent opening receipt');
select pg_temp.receive('manifest',jsonb_build_object('request',:'rev','draft',:'draft'::jsonb,'remaining',1));
select is(pg_temp.receive('read')#>>'{draft,text}','Sheet','draft survives reload');
select ok(pg_temp.rejected('manifest',jsonb_build_object('draft',:'draft'::jsonb,'remaining',0)),'no stale overwrite');
select throws_ok($$ select pg_temp.receive('close','{"source":"C1"}') $$,'P0001',
 'Resolve or explicitly skip every manifest row before sign-off','sign-off checks the server-side sheet');
select pg_temp.receive('manifest',jsonb_build_object('base',:'rev','draft',jsonb_set(:'draft','{text}','""'),'remaining',0));
select set_config('request.jwt.claim.sub',:'c',true);
select ok(pg_temp.rejected('find','{"numbers":["CAT1R0749"]}'),'receipt search requires manager access');
select ok(pg_temp.rejected('manifest','{"draft":{},"remaining":0}'),'no access to other drafts');
select set_config('request.jwt.claim.sub',:'m',true);
select throws_ok(format('select public.receive_inventory(%L,''find'',''{"numbers":["CAT1R0749"]}'')',:'other'),
 '42501',null,'no cross-tenant results');

-- A sale-only lot must remain discoverable without entering shop stock.
select gen_random_uuid() as sale \gset
select pg_temp.receive('receive',jsonb_build_object('id',:'sale','version',0,'source','C1','tag','SELL','unit','ea','qty',12,
 'bin','A-02','data','{"sku":"QA19-SALE","condition":"sealed","barcode":"000-123"}'::jsonb));
select pg_temp.receive('approve',jsonb_build_object('id',:'sale','version',1,'decision',
 '{"reason":"surplus","sell":"12","test":"sealed","finalLabels":"true","asof":"2026-12-01","comparison":"test","price":"110","fees":"10","shipping":"15","packing":"3","labour":"2"}'::jsonb));
select is(pg_temp.receive('find','{"numbers":["qa19sale"]}')#>>'{0,sale}','12','reserved visible outside receiving');
select is(jsonb_array_length(pg_temp.receive('find','{"numbers":["123"]}')),0,'retain leading zeros');
select is(pg_temp.receive('find','{"numbers":["000123"]}')#>>'{0,shop}','0','reserved units stay off ledger');
select throws_ok(format($q$select public.create_inventory_item_once(%L,gen_random_uuid(),
 '{"name":"Second count","sku":"QA19SALE","quantity_on_hand":12}','{}','[]')$q$,:'org'),'P0001',null,'block duplicate opening');
select throws_ok(format($q$insert into public.inventory_items(organization_id,name,external_id,quantity_on_hand,created_by)
 values(%L,'Second count','000123',12,%L)$q$,:'org',:'m'),'P0001',null,'block alternate entry path');
select pg_temp.receive('packet',jsonb_build_object('id',:'sale','version',2,'weight','5 lb','dimensions','1 x 2 x 3 in','sell','999'));
select is(pg_temp.receive('find','{"numbers":["QA19SALE"]}')#>>'{0,sale}','12','packing edits preserve allocation');
select ok(pg_temp.rejected('packet',jsonb_build_object('id',:'sale','version',3,'weight','5 lb','dimensions','1','photo','other/user/photo')),'reject unrelated photo');
select gen_random_uuid() as first,gen_random_uuid() as second \gset
select pg_temp.receive('receive',jsonb_build_object('id',:'first','version',0,'source','C1','tag','P1','unit','ea','qty',3,'bin','A-02','data','{"sku":"001-T"}'::jsonb));
select pg_temp.receive('receive',jsonb_build_object('id',:'second','version',0,'source','C2','tag','P2','unit','ea','qty',5,'bin','B-01','data','{"sku":"001T"}'::jsonb));
select pg_temp.receive('identify',jsonb_build_object('sku','001-T','name','New filter','versions',jsonb_build_object(:'first','1',:'second','1')));
select is((select count(*) from public.inventory_items where sku='001-T' and quantity_on_hand=0),1::bigint,'one shared identity without a stock posting');
select is(jsonb_array_length(pg_temp.receive('find','{"numbers":["001T"]}')),2,'both lots retained');
select * from finish();
rollback;
