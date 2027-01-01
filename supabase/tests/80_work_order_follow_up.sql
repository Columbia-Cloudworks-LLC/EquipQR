-- Synthetic dispatch, requestor and field accounts. Nothing survives rollback.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select ok((select 'security_invoker=true'=any(reloptions) from pg_class
  where oid='public.work_orders_needing_follow_up'::regclass),'the queue runs with caller RLS');
select ok((select relrowsecurity from pg_class where oid='repair_desk.work_order_follow_up_checks'::regclass)
  and not has_table_privilege('authenticated','repair_desk.work_order_follow_up_checks','INSERT,UPDATE,DELETE')
  and not has_table_privilege('anon','public.work_orders_needing_follow_up','SELECT'),
  'private checks have RLS and no direct client writes or anonymous reads');
select ok(not has_function_privilege('anon','public.set_work_order_follow_up(uuid,uuid,text,timestamptz)','execute')
  and not has_function_privilege('anon','repair_desk.set_work_order_follow_up(uuid,uuid,text,timestamptz)','execute'),
  'neither follow-up entry point is callable anonymously');

\set org '80000000-0000-0000-0000-000000000001'
\set other '80000000-0000-0000-0000-000000000002'
\set crew '80000000-0000-0000-0000-000000000003'
\set field '80000000-0000-0000-0000-000000000004'
\set machine '80000000-0000-0000-0000-000000000005'
\set truck '80000000-0000-0000-0000-000000000006'
\set unteamed '80000000-0000-0000-0000-000000000007'
\set released '80000000-0000-0000-0000-000000000008'
\set foreign_machine '80000000-0000-0000-0000-000000000009'
\set owner '80000000-0000-0000-0000-000000000011'
\set admin '80000000-0000-0000-0000-000000000012'
\set manager '80000000-0000-0000-0000-000000000013'
\set tech '80000000-0000-0000-0000-000000000014'
\set author '80000000-0000-0000-0000-000000000015'
\set viewer '80000000-0000-0000-0000-000000000016'
\set inactive '80000000-0000-0000-0000-000000000017'
\set outsider '80000000-0000-0000-0000-000000000018'
\set held '80000000-0000-0000-0000-000000000021'
\set parts '80000000-0000-0000-0000-000000000022'
\set both '80000000-0000-0000-0000-000000000023'
\set field_job '80000000-0000-0000-0000-000000000024'
\set no_team '80000000-0000-0000-0000-000000000025'
\set started '80000000-0000-0000-0000-000000000026'

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select ('80000000-0000-0000-0000-0000000000'||n)::uuid,
  'follow-up-'||n||'@example.test','authenticated','authenticated','{"name":"Test user"}'::jsonb
from generate_series(11,18) n;
insert into public.organizations(id,name) values (:'org','Dispatch shop'),(:'other','Other shop');
insert into public.organization_members(organization_id,user_id,role,status) values
  (:'org',:'owner','owner','active'),(:'org',:'admin','admin','active'),
  (:'org',:'manager','member','active'),(:'org',:'tech','member','active'),
  (:'org',:'author','member','active'),(:'org',:'viewer','member','active'),
  (:'org',:'inactive','admin','inactive'),(:'other',:'outsider','owner','active');
insert into public.teams(id,organization_id,name) values (:'crew',:'org','Shop'),(:'field',:'org','Field');
insert into public.team_members(team_id,user_id,role) values
  (:'crew',:'manager','manager'),(:'field',:'manager','technician'),
  (:'crew',:'tech','technician'),(:'crew',:'author','requestor'),(:'crew',:'viewer','viewer');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'machine',:'org',:'crew','Loader','Test','450','Wait-01','Yard',current_date),
  (:'truck',:'org',:'field','Truck','Test','450','Wait-02','Yard',current_date),
  (:'unteamed',:'org',null,'Lift','Test','450','Wait-03','Yard',current_date),
  (:'released',:'org',:'crew','Transferred','Test','450','Wait-04','Yard',current_date),
  (:'foreign_machine',:'other',null,'Other shop lift','Test','450','Wait-05','Yard',current_date);

insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,created_date)
values
  (:'held',:'org',:'machine',:'author','Initial hold','Private','on_hold',now()-interval '7 days'),
  (:'parts',:'org',:'machine',:'author','[PM request] Service $450','Private','assigned',now()-interval '6 days'),
  (:'both',:'org',:'machine',:'author','Hold and parts','Private','on_hold',now()-interval '6 days'),
  (:'field_job',:'org',:'truck',:'owner','Field PM','Private','accepted',now()-interval '6 days'),
  (:'no_team',:'org',:'unteamed',:'owner','No team','Private','on_hold',now()-interval '6 days'),
  (:'started',:'org',:'machine',:'author','Started','Private','in_progress',now()-interval '5 days');
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status) values
  (:'org',:'released',:'owner','Transfer due','Private','on_hold'),
  (:'org',:'machine',:'author','Intake','Private','submitted'),
  (:'org',:'machine',:'author','Closed','Private','completed'),
  (:'org',:'machine',:'author','Stopped','Private','cancelled'),
  (:'other',:'foreign_machine',:'outsider','Another tenant','Private','on_hold');
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,is_historical,created_by_admin)
values (:'org',:'machine',:'owner','Imported','Private','on_hold',true,:'owner');
insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,scheduled_at)
values (:'released',:'released',:'org',now()-interval '1 week',now());
insert into public.work_order_status_history(work_order_id,old_status,new_status,changed_by,changed_at)
values (:'both','in_progress','on_hold',:'owner',now()-interval '6 hours');
insert into public.work_order_milestones(organization_id,work_order_id,milestone,created_at) values
  (:'org',:'parts','part_ordered',now()-interval '4 days'),
  (:'org',:'parts','waiting_for_part',now()-interval '3 days'),
  (:'org',:'both','part_ordered',now()-interval '2 days'),
  (:'org',:'both','parts_received',now()-interval '1 day'),
  (:'org',:'both','waiting_for_part',now()-interval '1 hour'),
  (:'org',:'field_job','part_ordered',now()-interval '2 days');
insert into public.work_order_milestones(organization_id,work_order_id,milestone)
select organization_id,id,'part_ordered' from public.work_orders
where organization_id=:'org' and status in ('submitted','completed','cancelled');

select count(*) as before_alerts from public.notifications where organization_id=:'org' \gset
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner',true);
select is((select array_agg(id order by id) from public.work_orders_needing_follow_up),
  array[:'held',:'parts',:'both',:'field_job',:'no_team']::uuid[],
  'only active holds and open parts appear once, excluding historical and transferred jobs');
select ok((select since_estimated and since_at=now()-interval '7 days' and parts_state is null and needs_check
  and next_check_at is null and sort_at=since_at and due_count=5 from public.work_orders_needing_follow_up where id=:'held'),
  'a plain hold without history falls back to creation and is due immediately');
select ok((select not since_estimated and since_at=now()-interval '6 hours' and on_hold and parts_state='waiting_for_part'
  from public.work_orders_needing_follow_up where id=:'both'),'an earlier receipt ends the prior parts wait');
select ok((select has_pm and title not like '%450%' and parts_state='waiting_for_part'
  and since_at=now()-interval '4 days' from public.work_orders_needing_follow_up where id=:'parts'),
  'the newest parts event labels the current wait while the earliest unresolved notice starts its clock');
select follow_up_key as held_key from public.work_orders_needing_follow_up where id=:'held' \gset
select follow_up_key as parts_key from public.work_orders_needing_follow_up where id=:'parts' \gset
select follow_up_key as field_key from public.work_orders_needing_follow_up where id=:'field_job' \gset
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L,now())',:'org',:'held',:'held_key'),
  '22023',null,'a check must be in the future');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L,%L)',:'org',:'held',:'held_key','infinity'),
  '22023',null,'a check must be finite');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'held',:'parts_key'),
  '40001',null,'a different job key cannot change the check');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'held','parts_received'),
  '22023',null,'a hold alone does not establish an order to receive');
select set_config('request.jwt.claim.sub',:'manager',true);
select is((select array_agg(id order by id) from public.work_orders_needing_follow_up),
  array[:'held',:'parts',:'both']::uuid[],'a manager sees no jobs from a technician-only team or unteamed equipment');
select is((select due_count from public.work_orders_needing_follow_up limit 1),3::bigint,
  'due totals include only managed teams even on a one-row page');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'field_job',:'field_key'),
  '42501',null,'cannot change another team through a known job and key');
select ok(public.set_work_order_follow_up(:'org',:'parts',:'parts_key',now()+interval '3 days'),
  'a manager schedules a check on a managed team');
select ok((select not needs_check and next_check_at=now()+interval '3 days' and sort_at=next_check_at and due_count=2
  from public.work_orders_needing_follow_up where id=:'parts'),'a scheduled check stays visible and sorts by its time');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'parts',:'parts_key'),
  '40001',null,'a stale tab cannot clear a newer check');
select follow_up_key as saved_key from public.work_orders_needing_follow_up where id=:'parts' \gset
select set_config('request.jwt.claim.sub',:'admin',true);
select is((select due_count from public.work_orders_needing_follow_up limit 1),4::bigint,'admins see all five jobs and four due');
select ok(public.set_work_order_follow_up(:'org',:'held',:'held_key',now()+interval '2 days'),'admins can schedule checks');
select follow_up_key as new_key from public.work_orders_needing_follow_up where id=:'held' \gset
select ok(public.set_work_order_follow_up(:'org',:'held',:'new_key'),'an omitted time clears the private date');
select ok((select needs_check and next_check_at is null from public.work_orders_needing_follow_up where id=:'held'),
  'a cleared check is due again');
reset role;
select is((select count(*) from public.notifications where organization_id=:'org'),:'before_alerts'::bigint,
  'planning and clearing checks do not send any messages');
select is((select count(*) from public.work_order_milestones where work_order_id=:'held'),0::bigint,
  'private check times do not enter the request timeline');

set local role authenticated;
select set_config('request.jwt.claim.sub',:'viewer',true);
select is((select count(*) from public.work_orders_needing_follow_up),0::bigint,'viewers have no follow-up queue');
select set_config('request.jwt.claim.sub',:'author',true);
select is((select count(*) from public.work_orders_needing_follow_up),0::bigint,'requestors have no follow-up queue');
select is((select count(*) from repair_desk.work_order_follow_up_checks),0::bigint,'requestors cannot read private checks');
select throws_ok(format('select public.record_work_order_milestone(%L,%L,%L)',:'org',:'parts','parts_received'),
  '42501',null,'requestors cannot receive their own parts');
select set_config('request.jwt.claim.sub',:'inactive',true);
select is((select count(*) from public.work_orders_needing_follow_up),0::bigint,'an inactive admin sees no queue');
select set_config('request.jwt.claim.sub',:'outsider',true);
select is((select count(*) from public.work_orders_needing_follow_up),1::bigint,'another shop sees its own hold only');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'parts',:'saved_key'),
  '42501',null,'another shop cannot change a private check');
select set_config('request.jwt.claim.sub',:'tech',true);
select is((select count(*) from public.work_orders_needing_follow_up),0::bigint,'technicians cannot see private follow-up');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'parts',:'saved_key'),
  '42501',null,'technicians cannot change the next check');
select ok(public.record_work_order_milestone(:'org',:'parts','scheduled',now()+interval '4 days'),'book a visit');
select ok(public.record_work_order_milestone(:'org',:'parts','viewed'),'record a view');
select set_config('request.jwt.claim.sub',:'owner',true);
update public.work_orders set description='Updated' where id=:'parts';
select ok((select follow_up_key=:'saved_key' and not needs_check and parts_state='waiting_for_part'
  from public.work_orders_needing_follow_up where id=:'parts'),
  'a visit, read and unrelated edit preserve the parts wait and its follow-up time');

select set_config('request.jwt.claim.sub',:'tech',true);
select ok(public.record_work_order_milestone(:'org',:'parts','parts_received'),'a shop technician can confirm receipt');
select ok(not public.record_work_order_milestone(:'org',:'parts','parts_received'),'retries do not add duplicate receipts');
reset role;
select is((select array_agg(user_id) from public.notifications where organization_id=:'org'
  and type='work_order_request' and data->>'milestone'='parts_received' and title='PM request · Parts received'),
  array[:'author']::uuid[],'only the requesting customer receives one PM receipt alert');
insert into public.notification_settings(organization_id,team_id,user_id,enabled,statuses)
values (:'org',:'crew',:'author',false,'[]');
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner',true);
select is((select count(*) from public.work_orders_needing_follow_up where id=:'parts'),0::bigint,
  'receipt alone resolves a parts-only job');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'parts',:'saved_key'),
  '40001',null,'a finished wait no longer accepts a date');
select ok(public.record_work_order_milestone(:'org',:'parts','waiting_for_part'),'another parts wait can start');
select ok((select next_check_at is null and needs_check and follow_up_key<>:'saved_key'
  from public.work_orders_needing_follow_up where id=:'parts'),'a new wait does not inherit the old date');
select ok(public.record_work_order_milestone(:'org',:'both','parts_received'),'receive parts during a hold');
select ok((select on_hold and parts_state='parts_received' and since_at=now()-interval '6 hours'
  from public.work_orders_needing_follow_up where id=:'both'),'receipt leaves the hold active');
update public.work_orders set status='in_progress' where id=:'both';
select is((select count(*) from public.work_orders_needing_follow_up where id=:'both'),0::bigint,
  'resuming a job without another wait clears the hold');
update public.work_orders set status='on_hold' where id=:'both';
-- Status history defaults to transaction time. Model a later request in
-- this rollback transaction without changing either customer receipt.
reset role;
update public.work_order_status_history set changed_at=clock_timestamp()
where work_order_id=:'both' and new_status='on_hold' and changed_at=now();
set local role authenticated;
select ok((select on_hold and parts_state is null and not since_estimated and needs_check
  from public.work_orders_needing_follow_up where id=:'both'),
  'a later hold does not carry the previous hold''s parts receipt');
select ok(public.record_work_order_milestone(:'org',:'started','part_ordered'),'order parts during work');
select follow_up_key as started_key from public.work_orders_needing_follow_up where id=:'started' \gset
select ok(public.set_work_order_follow_up(:'org',:'started',:'started_key',now()+interval '1 day'),
  'an in-progress wait can be scheduled');
update public.work_orders set status='on_hold' where id=:'started';
select ok((select next_check_at is null and needs_check and on_hold and parts_state='part_ordered'
  from public.work_orders_needing_follow_up where id=:'started'),'a new hold does not inherit a prior parts check');
update public.work_orders set status='in_progress' where id=:'started';
select ok((select next_check_at is null and needs_check and not on_hold and parts_state='part_ordered'
  from public.work_orders_needing_follow_up where id=:'started'),'resuming leaves unresolved parts visible without reviving an older date');
select ok(public.set_work_order_follow_up(:'org',:'field_job',:'field_key',now()+interval '1 day'),
  'an owner can set the next check for a job on another team');
reset role;
select is((select count(*) from public.notifications where organization_id=:'org'
  and data->>'milestone'='parts_received'),1::bigint,'disabled alerts suppress the second receipt without dropping the timeline');
update repair_desk.work_order_follow_up_checks set next_check_at=now()-interval '2 minutes' where work_order_id=:'field_job';
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner',true);
select ok((select needs_check and next_check_at is not null and sort_at=next_check_at
  from public.work_orders_needing_follow_up where id=:'field_job'),
  'a saved time becomes due by the database clock without a background job');
select set_config('request.jwt.claim.sub',:'author',true);
select is((select count(*) from public.work_order_milestones
  where work_order_id=:'both' and milestone='parts_received'),2::bigint,
  'the customer timeline still records each genuine receipt when alerts are disabled');
select * from finish();
rollback;
