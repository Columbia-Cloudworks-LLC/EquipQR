begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '63000000-0000-0000-0000-000000000001'
\set clerk '63000000-0000-0000-0000-000000000002'
\set outsider '63000000-0000-0000-0000-000000000003'
\set org '63000000-aaaa-0000-0000-000000000001'
\set other '63000000-aaaa-0000-0000-000000000002'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('63000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'rental-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'outsider',:'other','admin');

\set deal '63000000-eeee-0000-0000-000000000001'
\set stock '63000000-eeee-0000-0000-000000000002'
\set old '63000000-eeee-0000-0000-000000000003'
\set rent '63000000-eeee-0000-0000-000000000004'
\set unit '63000000-eeee-0000-0000-000000000005'
\set team '63000000-cccc-0000-0000-000000000001'
insert into public.teams(id,name,organization_id) values(:'team','Field',:'org');
insert into public.team_members(user_id,team_id,role) values(:'clerk',:'team','technician');
insert into public.equipment(id,organization_id,team_id,name,serial_number,manufacturer,model,location,installation_date,
  ownership_type,asset_classification,equipment_kind,working_hours) values
  (:'stock',:'org',null,'Stock','SALE-4567','Test','A','Shop',current_date-40,'shop','resale_inventory','off_road',5),
  (:'old',:'org',null,'Customer','FIX-9876','Test','A','Shop',current_date-10,'customer',null,'off_road',0),
  (:'unit',:'org',:'team','Loader','QR-1234','Test','B','Shop',current_date-40,'shop','rental_and_resale','off_road',100);
-- Storage bytes and verification are tested in the private evidence suite.
create function pg_temp.proof(f uuid,k text,caption text default null,expires date default null)
returns uuid language plpgsql as $$
declare d uuid;v uuid:=gen_random_uuid();o uuid:='63000000-aaaa-0000-0000-000000000001';
  u uuid:='63000000-0000-0000-0000-000000000001';
begin
  insert into private_evidence.documents(organization_id,subject,subject_id,subject_name,kind,title,purpose,created_by,assigned_to)
    values(o,case when k in ('ownership','lien','serial_plate') then 'acquisition' else 'rental' end,f,
      'Test',k,'Private file',caption,u,u) returning id into d;
  insert into private_evidence.versions(id,organization_id,document_id,version,content_type,bytes,sha256,expires_on,created_by)
    values(v,o,d,1,case when k in ('serial_plate','rental_photo') then 'image/jpeg' else 'application/pdf' end,
      123,repeat('a',64),expires,u);
  insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note) values(o,d,v,'verify',u,'Checked');
  return v;
end $$;
insert into equipment_trade.files(id,organization_id,equipment_id,existing,stage,intake,proofs)
  values(:'deal',:'org',:'unit',true,'stock',jsonb_build_object('name','Loader','day',current_date-5,'financed','yes'),
    jsonb_build_object('purchase',pg_temp.proof(:'deal','ownership'),'liens',pg_temp.proof(:'deal','lien'),
      'plate',pg_temp.proof(:'deal','serial_plate')));
set local request.jwt.claim.sub=:'owner';
select equipment_trade.bind(f,'acquisition',null) from equipment_trade.files f where id=:'deal';
select equipment_trade.audit(f,'receive') from equipment_trade.files f where id=:'deal';

select jsonb_build_object('id',:'rent','equipment',:'unit') as start \gset
select jsonb_build_object('agreement',pg_temp.proof(:'rent','rental'),
 'liability',pg_temp.proof(:'rent','liability',null,current_date+3),'protection',pg_temp.proof(:'rent','property'),
 'consent',pg_temp.proof(:'rent','rental_consent'),'outFront',pg_temp.proof(:'rent','rental_photo','Dispatch · Front'),
 'outRear',pg_temp.proof(:'rent','rental_photo','Dispatch · Rear'),
 'outAttachments',pg_temp.proof(:'rent','rental_photo','Dispatch · Attachments')) as photos \gset
select pg_temp.proof(:'old','rental') as unrelated \gset
select jsonb_build_object('id',:'rent','confirmed','yes','revision',1) as params \gset
select jsonb_build_object('id',:'deal','revision',1) as trade \gset
select :'params'::jsonb||jsonb_build_object('terms',jsonb_build_object('renter','Private customer','contact','Private phone',
  'operator','Test operator','site','Private address','reference','Signed','rate','daily','coverage','policy',
  'allowance','10','due',(current_date+3)::text,'checked','yes','deposit','500'),
  'outbound',jsonb_build_object('meter','working','hours','110','fuel','95','kit',' H-1, bucket','condition','Good','by','Driver'),
  'proofs',:'photos'::jsonb) as entry \gset
select ok(not has_table_privilege('authenticated','equipment_rental.files','select'),'no raw rental access');
select ok(not has_table_privilege('authenticated','equipment_rental.history','update'),'no direct history changes');
select ok(not has_function_privilege('anon','public.equipment_rental(uuid,text,jsonb)','execute'),'no anonymous register');
set local role authenticated;
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.equipment_rental(%L,''list'')',:'org'),'42501',null,'member cannot list terms');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.equipment_rental(%L,''create'',%L)',:'org',
  jsonb_set(:'start','{equipment}',to_jsonb(:'stock'::text))),'P0001',null,'resale only blocked');
select throws_ok(format('select public.equipment_rental(%L,''create'',%L)',:'org',
  jsonb_set(:'start','{equipment}',to_jsonb(:'old'::text))),'P0001',null,'customer units blocked');
savepoint older;
reset role;
update public.equipment set asset_classification='rental_fleet' where id=:'stock';
set local role authenticated;
select jsonb_set(:'start','{equipment}',to_jsonb(:'stock'::text)) as older \gset
select is(public.equipment_rental(:'org','create',:'older')->>'stage','draft','existing rental fleet without acquisition');
select is(public.equipment_rental(:'org','units',:'older'),'[]'::jsonb,'reserved unit unavailable');
select is(public.equipment_rental(:'org','cancel',:'params'::jsonb||'{"note":"Job cancelled"}'::jsonb)->>'stage','cancelled','cancel reservation');
select is(jsonb_array_length(public.equipment_rental(:'org','units',:'older')),1,'reservation released');
select is(public.equipment_rental(:'org','status',:'older')->>'count','1','machine history remains');
rollback to older;
savepoint sale;
select is(public.equipment_trade(:'org','offer',:'trade')->>'stage','selling','stock available for sale before rental');
select throws_ok(format('select public.equipment_rental(%L,''create'',%L)',:'org',:'start'),'P0001',null,'cannot rent during sale review');
rollback to sale;
select public.equipment_rental(:'org','create',:'start') as draft \gset
select is(:'draft'::jsonb->>'stage','draft','draft reserves unit');
select is(:'draft'::jsonb#>>'{machine,trade}',:'deal','linked purchase');
select is(:'draft'::jsonb#>>'{machine,financed}','true','lender consent required on financed unit');
select throws_ok(format('select public.equipment_rental(%L,''create'',%L)',:'org',:'start'),'P0001',null,'second rental blocked');
select throws_ok(format('select public.equipment_trade(%L,''offer'',%L)',:'org',:'trade'),'P0001',null,'sale blocked');
select throws_ok(format('select public.equipment_rental(%L,''dispatch'',%L)',:'org',:'params'),'P0001',null,'incomplete dispatch blocked');
select throws_ok(format('update public.equipment set asset_classification=''shop_use'' where id=%L',:'unit'),'P0001',null,'use locked');
select is(jsonb_array_length(public.private_evidence(:'org','list',jsonb_build_object('subject','rental','subjectId',:'rent'))->'documents'),
  7,'find rental evidence');
set local request.jwt.claim.sub=:'clerk';
select is(public.equipment_rental(:'org','status',:'start'),'{"stage":"draft"}'::jsonb,'team sees only a generic warning');
set local request.jwt.claim.sub=:'outsider';
select throws_ok(format('select public.equipment_rental(%L,''open'',%L)',:'other',:'params'),'P0001',null,'foreign file isolated');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',
  jsonb_set(:'entry','{proofs,agreement}',to_jsonb(:'unrelated'::text))),'P0001',null,'reject other rental evidence');
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',
  jsonb_set(:'entry','{proofs,outFront}',:'photos'::jsonb->'outRear')),'P0001',null,'cannot substitute another angle');
savepoint expiry;
select isnt(public.equipment_rental(:'org','save',jsonb_set(:'entry','{terms,due}',to_jsonb((current_date+4)::text)))->'holds',
  '[]'::jsonb,'policy must cover full rental');
rollback to expiry;
select isnt(public.equipment_rental(:'org','save',:'entry'::jsonb#-'{proofs,consent}')->'holds','[]'::jsonb,'financing permission required');
rollback to expiry;
select isnt(public.equipment_rental(:'org','save',jsonb_set(:'entry','{outbound,hours}','"97"'))->'holds',
  '[]'::jsonb,'review a reading older than the fleet history');
rollback to expiry;
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',
  jsonb_set(:'entry','{outbound,fuel}','"103"')),'P0001',null,'check fuel range');
select is(public.equipment_rental(:'org','save',:'entry')->'holds','[]'::jsonb,'start record complete');
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',:'entry'),'P0001',null,'stale draft rejected');
savepoint changed;
reset role;
update private_evidence.uses set withdrawn_at=now(),withdrawn_by=:'owner',withdrawal_reason='Invalid' where target_id=:'deal';
set local role authenticated;
select throws_ok(format('select public.equipment_rental(%L,''dispatch'',%L)',:'org',jsonb_set(:'params','{revision}','2')),
  'P0001',null,'withdrawn purchase evidence checked again at dispatch');
rollback to changed;
select public.equipment_rental(:'org','dispatch',jsonb_set(:'params','{revision}','2')) as sent \gset
select is(:'sent'::jsonb->>'stage','out','dispatched');
savepoint second_unit;
reset role;
update public.equipment set asset_classification='rental_fleet' where id=:'stock';
set local role authenticated;
select jsonb_build_object('id',:'old','equipment',:'stock') as second \gset
select public.equipment_rental(:'org','create',:'second') as second_reservation \gset
select jsonb_build_object('id',:'old','revision',1,'terms','{}'::jsonb,'proofs','{}'::jsonb,
  'outbound',jsonb_build_object('kit','  h-1 , GR-6')) as swap \gset
select ok((public.equipment_rental(:'org','save',:'swap')->'holds') ?
  'An attachment is still checked out on another rental.','same attachment cannot leave with a second machine');
select is(jsonb_array_length(public.equipment_rental(:'org','list',jsonb_build_object('equipment',:'unit'))),1,
  'machine rental history excludes other machines');
select is(jsonb_array_length(public.equipment_rental(:'org','list')),2,'office can see both open files');
rollback to second_unit;
select is(:'sent'::jsonb->'warnings','[]'::jsonb,'verified dispatch originals pinned');
select is((select working_hours from public.equipment where id=:'unit'),110::numeric,'reliable meter updates fleet hours');
select throws_ok(format('select public.manage_service_tag(%L,%L,''release'',null,now(),true)',:'unit',:'org'),
  'P0001',null,'rental does not publish service history');
reset role;
insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
 select organization_id,document_id,id,'revoke',:'owner','Policy change' from private_evidence.versions where id=(:'photos'::jsonb->>'liability')::uuid;
set local role authenticated;
select isnt(public.equipment_rental(:'org','open',:'params')->'warnings','[]'::jsonb,'recheck coverage while out');
select :'params'::jsonb||'{"note":"Customer called","revision":3}'::jsonb as calloff \gset
savepoint direct;
select public.equipment_rental(:'org','return',:'calloff') as dropoff \gset
select is(:'dropoff'::jsonb->>'off',:'dropoff'::jsonb->>'returned','direct drop-off is the cutoff when no call received');
select is(:'dropoff'::jsonb->>'pickup',null,'no invented pickup');
rollback to direct;
select public.equipment_rental(:'org','call',:'calloff') as called \gset
select is(:'called'::jsonb->>'stage','called','stop billing and retain custody hold');
select ok(:'called'::jsonb->>'confirmation' like 'OFF-%','call-off confirmation');
select throws_ok(format('select public.equipment_rental(%L,''call'',%L)',:'org',jsonb_set(:'calloff','{revision}','4')),
  'P0001',null,'call-off cannot be reset');
select public.equipment_rental(:'org','pickup',jsonb_set(:'calloff','{revision}','4')) as loaded \gset
select is(:'loaded'::jsonb->>'off',:'called'::jsonb->>'off','pickup preserves billing cutoff');
select public.equipment_rental(:'org','return',jsonb_set(:'calloff','{revision}','5')) as yard \gset
savepoint dispute_check;
select jsonb_build_object('id',:'rent','revision',6,'confirmed','yes','note','Customer disputes damage') as challenge \gset
select public.equipment_rental(:'org','dispute',:'challenge') as disputed \gset
select ok(:'disputed'::jsonb @> '{"depositHold":true,"rerentalHold":true,"stage":"returned"}','receipt preserved with both holds');
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',jsonb_set(:'challenge','{revision}','7')||
  '{"settlement":{"depositNote":"Refunded"}}'::jsonb),'P0001','Review the deposit hold first.','no deposit decision during dispute');
select throws_ok(format('select public.equipment_rental(%L,''clear_deposit'',%L)',:'org',jsonb_set(:'challenge','{revision}','7')-'note'),'P0001',null,'each release requires evidence');
select public.equipment_rental(:'org','clear_deposit',jsonb_set(:'challenge','{revision}','7')||'{"note":"Deposit settled"}'::jsonb) as one_hold \gset
select ok(:'one_hold'::jsonb @> '{"depositHold":false,"rerentalHold":true}','independent readiness hold');
select public.equipment_rental(:'org','clear_rerental',jsonb_set(:'challenge','{revision}','8')||'{"note":"Damage reviewed"}'::jsonb) as cleared \gset
select ok(:'cleared'::jsonb @> '{"depositHold":false,"rerentalHold":false,"history":[{"action":"clear_rerental","note":"Damage reviewed"},{"action":"clear_deposit","note":"Deposit settled"}]}','both decisions recorded');
rollback to dispute_check;
select is(:'yard'::jsonb->>'stage','returned','accept return despite revoked policy');
select is(:'yard'::jsonb->>'off',:'called'::jsonb->>'off','return preserves billing cutoff');
select throws_ok(format('select public.equipment_trade(%L,''offer'',%L)',:'org',:'trade'),'P0001',null,'turnaround still blocks sale');
reset role;
select jsonb_build_object('inFront',pg_temp.proof(:'rent','rental_photo','Return · Front'),
 'inRear',pg_temp.proof(:'rent','rental_photo','Return · Rear'),'inDamage',pg_temp.proof(:'rent','rental_photo','Return · Damage'),
 'inAttachments',pg_temp.proof(:'rent','rental_photo','Return · Attachments')) as back \gset
select jsonb_build_object('id',:'rent','revision',6,'proofs',:'back'::jsonb,
 'inbound',jsonb_build_object('meter','working','hours','126','fuel','45','kit','Bucket, h-2','by','Yard',
   'condition','New leak','damage','yes','ack','declined'),
 'settlement',jsonb_build_object('rent','600','extra','75','tax','80','receipt','Invoice 42','depositNote','Refunded')) as intake \gset
set local role authenticated;
select public.equipment_rental(:'org','save',:'intake') as compared \gset
select is(:'compared'::jsonb#>>'{delta,hours}','16','usage across inspections');
select is(:'compared'::jsonb#>>'{delta,over}','6','time above allowance');
select is(:'compared'::jsonb#>>'{delta,fuel}','50','fuel difference in percentage points');
select is(:'compared'::jsonb#>'{delta,missing}','["H-1"]'::jsonb,'missing attachment');
select is(:'compared'::jsonb#>'{delta,unexpected}','["H-2"]'::jsonb,'unexpected attachment');
select is(:'compared'::jsonb#>>'{proofs,outFront}',:'photos'::jsonb->>'outFront','return cannot replace dispatch photo');
select throws_ok(format('select public.equipment_rental(%L,''close'',%L)',:'org',jsonb_set(:'params','{revision}','7')),
  'P0001',null,'disputed damage cannot silently close');
select public.equipment_rental(:'org','repair',jsonb_set(:'calloff','{revision}','7')||'{"note":"Check hydraulic seal"}'::jsonb) as repair \gset
select :'repair'::jsonb->>'job' as job \gset
select is((select description from public.work_orders where id=:'job'),'Check hydraulic seal','crew sees only approved scope');
select ok((select quickbooks_sync_excluded from public.work_orders where id=:'job'),'no automatic invoice');
select is((select count(*) from public.work_order_costs where work_order_id=:'job'),0::bigint,'no automatic charge');
select throws_ok(format('select public.equipment_rental(%L,''repair'',%L)',:'org',jsonb_set(:'calloff','{revision}','8')),
  'P0001',null,'no accidental duplicate repair');
select jsonb_set(:'intake','{revision}','8')||jsonb_build_object('settlement',(:'intake'::jsonb->'settlement')||
  '{"ready":"yes","payer":"shop","resolution":"Coverage reviewed. Attachment retrieved. Repair checked."}'::jsonb) as ready \gset
select isnt(public.equipment_rental(:'org','save',:'ready')->'holds','[]'::jsonb,'open repair prevents redispatch');
reset role;
update public.work_orders set status='completed',completed_date=now() where id=:'job';
set local role authenticated;
select public.equipment_rental(:'org','close',jsonb_set(:'params','{revision}','9')) as finished \gset
select is(:'finished'::jsonb->>'stage','closed','returned to available stock');
select is(public.equipment_rental(:'org','status',:'start')->>'stage',null,'crew hold clears on close');
select is(jsonb_array_length(public.equipment_rental(:'org','units',:'start')),1,'machine available for the next rental');
select is(public.equipment_rental(:'org','open',:'params')#>>'{settlement,rent}','600','closed rent excludes deposit, tax and extras');
select is(:'finished'::jsonb#>>'{history,0,action}','close','audit retained');
select is((select working_hours from public.equipment where id=:'unit'),126::numeric,'confirmed return hours');
select is((select ownership_type::text from public.equipment where id=:'unit'),'shop','ownership unchanged');
select is((select team_id::text from public.equipment where id=:'unit'),:'team','team unchanged');
select is(public.equipment_trade(:'org','offer',:'trade')->>'stage','selling','reviewed mixed-use unit can be sold');
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',jsonb_set(:'intake','{revision}','10')),
  'P0001',null,'closed inspection immutable');
reset role;
select is((select count(*) from private_evidence.uses where target_id=:'rent' and withdrawn_at is null),11::bigint,'all proof versions linked');
select * from finish();
rollback;
