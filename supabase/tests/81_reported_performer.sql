-- A single owner can record a paper job without assigning it to themselves.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

\set org '80000000-0000-0000-0000-000000000001'
\set owner '80000000-0000-0000-0000-000000000002'
\set machine '80000000-0000-0000-0000-000000000003'
\set other '80000000-0000-0000-0000-000000000004'
\set second '80000000-0000-0000-0000-000000000005'
insert into auth.users(id,email,role,aud,raw_user_meta_data) values
  (:'owner','report-owner@example.test','authenticated','authenticated','{"name":"Owner"}'),
  (:'second','report-second@example.test','authenticated','authenticated','{"name":"Second"}');
insert into public.organizations(id,name) values (:'org','Service shop');
insert into public.organization_members(organization_id,user_id,role,status) values
  (:'org',:'owner','owner','active'),(:'org',:'second','member','pending');
insert into public.equipment(id,organization_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'machine',:'org','Loader','Test','450','Paper-01','Yard',current_date);

select is((select member_count::int from public.organizations where id=:'org'),1,'only the owner is active');
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner',true);
select gen_random_uuid() as op, jsonb_build_object(
  'p_equipment_id', :'machine', 'p_title', 'Repair', 'p_description', 'Service sheet',
  'p_priority','medium', 'p_status', 'completed', 'p_historical_start_date', '2026-12-20T12:00:00Z',
  'p_completed_date','2026-12-20T12:00:00Z','p_has_pm',true,'p_pm_status','completed',
  'p_pm_completion_date','2026-12-20T12:00:00Z','p_pm_checklist_data','[{"id":"oil","completed":true}]'::jsonb,
  'p_timeline_events','[{"new_status":"completed","reported_performer":"  Lee  "}]'::jsonb) as body \gset
select public.record_historical_once(:'org',:'op',:'body') as answer \gset
select ok((:'answer'::jsonb->>'success')::boolean,'can record a name ' || coalesce(:'answer'::jsonb->>'error',''));
select (:'answer'::jsonb->>'work_order_id') as job \gset
select is(public.record_historical_once(:'org',:'op',:'body')->>'work_order_id',:'job','retry preserves one job');
select ok((select is_historical and status='completed' and assignee_id is null and created_by=:'owner'
  from public.work_orders where id=:'job'), 'recorder is not assigned');
select ok((select completed_by is null and created_by=:'owner' from public.preventative_maintenance where work_order_id=:'job'),
  'the person recording PM is not credited with performing it');
select ok((select old_status is null and new_status='completed' and changed_by=:'owner'
  and metadata->>'reported_performer'='Lee' and is_historical_creation
  from public.work_order_status_history where work_order_id=:'job'), 'one service date records the name and actual actor');
select ok((public.replace_historical_work_order_timeline(:'job',:'org',
  '[{"new_status":"completed","changed_at":"2026-12-21T12:00:00Z"}]',false)->>'success')::boolean,
  'the recorded service date remains editable');
select is((select metadata->>'reported_performer' from public.work_order_status_history where work_order_id=:'job'),
  'Lee','correcting a date preserves the reported name');
select ok((public.record_historical_once(:'org',gen_random_uuid(),jsonb_set(:'body',
  '{p_timeline_events,0,reported_performer}', '"Unknown"'))->>'success')::boolean,'explicit unknown is accepted');
select ok(not (public.record_historical_once(:'org',gen_random_uuid(),jsonb_set(:'body',
  '{p_timeline_events,0,reported_performer}', '"  "'))->>'success')::boolean,'empty names are not unknown');
select ok(not (public.record_historical_once(:'org',gen_random_uuid(),:'body'::jsonb ||
  jsonb_build_object('p_assignee_id',:'owner'))->>'success')::boolean,'a name cannot coexist with an account');
select ok(not (public.record_historical_once(:'org',gen_random_uuid(),:'body'::jsonb ||
  jsonb_build_object('p_equipment_id',:'other'))->>'success')::boolean,'equipment must belong to the shop');
reset role;
update public.organization_members set status='active' where organization_id=:'org' and user_id=:'second';
select is((select member_count::int from public.organizations where id=:'org'),2,'joining updates the active count');
select ok((select assignee_id is null and created_by=:'owner' from public.work_orders where id=:'job'),
  'adding a member preserves historical attribution');
update public.organization_members set status='inactive' where organization_id=:'org' and user_id=:'second';
select is((select member_count::int from public.organizations where id=:'org'),1,'deactivation restores one active member');
select * from finish();
rollback;
