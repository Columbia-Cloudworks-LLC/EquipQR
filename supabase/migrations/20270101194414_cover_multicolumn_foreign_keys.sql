-- Build the replacements before retiring any overlapping indexes. Keep
-- organization scope in the same order as the referencing constraint.
-- Abort on lock contention instead of queuing application writes indefinitely.
SET LOCAL lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS assignments_by_manual ON manual_library.assignments (organization_id, manual_id);
CREATE INDEX IF NOT EXISTS versions_by_manual ON manual_library.versions (organization_id, manual_id);
CREATE INDEX IF NOT EXISTS inboxes_by_credential ON manual_library.inboxes (credential);
CREATE INDEX IF NOT EXISTS inboxes_by_credential ON private_evidence.inboxes (credential);

CREATE INDEX IF NOT EXISTS equipment_notes_equipment_org_idx ON public.equipment_notes (equipment_id, organization_id);
CREATE INDEX IF NOT EXISTS checkin_settings_equipment_org_idx ON public.equipment_operator_checkin_settings (equipment_id, organization_id);
CREATE INDEX IF NOT EXISTS checkin_settings_template_org_idx ON public.equipment_operator_checkin_settings (template_id, organization_id);
CREATE INDEX IF NOT EXISTS inventory_images_item_org_idx ON public.inventory_item_images (inventory_item_id, organization_id);
CREATE INDEX IF NOT EXISTS inventory_transactions_item_org_idx ON public.inventory_transactions (inventory_item_id, organization_id);
CREATE INDEX IF NOT EXISTS pm_equipment_org_idx ON public.preventative_maintenance (equipment_id, organization_id);
CREATE INDEX IF NOT EXISTS pm_work_order_org_idx ON public.preventative_maintenance (work_order_id, organization_id);
CREATE INDEX IF NOT EXISTS invoice_details_order_org_idx ON public.work_order_invoice_details (work_order_id, organization_id);

-- Keep the existing organization-first office_review_latest for shop-wide
-- payment queues. The foreign key also needs a job-first lookup.
CREATE INDEX IF NOT EXISTS office_review_order_org_idx
  ON repair_desk.office_review_events (work_order_id, organization_id);
-- The latest payment check filters on all three keys and orders by ID.
CREATE INDEX IF NOT EXISTS payment_follow_up_order_latest
  ON repair_desk.payment_follow_up_events (work_order_id, organization_id, delivery_key, id DESC);
CREATE INDEX IF NOT EXISTS allocations_by_issue ON warehouse.charge_allocations (issue);
CREATE INDEX IF NOT EXISTS lots_by_item ON warehouse.lots (item);
CREATE INDEX IF NOT EXISTS lots_by_bin ON warehouse.lots (organization_id, bin);
CREATE INDEX IF NOT EXISTS lots_by_job ON warehouse.lots (organization_id, job);

-- The new indexes retain these leading columns and support scoped lookups.
DROP INDEX IF EXISTS public.idx_equipment_notes_equipment_id;
DROP INDEX IF EXISTS public.idx_inventory_item_images_inventory_item_id;
DROP INDEX IF EXISTS public.idx_inventory_transactions_inventory_item_id;
DROP INDEX IF EXISTS public.idx_preventative_maintenance_equipment_id;
DROP INDEX IF EXISTS public.idx_preventative_maintenance_work_order_id;
DROP INDEX IF EXISTS repair_desk.payment_follow_up_latest;

-- The four single-column lookups already have non-partial B-tree coverage
-- from customer_contacts_pkey, idx_ext_contacts_customer_source_source_field,
-- idx_part_compat_rules_match_type and idx_team_members_user_team respectively.
DROP INDEX IF EXISTS public.idx_customer_contacts_customer_id;
DROP INDEX IF EXISTS public.idx_external_customer_contacts_customer;
DROP INDEX IF EXISTS public.idx_part_compat_rules_item;
DROP INDEX IF EXISTS public.idx_team_members_user_id;
-- idx_organization_members_org_role_status has the same keys and predicate.
DROP INDEX IF EXISTS public.idx_org_members_org_admin_status_optimized;
