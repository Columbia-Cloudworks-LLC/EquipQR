-- These tables are accessed through checked functions, the owning role or
-- backend jobs. Keep default-deny even if a permissive policy is later added.
-- No change to service-role or owner access. Do not grant client privileges.
DO $internal_tables$
DECLARE
  target regclass;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'equipment_finance.events',
    'equipment_finance.files',
    'equipment_rental.files',
    'equipment_rental.history',
    'equipment_trade.files',
    'equipment_trade.history',
    'equipment_transport.events',
    'equipment_transport.trips',
    'maintenance.file_removal_challenges',
    'manual_library.assignments',
    'manual_library.documents',
    'manual_library.inboxes',
    'manual_library.versions',
    'private_evidence.documents',
    'private_evidence.draft_splits',
    'private_evidence.events',
    'private_evidence.inboxes',
    'private_evidence.scan_challenges',
    'private_evidence.uses',
    'private_evidence.versions',
    'public.equipment_import_limits',
    'public.invitation_deliveries',
    'public.mutation_receipts',
    'public.pending_file_removals',
    'public.quickbooks_connection_reviews',
    'public.quickbooks_credentials',
    'public.quickbooks_oauth_sessions',
    'public.retired_costs',
    'public.support_access_events',
    'public.ticket_deliveries',
    'public.workspace_directory_runs',
    'repair_desk.cores',
    'repair_desk.estimates',
    'repair_desk.invoice_amount_checks',
    'repair_desk.office_review_events',
    'repair_desk.paper_events',
    'repair_desk.paper_settings',
    'repair_desk.payment_follow_up_events',
    'repair_desk.pricing',
    'repair_desk.scope_reviews',
    'repair_desk.slips',
    'repair_desk.sync_challenges',
    'repair_desk.sync_checks',
    'service_passport.custody',
    'service_passport.requests',
    'service_passport.verifications',
    'shop_floor.pm_drafts',
    'shop_floor.pm_settings',
    'warehouse.alternate_reviews',
    'warehouse.bins',
    'warehouse.charge_allocations',
    'warehouse.devices',
    'warehouse.events',
    'warehouse.jobs',
    'warehouse.lots',
    'warehouse.manifests',
    'warehouse.positions',
    'warehouse.reservations',
    'warehouse.units'
  ]::regclass[] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = target)
       OR EXISTS (SELECT FROM pg_policy WHERE polrelid = target) THEN
      RAISE EXCEPTION 'Review changed RLS configuration on % before proceeding', target;
    END IF;
    EXECUTE format(
      'CREATE POLICY internal_only ON %s AS RESTRICTIVE FOR ALL
       TO anon, authenticated USING (false) WITH CHECK (false)', target);
  END LOOP;
END
$internal_tables$;
