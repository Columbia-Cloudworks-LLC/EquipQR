-- pg_net dispatches only on commit. Roll back both the fixtures and the requests.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select ok(not exists (
  select from (values ('anon'), ('authenticated'), ('service_role')) as roles(name)
  where has_function_privilege(name, 'public.invoke_queue_worker()', 'execute')
    or has_table_privilege(name, 'maintenance.file_removal_challenges', 'select,insert,update,delete')
), 'only the scheduler issues cleanup challenges');
select ok(not has_function_privilege('anon', 'public.consume_file_removal_challenge(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.consume_file_removal_challenge(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.consume_file_removal_challenge(uuid)', 'execute'),
  'only the worker can redeem a challenge through the API');

do $$
begin
  perform vault.create_secret('https://cleanup-fixture.supabase.co/', 'supabase_url');
  perform vault.create_secret('fixture-gateway', 'paperwork_anon_key');
end $$;
select public.invoke_queue_worker();
select is_empty($$select from net.http_request_queue
  where url='https://cleanup-fixture.supabase.co/functions/v1/queue-worker'$$,
  'idle preview sends no requests');

insert into public.pending_file_removals(bucket,path) values ('equipment-manuals','fixture/library/manual.pdf');
select public.invoke_queue_worker();
select id as cleanup from maintenance.file_removal_challenges \gset
select ok(exists(select from net.http_request_queue
  where url='https://cleanup-fixture.supabase.co/functions/v1/queue-worker'
    and headers->>'Authorization'='Bearer fixture-gateway'
    and convert_from(body,'UTF8')::jsonb = jsonb_build_object('challenge', :'cleanup'::uuid)),
  'a queued removal dispatches only a challenge, without paths or job payloads');
insert into private_evidence.scan_challenges(via_gateway) values(true) returning id as drive \gset
select ok(not public.consume_file_removal_challenge(:'drive'), 'Drive scan challenges cannot authorize cleanup');
select ok(public.consume_file_removal_challenge(:'cleanup'), 'a fresh cleanup challenge works');
select ok(not public.consume_file_removal_challenge(:'cleanup'), 'a consumed challenge cannot be reused');
insert into maintenance.file_removal_challenges(expires) values (clock_timestamp() - interval '1 second')
  returning id as expired \gset
select ok(not public.consume_file_removal_challenge(:'expired'), 'expired challenges cannot be used');

do $$ begin perform vault.create_secret('fixture-service', 'service_role_key'); end $$;
select public.invoke_queue_worker();
select is_empty('select from maintenance.file_removal_challenges', 'service dispatch prunes expired challenges and creates none');
select ok(exists(select from net.http_request_queue
  where url='https://cleanup-fixture.supabase.co/functions/v1/queue-worker'
    and headers->>'Authorization'='Bearer fixture-service' and convert_from(body,'UTF8')::jsonb = '{}'),
  'service dispatch still takes precedence when both credentials are present');
delete from public.pending_file_removals where bucket='equipment-manuals' and path='fixture/library/manual.pdf';
select public.invoke_queue_worker();
select is((select count(*) from net.http_request_queue
  where url='https://cleanup-fixture.supabase.co/functions/v1/queue-worker'
    and headers->>'Authorization'='Bearer fixture-service'), 2::bigint,
  'the full service worker still runs with no pending removals');
select * from finish();
rollback;
