BEGIN;
SELECT plan(11);
CREATE TEMP TABLE sample AS
SELECT organization_id AS org, user_id AS actor, gen_random_uuid() AS eq, gen_random_uuid() AS wo,
       gen_random_uuid() AS part, gen_random_uuid() AS grp
FROM public.organization_members WHERE role='owner' AND status='active' LIMIT 1;

SELECT set_config('request.jwt.claim.sub',(SELECT actor::text FROM sample),true);
INSERT INTO public.equipment (id,organization_id,name,manufacturer,model,serial_number,location,installation_date)
SELECT eq,org,'Test','F','L',eq::text,'Depot',current_date FROM sample;
INSERT INTO public.work_orders (id,organization_id,equipment_id,created_by,title,description,estimated_hours)
SELECT wo,org,eq,actor,'Check','Routine',2.5 FROM sample;
INSERT INTO public.inventory_items(id,organization_id,name,quantity_on_hand,default_unit_cost,created_by)
SELECT part,org,'Bearing',-10000,2.555,actor FROM sample;
INSERT INTO public.part_alternate_groups(id,organization_id,name,created_by)
SELECT grp,org,grp::text,actor FROM sample;

SELECT is((SELECT estimated_hours FROM public.work_orders JOIN sample ON id=wo),2.5,'Fractional hours survive');
SELECT is((SELECT default_unit_cost FROM public.inventory_items JOIN sample ON id=part),2.56,'Costs retain cents');
SELECT is((SELECT quantity_on_hand FROM public.inventory_items JOIN sample ON id=part),-10000,'Backorders allowed');
SELECT throws_ok('UPDATE public.equipment SET working_hours=-1 FROM sample WHERE id=eq',
  '23514','Invalid equipment hours','Reject negative readings');
SELECT throws_ok('UPDATE public.inventory_items SET default_unit_cost=-1 FROM sample WHERE id=part',
  '23514','Invalid unit cost','Reject negative costs');
SELECT throws_ok('UPDATE public.work_orders SET estimated_hours=10001 FROM sample WHERE id=wo',
  '23514','Invalid work order hours','Enforce maximum estimate');
SELECT throws_ok($q$UPDATE public.work_orders SET is_historical=true,status='completed' FROM sample WHERE id=wo$q$,
  '23514','Invalid historical completion date','Require a completed date');
SELECT throws_ok($q$UPDATE public.work_orders SET is_historical=true,status='completed',completed_date=now()+interval '25 hours'
  FROM sample WHERE id=wo$q$, '23514','Invalid historical completion date','Check service date tolerance');
UPDATE public.work_orders SET is_historical=true,status='completed',completed_date=now() FROM sample WHERE id=wo;
SELECT ok((SELECT quickbooks_sync_excluded FROM public.work_orders JOIN sample ON id=wo),'Conversion excludes billing');
SELECT lives_ok('INSERT INTO public.part_alternate_group_members(group_id,inventory_item_id) SELECT grp,part FROM sample',
  'Allow same-organization parts');
INSERT INTO public.inventory_items(organization_id,name,created_by)
SELECT o.id,'Outside '||grp,actor FROM public.organizations o,sample WHERE o.id<>org LIMIT 1;
SELECT throws_ok($q$UPDATE public.part_alternate_group_members m SET inventory_item_id=i.id
  FROM sample,public.inventory_items i WHERE m.group_id=grp AND i.name='Outside '||grp$q$,
  '23514','Part must belong to the group organization','Reject a part from another organization');
SELECT * FROM finish();
ROLLBACK;
