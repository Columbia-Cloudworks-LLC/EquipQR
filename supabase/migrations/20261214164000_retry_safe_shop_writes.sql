-- An inventory movement already has a unique UUID. Generate it on the device
-- before sending, so a lost response and a second sale are distinguishable.
CREATE OR REPLACE FUNCTION public.adjust_inventory_quantity_once(
  p_organization_id uuid, p_request_id uuid, p_item_id uuid, p_delta integer,
  p_reason text, p_work_order_id uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  actor uuid := auth.uid();
  before_count integer;
  after_count integer;
  prior public.inventory_transactions;
BEGIN
  IF actor IS NULL OR public.can_access_inventory(p_organization_id, actor) IS NOT TRUE
     OR (p_work_order_id IS NULL AND public.can_manage_inventory(p_organization_id, actor) IS NOT TRUE)
     OR (p_work_order_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.work_orders w WHERE w.id = p_work_order_id
       AND w.organization_id = p_organization_id AND public.can_access_work_order_costs(w.id, actor)
     )) THEN
    RAISE EXCEPTION 'Inventory change not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Request id and nonzero quantity required' USING ERRCODE = '22023';
  END IF;

  SELECT quantity_on_hand INTO before_count FROM public.inventory_items
    WHERE id = p_item_id AND organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO prior FROM public.inventory_transactions WHERE id = p_request_id;
  IF FOUND THEN
    IF ROW(prior.organization_id, prior.user_id, prior.inventory_item_id,
           prior.change_amount, prior.work_order_id, prior.notes) IS DISTINCT FROM
       ROW(p_organization_id, actor, p_item_id, p_delta, p_work_order_id, p_reason) THEN
      RAISE EXCEPTION 'Inventory request id reused' USING ERRCODE = '22023';
    END IF;
    RETURN prior.new_quantity;
  END IF;

  after_count := before_count + p_delta;
  IF after_count < 0 THEN
    RAISE EXCEPTION 'Insufficient stock: requested % units, but only % available', abs(p_delta), before_count;
  END IF;
  UPDATE public.inventory_items SET quantity_on_hand = after_count, updated_at = now()
    WHERE id = p_item_id AND organization_id = p_organization_id;
  INSERT INTO public.inventory_transactions (
    id, inventory_item_id, organization_id, user_id, previous_quantity, new_quantity,
    change_amount, transaction_type, work_order_id, notes
  ) VALUES (
    p_request_id, p_item_id, p_organization_id, actor, before_count, after_count, p_delta,
    (CASE WHEN p_work_order_id IS NOT NULL THEN 'work_order'
          WHEN p_delta < 0 THEN 'usage' ELSE 'restock' END)::public.inventory_transaction_type,
    p_work_order_id, p_reason
  );
  RETURN after_count;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_inventory_quantity_once(uuid, uuid, uuid, integer, text, uuid) FROM PUBLIC, anon;
-- rpc-authenticated-grant-allowed: adjust_inventory_quantity_once
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION public.adjust_inventory_quantity_once(uuid, uuid, uuid, integer, text, uuid) TO authenticated;

-- One transaction for a cost and its optional stock movement. Keep cost RLS.
CREATE OR REPLACE FUNCTION public.record_work_order_charge(
  p_organization_id uuid, p_cost_id uuid, p_work_order_id uuid, p_description text,
  p_quantity numeric, p_unit_price_cents integer, p_item_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  job_status text;
  prior public.work_order_costs;
BEGIN
  SELECT status::text INTO job_status FROM public.work_orders
    WHERE id = p_work_order_id AND organization_id = p_organization_id FOR SHARE;
  IF NOT FOUND OR actor IS NULL OR public.can_access_work_order_costs(p_work_order_id, actor) IS NOT TRUE THEN
    RAISE EXCEPTION 'Work order unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_cost_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0 OR p_quantity = 'NaN'::numeric
     OR p_quantity <> round(p_quantity, 2)
     OR (p_item_id IS NOT NULL AND p_quantity <> trunc(p_quantity)) THEN
    RAISE EXCEPTION 'Invalid charge' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_cost_id::text, 0));
  SELECT * INTO prior FROM public.work_order_costs WHERE id = p_cost_id;
  IF FOUND THEN
    IF ROW(prior.created_by, prior.work_order_id, prior.inventory_item_id, prior.description,
           prior.quantity, prior.unit_price_cents) IS DISTINCT FROM
       ROW(actor, p_work_order_id, p_item_id, p_description, p_quantity, p_unit_price_cents) THEN
      RAISE EXCEPTION 'Charge id reused' USING ERRCODE = '22023';
    END IF;
    RETURN p_cost_id;
  END IF;
  IF job_status IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'Work order is closed';
  END IF;
  IF p_item_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE id = p_cost_id) THEN
      RAISE EXCEPTION 'Previous charge changed. Check the work order before retrying.';
    END IF;
    PERFORM public.adjust_inventory_quantity_once(p_organization_id, p_cost_id, p_item_id,
      -p_quantity::integer, 'Used in work order ' || p_work_order_id, p_work_order_id);
  END IF;
  INSERT INTO public.work_order_costs (
    id, created_by, work_order_id, description, quantity, unit_price_cents, inventory_item_id, original_quantity
  ) VALUES (
    p_cost_id, actor, p_work_order_id, p_description, p_quantity, p_unit_price_cents,
    p_item_id, CASE WHEN p_item_id IS NOT NULL THEN p_quantity END
  );
  RETURN p_cost_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_work_order_charge(uuid, uuid, uuid, text, numeric, integer, uuid) FROM PUBLIC, anon;
-- rpc-authenticated-grant-allowed: record_work_order_charge
-- rpc-allowlist: authenticatedPublicRpc
GRANT EXECUTE ON FUNCTION public.record_work_order_charge(uuid, uuid, uuid, text, numeric, integer, uuid) TO authenticated;
