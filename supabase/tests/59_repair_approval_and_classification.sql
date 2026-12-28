begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '59000000-0000-0000-0000-000000000001'
\set clerk '59000000-0000-0000-0000-000000000002'
\set outsider '59000000-0000-0000-0000-000000000003'
\set org '59000000-aaaa-0000-0000-000000000001'
\set other '59000000-aaaa-0000-0000-000000000002'
\set team '59000000-bbbb-0000-0000-000000000001'
\set hidden '59000000-bbbb-0000-0000-000000000002'
\set item '59000000-cccc-0000-0000-000000000001'
\set ticket '59000000-dddd-0000-0000-000000000001'
\set second '59000000-dddd-0000-0000-000000000002'
\set third '59000000-dddd-0000-0000-000000000003'
\set customer '59000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('59000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'paper-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'outsider',:'other','admin');
insert into public.customers(id,organization_id,name,quickbooks_customer_id,quickbooks_display_name)
  values(:'customer',:'org','Customer','101','Paying company');
insert into public.teams(id,organization_id,name,customer_id) values (:'team',:'org','Team A',:'customer'),(:'hidden',:'org','Team B',null);
insert into public.inventory_items(id,organization_id,name,location,quantity_on_hand)
  values(:'item',:'org','Oil','Bin A',25);
select ok(public.save_quickbooks_pair(:'org','999',null,'test','test',now()+interval '1 hour',now()+interval '1 day',null),'test realm');

\set machine '59000000-2222-4000-8000-000000000001'
\set job '59000000-2222-4000-8000-000000000002'
\set cost '59000000-2222-4000-8000-000000000003'
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','TEST5901','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'job',:'org',:'machine','Replace pump','Shop notes',:'owner','medium');
insert into public.work_order_costs(id,work_order_id,description,quantity,unit_price_cents,created_by)
values(:'cost',:'job','Labor',1.5,12000,:'owner');
select ok(not has_table_privilege('authenticated','public.equipment_classification_history','insert'),'no direct history writes');
select ok(not has_table_privilege('authenticated','repair_desk.scope_reviews','select'),'private reviews');
set local role service_role;
select is(public.paperwork_invoice('ticket_scope',:'org',:'job',:'owner','{}')->>'basis','ticket',
  'tickets without estimates retain the existing invoice workflow');
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is((select ownership_type::text from public.equipment where id=:'machine'),null,'team does not imply ownership');
select throws_ok(format('update public.equipment set ownership_type=''customer'',asset_classification=''shop_use'' where id=%L',
  :'machine'),'23514',null,'a customer machine cannot be shop inventory');
update public.equipment set ownership_type='shop',asset_classification='rental_fleet',equipment_kind='off_road' where id=:'machine';
update public.equipment set asset_classification='rental_fleet' where id=:'machine';
update public.equipment set ownership_type='customer',asset_classification=null where id=:'machine';
select is((select count(*) from public.equipment_classification_history where equipment_id=:'machine' and changed_by=:'owner'),
  2::bigint,'dated changes once per transition with editor');
select is((select team_id from public.equipment where id=:'machine'),:'team'::uuid,'ownership leaves team unchanged');
set local request.jwt.claim.sub=:'outsider';
select is((select count(*) from public.equipment_classification_history where equipment_id=:'machine'),0::bigint,'other shop cannot see history');
select throws_ok(format('select public.manage_repairs(%L,''order'',%L)',:'other',:'job'),'P0001',null,'other shop cannot see approval');
set local request.jwt.claim.sub=:'owner';
select ok(public.manage_repairs(:'org','order',:'job')->>'approval' is null,'ordinary visit has no approval requirement');
select jsonb_build_object('scope','Pump','revision',0,'lines',jsonb_build_array(
  jsonb_build_object('description','Labor','quantity',1.5,'cents',12000,'sourceId',:'cost'))) as quote \gset
select throws_ok(format('select public.manage_repairs(%L,''issue'',%L,%L)',:'org',:'job',
  jsonb_set(:'quote','{lines,0,cents}','11000')),'P0001',null,'a copied charge cannot be forged');
select public.manage_repairs(:'org','issue',:'job',:'quote')->>'token' as token \gset
select is(public.manage_repairs(:'org','order',:'job')#>>'{approval,reason}','unsigned','pending is not signed');
set local role anon;
select ok(public.review_estimate(:'token')::text not like '%'||:'cost'||'%','no private charge ids in customer view');
select is(public.review_estimate(:'token','approved','Customer',true)->>'state','approved','customer signs');
set local role authenticated;
select is(public.manage_repairs(:'org','order',:'job')#>>'{approval,state}','matched','same saved charge matches');
select public.manage_repairs(:'org','issue',:'job',jsonb_set(:'quote','{revision}','1'))->>'token' as next_token \gset
set local role anon;
select is(public.review_estimate(:'next_token','declined','Customer',true)->>'state','declined','revision declined');
set local role authenticated;
select is(public.manage_repairs(:'org','order',:'job')#>>'{approval,revision}','1','decline preserves previous signed scope');
reset role;
select jsonb_build_object('customerId','101','realmId','999','subtotalCents',18000,'lines',jsonb_build_array(
  jsonb_build_object('id',:'cost','description','Labor','quantity',1.5,'cents',12000,'part',null))) as payload \gset
set local role service_role;
select is(public.paperwork_invoice('ticket_scope',:'org',:'job',:'owner',:'payload')->>'basis','estimate','direct review checks exact charges');
select throws_ok(format('select public.paperwork_invoice(''ticket_scope'',%L,%L,%L,%L)',:'org',:'job',:'owner',
  jsonb_set(:'payload','{subtotalCents}','19000')),'P0001',null,'additional implicit labor stops export');
select throws_ok(format('select public.paperwork_invoice(''ticket_scope'',%L,%L,%L,%L)',:'org',:'job',:'owner',
  jsonb_set(:'payload','{customerId}','"102"')),'P0001',null,'a different payer stops export');
reset role;
update public.work_order_costs set description=' Travel ' where id=:'cost';
select throws_ok(format('insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
  values(''qbo'',%L,%L,''legacy'',''test'')',:'org',:'job'),'P0001',
  'Review repair approval before invoicing. Check the signed scope and current charges.','direct claim blocked for equal-price swap');
set local role authenticated;
select public.manage_repairs(:'org','order',:'job')->'approval' as changed \gset
select is(:'changed'::jsonb->>'reason','lines','equal total still detects substitution');
select ok(not (:'changed'::jsonb ? 'snapshot'),'server comparison details stay private');
select jsonb_build_object('key',:'changed'::jsonb->>'key','evidence','Confirmed by phone at 1pm') as note \gset
select throws_ok(format('select public.manage_repairs(%L,''resolve_scope'',%L,%L)',:'org',:'job',
  jsonb_set(:'note','{evidence}','"   "')),'P0001',null,'no empty record');
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.manage_repairs(%L,''resolve_scope'',%L,%L)',:'org',:'job',:'note'),
  'P0001',null,'no clerk override');
set local request.jwt.claim.sub=:'owner';
select is(public.manage_repairs(:'org','resolve_scope',:'job',:'note')#>>'{approval,state}','resolved','review current proposal');
reset role;
update public.work_order_costs set quantity=3,unit_price_cents=6000 where id=:'cost';
set local role authenticated;
select is(public.manage_repairs(:'org','order',:'job')#>>'{approval,state}','review','same subtotal with different hours reopens the review');
select throws_ok(format('select public.manage_repairs(%L,''resolve_scope'',%L,%L)',:'org',:'job',:'note'),
  'P0001',null,'stale evidence rejected');
reset role;
update public.work_order_costs set description='Labor',quantity=1.5,unit_price_cents=12000 where id=:'cost';
update public.equipment set customer_id=:'customer' where id=:'machine';
select is(repair_desk.scope_status(:'org',:'job')->>'reason','payer','customer changed since approval');
update public.equipment set customer_id=null where id=:'machine';
select is(repair_desk.scope_status(:'org',:'job')->>'state','matched','original scope intact');
select is(repair_desk.scope_lines('[{"description":" Filter  kit ","quantity":1,"cents":300}]'),
          repair_desk.scope_lines('[{"description":"FILTER KIT","quantity":1,"cents":300}]'),'case and spacing do not matter');
select isnt(repair_desk.scope_lines('[{"description":"a","quantity":1,"cents":300},{"description":"a","quantity":1,"cents":300}]'),
            repair_desk.scope_lines('[{"description":"a","quantity":2,"cents":300}]'),'duplicate lines remain distinct');
update public.work_orders set status='completed',completed_date=current_date-4 where id=:'job';
select jsonb_build_object('settings',jsonb_build_object(
  'enabled',true,'reviewer','Office','laborCents',12000,'travelCents',6000,
  'grants',jsonb_build_array(jsonb_build_object('userId',:'clerk','teamIds',jsonb_build_array(:'team'),
    'issueStock',true,'invoice',true,'createEquipment',true)), 'units','[]'::jsonb)) as settings \gset
set local role authenticated;
select is(public.finished_paperwork(:'org','configure',:'settings')->>'reviewer','Office','shop configures invoice desk');
set local request.jwt.claim.sub=:'clerk';
select jsonb_build_object('id',:'ticket','revision',0,'paper',jsonb_build_object(
  'reference','WO-590','dueDate',current_date+30,'teamId',:'team','serviceDate',current_date-4,'invoiceDate',current_date,
  'equipmentId',:'machine','workOrderId',:'job','customer','Customer','disposition','invoice','holds','[]'::jsonb,
  'lines',jsonb_build_array(jsonb_build_object('id','a','description','Labor','kind','labor','quantity',120,'unit','min',
      'usage','none','priceCents',12000,'priceSource','shop')))) as doc \gset
select public.finished_paperwork(:'org','save',:'doc') as saved \gset
select is(:'saved'::jsonb#>>'{approval,reason}','lines','extra paper labor flagged for clerk');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":1}'')',:'org',:'ticket',:'clerk'),
  'P0001','Review repair approval before invoicing. Check the signed scope and current charges.','review blocked on paper discrepancy');
select throws_ok(format('select public.paperwork_invoice(''claim'',%L,%L,%L,''{"revision":1}'')',:'org',:'ticket',:'clerk'),
  'P0001','Review repair approval before invoicing. Check the signed scope and current charges.','claim rechecks paper discrepancy');
set local role authenticated;
select jsonb_build_object('id',:'ticket','revision',1,'key',:'saved'::jsonb#>>'{approval,key}','evidence','Additional labor confirmed by fax') as proof \gset
select throws_ok(format('select public.finished_paperwork(%L,''resolve_scope'',%L)',:'org',:'proof'),'P0001',null,'clerk cannot authorize');
set local request.jwt.claim.sub=:'owner';
select is(public.finished_paperwork(:'org','resolve_scope',:'proof')#>>'{approval,state}','resolved','owner can document a closed visit');
set local request.jwt.claim.sub=:'clerk';
select is(public.finished_paperwork(:'org','desk')#>>'{slips,0,approval,evidence}',null,'evidence text private to administrators');
select is(public.finished_paperwork(:'org','save',jsonb_set(jsonb_set(:'doc','{revision}','1'),'{paper,lines,0,quantity}','90'))
  #>>'{approval,state}','matched','90 minutes reconciles to 1.5 hours');
set local role service_role;
select is(public.paperwork_invoice('review',:'org',:'ticket',:'clerk','{"revision":2}')#>>'{slip,totalCents}','18000','existing labor reconciled');
select is(public.paperwork_invoice('claim',:'org',:'ticket',:'clerk','{"revision":2,"fingerprint":"one","payer":"Paying company",
  "customerId":"101","realmId":"999","environment":"sandbox","expected":{"subtotalCents":18000}}')->>'acquired','true','claim succeeds');
reset role;
select is((select count(*) from public.work_order_costs where work_order_id=:'job'),1::bigint,'no duplicate labor');
-- The same part label can refer to two different stock records.
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'second',:'org',:'machine','Stock check','New visit',:'owner','medium');
insert into public.work_order_costs(id,work_order_id,description,quantity,unit_price_cents,created_by,inventory_item_id,original_quantity)
values(:'third',:'second','Oil',1,2000,:'owner',:'item',1);
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.manage_repairs(:'org','issue',:'second',jsonb_build_object('revision',0,'scope','Oil',
  'lines',jsonb_build_array(jsonb_build_object('sourceId',:'third','quantity',1,'description','Oil','cents',2000))))
  ->>'token' as part_token \gset
set local role anon;
select is(public.review_estimate(:'part_token','approved','Buyer',true)->>'state','approved','signed stock line');
reset role;
select jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('description','Oil','quantity',1,'priceCents',2000,
  'kind','part','usage','prior','itemId',:'item'))) as parts \gset
select is(repair_desk.scope_status(:'org',:'second',:'parts')->>'state','matched','original stock part matches');
select is(repair_desk.scope_status(:'org',:'second',jsonb_set(:'parts','{lines,0,itemId}',to_jsonb(:'hidden'::text)))->>'reason',
  'source','equal-name and equal-price substitution still requires review');
update repair_desk.estimates set billing_context=null where work_order_id=:'second';
select is(repair_desk.scope_status(:'org',:'second')->>'reason','legacy','older signature without context requires verification');
select * from finish();
rollback;
