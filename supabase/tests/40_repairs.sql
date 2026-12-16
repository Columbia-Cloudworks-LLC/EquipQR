begin;
select no_plan();
\set owner '40000000-0000-0000-0000-000000000001'
\set viewer '40000000-0000-0000-0000-000000000002'
\set outsider '40000000-0000-0000-0000-000000000003'
\set org '40000000-aaaa-0000-0000-000000000001'
\set other '40000000-aaaa-0000-0000-000000000002'
\set team '40000000-bbbb-0000-0000-000000000001'
\set machine '40000000-cccc-0000-0000-000000000001'
\set ticket '40000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('40000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'desk-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'viewer',:'org','member'),(:'outsider',:'other','admin');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.team_members(team_id,user_id,role) values (:'team',:'viewer','viewer');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','TEST4001','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'ticket',:'org',:'machine','INTERNAL ONLY','Private shop notes',:'owner','medium');

select ok(not has_function_privilege('anon','public.manage_repairs(uuid,text,uuid,jsonb)','execute'),'no anonymous shop access');
select ok(not has_table_privilege('authenticated','repair_desk.estimates','update'),'no direct scope edits');
select ok(not has_table_privilege('anon','repair_desk.estimates','select'),'no customer browsing');
set local role authenticated;
set local request.jwt.claim.sub = :'viewer';
select throws_ok(format('select public.manage_repairs(%L,''desk'')',:'org'),'P0001','Shop administrator required','viewer denied');
set local request.jwt.claim.sub = :'outsider';
select throws_ok(format('select public.manage_repairs(%L,''order'',%L)',:'other',:'ticket'),'P0001','Work order unavailable','no cross-shop ticket access');
select throws_ok(format('select public.manage_repairs(%L,''pricing'')',:'org'),'P0001','Shop administrator required','no cross-shop price disclosure');
set local request.jwt.claim.sub = :'owner';
select is(public.manage_repairs(:'org','desk')->'tiers','[]'::jsonb,'markup off by default');
select throws_ok(format('select public.manage_repairs(%L,''save_pricing'',null,%L)',:'org',
  '{"tiers":[{"from":0,"bps":2500},{"from":0,"bps":100}]}'),'P0001',null,'duplicate tiers denied');
select is(public.manage_repairs(:'org','save_pricing',null,'{"tiers":[{"from":0,"bps":2500},{"from":5000,"bps":1000}]}')->'tiers',
  '[{"from":0,"bps":2500},{"from":5000,"bps":1000}]'::jsonb,'save markup tiers');
select is(public.manage_repairs(:'org','pricing')->1->>'bps','1000','picker sees configured tiers');
\set quote '{"revision":0,"scope":"Pump replacement","lines":[{"description":"Labor","quantity":1.5,"cents":101,"notes":"SECRET"}],"total":1}'
select throws_ok(format('select public.manage_repairs(%L,''issue'',%L,%L)',:'org',:'ticket',
  '{"revision":0,"scope":"Test","lines":[{"description":"Labor","quantity":-1,"cents":101}]}'),'P0001',null,'negative quantity denied');
select public.manage_repairs(:'org','issue',:'ticket',:'quote')->>'token' as token \gset
select throws_ok(format('select public.manage_repairs(%L,''issue'',%L,%L)',:'org',:'ticket',:'quote'),'P0001',null,'no concurrent quote');
select ok(public.manage_repairs(:'org','order',:'ticket')->>'token' is null,'no link retrieval');
set local role anon;
select ok(public.review_estimate(repeat('0',64)) is null,'invalid link');
select is(public.review_estimate(:'token')->>'total','152','server sums and rounds per line');
select ok(public.review_estimate(:'token')::text not like '%SECRET%','no private item fields');
select ok(public.review_estimate(:'token')::text not like '%INTERNAL%','no work order title');
select throws_ok(format('select public.review_estimate(%L,''approved'',''A. Buyer'',false)',:'token'),'P0001',null,'explicit consent required');
select throws_ok(format('select public.review_estimate(%L,''approved'',''  '',true)',:'token'),'P0001',null,'signature required');
select is(public.review_estimate(:'token','approved','A. Buyer',true)->>'state','approved','customer signs');
select ok(public.review_estimate(:'token','declined','Replay',true) is null,'no replay');
set local role authenticated;
select is(public.manage_repairs(:'org','order',:'ticket')#>>'{estimates,0,signer}','A. Buyer','signer kept on ticket');
select throws_ok(format('select public.manage_repairs(%L,''withdraw'',%L,%L)',:'org',:'ticket','{"revision":1}'),'P0001',null,'approval immutable');
select public.manage_repairs(:'org','issue',:'ticket',jsonb_set(:'quote','{revision}','1'))->>'token' as second_link \gset
select is(public.review_estimate(:'second_link','declined','Customer',true)->>'state','declined','decline revision');
select is(public.manage_repairs(:'org','order',:'ticket')#>>'{estimates,1,state}','approved','prior approval preserved');
select public.manage_repairs(:'org','issue',:'ticket',jsonb_set(:'quote','{revision}','2'))->>'token' as third_link \gset
select is(public.manage_repairs(:'org','withdraw',:'ticket','{"revision":3}')#>>'{estimates,0,state}','withdrawn','withdraw link');
select ok(public.review_estimate(:'third_link') is null,'withdrawn link denied');
select public.manage_repairs(:'org','issue',:'ticket',jsonb_set(:'quote','{revision}','3'))->>'token' as expiring \gset
reset role;
update repair_desk.estimates set expires_at=now()-interval '1 hour' where work_order_id=:'ticket' and revision=4;
select ok(public.review_estimate(:'expiring','approved','Customer',true) is null,'expired link denied');
select is((select count(*) from public.work_order_costs where work_order_id=:'ticket'),0::bigint,'estimates do not bill or consume parts');
select public.manage_repairs(:'org','issue',:'ticket',jsonb_set(:'quote','{revision}','4'))->>'token' as last_link \gset
set local role authenticated;
update public.work_orders set status='completed',completed_date=now() where id=:'ticket';
select is((select status::text from public.work_orders where id=:'ticket'),'completed','admin closes ticket with pending estimate');
select ok(public.review_estimate(:'last_link') is null,'closing invalidates approval links');
set local role authenticated;
select public.manage_repairs(:'org','core',:'ticket',jsonb_build_object('part','Starter','vendor','Vendor A','cents',40000,'due',current_date-1))
  #>'{cores,0}' as core \gset
select is(public.manage_repairs(:'org','desk')#>>'{cores,0,part}','Starter','outstanding core survives ticket closure');
select throws_ok(format('select public.manage_repairs(%L,''core'',%L,%L)',:'org',:'ticket',jsonb_set(:'core','{stage}','3')),'P0001',null,'cannot skip return steps');
select public.manage_repairs(:'org','core',:'ticket',jsonb_set(:'core','{stage}','1'))#>'{cores,0}' as pulled \gset
select throws_ok(format('select public.manage_repairs(%L,''core'',%L,%L)',:'org',:'ticket',jsonb_set(:'core','{stage}','2')),'P0001',null,'stale change rejected');
select public.manage_repairs(:'org','core',:'ticket',jsonb_set(:'pulled','{stage}','2'))#>'{cores,0}' as returned \gset
select is(public.manage_repairs(:'org','core',:'ticket',jsonb_set(:'returned','{stage}','3'))#>>'{cores,0,stage}','3','credit received');
select is(public.manage_repairs(:'org','desk')->'cores','[]'::jsonb,'received credits leave the queue');
select * from finish();
rollback;
