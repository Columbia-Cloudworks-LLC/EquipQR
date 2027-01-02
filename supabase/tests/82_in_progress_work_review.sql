-- Rollback-only fixtures. now() is fixed for the transaction, so the
-- threshold is tested to the second with no sleeping or clock overrides.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\set org '81000000-0000-0000-0000-000000000001'
\set crew '81000000-0000-0000-0000-000000000003'
\set field '81000000-0000-0000-0000-000000000004'
\set machine '81000000-0000-0000-0000-000000000005'
\set truck '81000000-0000-0000-0000-000000000006'
\set unteamed '81000000-0000-0000-0000-000000000007'
\set released '81000000-0000-0000-0000-000000000008'
\set owner '81000000-0000-0000-0000-000000000011'
\set manager '81000000-0000-0000-0000-000000000012'
\set tech '81000000-0000-0000-0000-000000000013'
\set due '81000000-0000-0000-0000-000000000021'
\set resumed '81000000-0000-0000-0000-000000000022'
\set parts '81000000-0000-0000-0000-000000000023'
\set field_job '81000000-0000-0000-0000-000000000024'
\set legacy '81000000-0000-0000-0000-000000000025'
\set held '81000000-0000-0000-0000-000000000026'

insert into auth.users(id,email,role,aud,raw_user_meta_data)
select ('81000000-0000-0000-0000-0000000000'||n)::uuid,
  'progress-'||n||'@example.test','authenticated','authenticated','{"name":"Test user"}'::jsonb
from generate_series(11,13) n;
insert into public.organizations(id,name) values (:'org','Progress shop');
insert into public.organization_members(organization_id,user_id,role,status) values
  (:'org',:'owner','owner','active'),(:'org',:'manager','member','active'),(:'org',:'tech','member','active');
insert into public.teams(id,organization_id,name) values (:'crew',:'org','Shop'),(:'field',:'org','Field');
insert into public.team_members(team_id,user_id,role) values
  (:'crew',:'manager','manager'),(:'field',:'manager','technician'),(:'crew',:'tech','technician');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'machine',:'org',:'crew','Loader','Test','450','Run-01','Yard',current_date),
  (:'truck',:'org',:'field','Truck','Test','450','Run-02','Yard',current_date),
  (:'unteamed',:'org',null,'Lift','Test','450','Run-03','Yard',current_date),
  (:'released',:'org',:'crew','Transferred','Test','450','Run-04','Yard',current_date);

insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,created_date)
values
  (:'due',:'org',:'machine',:'tech','[PM request] Service $450','Private','in_progress',now()-interval '7 days'),
  (:'resumed',:'org',:'machine',:'tech','Restarted','Private','in_progress',now()-interval '9 days'),
  (:'parts',:'org',:'machine',:'tech','Waiting','Private','in_progress',now()-interval '5 days'),
  (:'field_job',:'org',:'truck',:'owner','Field repair','Private','in_progress',now()-interval '4 days'),
  (:'legacy',:'org',:'unteamed',:'owner','No team or history','Private','in_progress',now()-interval '3 days'),
  (:'held',:'org',:'machine',:'tech','Existing hold','Private','on_hold',now()-interval '6 days');
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,created_date)
values (:'org',:'released',:'owner','Released','Private','in_progress',now()-interval '4 days'),
  (:'org',:'machine',:'tech','Recent','Private','in_progress',now()-interval '23 hours'),
  (:'org',:'machine',:'tech','Closed','Private','completed',now()-interval '4 days'),
  (:'org',:'machine',:'tech','Stopped','Private','cancelled',now()-interval '4 days');
insert into public.work_orders(organization_id,equipment_id,created_by,title,description,status,created_date,is_historical,created_by_admin)
values (:'org',:'machine',:'owner','Import','Private','in_progress',now()-interval '4 days',true,:'owner');
insert into service_passport.custody(equipment_id,tag_id,organization_id,tracked_since,scheduled_at)
values (:'released',:'released',:'org',now()-interval '1 week',now());
insert into public.work_order_status_history(work_order_id,old_status,new_status,changed_by,changed_at)
values (:'due','assigned','in_progress',:'tech',now()-interval '24 hours'),
  (:'due','in_progress','in_progress',:'owner',now()-interval '1 hour'),
  (:'resumed','assigned','in_progress',:'tech',now()-interval '6 days'),
  (:'resumed','in_progress','on_hold',:'tech',now()-interval '4 days'),
  (:'resumed','on_hold','in_progress',:'tech',now()-interval '23 hours 59 minutes 59 seconds'),
  (:'parts','assigned','in_progress',:'tech',now()-interval '23 hours'),
  (:'held','assigned','in_progress',:'tech',now()-interval '3 days'),
  (:'held','in_progress','on_hold',:'tech',now()-interval '2 days');
insert into public.work_order_milestones(organization_id,work_order_id,milestone,created_at)
values (:'org',:'parts','part_ordered',now()-interval '4 hours'),
  (:'org',:'parts','waiting_for_part',now()-interval '3 hours');
update public.work_orders set due_date=now()-interval '2 days' where id=:'resumed';
select count(*) as before_alerts from public.notifications where organization_id=:'org' \gset
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner',true);
select is((select array_agg(id order by id) from public.work_orders_needing_follow_up),
  array[:'due',:'parts',:'field_job',:'legacy',:'held']::uuid[],
  'include aged runs alongside holds and parts, excluding fresh, resumed, released, historical and closed work');
select is((select array_agg(attname::text order by attnum) from pg_attribute
  where attrelid='public.work_orders_needing_follow_up'::regclass and attnum>0 and not attisdropped),
  array['organization_id','team_id','id','title','equipment_name','assignee_id','has_pm','on_hold','parts_state',
    'since_at','since_estimated','next_check_at','needs_check','sort_at','follow_up_key','due_count','progress_review'],
  'progress_review is appended to the existing columns');
select ok((select progress_review and not on_hold and parts_state is null and since_at=now()-interval '24 hours'
  and not since_estimated and needs_check and sort_at=since_at and has_pm and title not like '%450%' and assignee_id is null
  from public.work_orders_needing_follow_up where id=:'due'),
  'exactly 24 elapsed hours qualifies without assignment or deadline, ignoring same-status records');
select ok((select progress_review and since_estimated and since_at=now()-interval '3 days' and team_id is null
  from public.work_orders_needing_follow_up where id=:'legacy'),'missing history uses creation and marks it estimated');
select ok((select not progress_review and on_hold and since_at=now()-interval '2 days'
  from public.work_orders_needing_follow_up where id=:'held'),'a current hold stops the previous run');
select ok((select not progress_review and parts_state='waiting_for_part' and since_at=now()-interval '4 hours'
  from public.work_orders_needing_follow_up where id=:'parts'),'fresh work with open parts remains visible');
select is((select due_count from public.work_orders_needing_follow_up order by sort_at,id limit 1 offset 3),
  5::bigint,'the due count includes all eligible jobs on later pages');

select follow_up_key as field_key from public.work_orders_needing_follow_up where id=:'field_job' \gset
select set_config('request.jwt.claim.sub',:'tech',true);
select is((select count(*) from public.work_orders_needing_follow_up),0::bigint,'technicians have no private review queue');
select set_config('request.jwt.claim.sub',:'manager',true);
select is((select array_agg(id order by id) from public.work_orders_needing_follow_up),
  array[:'due',:'parts',:'held']::uuid[],'a manager cannot review technician-only teams or unteamed equipment');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'field_job',:'field_key'),
  '42501',null,'a manager cannot schedule a known job on another team');
select follow_up_key as due_key from public.work_orders_needing_follow_up where id=:'due' \gset
select follow_up_key as parts_key from public.work_orders_needing_follow_up where id=:'parts' \gset
select ok(public.set_work_order_follow_up(:'org',:'due',:'due_key',now()+interval '2 days'),'set a private review date');
select ok(public.set_work_order_follow_up(:'org',:'parts',:'parts_key',now()+interval '1 day'),'schedule before the threshold');
select follow_up_key as saved_key from public.work_orders_needing_follow_up where id=:'due' \gset
select follow_up_key as waiting_key from public.work_orders_needing_follow_up where id=:'parts' \gset
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'due',:'due_key'),
  '40001',null,'an outdated screen cannot overwrite a newer check');
reset role;
select is((select count(*) from public.notifications where organization_id=:'org'),:'before_alerts'::bigint,
  'reviewing aged work and planning private checks send no alerts');

-- Simulate time passing without a status change, preserving the same run id.
update public.work_order_status_history set changed_at=now()-interval '25 hours' where work_order_id=:'parts';
set local role authenticated;
select ok((select progress_review and parts_state='waiting_for_part' and since_at=now()-interval '25 hours'
  and next_check_at=now()+interval '1 day' and sort_at=next_check_at and not needs_check
  and follow_up_key=:'waiting_key' and due_count=1 from public.work_orders_needing_follow_up where id=:'parts'),
  'age crossing keeps one row, its earliest open reason, current key, private date and scoped count');
select set_config('request.jwt.claim.sub',:'owner',true);
update public.work_orders set description='Edited', assignee_id=:'tech', due_date=now()+interval '1 week' where id=:'due';
insert into public.work_order_notes(work_order_id,author_id,content,is_private)
values (:'due',:'owner','No change to the running clock',true);
select ok(public.record_work_order_milestone(:'org',:'due','viewed'),'record a shop view');
select ok(public.record_work_order_milestone(:'org',:'due','scheduled',now()+interval '1 day'),'record a future visit');
select ok((select progress_review and assignee_id=:'tech' and since_at=now()-interval '24 hours'
  and follow_up_key=:'saved_key' and not needs_check from public.work_orders_needing_follow_up where id=:'due'),
  'editing, assignment, notes, view and visit preserve the running clock and private date');
select ok(public.record_work_order_milestone(:'org',:'parts','parts_received'),'confirm parts on an aged job');
select ok((select progress_review and parts_state is null and since_at=now()-interval '25 hours'
  and needs_check and next_check_at is null from public.work_orders_needing_follow_up where id=:'parts'),
  'receiving parts clears only the parts reason and never hides an aged run');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'parts',:'waiting_key'),
  '40001',null,'a stale parts check cannot defer the remaining progress review');

update public.work_orders set status='assigned' where id=:'due';
update public.work_orders set status='in_progress' where id=:'due';
select is((select count(*) from public.work_orders_needing_follow_up where id=:'due'),0::bigint,
  'a real restart resets the clock even without an intervening hold');
reset role;
update public.work_order_status_history set changed_at=now()-interval '26 hours'
where work_order_id=:'due' and changed_at=now()-interval '24 hours';
update public.work_order_status_history set changed_at=now()-interval '25 hours'
where work_order_id=:'due' and changed_at=now();
set local role authenticated;
select ok((select progress_review and since_at=now()-interval '25 hours' and follow_up_key<>:'saved_key'
  and next_check_at is null and needs_check from public.work_orders_needing_follow_up where id=:'due'),
  'a newly aged run gets a new key and never revives the earlier check');
select throws_ok(format('select public.set_work_order_follow_up(%L,%L,%L)',:'org',:'due',:'saved_key'),
  '40001',null,'a check from the earlier run is invalid even on the same job');
update public.work_orders set status='completed' where id=:'due';
update public.work_orders set status='cancelled' where id=:'parts';
select is((select count(*) from public.work_orders_needing_follow_up where id in (:'due',:'parts')),0::bigint,
  'completion and cancellation remove aged reviews immediately');

-- An online one-person shop accepts directly into In Progress. Its old
-- submission date must not force a premature review on unteamed equipment.
\set solo '81000000-0000-0000-0000-000000000031'
\set loader '81000000-0000-0000-0000-000000000032'
\set repair '81000000-0000-0000-0000-000000000033'
reset role;
insert into public.organizations(id,name) values (:'solo','Solo shop');
insert into public.organization_members(organization_id,user_id,role,status) values (:'solo',:'owner','owner','active');
insert into public.equipment(id,organization_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'loader',:'solo','Loader','Test','450','Run-05','Yard',current_date);
insert into public.work_orders(id,organization_id,equipment_id,created_by,title,description,status,created_date)
values (:'repair',:'solo',:'loader',:'owner','Solo repair','Private','submitted',now()-interval '7 days');
set local role authenticated;
update public.work_orders set status='in_progress', assignee_id=:'owner', acceptance_date=now()
where organization_id=:'solo' and id=:'repair';
select is((select count(*) from public.work_orders_needing_follow_up where organization_id=:'solo'),0::bigint,
  'solo acceptance starts a fresh run even when the request is seven days old');
reset role;
update public.work_order_status_history set changed_at=now()-interval '24 hours'
where work_order_id=:'repair' and old_status='submitted' and new_status='in_progress';
set local role authenticated;
select ok((select progress_review and not since_estimated and since_at=now()-interval '24 hours'
  and assignee_id=:'owner' and team_id is null and due_count=1 from public.work_orders_needing_follow_up where id=:'repair'),
  'the sole owner reviews their own work from its actual start with an independent shop count');
select ok(public.record_work_order_milestone(:'solo',:'repair','part_ordered'),'order parts for the solo repair');
select follow_up_key as solo_key from public.work_orders_needing_follow_up where id=:'repair' \gset
select ok(public.set_work_order_follow_up(:'solo',:'repair',:'solo_key',now()+interval '2 hours'),
  'the sole owner can set a private check');
select ok(public.record_work_order_milestone(:'solo',:'repair','in_shop'),'mark the repair as in-shop work');
select ok((select progress_review and parts_state='part_ordered' and since_at=now()-interval '24 hours'
  and next_check_at=now()+interval '2 hours' and due_count=0 from public.work_orders_needing_follow_up where id=:'repair'),
  'in-shop work preserves the active run, open parts, private check and scoped count');

select * from finish();
rollback;
