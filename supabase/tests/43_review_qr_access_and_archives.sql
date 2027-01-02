-- Two teams at a shop, a different shop, two verified customers and a manager.
begin;
select no_plan();
insert into auth.users(id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('43000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
  'review-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,6) n;
insert into public.organizations(id,name) values ('43000000-0000-0000-0000-000000000007','Home'),('43000000-0000-0000-0000-000000000008','Elsewhere');
insert into public.organization_members(user_id,organization_id,role) values
 ('43000000-0000-0000-0000-000000000001','43000000-0000-0000-0000-000000000007','admin'),('43000000-0000-0000-0000-000000000002','43000000-0000-0000-0000-000000000008','owner'),('43000000-0000-0000-0000-000000000003','43000000-0000-0000-0000-000000000007','member');
insert into public.customers(id,organization_id,name) values ('43000000-0000-0000-0000-000000000011','43000000-0000-0000-0000-000000000007','Client'),('43000000-0000-0000-0000-000000000012','43000000-0000-0000-0000-000000000007','Private');
insert into public.teams(id,organization_id,name,customer_id) values
 ('43000000-0000-0000-0000-000000000009','43000000-0000-0000-0000-000000000007','Service crew','43000000-0000-0000-0000-000000000011'),('43000000-0000-0000-0000-000000000010','43000000-0000-0000-0000-000000000007','Rental fleet','43000000-0000-0000-0000-000000000012');
insert into public.team_members(user_id,team_id,role) values ('43000000-0000-0000-0000-000000000003','43000000-0000-0000-0000-000000000009','manager');
insert into public.equipment(id,organization_id,name,manufacturer,model,serial_number,installation_date,team_id,location) values
 ('43000000-0000-0000-0000-000000000013','43000000-0000-0000-0000-000000000007','Test','Make','Model','1234ZZ99',current_date,'43000000-0000-0000-0000-000000000009','Private location'),
 ('43000000-0000-0000-0000-000000000014','43000000-0000-0000-0000-000000000007','Rental','Make','Model','ZX00',current_date,'43000000-0000-0000-0000-000000000010','Private yard'),
 ('43000000-0000-0000-0000-000000000015','43000000-0000-0000-0000-000000000007','Shop','Make','Model','ZX01',current_date,'43000000-0000-0000-0000-000000000009','Private yard');
select ok(not has_function_privilege('anon','public.review_equipment_access(uuid,uuid,text,uuid,uuid)','execute'),'no guest review');
select ok(not has_table_privilege('authenticated','service_passport.requests','select'),'private inbox');
select is(service_passport.inspection_counts('"invalid"'::jsonb),null,'malformed historic data does not block release');
select is(service_passport.inspection_counts(to_jsonb('[{"condition":2}]'::text)), '{"2":1}'::jsonb,'legacy text array supported');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000004';
set local role authenticated;
select public.request_equipment_access('43000000-0000-0000-0000-000000000013','requestor');
select public.request_equipment_access('43000000-0000-0000-0000-000000000013','viewer');
select throws_ok($$select public.request_equipment_access('43000000-0000-0000-0000-000000000013','manager')$$,'42501',null,'cannot request a staff role');
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007')$$,'42501',null,'applicant cannot review');
select is((select count(*)::int from public.equipment where organization_id='43000000-0000-0000-0000-000000000007'),0,'no access while pending');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000003';
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007')$$,'42501',null,'team manager cannot grant access');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000002';
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007')$$,'42501',null,'another owner cannot list requests');
select is(public.review_equipment_access('43000000-0000-0000-0000-000000000008'),'[]'::jsonb,'inbox is tenant scoped');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000001';
select is(jsonb_array_length(public.review_equipment_access('43000000-0000-0000-0000-000000000007')),1,'one pending request per account and machine');
select is(public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013')#>>'{0,role}','requestor','duplicate preserves original role');
select is(public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013')#>>'{0,email}','review-4@equipqr.test','verified email is bound');
select set_config('test.review',public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013')#>>'{0,id}',true);
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000010')$$,'P0001',null,'wrong team cannot be supplied');
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000015','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000009')$$,'P0001',null,'wrong machine cannot be supplied');
select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000009');
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000009')$$,'P0001',null,'cannot replay approval');
select is(public.review_equipment_access('43000000-0000-0000-0000-000000000007'),'[]'::jsonb,'completed request clears');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000004';
select is((select role from public.organization_members where user_id='43000000-0000-0000-0000-000000000004' and organization_id='43000000-0000-0000-0000-000000000007'),'member','only member in shop');
select is((select role::text from public.team_members where user_id='43000000-0000-0000-0000-000000000004'),'requestor','requested team role');
select is((select count(*)::int from public.equipment where organization_id='43000000-0000-0000-0000-000000000007'),2,'all and only this team’s equipment');
select is((select count(*)::int from public.customers where organization_id='43000000-0000-0000-0000-000000000007' and id='43000000-0000-0000-0000-000000000012'),0,'other customer stays private');
select is((select count(*)::int from public.teams where organization_id='43000000-0000-0000-0000-000000000007'),1,'team directory is scoped');
select is(public.resolve_service_tag('43000000-0000-0000-0000-000000000014')->>'state','private','other team tag remains private');
select is(public.resolve_service_tag('43000000-0000-0000-0000-000000000013')->>'state','tracked','granted tag opens');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000005';
select public.request_equipment_access('43000000-0000-0000-0000-000000000013','viewer');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000001';
select set_config('test.review',public.review_equipment_access('43000000-0000-0000-0000-000000000007')#>>'{0,id}',true);
update public.equipment set team_id='43000000-0000-0000-0000-000000000010' where id='43000000-0000-0000-0000-000000000013';
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000010')$$,'P0001',null,'new team requires a fresh request');
select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','decline',current_setting('test.review')::uuid);
update public.equipment set team_id='43000000-0000-0000-0000-000000000009' where id='43000000-0000-0000-0000-000000000013';
reset role;
select is((select count(*)::int from public.organization_members where user_id='43000000-0000-0000-0000-000000000005' and organization_id='43000000-0000-0000-0000-000000000007'),0,'declining grants nothing');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000005';
set local role authenticated;
select public.request_equipment_access('43000000-0000-0000-0000-000000000015','viewer');
reset role;
update service_passport.requests set requested_at=now()-interval '7 days' where equipment_id='43000000-0000-0000-0000-000000000015';
select service_passport.run_due_releases();
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('test.review',public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000015')#>>'{0,id}',true);
select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000015','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000009');
select is((select role::text from public.team_members where user_id='43000000-0000-0000-0000-000000000005'),'viewer','pending viewer request survives one week');
select throws_ok($$update public.equipment set service_released_at=now() where id='43000000-0000-0000-0000-000000000013'$$,'42501',null,'fake archive rejected');
reset role;
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status,created_date,completed_date,has_pm)
values ('43000000-0000-0000-0000-000000000016','43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','Private job','Private description','43000000-0000-0000-0000-000000000001','completed',now()-interval '1 day',now(),true);
insert into public.preventative_maintenance(work_order_id,organization_id,equipment_id,created_by,status,completed_at,notes,checklist_data)
values ('43000000-0000-0000-0000-000000000016','43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013','43000000-0000-0000-0000-000000000001','completed',now(),'Private notes',
  '[{"title":"Private item","condition":1},{"condition":"1"},{"condition":"3"},{"condition":5},{"condition":"Private issue","name":"Private"}]'::jsonb);
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000001';
set local role authenticated;
select public.manage_service_tag('43000000-0000-0000-0000-000000000013','43000000-0000-0000-0000-000000000007','release',null,now()-interval '1 week',true,p_inspection=>true);
select ok((select service_released_at is not null and status='inactive' from public.equipment where id='43000000-0000-0000-0000-000000000013'),'archive recorded');
select throws_ok($$update public.equipment set service_released_at=null where id='43000000-0000-0000-0000-000000000013'$$,'42501',null,'archive cannot be undone by field edit');
select is(public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000013'),'[]'::jsonb,'released equipment cannot grant team access');
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
select is(public.resolve_service_tag('43000000-0000-0000-0000-000000000013','ZZ99')#>'{chapters,0,events,0,inspection}','{"1":2,"3":1,"5":1}'::jsonb,'only approved structured rating counts');
select ok(public.resolve_service_tag('43000000-0000-0000-0000-000000000013','ZZ99')::text not like '%Private%','no notes, checklist titles, customer information or locations');
reset role;
-- Decisions bind the verified email, role and expiry even if a review dialog stays open.
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000006';
set local role authenticated;
select public.request_equipment_access('43000000-0000-0000-0000-000000000014','viewer');
set local request.jwt.claim.sub = '43000000-0000-0000-0000-000000000001';
select set_config('test.review',public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000014')#>>'{0,id}',true);
reset role;
update auth.users set email='changed@equipqr.test' where id='43000000-0000-0000-0000-000000000006';
set local role authenticated;
select is(public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000014'),'[]'::jsonb,'no disclosure of a changed account email');
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000014','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000010')$$,'P0001',null,'changed verified email blocks approval');
reset role;
update auth.users set email='review-6@equipqr.test' where id='43000000-0000-0000-0000-000000000006';
insert into public.organization_members(user_id,organization_id,role,status) values ('43000000-0000-0000-0000-000000000006','43000000-0000-0000-0000-000000000007','member','inactive');
set local role authenticated;
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000014','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000010')$$,'P0001',null,'approval cannot reactivate a disabled member');
reset role;
update service_passport.requests set requested_at=now()-interval '31 days' where user_id='43000000-0000-0000-0000-000000000006';
set local role authenticated;
select throws_ok($$select public.review_equipment_access('43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000014','approve',current_setting('test.review')::uuid,'43000000-0000-0000-0000-000000000010')$$,'P0001',null,'approval cannot revive a stale request');
reset role;
-- An existing client that does not opt in must never release a rating.
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status,created_date,completed_date,has_pm)
values ('43000000-0000-0000-0000-000000000017','43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000015','PM','Notes','43000000-0000-0000-0000-000000000001','completed',now()-interval '1 day',now(),true);
insert into public.preventative_maintenance(work_order_id,organization_id,equipment_id,created_by,status,completed_at,checklist_data)
values ('43000000-0000-0000-0000-000000000017','43000000-0000-0000-0000-000000000007','43000000-0000-0000-0000-000000000015','43000000-0000-0000-0000-000000000001','completed',now(),'[{"condition":4}]'::jsonb);
set local role authenticated;
select public.manage_service_tag('43000000-0000-0000-0000-000000000015','43000000-0000-0000-0000-000000000007','release',null,now()-interval '1 week',true);
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
select is(public.resolve_service_tag('43000000-0000-0000-0000-000000000015','ZX01')#>>'{chapters,0,events,0,pmCompleted}','true','legacy release includes PM completion');
select is(public.resolve_service_tag('43000000-0000-0000-0000-000000000015','ZX01')#>>'{chapters,0,events,0,inspection}',null,'legacy release contains no ratings');
reset role;
select * from finish();
rollback;
