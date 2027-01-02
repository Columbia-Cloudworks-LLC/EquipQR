BEGIN;
SELECT plan(44);

-- ============================================================================
-- Work order costs RBAC — customer roles (requestor/viewer) and plain members
-- must be oblivious to cost line items (parts, pricing, labor).
-- Covers can_access_work_order_costs, work_order_costs RLS, and
-- work-order-scoped Parts Consumer inventory adjustments.
-- ============================================================================

INSERT INTO auth.users (
  id, instance_id, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, role, aud,
  confirmation_token, recovery_token, email_change_token_new, email_change
) VALUES
  ('25000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'costs-owner@equipqr.test', extensions.crypt('password123', extensions.gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Costs Owner"}'::jsonb, false, 'authenticated', 'authenticated', '', '', '', ''),
  ('25000000-0000-0000-0000-000000000002'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'costs-tech@equipqr.test', extensions.crypt('password123', extensions.gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Costs Tech"}'::jsonb, false, 'authenticated', 'authenticated', '', '', '', ''),
  ('25000000-0000-0000-0000-000000000003'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'costs-requestor@equipqr.test', extensions.crypt('password123', extensions.gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Costs Requestor"}'::jsonb, false, 'authenticated', 'authenticated', '', '', '', ''),
  ('25000000-0000-0000-0000-000000000004'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'costs-viewer@equipqr.test', extensions.crypt('password123', extensions.gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Costs Viewer"}'::jsonb, false, 'authenticated', 'authenticated', '', '', '', ''),
  ('25000000-0000-0000-0000-000000000005'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'costs-plain@equipqr.test', extensions.crypt('password123', extensions.gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Costs Plain"}'::jsonb, false, 'authenticated', 'authenticated', '', '', '', ''),
  ('25000000-0000-0000-0000-000000000006'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'costs-assignee@equipqr.test', extensions.crypt('password123', extensions.gen_salt('bf')), NOW(), NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Costs Assignee"}'::jsonb, false, 'authenticated', 'authenticated', '', '', '', '')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organizations (id, name, plan, member_count, max_members)
VALUES ('25000000-aaaa-0000-0000-000000000001'::uuid, 'Costs RBAC Org', 'free', 6, 10)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_members (organization_id, user_id, role, status, joined_date)
VALUES
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000001'::uuid, 'owner', 'active', NOW()),
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000002'::uuid, 'member', 'active', NOW()),
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000003'::uuid, 'member', 'active', NOW()),
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000004'::uuid, 'member', 'active', NOW()),
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000005'::uuid, 'member', 'active', NOW()),
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000006'::uuid, 'member', 'active', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.teams (id, organization_id, name)
VALUES ('25000000-bbbb-0000-0000-000000000001'::uuid, '25000000-aaaa-0000-0000-000000000001'::uuid, 'Costs RBAC Team')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_members (team_id, user_id, role)
VALUES
  ('25000000-bbbb-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000002'::uuid, 'technician'),
  ('25000000-bbbb-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000003'::uuid, 'requestor'),
  ('25000000-bbbb-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000004'::uuid, 'viewer')
ON CONFLICT DO NOTHING;

-- Inventory grants: tech + requestor are Parts Consumers; plain member is a
-- Parts Manager (manager grant must NOT leak work order cost visibility).
INSERT INTO public.parts_consumers (organization_id, user_id, assigned_by)
VALUES
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000002'::uuid, '25000000-0000-0000-0000-000000000001'::uuid),
  ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000003'::uuid, '25000000-0000-0000-0000-000000000001'::uuid)
ON CONFLICT DO NOTHING;

INSERT INTO public.parts_managers (organization_id, user_id, assigned_by)
VALUES ('25000000-aaaa-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000005'::uuid, '25000000-0000-0000-0000-000000000001'::uuid)
ON CONFLICT DO NOTHING;

INSERT INTO public.equipment (
  id, organization_id, name, manufacturer, model, serial_number, status, location, installation_date, team_id
) VALUES (
  '25000000-cccc-0000-0000-000000000001'::uuid,
  '25000000-aaaa-0000-0000-000000000001'::uuid,
  'Costs RBAC Forklift', 'Toyota', '8FGCU25', 'SN-COSTS-001', 'active', 'Warehouse A', CURRENT_DATE,
  '25000000-bbbb-0000-0000-000000000001'::uuid
);

INSERT INTO public.work_orders (
  id, organization_id, equipment_id, title, description, created_by, status, priority
) VALUES (
  '25000000-dddd-0000-0000-000000000001'::uuid,
  '25000000-aaaa-0000-0000-000000000001'::uuid,
  '25000000-cccc-0000-0000-000000000001'::uuid,
  'Costs RBAC WO', 'Work order with cost rows', '25000000-0000-0000-0000-000000000003'::uuid,
  'submitted', 'medium'
);

-- Simulate a legacy/edge assignee who is not on the work order's team
-- (validate_work_order_assignee blocks this through normal writes today, but
-- can_access_work_order_costs must still handle historical rows). Triggers are
-- bypassed for this fixture tweak only.
SET LOCAL session_replication_role = 'replica';
UPDATE public.work_orders
SET assignee_id = '25000000-0000-0000-0000-000000000006'::uuid
WHERE id = '25000000-dddd-0000-0000-000000000001'::uuid;
SET LOCAL session_replication_role = 'origin';

INSERT INTO public.work_order_costs (id, work_order_id, description, quantity, unit_price_cents, created_by)
VALUES (
  '25000000-eeee-0000-0000-000000000001'::uuid,
  '25000000-dddd-0000-0000-000000000001'::uuid,
  'Labor', 2, 7500, '25000000-0000-0000-0000-000000000001'::uuid
);

INSERT INTO public.inventory_items (id, organization_id, name, quantity_on_hand, low_stock_threshold, created_by)
VALUES (
  '25000000-ffff-0000-0000-000000000001'::uuid,
  '25000000-aaaa-0000-0000-000000000001'::uuid,
  'Costs RBAC Part', 10, 1, '25000000-0000-0000-0000-000000000001'::uuid
)
ON CONFLICT (id) DO NOTHING;

-- ── Helper function semantics ───────────────────────────────────────────────

SELECT has_function('public', 'can_access_work_order_costs', ARRAY['uuid', 'uuid'], 'can_access_work_order_costs exists');

SELECT ok(
  public.can_access_work_order_costs('25000000-dddd-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000001'::uuid),
  'org owner can access work order costs'
);

SELECT ok(
  public.can_access_work_order_costs('25000000-dddd-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000002'::uuid),
  'team technician can access work order costs'
);

SELECT ok(
  NOT public.can_access_work_order_costs('25000000-dddd-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000003'::uuid),
  'team requestor cannot access work order costs'
);

SELECT ok(
  NOT public.can_access_work_order_costs('25000000-dddd-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000004'::uuid),
  'team viewer cannot access work order costs'
);

SELECT ok(
  NOT public.can_access_work_order_costs('25000000-dddd-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000005'::uuid),
  'plain member (even Parts Manager) cannot access work order costs'
);

SELECT ok(
  public.can_access_work_order_costs('25000000-dddd-0000-0000-000000000001'::uuid, '25000000-0000-0000-0000-000000000006'::uuid),
  'work order assignee (not on team) can access work order costs'
);

-- ── RLS behavior: SELECT ────────────────────────────────────────────────────

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000003')::text, true);

SELECT is(
  (SELECT count(*)::int FROM public.work_order_costs WHERE work_order_id = '25000000-dddd-0000-0000-000000000001'::uuid),
  0,
  'requestor cannot read work order cost rows via RLS (even on own work order)'
);

SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000004', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000004')::text, true);

SELECT is(
  (SELECT count(*)::int FROM public.work_order_costs WHERE work_order_id = '25000000-dddd-0000-0000-000000000001'::uuid),
  0,
  'viewer cannot read work order cost rows via RLS'
);

SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000005', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000005')::text, true);

SELECT is(
  (SELECT count(*)::int FROM public.work_order_costs WHERE work_order_id = '25000000-dddd-0000-0000-000000000001'::uuid),
  0,
  'plain member cannot read work order cost rows via RLS'
);

SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000002')::text, true);

SELECT is(
  (SELECT count(*)::int FROM public.work_order_costs WHERE work_order_id = '25000000-dddd-0000-0000-000000000001'::uuid),
  0,
  'team technician sees no priced rows via RLS'
);

SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000001', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000001')::text, true);

SELECT is(
  (SELECT count(*)::int FROM public.work_order_costs WHERE work_order_id = '25000000-dddd-0000-0000-000000000001'::uuid),
  1,
  'org owner can read work order cost rows via RLS'
);

-- ── RLS behavior: INSERT ────────────────────────────────────────────────────

SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000003')::text, true);

SELECT throws_ok($$
  INSERT INTO public.work_order_costs (work_order_id, description, quantity, unit_price_cents, created_by)
  VALUES ('25000000-dddd-0000-0000-000000000001'::uuid, 'Requestor cost', 1, 100, '25000000-0000-0000-0000-000000000003'::uuid);
$$, '42501', NULL, 'requestor cannot insert work order cost rows');

SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000002')::text, true);

SELECT throws_ok($$
  INSERT INTO public.work_order_costs (work_order_id, description, quantity, unit_price_cents, created_by)
  VALUES ('25000000-dddd-0000-0000-000000000001'::uuid, 'Tech part', 1, 500, '25000000-0000-0000-0000-000000000002'::uuid);
$$, '42501', NULL, 'team technician uses unpriced work entry instead of directly setting prices');

-- ── adjust_inventory_quantity: work-order-scoped Parts Consumer access ──────

SET LOCAL request.headers = '{"idempotency-key":"25000000-ffff-0000-0000-000000000011"}';
-- consumer + technician: work-order-scoped consumption allowed
SELECT is(
  public.adjust_inventory_quantity(
    '25000000-ffff-0000-0000-000000000001'::uuid,
    -2,
    'Used in work order (pgTAP)',
    '25000000-dddd-0000-0000-000000000001'::uuid
  ),
  8,
  'Parts Consumer technician can consume inventory through a work order'
);

-- consumer + technician: non-work-order adjustment denied
SELECT throws_ok($$
  SELECT public.adjust_inventory_quantity(
    '25000000-ffff-0000-0000-000000000001'::uuid,
    -1,
    'Ad-hoc adjustment (pgTAP)'
  );
$$, 'User does not have permission to adjust inventory');

-- consumer + requestor: denied even with a work order (no cost access)
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000003')::text, true);

SELECT throws_ok($$
  SELECT public.adjust_inventory_quantity(
    '25000000-ffff-0000-0000-000000000001'::uuid,
    -1,
    'Requestor consumption attempt (pgTAP)',
    '25000000-dddd-0000-0000-000000000001'::uuid
  );
$$, 'User does not have permission to adjust inventory');

-- assignee without any inventory grant: denied despite cost access
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000006', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000006')::text, true);

SELECT throws_ok($$
  SELECT public.adjust_inventory_quantity(
    '25000000-ffff-0000-0000-000000000001'::uuid,
    -1,
    'Assignee without grant (pgTAP)',
    '25000000-dddd-0000-0000-000000000001'::uuid
  );
$$, 'User does not have permission to adjust inventory');

-- Parts Manager: free-standing adjustments still work (regression)
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000005', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', '25000000-0000-0000-0000-000000000005')::text, true);

SET LOCAL request.headers = '{"idempotency-key":"25000000-ffff-0000-0000-000000000012"}';
SELECT is(
  public.adjust_inventory_quantity(
    '25000000-ffff-0000-0000-000000000001'::uuid,
    1,
    'Manager restock (pgTAP)'
  ),
  9,
  'Parts Manager can adjust inventory without a work order'
);

-- One operation can be retried, distinct operations may have identical values.
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000001', true);
SELECT set_config('request.jwt.claims', '{"sub":"25000000-0000-0000-0000-000000000001"}', true);
SELECT is(public.adjust_inventory_quantity_once('25000000-aaaa-0000-0000-000000000001', '25000000-e012-0000-0000-000000000001', '25000000-ffff-0000-0000-000000000001', 2, 'Delivery'), 11, 'Receive two units');
SELECT is(public.adjust_inventory_quantity_once('25000000-aaaa-0000-0000-000000000001', '25000000-e012-0000-0000-000000000001', '25000000-ffff-0000-0000-000000000001', 2, 'Delivery'), 11, 'Lost response does not repeat receipt');
SELECT is(public.adjust_inventory_quantity_once('25000000-aaaa-0000-0000-000000000001', '25000000-e013-0000-0000-000000000001', '25000000-ffff-0000-0000-000000000001', 2, 'Delivery'), 13, 'Independent identical receipt still counts');
SELECT throws_ok($test$SELECT public.adjust_inventory_quantity_once('25000000-aaaa-0000-0000-000000000001', '25000000-e012-0000-0000-000000000001', '25000000-ffff-0000-0000-000000000001', 4, 'Delivery')$test$, '22023', 'Inventory request id reused', 'Reused request id rejected');
SELECT is(public.record_work_order_charge('25000000-aaaa-0000-0000-000000000001', '25000000-e010-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Filter', 2, 1200, '25000000-ffff-0000-0000-000000000001'), '25000000-e010-0000-0000-000000000001'::uuid, 'Part and charge saved');
SELECT is(public.record_work_order_charge('25000000-aaaa-0000-0000-000000000001', '25000000-e010-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Filter', 2, 1200, '25000000-ffff-0000-0000-000000000001'), '25000000-e010-0000-0000-000000000001'::uuid, 'Retry returns the same cost');
SELECT is(public.record_work_order_charge('25000000-aaaa-0000-0000-000000000001', '25000000-e011-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Labor', 1.25, 7500), '25000000-e011-0000-0000-000000000001'::uuid, 'Fractional labor hours saved');
SELECT is(public.record_work_order_charge('25000000-aaaa-0000-0000-000000000001', '25000000-e011-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Labor', 1.25, 7500), '25000000-e011-0000-0000-000000000001'::uuid, 'Labor retry returns the same cost');
SELECT throws_ok($test$SELECT public.record_work_order_charge('25000000-aaaa-0000-0000-000000000001', '25000000-e014-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Filter', 2, -1, '25000000-ffff-0000-0000-000000000001')$test$, '23514', NULL, 'Rejected cost rolls back the movement');
SELECT is((SELECT quantity_on_hand FROM public.inventory_items WHERE id = '25000000-ffff-0000-0000-000000000001'), 11, 'Exactly one deduction, no change from labor or rejected charge');
SELECT is((SELECT count(*) FROM public.work_order_costs WHERE id IN ('25000000-e010-0000-0000-000000000001', '25000000-e011-0000-0000-000000000001')), 2::bigint, 'Just one part and one labor line');
SELECT throws_ok($test$SELECT public.record_work_order_charge('25000000-aaff-0000-0000-000000000001', '25000000-e010-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Filter', 2, 1200, '25000000-ffff-0000-0000-000000000001')$test$, '42501', 'Work order unavailable', 'Organization mismatch blocked even on a retry');
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claims', '{"sub":"25000000-0000-0000-0000-000000000003"}', true);
SELECT throws_ok($test$SELECT public.record_work_order_charge('25000000-aaaa-0000-0000-000000000001', '25000000-e011-0000-0000-000000000001', '25000000-dddd-0000-0000-000000000001', 'Labor', 1.25, 7500)$test$, '42501', 'Work order unavailable', 'Requestors cannot replay charges');
SELECT throws_ok($test$SELECT public.adjust_inventory_quantity_once('25000000-aaaa-0000-0000-000000000001', '25000000-e012-0000-0000-000000000001', '25000000-ffff-0000-0000-000000000001', 2, 'Delivery')$test$, '42501', 'Inventory change not permitted', 'Requestors cannot replay stock receipts');

-- A field technician can use both paths. Reject data that would round on insert.
SELECT set_config('request.jwt.claim.sub', '25000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claims', '{"sub":"25000000-0000-0000-0000-000000000002"}', true);
SELECT is(public.record_work_order_charge(
  '25000000-aaaa-0000-0000-000000000001', '25000000-e015-0000-0000-000000000001',
  '25000000-dddd-0000-0000-000000000001', 'Labor', 0.75, 8500
), '25000000-e015-0000-0000-000000000001'::uuid, 'Technician adds fractional labor');
SELECT is(public.record_work_order_charge(
  '25000000-aaaa-0000-0000-000000000001', '25000000-e016-0000-0000-000000000001',
  '25000000-dddd-0000-0000-000000000001', 'Filter', 1, 1200, '25000000-ffff-0000-0000-000000000001'
), '25000000-e016-0000-0000-000000000001'::uuid, 'Parts Consumer technician charges a part');
SELECT throws_ok($test$SELECT public.record_work_order_charge(
  '25000000-aaaa-0000-0000-000000000001', '25000000-e017-0000-0000-000000000001',
  '25000000-dddd-0000-0000-000000000001', 'Labor', 1.234, 8500
)$test$, '22023', 'Invalid charge', 'Reject hidden rounding of labor hours');
SELECT throws_ok($test$SELECT public.record_work_order_charge(
  '25000000-aaaa-0000-0000-000000000001', '25000000-e015-0000-0000-000000000001',
  '25000000-dddd-0000-0000-000000000001', 'Labor', 1.50, 8500
)$test$, '22023', 'Charge id reused', 'Reject mismatched cost retry');

SELECT is(jsonb_array_length(public.work_order_service_lines('25000000-aaaa-0000-0000-000000000001','25000000-dddd-0000-0000-000000000001')),5,'technician keeps service history');
SELECT ok(public.work_order_service_lines('25000000-aaaa-0000-0000-000000000001','25000000-dddd-0000-0000-000000000001')::text not like '%price_cents%', 'field history omits price columns');
SELECT is(public.work_order_service_lines('25000000-aaaa-0000-0000-000000000099','25000000-dddd-0000-0000-000000000001'),'[]'::jsonb,'service line tenant scope');

RESET ROLE;
SELECT is((select unit_price_cents from public.work_order_costs where id='25000000-e015-0000-0000-000000000001'),
  0, 'missing labor rate is held at zero for office review');
insert into repair_desk.paper_settings(organization_id,settings,changed_by)
values('25000000-aaaa-0000-0000-000000000001','{"enabled":true,"laborCents":9600}','25000000-0000-0000-0000-000000000001');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='25000000-0000-0000-0000-000000000002';
SELECT is(public.record_work_order_charge(
  '25000000-aaaa-0000-0000-000000000001','25000000-e019-0000-0000-000000000001',
  '25000000-dddd-0000-0000-000000000001','Labor at $96 per hour',3,123),
  '25000000-e019-0000-0000-000000000001'::uuid,'field hours can be logged');
SELECT ok(public.work_order_service_lines('25000000-aaaa-0000-0000-000000000001','25000000-dddd-0000-0000-000000000001')::text not like '%$96%', 'service notes mask quoted amounts');
RESET ROLE;
SELECT is((select unit_price_cents from public.work_order_costs where id='25000000-e019-0000-0000-000000000001'),
  9600, 'office receives the configured rate regardless of the submitted price');
SELECT * FROM finish();
ROLLBACK;
