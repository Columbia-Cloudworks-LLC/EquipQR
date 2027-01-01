BEGIN;
SELECT plan(18);

SELECT has_function(
  'public',
  'replace_historical_work_order_timeline',
  ARRAY['uuid', 'uuid', 'jsonb', 'boolean'],
  'replace_historical_work_order_timeline exists'
);

SELECT has_function(
  'public',
  'synthesize_historical_timeline_events',
  ARRAY['timestamp with time zone', 'timestamp with time zone', 'work_order_status', 'uuid'],
  'synthesize_historical_timeline_events exists'
);

SELECT is(
  public.historical_timeline_allowed_next_statuses('submitted'::public.work_order_status),
  ARRAY['accepted', 'cancelled']::public.work_order_status[],
  'submitted allows accepted or cancelled'
);

SELECT is(
  public.historical_timeline_allowed_next_statuses('accepted'::public.work_order_status),
  ARRAY['assigned', 'cancelled']::public.work_order_status[],
  'accepted allows assigned or cancelled'
);

SELECT is(
  jsonb_array_length(
    public.synthesize_historical_timeline_events(
      TIMESTAMPTZ '2024-01-01T08:00:00Z',
      TIMESTAMPTZ '2024-01-05T16:00:00Z',
      'completed'::public.work_order_status,
      '10000000-0000-0000-0000-000000000099'::uuid
    )
  ),
  5,
  'completed status synthesizes five timeline events'
);

SELECT is(
  (public.synthesize_historical_timeline_events(
    TIMESTAMPTZ '2024-01-01T08:00:00Z',
    TIMESTAMPTZ '2024-01-05T16:00:00Z',
    'completed'::public.work_order_status,
    '10000000-0000-0000-0000-000000000099'::uuid
  ) -> 0 ->> 'new_status'),
  'submitted',
  'synthesized timeline begins with submitted'
);

-- #1279: replace RPC must reject non-submitted first events (cursed accepted-first shape)
CREATE TEMP TABLE cursed_timeline_rpc_context (
  label text PRIMARY KEY,
  id uuid NOT NULL
);

INSERT INTO auth.users (
  id,
  instance_id,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_super_admin,
  role,
  aud,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change
) VALUES (
  '14000000-0000-0000-0000-000000000001'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'cursed-timeline-admin@equipqr.test',
  extensions.crypt(('pgtap-fixture-' || '14000000-0000-0000-0000-000000000001'::uuid::text), extensions.gen_salt('bf')),
  NOW(), NOW(), NOW(),
  '{"provider": "email", "providers": ["email"]}'::jsonb,
  '{"name": "Cursed Timeline Admin"}'::jsonb,
  false, 'authenticated', 'authenticated', '', '', '', ''
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organizations (id, name)
VALUES ('92000000-0000-0000-0000-000000000001'::uuid, 'Cursed Timeline RPC Org')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, name)
VALUES (
  '14000000-0000-0000-0000-000000000001'::uuid,
  'cursed-timeline-admin@equipqr.test',
  'Cursed Timeline Admin'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO cursed_timeline_rpc_context (label, id)
VALUES ('org', '92000000-0000-0000-0000-000000000001'::uuid);

INSERT INTO public.organization_members (organization_id, user_id, role, status)
VALUES (
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '14000000-0000-0000-0000-000000000001'::uuid,
  'owner',
  'active'
);

INSERT INTO public.equipment (
  id,
  organization_id,
  name,
  manufacturer,
  model,
  serial_number,
  status,
  location,
  installation_date
) VALUES (
  '22000000-0000-0000-0000-000000000001'::uuid,
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  'Cursed RPC Excavator',
  'AnonEquip',
  'AE-100',
  'SN-CURSED-RPC-001',
  'active',
  'Yard A',
  CURRENT_DATE
);

INSERT INTO public.work_orders (
  id,
  organization_id,
  equipment_id,
  title,
  description,
  priority,
  status,
  created_by,
  created_date,
  is_historical,
  historical_start_date
) VALUES (
  '23000000-0000-0000-0000-000000000001'::uuid,
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '22000000-0000-0000-0000-000000000001'::uuid,
  'Cursed RPC Accepted First',
  'pgTAP fixture for replace rejection of accepted-first payload',
  'medium',
  'accepted',
  '14000000-0000-0000-0000-000000000001'::uuid,
  TIMESTAMPTZ '2026-03-24T13:00:00Z',
  true,
  TIMESTAMPTZ '2026-03-24T13:00:00Z'
);

SELECT set_config('request.jwt.claim.sub', '14000000-0000-0000-0000-000000000001', true);
SELECT set_config(
  'request.jwt.claims',
  json_build_object('sub', '14000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text,
  true
);

SELECT is(
  (
    public.replace_historical_work_order_timeline(
      '23000000-0000-0000-0000-000000000001'::uuid,
      (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
      jsonb_build_array(
        jsonb_build_object(
          'old_status', NULL,
          'new_status', 'accepted',
          'changed_at', '2026-03-24T13:00:00Z',
          'reason', 'Historical work order created',
          'assignee_id', NULL
        )
      ),
      true
    ) ->> 'error'
  ),
  'Timeline must begin with submitted',
  'replace rejects cursed accepted-first timeline payload'
);

SELECT is(
  (
    public.replace_historical_work_order_timeline(
      '23000000-0000-0000-0000-000000000001'::uuid,
      (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
      jsonb_build_array(
        jsonb_build_object(
          'old_status', NULL,
          'new_status', 'submitted',
          'changed_at', '2026-03-24T13:00:00Z',
          'reason', 'Historical status recorded',
          'assignee_id', NULL
        ),
        jsonb_build_object(
          'old_status', 'submitted',
          'new_status', 'accepted',
          'changed_at', '2026-03-24T14:00:00Z',
          'reason', 'Historical status recorded',
          'assignee_id', NULL
        )
      ),
      true
    ) ->> 'success'
  ),
  'true',
  'replace accepts submitted-first repaired timeline payload'
);

-- A completed paper slip records only the actual completion. Changing its
-- timestamp must not rebuild history or replace the performer with the editor.
INSERT INTO public.work_orders (
  id, organization_id, equipment_id, title, description, priority, status,
  created_by, assignee_id, created_date, is_historical, historical_start_date, completed_date
) VALUES (
  '23000000-0000-0000-0000-000000000002',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '22000000-0000-0000-0000-000000000001', 'Paper service', 'Imported', 'medium', 'completed',
  '14000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000001',
  '2026-03-25T13:00:00Z', true, '2026-03-24T13:00:00Z', '2026-03-24T13:00:00Z'
);
INSERT INTO public.work_order_status_history (
  id, work_order_id, new_status, changed_by, changed_at, reason, is_historical_creation
) VALUES (
  '24000000-0000-0000-0000-000000000002', '23000000-0000-0000-0000-000000000002',
  'completed', '14000000-0000-0000-0000-000000000001', '2026-03-24T13:00:00Z', 'Original slip', true
);

SELECT is(public.replace_historical_work_order_timeline(
  '23000000-0000-0000-0000-000000000002',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '[{"new_status":"completed","changed_at":"2026-03-24T13:01:00Z"}]'
)->>'success', 'true', 'a direct completion accepts a time-only correction');

SELECT ok(EXISTS (
  SELECT 1 FROM public.work_orders w JOIN public.work_order_status_history h ON h.work_order_id=w.id
  WHERE h.id = '24000000-0000-0000-0000-000000000002' AND h.old_status IS NULL
    AND h.reason = 'Original slip' AND h.changed_at = '2026-03-24T13:01:00Z'
    AND w.completed_date=h.changed_at AND w.historical_start_date=h.changed_at
    AND w.created_date = '2026-03-25T13:00:00Z'
    AND w.assignee_id='14000000-0000-0000-0000-000000000001'
), 'service time changes in place without changing entry date, performer or provenance');

SELECT is(public.replace_historical_work_order_timeline(
  '23000000-0000-0000-0000-000000000001',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '[{"new_status":"completed","changed_at":"2026-03-24T13:01:00Z"}]'
)->>'success', 'false', 'normal histories cannot be replaced with a direct completion');

SELECT is(public.replace_historical_work_order_timeline(
  '23000000-0000-0000-0000-000000000002',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '[{"new_status":"submitted","changed_at":"2026-03-24T13:00:00Z"},
    {"new_status":"completed","old_status":"submitted","changed_at":"2026-03-24T13:01:00Z"}]'
)->>'success', 'false', 'an invented submitted to completed transition is still rejected');

-- The normal completion trigger does not fire when a completed PM stays completed.
UPDATE public.work_orders SET has_pm = true WHERE id = '23000000-0000-0000-0000-000000000002';
INSERT INTO public.work_orders (
  id, organization_id, equipment_id, title, description, priority, status,
  created_by, created_date, completed_date, pm_required
) VALUES (
  '23000000-0000-0000-0000-000000000003',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '22000000-0000-0000-0000-000000000001', 'Other PM', 'Earlier PM', 'medium', 'completed',
  '14000000-0000-0000-0000-000000000001', '2026-03-20T13:00:00Z', '2026-03-22T13:00:00Z', true
);

UPDATE public.equipment SET last_maintenance = '2026-03-24',
  last_maintenance_work_order_id = '23000000-0000-0000-0000-000000000002'
WHERE id = '22000000-0000-0000-0000-000000000001';

SELECT is(public.replace_historical_work_order_timeline(
  '23000000-0000-0000-0000-000000000002',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '[{"new_status":"completed","changed_at":"2026-03-21T13:01:00Z"}]'
)->>'success', 'true', 'the PM time correction succeeds for 2026-03-21');

SELECT ok(EXISTS (
  SELECT 1 FROM public.equipment
   WHERE id = '22000000-0000-0000-0000-000000000001'
     AND last_maintenance = '2026-03-22'
     AND last_maintenance_work_order_id = '23000000-0000-0000-0000-000000000003'
), 'backdating a PM restores the next latest maintenance date and link');

SELECT is(public.replace_historical_work_order_timeline(
  '23000000-0000-0000-0000-000000000002',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '[{"new_status":"completed","changed_at":"2026-03-25T13:01:00Z"}]'
)->>'success', 'true', 'the PM time correction succeeds for 2026-03-25');

SELECT ok(EXISTS (
  SELECT 1 FROM public.equipment
   WHERE id = '22000000-0000-0000-0000-000000000001'
     AND last_maintenance = '2026-03-25'
     AND last_maintenance_work_order_id = '23000000-0000-0000-0000-000000000002'
), 'moving the PM later restores its own date and link');

UPDATE public.equipment SET last_maintenance = '2026-03-28', last_maintenance_work_order_id = NULL
WHERE id = '22000000-0000-0000-0000-000000000001';

SELECT is(public.replace_historical_work_order_timeline(
  '23000000-0000-0000-0000-000000000002',
  (SELECT id FROM cursed_timeline_rpc_context WHERE label = 'org'),
  '[{"new_status":"completed","changed_at":"2026-03-26T13:01:00Z"}]'
)->>'success', 'true', 'the PM time correction succeeds for 2026-03-26');

SELECT ok(EXISTS (
  SELECT 1 FROM public.equipment
   WHERE id = '22000000-0000-0000-0000-000000000001'
     AND last_maintenance = '2026-03-28'
     AND last_maintenance_work_order_id IS NULL
), 'a newer manually recorded service is preserved');

SELECT * FROM finish();
ROLLBACK;
