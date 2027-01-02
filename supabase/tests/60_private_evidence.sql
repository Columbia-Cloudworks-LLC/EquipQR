begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '60000000-0000-0000-0000-000000000001'
\set clerk '60000000-0000-0000-0000-000000000002'
\set outsider '60000000-0000-0000-0000-000000000003'
\set org '60000000-aaaa-0000-0000-000000000001'
\set other '60000000-aaaa-0000-0000-000000000002'
\set team '60000000-bbbb-0000-0000-000000000001'
\set hidden '60000000-bbbb-0000-0000-000000000002'
\set ticket '60000000-dddd-0000-0000-000000000001'
\set second '60000000-dddd-0000-0000-000000000002'
\set third '60000000-dddd-0000-0000-000000000003'
\set customer '60000000-eeee-0000-0000-000000000001'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('60000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'paper-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'outsider',:'other','admin');
insert into public.customers(id,organization_id,name,quickbooks_customer_id,quickbooks_display_name)
  values(:'customer',:'org','Customer','101','Paying company');
insert into public.teams(id,organization_id,name,customer_id) values (:'team',:'org','Team A',:'customer'),(:'hidden',:'org','Team B',null);
\set machine '60000000-2222-4000-8000-000000000001'
\set job '60000000-2222-4000-8000-000000000002'
\set item_ver '60000000-cccc-0000-0000-000000000001'
\set alternate '60000000-2222-4000-8000-000000000003'
\set paper '60000000-2222-4000-8000-000000000004'
insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'machine',:'org',:'team','Loader','Test','ZX','TEST5901','Yard',current_date-500,249);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'job',:'org',:'machine','Replace pump','Shop notes',:'owner','medium');

insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,location,installation_date,working_hours)
values (:'alternate',:'org',:'hidden','Roller','Test','ZX','TEST6002','Yard',current_date-100,20);
insert into repair_desk.slips(id,organization_id,created_by,team_id,reserved_job,paper,state)
values (:'paper',:'org',:'owner',:'team',:'job',jsonb_build_object('reference','Sample visit','equipmentId',:'machine'),'draft');
insert into public.team_members(team_id,user_id,role) values(:'team',:'clerk','viewer');
select ok(not has_function_privilege('anon','public.private_evidence(uuid,text,jsonb)','execute'),'anonymous access denied');
select ok(not has_table_privilege('authenticated','private_evidence.versions','select'),'no direct files or metadata');
select ok(not has_table_privilege('authenticated','private_evidence.events','update'),'reviews cannot be rewritten');
select ok(not has_table_privilege('authenticated','public.evidence_notices','insert'),'notices only through managed actions');
select is((select public from storage.buckets where id='private-evidence'),false,'private bucket');
select jsonb_build_object('subject','equipment','subjectId',:'machine','kind','payoff','title','Example lender',
  'purpose','Before release','neededBy','2027-01-01') as request \gset
select jsonb_build_object('subject','ticket','subjectId',:'job') as context \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.private_evidence(%L,''create'',%L)',:'org',
  jsonb_set(:'request','{subjectId}',to_jsonb(:'other'::text))),'P0001',null,'reject a foreign machine');
select throws_ok(format('select public.private_evidence(%L,''create'',%L)',:'org',
  :'request'::jsonb||jsonb_build_object('assignedTo',:'clerk')),'P0001',null,'reviewer must be active admin');
select public.private_evidence(:'org','create',:'request') as doc \gset
select :'doc'::jsonb->>'id' as doc_id \gset
select is(:'doc'::jsonb->>'version','0','request exists before first upload');
select is(public.private_evidence(:'org','list',:'context')#>>'{documents,0,id}',:'doc_id','job finds machine evidence');
select is(public.private_evidence(:'org','subjects','{"subject":"equipment","search":"TEST59"}')->0->>'id',:'machine','subject search');
select jsonb_build_object('id',:'doc_id','revision',1,'note','Please verify') as params \gset
select is(public.private_evidence(:'org','flag',:'params')->>'flagged','true','notice requested');
set local request.jwt.claim.sub=:'clerk';
select is((select count(*) from public.evidence_notices where subject_id=:'machine'),1::bigint,'field role sees generic notice');
select throws_ok(format('select public.private_evidence(%L,''details'',%L)',:'org',:'params'),'42501',null,'viewer cannot see details');
select throws_ok(format('select public.private_evidence(%L,''list'')',:'org'),'42501',null,'viewer cannot list');
set local request.jwt.claim.sub=:'outsider';
select is((select count(*) from public.evidence_notices where subject_id=:'machine'),0::bigint,'other shop cannot see notice');
select throws_ok(format('select public.private_evidence(%L,''details'',%L)',:'other',:'params'),'P0001',null,'other admin cannot open document');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.private_evidence(%L,''clear'',%L)',:'org',:'params'),'P0001',null,'stale version conflict');
select (:'params'::jsonb||jsonb_build_object('revision',2,'versionId',:'second','digest',repeat('0',64),'validFrom','2026-01-01',
  'expiresOn','2026-12-31','terms','Unit only')) as upload \gset
select throws_ok(format('select public.private_evidence(%L,''upload'',%L)',:'org',:'upload'),'P0001',null,'no fabricated upload');
reset role;
insert into storage.objects(bucket_id,name,metadata)
select 'private-evidence',concat_ws('/',:'org',:'doc_id',:'owner',version_id,repeat('0',64)),
  '{"size":1048576,"mimetype":"application/pdf"}'
from (values(:'second'),(:'third')) versions(version_id);
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is((select count(*) from storage.objects where bucket_id='private-evidence'),0::bigint,'no browser bucket read even for owners');
select is(public.private_evidence(:'org','upload',:'upload')#>>'{versions,0,version}','1','file uploaded as v1');
select (:'params'::jsonb||:'context'::jsonb||jsonb_build_object('revision',3,'versionId',:'second',
  'usedOn','2026-06-01','note','Receipt attached')) as pin \gset
select throws_ok(format('select public.private_evidence(%L,''link'',%L)',:'org',:'pin'),'P0001',null,'cannot use pending copy');
select is(public.private_evidence(:'org','verify',:'pin')->>'decision','verify','review exact copy');
select jsonb_set(:'pin','{revision}','4') as verified \gset
select throws_ok(format('select public.private_evidence(%L,''link'',%L)',:'org',
  jsonb_set(:'verified','{usedOn}','"2027-01-01"')),'P0001',null,'reject use after expiry');
select throws_ok(format('select public.private_evidence(%L,''link'',%L)',:'org',
  jsonb_set(:'verified','{usedOn}','"2025-12-31"')),'P0001',null,'reject use before effective date');
select is(public.private_evidence(:'org','link',:'verified')#>>'{uses,0,version}','1','pin exact reviewed copy');
select (:'upload'::jsonb||jsonb_build_object('revision',5,'versionId',:'third')) as renewal \gset
select is(public.private_evidence(:'org','upload',:'renewal')->>'decision',null,'replacement requires fresh review');
select is(public.private_evidence(:'org','list',:'context')#>>'{documents,0,linked,0,version}','1','renewal preserves prior use');
select is(public.private_evidence(:'org','download',:'verified')->>'path',concat_ws('/',:'org',:'doc_id',:'owner',:'second',repeat('0',64)),'original version still retrievable');
select is(public.private_evidence(:'org','reject',jsonb_set(:'renewal','{revision}','6'))->>'decision','reject','record rejected replacement');
select is(public.private_evidence(:'org','revoke',jsonb_set(:'verified','{revision}','7'))#>>'{uses,0,revoked}','true','prior use flags revocation');
select throws_ok(format('select public.private_evidence(%L,''archive'',%L)',:'org',
  jsonb_set(:'params','{revision}','8')),'P0001',null,'clear notice explicitly before archiving');
select is(public.private_evidence(:'org','clear',jsonb_set(:'params','{revision}','8'))->>'flagged','false','clear notice');
select is(public.private_evidence(:'org','archive',jsonb_set(:'params','{revision}','9'))->>'archived','true','retire without deletion');
select is(jsonb_array_length(public.private_evidence(:'org','details',:'params')->'versions'),2,'archive retains versions');
select is((select count(*) from public.evidence_notices where subject_id=:'machine'),0::bigint,'team notice cleared');
select is(public.private_evidence(:'org','overview',:'context')#>>'{0,revoked}','true','archiving does not conceal revoked links');
select ok(not ((public.private_evidence(:'org','overview',:'context')->0) ?| array['title','purpose','assignedName','id']),
  'no descriptive metadata on work order');
reset role;
insert into public.organization_members(user_id,organization_id,role) values(:'outsider',:'org','admin');
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select jsonb_build_object('subject','paper','subjectId',:'paper','title','Private slip copy','kind','purchase_order') as slip \gset
select public.private_evidence(:'org','create',:'slip')->>'id' as slip_doc \gset
select jsonb_build_object('id',:'slip_doc','revision',1,'assignedTo',:'outsider') as paper_params \gset
select throws_ok(format('select public.private_evidence(%L,''assign'',%L)',:'org',:'paper_params'),'P0001',null,'paper reviewer must be owner');
set local request.jwt.claim.sub=:'outsider';
select throws_ok(format('select public.private_evidence(%L,''details'',%L)',:'org',:'paper_params'),'P0001',null,'admin cannot retrieve owner-only records');
select throws_ok(format('select public.private_evidence(%L,''overview'',%L)',:'org',:'slip'),'42501',null,'admin cannot open paper overview');
select is(jsonb_array_length(public.private_evidence(:'org','list')->'documents'),1,'admin list excludes owner-only documents');
select is(public.private_evidence(:'org','subjects','{"subject":"customer"}')->0->>'id',:'customer','admin can search customers');
select jsonb_build_object('subject','customer','subjectId',:'customer','title','Resale','kind','resale') as cert \gset
select public.private_evidence(:'org','create',:'cert')->>'id' as cert_doc \gset
select public.private_evidence(:'org','create','{"subject":"shop","title":"Shop coverage","kind":"liability"}')->>'id' as shop_doc \gset
select is(public.private_evidence(:'org','list',:'context')#>>'{documents,0,id}',:'cert_doc','work order finds payer certificate, unrelated shop files omitted');
reset role;
insert into storage.objects(bucket_id,name,metadata)
select 'private-evidence',concat_ws('/',:'org',document,:'outsider',v,repeat('1',64)),
  '{"size":512,"mimetype":"application/pdf"}'
from (values(:'cert_doc',:'ticket'),(:'shop_doc',:'item_ver')) files(document,v);
set local role authenticated;
set local request.jwt.claim.sub=:'outsider';
select jsonb_build_object('id',:'cert_doc','versionId',:'ticket','revision',1,'digest',repeat('1',64),
  'reviewOn','2027-02-01','note','Reviewed') as cert_upload \gset
select public.private_evidence(:'org','upload',:'cert_upload') as result \gset
select public.private_evidence(:'org','verify',jsonb_set(:'cert_upload','{revision}','2')) as result \gset
select jsonb_set(:'cert_upload','{revision}','3')||jsonb_build_object('usedOn','2027-01-31') as cert_use \gset
select throws_ok(format('select public.private_evidence(%L,''link'',%L)',:'org',
  :'cert_use'::jsonb||jsonb_build_object('subject','equipment','subjectId',:'alternate')),'P0001',null,'reject unrelated machine even in same shop');
select throws_ok(format('select public.private_evidence(%L,''link'',%L)',:'org',
  :'cert_use'::jsonb||:'context'::jsonb||'{"usedOn":"2027-02-01"}'::jsonb),'P0001',null,'review cutoff blocks new use');
select is(public.private_evidence(:'org','link',:'cert_use'::jsonb||:'context'::jsonb)#>>'{uses,0,id}',:'job','admin can pin customer certificate to the job');
set local request.jwt.claim.sub=:'owner';
select is(public.private_evidence(:'org','link',jsonb_set(:'cert_use','{revision}','4')||:'slip'::jsonb)#>>'{uses,0,id}',:'paper','owner can pin same certificate to saved paper');
set local request.jwt.claim.sub=:'outsider';
select is(jsonb_array_length(public.private_evidence(:'org','details',:'cert_use')->'uses'),1,'paper link stays private on shared document');
select (:'cert_upload'::jsonb||jsonb_build_object('id',:'shop_doc','versionId',:'item_ver')) as policy_upload \gset
select public.private_evidence(:'org','upload',:'policy_upload') as result \gset
select public.private_evidence(:'org','verify',jsonb_set(:'policy_upload','{revision}','2')) as result \gset
select is(public.private_evidence(:'org','link',jsonb_set(:'policy_upload','{revision}','3')||:'context'::jsonb||
  '{"usedOn":"2027-01-31"}'::jsonb)#>>'{uses,0,id}',:'job','shop policy can be explicitly linked');
select is(public.private_evidence(:'org','list',:'context')#>>'{documents,0,id}',:'shop_doc','linked shop policy visible on this job');
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','details',:'cert_use')#>>'{uses,0,useId}' as pin_id \gset
select jsonb_build_object('id',:'cert_doc','revision',5,'useId',:'pin_id','note','Correct the visit date') as correction \gset
set local request.jwt.claim.sub=:'outsider';
select throws_ok(format('select public.private_evidence(%L,''withdraw'',%L)',:'org',:'correction'),'P0001',null,'admin cannot withdraw owner-only use');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.private_evidence(%L,''withdraw'',%L)',:'org',:'correction'::jsonb-'note'),'P0001',null,'withdrawal requires a reason');
select public.private_evidence(:'org','withdraw',:'correction') as amended \gset
select is(:'amended'::jsonb#>>'{uses,0,withdrawalReason}','Correct the visit date','keep the reason and original use');
select is(:'amended'::jsonb#>>'{uses,0,usedOn}','2027-01-31','preserve original date');
select is(:'amended'::jsonb->>'decision','verify','a correction does not revoke the file');
select is((select jsonb_array_length(x->'linked') from jsonb_array_elements(public.private_evidence(:'org','list',:'slip')->'documents') x
  where x->>'id'=:'cert_doc'),0,'withdrawn link is no longer active on the visit');
select is((select jsonb_array_length(x->'linked') from jsonb_array_elements(public.private_evidence(:'org','list',:'context')->'documents') x
  where x->>'id'=:'cert_doc'),1,'work order still uses the certificate');
select throws_ok(format('select public.private_evidence(%L,''withdraw'',%L)',:'org',
  jsonb_set(:'correction','{revision}','6')),'P0001',null,'cannot rewrite a past withdrawal');
select public.private_evidence(:'org','link',jsonb_set(:'cert_use','{revision}','6')||:'slip'::jsonb||
  '{"usedOn":"2027-01-25"}'::jsonb) as corrected \gset
select is(jsonb_array_length(:'corrected'::jsonb->'uses'),3,'corrected link added alongside original history');
select is(:'corrected'::jsonb#>>'{uses,0,usedOn}','2027-01-25','corrected use has the new date');
select public.private_evidence(:'org','create',:'request')->>'id' as notice_a \gset
select public.private_evidence(:'org','create',:'request')->>'id' as notice_b \gset
select public.private_evidence(:'org','flag',jsonb_set(:'params','{id}',to_jsonb(:'notice_a'::text))) as result \gset
select public.private_evidence(:'org','flag',jsonb_set(:'params','{id}',to_jsonb(:'notice_b'::text))) as result \gset
select public.private_evidence(:'org','clear',jsonb_set(:'params','{revision}','2')||jsonb_build_object('id',:'notice_a')) as result \gset
select is((select count(*) from public.evidence_notices where subject_id=:'machine'),1::bigint,'second active request keeps the notice visible');
select public.private_evidence(:'org','clear',jsonb_set(:'params','{revision}','2')||jsonb_build_object('id',:'notice_b')) as result \gset
select is((select count(*) from public.evidence_notices where subject_id=:'machine'),0::bigint,'last clearance hides the notice');
reset role;
insert into public.work_order_equipment(work_order_id,equipment_id,is_primary) values(:'job',:'alternate',false);
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','create',jsonb_set(:'request','{subjectId}',to_jsonb(:'alternate'::text)))->>'id' as second_machine_doc \gset
select ok(exists(select from jsonb_array_elements(public.private_evidence(:'org','list',:'context')->'documents') x
  where x->>'id'=:'second_machine_doc'),'multi-unit job includes documents for secondary equipment');
select ok(not exists(select from jsonb_array_elements(public.private_evidence(:'org','list',:'slip')->'documents') x
  where x->>'id'=:'second_machine_doc'),'paper for the primary machine excludes secondary machine files');

-- Reopening a draft uses the same active author and shop on every device.
reset role;
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,priority)
values(:'third',:'org',:'alternate','Warranty rework','Second job',:'owner','medium');
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select :'org'||'/'||:'owner'||'/'||:'ticket' as path \gset
insert into storage.objects(bucket_id,name,user_metadata) values
  ('paperwork-drafts',:'path','{"originalName":"original.pdf","mixed":true}');
select is(public.private_evidence(:'org','drafts')->0->>'name','original.pdf','owner reopens private original');
select is(public.private_evidence(:'org','drafts')->0->>'mixed','true','split state retained');
select jsonb_build_object('id',:'ticket','reviewed','yes',
  'paid',jsonb_build_object('job',:'job','excerpt','Approved pump work'),
  'rework',jsonb_build_object('job',:'third','excerpt','No charge for roller rework')) as split \gset
set local request.jwt.claim.sub=:'outsider';
select is((select count(*) from storage.objects where name=:'path'),0::bigint,'another admin cannot open the original');
select is(public.private_evidence(:'org','drafts'),'[]'::jsonb,'no original metadata shown to another admin');
select throws_ok(format('select public.private_evidence(%L,%L,%L)',:'org','split_draft',:'split'),
  '42501',null,'only the author can split the draft');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.private_evidence(%L,%L,%L)',:'org','split_draft',
  jsonb_set(:'split','{rework,job}',to_jsonb(:'job'::text))),'P0001',null,'require separate destinations');
select is(public.private_evidence(:'org','split_draft',:'split'),'true'::jsonb,'reviewed split succeeds');
select is(public.private_evidence(:'org','drafts')->0->>'split','true','both excerpts marked as filed');
select throws_ok(format('select public.private_evidence(%L,%L,%L)',:'org','split_draft',:'split'),
  '23505',null,'a retry cannot create duplicate records');
reset role;
select is((select count(*) from private_evidence.documents where organization_id=:'org' and
  ((subject_id=:'job' and kind='repair_approval' and purpose='Approved pump work')
   or (subject_id=:'third' and kind='warranty' and purpose='No charge for roller rework'))),2::bigint,'reviewed excerpt saved to each job');
select is((select count(*) from public.work_order_costs where work_order_id in (:'job',:'third')),0::bigint,'no automatic billing');
select * from finish();
rollback;
