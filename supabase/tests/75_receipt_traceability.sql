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
select is(pg_temp.receive('find','{"trace":"ABC-0099","numbers":["CAT-1R-0749"]}'),
  '[]'::jsonb,'a shop with no receipt lots returns an empty list');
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
select pg_temp.receive('label','{"version":6,"label":"printed","copies":1,"groups":[{"purpose":"HOLD","bin":"A-02","qty":4}]}');
select is((select free from warehouse.bin_balances(:'org') where part=:'part'),6::bigint,'hold reprint keeps all six placed units available');
select ok(pg_temp.rejected('close','{"source":"C1"}'),'unplaced hold still prevents closing');
select throws_ok(format('select public.adjust_inventory_quantity_once(%L,gen_random_uuid(),%L,-4,''unassigned pick'')',:'org',:'part'),'P0001',null,'manual issues must select the tracked source or opening balance');
select pg_temp.receive('pick',jsonb_build_object('item',:'part','sources',jsonb_build_array(
 jsonb_build_object('lot',null,'bin','Bin A-02','qty',3),jsonb_build_object('lot',:'lot','bin','B-01','qty',1))));
select is((select quantity_on_hand from public.inventory_items where id=:'part'),5,'a picker can consume verified stock while a hold is pending');
select is((select free from warehouse.bin_balances(:'org') where part=:'part'),5::bigint,'only live units stay available');

select gen_random_uuid() as serial1,gen_random_uuid() as serial2 \gset
select jsonb_build_object('version',0,'source','C1','tag','SN-A','unit','ea','qty',1,'id',:'serial1',
 'bin','A-02','item',:'part','data','{"sku":"CAT-1R-0749","serial":"ABC-0099","condition":"sealed"}'::jsonb) as first_row \gset
select pg_temp.receive('receive',:'first_row'::jsonb);
select :'first_row'::jsonb || jsonb_build_object('id',:'serial2','tag','SN-B','source','C2',
  'data','{"sku":"CAT1R0749","serial":"abc 0099","delivery":"BOL888","condition":"sealed"}'::jsonb) as second_row \gset
select ok(pg_temp.rejected('receive',:'second_row'),'same serial even across tags, sources and delivery references');
select ok(pg_temp.rejected('receive',:'second_row'::jsonb-'item'),'unlinked variant cannot bypass serial check');
select pg_temp.receive('receive',jsonb_set(:'second_row','{data,serial}','"abc-0100"'));
select ok(pg_temp.rejected('receive',:'second_row'::jsonb||'{"version":1,"reason":"correction"}'),'recount cannot duplicate serial');
select is((select count(*) from jsonb_array_elements(pg_temp.receive('read')->'lots') l where l->>'tag' like 'SN-%'),2::bigint,'distinct serial can be saved');

-- The same lot can be found by the item, a marking and a trace together.
select pg_temp.receive('find',jsonb_build_object(
  'item',:'part','numbers',jsonb_build_array('cat 1R-0749','CAT1R0749'),'trace','abc 0099'
)) as hits \gset
select is((select jsonb_agg(hit->>'tag' order by ord)
  from jsonb_array_elements(:'hits'::jsonb) with ordinality as t(hit,ord)),
  '["SN-A","SN-B","SPLIT"]'::jsonb,'overlapping search paths return each lot once in tag order');
select is(:'hits'::jsonb#>>'{0,trace}','Serial','an overlapping part match keeps the serial trace');
select is(:'hits'::jsonb#>>'{0,direct}','true','an overlapping lot remains a direct match');
select is(pg_temp.receive('find','{"numbers":[],"trace":"---"}'),'[]'::jsonb,'empty normalized terms do not match every lot');
select is(pg_temp.receive('find','{"trace":"s n - a"}')#>>'{0,trace}','Lot tag','tag matching normalizes spaces and punctuation');

-- A trace lookup must never be used as a part-number match for another item.
select is(pg_temp.receive('find','{"numbers":["sn-a"],"trace":"SN-A"}')#>>'{0,tag}','SN-A','lot tag search');
select is(pg_temp.receive('find','{"trace":"abc 00-99"}')#>>'{0,serial}','ABC-0099','serial search');
select is(pg_temp.receive('find','{"numbers":["abc0099"]}'),'[]'::jsonb,'serial is not an alternate number');
select pg_temp.receive('receive',jsonb_build_object('id',gen_random_uuid(),'version',0,'source','C1','tag','DENT','unit','ea','qty',1,
 'bin','A-02','item',:'part','data','{"sku":"CAT-1R-0749","condition":"damaged"}'::jsonb));
select is(pg_temp.receive('find','{"trace":"DENT"}')#>>'{0,holdReason}','Damage','a known damaged part is not a marking exception');

-- A range crosses the page break. The verified first label survives.
select gen_random_uuid() as large \gset
select pg_temp.receive('receive',jsonb_build_object('id',:'large','version',0,'source','C2','tag','HUGE','unit','ea','qty',1001,
 'bin','A-02','data','{"sku":"WASHER","condition":"sealed","quantity":"1001"}'::jsonb));
select pg_temp.receive('label',jsonb_build_object('id',:'large','version',1,'label','printed','copies',1000,'mode','piece'));
select pg_temp.receive('label',jsonb_build_object('id',:'large','version',2,'label','printed','copies',1,'nextCopy',1001,'mode','piece'));
select pg_temp.receive('label',jsonb_build_object('id',:'large','version',3,'label','place','copy',1,'bin','A-02','scan',:'large'));
select jsonb_build_object('id',:'large','version',4,'label','replace_range','first',1000,'copies',2,'nextCopy',1002) as reprint \gset
select ok(pg_temp.rejected('label',:'reprint'::jsonb||'{"first":1001}'),'cannot invent a sticker');
select ok(pg_temp.rejected('label',:'reprint'::jsonb||'{"nextCopy":1001}'),'cannot replace from stale view');
select pg_temp.receive('label',:'reprint');
select (select l->'stickers' from jsonb_array_elements(pg_temp.receive('read')->'lots') l where l->>'id'=:'large') as stickers \gset
select is(jsonb_array_length(:'stickers'),1001,'still exactly 1001 physical stickers');
select is(:'stickers'::jsonb#>>'{0,state}','verified','unrelated placements remain verified');
select is(:'stickers'::jsonb#>>'{999,copy}','1002','replacement starts at new sequence');
select is(:'stickers'::jsonb#>>'{1000,copy}','1003','range ends at new sequence');
select ok(pg_temp.rejected('label',jsonb_build_object('id',:'large','version',5,'label','place','copy',1000,'bin','A-02','scan',:'large')),'reject lost sticker');

-- Attribution must survive takeover, edits, a new row and sheet replacement.
select gen_random_uuid() as rev, gen_random_uuid() as transfer_id, gen_random_uuid() as saved \gset
select '{"text":"Sheet","sheetId":"one","mapping":{},"accepted":{},"posted":{},"reasons":{},"errors":[]}' as draft,
 '[{"row":2,"rowId":"counter-line","tag":"WAIT","state":"pending","source":"C1","reason":"Choose match","origin":"spoof"}]' as rows \gset
select set_config('request.jwt.claim.sub',:'c',true);
select pg_temp.receive('manifest',jsonb_build_object('request',:'rev','draft',:'draft'::jsonb,'remaining',1,'outcomes',:'rows'::jsonb));
select pg_temp.receive('read')#>>'{sheets,0,name}' as original \gset
select set_config('request.jwt.claim.sub',:'m',true);
select pg_temp.receive('handoff',jsonb_build_object('request',:'transfer_id','from',:'c','revision',:'rev','reason','shift change'));
select pg_temp.receive('manifest',jsonb_build_object('request',:'saved','base',:'transfer_id','draft',:'draft'::jsonb,'remaining',2,
 'outcomes',jsonb_set(jsonb_set(:'rows','{0,tag}','"CORRECTED"'),'{0,row}','4')||'[{"row":3,"tag":"NEW","state":"pending","source":"C2","reason":"Check"}]'::jsonb));
select pg_temp.receive('read')#>'{sheets,0}' as sheet \gset
select is(:'sheet'::jsonb#>>'{rows,0,origin}',:'original','previous row credited to original counter');
select is(:'sheet'::jsonb#>>'{rows,0,originalTag}','WAIT','old tag survives correction and reorder');
select is(:'sheet'::jsonb#>>'{rows,0,editor}',:'sheet'::jsonb->>'name','last editor recorded separately');
select is(:'sheet'::jsonb#>>'{rows,1,origin}',:'sheet'::jsonb->>'name','new scan credited to current counter');
select is(:'sheet'::jsonb->>'handoffReason','shift change','handoff reason is retained');
select ok(:'sheet'::jsonb->>'handoffAt' is not null,'handoff time retained');
select pg_temp.receive('manifest',jsonb_build_object('base',:'saved','draft',jsonb_set(:'draft','{sheetId}','"next"'),'remaining',0,'outcomes','[]'::jsonb));
select is(pg_temp.receive('read')#>>'{sheets,1,rows,0,state}','superseded','replaced draft is neither posted nor skipped');
select is(pg_temp.receive('read')#>>'{sheets,0,handoffAt}',null,'new sheet starts a fresh history');
select is(pg_temp.receive('read')#>>'{sheets,1,archived}','true','superseded sheets are excluded from active totals');

-- The same operator may receive an identical serial in a different organization.
select gen_random_uuid() as second_job \gset
select jsonb_build_object('request',gen_random_uuid(),'job',:'second_job','device',gen_random_uuid()) as params \gset
select public.receive_inventory(:'other','create',:'params'::jsonb||'{"title":"Separate","containers":["C1","C2"]}');
select public.receive_inventory(:'other','bin',:'params'::jsonb||jsonb_build_object('request',gen_random_uuid(),'bin','A-02'));
select is(public.receive_inventory(:'other','find','{"trace":"ABC-0099"}'),'[]'::jsonb,'serials do not leak between organizations');
select public.receive_inventory(:'other','receive',:'params'::jsonb||(:'first_row'::jsonb-'item')||
 jsonb_build_object('request',gen_random_uuid(),'id',gen_random_uuid(),'tag','SECOND'));
select is(public.receive_inventory(:'other','find','{"trace":"abc0099"}')#>>'{0,tag}','SECOND','serial is local to this organization');
select is(pg_temp.receive('find','{"trace":"abc0099"}')#>>'{0,tag}','SN-A','original serial remains traceable');
select * from finish();
rollback;
