-- Exercise the public and service-only contracts in an isolated rollback.
-- The scheduler itself is never invoked. No network or credential is needed.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '56000000-0000-0000-0000-000000000001'
\set clerk '56000000-0000-0000-0000-000000000002'
\set org '56000000-aaaa-0000-0000-000000000001'
\set team '56000000-bbbb-0000-0000-000000000001'
\set hidden '56000000-bbbb-0000-0000-000000000002'
\set item '56000000-cccc-0000-0000-000000000001'
\set ticket '56000000-dddd-0000-0000-000000000001'
\set second '56000000-dddd-0000-0000-000000000002'
\set customer '56000000-eeee-0000-0000-000000000001'
\set machine '56000000-ffff-0000-0000-000000000001'

insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('56000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'approval-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,2) n;
insert into public.organizations(id,name) values (:'org','Approval testing');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member');
insert into public.customers(id,organization_id,name,quickbooks_customer_id,quickbooks_display_name)
  values(:'customer',:'org','Excavation LLC','101','Excavation HQ');
insert into public.teams(id,organization_id,name,customer_id)
  values(:'team',:'org','Excavation',:'customer'),(:'hidden',:'org','Concrete',null);
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
  values(:'machine',:'org',:'team','Unit 5','R','B','560045','Main',current_date-500);
insert into public.inventory_items(id,organization_id,name,location,quantity_on_hand)
  values(:'item',:'org','Filter','Bin 3',10);
select ok(public.save_quickbooks_pair(:'org','509',null,'dummy','dummy',now()+interval '1 hour',now()+interval '1 day',null),
  'test organization with a local credential fixture');
select ok(not has_function_privilege('authenticated','public.paperwork_monitor(text,jsonb)','execute'),'monitor not browser callable');
select ok(not has_function_privilege('service_role','public.invoke_quickbooks_invoice_status_sync()','execute'),'cron only');
select ok(not has_table_privilege('authenticated','repair_desk.sync_challenges','select'),'cannot read challenges');
insert into repair_desk.sync_challenges default values returning nonce as active \gset
insert into repair_desk.sync_challenges(expires_at) values(now()-interval '1 minute') returning nonce as expired \gset
set local role service_role;
select is(public.paperwork_monitor('consume',jsonb_build_object('nonce',:'expired')),'false'::jsonb,'expired challenge');
select is(public.paperwork_monitor('consume',jsonb_build_object('nonce',:'active')),'true'::jsonb,'valid challenge consumed');
select is(public.paperwork_monitor('consume',jsonb_build_object('nonce',:'active')),'false'::jsonb,'no replay');
select is(public.paperwork_monitor('consume','{"nonce":"bad"}'),'false'::jsonb,'invalid nonce shape denied');
select is(public.paperwork_invoice('readiness',:'org',:'team',:'owner','{}')->>'customerId','101','owner can verify payer before enabling');
select throws_ok(format('select public.paperwork_invoice(''readiness'',%L,%L,%L,''{}'')',:'org',:'team',:'clerk'),
  '42501',null,'ordinary member cannot access administrative preflight');
select jsonb_build_object('settings',jsonb_build_object('enabled',true,'reviewer','Bookkeeper','laborCents',12000,
  'grants',jsonb_build_array(jsonb_build_object('userId',:'clerk','teamIds',jsonb_build_array(:'team'),
    'issueStock',true,'invoice',true,'createEquipment',false)),
  'aliases',jsonb_build_array(jsonb_build_object('teamId',:'team','name','EX','evidence','Contract 42'),
    jsonb_build_object('teamId',:'hidden','name','Private alias','evidence','Other signed contract')),
  'units',jsonb_build_array(jsonb_build_object('itemId',:'item','unit','each','countUnit','each','factor',1,
     'priceCents',2000,'aliases',jsonb_build_array('Filter 5'))))) as setup \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.finished_paperwork(%L,''configure'',%L)',:'org',
  jsonb_set(:'setup','{settings,aliases,0,name}','"Concrete"')),'P0001',null,'cannot override another real customer');
select throws_ok(format('select public.finished_paperwork(%L,''configure'',%L)',:'org',
  jsonb_set(:'setup','{settings,aliases,0,evidence}','""')),'P0001',null,'owner must document the match');
select is(public.finished_paperwork(:'org','configure',:'setup')#>>'{aliases,0,name}','EX','owner approves reusable name');
set local request.jwt.claim.sub=:'clerk';
select public.finished_paperwork(:'org','desk') as initial \gset
select is(jsonb_array_length(:'initial'::jsonb#>'{settings,aliases}'),1,'only in-scope aliases');
select is(:'initial'::jsonb#>>'{settings,units,0,aliases,0}','Filter 5','part alias retained');
select ok(:'initial'::jsonb::text not like '%_destination%','private destination evidence not exposed');

select jsonb_build_object('reference','MON-56','customer',' ex ','teamId',:'team','equipmentId',:'machine',
  'serviceDate',current_date-10,'invoiceDate',current_date,'dueDate',current_date+30,'disposition','invoice',
  'source',jsonb_build_object('original','EX - unit 5'),'holds',jsonb_build_array('Customer or payer','Missing PO'),
  'holdDetails',jsonb_build_object('Missing PO','Purchasing needs to provide a number'),
  'approvedCents',10650,'ceilingCents',11000,'ceilingIncludesTax',true,'taxTreatment','taxable',
  'lines',jsonb_build_array(
    jsonb_build_object('id','a','description','Filter','kind','part','itemId',:'item','quantity',2,
      'stockQuantity',2,'unit','each','usage','stock','source','Bin 3','priceCents',2000,'priceSource','shop'),
    '{"id":"b","description":"Labor","kind":"labor","quantity":30,"unit":"min","usage":"none","priceCents":12000,"priceSource":"shop"}'::jsonb,
    '{"id":"c","description":"Supplies","kind":"supply","quantity":1,"unit":"fee","usage":"none","priceCents":200,
      "priceSource":"paper","base":"materials","percentBps":500,"evidence":"Contract section 2"}'::jsonb,
    '{"id":"d","description":"Service fee","kind":"fee","quantity":1,"unit":"fee","usage":"none","priceCents":950,
      "priceSource":"paper","base":"subtotal","percentBps":1000,"evidence":"Contract section 3"}'::jsonb,
    '{"id":"e","description":"Core credit","kind":"credit","quantity":1,"unit":"each","usage":"none","priceCents":500,
      "priceSource":"paper","evidence":"Signed return receipt"}'::jsonb)) as doc \gset
select is(public.finished_paperwork(:'org','save',jsonb_build_object('id',:'ticket','revision',0,'paper',:'doc'::jsonb))->>'state',
  'held','paper held');
select is(public.finished_paperwork(:'org','save',jsonb_build_object('id',:'second','revision',0,
  'paper',jsonb_set((:'doc'::jsonb-'teamId'-'equipmentId'),'{reference}','"MON-57"')))->>'state','held','unassigned paper held');
select jsonb_build_object('teamId',:'team','evidence','Confirmed against signed contract',
  'ids',jsonb_build_array(jsonb_build_object('id',:'ticket','revision',1),jsonb_build_object('id',:'second','revision',1))) as batch \gset
select throws_ok(format('select public.finished_paperwork(%L,''match'',%L)',:'org',
  jsonb_set(:'batch','{ids,1,revision}','9')),'P0001',null,'stale batch rejected');
select is(public.finished_paperwork(:'org','desk')#>>'{slips,1,revision}','1','no partial match');
select public.finished_paperwork(:'org','match',:'batch') as matched \gset
select is(:'matched'::jsonb#>>'{slips,0,paper,teamId}',:'team','assigned exact team');
select is(:'matched'::jsonb#>'{slips,1,paper,holds}','["Missing PO"]'::jsonb,'unrelated hold preserved');
select is(:'matched'::jsonb#>>'{slips,1,paper,source,original}','EX - unit 5','original source preserved');
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',jsonb_build_object(
  'id',:'ticket','revision',2,'paper',jsonb_set(:'doc','{source,original}','"rewritten"'))),'P0001',null,'source cannot be overwritten');

select jsonb_build_object('id',:'ticket','revision',2,'paper',(:'matched'::jsonb#>'{slips,1,paper}')||
  '{"holds":[],"po":"AB-33","reviewNote":"Verified purchase order"}'::jsonb) as resolved \gset
select is(public.finished_paperwork(:'org','save',jsonb_set(:'resolved','{paper,lines,0,needsReview}','true'))->>'revision','3','provisional line saved');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":3}'')',:'org',:'ticket',:'clerk'),
  'P0001','Confirm the suggested line for Filter.','unconfirmed suggestion blocks posting');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_set(jsonb_set(:'resolved','{revision}','3'),
  '{paper,lines,0,priorRequired}','true'))->>'revision','4','earlier stock flag');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":4}'')',:'org',:'ticket',:'clerk'),
  'P0001','Match the earlier stock issue. Do not withdraw the same material again.','requires prior withdrawal');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_set(jsonb_set(:'resolved','{revision}','4'),
  '{paper,lines,2,priceCents}','1'))->>'revision','5','fee draft');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":5}'')',:'org',:'ticket',:'clerk'),
  'P0001','The percentage fee does not match the confirmed base.','fractional fee validation');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_set(jsonb_set(:'resolved','{revision}','5'),
  '{paper,lines,4,priceCents}','4900'))->>'revision','6','credit draft');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":6}'')',:'org',:'ticket',:'clerk'),
  'P0001',null,'credit cannot exceed the part');
set local role authenticated;
select is(public.finished_paperwork(:'org','save',jsonb_set(:'resolved','{revision}','6'))->>'revision','7','final corrected draft');
set local role service_role;
select is(public.paperwork_invoice('review',:'org',:'ticket',:'clerk','{"revision":7}')#>>'{slip,totalCents}',
  '10650','30 minutes, parts, credit, independent fees');
select is(public.paperwork_invoice('issue',:'org',:'ticket',:'clerk',
  '{"revision":7,"reason":"Verify Shop Supplies in the catalog."}')#>>'{slip,failure}',
  'Verify Shop Supplies in the catalog.','exact reason persisted');
set local role authenticated;
select is(public.finished_paperwork(:'org','desk')#>>'{slips,0,failure}','Verify Shop Supplies in the catalog.',
  'clerk sees recovery instruction');
set local role service_role;
select ok(public.paperwork_invoice('ready',:'org',:'ticket',:'clerk','{"revision":7}')#>>'{slip,failure}' is null,
  'successful recheck clears failure');
select '{"revision":7,"fingerprint":"original","payer":"Excavation HQ","customerId":"101","realmId":"509",
  "environment":"sandbox","expected":{"subtotalCents":10650,"totalCents":10850}}'::jsonb as claim \gset
select throws_ok(format('select public.paperwork_invoice(''claim'',%L,%L,%L,%L)',:'org',:'ticket',:'clerk',
  jsonb_set(:'claim','{expected,totalCents}','null')),'P0001',null,'unknown tax cannot pass gross cap');
select throws_ok(format('select public.paperwork_invoice(''claim'',%L,%L,%L,%L)',:'org',:'ticket',:'clerk',
  jsonb_set(:'claim','{expected,totalCents}','11500')),'P0001',null,'gross cap enforced');
reset role;
update public.customers set quickbooks_customer_id='103' where id=:'customer';
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":7}'')',:'org',:'ticket',:'clerk'),
  'P0001','The connected payer or company changed. Check the new match and confirm it again.','payer cannot change silently');
reset role;
update public.customers set quickbooks_customer_id='101' where id=:'customer';
set local role service_role;
select public.paperwork_invoice('claim',:'org',:'ticket',:'clerk',:'claim') as claimed \gset
select :'claimed'::jsonb#>>'{slip,workOrderId}' as job \gset
select is(:'claimed'::jsonb->>'acquired','true','single claim acquired');
savepoint rejected_invoice;
select public.paperwork_invoice('rejected',:'org',:'ticket',:'clerk',
  '{"fingerprint":"original","reason":"Provider declined."}') as rejection \gset
reset role;
update public.customers set quickbooks_customer_id='103' where id=:'customer';
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.finished_paperwork(:'org','configure',jsonb_set(:'setup','{settings,aliases,0,evidence}',
  '"New link confirmed against contract 43"')) as reapproved \gset
set local request.jwt.claim.sub=:'clerk';
select :'rejection'::jsonb->'slip' as rejected \gset
select jsonb_build_object('id',:'ticket','revision',:'rejected'::jsonb->'revision','paper',
  jsonb_set(:'rejected'::jsonb->'paper','{matchEvidence}',to_jsonb(concat_ws(E'\n',
    nullif(:'rejected'::jsonb#>>'{paper,matchEvidence}',''),
    'QuickBooks payer reconfirmed · Excavation HQ · revision '||(:'rejected'::jsonb->>'revision'))))) as rebind \gset
select throws_ok(format('select public.finished_paperwork(%L,''save'',%L)',:'org',
  jsonb_set(:'rebind','{paper,notes}','"change to recorded visit"')),'P0001',null,'recorded visit edits remain blocked');
select public.finished_paperwork(:'org','save',:'rebind') as rebound \gset
select is(:'rebound'::jsonb->>'state','ready','payer reconfirmation does not reopen the completed visit');
select is(:'rebound'::jsonb->>'workOrderId',:'job','original job retained after rejection');
select is(:'rebound'::jsonb->'moves',:'rejected'::jsonb->'moves','stock unchanged on reconfirmation');
set local role service_role;
select is(public.paperwork_invoice('review',:'org',:'ticket',:'clerk',
  jsonb_build_object('revision',:'rebound'::jsonb->'revision'))->>'customerId','103','review accepts the newly approved payer');
rollback to rejected_invoice;

select is(public.paperwork_invoice('uncertain',:'org',:'ticket',:'clerk',
  '{"fingerprint":"original","reason":"Checking the original invoice."}')#>>'{slip,failure}',
  'Checking the original invoice.','ambiguity retained');
reset role;
select is((select quantity_on_hand from public.inventory_items where id=:'item'),8,'credit and fee do not move stock');
select is((select paper_source from public.inventory_transactions where work_order_id=:'job'),'Bin 3','original bin captured');
select is((select sum(total_price_cents) from public.work_order_costs where work_order_id=:'job'),10650::bigint,'net ledger reconciles');
select is((select count(*) from public.work_order_costs where work_order_id=:'job' and description like '%net of%'),1::bigint,
  'net legacy amount labelled');
update repair_desk.slips set updated_at=clock_timestamp()-interval '3 minutes' where id=:'ticket';
set local role service_role;
select ok(public.paperwork_monitor('organizations') ? :'org','enabled shop in monitor');
select ok(public.paperwork_monitor('due') @> jsonb_build_array(jsonb_build_object('id',:'ticket','org',:'org','actor',:'owner')),
  'due check uses active owner');
select ok(not (public.paperwork_monitor('due') @> jsonb_build_array(jsonb_build_object('id',:'ticket'))),'lease prevents duplicate checking');
select ok(public.paperwork_monitor('checked',jsonb_build_object('org',:'org','id',:'ticket','result','check',
  'detail','Provider read timed out.'))='true','check result recorded');
select is(public.paperwork_invoice('status',:'org',:'ticket',:'clerk','{}')#>>'{slip,failure}',
  'Provider read timed out.','safe next step without reposting');
select jsonb_build_object('fingerprint','original','lineIds','{"a":"1","b":"2","c":"3","d":"4","e":"5"}'::jsonb,
  'syncToken','1','lastUpdatedTime',now(),
  'receipt','{"id":"712","number":"Q712","environment":"sandbox","realmId":"509","taxCents":200,"totalCents":10850}'::jsonb) as proof \gset
select is(public.paperwork_invoice('finish',:'org',:'ticket',:'owner',:'proof')#>>'{slip,invoice,number}',
  'Q712','server recovery observes the original receipt');
reset role;
select invoice_last_synced_at as changed,invoice_last_checked_at as checked from public.work_orders where id=:'job' \gset
set local role service_role;
select is(public.reflect_invoice(:'org','509','712',:'job',
  jsonb_build_object('number','Q712','balance',10850,'status','draft','revision','1','modified',now())),0,
  'same revision is not a mirror change');
reset role;
select ok((select invoice_last_checked_at>:'checked'::timestamptz and invoice_last_synced_at=:'changed'::timestamptz
  from public.work_orders where id=:'job'),'verified unchanged read advances only the check clock');
set local role service_role;
select ok(public.paperwork_monitor('attempt',jsonb_build_object('org',:'org','issue','Could not confirm provider.'))='true',
  'operator sees failed attempt');
select ok(public.paperwork_monitor('success',jsonb_build_object('org',:'org','reads',0))='true','no-op run completed');
set local role authenticated;
select ok(public.finished_paperwork(:'org','desk')#>>'{sync,lastCheck}' is null,'empty poll does not claim a provider read');
set local role service_role;
select ok(public.paperwork_monitor('success',jsonb_build_object('org',:'org','reads',1))='true','provider read success');
set local role authenticated;
select ok(public.finished_paperwork(:'org','desk')#>>'{sync,lastCheck}' is not null,'shop can see last verified check');
select is(public.finished_paperwork(:'org','desk')#>>'{jobs,0,billed}','true','previously billed visit visible for matching');
select is(public.finished_paperwork(:'org','desk')#>>'{priorIssues,0,eligible}','false','posted issue unavailable for reuse');
select is(public.finished_paperwork(:'org','save',jsonb_build_object('id',:'second','revision',2,'paper',
  jsonb_set(:'resolved'::jsonb->'paper','{reference}','"MON-57"')))->>'revision','3','same machine and date attempt saved');
set local role service_role;
select throws_ok(format('select public.paperwork_invoice(''review'',%L,%L,%L,''{"revision":3}'')',:'org',:'second',:'clerk'),
  'P0001','A visit already exists for this machine and day. Match it or document a separate visit.','protect existing visit');
select * from finish();
rollback;
