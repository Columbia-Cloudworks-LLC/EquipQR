BEGIN;
SELECT plan(13);

-- The same user is authorized in both organizations. RLS on the source
-- and destination must not be the only protection against tenant changes.
CREATE TEMP TABLE tenant_context AS
SELECT user_id AS actor, gen_random_uuid() AS a, gen_random_uuid() AS b,
       gen_random_uuid() AS eq_a, gen_random_uuid() AS eq_b, gen_random_uuid() AS wo,
       gen_random_uuid() AS pm, gen_random_uuid() AS template_a, gen_random_uuid() AS template_b,
       gen_random_uuid() AS part_a, gen_random_uuid() AS part_b
FROM public.organization_members WHERE role='owner' AND status='active' ORDER BY user_id LIMIT 1;
GRANT SELECT ON tenant_context TO authenticated;

INSERT INTO public.organizations (id, name)
SELECT a, 'Tenant scope A' FROM tenant_context UNION ALL SELECT b, 'Tenant scope B' FROM tenant_context;
INSERT INTO public.organization_members (user_id,organization_id,role,status)
SELECT actor,a,'owner','active' FROM tenant_context;
INSERT INTO public.organization_members (user_id,organization_id,role,status)
SELECT actor,b,'admin','active' FROM tenant_context;
INSERT INTO public.equipment (id, organization_id, name, manufacturer, model, serial_number, location, installation_date)
SELECT eq_a,a,'Loader','Factory','L','001','Depot',current_date FROM tenant_context
UNION ALL SELECT eq_b,b,'Crane','Factory','C','002','Depot',current_date FROM tenant_context;
INSERT INTO public.work_orders (id,organization_id,equipment_id,created_by,title,description)
SELECT wo,a,eq_a,actor,'Check','Routine' FROM tenant_context;
INSERT INTO public.pm_checklist_templates (id,organization_id,name,created_by)
SELECT template_a,a,'A',actor FROM tenant_context UNION ALL SELECT template_b,b,'B',actor FROM tenant_context;
INSERT INTO public.preventative_maintenance (id,organization_id,equipment_id,work_order_id,created_by,template_id)
SELECT pm,a,eq_a,wo,actor,template_a FROM tenant_context;
INSERT INTO public.inventory_items (id,organization_id,name,created_by)
SELECT part_a,a,'Pin',actor FROM tenant_context UNION ALL SELECT part_b,b,'Bolt',actor FROM tenant_context;

SELECT set_config('request.jwt.claim.sub', (SELECT actor::text FROM tenant_context), true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.equipment e, tenant_context t WHERE e.id IN (t.eq_a,t.eq_b)),2::bigint,
          'Fixture has access to both tenants');

SELECT throws_ok(format('UPDATE public.%I SET organization_id = %L WHERE id = %L', kind, b, row_id),
                 '23514', 'Organization cannot be changed on an existing record', kind || ' keeps its owner')
FROM tenant_context, LATERAL (VALUES
  ('equipment', eq_a), ('work_orders', wo), ('preventative_maintenance', pm),
  ('pm_checklist_templates', template_a), ('inventory_items', part_a)
) records(kind,row_id);

SELECT throws_ok($$UPDATE public.work_orders SET equipment_id=t.eq_b FROM tenant_context t WHERE id=t.wo$$,
  '42501', NULL, 'Work order equipment must have the same tenant');
SELECT throws_ok($$UPDATE public.preventative_maintenance SET template_id=t.template_b FROM tenant_context t WHERE id=t.pm$$,
  '23514', NULL, 'PM refuses an unrelated organization template');
SELECT throws_ok($$INSERT INTO public.equipment_part_compatibility SELECT eq_a,part_b FROM tenant_context$$,
  '23514', NULL, 'Compatibility links require a part in the same tenant');
SELECT throws_ok($$INSERT INTO public.work_order_costs (work_order_id,inventory_item_id,created_by,description)
  SELECT wo,part_b,actor,'Test' FROM tenant_context$$,
  '23514', NULL, 'Cost links require a part in the same tenant');
SELECT lives_ok($$INSERT INTO public.equipment_part_compatibility SELECT eq_a,part_a FROM tenant_context$$,
  'Local parts remain usable');
SELECT lives_ok($$UPDATE public.equipment SET default_pm_template_id =
  (SELECT id FROM public.pm_checklist_templates WHERE organization_id IS NULL LIMIT 1)
  FROM tenant_context t WHERE id=t.eq_a$$, 'Shared PM templates remain usable');
SELECT ok((SELECT e.default_pm_template_id IS NOT NULL AND e.organization_id=t.a AND w.equipment_id=e.id
           FROM tenant_context t JOIN public.equipment e ON e.id=t.eq_a
           JOIN public.work_orders w ON w.id=t.wo), 'The legitimate edit and original tenant links persist');
SELECT * FROM finish();
ROLLBACK;
