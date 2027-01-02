begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '64000000-0000-0000-0000-000000000001'
\set clerk '64000000-0000-0000-0000-000000000002'
\set outsider '64000000-0000-0000-0000-000000000003'
\set org '64000000-aaaa-0000-0000-000000000001'
\set other '64000000-aaaa-0000-0000-000000000002'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('64000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'haul-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'outsider',:'other','admin');

\set deal '64000000-eeee-0000-0000-000000000001'
\set stock '64000000-eeee-0000-0000-000000000002'
\set old '64000000-eeee-0000-0000-000000000003'
\set rent '64000000-eeee-0000-0000-000000000004'
\set unit '64000000-eeee-0000-0000-000000000005'
\set team '64000000-cccc-0000-0000-000000000001'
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
declare d uuid;v uuid:=gen_random_uuid();o uuid:='64000000-aaaa-0000-0000-000000000001';
  u uuid:='64000000-0000-0000-0000-000000000001';
begin
  insert into private_evidence.documents(organization_id,subject,subject_id,subject_name,kind,title,purpose,created_by,assigned_to)
    values(o,case when k in ('ownership','lien','serial_plate','sale_bill') then 'acquisition' when k in ('load_photo','delivery_photo','freight_invoice','lading','gate_pass','carrier_cover','haul_permit','delivery_receipt','transport_exception') then 'transport' else 'rental' end,f,
      'Test',k,'Private file',caption,u,u) returning id into d;
  insert into private_evidence.versions(id,organization_id,document_id,version,content_type,bytes,sha256,expires_on,created_by)
    values(v,o,d,1,case when k in ('serial_plate','rental_photo','load_photo','delivery_photo') then 'image/jpeg' else 'application/pdf' end,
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

\set haul '64000000-bbbb-0000-0000-000000000001'
\set pick '64000000-bbbb-0000-0000-000000000002'
\set incoming '64000000-bbbb-0000-0000-000000000003'
\set movement '64000000-bbbb-0000-0000-000000000004'

create function pg_temp.transport_files(trip uuid)
returns jsonb language sql as $$
  select jsonb_object_agg(k,pg_temp.proof(trip,k)) from unnest(array['lading','load_photo','haul_permit','gate_pass',
    'carrier_cover','delivery_photo','delivery_receipt','freight_invoice','transport_exception']) k
$$;
select pg_temp.transport_files(:'haul') as outgoing,pg_temp.transport_files(:'pick') as collecting,
  pg_temp.transport_files(:'movement') as paper,pg_temp.proof(:'haul','haul_permit',null,current_date-1) as expired \gset
select jsonb_build_object('reference','BOL-12','method','carrier','driver','Private driver','phone','Private phone',
  'truck','TR-1','carrier','Private carrier','authority','QA-123','origin','East yard','originCity','Austin','originState','TX',
  'destination','Gate 4','city','Dallas','state','TX','contact','Private contact','permit','required','gate','yes',
  'checked','yes','condition','Good at loadout','weight','45600','width','94','height','125','length','440',
  'start',to_char(now(),'YYYY-MM-DD"T"HH24:MI:SS"Z"'),'due',to_char(now()+interval '1 day','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'billing','rebill','estimate','210','route','Checked route') as route \gset
select jsonb_build_object('receiver','Customer','condition','As loaded','damage','no','ack','signed','cost','200',
  'charge','230','invoice','F123','serial','QR-1234','kit','bucket,H-1','reviewed','yes') as receipt \gset
create function pg_temp.action(target uuid,revision int,source_revision int default 0)
returns jsonb language sql as $$
  select jsonb_build_object('id',target,'revision',revision,'sourceRevision',source_revision,'confirmed','yes','note','Checked load')
$$;
create function pg_temp.load(target uuid,plan jsonb,papers jsonb,revision int default 1)
returns jsonb language sql as $$
  select pg_temp.action(target,revision)||jsonb_build_object('plan',plan,'proofs',
    papers-array['delivery_photo','delivery_receipt','freight_invoice','transport_exception'])
$$;
create function pg_temp.unload(target uuid,rev int,receipt jsonb,papers jsonb)
returns jsonb language sql as $$
  select pg_temp.action(target,rev)||jsonb_build_object('receipt',receipt,'proofs',
    papers-array['haul_permit','lading','load_photo','carrier_cover','gate_pass'])
$$;
grant execute on function pg_temp.action(uuid,int,int),pg_temp.load(uuid,jsonb,jsonb,int),pg_temp.unload(uuid,int,jsonb,jsonb) to authenticated;
select ok(not has_table_privilege('authenticated','equipment_transport.trips','select'),'no direct manifest access');
select ok(not has_table_privilege('authenticated','equipment_transport.events','insert'),'no fabricated history');
select ok(not has_function_privilege('anon','public.equipment_transport(uuid,text,jsonb)','execute'),'no anonymous trips');
select jsonb_build_object('source',:'unit','leg','move','sourceRevision',0,'id',:'movement') as move \gset
select jsonb_build_object('equipment',:'unit') as focus \gset
set local role authenticated;
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.equipment_transport(%L,''list'')',:'org'),'42501',null,'technician cannot list loads');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.equipment_transport(%L,''create'',%L)',:'org',
  jsonb_set(:'move','{source}',to_jsonb(:'old'::text))),'P0001',null,'no customer units in shop moves');
select is(jsonb_array_length(public.equipment_transport(:'org','sources',:'focus')),1,'eligible existing unit');
select public.equipment_transport(:'org','create',:'move') as booking \gset
select is(:'booking'::jsonb->>'stage','planned','shop move created');
select is(public.equipment_transport(:'org','sources',:'focus'),'[]'::jsonb,'no repeat reservation');
select throws_ok(format('select public.equipment_rental(%L,''create'',%L)',:'org',:'start'),'P0001',null,'move blocks rental');
select throws_ok(format('select public.equipment_trade(%L,''offer'',%L)',:'org',:'trade'),'P0001',null,'move blocks sale');
select throws_ok(format('update public.equipment set asset_classification=''shop_use'' where id=%L',:'unit'),'P0001',null,'move freezes classification');
set local request.jwt.claim.sub=:'clerk';
select is(public.equipment_transport(:'org','status',:'focus'),'{"stage":"planned"}'::jsonb,'crew sees a stage only');
set local request.jwt.claim.sub=:'outsider';
select is(public.equipment_transport(:'other','list'),'[]'::jsonb,'other shop has no route data');
select throws_ok(format('select public.equipment_transport(%L,''open'',%L)',:'other',:'move'),'P0001',null,'no foreign access');
set local request.jwt.claim.sub=:'owner';
select is(public.equipment_transport(:'org','cancel',pg_temp.action(:'movement',1))->>'stage','cancelled','cancel unused trip');
select throws_ok(format('select public.equipment_transport(%L,''save'',%L)',:'org',pg_temp.action(:'movement',2)),
  'P0001',null,'cancelled plan immutable');
select public.equipment_rental(:'org','create',:'start') as reservation \gset
select public.equipment_rental(:'org','save',:'entry') as booked \gset
select jsonb_build_object('id',:'haul','source',:'rent','leg','delivery','sourceRevision',2) as delivery \gset
select throws_ok(format('select public.equipment_transport(%L,''create'',%L)',:'org',jsonb_set(:'delivery','{sourceRevision}','1')),
  'P0001',null,'stale source rejected');
select public.equipment_transport(:'org','create',:'delivery') as order_ \gset
select is(:'order_'::jsonb#>>'{manifest,serial}','QR-1234','copied machine serial');
select is(:'order_'::jsonb#>>'{plan,destination}','Private address','jobsite prefilled');
select throws_ok(format('select public.equipment_rental(%L,''dispatch'',%L)',:'org',pg_temp.action(:'rent',2)),'P0001',null,
  'direct dispatch cannot bypass transport checks');
select throws_ok(format('select public.equipment_rental(%L,''save'',%L)',:'org',
  jsonb_set(jsonb_set(:'entry','{revision}','2'),'{terms,site}','"Other site"')),'P0001',null,'cannot silently swap jobsite');
select throws_ok(format('select public.equipment_transport(%L,''depart'',%L)',:'org',pg_temp.action(:'haul',1,2)),
  'P0001',null,'missing documents block departure');
select throws_ok(format('select public.equipment_transport(%L,''save'',%L)',:'org',
  pg_temp.load(:'haul',:'route',:'collecting')),'P0001',null,'no substituting another trip evidence');
select public.equipment_transport(:'org','save',pg_temp.load(:'haul',:'route',
  jsonb_set(:'outgoing','{haul_permit}',to_jsonb(:'expired'::text)))) as lapsed \gset
select ok((:'lapsed'::jsonb->'holds')?'Evidence · haul_permit','expired permit held');
select throws_ok(format('select public.equipment_transport(%L,''save'',%L)',:'org',pg_temp.load(:'haul',:'route',:'outgoing')),
  'P0001',null,'stale trip rejected');
select public.equipment_transport(:'org','save',pg_temp.load(:'haul',:'route',:'outgoing',2)) as loaded \gset
select is(:'loaded'::jsonb->'holds','[]'::jsonb,'ready for dispatch');
select public.equipment_transport(:'org','depart',pg_temp.action(:'haul',3,2)) as rolling \gset
select is(:'rolling'::jsonb->>'stage','moving','handoff captured');
select is(public.equipment_rental(:'org','open',:'params')->>'stage','out','departure dispatches rental');
select is(public.equipment_transport(:'org','sources',:'focus'),'[]'::jsonb,'cannot double book in transit');
select is((select working_hours from public.equipment where id=:'unit'),110::numeric,'normal meter handling preserved');
select is(:'rolling'::jsonb->'warnings','[]'::jsonb,'all loadout versions pinned');
select throws_ok(format('select public.equipment_transport(%L,''cancel'',%L)',:'org',pg_temp.action(:'haul',4)),
  'P0001',null,'cannot cancel a dispatched truck');
select public.equipment_transport(:'org','report',pg_temp.action(:'haul',4)) as delayed \gset
select is(:'delayed'::jsonb->>'exception','true','delay recorded without receipt');
reset role;
insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
  select organization_id,document_id,id,'revoke',:'owner','Carrier update' from private_evidence.versions
    where id=(:'outgoing'::jsonb->>'carrier_cover')::uuid;
set local role authenticated;
select public.equipment_transport(:'org','arrive',pg_temp.action(:'haul',5)) as site \gset
select is(:'site'::jsonb->>'stage','arrived','arrival despite revoked proof');
select ok((:'site'::jsonb->'warnings')?'carrier_cover','warn on revoked coverage');
select is(public.equipment_rental(:'org','open',:'params')->>'stage','out','jobsite receipt does not end rental');
select public.equipment_transport(:'org','save',pg_temp.unload(:'haul',6,:'receipt',:'outgoing')) as issue \gset
select isnt(:'issue'::jsonb->'holds','[]'::jsonb,'require exception disposition');
select public.equipment_transport(:'org','save',pg_temp.unload(:'haul',7,:'receipt'::jsonb||'{"resolution":"Dispatch reviewed"}',:'outgoing')) as handled \gset
select is(:'handled'::jsonb->'holds','[]'::jsonb,'review recorded');
select public.equipment_transport(:'org','close',pg_temp.action(:'haul',8)) as reviewed \gset
select is(:'reviewed'::jsonb->>'stage','closed','delivered and verified');
select is(:'reviewed'::jsonb#>>'{events,0,action}','close','history recorded');

-- Second leg: never reset an earlier call-off, and keep direct returns available.
select public.equipment_rental(:'org','call',pg_temp.action(:'rent',3)) as called \gset
select jsonb_build_object('id',:'pick','source',:'rent','leg','pickup','sourceRevision',4) as pickup \gset
select public.equipment_transport(:'org','create',:'pickup') as job \gset
select is(:'job'::jsonb#>>'{plan,origin}','Private address','pickup reverses the route');
savepoint drive_in;
select public.equipment_rental(:'org','return',pg_temp.action(:'rent',4)) as direct \gset
select is(public.equipment_transport(:'org','open',:'pickup')->>'stage','cancelled','unused truck cancelled on direct drop-off');
rollback to drive_in;
select throws_ok(format('select public.equipment_rental(%L,''pickup'',%L)',:'org',pg_temp.action(:'rent',4)),
  'P0001',null,'booked pickup uses the load check');
select public.equipment_transport(:'org','save',pg_temp.load(:'pick',:'route',:'collecting')) as returning \gset
select public.equipment_transport(:'org','depart',pg_temp.action(:'pick',2,4)) as road \gset
select is(public.equipment_rental(:'org','open',:'params')->>'stage','picked','rental pickup recorded');
savepoint yard;
select public.equipment_rental(:'org','return',pg_temp.action(:'rent',5)) as yard_direct \gset
select is(public.equipment_transport(:'org','open',:'pickup')->>'stage','arrived','desk receipt synchronizes an active trip');
rollback to yard;
select public.equipment_transport(:'org','arrive',pg_temp.action(:'pick',3)) as yard \gset
select public.equipment_rental(:'org','open',:'params') as returned \gset
select is(:'returned'::jsonb->>'stage','returned','yard arrival starts turnaround');
select is(:'returned'::jsonb->>'pickup',:'road'::jsonb->>'departed','pickup time is identical');
select is(:'returned'::jsonb->>'returned',:'yard'::jsonb->>'arrived','arrival time is identical');
select is(:'returned'::jsonb->>'off',:'called'::jsonb->>'off','billing cutoff preserved');
select ok((:'returned'::jsonb->'holds')?'Review outstanding transport receipts before completing the return.','must close both trips');
select public.equipment_transport(:'org','save',pg_temp.unload(:'pick',4,:'receipt',:'collecting')) as paperwork \gset
select is(:'paperwork'::jsonb->'holds','[]'::jsonb,'matching serial and kit accepted');
select public.equipment_transport(:'org','close',pg_temp.action(:'pick',5)) as cleared \gset
select ok((public.equipment_rental(:'org','open',:'params')->'holds')?
  'Include the reviewed transport charges of $460.00 in other agreed charges.','review both charges once before settlement');
select is(jsonb_array_length(public.equipment_transport(:'org','list',jsonb_build_object('rental',:'rent'))),2,'distinct trips visible');
select is(jsonb_array_length(public.private_evidence(:'org','list',jsonb_build_object('subject','transport','subjectId',:'pick'))->'documents'),
  9,'private transport context');
reset role;
select is((select count(*) from private_evidence.uses where target='transport' and target_id=:'pick'),9::bigint,'exact version pins');
-- Incoming purchases can move before a fleet id exists.
\set newtrade '64000000-aaaa-0000-0000-000000000003'
select pg_temp.transport_files(:'incoming') as bills \gset
select jsonb_build_object('purchase',pg_temp.proof(:'newtrade','ownership'),'plate',pg_temp.proof(:'newtrade','serial_plate'),
  'liens',pg_temp.proof(:'newtrade','lien')) as intake_docs \gset
select jsonb_build_object('id',:'newtrade','proofs',:'intake_docs'::jsonb,'intake',jsonb_build_object(
  'name','Tractor','serial','NEW-111','seller','Vendor','source','Auction','reference','A01','make','Test','model','B',
  'day',current_date::text,'arrived',current_date::text,'price','5200','priorLien','no','financed','no','taxBasis','paid',
  'meter','broken','location','Depot','checked','yes','use','resale_inventory','kind','off_road')) as req \gset
set local role authenticated;
select public.equipment_trade(:'org','create',:'req') as purchase \gset
select jsonb_build_object('id',:'incoming','leg','purchase','source',:'newtrade','sourceRevision',1) as inbound \gset
select public.equipment_transport(:'org','create',:'inbound') as collecting_purchase \gset
select is(:'collecting_purchase'::jsonb->>'equipment',null,'no placeholder fleet unit');
select throws_ok(format('select public.equipment_trade(%L,''receive'',%L)',:'org',pg_temp.action(:'newtrade',1)),
  'P0001',null,'wait for transport receipt');
select public.equipment_transport(:'org','save',pg_temp.load(:'incoming',:'route'::jsonb||'{"billing":"shop"}',:'bills')) as collected \gset
select public.equipment_transport(:'org','depart',pg_temp.action(:'incoming',2,1)) as trip \gset
select public.equipment_transport(:'org','arrive',pg_temp.action(:'incoming',3)) as here \gset
select public.equipment_transport(:'org','save',pg_temp.unload(:'incoming',4,:'receipt'::jsonb||'{"serial":"NEW-111","kit":""}',:'bills')) as expense \gset
select public.equipment_transport(:'org','close',pg_temp.action(:'incoming',5)) as archived \gset
select ok((public.equipment_trade(:'org','open',:'req')->'holds')?'Match purchase freight to the reviewed inbound cost of $200.',
  'reconcile actual freight');
select public.equipment_trade(:'org','save',jsonb_set(:'req','{intake,freight}','"200"')||'{"revision":1}'::jsonb) as matched \gset
select is(:'matched'::jsonb->'holds','[]'::jsonb,'confirmed matching freight');
select public.equipment_trade(:'org','receive',pg_temp.action(:'newtrade',2)) as received \gset
select is(public.equipment_transport(:'org','open',:'inbound')->>'equipment',:'received'::jsonb->>'equipment','trip follows new equipment');
select is(:'received'::jsonb#>>'{totals,landed}','540000','freight counted once');
select public.equipment_trade(:'org','offer',pg_temp.action(:'newtrade',3)) as selling \gset
select public.equipment_trade(:'org','save',pg_temp.action(:'newtrade',4)||jsonb_build_object('costs','[]'::jsonb,
 'sale',jsonb_build_object('reference','S01','buyer','Buyer','address','Destination'))) as buyer \gset
select jsonb_build_object('id',gen_random_uuid(),'leg','sale','source',:'newtrade','sourceRevision',5) as ship \gset
select public.equipment_transport(:'org','create',:'ship') as order_sale \gset
select is(:'order_sale'::jsonb#>>'{plan,destination}','Destination','sale prefills buyer address');
select ok((public.equipment_trade(:'org','open',:'req')->'holds')?'Finish the transport receipt and proof review first.','sale waits for proof');
select throws_ok(format('select public.equipment_trade(%L,''stop_sale'',%L)',:'org',pg_temp.action(:'newtrade',5)),
  'P0001',null,'cannot orphan a sale shipment');
select throws_ok(format('select public.equipment_transport(%L,''depart'',%L)',:'org',pg_temp.action((:'ship'::jsonb->>'id')::uuid,1,5)),
  'P0001',null,'incomplete sale cannot dispatch');
reset role;
select (:'ship'::jsonb->>'id')::uuid as shipment \gset
select pg_temp.transport_files(:'shipment') as carrier_papers,pg_temp.proof(:'newtrade','sale_bill') as agreement \gset
set local role authenticated;
select public.equipment_trade(:'org','save',pg_temp.action(:'newtrade',5)||jsonb_build_object('costs','[]'::jsonb,
  'proofs',jsonb_build_object('bill',:'agreement'),'sale',jsonb_build_object('reference','S01','buyer','Buyer','address','Destination',
    'meter','broken','payment','Check','checked','yes','price','6800','taxBasis','taxed','day',current_date::text,'terms','as_is')))
  as ready_sale \gset
select public.equipment_transport(:'org','save',pg_temp.load(:'shipment',:'route'::jsonb||'{"method":"customer","billing":"direct"}',
  :'carrier_papers'::jsonb-'carrier_cover')) as ready_sale_trip \gset
select is(:'ready_sale_trip'::jsonb->'holds','[]'::jsonb,'reviewed customer haul ready without hired carrier proof');
select throws_ok(format('select public.equipment_transport(%L,''depart'',%L)',:'org',pg_temp.action(:'shipment',2,5)),
  'P0001',null,'require refreshed sale terms before dispatch');
select public.equipment_transport(:'org','depart',pg_temp.action(:'shipment',2,6)) as buyer_road \gset
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',pg_temp.action(:'newtrade',6)),
  'P0001',null,'no transfer in transit even with a complete sale');
select public.equipment_transport(:'org','arrive',pg_temp.action(:'shipment',3)) as buyer_here \gset
select public.equipment_transport(:'org','save',pg_temp.unload(:'shipment',4,:'receipt'::jsonb||'{"kit":""}',
  :'carrier_papers'::jsonb-'freight_invoice')) as wrong_serial \gset
select ok((:'wrong_serial'::jsonb->'holds')?'Reconcile the received serial with the booked machine.','wrong serial held at destination');
select public.equipment_transport(:'org','save',pg_temp.unload(:'shipment',5,:'receipt'::jsonb||'{"serial":"NEW-111","kit":""}',
  :'carrier_papers'::jsonb-'freight_invoice')) as corrected \gset
select public.equipment_transport(:'org','close',pg_temp.action(:'shipment',6)) as delivered \gset
select is(:'delivered'::jsonb->>'cost',null,'customer direct freight excluded from shop costs');
select is((select ownership_type::text from public.equipment where id=(:'received'::jsonb->>'equipment')::uuid),'shop',
  'delivery alone does not transfer ownership');
select is(public.equipment_trade(:'org','open',:'req')->'holds','[]'::jsonb,'review clears the sale hold');
select is(public.equipment_trade(:'org','close',pg_temp.action(:'newtrade',6))->>'stage','sold','sale can now close');
select is((select ownership_type::text from public.equipment where id=(:'received'::jsonb->>'equipment')::uuid),'customer',
  'ownership transferred by the sale');
select is(jsonb_array_length(public.equipment_transport(:'org','list',jsonb_build_object('equipment',:'received'::jsonb->>'equipment'))),2,
  'both inbound and outbound trips follow the sold machine');
select is(jsonb_array_length(public.equipment_trade(:'org','open',:'req')->'trips'),2,'both trips linked on the private purchase and sale record');
select is(public.equipment_trade(:'org','open',:'req')#>>'{trips,1,cost}','200','reviewed freight shown to office');
select is(jsonb_array_length(public.equipment_rental(:'org','open',:'params')->'trips'),2,'both rental legs linked on rental');
select is(public.equipment_rental(:'org','open',:'params')#>>'{trips,0,charge}','230','reviewed transport charge visible on rental');
select * from finish();
rollback;
