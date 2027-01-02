begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '65000000-0000-0000-0000-000000000001'
\set clerk '65000000-0000-0000-0000-000000000002'
\set outsider '65000000-0000-0000-0000-000000000003'
\set org '65000000-aaaa-0000-0000-000000000001'
\set other '65000000-aaaa-0000-0000-000000000002'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('65000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'finance-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'outsider',:'other','admin');

\set deal '65000000-eeee-0000-0000-000000000001'
\set stock '65000000-eeee-0000-0000-000000000002'
\set old '65000000-eeee-0000-0000-000000000003'
\set rent '65000000-eeee-0000-0000-000000000004'
\set unit '65000000-eeee-0000-0000-000000000005'
\set team '65000000-cccc-0000-0000-000000000001'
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
declare d uuid;v uuid:=gen_random_uuid();o uuid:='65000000-aaaa-0000-0000-000000000001';
  u uuid:='65000000-0000-0000-0000-000000000001';
begin
  insert into private_evidence.documents(organization_id,subject,subject_id,subject_name,kind,title,purpose,created_by,assigned_to)
    values(o,case when k in ('ownership','lien','serial_plate','sale_bill') then 'acquisition' when k in ('finance_agreement','financing_statement','lien_release','payoff','payment_confirmation') or caption='Finance' then 'finance' else 'rental' end,f,
      'Test',k,'Private file',caption,u,u) returning id into d;
  insert into private_evidence.versions(id,organization_id,document_id,version,content_type,bytes,sha256,expires_on,created_by)
    values(v,o,d,1,case when k in ('serial_plate','rental_photo','load_photo','delivery_photo') then 'image/jpeg' else 'application/pdf' end,
      123,repeat('a',64),expires,u);
  insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note) values(o,d,v,'verify',u,'Checked');
  return v;
end $$;
insert into equipment_trade.files(id,organization_id,equipment_id,existing,stage,intake,proofs)
  values(:'deal',:'org',:'unit',true,'stock',jsonb_build_object('name','Loader','day',current_date-5,'financed','yes',
      'serial','QR-1234','kind','off_road','use','rental_and_resale','lender','North Bank','balance','4000.50',
      'advance','4200','payoffDue',current_date+15,'reference','INV-Q','price','5000'),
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

select id as loan from equipment_finance.files where purchase_id=:'deal' \gset
\set extra '65000000-aaaa-0000-0000-000000000011'
\set manual '65000000-aaaa-0000-0000-000000000012'
select pg_temp.proof(:'loan','finance_agreement') as contract,pg_temp.proof(:'loan','financing_statement') as filing,
  pg_temp.proof(:'loan','rental_consent','Finance',current_date+1) as short,
  pg_temp.proof(:'loan','rental_consent','Finance',current_date+10) as permission,
  pg_temp.proof(:'loan','payoff') as quote,pg_temp.proof(:'loan','payoff') as fresh,
  pg_temp.proof(:'loan','payoff',null,current_date-1) as stale,
  pg_temp.proof(:'loan','payment_confirmation') as paid,pg_temp.proof(:'loan','lien_release') as release,
  pg_temp.proof(:'loan','lien_release') as replacement,pg_temp.proof(:'extra','lien_release') as otherproof,
  pg_temp.proof(:'deal','sale_bill') as bill \gset
select jsonb_build_object('id',:'loan') as readloan,
  jsonb_build_object('kind','floorplan','lender','North Bank','reference','INV-Q','opened',current_date-5,
  'due',current_date+15,'next',current_date-1,'scope','unit','debtor','Exact Shop LLC','jurisdiction','TX',
  'filing','F-001','filed',current_date-4,'review',current_date+30,'rental','permission',
  'opening','4000.50','advance','4200') as terms \gset
select jsonb_build_object('equipment',:'stock','id',:'manual','terms',:'terms'::jsonb) as request \gset
create function pg_temp.params(k uuid,r int,b jsonb default '{}',version uuid default null)
returns jsonb language sql as $$
  select jsonb_build_object('id',k,'revision',r,'confirmed','yes','entry',b,'version',version,'reason','Reviewed original records')
$$;
create function pg_temp.link(k uuid,r int,slot text,v uuid)
returns jsonb language sql as $$
  select pg_temp.params(k,r,'{}',v)||jsonb_build_object('slot',slot)
$$;
grant execute on function pg_temp.params(uuid,int,jsonb,uuid),pg_temp.link(uuid,int,text,uuid) to authenticated;
select ok(not has_table_privilege('authenticated','equipment_finance.files','select'),'files private');
select ok(not has_table_privilege('authenticated','equipment_finance.events','insert'),'history private');
select ok(not has_function_privilege('anon','public.equipment_financing(uuid,text,jsonb)','execute'),'no anon access');
set local role authenticated;
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.equipment_financing(%L,''list'')',:'org'),'42501',null,'no crew access');
set local request.jwt.claim.sub=:'outsider';
select is(public.equipment_financing(:'other','list'),'[]'::jsonb,'other shop isolated');
select throws_ok(format('select public.equipment_financing(%L,''open'',%L)',:'other',:'readloan'),'P0001',null,'no cross tenant access');
set local request.jwt.claim.sub=:'owner';
select public.equipment_financing(:'org','open',:'readloan') as imported \gset
select is(:'imported'::jsonb->>'mode','intake','loan from receipt');
select is(:'imported'::jsonb->>'balance','400050','exact opening cents');
select is(public.equipment_trade(:'org','open',:'trade')#>>'{financing,0,id}',:'loan','private acquisition link');
select throws_ok(format('select public.equipment_financing(%L,''create'',%L)',:'org',
  jsonb_set(:'request','{equipment}',to_jsonb(:'old'::text))),'P0001',null,'no customer loan');
select throws_ok(format('select public.equipment_financing(%L,''create'',%L)',:'org',
  jsonb_set(:'request','{terms,opening}','"1.111"')),'P0001',null,'reject fractional cents');
select is(public.equipment_financing(:'org','create',:'request')->>'stage','open','manual commitment');
select throws_ok(format('update public.equipment set ownership_type=''customer'',asset_classification=null where id=%L',:'stock'),
  'P0001',null,'manual claim protects ownership');
select throws_ok(format('select public.equipment_financing(%L,''create'',%L)',:'org',
  jsonb_set(:'request','{id}',to_jsonb(gen_random_uuid()))),'23505',null,'prevent duplicate open reference');
select is(public.equipment_financing(:'org','void',pg_temp.params(:'manual',1))->>'stage','void','void unused entry with reason');
select throws_ok(format('select public.equipment_financing(%L,''void'',%L)',:'org',pg_temp.params(:'loan',1)),'P0001',null,
  'cannot discard purchase financing');
select pg_temp.params(:'loan',1)||jsonb_build_object('terms',:'terms'::jsonb) as profile \gset
select throws_ok(format('select public.equipment_financing(%L,''terms'',%L)',:'org',
  jsonb_set(:'profile','{terms,opening}','"100"')),'P0001',null,'cannot rewrite intake amount');
savepoint prior_draft;
select public.equipment_rental(:'org','create',:'start') as old_draft \gset
select ok((public.equipment_rental(:'org','save',:'entry')->'proofs')?'consent','original draft holds its permission');
select public.equipment_financing(:'org','terms',:'profile') as tracking \gset
select public.equipment_rental(:'org','open',:'params') as revised \gset
select ok(not (:'revised'::jsonb->'proofs')?'consent','hide retired consent when tracking starts');
select is(public.equipment_rental(:'org','save',jsonb_set(:'entry'::jsonb,'{proofs}',:'revised'::jsonb->'proofs')||
  '{"revision":2}')->>'revision','3','the existing draft remains editable');
rollback to prior_draft;
select public.equipment_financing(:'org','terms',:'profile') as opened \gset
select ok((:'opened'::jsonb->'alerts')?'Payment overdue.','overdue payment alert');
select throws_ok(format('select public.equipment_financing(%L,''terms'',%L)',:'org',:'profile'),'P0001',null,'stale revision');
select throws_ok(format('select public.equipment_financing(%L,''attach'',%L)',:'org',pg_temp.link(:'loan',2,'permission',:'filing')),
  'P0001',null,'reject wrong proof kind');
select is(public.equipment_financing(:'org','attach',pg_temp.link(:'loan',2,'contract',:'contract'))#>>'{proofs,contract}',:'contract','agreement linked');
select is(public.equipment_financing(:'org','attach',pg_temp.link(:'loan',3,'filing',:'filing'))#>>'{proofs,filing}',:'filing','filing linked');
select public.equipment_financing(:'org','attach',pg_temp.link(:'loan',4,'permission',:'short')) as brief \gset
savepoint rental;
select public.equipment_rental(:'org','create',:'start') as reservation \gset
select is(:'reservation'::jsonb#>>'{financing,0,id}',:'loan','linked in rental');
select public.equipment_rental(:'org','save',:'entry'::jsonb#-'{proofs,consent}') as booked \gset
select ok((:'booked'::jsonb->'holds')?'Verify lender permission through the expected return · North Bank','consent through due date');
select throws_ok(format('select public.equipment_rental(%L,''dispatch'',%L)',:'org',pg_temp.params(:'rent',2)),'P0001',null,'dispatch held');
select throws_ok(format('select public.equipment_financing(%L,''attach'',%L)',:'org',pg_temp.link(:'loan',5,'permission',:'permission')),
  'P0001',null,'link cannot silently replace an existing permission');
select throws_ok(format('select public.equipment_financing(%L,''replace'',%L)',:'org',pg_temp.link(:'loan',5,'permission',:'permission')-'reason'),
  'P0001',null,'correction must include a reason');
select public.equipment_financing(:'org','replace',pg_temp.link(:'loan',5,'permission',:'permission')) as approved \gset
select is(public.equipment_rental(:'org','open',:'params')->'holds','[]'::jsonb,'fresh consent lifts hold');
select is(public.equipment_rental(:'org','dispatch',pg_temp.params(:'rent',2))->>'stage','out','approved dispatch');
select ok(not (public.equipment_rental(:'org','open',:'params')->'warnings')?'Review current lender conditions while the equipment is out.',
  'current terms still allow rental');
select public.equipment_financing(:'org','terms',jsonb_set(:'profile'::jsonb,'{terms,rental}','"prohibited"')||
  '{"revision":6}') as change \gset
select ok((public.equipment_rental(:'org','open',:'params')->'warnings')?'Review current lender conditions while the equipment is out.',
  'rental prohibition after dispatch is visible');
reset role;
select is((select count(*) from private_evidence.uses where version_id=:'permission' and target='rental' and target_id=:'rent'),1::bigint,
  'pin exact permission at dispatch');
update private_evidence.uses set withdrawn_at=now(),withdrawn_by=:'owner',withdrawal_reason='Review'
  where target_id=:'rent' and version_id=:'permission';
set local role authenticated;
select ok((public.equipment_rental(:'org','open',:'params')->'warnings')?'Review lender permission used at dispatch.','withdrawn rental consent');
select is(public.equipment_rental(:'org','return',pg_temp.params(:'rent',3)||'{"note":"Back at yard"}')->>'stage','returned',
  'paperwork never blocks return');
rollback to rental;

select jsonb_build_object('day',current_date,'amount','4010.25','until',current_date+4,'reference','Quote') as letter,
  jsonb_build_object('day',current_date,'principal','500.25','fees','18','reference','P1','next',current_date+10) as part,
  jsonb_build_object('day',current_date,'reference','Set-1','amount','3510.25') as payoff,
  jsonb_build_object('day',current_date,'reference','Written release') as discharge \gset
select throws_ok(format('select public.equipment_financing(%L,''quote'',%L)',:'org',pg_temp.params(:'loan',5,:'letter',:'stale')),
  'P0001',null,'expired letter rejected');
select public.equipment_financing(:'org','quote',pg_temp.params(:'loan',5,:'letter',:'quote')) as quoted \gset
select is(:'quoted'::jsonb->>'stage','quoted','active quote');
select throws_ok(format('select public.equipment_financing(%L,''payment'',%L)',:'org',
  pg_temp.params(:'loan',6,jsonb_set(:'part','{principal}','"8000"'))),'P0001',null,'no negative balance');
select public.equipment_financing(:'org','payment',pg_temp.params(:'loan',6,:'part')) as reduced \gset
select is(:'reduced'::jsonb->>'balance','350025','fees excluded from principal');
select is(:'reduced'::jsonb->'quote','{}'::jsonb,'reduction invalidates quote');
select is(:'reduced'::jsonb->>'next',(current_date+10)::text,'next payment date');
select throws_ok(format('select public.equipment_financing(%L,''payment'',%L)',:'org',pg_temp.params(:'loan',7,:'part')),
  'P0001',null,'duplicate payment denied');
select throws_ok(format('select public.equipment_financing(%L,''quote'',%L)',:'org',pg_temp.params(:'loan',7,:'letter',:'quote')),
  'P0001',null,'no replay of old quote');
savepoint reversal;
select is(public.equipment_financing(:'org','reverse',pg_temp.params(:'loan',7))->>'balance','400050','reverse last principal reduction');
select throws_ok(format('select public.equipment_financing(%L,''reverse'',%L)',:'org',pg_temp.params(:'loan',8)),
  'P0001',null,'cannot reverse twice');
rollback to reversal;
select public.equipment_financing(:'org','quote',pg_temp.params(:'loan',7,jsonb_set(:'letter','{amount}','"3510.25"'),:'fresh')) as revised \gset
select throws_ok(format('select public.equipment_financing(%L,''settle'',%L)',:'org',pg_temp.params(:'loan',8,:'payoff',:'paid')),
  'P0001',null,'require explanation for variance');
select :'payoff'::jsonb||'{"note":"Final interest"}' as final \gset
select throws_ok(format('select public.equipment_financing(%L,''settle'',%L)',:'org',
  pg_temp.params(:'loan',8,jsonb_set(:'final','{amount}','"3510.26"'),:'paid')),'P0001',null,'exact payoff required');
select public.equipment_financing(:'org','settle',pg_temp.params(:'loan',8,:'final',:'paid')) as settled \gset
select is(:'settled'::jsonb->>'stage','paid','balance paid awaiting release');
select is(:'settled'::jsonb->>'balance','0','principal cleared');
select is(public.equipment_trade(:'org','open',:'trade')#>>'{intake,balance}','4000.50','intake balance is historical');
select is(public.equipment_trade(:'org','open',:'trade')#>>'{totals,landed}','500000','financing separate from cost');
select public.equipment_trade(:'org','offer',:'trade') as offer \gset
select public.equipment_trade(:'org','save',jsonb_build_object('id',:'deal','revision',2,'costs','[]'::jsonb,'proofs',jsonb_build_object('bill',:'bill'),
  'sale',jsonb_build_object('day',current_date,'buyer','Buyer','address','Site','price','6600','reference','S-1',
    'meter','broken','payment','Check','taxBasis','taxed','terms','as_is','settlement','Set-1','settled','yes','checked','yes'))) as selling \gset
select is(jsonb_array_length(:'selling'::jsonb->'holds'),1,'only outstanding hold is written clearance');
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',pg_temp.params(:'deal',3)),
  'P0001',null,'paid alone cannot transfer');
select jsonb_build_object('id',gen_random_uuid(),'source',:'deal','sourceRevision',3,'leg','sale') as shipping \gset
select ok((public.equipment_transport(:'org','create',:'shipping')->'holds')?'Finish the sale checklist before loading.',
  'carrier must wait for written release');
select public.equipment_transport(:'org','cancel',pg_temp.params((:'shipping'::jsonb->>'id')::uuid,1)||'{"note":"No truck"}') as cancelled \gset
select throws_ok(format('select public.equipment_financing(%L,''release'',%L)',:'org',pg_temp.params(:'loan',9,:'discharge',:'otherproof')),
  'P0001',null,'no reusing release for another claim');
select public.equipment_financing(:'org','release',pg_temp.params(:'loan',9,:'discharge',:'release')) as cleared \gset
select is(:'cleared'::jsonb->>'stage','released','reviewed written release');
select is(jsonb_array_length(:'cleared'::jsonb->'events'),10,'every revision audited');
select is(public.equipment_trade(:'org','open',:'trade')->'holds','[]'::jsonb,'no duplicate original proof request');
select throws_ok(format('select public.equipment_financing(%L,''payment'',%L)',:'org',pg_temp.params(:'loan',10,:'part')),
  'P0001',null,'no payment after release');
savepoint afterpay;
select public.equipment_trade(:'org','stop_sale',pg_temp.params(:'deal',3)) as stopped \gset
select public.equipment_rental(:'org','create',:'start') as free \gset
select is(:'free'::jsonb#>>'{machine,financed}','false','closed loan does not burden new rentals');
select is(public.equipment_rental(:'org','save',:'entry'::jsonb#-'{proofs,consent}')->'holds','[]'::jsonb,'no stale lender condition');
rollback to afterpay;

select jsonb_build_object('id',:'extra','equipment',:'unit','terms',:'terms'::jsonb||
  '{"kind":"lien","lender":"Second Bank","reference":"A2","scope":"blanket","collateral":"Shop inventory","rental":"prohibited"}') as secondary \gset
select is(public.equipment_financing(:'org','create',:'secondary')->>'balance','0','blanket lien carries no loan balance');
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',pg_temp.params(:'deal',3)),
  'P0001',null,'all creditors must clear');
select is(public.equipment_financing(:'org','release',pg_temp.params(:'extra',1,:'discharge',:'otherproof'))->>'stage',
  'released','resolve separate lien');
reset role;
insert into private_evidence.events(organization_id,document_id,version_id,actor,action,note)
  select organization_id,document_id,id,:'owner','revoke','Recheck' from private_evidence.versions where id=:'release';
set local role authenticated;
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',pg_temp.params(:'deal',3)),
  'P0001',null,'revocation restores sale hold');
select public.equipment_financing(:'org','replace',pg_temp.link(:'loan',10,'release',:'replacement')) as fixed \gset
select is(:'fixed'::jsonb->'alerts','[]'::jsonb,'reasoned correction clears alert');
select is(public.equipment_trade(:'org','close',pg_temp.params(:'deal',3))->>'stage','sold','reviewed transfer proceeds');
select is((select ownership_type::text from public.equipment where id=:'unit'),'customer','only sale changes ownership');
select is(jsonb_array_length(public.equipment_financing(:'org','list',jsonb_build_object('equipment',:'unit'))),2,'history follows equipment');
select * from finish();
rollback;
