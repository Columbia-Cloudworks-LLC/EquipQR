-- Exercise the real RLS, approval journal, status history and invoice mirror.
-- Everything, including provider observations, rolls back without network I/O.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select ok((select 'security_invoker=true'=any(reloptions) from pg_class
  where oid='public.work_order_office_reviews'::regclass),'review uses caller work order visibility');
select ok((select relrowsecurity from pg_class where oid='repair_desk.office_review_events'::regclass)
  and not has_table_privilege('authenticated','repair_desk.office_review_events','SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('anon','public.work_order_office_reviews','SELECT')
  and not has_table_privilege('authenticated','public.work_order_office_reviews','INSERT,UPDATE,DELETE'),
  'the journal is private and only signed-in users can query the view');
select ok(not has_function_privilege('anon','public.record_work_order_office_review(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','repair_desk.record_work_order_office_review(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','repair_desk.office_review_context(uuid,uuid)','execute'),
  'anonymous clients cannot read or change reviews');

\set org '83000000-0000-0000-0000-000000000001'
\set solo '83000000-0000-0000-0000-000000000002'
\set team '83000000-0000-0000-0000-000000000003'
\set machine '83000000-0000-0000-0000-000000000004'
\set unteamed '83000000-0000-0000-0000-000000000005'
\set lift '83000000-0000-0000-0000-000000000006'
\set owner '83000000-0000-0000-0000-000000000011'
\set admin '83000000-0000-0000-0000-000000000012'
\set manager '83000000-0000-0000-0000-000000000013'
\set tech '83000000-0000-0000-0000-000000000014'
\set author '83000000-0000-0000-0000-000000000015'
\set inactive '83000000-0000-0000-0000-000000000016'
\set other '83000000-0000-0000-0000-000000000017'
\set plain '83000000-0000-0000-0000-000000000021'
\set pm '83000000-0000-0000-0000-000000000022'
\set delivered '83000000-0000-0000-0000-000000000023'
\set optin '83000000-0000-0000-0000-000000000024'
\set reserved '83000000-0000-0000-0000-000000000025'
\set posted '83000000-0000-0000-0000-000000000026'
\set solo_job '83000000-0000-0000-0000-000000000027'
\set excluded '83000000-0000-0000-0000-000000000028'
\set paper '83000000-0000-0000-0000-000000000031'
\set slip '83000000-0000-0000-0000-000000000032'

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select ('83000000-0000-0000-0000-0000000000'||n)::uuid,
  'review-'||n||'@example.test','authenticated','authenticated',jsonb_build_object('name','Reviewer '||n)
from generate_series(11,17) n;
update public.profiles set name='Office owner' where id=:'owner';
update public.profiles set name='Office admin' where id=:'admin';
insert into public.organizations(id,name) values (:'org','Review shop'),(:'solo','Solo shop');
insert into public.organization_members(organization_id,user_id,role,status) values
  (:'org',:'owner','owner','active'),(:'org',:'admin','admin','active'),(:'org',:'manager','member','active'),
  (:'org',:'tech','member','active'),(:'org',:'author','member','active'),(:'org',:'inactive','admin','inactive'),
  (:'solo',:'other','owner','active');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Shop');
insert into public.team_members(team_id,user_id,role) values
  (:'team',:'manager','manager'),(:'team',:'tech','technician'),(:'team',:'author','requestor');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'machine',:'org',:'team','Loader $150','Test','450','Review-01','Yard',current_date),
  (:'unteamed',:'org',null,'Truck','Test','450','Review-02','Yard',current_date),
  (:'lift',:'solo',null,'Lift','Test','450','Review-03','Yard',current_date);

insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,created_date,completed_date)
values
  (:'plain',:'org',:'machine',:'author','Repair $450','Private','completed',now()-interval '12 days',null),
  (:'pm',:'org',:'machine',:'author','[PM request] Service','Private','completed',now()-interval '10 days',null),
  (:'delivered',:'org',:'unteamed',:'owner','Paid job','Private','completed',now()-interval '8 days',now()-interval '5 days'),
  (:'reserved',:'org',:'machine',:'owner','Reserved','Private','completed',now()-interval '7 days',now()-interval '4 days'),
  (:'solo_job',:'solo',:'lift',:'other','Solo','Private','completed',now()-interval '4 days',now()-interval '1 day'),
  (:'excluded',:'org',:'machine',:'owner','Historical Only','Private','completed',now()-interval '5 days',now()-interval '3 days');
-- An ordinary job can also be marked Historical Only / Do Not Sync (already billed).
update public.work_orders set quickbooks_sync_excluded=true where id=:'excluded';
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status)
values (:'org',:'machine',:'owner','Open','Private','in_progress'),(:'org',:'machine',:'owner','Stopped','Private','cancelled');
insert into public.work_order_status_history(work_order_id,old_status,new_status,changed_by,changed_at)
values (:'pm','in_progress','completed',:'tech',now()-interval '6 days');
insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,completed_date,
  is_historical,created_by_admin,has_pm)
values (:'optin',:'org',:'machine',:'owner','Log Completed','Private','completed',now()-interval '4 days',true,:'owner',true),
  (:'posted',:'org',:'machine',:'owner','Paper repair','Private','completed',now()-interval '3 days',true,:'owner',false);
update public.work_orders set quickbooks_invoice_id=case when id=:'posted' then '712' else '711' end,
  quickbooks_invoice_environment='sandbox',quickbooks_realm_id='701',invoice_last_synced_at=now(),
  invoice_status=case when id=:'posted' then 'draft' else 'paid' end
where id in (:'posted',:'delivered');
insert into repair_desk.slips(id,organization_id,team_id,created_by,reserved_job,job_id,paper,state,receipt) values
  (:'paper',:'org',:'team',:'owner',:'reserved',null,'{"reference":"R83"}','draft',null),
  (:'slip',:'org',:'team',:'owner',:'posted',:'posted','{"reference":"P83"}','posted',
    '{"id":"712","realmId":"701","environment":"sandbox","totalCents":40000}');

set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is((select count(*) from public.work_order_office_reviews where id in (:'optin',:'excluded')),0::bigint,
  'default historical and explicitly excluded non-paper work stay out');
update public.work_orders set quickbooks_sync_excluded=false where id=:'optin';
select is((select array_agg(id order by completed_at,id) from public.work_order_office_reviews where needs_attention),
  array[:'plain',:'pm',:'delivered',:'optin',:'reserved',:'posted']::uuid[],
  'all ordinary completions, opted-in history and unresolved papers appear once, oldest first with stable ties');
select ok((select needs_review_count=6 and needs_delivery_count=5 from public.work_order_office_reviews
  order by completed_at,id limit 1 offset 4),'independent totals survive pagination, including delivered but unreviewed work');
select ok((select needs_review and needs_delivery and completion_estimated and not invoice_linked
  and completed_at=now()-interval '12 days' and title not like '%450%' and equipment_name not like '%150%'
  from public.work_order_office_reviews where id=:'plain'),
  'a preexisting completion without date, charge or QuickBooks uses estimated creation and safe labels');
select ok((select has_pm and not completion_estimated and completed_at=now()-interval '6 days'
  from public.work_order_office_reviews where id=:'pm'),'a PM missing its completion date uses actual history');
select ok((select has_pm from public.work_order_office_reviews where id=:'optin'),'a billable checklist PM is identifiable');
select ok((select delivery_confirmed and not needs_delivery and needs_review and needs_attention
  from public.work_order_office_reviews where id=:'delivered'),'payment never replaces office review on unteamed jobs');
select ok((select paperwork_id=:'slip' and paperwork_state='posted' and invoice_status='draft' and needs_delivery
  and not (to_jsonb(r) ?| array['total_cents','invoice_balance_cents','invoice_sync_error','description','receipt','paper'])
  from public.work_order_office_reviews r where id=:'posted'),'posted paperwork creates a draft, never assumed delivery');
select review_key as original from public.work_order_office_reviews where id=:'plain' \gset
select review_key as paid_key from public.work_order_office_reviews where id=:'delivered' \gset
select review_key as paper_key from public.work_order_office_reviews where id=:'reserved' \gset
select review_key as posted_key from public.work_order_office_reviews where id=:'posted' \gset
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''reviewed'')',:'org',:'plain',:'paid_key'),
  '40001',null,'a key for another order is rejected');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''no_invoice'',%L)',:'org',:'plain',:'original',E' \t\n'),
  '22023',null,'no-customer-invoice requires a non-blank reason');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''sent_elsewhere'')',:'org',:'plain',:'original'),
  '22023',null,'manual delivery requires a reference');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''sent_elsewhere'',%L)',:'org',:'plain',:'original',repeat('x',301)),
  '22023',null,'references are bounded');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''no_invoice'',''Wrong'')',:'org',:'delivered',:'paid_key'),
  '22023',null,'confirmed delivery cannot be replaced with a conflicting office decision');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''sent_elsewhere'',''Ref'')',:'org',:'reserved',:'paper_key'),
  '22023',null,'pending paperwork must be finished on its own desk');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''no_invoice'',''Wrong'')',:'org',:'posted',:'posted_key'),
  '22023',null,'a posted invoice cannot be waived from the office queue');

set local request.jwt.claim.sub=:'manager';
select is((select count(*) from public.work_order_office_reviews),0::bigint,'team managers cannot read private decisions');
select is((select count(*) from repair_desk.office_review_context(:'org',:'plain')),0::bigint,'the private read also checks membership');
select throws_ok(format('select repair_desk.record_work_order_office_review(%L,%L,%L,''reviewed'')',:'org',:'plain',:'original'),
  '42501',null,'the underlying writer also denies a team manager');
set local request.jwt.claim.sub=:'tech';
select is((select count(*) from public.work_order_office_reviews),0::bigint,'technicians have no office queue');
set local request.jwt.claim.sub=:'author';
select is((select count(*) from public.work_order_office_reviews),0::bigint,'creating a request gives no office permissions');
set local request.jwt.claim.sub=:'inactive';
select is((select count(*) from public.work_order_office_reviews),0::bigint,'inactive admins see no reviews');
set local request.jwt.claim.sub=:'other';
select ok((select id=:'solo_job' and needs_review_count=1 and needs_delivery_count=1 from public.work_order_office_reviews),
  'a sole owner can review their own shop only, with no team or connection');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''reviewed'')',:'org',:'plain',:'original'),
  '42501',null,'another shop cannot change a known job');
reset role;
select count(*) as alerts from public.notifications where organization_id=:'org' \gset
select jsonb_agg(to_jsonb(w) order by id) as originals from public.work_orders w where organization_id=:'org' \gset
set local role authenticated;
set local request.jwt.claim.sub=:'admin';
select ok(public.record_work_order_office_review(:'org',:'plain',:'original','reviewed'),'an admin marks a review');
select ok((select not needs_review and needs_delivery and needs_attention and reviewed_by_name='Office admin'
  and reviewed_at is not null and needs_review_count=5 and needs_delivery_count=5
  from public.work_order_office_reviews where id=:'plain'),'review alone remains visible until delivery is addressed');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''no_invoice'',''Old'')',:'org',:'plain',:'original'),
  '40001',null,'a stale tab cannot overwrite another reviewer');
select review_key as fresh from public.work_order_office_reviews where id=:'plain' \gset
select ok(public.record_work_order_office_review(:'org',:'plain',:'fresh','no_invoice',' Warranty '),'record a reason');
select ok((select not needs_attention and reviewed_by_name='Office admin' and decision_note='Warranty'
  and decision_by_name='Office owner' and decision_at is not null from public.work_order_office_reviews where id=:'plain'),
  'resolved details keep separate reviewer and decision actor, time and trimmed reason');
select review_key as fresh from public.work_order_office_reviews where id=:'plain' \gset
select ok(public.record_work_order_office_review(:'org',:'plain',:'fresh','sent_elsewhere','Paper 45'),'correct a mistaken reason');
select review_key as fresh from public.work_order_office_reviews where id=:'plain' \gset
select ok(not public.record_work_order_office_review(:'org',:'plain',:'fresh','sent_elsewhere','Paper 45'),'same decision is idempotent');
select ok(public.record_work_order_office_review(:'org',:'plain',:'fresh','clear_decision'),'undo only the outcome');
select ok((select not needs_review and needs_delivery and decision_note is null and needs_attention
  from public.work_order_office_reviews where id=:'plain'),'clearing an outcome keeps the independent review');
select review_key as fresh from public.work_order_office_reviews where id=:'plain' \gset
select ok(public.record_work_order_office_review(:'org',:'plain',:'fresh','reopen_review'),'return to an unreviewed state');
select ok((select needs_review and needs_delivery and reviewed_at is null from public.work_order_office_reviews where id=:'plain'),
  'a correction returns both steps to the queue');
select ok(public.record_work_order_office_review(:'org',:'posted',:'posted_key','sent_elsewhere','Mailed copy 712'),
  'office can confirm manual delivery of the existing posted invoice');
select ok((select decision='sent_elsewhere' and not needs_attention and not delivery_confirmed and invoice_status='draft'
  from public.work_order_office_reviews where id=:'posted'),'manual delivery includes review without faking QB delivery');
select ok(public.record_work_order_office_review(:'org',:'delivered',:'paid_key','reviewed'),'review an already delivered job');
select ok((select not needs_attention from public.work_order_office_reviews where id=:'delivered'),
  'confirmed delivery and office review together resolve a job');
reset role;
select is((select jsonb_agg(to_jsonb(w) order by id) from public.work_orders w where organization_id=:'org'),:'originals'::jsonb,
  'office decisions never change work orders or QuickBooks mirrors');
select ok((select count(*)=:'alerts'::bigint from public.notifications where organization_id=:'org')
  and not exists(select from public.work_order_costs where work_order_id in (:'plain',:'posted',:'delivered'))
  and not exists(select from public.quickbooks_export_logs where organization_id=:'org')
  and (select revision=1 from repair_desk.slips where id=:'slip'),'no alerts, costs, exports or paperwork writes');
select is((select count(*) from repair_desk.office_review_events where work_order_id=:'plain'),5::bigint,
  'corrections retain the prior private evidence');

-- Only current, linked and successfully synchronized evidence counts.
-- An old paid or sent timestamp never promotes an unknown, draft or void.
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,completed_date,
  quickbooks_invoice_id,quickbooks_realm_id,invoice_status,invoice_sent_at,invoice_last_synced_at,invoice_sync_error)
select :'org',:'machine',:'owner',d.label,'Private','completed',now()-interval '1 day',
  case when d.label<>'Unlinked' then d.label end,case when d.label<>'No company' then '701' end,d.state,
  case when d.label='Old proof' then now()-interval '3 days' when d.sent then now()-interval '2 hours' end,
  case when d.label='Stale' then now()-interval '3 days' when d.label<>'Unsynced' then now() end,
  case when d.label='Failed' then 'Private error' end
from (values ('Sent','sent',true),('Viewed','viewed',false),('Paid','paid',false),
  ('Partial sent','partially_paid',true),('Partial','partially_paid',false),('Overdue sent','overdue',true),
  ('Overdue','overdue',false),('Unknown',null,true),('Draft','draft',true),('Void','voided',true),
  ('Unlinked','paid',false),('Unsynced','paid',false),('Failed','sent',true),('No company','paid',false),
  ('Old proof','overdue',true),('Stale','viewed',false)) d(label,state,sent);
set local role authenticated;
select is((select array_agg(title order by title) from public.work_order_office_reviews
  where delivery_confirmed and id<>:'delivered'),array['Overdue sent','Paid','Partial sent','Sent','Viewed'],
  'only current sent, viewed, paid and partial/overdue with current sent evidence qualify');
select ok((select invoice_sync_failed and needs_delivery and to_jsonb(r)::text not like '%Private error%'
  from public.work_order_office_reviews r where title='Failed'),'failed sync exposes a flag without raw error text');
select review_key as paid_review from public.work_order_office_reviews where id=:'delivered' \gset
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',:'delivered','{"deleted":true}'),1,'simulate provider deletion');
select is(public.reflect_invoice(:'org','701','712',:'posted',
  '{"status":"voided","environment":"sandbox","revision":2,"balance":0}'),1,'simulate provider void');
set local role authenticated;
select ok((select not invoice_linked and not needs_review and needs_delivery and needs_attention
  from public.work_order_office_reviews where id=:'delivered'),'deleting an invoice reopens delivery even after office review');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''reopen_review'')',:'org',:'delivered',:'paid_review'),
  '40001',null,'a removed invoice invalidates a stale action');
select ok((select invoice_status='voided' and decision is null and needs_delivery and needs_attention
  from public.work_order_office_reviews where id=:'posted'),'voiding a posted invoice invalidates its prior manual confirmation');
select review_key as void_key from public.work_order_office_reviews where id=:'posted' \gset
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''sent_elsewhere'',''Void'')',:'org',:'posted',:'void_key'),
  '22023',null,'an unusable posted invoice cannot be recorded as delivered');

select review_key as old_key from public.work_order_office_reviews where id=:'plain' \gset
select ok(public.record_work_order_office_review(:'org',:'plain',:'old_key','no_invoice','Internal'),'resolve before rework');
select review_key as old_key from public.work_order_office_reviews where id=:'plain' \gset
update public.work_orders set status='accepted',completed_date=null where id=:'plain';
select is((select count(*) from public.work_order_office_reviews where id=:'plain'),0::bigint,
  'a reopened order leaves completed review');
update public.work_orders set status='completed',completed_date=now() where id=:'plain';
select ok((select needs_review and needs_delivery and decision is null and review_key<>:'old_key'
  from public.work_order_office_reviews where id=:'plain'),'recompletion cannot reuse an older review or manual outcome');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''reviewed'')',:'org',:'plain',:'old_key'),
  '40001',null,'the old completion cannot be acted on after recompletion');

-- A slip takes over sync as soon as it records the job. Pending paper is
-- visible in the office but only Finished Paperwork can resolve its charges.
reset role;
update public.work_orders set quickbooks_sync_excluded=true where id=:'reserved';
update repair_desk.slips set state='pending',job_id=reserved_job where id=:'paper';
set local role authenticated;
select ok((select paperwork_state='pending' and needs_attention from public.work_order_office_reviews where id=:'reserved'),
  'reserved jobs stay visible even when the paper workflow excludes ordinary export');
select throws_ok(format('select public.record_work_order_office_review(%L,%L,%L,''reviewed'')',:'org',:'reserved',:'paper_key'),
  '40001',null,'a changed paper invalidates the previous edit');
select review_key as pending_key from public.work_order_office_reviews where id=:'reserved' \gset
select ok(public.record_work_order_office_review(:'org',:'reserved',:'pending_key','reviewed'),
  'the office can still mark an independent review of pending paper');
select ok((select needs_attention and needs_delivery and not needs_review from public.work_order_office_reviews where id=:'reserved'),
  'reserving paperwork or reviewing it never proves delivery');
reset role;
update repair_desk.slips set state='internal' where id=:'paper';
update repair_desk.slips set state='billed' where id=:'slip';
set local role authenticated;
select is((select count(*) from public.work_order_office_reviews where id in (:'reserved',:'posted')),0::bigint,
  'paper marked internal or already billed remains on its dedicated desk');
select * from finish();
rollback;
