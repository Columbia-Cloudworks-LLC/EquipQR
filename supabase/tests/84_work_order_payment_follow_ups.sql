-- Local synthetic invoices and office actions only. Even provider observations
-- use the normal mirror RPC against rollback-only records.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select ok((select 'security_invoker=true'=any(reloptions) from pg_class
  where oid='public.work_order_payment_follow_ups'::regclass)
  and not has_table_privilege('anon','public.work_order_payment_follow_ups','SELECT')
  and not has_table_privilege('authenticated','public.work_order_payment_follow_ups','INSERT,UPDATE,DELETE'),
  'the queue is an authenticated read-only invoker view');
select ok((select relrowsecurity from pg_class where oid='repair_desk.payment_follow_up_events'::regclass)
  and not has_table_privilege('authenticated','repair_desk.payment_follow_up_events','SELECT,INSERT,UPDATE,DELETE')
  and not has_function_privilege('anon','repair_desk.payment_follow_up_context(uuid,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.record_work_order_payment_follow_up(uuid,uuid,text,text,text,timestamptz)','EXECUTE'),
  'no direct journal access or anonymous actions');

\set org '84000000-0000-0000-0000-000000000001'
\set solo '84000000-0000-0000-0000-000000000002'
\set team '84000000-0000-0000-0000-000000000003'
\set machine '84000000-0000-0000-0000-000000000004'
\set unteamed '84000000-0000-0000-0000-000000000005'
\set lift '84000000-0000-0000-0000-000000000006'
\set owner '84000000-0000-0000-0000-000000000011'
\set admin '84000000-0000-0000-0000-000000000012'
\set manager '84000000-0000-0000-0000-000000000013'
\set tech '84000000-0000-0000-0000-000000000014'
\set author '84000000-0000-0000-0000-000000000015'
\set inactive '84000000-0000-0000-0000-000000000016'
\set other '84000000-0000-0000-0000-000000000017'

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select ('84000000-0000-0000-0000-0000000000'||n)::uuid,
  'payments-'||n||'@example.test','authenticated','authenticated',jsonb_build_object('name','Reviewer '||n)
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
values (:'machine',:'org',:'team','Loader $150','Test','450','Pay-01','Yard',current_date),
  (:'unteamed',:'org',null,'Truck','Test','450','Pay-02','Yard',current_date),
  (:'lift',:'solo',null,'Lift','Test','450','Pay-03','Yard',current_date);


\set manual '84000000-0000-0000-0000-000000000021'
\set waived '84000000-0000-0000-0000-000000000022'
\set posted '84000000-0000-0000-0000-000000000023'
\set slip '84000000-0000-0000-0000-000000000024'
\set replaced '84000000-0000-0000-0000-000000000025'
insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,created_date,completed_date)
values (:'manual',:'org',:'unteamed',:'owner','[PM request] Repair $500','Private','completed',now()-interval '3 days',null),
  (:'waived',:'org',:'machine',:'owner','Warranty','Private','completed',now()-interval '3 days',now()-interval '1 day'),
  (:'posted',:'org',:'machine',:'owner','Finished paperwork','Private','completed',now()-interval '3 days',now()-interval '1 day'),
  (:'replaced',:'org',:'machine',:'owner','Replaced','Private','completed',now()-interval '3 days',now()-interval '1 day');
update public.work_orders set quickbooks_realm_id='701',quickbooks_invoice_environment='sandbox',
  quickbooks_invoice_id=case when id=:'posted' then '742' else '743' end,invoice_last_synced_at=now(),
  invoice_status='draft',invoice_balance_cents=700,quickbooks_sync_excluded=(id=:'posted')
where id in (:'posted',:'replaced');
insert into repair_desk.slips(id,organization_id,team_id,created_by,reserved_job,job_id,paper,state,receipt)
values (:'slip',:'org',:'team',:'owner',:'posted',:'posted','{"reference":"P84"}','posted',
  '{"id":"742","realmId":"701","environment":"sandbox","totalCents":700}');

-- Omit all provider connections. Evidence can predate this feature.
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,completed_date,due_date,
  quickbooks_realm_id,quickbooks_invoice_id,invoice_status,invoice_balance_cents,invoice_due_date,
  invoice_sent_at,invoice_last_synced_at,invoice_last_checked_at,invoice_sync_error)
select :'org',:'machine',:'author',d.label,'Private','completed',now()-interval '15 days',now()-interval '8 days',
  '701',d.label,d.state,d.balance,(now() at time zone 'UTC')::date+d.days,
  case when d.sent then now()-interval '10 days' end,now()-interval '7 days',
  case when d.label='Stale' then now()-interval '24 hours 1 second' else now() end,
  case when d.label='Failure' then 'Secret provider error' end
from (values ('Sent','sent',500,true,4),('Viewed','viewed',500,false,null),('Partial','partially_paid',75,true,0),
  ('Overdue','overdue',50,true,-4),('Draft','draft',600,true,-5),('Void','voided',0,true,-2),
  ('Unknown',null,50,true,-2),('No send','overdue',500,false,-2),('No proof','partially_paid',20,false,0),
  ('Failure','paid',0,true,null),('Stale','sent',500,true,7),('Missing','viewed',null,true,null),
  ('Zero','sent',0,true,null),('Mismatch','paid',20,true,null),('Paid','paid',0,true,null)) d(label,state,balance,sent,days);
update public.work_orders set quickbooks_sync_excluded=true where organization_id=:'org' and title='Viewed';
update public.work_orders set invoice_last_checked_at=invoice_last_synced_at where organization_id=:'org' and title='Paid';
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,quickbooks_realm_id,
  quickbooks_invoice_id,invoice_status,invoice_balance_cents,invoice_last_synced_at)
values (:'solo',:'lift',:'other','Solo','Private','completed','702','899','sent',150,now());

set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is((select array_agg(title order by title) from public.work_order_payment_follow_ups where needs_attention),
  array['Failure','Mismatch','Missing','Overdue','Partial','Sent','Stale','Viewed','Zero'],
  'delivery evidence is required, even for partial and overdue balances or drafts with old timestamps');
select ok((select check_count=8 and overdue_count=1 and verify_count=5
  from public.work_order_payment_follow_ups where needs_attention order by sort_at,id,follow_up_id limit 1 offset 7),
  'pagination retains shop-wide counts for due checks, overdue invoices and uncertain evidence');
select ok((select not needs_check and not overdue and not verify_first
  and sort_at=invoice_due_date::timestamp at time zone 'UTC' from public.work_order_payment_follow_ups where title='Sent'),
  'a current future invoice date sets the initial check at midnight UTC despite a past work deadline');
select ok((select needs_check and not due_today and not overdue and delivery_estimated and invoice_due_date is null
  from public.work_order_payment_follow_ups where title='Viewed'),'excluded work with actual delivery and no due date is due now');
select ok((select due_today and needs_check and not overdue and not can_settle
  from public.work_order_payment_follow_ups where title='Partial'),'a partial payment is still due today');
select ok((select overdue and not due_today and needs_check from public.work_order_payment_follow_ups where title='Overdue'),
  'overdue uses the invoice date');
select ok((select payment_confirmed and not needs_attention and not can_settle
  from public.work_order_payment_follow_ups where title='Paid'),'an uncontradicted final paid and zero read remains terminal');
select ok((select bool_and(verify_first and needs_check and not can_settle and not payment_confirmed)
  from public.work_order_payment_follow_ups where title in ('Failure','Stale','Missing','Mismatch')),
  'failed, stale, unknown or contradictory balances require checking before contact and cannot be dismissed');
select ok((select invoice_sync_failed and to_jsonb(r)::text not like '%Secret provider error%'
  and not (to_jsonb(r) ?| array['description','invoice_sync_error','receipt','paper'])
  from public.work_order_payment_follow_ups r where title='Failure'),'an error flag never exposes provider text or paperwork');
select ok((select verify_first and can_settle and needs_attention from public.work_order_payment_follow_ups where title='Zero'),
  'zero without paid requires explicit settlement verification');
select id as due_id,payment_key as due_key from public.work_order_payment_follow_ups where title='Overdue' \gset
select id as zero_id,payment_key as zero_key from public.work_order_payment_follow_ups where title='Zero' \gset
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''settle'',''Wrong'')',:'org',:'due_id',:'due_key'),
  '22023',null,'positive linked balances cannot be manually dismissed');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''clear_check'')',:'org',:'zero_id',:'due_key'),
  '40001',null,'a different job cannot use another invoice key');

set local request.jwt.claim.sub=:'manager';
select is((select count(*) from public.work_order_payment_follow_ups),0::bigint,'team managers have no office payment queue');
select is((select count(*) from repair_desk.payment_follow_up_context(:'org',null)),0::bigint,'the private helper also checks role');
select throws_ok(format('select repair_desk.record_work_order_payment_follow_up(%L,%L,%L,''clear_check'')',:'org',:'due_id',:'due_key'),
  '42501',null,'the underlying writer is independently restricted');
set local request.jwt.claim.sub=:'tech';
select is((select count(*) from public.work_order_payment_follow_ups),0::bigint,'technicians cannot read the queue');
set local request.jwt.claim.sub=:'author';
select is((select count(*) from public.work_order_payment_follow_ups),0::bigint,'the request author sees no payment evidence');
set local request.jwt.claim.sub=:'inactive';
select is((select count(*) from public.work_order_payment_follow_ups),0::bigint,'inactive admins lose access');
set local request.jwt.claim.sub=:'other';
select ok((select organization_id=:'solo' and check_count=1 and title='Solo' from public.work_order_payment_follow_ups),
  'a sole shop owner sees only their own unteamed work');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''clear_check'')',:'org',:'due_id',:'due_key'),
  '42501',null,'knowing the key does not give another shop access');

-- Capture independent paper handoffs and the already linked copy of a draft.
set local request.jwt.claim.sub=:'owner';
select review_key as manual_key from public.work_order_office_reviews where id=:'manual' \gset
select review_key as waived_key from public.work_order_office_reviews where id=:'waived' \gset
select review_key as paper_key from public.work_order_office_reviews where id=:'posted' \gset
select ok(public.record_work_order_office_review(:'org',:'waived',:'waived_key','no_invoice','Warranty'),
  'record an explicit no-charge decision');
select is((select count(*) from public.work_order_payment_follow_ups where id=:'waived'),0::bigint,'no charge is not delivery');
select ok(public.record_work_order_office_review(:'org',:'manual',:'manual_key','sent_elsewhere','Paper 98'),
  'an office handoff creates a standalone payment check');
select ok(public.record_work_order_office_review(:'org',:'posted',:'paper_key','sent_elsewhere','Mailed 742'),
  'a posted paper draft can be manually delivered');
select ok((select has_pm and needs_check and verify_first and can_settle and not can_retract
  and quickbooks_invoice_id is null and title not like '%500%' and delivery_reference='Paper 98'
  from public.work_order_payment_follow_ups where id=:'manual'),'an unteamed PM is visible with no charges or provider');
select ok((select manual_delivery and verify_first and needs_check and not can_settle and not can_retract
  and invoice_balance_cents=700 and paperwork_id=:'slip' from public.work_order_payment_follow_ups where id=:'posted'),
  'linked paper is visible but keeps all balance protections');
select payment_key as original,follow_up_id as first_id from public.work_order_payment_follow_ups where id=:'manual' \gset
select payment_key as draft_key,follow_up_id as draft_id from public.work_order_payment_follow_ups where id=:'posted' \gset
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''retract_delivery'',''Mistake'')',
  :'org',:'manual',:'original'),'22023',null,'a current office decision must be corrected on its originating review');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''settle'',%L)',
  :'org',:'manual',:'original',E' \t\n'),'22023',null,'a settlement requires a nonblank reference');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''settle'',%L)',
  :'org',:'manual',:'original',repeat('x',301)),'22023',null,'evidence is bounded');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''schedule'',''X'',now())',
  :'org',:'manual',:'original'),'22023',null,'a check must be in the future');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''schedule'',null,''infinity'')',
  :'org',:'manual',:'original'),'22023',null,'missing evidence or nonfinite checks are rejected');
reset role;
select count(*) as alerts from public.notifications where organization_id=:'org' \gset
select jsonb_agg(to_jsonb(w) order by id) as original_jobs from public.work_orders w where organization_id=:'org' \gset
set local role authenticated;
set local request.jwt.claim.sub=:'admin';
select ok(public.record_work_order_payment_follow_up(:'org',:'manual',:'original','schedule',' Check bank ',now()+interval '5 days'),
  'an admin can save a private future check');
select ok((select needs_attention and not needs_check and next_check_at=now()+interval '5 days'
  and check_note='Check bank' and check_by_name='Office admin' and check_recorded_at is not null
  and follow_up_id=:'first_id' and payment_key<>:'original' from public.work_order_payment_follow_ups where id=:'manual'),
  'the check stays visible with stable identity and a new revision, actor and time');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''settle'',''Receipt'')',
  :'org',:'manual',:'original'),'40001',null,'a stale browser cannot erase a colleague''s check');
select payment_key as checked from public.work_order_payment_follow_ups where id=:'manual' \gset
select ok(not public.record_work_order_payment_follow_up(:'org',:'manual',:'checked','schedule','Check bank',now()+interval '5 days'),
  'unchanged scheduled checks are idempotent');
select ok(public.record_work_order_payment_follow_up(:'org',:'due_id',:'due_key','schedule','Verify',now()+interval '1 day'),
  'a due invoice can be checked later');
select ok((select needs_attention and not needs_check and overdue and overdue_count=1
  from public.work_order_payment_follow_ups where id=:'due_id'),'a future check never hides an overdue invoice');
reset role;
-- Simulate reaching the saved check time in this transaction.
update repair_desk.payment_follow_up_events set next_check_at=now() where work_order_id=:'due_id';
set local role authenticated;
select ok((select needs_check and sort_at=now() from public.work_order_payment_follow_ups where id=:'due_id'),
  'a check becomes actionable at the exact saved boundary');
select payment_key as fresh from public.work_order_payment_follow_ups where id=:'due_id' \gset
select ok(public.record_work_order_payment_follow_up(:'org',:'due_id',:'fresh','clear_check'),'remove a saved check');
select ok((select next_check_at is null and needs_check and overdue from public.work_order_payment_follow_ups where id=:'due_id'),
  'clearing a check restores the invoice terms');
select ok(public.record_work_order_payment_follow_up(:'org',:'zero_id',:'zero_key','settle','Bank receipt 78'),
  'explicit verification can resolve a checked zero balance');
reset role;
select is((select jsonb_agg(to_jsonb(w) order by id) from public.work_orders w where organization_id=:'org'),:'original_jobs'::jsonb,
  'payment checks never modify the work or its invoice mirror');
select ok((select count(*)=:'alerts'::bigint from public.notifications where organization_id=:'org')
  and not exists(select from public.quickbooks_export_logs where organization_id=:'org')
  and not exists(select from public.work_order_costs where work_order_id in (:'manual',:'posted',:'due_id',:'zero_id'))
  and (select revision=1 from repair_desk.slips where id=:'slip'),'no alerts, exports, costs or paper changes');
update public.work_orders set invoice_balance_cents=400,invoice_last_checked_at=clock_timestamp() where id=:'zero_id';
set local role authenticated;
select ok((select needs_attention and not can_settle and settlement_reference is null
  from public.work_order_payment_follow_ups where id=:'zero_id'),'a later positive balance overrides an earlier local verification');

-- Reopening is not a payment or withdrawal. A second completed repair on
-- the same job can have its own bill, check, settlement and correction.
update public.work_orders set status='accepted',completed_date=null where id=:'manual';
select ok((select needs_attention and can_retract and check_note='Check bank' and follow_up_id=:'first_id'
  from public.work_order_payment_follow_ups where id=:'manual'),'reopening preserves the old handoff and its saved check');
update public.work_orders set status='completed',completed_date=now() where id=:'manual';
select ok((select needs_attention and can_retract and check_note='Check bank' and follow_up_id=:'first_id'
  from public.work_order_payment_follow_ups where id=:'manual'),'recompletion does not settle the prior delivery');
select review_key as fresh from public.work_order_office_reviews where id=:'manual' \gset
select ok(public.record_work_order_office_review(:'org',:'manual',:'fresh','sent_elsewhere','paper   98'),
  'repeat the same reference after rework');
select ok((select count(*)=1 and bool_and(follow_up_id=:'first_id' and check_note='Check bank')
  from public.work_order_payment_follow_ups where id=:'manual'),'case and spacing differences do not duplicate a delivery');
select review_key as fresh from public.work_order_office_reviews where id=:'manual' \gset
select ok(public.record_work_order_office_review(:'org',:'manual',:'fresh','sent_elsewhere','Paper 99'),
  'record a distinct second invoice');
select ok((select count(*)=2 and count(distinct follow_up_id)=2 and count(distinct delivery_number)=2
  and bool_and(delivery_count=2 and needs_attention) from public.work_order_payment_follow_ups where id=:'manual'),
  'two real handoffs have two independent identities and both remain visible');
select payment_key as fresh,follow_up_id as second_id from public.work_order_payment_follow_ups
where id=:'manual' and delivery_reference='Paper 99' \gset
select ok(public.record_work_order_payment_follow_up(:'org',:'manual',:'fresh','settle',' Bank 99 '),
  'record a verified payment of the second bill');
select ok((select not needs_attention and not payment_confirmed and settlement_reference='Bank 99'
  and settled_at is not null and settled_by_name='Office owner'
  from public.work_order_payment_follow_ups where follow_up_id=:'second_id'),'settlement is private evidence with actor and time');
select ok((select follow_up_id=:'first_id' and check_note='Check bank' and can_settle and can_retract
  from public.work_order_payment_follow_ups where id=:'manual' and needs_attention),
  'settling the second bill leaves the first pending with its original check');
select payment_key as fresh from public.work_order_payment_follow_ups where follow_up_id=:'second_id' \gset
select ok(public.record_work_order_payment_follow_up(:'org',:'manual',:'fresh','undo_settlement'),
  'a mistaken settlement can be corrected');
select ok((select needs_attention and settlement_reference is null and needs_check
  from public.work_order_payment_follow_ups where follow_up_id=:'second_id'),'undo returns the bill for immediate checking');
select payment_key as fresh from public.work_order_payment_follow_ups where follow_up_id=:'first_id' \gset
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''retract_delivery'')',
  :'org',:'manual',:'fresh'),'22023',null,'correcting an old handoff requires a reason');
select ok(public.record_work_order_payment_follow_up(:'org',:'manual',:'fresh','retract_delivery','Wrong slip'),
  'correct an invalid earlier delivery without a fake payment');
select ok((select not needs_attention and retraction_reason='Wrong slip' and retracted_by_name='Office owner'
  and retracted_at is not null and settlement_reference is null
  from public.work_order_payment_follow_ups where follow_up_id=:'first_id'),'withdrawal remains visible in detail');
select payment_key as fresh from public.work_order_payment_follow_ups where follow_up_id=:'first_id' \gset
select ok(public.record_work_order_payment_follow_up(:'org',:'manual',:'fresh','restore_delivery'),
  'undo a mistaken withdrawal');
select ok((select needs_check and retraction_reason is null from public.work_order_payment_follow_ups
  where follow_up_id=:'first_id'),'restoration requires checking again');
select review_key as fresh from public.work_order_office_reviews where id=:'manual' \gset
select ok(public.record_work_order_office_review(:'org',:'manual',:'fresh','clear_decision'),
  'correct only the current completion in office review');
select ok((select follow_up_id=:'first_id' and needs_attention from public.work_order_payment_follow_ups where id=:'manual'),
  'removing an incorrect current delivery does not lose the older one');

-- Exercise the actual provider callback path without external requests.
set local role service_role;
select is(public.reflect_invoice(:'org','701','742',:'posted',
  '{"status":"sent","balance":700,"revision":2,"environment":"sandbox"}'),1,'provider confirms the same paper delivery');
set local role authenticated;
select ok((select follow_up_id=:'draft_id' and delivery_count=1 and needs_attention and not can_settle
  from public.work_order_payment_follow_ups where id=:'posted'),'a linked manual and provider copy counts once');
select throws_ok(format('select public.record_work_order_payment_follow_up(%L,%L,%L,''clear_check'')',
  :'org',:'posted',:'draft_key'),'40001',null,'a new provider observation invalidates a stale action');
set local role service_role;
select is(public.reflect_invoice(:'org','701','742',:'posted',
  '{"status":"paid","balance":0,"revision":3,"environment":"sandbox"}'),1,'simulate an earlier paid snapshot');
set local role authenticated;
-- reflect_invoice uses transaction time for last sync. In this test the
-- office handoff used wall clock time and occurred later than that snapshot.
select ok((select verify_first and needs_attention and not payment_confirmed from public.work_order_payment_follow_ups
  where id=:'posted'),'a paid snapshot predating a newer manual send is insufficient');
set local role service_role;
select is(public.reflect_invoice(:'org','701','742',:'posted',
  '{"status":"voided","balance":0,"revision":4,"environment":"sandbox"}'),1,'void a linked paper invoice');
select is(public.reflect_invoice(:'org','701','743',:'replaced','{"deleted":true}'),1,'delete an invoice');
set local role authenticated;
select is((select count(*) from public.work_order_payment_follow_ups where id in (:'posted',:'replaced')),0::bigint,
  'deleted or voided invoices never count as delivered, including a linked manual copy');
select review_key as fresh from public.work_order_office_reviews where id=:'replaced' \gset
select ok(public.record_work_order_office_review(:'org',:'replaced',:'fresh','sent_elsewhere','Post-delete 1'),
  'an independent invoice can be hand-delivered after the provider invoice was deleted');
reset role;
select ok((select bool_and(standalone_delivery) and count(*)>=2 from repair_desk.office_review_events
  where work_order_id in (:'manual',:'replaced') and action='sent_elsewhere')
  and (select not standalone_delivery from repair_desk.office_review_events where work_order_id=:'posted'),
  'both ordinary and post-deletion standalone handoffs retain provenance distinct from a provider copy');
set local role service_role;
select is(public.reflect_invoice(:'org','701','744',:'manual',
  '{"status":"paid","balance":0,"revision":1,"environment":"sandbox"}'),1,'a new invoice is fully paid');
select is(public.reflect_invoice(:'org','701','745',:'replaced',
  '{"status":"draft","balance":650,"revision":1,"environment":"sandbox"}'),1,'attach a new provider draft');
set local role authenticated;
select ok((select count(*)=2 and count(*) filter (where payment_confirmed)=1
  and count(*) filter (where follow_up_id=:'first_id' and needs_attention and can_settle
    and quickbooks_invoice_id is null and invoice_balance_cents is null)=1
  from public.work_order_payment_follow_ups where id=:'manual'),'a later paid link cannot pay the first independent bill');
select payment_key as fresh from public.work_order_payment_follow_ups where follow_up_id=:'first_id' \gset
select ok(public.record_work_order_payment_follow_up(:'org',:'manual',:'fresh','settle','Receipt 98'),
  'an independent invoice can still be settled after a new provider link');
select review_key as fresh from public.work_order_office_reviews where id=:'replaced' \gset
select ok(public.record_work_order_office_review(:'org',:'replaced',:'fresh','sent_elsewhere','Print 745'),
  'send the later linked draft on the same completion');
select ok((select count(*)=2 and count(*) filter (where delivery_reference='Post-delete 1' and can_settle)=1
  and count(*) filter (where quickbooks_invoice_id='745' and not can_settle and not can_retract)=1
  from public.work_order_payment_follow_ups where id=:'replaced' and needs_attention),
  'a later positive draft stays protected without erasing an earlier independent manual delivery');

select * from finish();
rollback;
