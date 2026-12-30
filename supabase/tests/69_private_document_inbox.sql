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
-- Link a second record to the same Drive ID using its suggested title.
-- The previous record has a custom title, so the two must behave differently.
reset role;
select is(private_evidence.drive_title('  annual_policy.final.PDF'), 'annual policy.final', 'strip the last extension and replace underscores');
select is(private_evidence.drive_title('___.pdf'), null, 'ignore empty filename stems');
select is(length(private_evidence.drive_title(repeat('a',121)||'.pdf')),120,'Drive titles respect the title limit');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease',
  'batch','[{"id":"test-document","name":"Shop_policy.pdf"}]'::jsonb));
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','create','{"subject":"shop","kind":"liability","title":"Shop policy","driveId":"test-document"}') as policy \gset
select (:'policy'::jsonb->>'id') as policy_id, gen_random_uuid() as version_id \gset
select is(:'policy'::jsonb->>'followDriveTitle','true','suggested title follows Drive');
select is(:'ref'::jsonb->>'followDriveTitle','false','manually named link does not follow');
select public.private_evidence(:'org','create','{"subject":"shop","kind":"liability","title":"Shop policy","driveId":"test-document","followDriveTitle":false}') as pinned \gset
select is(:'pinned'::jsonb->>'followDriveTitle','false','explicitly pinned title wins even on a name match');
reset role;
insert into storage.objects(bucket_id,name,metadata)
values('private-evidence',concat_ws('/',:'org',:'policy_id',:'owner',:'version_id',repeat('a',64)),
  '{"size":1024,"mimetype":"application/pdf"}');
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','upload',jsonb_build_object('id',:'policy_id','revision',1,'versionId',:'version_id',
  'digest',repeat('a',64),'driveId','test-document','expiresOn','2028-12-31')) as saved \gset
select is(:'saved'::jsonb->>'followDriveTitle','true','upload preserves title preference');
reset role;
insert into private_evidence.documents(organization_id,subject,subject_id,subject_name,kind,title,assigned_to,created_by,
  drive_id,drive_folder,follow_drive_title,archived_at)
select shop,'shop',shop,'Shop','other','Unaffected',:'owner',:'owner','test-document',folder,true,archived
from (values (:'other'::uuid,'folder-abcdefgh',null::timestamptz),(:'org','other-folder',null),(:'org','folder-abcdefgh',now())) v(shop,folder,archived);
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','cursor','[]'::jsonb,
  'batch','[{"id":"test-document","name":"Partial.pdf"}]'::jsonb));
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('failure',:'org',jsonb_build_object('lease',:'lease'));
select is((select title from private_evidence.documents where id=:'policy_id'),'Shop policy','incomplete scans cannot rename documents');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is((select title from private_evidence.documents where id=:'policy_id'),'Shop policy','missing file keeps last known title');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','cursor','[]'::jsonb,
  'batch','[{"id":"test-document","name":"Renamed_policy.pdf","path":"Nested/"}]'::jsonb));
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is((select count(*) from private_evidence.documents where title='Unaffected'),3::bigint,'other shops, folders and archived records stay untouched');
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease',
  'batch','[{"id":"test-document","name":"Renamed_policy.pdf"}]'::jsonb));
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','details',jsonb_build_object('id',:'policy_id')) as renamed \gset
select is(:'renamed'::jsonb->>'title','Renamed policy','complete scan updates the saved title by ID');
select is(:'renamed'::jsonb->>'revision','3','repeat scan is a no-op');
select is(:'renamed'::jsonb->'versions',:'saved'::jsonb->'versions','rename preserves every saved version and date');
select is(public.private_evidence(:'org','details',jsonb_build_object('id',:'pinned'::jsonb->>'id'))->>'title','Shop policy','manual name survives scan');
select throws_ok(format('select public.private_evidence(%L,''rename'',%L)',:'org',
  jsonb_build_object('id',:'policy_id','revision',2,'title','Stale')), 'P0001','Reload the current document','stale edit rejected');
select throws_ok(format('select public.private_evidence(%L,''rename'',%L)',:'org',
  jsonb_build_object('id',:'policy_id','revision',3,'title','   ')), 'P0001',null,'blank title rejected');
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.private_evidence(%L,''rename'',%L)',:'org',
  jsonb_build_object('id',:'policy_id','revision',3,'title','Forbidden')), '42501',null,'only shop administrators can rename');
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','rename',jsonb_build_object('id',:'policy_id','revision',3,'title','Office title')) as edited \gset
select is(:'edited'::jsonb->>'followDriveTitle','false','manual edit turns following off');
select is(:'edited'::jsonb#>>'{events,0,action}','rename','manual choice appears in activity');
reset role;
-- Even a temporary filename match must not opt a manual title back in.
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease',
  'batch','[{"id":"test-document","name":"Office title.pdf"}]'::jsonb));
select public.private_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.private_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease',
  'batch','[{"id":"test-document","name":"Final.pdf"}]'::jsonb));
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is(public.private_evidence(:'org','details',jsonb_build_object('id',:'policy_id'))->>'title','Office title','custom title stays pinned through later scans');
select public.private_evidence(:'org','rename',jsonb_build_object('id',:'policy_id','revision',4,'title','Client guess','followDriveTitle',true)) as resumed \gset
select is(:'resumed'::jsonb->>'title','Final','resuming uses the server inventory immediately');
select is(:'resumed'::jsonb->'versions',:'saved'::jsonb->'versions','editing title never creates a version');

select public.private_evidence(:'org','forget_folder');
select is(public.private_evidence(:'org','inbox'),'{}'::jsonb,'disconnect clears indexed metadata');
select is(public.private_evidence(:'org','details',jsonb_build_object('id',:'ref'::jsonb->>'id'))->>'driveId','test-document','filing survives disconnect');
select * from finish();
rollback;
