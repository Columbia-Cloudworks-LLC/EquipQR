begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
select ok(not exists(select from (values('anon'),('authenticated'),('service_role')) as r(name)
  where has_function_privilege(name,'private_evidence.schedule_scan()','execute')), 'client and API roles cannot invoke the scheduler');
select is((select command from cron.job where jobname='private-document-inbox'),
  'select private_evidence.schedule_scan()', 'the private Drive job calls the dedicated helper');
\set owner '68000000-0000-0000-0000-000000000001'
\set clerk '68000000-0000-0000-0000-000000000002'
\set org '68000000-aaaa-0000-0000-000000000001'
\set other '68000000-aaaa-0000-0000-000000000002'
insert into auth.users(id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('68000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'inbox-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,2) n;
insert into public.organizations(id,name) values(:'org','Inbox shop'),(:'other','Other shop');
insert into public.organization_members(user_id,organization_id,role)
  values(:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'clerk',:'other','admin');
insert into public.google_workspace_credentials(organization_id,domain,refresh_token,access_token_expires_at,connected_email)
  values(:'org','equipqr.test','fixture',now(),'inbox-1@equipqr.test') returning id as credential \gset
select ok(not has_function_privilege('authenticated','public.private_drive_worker(text,uuid,jsonb)','execute'),'worker is service-only');
select ok(not has_table_privilege('authenticated','private_evidence.inboxes','select'),'no direct folder access');
select throws_ok(format('select public.private_drive_worker(''authorize'',%L,%L)',:'org',jsonb_build_object('actor',:'clerk')),
  'P0001',null,'another person cannot approve the connection');
select is(public.private_drive_worker('authorize',:'org',jsonb_build_object('actor',:'owner')),to_jsonb(:'credential'::text),'connected admin can approve');
select public.private_drive_worker('connect',:'org',jsonb_build_object('actor',:'owner','credential',:'credential',
  'folder','folder-abcdefgh','name','Inbox','recursive',true,'automatic',true));
-- pg_net only dispatches after commit. Exercise the actual queue with fixture
-- values in this rolled-back transaction, without contacting a provider.
select throws_ok('select private_evidence.schedule_scan()', 'P0001',
  'Document sync needs the project URL and a scheduler credential in Vault', 'missing scheduler settings fail visibly');
do $$
begin
  perform vault.create_secret('https://inbox-fixture.supabase.co/', 'supabase_url');
  perform vault.create_secret('fixture-public', 'paperwork_anon_key');
end $$;
select private_evidence.schedule_scan();
select id as gateway_challenge from private_evidence.scan_challenges where via_gateway \gset
select ok(exists(select from net.http_request_queue
  where url='https://inbox-fixture.supabase.co/functions/v1/sync-private-drive'
    and headers->>'Authorization'='Bearer fixture-public'
    and convert_from(body,'UTF8')::jsonb=jsonb_build_object('challenge',:'gateway_challenge'::uuid)),
  'preview dispatch uses the configured gateway credential and only the inbox challenge');
select throws_ok(format('select public.private_drive_worker(''due'',null,%L)',jsonb_build_object('challenge',:'gateway_challenge')),
  'P0001','Invalid scheduler challenge','a gateway challenge cannot use the service path');
select is(public.private_drive_worker('due_gateway',null,jsonb_build_object('challenge',:'gateway_challenge'))->>0,
  :'org','the preview scheduler receives due work');
select throws_ok(format('select public.private_drive_worker(''due_gateway'',null,%L)',jsonb_build_object('challenge',:'gateway_challenge')),
  'P0001','Invalid scheduler challenge','a preview challenge can be used only once');
insert into private_evidence.scan_challenges(via_gateway,expires) values(true,now()-interval '1 second') returning id as expired \gset
select throws_ok(format('select public.private_drive_worker(''due_gateway'',null,%L)',jsonb_build_object('challenge',:'expired')),
  'P0001','Invalid scheduler challenge','expired challenges cannot return work');

do $$ begin perform vault.create_secret('fixture-service','service_role_key'); end $$;
select private_evidence.schedule_scan();
select id as challenge from private_evidence.scan_challenges where not via_gateway \gset
select ok(exists(select from net.http_request_queue
  where url='https://inbox-fixture.supabase.co/functions/v1/sync-private-drive'
    and headers->>'Authorization'='Bearer fixture-service'
    and convert_from(body,'UTF8')::jsonb=jsonb_build_object('challenge',:'challenge'::uuid)),
  'the service credential retains priority when configured');
select throws_ok(format('select public.private_drive_worker(''due_gateway'',null,%L)',jsonb_build_object('challenge',:'challenge')),
  'P0001','Invalid scheduler challenge','a service challenge cannot use the gateway path');
select is(public.private_drive_worker('due',null,jsonb_build_object('challenge',:'challenge'))->>0,:'org','scheduled source');
select throws_ok(format('select public.private_drive_worker(''due'',null,%L)',jsonb_build_object('challenge',:'challenge')),
  'P0001',null,'cannot reuse a challenge');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select is(public.private_drive_worker('claim',:'org','{}'),'null'::jsonb,'no overlapping scans');
select is(public.private_drive_worker('commit',:'org',jsonb_build_object('lease',gen_random_uuid(),'batch','[]'::jsonb)),
  'false'::jsonb,'stale worker cannot publish');
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','cursor','[]'::jsonb,
  'batch','[{"id":"test-document","parent":"folder-abcdefgh","hash":"a"}]'::jsonb));
select is(public.private_drive_worker('file',:'org','{"id":"test-document"}'),null,'partial scans are private');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is(public.private_drive_worker('file',:'org','{"id":"test-document"}')->>'hash','a','complete scan visible');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('failure',:'org',jsonb_build_object('lease',:'lease'));
set local role authenticated;
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.private_evidence(%L,''inbox'')',:'org'),'42501',null,'member cannot see folder names');
select is(public.private_evidence(:'other','inbox'),'{}'::jsonb,'other shop sees no metadata');
set local request.jwt.claim.sub=:'owner';
select is(public.private_evidence(:'org','inbox')#>>'{items,0,id}','test-document','failed refresh retains last inventory');
select ok(public.private_evidence(:'org','catalog')->'records' @> jsonb_build_array(jsonb_build_object('subjectId',:'org')),'own records available');
select ok(not (public.private_evidence(:'org','catalog')->'records' @> jsonb_build_array(jsonb_build_object('subjectId',:'other'))),'catalog is scoped');
select public.private_evidence(:'org','remember_folder',jsonb_build_object('subject','shop','subjectId',:'org',
  'folder','folder-abcdefgh','parent','folder-abcdefgh'));
select is(public.private_evidence(:'org','inbox')#>>'{rules,folder-abcdefgh,subjectId}',:'org','folder mapping persisted');
select public.private_evidence(:'org','create','{"title":"Link","subject":"shop","kind":"other","driveId":"test-document"}') as ref \gset
select is(:'ref'::jsonb->>'version','0','a Drive link creates no verified proof');
select is(public.private_evidence(:'org','details',jsonb_build_object('id',:'ref'::jsonb->>'id'))->>'driveId','test-document','URL saved privately');
select throws_ok(format('select public.private_evidence(%L,''create'',%L)',:'org',
  '{"title":"Invalid","subject":"shop","kind":"other","driveId":"https://example.com"}'),'23514',null,'reject raw links');
select public.private_evidence(:'org','forget_folder');
select is(public.private_evidence(:'org','inbox'),'{}'::jsonb,'disconnect clears indexed metadata');
select is(public.private_evidence(:'org','details',jsonb_build_object('id',:'ref'::jsonb->>'id'))->>'driveId','test-document','filing survives disconnect');
select * from finish();
rollback;
