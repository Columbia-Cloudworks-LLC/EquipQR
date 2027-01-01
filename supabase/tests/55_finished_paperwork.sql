-- A clerk without a managerial or QuickBooks admin role can post just the
-- pre-approved service. Exercise both database boundaries, inside a rollback.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '55000000-0000-0000-0000-000000000001'
\set clerk '55000000-0000-0000-0000-000000000002'
\set admin '55000000-0000-0000-0000-000000000003'
\set org '55000000-aaaa-0000-0000-000000000001'
\set other '55000000-aaaa-0000-0000-000000000002'
\set team '55000000-bbbb-0000-0000-000000000001'
\set hidden '55000000-bbbb-0000-0000-000000000002'
\set item '55000000-cccc-0000-0000-000000000001'
\set ticket '55000000-dddd-0000-0000-000000000001'
\set second '55000000-dddd-0000-0000-000000000002'
\set third '55000000-dddd-0000-0000-000000000003'
\set customer '55000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('55000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'paper-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'admin',:'org','admin');
insert into public.customers(id,organization_id,name,quickbooks_customer_id,quickbooks_display_name)
  values(:'customer',:'org','Customer','101','Paying company');
insert into public.teams(id,organization_id,name,customer_id) values (:'team',:'org','Team A',:'customer'),(:'hidden',:'org','Team B',null);
insert into public.inventory_items(id,organization_id,name,location,quantity_on_hand)
  values(:'item',:'org','Oil','Bin A',25);
select ok(public.save_quickbooks_pair(:'org','999',null,'test','test',now()+interval '1 hour',now()+interval '1 day',null),'test realm');
select ok(not has_function_privilege('anon','public.finished_paperwork(uuid,text,jsonb)','execute'),'no anonymous access');
select ok(not has_function_privilege('authenticated','public.paperwork_invoice(text,uuid,uuid,uuid,jsonb)','execute'),'no direct posting');
select ok(not has_table_privilege('authenticated','repair_desk.slips','update'),'no direct slip changes');
select jsonb_build_object('settings',jsonb_build_object(
  'enabled',true,'reviewer','Office','laborCents',12000,'travelCents',6000,
  'grants',jsonb_build_array(jsonb_build_object('userId',:'clerk','teamIds',jsonb_build_array(:'team'),
    'issueStock',true,'invoice',true,'createEquipment',true)),
  'units',jsonb_build_array(jsonb_build_object('itemId',:'item','unit','gal','countUnit','qt','factor',4,'priceCents',1600))
)) as settings \gset
set local role authenticated;
set local request.jwt.claim.sub=:'clerk';
select is(public.finished_paperwork(:'org','access'),'false'::jsonb,'inactive desk is hidden');
select throws_ok(format('select public.finished_paperwork(%L,''configure'',%L)',:'org',:'settings'),'42501',null,'cannot grant oneself access');
set local request.jwt.claim.sub=:'owner';
select ok((select success from public.update_member_quickbooks_permission(:'org',:'admin',true)),'admin grant fixed');
select is(public.finished_paperwork(:'org','configure',:'settings')->>'reviewer','Office','owner grants narrow access');
set local request.jwt.claim.sub=:'clerk';
select is(public.finished_paperwork(:'org','access'),'true'::jsonb,'approved member sees desk');
select is(public.finished_paperwork(:'other','access'),'false'::jsonb,'organization scope');
select public.finished_paperwork(:'org','desk') as desk \gset
select is(jsonb_array_length(:'desk'::jsonb->'teams'),1,'team scope');
select is(:'desk'::jsonb#>>'{teams,0,customerName}','Customer','local customer name');
select is(:'desk'::jsonb#>>'{teams,0,payer}','Paying company','payer alias is separate');
select is(:'desk'::jsonb#>'{settings,grants}','[]'::jsonb,'grant list is private');
select throws_ok(format('select public.finished_paperwork(%L,''configure'',%L)',:'org',:'settings'),'42501',null,'clerk cannot grant access');
select jsonb_build_object('id',:'ticket','revision',0,'paper',jsonb_build_object(
  'reference','WO-501','performerName','Lee','teamId',:'team','serviceDate',current_date-4,'invoiceDate',current_date,
  'dueDate',current_date+30,'customer','Customer','disposition','invoice','holds',jsonb_build_array('Customer or payer','Missing PO','Tax exemption','Signed document'),
  'meter',173,'approximate',true,'newEquipment',jsonb_build_object('name','Lift','serial','LIFT55',
      'manufacturer','Maker','location','Yard','model','Test'),
  'lines',jsonb_build_array(
    jsonb_build_object('id','a','description','Oil','kind','supply','itemId',:'item','quantity',1.5,
      'stockQuantity',6,'unit','gal','usage','stock','source','Bin A','priceCents',1600,'priceSource','shop'),
    jsonb_build_object('id','b','description','Service','kind','labor','quantity',25,'unit','min',
      'usage','none','priceCents',12000,'priceSource','shop'))
)) as doc \gset
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',
  jsonb_set(:'doc','{paper,teamId}',to_jsonb(:'hidden'::text))),'42501',null,'team scope on write');

select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',
  jsonb_set(:'doc','{paper,performerId}',to_jsonb(:'clerk'::text))),'P0001',null,'a reported name cannot double as an assignment');

-- Billing facts can wait on an otherwise verified issue. Physical and
-- duplicate holds still block it even when accompanied by a billing hold.
select is(public.finished_paperwork(:'org','save',jsonb_build_object(
    'id','55000000-aaaa-4400-b000-00000000000'||n,'revision',0,
    'paper',(:'doc'::jsonb->'paper')||jsonb_build_object(
      'reference','STOP-'||n,'holds',jsonb_build_array('Missing PO',reason))))->>'state','held',reason||' saved')
  from unnest(array['Equipment match','Service date','Parts or stock','Possible duplicate']) with ordinality h(reason,n);
select throws_ok(format('select public.finished_paperwork(%L,''issue'',%L)',:'org',
    jsonb_build_object('id','55000000-aaaa-4400-b000-00000000000'||n,'revision',1)),
    'P0001','Resolve the "'||reason||'" hold before recording stock.',reason||' blocks issue')
  from unnest(array['Equipment match','Service date','Parts or stock','Possible duplicate']) with ordinality h(reason,n);

-- Names copied from paper can identify the team, the local customer or
-- the mapped payer. A different name needs an explanation before export.
select is(public.finished_paperwork(:'org','save',jsonb_build_object(
    'id','55000000-aaaa-4500-b000-00000000000'||n,'revision',0,
    'paper',(:'doc'::jsonb->'paper')||jsonb_build_object(
      'reference','PAYER-'||n,'holds','[]'::jsonb,'customer',label))) ->>'state','draft',label||' saved')
  from unnest(array[' Team a ',' CUSTOMER ',' Paying Company ','Different customer']) with ordinality p(label,n);
set local role service_role;
select is(public.paperwork_invoice('review',:'org',('55000000-aaaa-4500-b000-00000000000'||n)::uuid,:'clerk',
    '{"revision":1}') ->>'customerId','101','verified name '||n) from generate_series(1,3) n;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":1}'')',
  :'org','55000000-aaaa-4500-b000-000000000004',:'clerk'),'P0001',
  'The customer on the paper does not match. Verify the team or request owner confirmation for this payer.',
  'unexplained customer mismatch');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_build_object(
    'id','55000000-aaaa-4500-b000-000000000004','revision',1,
    'paper',(:'doc'::jsonb->'paper')||jsonb_build_object('reference','PAYER-4','holds','[]'::jsonb,
      'customer','Different customer','reviewNote','Signed PO identifies the parent company as payer'))) ->>'revision','2',
    'recorded payer evidence');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":2}'')',
  :'org','55000000-aaaa-4500-b000-000000000004',:'clerk'),'P0001',null,'clerk note cannot approve a different payer');
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is(public.finished_paperwork(:'org','configure',jsonb_set(:'settings','{settings,confirmations}',
  '[{"reference":"PAYER-4","note":"Verified parent payer on signed PO"}]'))#>>'{confirmations,0,reference}',
  'PAYER-4','owner confirms this particular payer and ticket');
set local request.jwt.claim.sub=:'clerk';
set local role service_role;
select is(public.paperwork_invoice('review',:'org','55000000-aaaa-4500-b000-000000000004',:'clerk',
  '{"revision":2}') ->>'customerId','101','documented mismatch may proceed');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',:'doc')->>'state','held','durable hold');
select is(public.finished_paperwork(:'org','save',:'doc')->>'revision','1','safe duplicate save');
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',
  jsonb_set(:'doc','{id}',to_jsonb(:'second'::text))),'P0001',null,'duplicate reference cannot create another slip');
select jsonb_build_object('id',:'ticket','revision',1) as issue \gset
select public.finished_paperwork(:'org','issue',:'issue') as issued \gset
select is(:'issued'::jsonb#>>'{moves,0,after}','19','fractional gallons converted to integral quarts');
select is(public.finished_paperwork(:'org','issue',:'issue'),:'issued'::jsonb,'retry returns existing movement');
select :'issued'::jsonb->>'workOrderId' as job \gset
reset role;
select is((select count(*) from public.inventory_transactions where work_order_id=:'job'),1::bigint,'single stock transaction');
select ok((select status='completed' and completed_date::date=current_date-4 and assignee_id is null
  and equipment_working_hours_at_creation is null and not has_pm and not pm_required and quickbooks_sync_excluded
  from public.work_orders where id=:'job'),'actual date without invented tech, PM or meter');
select is((select count(*) from public.work_order_status_history where work_order_id=:'job'),1::bigint,'single factual history entry');
select ok((select metadata->>'reported_performer'='Lee' and changed_by=:'clerk'
  from public.work_order_status_history where work_order_id=:'job'),'paper performer is separate from the recording clerk');
select throws_ok(format('insert into public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint)
  values(''qbo'',%L,%L,''legacy'',''test'')',:'org',:'job'),'P0001',null,'legacy claim blocked');
select throws_ok(format('update public.work_orders set quickbooks_sync_excluded=false where id=%L',:'job'),'P0001',null,'cannot opt back in');
set local role authenticated;
select jsonb_set(jsonb_set(:'doc','{revision}','2'),'{paper,holds}','[]') as cleared \gset
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',:'cleared'),'P0001',null,'hold needs evidence');
select jsonb_set(:'cleared','{paper,reviewNote}','"Approved PO from customer"') as resolved \gset
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',
  jsonb_set(:'resolved','{paper,lines,0,stockQuantity}','7')),'P0001',null,'issued stock is immutable');
select is(public.finished_paperwork(:'org','save',:'resolved')->>'state','draft','resume after hold');
select throws_ok(format('select public.finished_paperwork(%L,''commit'',%L)',:'org',:'issue'),'P0001',null,'invoice cannot bypass review');
set local role service_role;
select public.paperwork_invoice('review',:'org',:'ticket',:'clerk','{"revision":3}') as review \gset
select is(:'review'::jsonb#>>'{slip,totalCents}','7400','25 minutes plus 1.5 gallons');
select is(:'review'::jsonb->>'customerId','101','external payer ID');
select '{"revision":3,"fingerprint":"one","payer":"Paying company","customerId":"101","realmId":"999",
  "environment":"sandbox","expected":{"subtotalCents":7400}}'::jsonb as claim \gset
select throws_ok(format('select public.paperwork_invoice(''claim'',%L,%L,%L,%L)',:'org',:'ticket',:'clerk',
  jsonb_set(:'claim','{realmId}','"123"')),'P0001',null,'wrong realm');
select is(public.paperwork_invoice('claim',:'org',:'ticket',:'clerk',:'claim')->>'acquired','true','first submit wins');
select is(public.paperwork_invoice('claim',:'org',:'ticket',:'clerk',:'claim')->>'acquired','false','no repeated claim');
select is(public.paperwork_invoice('uncertain',:'org',:'ticket',:'clerk','{"fingerprint":"one"}')#>>'{slip,state}','check','timeout stays locked');
select is(public.paperwork_invoice('claim',:'org',:'ticket',:'clerk',:'claim')->>'acquired','false','no blind retry');
select jsonb_build_object('fingerprint','one','lineIds','{"a":"1","b":"2"}'::jsonb,'syncToken','0','lastUpdatedTime',now(),
  'receipt','{"id":"700","number":"Q700","environment":"sandbox","realmId":"999","taxCents":700,"totalCents":8100}'::jsonb) as proof \gset
select throws_ok(format('select public.paperwork_invoice(''finish'',%L,%L,%L,%L)',:'org',:'ticket',:'clerk',
  jsonb_set(:'proof','{receipt,totalCents}','8000')),'P0001',null,'wrong receipt totals');
select is(public.paperwork_invoice('finish',:'org',:'ticket',:'clerk',:'proof')#>>'{slip,state}','posted','verified recovery');
select is(public.paperwork_invoice('finish',:'org',:'ticket',:'clerk',:'proof')#>>'{slip,invoice,number}','Q700','same receipt on replay');
reset role;
select is((select count(*) from public.quickbooks_export_logs where work_order_id=:'job'),1::bigint,'one posted receipt');
select is((select invoice_balance_cents from public.work_orders where id=:'job'),8100,'tax-inclusive mirror');
select is((select sum(total_price_cents) from public.work_order_costs where work_order_id=:'job'),7400::bigint,'legacy charge mirror');
select is((select quantity_on_hand from public.inventory_items where id=:'item'),19,'posting reuses issue');
select throws_ok(format('delete from public.work_order_costs where work_order_id=%L',:'job'),'P0001',null,'cannot restore stock by deleting a charge');

select equipment_id as machine from public.work_orders where id=:'job' \gset
select throws_ok(format('insert into public.inventory_transactions
  (inventory_item_id,organization_id,user_id,previous_quantity,new_quantity,change_amount,transaction_type,work_order_id)
  values(%L,%L,%L,19,18,-1,''work_order'',%L)',:'item',:'org',:'clerk',:'job'),
  'P0001',null,'no second issue on a completed paperwork job');

-- Invalid drafts must never break loading the rest of a team's queue.
set local role authenticated;
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',
  jsonb_set(:'doc','{paper,lines,0,description}','{}')),'P0001',null,'reject incompatible JSON');
select jsonb_build_object('id',:'second','revision',0,'paper',
  ((:'resolved'::jsonb->'paper')-'newEquipment')||jsonb_build_object('reference','WO-502','equipmentId',:'machine',
    'newVisitReason','A separate visit after the morning job')) as second_doc \gset
select is(public.finished_paperwork(:'org','save',
  jsonb_set(:'second_doc','{paper,lines,0,priceCents}','1'))->>'revision','1','incomplete draft is recoverable');
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',:'second_doc'),'P0001',null,'stale edit is refused');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":1}'')',:'org',:'second',:'clerk'),
  'P0001',null,'shop price cannot be replaced by client cents');
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":1}'')',:'org',:'second',:'admin'),
  '42501',null,'QuickBooks administration does not grant clerk rights');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_set(jsonb_set(:'second_doc','{revision}','1'),
  '{paper,approvedCents}','8000'))->>'revision','2','saved changed approval');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":2}'')',:'org',:'second',:'clerk'),
  'P0001',null,'refuse approval mismatch');
set local role authenticated;
select jsonb_set(jsonb_set(jsonb_set(:'second_doc','{revision}','2'),'{paper,lines,0,quantity}','5'),
  '{paper,lines,0,stockQuantity}','20') as short_doc \gset
select is(public.finished_paperwork(:'org','save',:'short_doc')->>'revision','3','short stock draft retained');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''claim'',%L,%L,%L,%L)',:'org',:'second',:'clerk',
  jsonb_set(:'claim','{expected,subtotalCents}','13000')),'P0001',null,'short stock blocks posting');
reset role;
select is((select count(*) from public.work_orders where organization_id=:'org'),1::bigint,'no job left behind');
select is((select quantity_on_hand from public.inventory_items where id=:'item'),19,'no partial stock change');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_set(:'second_doc','{revision}','3'))->>'revision','4','repaired');
set local role service_role;
select is(public.paperwork_invoice('claim',:'org',:'second',:'clerk',jsonb_set(:'claim','{revision}','4'))#>>'{slip,state}',
  'pending','atomic post without previous issue');
select public.paperwork_invoice('rejected',:'org',:'second',:'clerk','{"fingerprint":"one"}')->'slip' as retry \gset
select is(:'retry'::jsonb->>'state','ready','definitive rejection permits fresh review');
select is(public.paperwork_invoice('claim',:'org',:'second',:'clerk',jsonb_set(:'claim','{revision}',:'retry'::jsonb->'revision'))#>>'{slip,workOrderId}',
  :'retry'::jsonb->>'workOrderId','fresh claim reuses original service');
reset role;
select is((select quantity_on_hand from public.inventory_items where id=:'item'),13,'no repeat usage on retry');

-- A ticket already issued from the parts screen uses the existing movement.
insert into public.work_orders(organization_id,equipment_id,title,description,status,completed_date,created_by)
  values(:'org',:'machine','Existing repair','Details','completed',now()-interval '4 days',:'owner') returning id as old_job \gset
update public.inventory_items set quantity_on_hand=7 where id=:'item';
insert into public.inventory_transactions(inventory_item_id,organization_id,user_id,previous_quantity,new_quantity,
  change_amount,transaction_type,work_order_id) values(:'item',:'org',:'owner',13,7,-6,'work_order',:'old_job') returning id as prior \gset
select jsonb_build_object('id',:'third','revision',0,'paper',
  (:'second_doc'::jsonb->'paper')||jsonb_build_object('reference','WO-503','workOrderId',:'old_job','disposition','internal',
    'lines',jsonb_build_array((:'second_doc'::jsonb#>'{paper,lines,0}')||jsonb_build_object('usage','prior','priorId',:'prior')))) as third_doc \gset
set local role authenticated;
select is(public.finished_paperwork(:'org','save',:'third_doc')->>'revision','1','link existing completed job');
select jsonb_build_object('id',:'third','revision',1) as commit_third \gset
select is(public.finished_paperwork(:'org','commit',:'commit_third')->>'state','internal','nonbillable work');
select is(public.finished_paperwork(:'org','commit',:'commit_third')->>'workOrderId',:'old_job','idempotent existing job');
reset role;
select is((select quantity_on_hand from public.inventory_items where id=:'item'),7,'prior issue never rededucted');
select is((select count(*) from public.work_order_costs where work_order_id=:'old_job'),0::bigint,'no customer charges');

-- A correction is a second, attributable movement on a held paper, never
-- mutation of the original deduction or silent retry of an invoice.
\set fourth '55000000-dddd-0000-0000-000000000004'
set local role authenticated;
select throws_ok(format('select public.finished_paperwork(%L,''reverse'',%L)',:'org',
  jsonb_build_object('id',:'ticket','revision',7,'reason','Wrong item')),'P0001',null,'cannot undo an invoiced issue');
select jsonb_build_object('id',:'fourth','revision',0,'paper',
  (:'second_doc'::jsonb->'paper')||jsonb_build_object('reference','WO-504','holds','["Price"]'::jsonb)) as fourth_doc \gset
select is(public.finished_paperwork(:'org','save',:'fourth_doc')->>'state','held','new held issue');
select public.finished_paperwork(:'org','issue',jsonb_build_object('id',:'fourth','revision',1)) as before_reverse \gset
select is(:'before_reverse'::jsonb#>>'{moves,0,after}','1','six quarts issued');
select jsonb_build_object('id',:'fourth','revision',2,'reason','Quantity was copied incorrectly') as reverse_data \gset
select throws_ok(format('select public.finished_paperwork(%L,''reverse'',%L)',:'org',
  (:'reverse_data'::jsonb-'reason')),'P0001',null,'reason required');
select public.finished_paperwork(:'org','reverse',:'reverse_data') as corrected \gset
select is(:'corrected'::jsonb#>>'{corrections,0,moves,0,after}','7','compensating movement returned');
select is(:'corrected'::jsonb->'moves','[]'::jsonb,'old issue no longer active');
select is(public.finished_paperwork(:'org','reverse',:'reverse_data'),:'corrected'::jsonb,'replay cannot restore twice');
select jsonb_set(jsonb_set(jsonb_set(:'fourth_doc','{revision}','3'),'{paper,lines,0,quantity}','1'),
  '{paper,lines,0,stockQuantity}','4') as adjusted \gset
select is(public.finished_paperwork(:'org','save',:'adjusted')->>'revision','4','correct stock quantity');
select public.finished_paperwork(:'org','issue',jsonb_build_object('id',:'fourth','revision',4)) as fixed \gset
select is(:'fixed'::jsonb#>>'{moves,0,after}','3','reissue corrected count');
select is(:'fixed'::jsonb->>'workOrderId',:'before_reverse'::jsonb->>'workOrderId','same service retained');
select throws_ok(format('select public.finished_paperwork(%L,''reverse'',%L)',:'org',:'reverse_data'),
  'P0001',null,'old reversal request cannot undo a newer issue');
reset role;
select is((select count(*) from public.inventory_transactions
  where work_order_id=(:'fixed'::jsonb->>'workOrderId')::uuid),3::bigint,'issue, reversal and replacement kept');
delete from public.organization_members where user_id=:'clerk' and organization_id=:'org';
insert into public.organization_members(user_id,organization_id,role) values(:'clerk',:'org','member');
set local role authenticated;
select is(public.finished_paperwork(:'org','access'),'false'::jsonb,'rejoining does not restore revoked permissions');
select * from finish();
rollback;
