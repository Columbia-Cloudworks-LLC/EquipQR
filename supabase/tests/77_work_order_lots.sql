begin;

create extension if not exists pgtap with schema extensions;
select no_plan();
\set m '70000000-0000-0000-0000-000000000001'
\set c '70000000-0000-0000-0000-000000000002'
\set org '70000000-0000-0000-0000-000000000003'
\set job '70000000-0000-0000-0000-000000000004'
\set part '70000000-0000-0000-0000-000000000005'
\set lot '70000000-0000-0000-0000-000000000006'
\set dev '70000000-0000-0000-0000-000000000007'
\set other '70000000-0000-0000-0000-000000000008'
insert into auth.users(id,email,role,aud,raw_user_meta_data)
values (:'m','lead70@example.test','authenticated','authenticated','{"name":"Lead"}'),
       (:'c','counter70@example.test','authenticated','authenticated','{"name":"Counter"}');
insert into public.organizations(id,name) values(:'org','Shop'),(:'other','Second');
insert into public.organization_members(organization_id,user_id,role,status)
values(:'org',:'m','owner','active'),(:'org',:'c','member','active'),(:'other',:'m','owner','active');
select set_config('request.jwt.claim.sub',:'m',true);
insert into public.inventory_items(id,organization_id,name,sku,location,quantity_on_hand,low_stock_threshold,created_by)
values(:'part',:'org','Filter','CAT-1R-0749','IQ-R7',0,0,:'m');
create function pg_temp.receive(action text, args jsonb default '{}') returns jsonb language sql as $$
 select public.receive_inventory('70000000-0000-0000-0000-000000000003',action,
  jsonb_build_object('request',gen_random_uuid(),'job','70000000-0000-0000-0000-000000000004',
      'id','70000000-0000-0000-0000-000000000006','device','70000000-0000-0000-0000-000000000007')||args)
$$;
create function pg_temp.rejected(action text, args jsonb) returns boolean language plpgsql as $$
begin perform pg_temp.receive(action,args);return false;
exception when raise_exception or insufficient_privilege or sqlstate 'PT409' or sqlstate '22023' then return true; end $$;
grant execute on function pg_temp.receive(text,jsonb),pg_temp.rejected(text,jsonb) to authenticated;


\set work '70000000-0000-0000-0000-000000000009'
\set cost '70000000-0000-0000-0000-000000000010'
\set eq '70000000-0000-0000-0000-000000000011'
insert into public.equipment(id,organization_id,name,manufacturer,model,serial_number,status,location,installation_date)
values(:'eq',:'org','Boom Lift','JLG','450AJ','23034','active','Yard',current_date);
insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by,status,priority)
values(:'work',:'org',:'eq','Certification','Annual',:'m','in_progress','medium');
create function pg_temp.place(id uuid,tag text,bin text,qty int) returns void language plpgsql as $$
begin
 perform pg_temp.receive('receive',jsonb_build_object('version',0,'source','C1','tag',tag,'unit','ea','qty',qty,
   'id',id,'bin',bin,'item','70000000-0000-0000-0000-000000000005',
   'data',jsonb_build_object('sku','CAT-1R-0749','condition','sealed','quantity',qty::text)));
 perform pg_temp.receive('approve',jsonb_build_object('version',1,'id',id,'decision',
   jsonb_build_object('keep',qty,'fit','shop','reason','sealed','test','ok','destination',bin,'fitConfirmed',true,'finalLabels',true)));
 perform pg_temp.receive('label',jsonb_build_object('id',id,'version',2,'label','printed','copies',1));
 perform pg_temp.receive('label',jsonb_build_object('id',id,'version',3,'label','place','copy',1,'bin',bin,'scan',id));
end $$;
create function pg_temp.balances() returns integer[] language sql as $$
  select array[i.quantity_on_hand,coalesce(sum(p.qty) filter(where l.tag='V001'),0)::int,
    coalesce(sum(p.qty) filter(where l.tag='REBIN'),0)::int,coalesce(sum(p.qty) filter(where l.tag='FOUND'),0)::int]
  from public.inventory_items i join warehouse.lots l on i.id=l.item left join warehouse.positions p on l.id=p.lot
  where i.id='70000000-0000-0000-0000-000000000005' group by i.id
$$;
grant execute on function pg_temp.place(uuid,text,text,int) to authenticated;
set local role authenticated;
select pg_temp.receive('create','{"title":"Filters","containers":["C1","C2"]}');
select pg_temp.receive('bin','{"bin":"IQ-R7"}');
select pg_temp.receive('bin','{"bin":"IQ-B2"}');
select pg_temp.place(:'lot','V001','IQ-R7',4);
select pg_temp.place(:'dev','REBIN','IQ-B2',2);
select pg_temp.place(gen_random_uuid(),'FOUND','IQ-B2',1);
select jsonb_build_object('item',:'part','request',:'cost','work',:'work','price',300,'qty',2,'description','Filter',
  'sources',jsonb_build_array(jsonb_build_object('bin','IQ-B2','lot',:'dev','qty',2,'copy',1))) pick \gset
select is(jsonb_array_length(pg_temp.receive('work_sources',:'pick')->'sources'),3,'three verified sources');
select ok(pg_temp.rejected('work_pick',jsonb_set(:'pick','{sources,0,copy}','99')),'retired code cannot issue stock');
select ok(pg_temp.rejected('work_pick',jsonb_set(:'pick','{qty}','1')),'source sum must match');
select ok(pg_temp.rejected('work_pick',jsonb_set(jsonb_set(:'pick','{sources,0,qty}','3'),'{qty}','3')),'no spill into another bin');
select ok(pg_temp.rejected('work_pick',jsonb_set(:'pick','{sources,0,bin}','"IQ-R7"')),'wrong bin');
select throws_ok(format('select public.record_work_order_charge(%L,%L,%L,%L,2,300,%L)',:'org',:'cost',:'work','Filter',:'part'),
  'P0001','Choose inventory sources on the work order before changing tracked stock','legacy client cannot silently issue tracked stock');
select set_config('request.jwt.claim.sub',:'c',true);
select ok(pg_temp.rejected('work_sources',:'pick'),'no inventory access');
select ok(pg_temp.rejected('work_pick',:'pick'),'no cost access');
select set_config('request.jwt.claim.sub',:'m',true);
reset role;
select is(pg_temp.balances(),array[7,4,2,1],'failed attempts leave all three positions unchanged');
set local role authenticated;
select public.record_part_use_once(:'org',:'pick') as picked \gset
select is(public.record_part_use_once(:'org',:'pick'),:'picked'::jsonb,'Source pick retries return one receipt');
select pg_temp.receive('work_pick',:'pick');
select pg_temp.receive('work_pick',:'pick');
select ok(pg_temp.rejected('work_pick',jsonb_set(:'pick','{sources,0,lot}',to_jsonb(:'lot'::text))),'replay cannot change lot');
select is(pg_temp.receive('work_allocations',:'pick')#>>array['lines',:'cost','0','tag'],'REBIN','owner can identify the original tag');
reset role;
select is(pg_temp.balances(),array[5,4,0,1],'one charge consumes only REBIN');
set local role authenticated;
update public.work_order_costs set quantity=1 where id=:'cost';
reset role;
select is(pg_temp.balances(),array[6,4,1,1],'correction recreates original lot position');
set local role authenticated;
delete from public.work_order_costs where id=:'cost';
reset role;
select is(pg_temp.balances(),array[7,4,2,1],'deleting sole cost restores the exact original allocation');
select is((select count(*) from public.inventory_transactions where work_order_id=:'work'),3::bigint,'one audited movement per change');
select is((select count(*) from public.work_order_costs where work_order_id=:'work'),0::bigint,'zero costs remain');
select jsonb_set(:'pick','{request}',to_jsonb(gen_random_uuid())) ||
 jsonb_build_object('sources',jsonb_build_array(jsonb_build_object('bin','IQ-R7','lot',:'lot','qty',1),
   jsonb_build_object('bin','IQ-B2','lot',:'dev','qty',1))) split \gset
set local role authenticated;
select pg_temp.receive('work_pick',:'split');
select jsonb_build_object('request',gen_random_uuid(),'work',:'work','cost',id,'qty',1,'updated',updated_at,
 'bin','IQ-B2','reason','Inspect before restocking') physical from public.work_order_costs where work_order_id=:'work' \gset
select ok(pg_temp.rejected('work_return',jsonb_set(:'physical','{bin}','"MISSING"')),'bad bin rolls back the charge change');
select pg_temp.receive('work_return',:'physical');
select pg_temp.receive('work_return',:'physical');
reset role;
select is(pg_temp.balances(),array[5,3,1,1],'actual return stays off shelves until inspected and placed');
select is((select data->>'workOrder' from warehouse.lots where id=(:'physical'::jsonb->>'request')::uuid),:'work','intake links back to work order');
select is((select quantity from public.work_order_costs where work_order_id=:'work'),1::numeric,'return reduced billed quantity once');
delete from public.work_order_costs where work_order_id=:'work';
select is(pg_temp.balances(),array[6,4,1,1],'only remaining source restored after partial physical return');

-- Before source tracking, the cost row could predate its item entering Receiving.
-- Such charges must never invent a shelf, even if a return is retried.
insert into public.work_order_costs (id,created_by,work_order_id,description,quantity,unit_price_cents,inventory_item_id,original_quantity)
  values(gen_random_uuid(),:'m',:'work','Older filter',2,300,:'part',2) returning id as older \gset
set local role authenticated;
select is(pg_temp.receive('work_allocations',:'pick')#>array['lines',:'older'],'[]'::jsonb,'older charge is flagged for reconciliation');
select jsonb_build_object('request',gen_random_uuid(),'work',:'work','cost',id,'qty',1,'updated',updated_at,
 'bin','IQ-B2','reason','Count old charge against physical stock') recon from public.work_order_costs where id=:'older' \gset
select ok(pg_temp.rejected('work_return',jsonb_set(:'recon','{bin}','"MISSING"')),'an older charge still requires a real bin');
select pg_temp.receive('work_return',:'recon');
select pg_temp.receive('work_return',:'recon');
select is((select quantity from public.work_order_costs where id=:'older'),1::numeric,'partial reconciliation reduces the bill once');
select throws_ok(format('delete from public.work_order_costs where id=%L',:'older'),
  'P0001','Original bin unknown. Use Reconcile in Receiving on the charge.','restoring untraced stock directly stays blocked');
select pg_temp.receive('work_return',(:'recon'::jsonb||jsonb_build_object('request',gen_random_uuid(),'updated',updated_at)))
  from public.work_order_costs where id=:'older';
reset role;
select is((select count(*) from public.work_order_costs where id=:'older'),0::bigint,'final historical unit removed from bill');
select is((select sum(qty) from warehouse.lots where data->>'workCharge'=:'older' and approved_at is null),2::bigint,
  'both units held for inspection');
select is(pg_temp.balances(),array[6,4,1,1],'no legacy return goes straight to available stock');
select * from finish();
rollback;
