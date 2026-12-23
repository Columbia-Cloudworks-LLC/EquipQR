-- Tenant membership grants row access. It never transfers ownership of a row.
-- Keep the existing FK names used as PostgREST relationship hints.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.keep_record_organization()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'Organization cannot be changed on an existing record' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_record_organization() FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'equipment', 'work_orders', 'preventative_maintenance', 'pm_checklist_templates',
    'inventory_items', 'inventory_item_images', 'inventory_transactions', 'equipment_notes', 'teams'
  ] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER keep_record_organization
      BEFORE UPDATE OF organization_id ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.keep_record_organization()', relation_name);
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS inventory_items_id_org_uidx ON public.inventory_items (id, organization_id);

ALTER TABLE public.preventative_maintenance
  DROP CONSTRAINT fk_pm_equipment, DROP CONSTRAINT fk_pm_work_order,
  ADD CONSTRAINT fk_pm_equipment FOREIGN KEY (equipment_id, organization_id)
    REFERENCES public.equipment (id, organization_id) ON DELETE CASCADE,
  ADD CONSTRAINT fk_pm_work_order FOREIGN KEY (work_order_id, organization_id)
    REFERENCES public.work_orders (id, organization_id) ON DELETE CASCADE;
ALTER TABLE public.equipment_notes
  DROP CONSTRAINT equipment_notes_equipment_id_fkey,
  ADD CONSTRAINT equipment_notes_equipment_id_fkey FOREIGN KEY (equipment_id, organization_id)
    REFERENCES public.equipment (id, organization_id) ON DELETE CASCADE;
ALTER TABLE public.inventory_transactions
  DROP CONSTRAINT inventory_transactions_inventory_item_id_fkey,
  ADD CONSTRAINT inventory_transactions_inventory_item_id_fkey FOREIGN KEY (inventory_item_id, organization_id)
    REFERENCES public.inventory_items (id, organization_id) ON DELETE CASCADE;
ALTER TABLE public.inventory_item_images
  DROP CONSTRAINT inventory_item_images_inventory_item_id_fkey,
  ADD CONSTRAINT inventory_item_images_inventory_item_id_fkey FOREIGN KEY (inventory_item_id, organization_id)
    REFERENCES public.inventory_items (id, organization_id) ON DELETE CASCADE;

-- A global PM template has a NULL organization. A simple composite FK
-- cannot express that alternative, or a link which has two independent parents.
CREATE OR REPLACE FUNCTION public.check_linked_organization()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  template uuid;
  parent_org uuid;
BEGIN
  -- Keep the column-addressable FK joins used by shipped PostgREST clients.
  IF TG_TABLE_NAME = 'work_orders' THEN
    IF NOT EXISTS (SELECT FROM public.equipment e WHERE e.id = NEW.equipment_id
                   AND e.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'Equipment must belong to the work order organization' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'work_order_equipment' THEN
    IF NOT EXISTS (
      SELECT FROM public.equipment e JOIN public.work_orders w USING (organization_id)
      WHERE e.id = NEW.equipment_id AND w.id = NEW.work_order_id
    ) THEN
      RAISE EXCEPTION 'Linked equipment must belong to the work order organization' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME IN ('equipment', 'preventative_maintenance') THEN
    IF TG_TABLE_NAME = 'equipment' THEN
      IF NEW.team_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM public.teams t WHERE t.id = NEW.team_id AND t.organization_id = NEW.organization_id
      ) THEN
        RAISE EXCEPTION 'Team must belong to the equipment organization' USING ERRCODE = '23514';
      END IF;
      template := NEW.default_pm_template_id;
    ELSE
      template := NEW.template_id;
    END IF;
    IF template IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.pm_checklist_templates t WHERE t.id = template
        AND (t.organization_id IS NULL OR t.organization_id = NEW.organization_id)
    ) THEN
      RAISE EXCEPTION 'Template must be shared or belong to this organization' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.inventory_item_id IS NOT NULL THEN
    IF TG_TABLE_NAME = 'equipment_part_compatibility' THEN
      SELECT e.organization_id INTO parent_org FROM public.equipment e WHERE e.id = NEW.equipment_id;
    ELSE
      SELECT w.organization_id INTO parent_org FROM public.work_orders w WHERE w.id = NEW.work_order_id;
    END IF;
    IF NOT EXISTS (
      SELECT FROM public.inventory_items i WHERE i.id = NEW.inventory_item_id AND i.organization_id = parent_org
    ) THEN
      RAISE EXCEPTION 'Part must belong to the parent organization' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_linked_organization() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER check_equipment_organization
  BEFORE INSERT OR UPDATE OF equipment_id ON public.work_orders
  FOR EACH ROW EXECUTE FUNCTION public.check_linked_organization();
CREATE OR REPLACE TRIGGER check_equipment_organization
  BEFORE INSERT OR UPDATE OF work_order_id, equipment_id ON public.work_order_equipment
  FOR EACH ROW EXECUTE FUNCTION public.check_linked_organization();
CREATE OR REPLACE TRIGGER check_template_organization
  BEFORE INSERT OR UPDATE OF team_id, default_pm_template_id ON public.equipment
  FOR EACH ROW EXECUTE FUNCTION public.check_linked_organization();
CREATE OR REPLACE TRIGGER check_template_organization
  BEFORE INSERT OR UPDATE OF template_id ON public.preventative_maintenance
  FOR EACH ROW EXECUTE FUNCTION public.check_linked_organization();
CREATE OR REPLACE TRIGGER check_part_organization
  BEFORE INSERT OR UPDATE OF equipment_id, inventory_item_id ON public.equipment_part_compatibility
  FOR EACH ROW EXECUTE FUNCTION public.check_linked_organization();
CREATE OR REPLACE TRIGGER check_part_organization
  BEFORE INSERT OR UPDATE OF work_order_id, inventory_item_id ON public.work_order_costs
  FOR EACH ROW EXECUTE FUNCTION public.check_linked_organization();
COMMIT;
