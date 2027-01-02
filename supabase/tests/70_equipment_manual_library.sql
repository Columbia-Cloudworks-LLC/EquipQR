begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '40000000-0000-0000-0000-000000000001'
\set viewer '40000000-0000-0000-0000-000000000002'
\set outsider '40000000-0000-0000-0000-000000000003'
\set org '40000000-aaaa-0000-0000-000000000001'
\set other '40000000-aaaa-0000-0000-000000000002'
\set team '40000000-bbbb-0000-0000-000000000001'
\set machine '40000000-cccc-0000-0000-000000000001'
\set ticket '40000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('40000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'desk-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,4) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'viewer',:'org','member'),(:'outsider',:'other','admin');
insert into public.teams(id,organization_id,name) values (:'team',:'org','Team A');
insert into public.team_members(team_id,user_id,role) values (:'team',:'viewer','viewer');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','TEST4001','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'ticket',:'org',:'machine','INTERNAL ONLY','Private shop notes',:'owner','medium');

\set tech '40000000-0000-0000-0000-000000000004'
\set part '40000000-dddd-0000-0000-000000000001'
\set customer '40000000-aaaa-0000-0000-000000000006'
\set other_team '40000000-bbbb-0000-0000-000000000002'
\set other_machine '40000000-cccc-0000-0000-000000000002'
insert into public.organization_members(user_id,organization_id,role) values(:'tech',:'org','member');
insert into public.team_members(team_id,user_id,role) values(:'team',:'tech','technician');
insert into public.teams(id,organization_id,name) values(:'other_team',:'org','Restricted crew');
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date)
values (:'other_machine',:'org',:'other_team','Restricted truck','Test','AB','PRIVATE','Yard',current_date);
select :'org'||'/library/'||gen_random_uuid()||'.pdf' as pdf, :'org'||'/library/'||gen_random_uuid()||'.pdf' as v2 \gset
select ok(not has_function_privilege('anon','public.equipment_manuals(uuid,text,jsonb)','execute'),'no anonymous API');
select ok(not has_function_privilege('authenticated','public.manual_drive_worker(text,uuid,jsonb)','execute'),'worker is service-only');
insert into public.google_workspace_credentials(organization_id,domain,refresh_token,access_token_expires_at,connected_email)
  values(:'org','equipqr.test','fixture',now(),'desk-1@equipqr.test') returning id as credential \gset
select public.manual_drive_worker('connect',:'org',jsonb_build_object('actor',:'owner','credential',:'credential',
  'folder','manual_folder_01','name','Manuals','recursive',true,'automatic',false));
select is(public.manual_drive_worker('due',null,'{}'),'[]'::jsonb,'automatic scans off by default');
select ok(not exists(select from private_evidence.inboxes where organization_id=:'org'),'no private document inventory changes');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select is(public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[{"id":"safety-file-01"}]'::jsonb)),
  'true'::jsonb,'worker commits approved folder');
select is(public.manual_drive_worker('file',:'org','{"id":"safety-file-01"}')->>'folder','manual_folder_01','approved root');
set local role authenticated;
set local request.jwt.claim.sub = :'owner';
-- Compare the same Drive inventory before and after another admin deletes a
-- copy. A different PDF with an identical document count must not mask a change.
select public.equipment_manuals(:'org','inbox')->>'catalogStamp' as before_copy \gset
select is(:'before_copy',public.equipment_manuals(:'org','catalog')->>'catalogStamp','empty catalog marker matches the folder');
select is(public.equipment_manuals(:'org','inbox','{"statusOnly":true}')->>'catalogStamp',:'before_copy','lightweight status includes the catalog marker');
select :'org'||'/library/'||gen_random_uuid()||'.pdf' as temp_pdf \gset
insert into storage.objects(bucket_id,name,metadata) values
  ('equipment-manuals',:'temp_pdf','{"size":512,"mimetype":"application/pdf"}');
select public.equipment_manuals(:'org','create',jsonb_build_object(
  'name','Folder copy','category','manual','driveId','safety-file-01','path',:'temp_pdf','hash',repeat('f',64)))#>>'{}' as temp_doc \gset
select public.equipment_manuals(:'org','catalog')->>'catalogStamp' as with_copy \gset
select isnt(:'with_copy'::text,:'before_copy'::text,'creation changes the marker');
select is(:'with_copy',public.equipment_manuals(:'org','inbox')->>'catalogStamp','folder and catalog report the same marker');
-- A second admin submits a create that already lost the shop lock. Its
-- uploaded object is distinct from the registered version and never published.
savepoint competing;
reset role;
insert into public.organization_members(user_id,organization_id,role) values(:'outsider',:'org','admin');
set local role authenticated;
set local request.jwt.claim.sub = :'owner';
select public.equipment_manuals(:'org','assign',jsonb_build_object('id',:'temp_doc','attach',array[:'machine']));
select public.equipment_manuals(:'org','inbox','{"statusOnly":true}')->>'catalogStamp' as one_link \gset
select isnt(:'one_link'::text,:'with_copy'::text,'a link changes the marker without a new version');
set local request.jwt.claim.sub = :'outsider';
select :'org'||'/library/'||gen_random_uuid()||'.pdf' as unused \gset
insert into storage.objects(bucket_id,name,metadata) values
  ('equipment-manuals',:'unused','{"size":512,"mimetype":"application/pdf"}');
-- The same open editor can add links across unrelated assignment revisions.
-- These are stale requests without a catalog refresh between the two saves.
savepoint editor_additions;
select jsonb_build_object('id',:'temp_doc','attach',array[:'other_machine'],
  'expectedVersion',1,'expectedExclusions','[]'::jsonb) as additions \gset
select is(public.equipment_manuals(:'org','add_links',:'additions'),to_jsonb(:'temp_doc'::uuid),
  'an independent addition succeeds after a peer saved another link');
select is(public.equipment_manuals(:'org','catalog')->'documents'->0->'assignments',
  jsonb_build_object(:'machine',false,:'other_machine',false),'both editor additions are present');
select is(jsonb_array_length(public.equipment_manuals(:'org','catalog')->'documents'->0->'versions'),1,
  'editing attachments creates no version');
select throws_ok(format('select public.equipment_manuals(%L,''add_links'',%L)',:'org',
  :'additions'::jsonb||jsonb_build_object('attach',array[gen_random_uuid()::text])),
  'P0001','Check selected equipment','editor additions enforce the shop equipment check');
select public.equipment_manuals(:'org','assign',jsonb_build_object('id',:'temp_doc','detach',array[:'other_machine']));
select throws_ok(format('select public.equipment_manuals(%L,''add_links'',%L)',:'org',:'additions'),
  'P0001','Manual changed. Refresh the library and review again.','a stale add cannot undo a new exclusion');
select is(public.equipment_manuals(:'org','catalog')->'documents'->0->'assignments'->>:'other_machine','true',
  'the exclusion survived the stale request');
select is(public.equipment_manuals(:'org','add_links',:'additions'::jsonb||
  jsonb_build_object('expectedExclusions',array[:'other_machine'])),to_jsonb(:'temp_doc'::uuid),
  'an admin who saw the exclusion may intentionally reattach');
rollback to editor_additions;
savepoint editor_publication;
select public.equipment_manuals(:'org','publish',jsonb_build_object('id',:'temp_doc','revision',2,'path',:'unused','hash',repeat('e',64)));
select throws_ok(format('select public.equipment_manuals(%L,''add_links'',%L)',:'org',:'additions'),
  'P0001','Manual changed. Refresh the library and review again.','publication invalidates an older attachment draft');
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'other_machine')),'[]'::jsonb,
  'a rejected add never exposes the new edition to the other crew');
rollback to editor_publication;
select jsonb_build_object('name','Competing title','category','other','driveId','safety-file-01',
  'path',:'unused','hash',repeat('f',64),'mergeAssignments',true,'attach',array[:'machine',:'other_machine']) as competing \gset
select throws_ok(format('select public.equipment_manuals(%L,''create'',%L)',:'org',
  :'competing'::jsonb-'mergeAssignments'),'P0001','PDF already saved. Refresh and use the library copy.','legacy create still reports a conflict');
select throws_ok(format('select public.equipment_manuals(%L,''create'',%L)',:'org',
  :'competing'::jsonb||'{"driveId":"different_source"}'::jsonb),'P0001',null,'same bytes from another source never merge');
select throws_ok(format('select public.equipment_manuals(%L,''create'',%L)',:'org',
  :'competing'::jsonb||jsonb_build_object('hash',repeat('a',64))),'23505',null,'different PDF on this source never merges');
select throws_ok(format('select public.equipment_manuals(%L,''create'',%L)',:'org',
  :'competing'::jsonb||jsonb_build_object('attach',array[:'other_machine',gen_random_uuid()::text])),
  'P0001','Check selected equipment','invalid merge rejects all links');
select is(public.equipment_manuals(:'org','inbox')->>'catalogStamp',:'one_link','failed attempts leave the catalog unchanged');
savepoint separate_sets;
select is(public.equipment_manuals(:'org','create',:'competing'::jsonb||jsonb_build_object('attach',array[:'other_machine'])),
  jsonb_build_object('alreadyApproved',:'temp_doc','added',1),'disjoint selections merge without a second submit');
select is(public.equipment_manuals(:'org','catalog')->'documents'->0->'assignments',
  jsonb_build_object(:'machine',false,:'other_machine',false),'separate selections are both linked');
rollback to separate_sets;
savepoint automatic_match;
select public.equipment_manuals(:'org','edit',jsonb_build_object('id',:'temp_doc','revision',2,'name','Folder copy',
  'category','manual','models','[{"make":"Test","model":"AB"}]'::jsonb,'automatic',true));
select is(public.equipment_manuals(:'org','create',:'competing'),jsonb_build_object('alreadyApproved',:'temp_doc','added',0),
  'automatic coverage counts as already assigned');
select is(public.equipment_manuals(:'org','catalog')->'documents'->0->'assignments',jsonb_build_object(:'machine',false),
  'an automatic match stays rule-based');
rollback to automatic_match;
select is(public.equipment_manuals(:'org','create',:'competing'),jsonb_build_object('alreadyApproved',:'temp_doc','added',1),
  'overlap adds only the new selection to the approved copy');
select public.equipment_manuals(:'org','catalog') as merged \gset
select isnt(:'merged'::jsonb->>'catalogStamp',:'one_link','merge changes the marker');
select is(:'merged'::jsonb->'documents'->0->'assignments',jsonb_build_object(:'machine',false,:'other_machine',false),
  'both admins keep their selections');
select is(jsonb_array_length(:'merged'::jsonb->'documents'),1,'one document');
select is(:'merged'::jsonb->'documents'->0->>'name','Folder copy','original title retained');
select is(jsonb_array_length(:'merged'::jsonb->'documents'->0->'versions'),1,'no second version');
select is(:'merged'::jsonb->'documents'->0->'versions'->0->>'path',:'temp_pdf','only the original upload is registered');
select is(public.equipment_manuals(:'org','create',:'competing'),jsonb_build_object('alreadyApproved',:'temp_doc','added',0),
  'replaying a completed approval is idempotent');
select is(public.equipment_manuals(:'org','inbox','{"statusOnly":true}')->>'catalogStamp',:'merged'::jsonb->>'catalogStamp',
  'retry leaves the assignment revision unchanged');
set local request.jwt.claim.sub = :'owner';
select public.equipment_manuals(:'org','forget_folder');
select is(public.equipment_manuals(:'org','inbox','{"statusOnly":true}')->>'catalogStamp',:'merged'::jsonb->>'catalogStamp',
  'status still detects assignment changes after disconnect');
rollback to competing;
select public.equipment_manuals(:'org','delete',jsonb_build_object('id',:'temp_doc','revision',1));
select is(public.equipment_manuals(:'org','inbox')->>'catalogStamp',:'before_copy','deletion invalidates the marker without rescanning Drive');
select public.equipment_manuals(:'org','create',jsonb_build_object(
  'name','Another link','category','manual','driveId','sample_link_02'))#>>'{}' as replacement \gset
select isnt(public.equipment_manuals(:'org','inbox')->>'catalogStamp',:'with_copy','replacement with the same count has a different marker');
select public.equipment_manuals(:'org','delete',jsonb_build_object('id',:'replacement','revision',1));
insert into storage.objects(bucket_id,name,metadata) values
('equipment-manuals',:'pdf','{"size":2048,"mimetype":"application/pdf"}'),
('equipment-manuals',:'v2','{"size":16384,"mimetype":"application/pdf"}');
select public.equipment_manuals(:'org','create',jsonb_build_object('name','Hydraulics','category','manual',
  'driveId','source_0123456','hash',repeat('a',64),'path',:'pdf','attach',array[:'machine']))#>>'{}' as doc \gset
select is(public.equipment_manuals(:'org','catalog')->'documents'->0->>'automatic','false','new manual requires review');
select is(jsonb_array_length(public.equipment_manuals(:'org','catalog')->'machines'),2,'admin can review both teams');
select public.equipment_manuals(:'org','edit',jsonb_build_object('id',:'doc','revision',2,'name','Hydraulics',
  'category','manual','models','[{"make":"Test","model":"AB"}]'::jsonb));
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'other_machine')),'[]'::jsonb,'rules default to review');
select public.equipment_manuals(:'org','edit',jsonb_build_object('id',:'doc','revision',3,'name','Hydraulics',
  'category','manual','models','[{"make":"Test","model":"AB"}]'::jsonb,'automatic',true));
select is(jsonb_array_length(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'other_machine'))),1,'opt in applies model');
reset role;
insert into public.equipment(organization_id,name,manufacturer,model,serial_number,location,installation_date)
  select :'org','Unit '||n,'TEST','ab','M-'||n,'Yard',current_date from generate_series(1,200) n;
select jsonb_agg(id) as bulk from public.equipment where serial_number like 'M-%' and organization_id=:'org' \gset
select count(*) as matches from public.equipment e join manual_library.documents d on manual_library.assigned(d,e)
  where d.id=:'doc' \gset
select is(:'matches'::int,202,'future matches across the fleet');
set local role authenticated;
set local request.jwt.claim.sub = :'owner';
select public.equipment_manuals(:'org','assign',jsonb_build_object('id',:'doc','attach',:'bulk'::jsonb,'detach',array[:'other_machine']));
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'other_machine')),'[]'::jsonb,'exclusions win');
select throws_ok(format('select public.equipment_manuals(%L,''assign'',%L)',:'org',
  jsonb_build_object('id',:'doc','attach',array[:'other_machine',gen_random_uuid()::text])),'P0001',null,'invalid selection fails as a unit');
select public.equipment_manuals(:'org','catalog')->>'catalogStamp' as before_publish \gset
select public.equipment_manuals(:'org','publish',jsonb_build_object('id',:'doc','revision',5,'hash',repeat('b',64),'path',:'v2'));
select isnt(public.equipment_manuals(:'org','inbox')->>'catalogStamp',:'before_publish','approval changes the catalog marker');
select is(jsonb_array_length(public.equipment_manuals(:'org','catalog')->'documents'->0->'versions'),2,'previous version retained');
select throws_ok(format('select public.equipment_manuals(%L,''delete'',%L)',:'org',
  jsonb_build_object('id',:'doc','revision',6)),'P0001',null,'linked documents cannot be deleted');
-- A picked copy and a Drive link are not missing just because they are absent
-- from a folder. Only a previous completed scan can establish membership.
reset role;
insert into manual_library.documents(organization_id,title,category,drive_id) values
  (:'org','Reference only','other','drive_link_only');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is(public.equipment_manuals(:'org','inbox')->'missing','[]'::jsonb,'no warning for a picker source outside the folder');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch',
  '[{"id":"source_0123456"},{"id":"drive_link_only"}]'::jsonb));
select is(public.equipment_manuals(:'org','inbox','{"statusOnly":true}')->'items','[]'::jsonb,'library status omits the folder inventory');
select is(jsonb_array_length(public.equipment_manuals(:'org','inbox')->'items'),2,'full scan inventory still available');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb,'cursor','next'));
select is(public.equipment_manuals(:'org','inbox')->'missing','[]'::jsonb,'partial scan cannot mark a source missing');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('failure',:'org',jsonb_build_object('lease',:'lease'));
select is(public.equipment_manuals(:'org','inbox')->'missing','[]'::jsonb,'failed scan cannot mark a source missing');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is(public.equipment_manuals(:'org','inbox')->'missing',jsonb_build_array(:'doc'::uuid),'empty scan flags only the approved copy');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch',
  jsonb_build_array(jsonb_build_object('id','replacement_001','name','Hydraulics','hash',repeat('b',64)))));
select is(public.equipment_manuals(:'org','inbox','{"statusOnly":true}')->'missing',jsonb_build_array(:'doc'::uuid),
  'same content under a different file ID does not clear a missing source');
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine'))->0->>'path',:'v2','latest copy retained while missing');
set local role authenticated;
set local request.jwt.claim.sub = :'tech';
select throws_ok(format('select public.equipment_manuals(%L,''inbox'',''{"statusOnly":true}'')',:'org'),'42501',null,'crew cannot read source status');
select ok(not (public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine'))->0 ? 'missing'),'no source status in crew list');
select ok(not (public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine'))->0 ? 'catalogStamp'),'no catalog marker in crew list');
set local request.jwt.claim.sub = :'outsider';
select throws_ok(format('select public.equipment_manuals(%L,''inbox'')',:'org'),'42501',null,'other shop admin cannot read source status');
reset role;
set local request.jwt.claim.sub = :'owner';
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','cursor','next',
  'batch','[{"id":"source_0123456","name":"renamed.pdf"}]'::jsonb));
select is(public.equipment_manuals(:'org','inbox')->'missing',jsonb_build_array(:'doc'::uuid),'partial scan does not clear a missing source');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is(public.equipment_manuals(:'org','inbox')->'missing','[]'::jsonb,'restored ID on an earlier page clears warning on completion');
select public.manual_drive_worker('claim',:'org','{}')->>'lease' as lease \gset
select public.manual_drive_worker('commit',:'org',jsonb_build_object('lease',:'lease','batch','[]'::jsonb));
select is(public.equipment_manuals(:'org','inbox')->'missing',jsonb_build_array(:'doc'::uuid),'later disappearance is reported again');
select public.manual_drive_worker('connect',:'org',jsonb_build_object('actor',:'owner','credential',:'credential',
  'folder','manual_folder_02','name','Other folder','recursive',false,'automatic',false));
select is(public.equipment_manuals(:'org','inbox')->'missing','[]'::jsonb,'replacing the folder resets source history');
delete from manual_library.documents where organization_id=:'org' and drive_id='drive_link_only';
set local role authenticated;
set local request.jwt.claim.sub = :'tech';
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine'))->0->>'path',:'v2','assigned crew reads latest');
select ok(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine'))::text not like '%source_0123456%','copy hides Drive identity');
select throws_ok(format('select public.equipment_manuals(%L,''catalog'')',:'org'),'42501',null,'no catalog for crew');
select is((select count(*) from storage.objects where name in (:'v2',:'pdf')),1::bigint,'crew can only download current PDF');
set local request.jwt.claim.sub = :'viewer';
select is((select count(*) from storage.objects where name=:'v2'),0::bigint,'viewer denied');
set local request.jwt.claim.sub = :'outsider';
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine')),'[]'::jsonb,'other organization denied');
set local request.jwt.claim.sub = :'owner';
select public.equipment_manuals(:'org','assign',jsonb_build_object('id',:'doc','detach',array[:'machine']));
set local request.jwt.claim.sub = :'tech';
select is((select count(*) from storage.objects where name=:'v2'),0::bigint,'detaching last accessible machine revokes read');
reset role;
select is((select count(*) from manual_library.assignments where manual_id=:'doc' and not excluded),200::bigint,'other links retained');
-- Older open tabs still upload directly under the equipment id.
select :'org'||'/'||:'other_machine'||'/'||gen_random_uuid()||'--manual--Late upload.pdf' as legacy,
       :'org'||'/'||:'machine'||'/'||gen_random_uuid()||'--schematic--Field.pdf' as field \gset
set local role authenticated;
set local request.jwt.claim.sub = :'owner';
insert into storage.objects(bucket_id,name,metadata) values
  ('equipment-manuals',:'legacy','{"size":222}'),('equipment-manuals',:'field','{"size":333}');
set local request.jwt.claim.sub = :'tech';
select is(public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'machine'))->0->>'path',
  :'field','assigned crew can see a late upload before the first admin visit');
set local request.jwt.claim.sub = :'owner';
select is(jsonb_array_length(public.equipment_manuals(:'org','catalog')->'documents'),3,'catalog registers remaining old uploads');
select is(jsonb_array_length(public.equipment_manuals(:'org','catalog')->'documents'),3,'legacy registration is idempotent');
select public.equipment_manuals(:'org','list',jsonb_build_object('equipment',:'other_machine'))->0->>'id' as archived \gset
select public.manage_service_tag(:'other_machine',:'org','release',null,now()-interval '1 week',true);
select is((select d->'released'->0->>'id' from jsonb_array_elements(public.equipment_manuals(:'org','catalog')->'documents') d
  where d->>'id'=:'archived'),:'other_machine','released attachments are visible to the admin');
select throws_ok(format('select public.equipment_manuals(%L,''assign'',%L)',:'org',
  jsonb_build_object('id',:'archived','attach',array[:'other_machine'])),'P0001',null,'released record cannot receive a new attachment');
select public.equipment_manuals(:'org','assign',jsonb_build_object('id',:'archived','detach',array[:'other_machine']));
select is(public.equipment_manuals(:'org','delete',jsonb_build_object('id',:'archived','revision',2)),
  'true'::jsonb,'admin can detach and delete the last released assignment');
select is(jsonb_array_length(public.equipment_manuals(:'org','catalog')->'documents'),2,'queued deletion cannot reappear on refresh');
reset role;
select * from finish();
rollback;
