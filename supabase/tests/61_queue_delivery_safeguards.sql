-- All queue changes are rolled back. Use the disposable local stack only.
begin;
select no_plan();

select ok(not has_function_privilege(role_name, rpc, 'execute'), role_name || ' cannot execute ' || rpc)
from (values ('anon'), ('authenticated')) roles(role_name)
cross join (values ('public.monitoring_queue_health()'),
  ('public.archive_expired_queue_message(text,bigint,integer)')) f(rpc);
select ok(has_function_privilege('service_role', 'public.monitoring_queue_health()', 'execute'),
  'the monitor can read aggregate health');

-- Isolate fixture ages from seed data and include delayed and leased work.
update pgmq.q_notifications set vt = now() + interval '1 hour';
update pgmq.q_exports set vt = now() + interval '1 hour';
select is((select count(*) from public.monitoring_queue_health()
  where oldest_visible_age_seconds is null), 2::bigint, 'empty visible queues have no age');

select pgmq_public.send('notifications', '{}'::jsonb, 0) as fresh_id \gset
select pgmq_public.send('notifications', '{}'::jsonb, 0) as old_id \gset
select pgmq_public.send('notifications', '{}'::jsonb, 3600) as hidden_id \gset
update pgmq.q_notifications set enqueued_at = now() - interval '3 days' where msg_id = :hidden_id;
update pgmq.q_notifications set enqueued_at = now() - interval '2 hours' where msg_id = :old_id;
select ok((select oldest_visible_age_seconds between 7200 and 7260 from public.monitoring_queue_health()
  where queue_name = 'notifications'), 'monitor excludes invisible older work');
select is(public.archive_expired_queue_message('notifications', :fresh_id, 0), 'unchanged', 'fresh work stays queued');
select is(public.archive_expired_queue_message('notifications', :old_id, 1), 'unchanged', 'a superseded attempt cannot archive');
select archived_24h as before_archive from public.monitoring_queue_health() where queue_name = 'notifications' \gset
set local role service_role;
select is(public.archive_expired_queue_message('notifications', :old_id, 0), 'archived', 'unread stale push is archived');
select is(public.archive_expired_queue_message('notifications', :old_id, 0), 'unchanged', 'duplicate expiry is harmless');
select is((select archived_24h from public.monitoring_queue_health() where queue_name = 'notifications'),
  :before_archive::bigint + 1, 'recent archives count increases exactly once');
reset role;

create temporary table cases as
select scenario, gen_random_uuid() as job, gen_random_uuid() as org, u.user_id as actor, null::bigint as msg
from (values ('pending'), ('processing'), ('completed'), ('other-org'), ('duplicate'), ('broken')) f(scenario)
cross join (select user_id from public.organization_members where role = 'owner' and status = 'active' limit 1) u;
insert into public.organizations(id, name) select org, 'Test ' || scenario from cases;
insert into public.organization_members(user_id, organization_id, role, status)
  select actor, org, 'admin', 'active' from cases;
update cases set msg = (select pgmq_public.send('exports', jsonb_build_object(
  'export_log_id', job, 'organization_id', case when scenario = 'other-org' then gen_random_uuid() else org end,
  'user_id', actor, 'report_type', 'equipment'), 0));
update pgmq.q_exports set enqueued_at = now() - interval '25 hours', read_ct = 1
  where msg_id in (select msg from cases);
insert into public.export_request_log(id, organization_id, user_id, report_type, status, job_mode, delivery, pgmq_msg_id, started_at)
  select job, org, actor, 'equipment',
    case when scenario in ('processing', 'completed') then scenario else 'pending' end, 'async', 'storage',
    case when scenario = 'duplicate' then -1 else msg end,
    case when scenario = 'processing' then now() end
  from cases;
select is((select count(*) from cases), 6::bigint, 'all isolated export fixtures were created');
select ok((select oldest_visible_age_seconds >= 90000 from public.monitoring_queue_health()
  where queue_name = 'exports'), 'stalled export queue is visible');

select is(public.archive_expired_queue_message('exports', msg, 1),
  case when scenario = 'processing' then 'processing' else 'archived' end,
  'expiry disposition for ' || scenario) from cases where scenario <> 'broken';
select is(l.status, case when scenario = 'pending' then 'failed'
  when scenario in ('completed', 'processing') then scenario else 'pending' end,
  'preserve unrelated and claimed jobs for ' || scenario)
from cases c join public.export_request_log l on l.id = c.job;
select ok(exists(select 1 from pgmq.q_exports q join cases c on c.msg = q.msg_id
  where scenario = 'processing'), 'active worker keeps its message');
select is((select count(*) from pgmq.a_exports a join cases c on c.msg = a.msg_id), 4::bigint,
  'expired messages kept for investigation');
select set_config('request.jwt.claim.sub', (select actor::text from cases limit 1), true);
select is(public.get_export_job_status(job)->>'errorMessage', 'Export expired. Run it again.',
  'requester sees a clear retry instruction') from cases where scenario = 'pending';

-- A concurrent completion already persisted before expiry must win.
update public.export_request_log set status = 'completed' where id = (select job from cases where scenario = 'processing');
select is(public.archive_expired_queue_message('exports', msg, 1), 'archived',
  'completed message can be archived on retry') from cases where scenario = 'processing';
select is((select status from public.export_request_log where id = (select job from cases where scenario = 'processing')),
  'completed', 'retry preserves completion');

create function pg_temp.reject_archive() returns trigger language plpgsql as $$
begin raise exception 'simulated archive failure'; end;
$$;
create trigger fail_test_archive before insert on pgmq.a_exports for each row execute function pg_temp.reject_archive();
select throws_ok(format('select public.archive_expired_queue_message(''exports'', %s, 1)', msg),
  'P0001', 'simulated archive failure', 'archive errors abort expiry') from cases where scenario = 'broken';
select ok(exists(select 1 from public.export_request_log l join cases c on c.job = l.id
  join pgmq.q_exports q on q.msg_id = c.msg where scenario = 'broken' and l.status = 'pending'),
  'rollback preserves both the pending job and its queued message');
select * from finish();
rollback;
