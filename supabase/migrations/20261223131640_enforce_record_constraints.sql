-- The editor accepts half hours. Preserve them instead of coercing to integers.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '20s';
ALTER TABLE public.work_orders ALTER COLUMN estimated_hours TYPE numeric;

-- Check fields on write so older rows can still receive unrelated changes.
CREATE FUNCTION public.validate_maintenance_values()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'equipment' THEN
    IF NEW.working_hours < 0 OR NEW.working_hours >= 'Infinity'::numeric THEN
      RAISE EXCEPTION 'Invalid equipment hours' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_items' THEN
    IF NEW.default_unit_cost NOT BETWEEN 0 AND 999999.99 THEN
      RAISE EXCEPTION 'Invalid unit cost' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NEW.estimated_hours NOT BETWEEN 0 AND 10000 OR NEW.equipment_working_hours_at_creation < 0
       OR NEW.equipment_working_hours_at_creation >= 'Infinity'::numeric THEN
      RAISE EXCEPTION 'Invalid work order hours' USING ERRCODE='23514';
    END IF;
    IF NEW.is_historical AND NEW.status='completed' AND
       (NEW.completed_date IS NULL OR NOT isfinite(NEW.completed_date) OR
        NEW.completed_date > statement_timestamp() + interval '24 hours') THEN
      RAISE EXCEPTION 'Invalid historical completion date' USING ERRCODE='23514';
    END IF;
    IF NEW.is_historical AND (TG_OP='INSERT' OR NOT OLD.is_historical) THEN
      NEW.quickbooks_sync_excluded := true;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_maintenance_values() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER validate_meter_reading BEFORE INSERT OR UPDATE OF working_hours
  ON public.equipment FOR EACH ROW EXECUTE FUNCTION public.validate_maintenance_values();
CREATE TRIGGER validate_unit_cost BEFORE INSERT OR UPDATE OF default_unit_cost
  ON public.inventory_items FOR EACH ROW EXECUTE FUNCTION public.validate_maintenance_values();
CREATE TRIGGER validate_order_values BEFORE INSERT OR UPDATE OF estimated_hours,equipment_working_hours_at_creation,
  is_historical,status,completed_date ON public.work_orders FOR EACH ROW EXECUTE FUNCTION public.validate_maintenance_values();

CREATE TRIGGER keep_group_organization BEFORE UPDATE OF organization_id ON public.part_alternate_groups
  FOR EACH ROW EXECUTE FUNCTION public.keep_record_organization();
CREATE TRIGGER keep_identifier_organization BEFORE UPDATE OF organization_id ON public.part_identifiers
  FOR EACH ROW EXECUTE FUNCTION public.keep_record_organization();

CREATE FUNCTION public.validate_part_group_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tenant uuid;
BEGIN
  IF TG_TABLE_NAME = 'part_alternate_group_members' THEN
    SELECT organization_id INTO tenant FROM public.part_alternate_groups WHERE id=NEW.group_id;
    IF NEW.part_identifier_id IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.part_identifiers WHERE id=NEW.part_identifier_id AND organization_id=tenant
    ) THEN
      RAISE EXCEPTION 'Identifier must belong to the group organization' USING ERRCODE='23514';
    END IF;
  ELSE
    tenant := NEW.organization_id;
  END IF;
  IF NEW.inventory_item_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.inventory_items WHERE id=NEW.inventory_item_id AND organization_id=tenant
  ) THEN
    RAISE EXCEPTION 'Part must belong to the group organization' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_part_group_links() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER validate_group_member BEFORE INSERT OR UPDATE OF group_id,part_identifier_id,inventory_item_id
  ON public.part_alternate_group_members FOR EACH ROW EXECUTE FUNCTION public.validate_part_group_links();
CREATE TRIGGER validate_identifier_item BEFORE INSERT OR UPDATE OF inventory_item_id
  ON public.part_identifiers FOR EACH ROW EXECUTE FUNCTION public.validate_part_group_links();
COMMIT;
