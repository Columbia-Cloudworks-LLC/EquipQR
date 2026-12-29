-- No network. Simulate verified provider observations and an edited invoice
-- with a partial payment. The open balance must never become the invoice total.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set org '57000000-aaaa-0000-0000-000000000001'
\set other '57000000-aaaa-0000-0000-000000000002'
\set owner '57000000-bbbb-0000-0000-000000000001'
\set team '57000000-cccc-0000-0000-000000000001'
\set machine '57000000-dddd-0000-0000-000000000001'
\set job '57000000-eeee-0000-0000-000000000001'
\set slip '57000000-ffff-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values (:'owner','00000000-0000-0000-0000-000000000000','receipt-57@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}');
insert into public.organizations(id,name) values(:'org','Test ledger'),(:'other','Another shop');
insert into public.organization_members(user_id,organization_id,role) values(:'owner',:'org','owner');
insert into public.teams(id,organization_id,name) values(:'team',:'org','Test team');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
  values(:'machine',:'org',:'team','Lift','Test','A','LIFT57','Bay',current_date-300);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status,completed_date,
  quickbooks_invoice_id,quickbooks_invoice_number,quickbooks_realm_id,quickbooks_invoice_environment,
  quickbooks_sync_token,quickbooks_modified_at,invoice_balance_cents,invoice_status,invoice_last_checked_at,invoice_last_synced_at)
  values(:'job',:'org',:'machine','Paper R-57','Reported work',:'owner','completed',now()-interval '1 day',
  '711','EQ-711','701','sandbox',1,now()-interval '1 hour',10000,'draft',now()-interval '1 hour',now()-interval '1 hour');
insert into repair_desk.slips(id,organization_id,team_id,created_by,job_id,reserved_job,paper,state,total_cents,claim,receipt)
values(:'slip',:'org',:'team',:'owner',:'job',:'job','{"reference":"R-57","lines":[],"holds":[],"disposition":"invoice"}',
  'posted',10000,'{"payer":"Test HQ","expected":{"hasTaxableLines":true,"private":"DO NOT EXPOSE"}}',
  '{"id":"711","number":"EQ-711","realmId":"701","environment":"sandbox","totalCents":10000,"taxCents":0}');

select ok(not has_table_privilege('authenticated','repair_desk.invoice_amount_checks','select'),'private observations');
select ok(not has_function_privilege('authenticated','repair_desk.observe_invoice_amounts(uuid,uuid,text,text,jsonb)','execute'),
 'desk cannot submit provider proof');
select ok(not has_function_privilege('anon','public.reflect_invoice(uuid,text,text,uuid,jsonb)','execute'),'anonymous caller denied');
select ok(not has_function_privilege('authenticated','public.reflect_invoice(uuid,text,text,uuid,jsonb)','execute'),'browser cannot forge mirror');
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as original \gset
select is(:'original'::jsonb->'hasTaxableLines','true'::jsonb,'original taxable lines preserved even for zero tax');
select ok(not (:'original'::jsonb ? 'currentTotalCents') and not (:'original'::jsonb ? 'currentTaxCents'),
 'no backfill from original or balance');
select ok(:'original' not like '%DO NOT EXPOSE%','no raw claim exposed');
reset role;
update repair_desk.slips set claim=jsonb_set(claim,'{expected,hasTaxableLines}','false') where id=:'slip';
select is(repair_desk.paper_summary(s)#>'{invoice,hasTaxableLines}','false'::jsonb,'explicit non-taxable flag')
  from repair_desk.slips s where s.id=:'slip';
update repair_desk.slips set claim=jsonb_set(claim,'{expected,hasTaxableLines}','"true"') where id=:'slip';
select ok(repair_desk.paper_summary(s)#>'{invoice,hasTaxableLines}' is null,'invalid flag is unknown')
  from repair_desk.slips s where s.id=:'slip';
update repair_desk.slips set claim=jsonb_set(claim,'{expected,hasTaxableLines}','true') where id=:'slip';

select jsonb_build_object('number','EQ-711','environment','sandbox','balance',10000,'totalCents',10000,
 'taxCents',0,'status','draft','revision','1','modified',now()-interval '1 hour') as unchanged \gset
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',:'job',:'unchanged'),0,'same revision refresh does not change the order');
set local role authenticated;
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as same \gset
select is(:'same'::jsonb->>'currentTaxCents','0','explicit provider zero is known');
select is(:'same'::jsonb->>'currentTotalCents','10000','same-revision observation captured');
select is(:'same'::jsonb->>'amountsChanged','false','original and verified amounts agree');
select is(:'same'::jsonb->>'amountsCheckedAt',:'same'::jsonb->>'lastCheck','timestamp bound to this read');

select jsonb_build_object('number','EQ-711','environment','sandbox','balance',6400,'totalCents',10825,
 'taxCents',825,'status','partially_paid','revision','2','modified',now()) as edited \gset
set local role service_role;
select is(public.reflect_invoice(:'other','701','711',:'job',:'edited'),0,'wrong organization ignored');
select is(public.reflect_invoice(:'org','702','711',:'job',:'edited'),0,'wrong company ignored');
select is(public.reflect_invoice(:'org','701','712',:'job',:'edited'),0,'wrong invoice ignored');
select is(public.reflect_invoice(:'org','701','711',null,:'edited'),1,'status worker can record an edited invoice');
set local role authenticated;
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as verified \gset
select is(:'verified'::jsonb->>'totalCents','10000','original invoice total remains intact');
select is(:'verified'::jsonb->>'taxCents','0','original zero tax remains intact');
select is(:'verified'::jsonb->>'balanceCents','6400','open balance exposed independently');
select is(:'verified'::jsonb->>'currentTotalCents','10825','actual revised gross');
select is(:'verified'::jsonb->>'currentTaxCents','825','actual revised tax');
select is(:'verified'::jsonb->>'amountsChanged','true','difference made explicit');
select is(:'verified'::jsonb->>'syncIssue','false','clean provider check');
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',:'job',:'unchanged'),0,'stale provider response ignored');
set local role authenticated;
select is(public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}',:'verified'::jsonb,'older event cannot replace newer proof');

-- Older status-only clients and incomplete reads must never retain stale totals.
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',:'job',:'edited'::jsonb-'taxCents'),0,'status-only read with no tax');
set local role authenticated;
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as missing \gset
select ok(not (:'missing'::jsonb ? 'currentTaxCents') and not (:'missing'::jsonb ? 'currentTotalCents')
  and not (:'missing'::jsonb ? 'amountsChanged'),'incomplete read no longer supplies a pair');
select is(:'missing'::jsonb->>'syncIssue','true','incomplete read is visible');
reset role;
create function pg_temp.check_unusable(org uuid,job uuid,observation jsonb)
returns boolean language plpgsql as $$
begin
  perform public.reflect_invoice(org,'701','711',job,observation);
  return not exists(select from repair_desk.invoice_amount_checks where work_order_id=job);
end $$;
select ok(pg_temp.check_unusable(:'org',:'job',:'edited'::jsonb||d.bad),
  'invalid or mismatched evidence rejected: '||d.bad::text)
  from (values ('{"taxCents":-1}'::jsonb),('{"taxCents":"825"}'),('{"totalCents":10}'),
    ('{"taxCents":5.1}'),('{"number":"OTHER"}'),('{"environment":"production"}')) d(bad);
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',:'job',:'edited'),0,'same revision can recover after missing evidence');
update public.work_orders set invoice_last_attempt_at=clock_timestamp(),invoice_sync_error='Private error'
  where id=:'job';
set local role authenticated;
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as failed \gset
select ok(not (:'failed'::jsonb ? 'currentTotalCents') and :'failed'::jsonb->>'syncIssue'='true',
  'latest provider failure suppresses stale totals');
select ok(:'failed' not like '%Private error%','no internal error details exposed');
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',:'job',:'edited'),0,'provider refresh clears failed check');
set local role authenticated;
select is(public.finished_paperwork(:'org','desk')#>>'{slips,0,invoice,currentTaxCents}','825','verified pair restored');
reset role;
select is((select count(*) from public.inventory_transactions where work_order_id=:'job'),0::bigint,'no stock writes');
select is((select count(*) from public.quickbooks_export_logs where work_order_id=:'job'),0::bigint,'no second invoice');
select is((select revision from repair_desk.slips where id=:'slip'),1,'no edit or claim revision');
-- A later revision may reopen the balance without removing the original payment date.
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',null,:'edited'::jsonb ||
  jsonb_build_object('revision','3','modified',now()+interval '1 minute','status','paid','paid',now(),'balance',0)),
  1,'record payment');
select is(public.reflect_invoice(:'org','701','711',null,:'edited'::jsonb ||
  jsonb_build_object('revision','4','modified',now()+interval '2 minutes')),
  1,'reopen balance after payment');
set local role authenticated;
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as reopened \gset
select is(:'reopened'::jsonb->>'status','partially_paid','current payment status follows the new revision');
select is(:'reopened'::jsonb->>'balanceCents','6400','current balance follows the new revision');
select ok(:'reopened'::jsonb->>'paidAt' is not null,'first payment date remains historical');
set local role service_role;
select is(public.reflect_invoice(:'org','701','711',null,:'edited'::jsonb ||
  jsonb_build_object('revision','5','modified',now()+interval '3 minutes','status','paid','balance',0)),
  1,'record settlement of the reopened invoice');
select is(public.reflect_invoice(:'org','701','711',null,:'edited'::jsonb ||
  jsonb_build_object('revision','4','modified',now()+interval '2 minutes')),
  0,'ignore a late partial payment update after settlement');
set local role authenticated;
select public.finished_paperwork(:'org','desk')#>'{slips,0,invoice}' as settled \gset
select is(:'settled'::jsonb->>'id',:'reopened'::jsonb->>'id','settlement keeps the original invoice');
select is(:'settled'::jsonb->>'status','paid','latest revision is paid again');
select is(:'settled'::jsonb->>'balanceCents','0','latest revision has no remaining balance');
reset role;
select * from finish();
rollback;
