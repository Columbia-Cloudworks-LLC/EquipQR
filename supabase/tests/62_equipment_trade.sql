begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
\set owner '62000000-0000-0000-0000-000000000001'
\set clerk '62000000-0000-0000-0000-000000000002'
\set outsider '62000000-0000-0000-0000-000000000003'
\set org '62000000-aaaa-0000-0000-000000000001'
\set other '62000000-aaaa-0000-0000-000000000002'
insert into auth.users (id,instance_id,email,email_confirmed_at,role,aud,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select ('62000000-0000-0000-0000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
       'trade-'||n||'@equipqr.test',now(),'authenticated','authenticated',now(),now(),'{}','{}'
from generate_series(1,3) n;
insert into public.organizations(id,name) values (:'org','First shop'),(:'other','Second shop');
insert into public.organization_members(user_id,organization_id,role) values
  (:'owner',:'org','owner'),(:'clerk',:'org','member'),(:'outsider',:'other','admin');

\set deal '62000000-eeee-0000-0000-000000000001'
\set stock '62000000-eeee-0000-0000-000000000002'
\set old '62000000-eeee-0000-0000-000000000003'
-- Stand in for storage here. The private evidence suite covers the file handler.
create function pg_temp.proof(shop uuid,deal uuid,kind text,actor uuid,until_date date default null)
returns uuid language plpgsql as $$
declare d uuid; v uuid:=gen_random_uuid();
begin
  insert into private_evidence.documents(organization_id,subject,subject_id,subject_name,kind,title,assigned_to,created_by)
    values(shop,'acquisition',deal,'Loader',kind,'Private invoice',actor,actor) returning id into d;
  insert into private_evidence.versions(id,organization_id,document_id,version,content_type,bytes,sha256,expires_on,created_by)
    values(v,shop,d,1,case when kind='serial_plate' then 'image/jpeg' else 'application/pdf' end,128,repeat('a',64),until_date,actor);
  insert into private_evidence.events(organization_id,document_id,version_id,action,actor,note)
    values(shop,d,v,'verify',actor,'Verified in test');
  return v;
end $$;
insert into public.equipment(id,organization_id,name,serial_number,manufacturer,model,location,installation_date,
  ownership_type,asset_classification,equipment_kind) values
  (:'stock',:'org','In stock','OLD-4567','Test','A','Depot',current_date-40,'shop','rental_fleet','off_road'),
  (:'old',:'org','Customer','FIX-9876','Test','A','Depot',current_date-50,'customer',null,'off_road');
select jsonb_build_object('id',:'deal','intake',jsonb_build_object(
  'name','Loader','make','ACME','model','ZX','seller','Confidential seller','source','auction','reference','Buy-17',
  'day',(current_date-15)::text,'price','20000.01','fees','10','premium','490.99','freight','800.24','tax','100',
  'priorLien','no','taxBasis','paid','financed','yes','lender','Private lender','advance','18000','balance','17900',
  'payoffDue',(current_date+50)::text,'use','resale_inventory','kind','off_road')) as request \gset
select jsonb_build_object('id',:'deal','revision',1,'confirmed','yes') as params \gset
select ok(not has_table_privilege('authenticated','equipment_trade.files','select'),'no table access');
select ok(not has_table_privilege('authenticated','equipment_trade.history','update'),'no audit edits');
select ok(not has_function_privilege('anon','public.equipment_trade(uuid,text,jsonb)','execute'),'no public register');
set local role authenticated;
set local request.jwt.claim.sub=:'clerk';
select throws_ok(format('select public.equipment_trade(%L,''list'')',:'org'),'42501',null,'staff cannot list or see costs');
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.equipment_trade(%L,''create'',%L)',:'org',
  :'request'::jsonb||jsonb_build_object('equipment',:'old')),'P0001',null,'a service customer is not shop inventory');
select public.equipment_trade(:'org','create',:'request') as draft \gset
select is(:'draft'::jsonb->>'stage','draft','acquisition pending delivery');
select is(:'draft'::jsonb->>'equipment',null,'no equipment created on purchase draft');
select is(:'draft'::jsonb#>>'{totals,landed}','2140124','landed cost in cents excludes financing');
select is(public.private_evidence(:'org','list',jsonb_build_object('subject','acquisition','subjectId',:'deal'))->>'context',
  'Loader · 00000001','can collect private documents before receipt');
select throws_ok(format('select public.equipment_trade(%L,''receive'',%L)',:'org',:'params'),'P0001',null,'receipt fails before intake');
set local request.jwt.claim.sub=:'outsider';
select throws_ok(format('select public.equipment_trade(%L,''open'',%L)',:'other',:'params'),'P0001',null,'other admin cannot read a known id');
reset role;
select jsonb_build_object('purchase',pg_temp.proof(:'org',:'deal','ownership',:'owner'),
 'plate',pg_temp.proof(:'org',:'deal','serial_plate',:'owner'),'liens',pg_temp.proof(:'org',:'deal','lien',:'owner')) as proofs \gset
select pg_temp.proof(:'other',:'deal','lien',:'outsider') as foreign_id \gset
select (:'request'::jsonb->'intake')||jsonb_build_object('arrived',(current_date-10)::text,'location','Depot',
  'serial','AB-1234','meter','broken','checked','yes') as intake \gset
select :'params'::jsonb||jsonb_build_object('intake',:'intake'::jsonb,'proofs',:'proofs'::jsonb) as save \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select throws_ok(format('select public.equipment_trade(%L,''save'',%L)',:'org',
  jsonb_set(:'save','{proofs,liens}',to_jsonb(:'foreign_id'::text))),'P0001',null,'reject evidence in a different organization');
select throws_ok(format('select public.equipment_trade(%L,''save'',%L)',:'org',
  jsonb_set(:'save','{intake,price}','"-0.01"')),'P0001',null,'negative money denied');
select public.equipment_trade(:'org','save',:'save') as ready \gset
select is(:'ready'::jsonb->'holds','[]'::jsonb,'intake complete');
select throws_ok(format('select public.equipment_trade(%L,''save'',%L)',:'org',:'save'),'P0001',null,'no stale updates');
select public.equipment_trade(:'org','receive',jsonb_set(:'params','{revision}','2')) as received \gset
select :'received'::jsonb->>'equipment' as unit \gset
select is(:'received'::jsonb->>'stage','stock','received');
select is((select working_hours from public.equipment where id=:'unit'),null,'no fabricated reading');
select is((select ownership_type::text from public.equipment where id=:'unit'),'shop','shop ownership');
select is((select asset_classification::text from public.equipment where id=:'unit'),'resale_inventory','classified for resale');
select is((select count(*) from public.equipment_classification_history where equipment_id=:'unit'),1::bigint,'classification recorded');
select is(jsonb_array_length(public.private_evidence(:'org','list',jsonb_build_object('subject','equipment','subjectId',:'unit'))->'documents'),3,
  'equipment can find earlier intake evidence');
select throws_ok(format('select public.equipment_trade(%L,''receive'',%L)',:'org',jsonb_set(:'params','{revision}','2')),'P0001',null,'retry cannot create a duplicate machine');
select throws_ok(format('update public.equipment set ownership_type=''customer'',asset_classification=null where id=%L',:'unit'),
  'P0001',null,'cannot bypass sale with an ownership edit');
select throws_ok(format('select public.manage_service_tag(%L,%L,''release'',null,now(),true)',:'unit',:'org'),
  'P0001',null,'unsold unit cannot release');
savepoint withdrawal;
reset role;
update private_evidence.uses set withdrawn_at=now(),withdrawn_by=:'owner',withdrawal_reason='Recheck'
  where target_id=:'deal' and target='acquisition' and version_id=(:'proofs'::jsonb->>'liens')::uuid;
set local role authenticated;
select isnt(public.equipment_trade(:'org','open',:'params')->'holds','[]'::jsonb,'withdrawn link flagged in stock');
select throws_ok(format('select public.equipment_trade(%L,''offer'',%L)',:'org',jsonb_set(:'params','{revision}','3')),
  'P0001',null,'withdrawn links block the sale');
rollback to withdrawal;
select is(public.equipment_trade(:'org','offer',jsonb_set(:'params','{revision}','3'))->>'stage','selling','start sale');
select jsonb_build_object('buyer','Confidential buyer','address','Private address','price','29500','trade','2500','tax','500',
  'surcharge','50','taxBasis','taxed','terms','as_is','day',current_date::text,'reference','Sale-012','meter','broken',
  'payment','Paid by check','checked','yes','settled','yes','settlement','Payoff confirmed') as sale \gset
select jsonb_build_array(jsonb_build_object('detail','Pump','amount','795.67','category','parts'),
  jsonb_build_object('detail','Shop time','amount','560','category','labor'),
  jsonb_build_object('detail','Paint','amount','340','category','outside')) as costs \gset
select jsonb_set(:'params','{revision}','4')||jsonb_build_object('sale',:'sale'::jsonb,'costs',:'costs'::jsonb) as plan \gset
select public.equipment_trade(:'org','save',:'plan') as review \gset
select is(:'review'::jsonb#>>'{totals,invested}','2309691','actual reconditioning costs counted once');
select is(:'review'::jsonb#>>'{totals,margin}','640309','gross spread excludes taxes and trade consideration');
select is(:'review'::jsonb#>>'{totals,due}','2755000','cash due with trade and taxes');
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',jsonb_set(:'params','{revision}','5')),
  'P0001',null,'missing financed sale evidence blocks transfer');
reset role;
select :'proofs'::jsonb||jsonb_build_object('bill',pg_temp.proof(:'org',:'deal','sale_bill',:'owner'),
 'payoff',pg_temp.proof(:'org',:'deal','payoff',:'owner',current_date+3),
 'clearance',pg_temp.proof(:'org',:'deal','lien_release',:'owner')) as sales_docs \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.equipment_trade(:'org','save',jsonb_set(:'plan','{revision}','5')||jsonb_build_object('proofs',:'sales_docs'::jsonb)) as confirmed \gset
select is(:'confirmed'::jsonb->'holds','[]'::jsonb,'sale ready for final confirmation');
savepoint sale_review;
reset role;
insert into public.work_orders(organization_id,equipment_id,title,description,created_by,priority)
  values(:'org',:'unit','Recondition','Service only',:'owner','medium') returning id as job \gset
set local role authenticated;
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',jsonb_set(:'params','{revision}','6')),
  'P0001',null,'new work after the review prevents closing');
select is(public.equipment_trade(:'org','open',:'params')->>'openJobs','1','counts the open work');
select is(public.equipment_trade(:'org','save',jsonb_set(:'plan','{revision}','6')||
  jsonb_build_object('costs',jsonb_set(:'costs','{0,job}',to_jsonb(:'job'::text))))#>>'{costs,0,job}',:'job',
  'supports a cost reference to an actual job on this machine');
rollback to sale_review;
reset role;
insert into public.evidence_notices values(:'org','equipment',:'unit');
set local role authenticated;
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',jsonb_set(:'params','{revision}','6')),
  'P0001',null,'office notice after review prevents closing');
rollback to sale_review;
update public.equipment set asset_classification='rental_fleet' where id=:'unit';
select throws_ok(format('select public.equipment_trade(%L,''close'',%L)',:'org',jsonb_set(:'params','{revision}','6')),
  'P0001',null,'classification change forces fresh review');
rollback to sale_review;
select throws_ok(format('select public.equipment_trade(%L,''save'',%L)',:'org',
  jsonb_set(jsonb_set(:'plan','{revision}','6'),'{costs,0,job}',to_jsonb(:'old'::text))),
  'P0001',null,'a cost reference must belong to the same machine');
select is(public.equipment_trade(:'org','stop_sale',jsonb_set(:'params','{revision}','6')||
  '{"reason":"Buyer withdrew"}'::jsonb)->>'stage','stock','cancel sale returns machine to stock');
select is(public.equipment_trade(:'org','open',:'params')->'costs',:'costs'::jsonb,'cancel sale retains actual costs');
rollback to sale_review;
select public.equipment_trade(:'org','close',jsonb_set(:'params','{revision}','6')) as closed \gset
select is(:'closed'::jsonb->>'stage','sold','sale recorded separately from release');
select is((select ownership_type::text from public.equipment where id=:'unit'),'customer','ownership transferred');
select is((select asset_classification from public.equipment where id=:'unit'),null,'shop use cleared');
select is((select service_released_at from public.equipment where id=:'unit'),null,'no automatic public release');
select is((select count(*) from public.equipment_classification_history where equipment_id=:'unit'),2::bigint,'full classification history');
select throws_ok(format('select public.manage_service_tag(%L,%L,''schedule'',now()+interval ''5 days'',now(),true,true)',:'unit',:'org'),
  'P0001',null,'cannot schedule past payoff expiration');
select public.manage_service_tag(:'unit',:'org','preview',null,now()-interval '1 day') as preview \gset
select is(:'preview'::jsonb#>>'{chapters,0,serialEnding}','1234','preview uses last four');
select ok(:'preview' !~ 'Private|Confidential|price|seller|buyer|lender|Sale-012','no commercial details in preview');
select is(public.manage_service_tag(:'unit',:'org')->>'customer','true','sold unit needs buyer permission without billing account');
select throws_ok(format('select public.manage_service_tag(%L,%L,''release'',null,now(),true)',:'unit',:'org'),
  'P0001',null,'cannot release sold equipment without buyer permission');
select is(public.manage_service_tag(:'unit',:'org','schedule',now()+interval '1 day',now()-interval '1 day',true,true)->>'state','scheduled','handoff scheduled');
reset role;
select document_id as payoff_doc,id as payoff_version from private_evidence.versions where id=(:'sales_docs'::jsonb->>'payoff')::uuid \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.private_evidence(:'org','revoke',jsonb_build_object('id',:'payoff_doc','versionId',:'payoff_version',
  'revision',2,'note','Changed lender instructions')) as revoked \gset
reset role;
update service_passport.custody set scheduled_at=now() where equipment_id=:'unit';
select service_passport.finish_release(:'unit');
select is((select service_released_at from public.equipment where id=:'unit'),null,'revocation stops scheduled publication');
select is((select count(*) from service_passport.custody where equipment_id=:'unit' and scheduled_at is not null),0::bigint,'schedule safely cleared');
select jsonb_set(:'sales_docs','{payoff}',to_jsonb(pg_temp.proof(:'org',:'deal','payoff',:'owner'))) as repaired \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select public.equipment_trade(:'org','correct',jsonb_set(:'params','{revision}','8')||
  jsonb_build_object('reason','Replacement letter checked','proofs',:'repaired'::jsonb)) as amended \gset
select is(:'amended'::jsonb->'holds','[]'::jsonb,'document correction restores eligibility');
select is(public.manage_service_tag(:'unit',:'org','release',null,now()-interval '1 day',true,true)->>'state','archived','publish explicit handoff');
select is(public.equipment_trade(:'org','open',:'params')->>'stage','released','release reflected in sale file');
reset role;
select is((select chapter from service_passport.custody where equipment_id=:'unit'),(:'preview'::jsonb#>'{chapters,0}')||
  jsonb_build_object('until',(select released_at from service_passport.custody where equipment_id=:'unit')),'publication and preview have one projection');

-- Bringing an existing machine into the register does not replace its identity,
-- hours or team. Active rental-only classification cannot start a sale.
\set existing '62000000-eeee-0000-0000-000000000004'
update public.equipment set working_hours=888 where id=:'stock';
select jsonb_build_object('id',:'existing','equipment',:'stock','intake',(:'intake'::jsonb||
  '{"financed":"no","hours":"400","priorLien":"yes","taxBasis":"resale","identifier":"pin"}'::jsonb)) as entry \gset
set local role authenticated;
set local request.jwt.claim.sub=:'owner';
select is(public.equipment_trade(:'org','open',jsonb_build_object('equipment',:'stock'))#>>'{start,use}',
  'rental_fleet','pre-fill existing classification');
savepoint cancel_purchase;
select public.equipment_trade(:'org','create',:'entry') as pending \gset
select is(:'pending'::jsonb#>>'{intake,serial}','OLD-4567','fleet serial overrides a stale draft');
select throws_ok(format('select public.equipment_trade(%L,''cancel'',%L)',:'org',
  jsonb_build_object('id',:'existing','revision',1)),'P0001',null,'cannot cancel without a reason');
select is(public.equipment_trade(:'org','cancel',jsonb_build_object('id',:'existing','revision',1,'reason','Old auction lot'))
  ->>'equipment',null,'retire the draft and detach the machine');
select is(public.equipment_trade(:'org','open',jsonb_build_object('equipment',:'stock'))#>>'{start,serial}',
  'OLD-4567','cancel leaves the fleet record available');
rollback to cancel_purchase;
select public.equipment_trade(:'org','create',:'entry') as pending \gset
reset role;
select jsonb_build_object('purchase',pg_temp.proof(:'org',:'existing','ownership',:'owner'),
  'plate',pg_temp.proof(:'org',:'existing','serial_plate',:'owner'),
  'liens',pg_temp.proof(:'org',:'existing','lien',:'owner')) as initial \gset
select (:'initial'::jsonb||jsonb_build_object('priorRelease',pg_temp.proof(:'org',:'existing','lien_release',:'owner'),
  'purchaseCert',pg_temp.proof(:'org',:'existing','resale',:'owner'))) as full_docs \gset
set local role authenticated;
select is(jsonb_array_length(public.equipment_trade(:'org','save',:'entry'::jsonb||
  jsonb_build_object('revision',1,'proofs',:'initial'::jsonb))->'holds'),2,'requires prior release and resale certificate');
select is(public.equipment_trade(:'org','save',:'entry'::jsonb||
  jsonb_build_object('revision',2,'proofs',:'full_docs'::jsonb))->'holds','[]'::jsonb,'previous lender and certificate cleared');
select is(public.equipment_trade(:'org','receive',jsonb_build_object('id',:'existing','revision',3,'confirmed','yes'))
  ->>'equipment',:'stock','receive the existing unit once');
select is((select working_hours::numeric from public.equipment where id=:'stock'),888::numeric,'retains fleet hours');
select throws_ok(format('select public.equipment_trade(%L,''offer'',%L)',:'org',
  jsonb_build_object('id',:'existing','revision',4)),'P0001',null,'rental-only stock cannot start a sale');
update public.equipment set asset_classification='rental_and_resale' where id=:'stock';
select is(public.equipment_trade(:'org','offer',jsonb_build_object('id',:'existing','revision',4))->>'stage',
  'selling','reviewed mixed use permits a sale');
select is(public.equipment_trade(:'org','open',jsonb_build_object('equipment',:'stock'))#>>'{intake,use}',
  'rental_fleet','later reclassification preserves purchase-time use');
reset role;
select * from finish();
rollback;
