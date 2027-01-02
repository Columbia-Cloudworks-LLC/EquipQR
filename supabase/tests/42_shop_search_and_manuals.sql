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
from generate_series(1,4) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'viewer',:'org','member'),(:'outsider',:'other','admin');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.team_members(team_id,user_id,role) values (:'team',:'viewer','viewer');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','TEST4001','Yard',current_date-500,249);
-- A prefix and a word match must both survive the per-category limit.
insert into public.equipment(organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
select :'org', :'team', case when n = 7 then 'CAT 320' when n = 8 then 'Yard CAT' else 'Bobcat '||n end,
  'Test','ZX','RANK-'||n,'Yard',current_date from generate_series(1,8) n;
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'ticket',:'org',:'machine','INTERNAL ONLY','Private shop notes',:'owner','medium');

\set tech '40000000-0000-0000-0000-000000000004'
\set part '40000000-dddd-0000-0000-000000000001'
\set customer '40000000-aaaa-0000-0000-000000000006'
\set other_team '40000000-bbbb-0000-0000-000000000002'
\set other_machine '40000000-cccc-0000-0000-000000000002'
insert into public.organization_members(user_id,organization_id,role) values(:'tech',:'org','member');
insert into public.team_members(team_id,user_id,role) values(:'team',:'tech','technician');
insert into public.teams(id,organization_id,name) values(:'other_team',:'org','Restricted crew');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'other_machine',:'org',:'other_team','Restricted truck','Test','AB','PRIVATE','Yard',current_date);
update public.equipment set custom_attributes='{"unit_number":"42"}' where id=:'machine';
insert into public.customers(id,organization_id,name,phone) values(:'customer',:'org','Atlas Quarry','555-1234');
update public.teams set customer_id=:'customer' where id=:'team';
insert into public.inventory_items(id,organization_id,name,sku,external_id,created_by)
values (:'part',:'org','Filter','1R-0750','Bulk_70',:'owner');
insert into public.part_identifiers(organization_id,inventory_item_id,raw_value,norm_value,identifier_type,created_by)
values (:'org',:'part','ALT-899','ALT899','oem',:'owner');
insert into public.equipment(organization_id,name,manufacturer,model,serial_number,location,installation_date)
select :'org','Duplicate '||n,'Test','ZX','D-'||n,'Yard',current_date from generate_series(1,9) n;

select ok(not has_function_privilege('anon','public.search_shop(uuid,text)','execute'),'no public search');
select ok(not (select prosecdef from pg_proc where oid='shop_floor.search_shop(uuid,text)'::regprocedure),'RLS applies to all results');
select ok(exists(select 1 from storage.buckets where id='equipment-manuals' and not public
  and file_size_limit=26214400 and allowed_mime_types=array['application/pdf']),'private PDF bucket');
select :'org'||'/'||:'machine'||'/'||gen_random_uuid()||'--manual--Test.pdf' as doc \gset
select :'org'||'/'||:'other_machine'||'/'||gen_random_uuid()||'--manual--Secret.pdf' as hidden \gset

set local role authenticated;
set local request.jwt.claim.sub = :'owner';
select is(public.search_shop(:'org','cAt')#>>'{0,label}', 'CAT 320', 'prefix before six alphabetically earlier substrings');
select is(public.search_shop(:'org','cat')#>>'{1,label}', 'Yard CAT', 'word before incidental match');
select is(jsonb_array_length(public.search_shop(:'org','cat')), 6, 'equipment remains bounded');
select is(public.search_shop(:'org','est40')#>>'{0,id}',:'machine','partial serial');
select is(public.search_shop(:'org','Unit 42')#>>'{0,id}',:'machine','unit label');
select is(public.search_shop(:'org','inTer*only')#>>'{0,id}',:'ticket','wildcard work order title');
select is(public.search_shop(:'org','1R*750')#>>'{0,id}',:'part','part wildcard');
select is(public.search_shop(:'org','1r07')#>>'{0,id}',:'part','part punctuation optional');
select is(public.search_shop(:'org','Alt89')#>>'{0,id}',:'part','alternative number');
select is(public.search_shop(:'org','Bulk_')#>>'{0,id}',:'part','literal underscore');
select is(public.search_shop(:'org','Bulk%'),'[]'::jsonb,'percent is not a wildcard');
select is(public.search_shop(:'org','** a*'),'[]'::jsonb,'two meaningful characters required');
select is(jsonb_array_length(public.search_shop(:'org','duplicate')),6,'bounded per type');
select is(jsonb_array_length(public.search_shop(:'org','atlas')),2,'customer and team');
insert into storage.objects(bucket_id,name,metadata) values
  ('equipment-manuals',:'doc','{"size":1048576}'),('equipment-manuals',:'hidden','{"size":2097152}');
select is(public.get_organization_storage_mb(:'org'),3::bigint,'PDF sizes count toward storage');
select is((select count(*) from storage.objects where bucket_id='equipment-manuals' and name in (:'doc',:'hidden')),2::bigint,'admin can list documents');
select throws_ok(format('insert into storage.objects(bucket_id,name) values(''equipment-manuals'',%L)',:'doc'||'.jpg'),
  '42501',null,'reject wrong file type');
select throws_ok(format('insert into storage.objects(bucket_id,name) values(''equipment-manuals'',%L)',replace(:'doc',:'org',:'other')),
  '42501',null,'reject mismatched organization');

set local request.jwt.claim.sub = :'outsider';
select is(public.search_shop(:'org','load'),'[]'::jsonb,'another shop gets no results');
select is((select count(*) from storage.objects where name=:'doc'),0::bigint,'outsider cannot read');
set local request.jwt.claim.sub = :'viewer';
select is((select count(*) from storage.objects where name=:'doc'),0::bigint,'viewer cannot read manuals');
select is(public.search_shop(:'org','restricted'),'[]'::jsonb,'viewer cannot discover another team');
select is(public.search_shop(:'org','1R-0750'),'[]'::jsonb,'no inventory permission');
select is(public.search_shop(:'org','atlas')#>>'{0,kind}','team','customer search for members only returns assigned team');
select ok(public.search_shop(:'org','atlas')::text not like '%555-1234%','no directory contact details');
set local request.jwt.claim.sub = :'tech';
select is(public.search_shop(:'org','loader')#>>'{0,id}',:'machine','assigned technician finds equipment');
select is((select count(*) from storage.objects where name in (:'doc',:'hidden')),1::bigint,'technician sees only assigned team manuals');
select throws_ok(format('insert into storage.objects(bucket_id,name) values(''equipment-manuals'',%L)',replace(:'doc','Test','Extra')),
  '42501',null,'technician cannot upload');
-- Supabase blocks all direct SQL deletes. Exercise removal through Storage.
reset role;
update public.equipment set team_id=:'other_team' where id=:'machine';
set local role authenticated;
select is((select count(*) from storage.objects where name=:'doc'),0::bigint,'reassignment immediately revokes access');
select is(public.search_shop(:'org','loader'),'[]'::jsonb,'old team no longer finds the equipment');
select * from finish();
rollback;
