BEGIN;
SELECT plan(17);
INSERT INTO auth.users(id,email,role,aud,raw_user_meta_data)
VALUES ('54000000-0000-0000-0000-000000000001','probe-54@example.test','authenticated','authenticated','{"name":"Replay probe"}');
INSERT INTO public.organizations(id,name) VALUES ('54000000-0000-0000-0000-000000000002','Replay probe');
INSERT INTO public.organization_members(organization_id,user_id,role,status)
VALUES ('54000000-0000-0000-0000-000000000002','54000000-0000-0000-0000-000000000001','owner','active');
INSERT INTO public.equipment(id,organization_id,name,manufacturer,model,serial_number,status,location,installation_date)
VALUES ('54000000-0000-0000-0000-000000000003','54000000-0000-0000-0000-000000000002',
  'Lift','M','T','54-test','active','A',current_date);
INSERT INTO public.work_orders(id,organization_id,equipment_id,title,description,created_by)
VALUES ('54000000-0000-0000-0000-000000000004','54000000-0000-0000-0000-000000000002',
  '54000000-0000-0000-0000-000000000003','Test','Scope','54000000-0000-0000-0000-000000000001');

SELECT ok(NOT has_table_privilege('authenticated','public.mutation_receipts','INSERT'),'clients cannot forge delivery receipts');
SELECT ok(NOT has_function_privilege('authenticated','public.reflect_invoice(uuid,text,text,uuid,jsonb)','EXECUTE'),'worker-only invoice writer');
SELECT ok(NOT has_function_privilege('authenticated','public.apply_google_revocation(uuid,text,bigint)','EXECUTE'),'service-only revocations');

SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','original',
  '54000000-0000-0000-0000-000000000004',
  '{"status":"paid","paid":"2026-11-01","sent":"2026-10-31","revision":"11","modified":"2026-11-01","balance":0}'),
  1,'initial paid invoice attached');
SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','original',null,
  '{"status":"paid","paid":"2026-12-01","sent":"2026-12-01","revision":"12","balance":0}'),1,'newer payment confirmation');
SELECT ok((SELECT invoice_paid_at='2026-11-01'::timestamptz AND invoice_sent_at='2026-10-31'::timestamptz
  FROM public.work_orders WHERE id='54000000-0000-0000-0000-000000000004'),'first timestamps are stable');
SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','original',null,
  '{"status":"draft","balance":500,"revision":"9"}'),0,'late projection is ignored');
SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','original',null,
  '{"deleted":true}'),1,'delete removes binding');
SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','original',
  '54000000-0000-0000-0000-000000000004','{"status":"draft","revision":"13"}'),0,'late export cannot rebind deleted invoice');
SELECT ok((SELECT invoice_sent_at IS NULL AND invoice_paid_at IS NULL AND quickbooks_invoice_id IS NULL
  FROM public.work_orders WHERE id='54000000-0000-0000-0000-000000000004'),'deletion clears both timestamps');
SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','replacement',
  '54000000-0000-0000-0000-000000000004','{"status":"draft","revision":"1"}'),1,'replacement may start at revision one');
SELECT is(public.reflect_invoice('54000000-0000-0000-0000-000000000002','realm','original',null,
  '{"deleted":true}'),0,'late delete cannot clear replacement');

-- Reject the second row after quota reservation and the first INSERT.
SELECT throws_ok($$SELECT public.apply_import_chunk('54000000-0000-0000-0000-000000000002',
  '54000000-0000-0000-0000-000000000001',null,'probe',0,100,4,
  '[{"mappedRow":{"serial":"rollback-54","customAttributes":{}}},
    {"mappedRow":{"serial":"invalid-54","last_maintenance":"bad-date","customAttributes":{}}}]','bad')$$,
  '22007',NULL,'failed chunk propagates the data error');
SELECT is((SELECT count(*) FROM public.equipment WHERE organization_id='54000000-0000-0000-0000-000000000002'
  AND serial_number='rollback-54'),0::bigint,'first row rolled back');
SELECT is((SELECT count(*) FROM public.equipment_import_limits WHERE organization_id='54000000-0000-0000-0000-000000000002'),
  0::bigint,'quota rolled back');

SET LOCAL request.jwt.claims='{"sub":"54000000-0000-0000-0000-000000000001","role":"authenticated"}';
SET LOCAL role=authenticated;
SELECT throws_ok($$SELECT public.create_inventory_item_once('54000000-0000-0000-0000-000000000002',
  '54000000-0000-0000-0000-000000000005','{"name":"Invalid","quantity_on_hand":2}',
  ARRAY['54000000-0000-0000-0000-000000000099'::uuid],'[]')$$,'42501',NULL,'invalid link fails the item');
SELECT is((SELECT count(*) FROM public.inventory_items WHERE id='54000000-0000-0000-0000-000000000005'),
  0::bigint,'no partial inventory row');
SELECT * FROM finish();
ROLLBACK;
